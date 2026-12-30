import type { LoaderContext } from '@rspack/core';
import type { Scope } from 'eslint-scope';
import type { Program } from 'oxc-parser';

import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { Visitor } from 'oxc-parser';

import { evaluate_call } from './evaluate_call.ts';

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
			const target = args?.[0];
			const file = target instanceof URL && target.protocol === 'file:' ? url.fileURLToPath(target) : target;
			const options = call.arguments[1];
			if (called !== worker_threads.Worker || typeof file !== 'string') return;
			if (!path.isAbsolute(file) || !fs.existsSync(file)) return; // relative paths depend on the working directory
			workers.push({
				start,
				end,
				request: `./${path.relative(path.dirname(context.resourcePath), file).replaceAll(path.sep, '/')}?node_worker`,
				options: options ? source.slice(options.start, options.end) : '',
			});
		},
	});
	visitor.visit(program);
	return workers;
}
