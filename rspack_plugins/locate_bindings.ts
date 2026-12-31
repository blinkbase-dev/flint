import type { LoaderContext } from '@rspack/core';
import type { Scope, Variable } from 'eslint-scope';
import type { Expression, Program } from 'oxc-parser';

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { Visitor } from 'oxc-parser';

import type { Bindings, NodeGypBuild, NodePreGyp } from './_types.ts';

import { emit_warning, evaluate_call, get_code } from './evaluate_call.ts';

export const shared_library = /\.(?:dll|dylib|so(?:\.\d+)*)$/i;

interface Binding {
	start: number;
	end: number;
	request: string;
}

export function locate_bindings(context: LoaderContext, source: string, program: Program, scopes: Scope[]): Binding[] {
	const bindings: Binding[] = [];
	const references = new Map(scopes.flatMap(scope => scope.references).map(reference => [reference.identifier as Expression, reference]));
	const variables = scopes.flatMap(scope => scope.variables);
	const tool_name = new RegExp(`["'\`](?:${Object.keys(tools).join('|')})["'\`]`);
	const tool_variables = new Set<Variable>();
	for (const variable of variables) {
		const code = get_code(source, variable);
		if (code === undefined) continue;
		const init = variable.defs[0]?.type === 'Variable' ? variable.defs[0].node.init as Expression : undefined;
		const values = init?.type === 'CallExpression' ? init.arguments : [init]; // aliases have the form other = load or other = helper(load)
		const is_tool_alias = values.some(value => tool_variables.has(references.get(value as Expression)?.resolved as Variable));
		if (tool_name.test(code) || is_tool_alias) tool_variables.add(variable);
	}
	const asset_dir = locate_asset_dir(context, source);
	const node_pre_gyp = { find: locate_with_node_pre_gyp };
	const visitor = new Visitor({
		CallExpression(call) {
			const { callee, start, end } = call;
			// a library that was bundled with this plugin may be bundled again, and rspack cannot follow the addon paths of the first build
			const argument = call.arguments[0];
			const asset_path = argument && /^__webpack_require__\.ab \+ ["'](.*\.node)["']$/.exec(source.slice(argument.start, argument.end))?.[1];
			if (asset_dir && asset_path) {
				bindings.push({ start, end, request: `./${path.posix.join(asset_dir, asset_path)}?node_bundle` });
				return;
			}
			const reference = references.get(get_first_name(callee));
			if (!reference) return;
			const is_tool_call = tool_name.test(source.slice(callee.start, callee.end)) || (reference.resolved && tool_variables.has(reference.resolved));
			// packages using node-pre-gyp load the addon with require(binding_path)
			const is_dynamic_require = callee.type === 'Identifier' && callee.name === 'require' && call.arguments[0]?.type !== 'Literal';
			const is_resolve = source.slice(callee.start, callee.end) === 'require.resolve';
			if (!is_tool_call && !is_dynamic_require && !is_resolve) return;
			const [called, args] = evaluate_call(context, source, reference.from, call, { '@mapbox/node-pre-gyp': node_pre_gyp, ...tools });
			let locate: BindingLocator | undefined;
			if (is_dynamic_require) locate = locate_with_require;
			else if (is_resolve) locate = locate_with_resolve;
			else locate = Object.values(tools).find(tool => tool === called);
			if (!locate) return;
			try {
				const binding = args && locate(context.resourcePath, ...args);
				if (binding !== undefined) bindings.push({ start, end, request: `./${path.relative(path.dirname(context.resourcePath), binding).replaceAll(path.sep, '/')}` });
				else if (!is_dynamic_require && !is_resolve) emit_warning(context, source, call, 'cannot locate the addon for'); // require and require.resolve also accept other files
			} catch {
				emit_warning(context, source, call, 'the addon file is missing for'); // not an error, because the package may work without its addon
			}
		},
	});
	visitor.visit(program);
	return bindings;
}

// modern-module splits the runtime and shared modules into chunks, so the asset folder may be set in another file
function locate_asset_dir(context: LoaderContext, source: string): string | undefined {
	if (!source.includes('__webpack_require__.ab + ')) return undefined;
	const runtime_file = /^import .*__webpack_require__.* from ["'](.*)["']/m.exec(source)?.[1];
	let runtime = source;
	if (runtime_file) {
		const file = path.resolve(path.dirname(context.resourcePath), runtime_file);
		context.addDependency(file);
		runtime = fs.readFileSync(file, 'utf8');
	}
	const asset_dir = /__webpack_require__\.ab = \S+ \+ ["']\/([^"']*)["']/.exec(runtime)?.[1];
	return asset_dir && path.posix.join(path.posix.dirname(runtime_file ?? '.'), asset_dir);
}

// returns load for load.default(...) and require for require('node-gyp-build')(...)
function get_first_name(callee: Expression): Expression {
	let node = callee;
	while (node.type === 'CallExpression' || node.type === 'MemberExpression' || node.type === 'SequenceExpression') {
		if (node.type === 'CallExpression') node = node.callee;
		else if (node.type === 'MemberExpression') node = node.object;
		else node = node.expressions.at(-1)!; // typescript compiles calls to (0, name.default)(...)
	}
	return node;
}

type BindingLocator = (file: string, ...args: unknown[]) => string | undefined;

const tools: Record<string, BindingLocator> = {
	'node-gyp-build': (file, dir) => locate_with_node_gyp_build(file, 'node-gyp-build', dir),
	'node-gyp-build-optional-packages': (file, dir) => locate_with_node_gyp_build(file, 'node-gyp-build-optional-packages', dir),
	bindings: locate_with_bindings,
};

function locate_with_require(file: string, request: unknown): string | undefined {
	if (typeof request !== 'string' || !request.endsWith('.node')) return undefined;
	return createRequire(file).resolve(request);
}

function locate_with_resolve(file: string, request: unknown): string | undefined {
	if (typeof request !== 'string' || !shared_library.test(request)) return undefined;
	return createRequire(file).resolve(request);
}

function locate_with_node_gyp_build(file: string, tool: string, dir: unknown): string | undefined {
	if (typeof dir !== 'string' || !path.isAbsolute(dir)) return undefined; // relative paths depend on the working directory
	const node_gyp_build = createRequire(file)(tool) as NodeGypBuild;
	return node_gyp_build.path(dir);
}

function locate_with_bindings(file: string, options: unknown): string {
	const bindings = createRequire(file)('bindings') as Bindings;
	const opts = typeof options === 'string' ? { bindings: options } : options as object;
	return bindings({ module_root: bindings.getRoot(file), ...opts, path: true }); // returns the path without loading the addon
}

function locate_with_node_pre_gyp(manifest: string): string {
	const { find } = createRequire(manifest)('@mapbox/node-pre-gyp') as NodePreGyp;
	return find(manifest);
}
