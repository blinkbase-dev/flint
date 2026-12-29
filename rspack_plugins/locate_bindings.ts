import type { LoaderContext, RawSourceMap } from '@rspack/core';
import type { Scope, Variable } from 'eslint-scope';
import type { CallExpression, Expression, StringLiteral } from 'oxc-parser';

import { analyze } from 'eslint-scope';
import { createRequire } from 'node:module';
import path from 'node:path';
import vm from 'node:vm';
import { parseSync, Visitor } from 'oxc-parser';

import type { NodeGypBuild } from './_types.ts';

export function inline_bindings(context: LoaderContext, source: string, map?: string | RawSourceMap): [string, (string | RawSourceMap)?] {
	const { _compiler, resourcePath } = context;
	const { OriginalSource, ReplaceSource, SourceMapSource } = _compiler.rspack.sources;
	const bindings = locate_bindings(context, source);
	if (bindings.length === 0) return [source, map];
	const output = new ReplaceSource(map ? new SourceMapSource(source, resourcePath, map) : new OriginalSource(source, resourcePath));
	for (const { start, end, binding } of bindings) {
		const request = path.relative(path.dirname(resourcePath), binding).replaceAll(path.sep, '/');
		output.replace(start, end - 1, `require("./${request}")`);
	}
	const result = output.sourceAndMap();
	return [result.source.toString(), result.map ?? undefined];
}

interface Binding {
	start: number;
	end: number;
	binding: string;
}

function locate_bindings(context: LoaderContext, source: string): Binding[] {
	const bindings: Binding[] = [];
	const { program } = parseSync(context.resourcePath, source, { preserveParens: false, range: true });
	const { scopes } = analyze(program as never, { ecmaVersion: 2022, ignoreEval: true, sourceType: 'module' });
	const references = new Map(scopes.flatMap(scope => scope.references).map(reference => [reference.identifier as Expression, reference]));
	const variables = scopes.flatMap(scope => scope.variables);
	const tool_name = new RegExp(`["'\`](?:${Object.keys(tools).join('|')})["'\`]`);
	const tool_variables = new Set(variables.filter(variable => tool_name.test(get_code(source, variable) ?? '')));
	const visitor = new Visitor({
		ImportDeclaration(declaration) {
			if (declaration.source.value in tools) emit_warning(context, source, declaration.source, 'cannot locate the addon for');
		},
		CallExpression(call) {
			const { callee, start, end } = call;
			const reference = references.get(get_first_name(callee));
			if (!reference) return;
			const is_tool_call = reference.resolved ? tool_variables.has(reference.resolved) : tool_name.test(source.slice(callee.start, callee.end));
			if (!is_tool_call) return;
			const [called, args] = evaluate_call(context, source, reference.from, call);
			const locate = Object.values(tools).find(tool => tool === called);
			if (!locate) return;
			const binding = args && locate(context.resourcePath, ...args);
			if (binding === undefined) emit_warning(context, source, call, 'cannot locate the addon for');
			else bindings.push({ start, end, binding });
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
	if (definition.type === 'FunctionName') return source.slice(...definition.node.range!);
	// excludes parameters, imports and destructured variables, because their values are unknown
	if (definition.type !== 'Variable' || definition.node.id.type !== 'Identifier' || !definition.node.init) return undefined;
	return source.slice(...definition.node.init.range!);
}

// returns what is called and its arguments, each undefined if it could not be evaluated
function evaluate_call(context: LoaderContext, source: string, scope: Scope, call: CallExpression): [called: unknown, args?: unknown[]] {
	const modules: Record<string, unknown> = { path, 'node:path': path, ...tools };
	const globals = { __dirname: path.dirname(context.resourcePath), path, require: (name: string) => modules[name] };
	const vm_context = create_context(globals, source, scope);
	const [callee, ...args] = [call.callee, ...call.arguments].map(({ start, end }) => source.slice(start, end));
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

function emit_warning(context: LoaderContext, source: string, node: CallExpression | StringLiteral, problem: string) {
	const { start, end } = node;
	const module_name = context.utils.contextify(context.rootContext, context.resourcePath);
	const lines = source.slice(0, start).split('\n');
	const position = `${module_name}:${lines.length}:${lines.at(-1)!.length + 1}`;
	context.emitWarning(new Error(`${position}: ${problem} ${source.slice(start, end)}, so it is not included in the build`));
}

type BindingLocator = (file: string, ...args: unknown[]) => string | undefined;

const tools: Record<string, BindingLocator> = {
	'node-gyp-build': locate_with_node_gyp_build,
};

function locate_with_node_gyp_build(file: string, dir: unknown): string | undefined {
	if (typeof dir !== 'string' || !path.isAbsolute(dir)) return undefined; // relative paths depend on the working directory
	const node_gyp_build = createRequire(file)('node-gyp-build') as NodeGypBuild;
	return node_gyp_build.path(dir);
}
