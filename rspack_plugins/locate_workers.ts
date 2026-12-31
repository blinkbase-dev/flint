import type { LoaderContext } from '@rspack/core';
import type { Scope } from 'eslint-scope';
import type { Program } from 'oxc-parser';

import { createRequire } from 'node:module';
import path from 'node:path';
import url from 'node:url';
import { Visitor } from 'oxc-parser';

import { emit_warning, evaluate_call } from './evaluate_call.ts';

interface Worker {
	start: number;
	end: number;
	request: string;
	options: string;
}

export function locate_workers(context: LoaderContext, source: string, program: Program, scopes: Scope[]): Worker[] {
	const workers: Worker[] = [];
	const references = scopes.flatMap(scope => scope.references);
	const worker_threads = { Worker: Symbol('Worker') };
	const visitor = new Visitor({
		NewExpression(call) {
			const { callee, start, end } = call;
			if (!source.slice(callee.start, callee.end).endsWith('Worker')) return;
			const reference = references.find(({ identifier }) => identifier.range![0] === callee.start);
			if (!reference) return;
			// rspack bundles workers with a url itself, but only if their class is imported as Worker
			if (call.arguments[0]?.type === 'NewExpression' && reference.resolved?.name === 'Worker' && reference.resolved.defs[0]?.type === 'ImportBinding') return;
			const call_without_options = { ...call, arguments: call.arguments.slice(0, 1) }; // the options often hold values that are only known at runtime
			const [called, args] = evaluate_call(context, source, reference.from, call_without_options, { worker_threads, 'node:worker_threads': worker_threads });
			if (called !== worker_threads.Worker) return;
			const target = args?.[0];
			const options = call.arguments[1];
			const is_code = options?.type === 'ObjectExpression' && options.properties.some(({ start, end }) => /^eval:\s*(?:true|!0)$/.test(source.slice(start, end)));
			if (is_code || (target instanceof URL && target.protocol !== 'file:')) return; // these workers have no file
			const file = target instanceof URL ? url.fileURLToPath(target) : target;
			// relative paths depend on the working directory
			if (typeof file !== 'string' || !path.isAbsolute(file)) {
				emit_warning(context, source, call, 'cannot locate the worker for');
				return;
			}
			let worker_file: string;
			try {
				worker_file = createRequire(context.resourcePath).resolve(file); // node also accepts a path without its extension
			} catch {
				emit_warning(context, source, call, 'the worker file is missing for');
				return;
			}
			workers.push({
				start,
				end,
				request: `./${path.relative(path.dirname(context.resourcePath), worker_file).replaceAll(path.sep, '/')}?node_worker`,
				options: options ? source.slice(options.start, options.end) : '',
			});
		},
	});
	visitor.visit(program);
	return workers;
}
