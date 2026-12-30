import type { LoaderContext } from '@rspack/core';
import type { Scope, Variable } from 'eslint-scope';
import type { CallExpression, NewExpression } from 'oxc-parser';

import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import url from 'node:url';
import vm from 'node:vm';

// returns what is called and its arguments, each undefined if it could not be evaluated
export function evaluate_call(context: LoaderContext, source: string, scope: Scope, call: CallExpression | NewExpression, module_stubs: Record<string, unknown>): [called: unknown, args?: unknown[]] {
	const dirname = path.dirname(context.resourcePath);
	const load_module = Object.assign((name: string) => modules[name], { resolve: createRequire(context.resourcePath).resolve });
	const module = { createRequire: () => load_module };
	const modules: Record<string, unknown> = { fs, 'node:fs': fs, module, 'node:module': module, path, 'node:path': path, url, 'node:url': url, ...module_stubs };
	const import_meta = { dirname, filename: context.resourcePath, url: url.pathToFileURL(context.resourcePath).href };
	const process = { arch: os.arch(), platform: os.platform() }; // excludes values such as environment variables, which are only known at runtime
	const globals = { __dirname: dirname, __filename: context.resourcePath, import_meta, import_module: load_module, path, process, require: load_module, URL };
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
		emit_warning(context, source, call, 'timed out after 10 seconds while locating the file for');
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

// returns the code of the value or function, or undefined if the variable may have another value
export function get_code(source: string, variable: Variable): string | undefined {
	const [definition] = variable.defs;
	const reassigned = variable.references.some(reference => reference.isWrite() && !reference.init);
	// var and function can declare the same variable more than once, each time with another value
	if (variable.defs.length !== 1 || !definition || reassigned) return undefined;
	// import { join } from 'path' becomes import_module("path").join, because es modules may define their own require
	if (definition.type === 'ImportBinding') {
		const imported = `import_module("${definition.parent.source.value}")`;
		return definition.node.type === 'ImportSpecifier' ? `${imported}.${source.slice(...definition.node.imported.range!)}` : imported;
	}
	if (definition.type === 'FunctionName') return source.slice(...definition.node.range!);
	// the values of parameters are unknown
	if (definition.type !== 'Variable' || !definition.node.init) return undefined;
	const code = source.slice(...definition.node.init.range!);
	if (definition.node.id.type === 'Identifier') return code;
	if (definition.node.id.type !== 'ObjectPattern') return undefined;
	// const { join } = require('path') becomes (require('path')).join, while default values and nested patterns are left out
	for (const property of definition.node.id.properties) {
		if (property.type === 'Property' && !property.computed && property.value === definition.name) return `(${code}).${source.slice(...property.key.range!)}`;
	}
	return undefined;
}

export function emit_warning(context: LoaderContext, source: string, call: CallExpression | NewExpression, problem: string) {
	const { start, end } = call;
	const module_name = context.utils.contextify(context.rootContext, context.resourcePath);
	const lines = source.slice(0, start).split('\n');
	const position = `${module_name}:${lines.length}:${lines.at(-1)!.length + 1}`;
	const code = call.arguments.length > 1 ? `${source.slice(start, call.arguments[0]!.end)}, …)` : source.slice(start, end); // the other arguments may be long
	context.emitWarning(new Error(`${position}: ${problem} ${code}, so it is not included in the build`));
}
