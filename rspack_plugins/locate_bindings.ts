import type { LoaderContext, RawSourceMap } from '@rspack/core';
import type { Scope, Variable } from 'eslint-scope';
import type { CallExpression, Expression, Program } from 'oxc-parser';

import { analyze } from 'eslint-scope';
import { createRequire } from 'node:module';
import path from 'node:path';
import url from 'node:url';
import vm from 'node:vm';
import { parseSync, Visitor } from 'oxc-parser';

import type { Bindings, NodeGypBuild, NodePreGyp } from './_types.ts';

export function inline_bindings(context: LoaderContext, source: string, map?: string | RawSourceMap): [string, (string | RawSourceMap)?] {
	const { _compiler, resourcePath } = context;
	const { OriginalSource, ReplaceSource, SourceMapSource } = _compiler.rspack.sources;
	const { module, program } = parseSync(resourcePath, source, { preserveParens: false, range: true });
	const bindings = locate_bindings(context, source, program);
	if (bindings.length === 0) return [source, map];
	const require_name = module.hasModuleSyntax ? '__create_require(import.meta.url)' : 'require'; // rspack ignores require in es modules
	const output = new ReplaceSource(map ? new SourceMapSource(source, resourcePath, map) : new OriginalSource(source, resourcePath));
	for (const { start, end, binding } of bindings) {
		const request = path.relative(path.dirname(resourcePath), binding).replaceAll(path.sep, '/');
		output.replace(start, end - 1, `${require_name}("./${request}")`);
	}
	if (module.hasModuleSyntax) output.insert(source.length, '\nimport { createRequire as __create_require } from "node:module";\n'); // added at the end to keep the line numbers
	const result = output.sourceAndMap();
	return [result.source.toString(), result.map ?? undefined];
}

interface Binding {
	start: number;
	end: number;
	binding: string;
}

function locate_bindings(context: LoaderContext, source: string, program: Program): Binding[] {
	const bindings: Binding[] = [];
	const { scopes } = analyze(program as never, { ecmaVersion: 2022, ignoreEval: true, sourceType: 'module' });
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
	const visitor = new Visitor({
		CallExpression(call) {
			const { callee, start, end } = call;
			const reference = references.get(get_first_name(callee));
			if (!reference) return;
			const is_tool_call = tool_name.test(source.slice(callee.start, callee.end)) || (reference.resolved && tool_variables.has(reference.resolved));
			// packages using node-pre-gyp load the addon with require(binding_path)
			const is_dynamic_require = callee.type === 'Identifier' && callee.name === 'require' && call.arguments[0]?.type !== 'Literal';
			if (!is_tool_call && !is_dynamic_require) return;
			const [called, args] = evaluate_call(context, source, reference.from, call);
			const locate = is_dynamic_require ? locate_with_require : Object.values(tools).find(tool => tool === called);
			if (!locate) return;
			try {
				const binding = args && locate(context.resourcePath, ...args);
				if (binding !== undefined) bindings.push({ start, end, binding });
				else if (!is_dynamic_require) emit_warning(context, source, call, 'cannot locate the addon for'); // require also loads other files
			} catch {
				emit_warning(context, source, call, 'the addon file is missing for'); // not an error, because the package may work without its addon
			}
		},
	});
	visitor.visit(program);
	return bindings;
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

// returns the code of the value or function, or undefined if the variable may have another value
function get_code(source: string, variable: Variable): string | undefined {
	const [definition] = variable.defs;
	const reassigned = variable.references.some(reference => reference.isWrite() && !reference.init);
	// var and function can declare the same variable more than once, each time with another value
	if (variable.defs.length !== 1 || !definition || reassigned) return undefined;
	if (definition.type === 'ImportBinding') {
		const imported = `import_module(${JSON.stringify(definition.parent.source.value)})`;
		return definition.node.type === 'ImportSpecifier' ? `${imported}.${source.slice(...definition.node.imported.range!)}` : imported;
	}
	if (definition.type === 'FunctionName') return source.slice(...definition.node.range!);
	// excludes parameters and destructured variables, because their values are unknown
	if (definition.type !== 'Variable' || definition.node.id.type !== 'Identifier' || !definition.node.init) return undefined;
	return source.slice(...definition.node.init.range!);
}

// returns what is called and its arguments, each undefined if it could not be evaluated
function evaluate_call(context: LoaderContext, source: string, scope: Scope, call: CallExpression): [called: unknown, args?: unknown[]] {
	const { resourcePath } = context;
	const dirname = path.dirname(resourcePath);
	const load_module = (name: string) => modules[name];
	const module = { createRequire: () => load_module };
	const node_pre_gyp = { find: locate_with_node_pre_gyp };
	const modules: Record<string, unknown> = { module, 'node:module': module, path, 'node:path': path, url, 'node:url': url, '@mapbox/node-pre-gyp': node_pre_gyp, ...tools };
	const import_meta = { dirname, filename: resourcePath, url: url.pathToFileURL(resourcePath).href };
	const globals = { __dirname: dirname, __filename: resourcePath, import_meta, import_module: load_module, path, require: load_module, URL };
	const script = source.replaceAll('import.meta', 'import_meta'); // import.meta is a syntax error in scripts, and the same length keeps the positions
	const vm_context = create_context(globals, script, scope);
	const [callee, ...args] = [call.callee, ...call.arguments].map(({ start, end }) => script.slice(start, end));
	let called: unknown;
	try {
		called = vm.runInContext(`(${callee})`, vm_context, { timeout: 10_000 });
		const values = vm.runInContext(`[${args.join(', ')}]`, vm_context, { timeout: 10_000 }) as unknown[];
		return [called, values];
	} catch (error) {
		if ((error as NodeJS.ErrnoException | undefined)?.code !== 'ERR_SCRIPT_EXECUTION_TIMEOUT') return [called]; // the code uses a value that is only known at runtime
		emit_warning(context, source, call, 'timed out after 10 seconds while locating the addon for');
		return [undefined]; // prevents a second warning for the same call
	}
}

// creates a context in which the code of each variable runs when the variable is first read
function create_context(globals: vm.Context, source: string, scope: Scope): vm.Context {
	const stack: Scope[] = [];
	for (let current: Scope | null = scope; current; current = current.upper) stack.push(current);
	let context = globals;
	for (let current = stack.pop(); current; current = stack.pop()) {
		const scope_context = vm.createContext(Object.create(context) as vm.Context); // inherits the variables of the outer scopes
		for (const [name, variable] of current.set) {
			const code = get_code(source, variable);
			const get = () => {
				if (code === undefined) throw new Error(`the value of ${name} is unknown`);
				// prevents endless recursion when the code reads its own variable, such as var a = this.a || b
				Object.defineProperty(scope_context, name, { configurable: true, value: undefined });
				const value: unknown = vm.runInContext(`(${code})`, scope_context);
				Object.defineProperty(scope_context, name, { configurable: true, value });
				return value;
			};
			Object.defineProperty(scope_context, name, { configurable: true, get });
		}
		context = scope_context;
	}
	return context;
}

function emit_warning(context: LoaderContext, source: string, node: CallExpression, problem: string) {
	const { start, end } = node;
	const module_name = context.utils.contextify(context.rootContext, context.resourcePath);
	const lines = source.slice(0, start).split('\n');
	const position = `${module_name}:${lines.length}:${lines.at(-1)!.length + 1}`;
	context.emitWarning(new Error(`${position}: ${problem} ${source.slice(start, end)}, so it is not included in the build`));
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
