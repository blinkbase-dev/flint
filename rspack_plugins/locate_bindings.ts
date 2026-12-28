import type { LoaderContext, RawSourceMap } from '@rspack/core';
import type { CallExpression, Expression } from 'oxc-parser';

import { createRequire } from 'node:module';
import path from 'node:path';
import { parseSync, Visitor } from 'oxc-parser';

import type { NodeGypBuild } from './_types.ts';

export function inline_bindings(context: LoaderContext, source: string, map?: string | RawSourceMap): [string, (string | RawSourceMap)?] {
	const { _compiler, resourcePath } = context;
	const { OriginalSource, ReplaceSource, SourceMapSource } = _compiler.rspack.sources;
	const bindings = locate_bindings(resourcePath, source);
	if (bindings.length === 0) return [source, map];
	const output = new ReplaceSource(map ? new SourceMapSource(source, resourcePath, map) : new OriginalSource(source, resourcePath));
	for (const { start, end, file } of bindings) {
		const request = path.relative(path.dirname(resourcePath), file).replaceAll(path.sep, '/');
		output.replace(start, end - 1, `require("./${request}")`);
	}
	const result = output.sourceAndMap();
	return [result.source.toString(), result.map ?? undefined];
}

interface Binding {
	start: number;
	end: number;
	file: string;
}

function locate_bindings(file: string, source: string): Binding[] {
	const bindings: Binding[] = [];
	const { program } = parseSync(file, source);
	const visitor = new Visitor({
		CallExpression(call) {
			const { callee, start, end } = call;
			if (!is_require(callee, 'node-gyp-build') || !has_dirname(call)) return;
			const node_gyp_build = createRequire(file)('node-gyp-build') as NodeGypBuild;
			bindings.push({ start, end, file: node_gyp_build.path(path.dirname(file)) });
		},
	});
	visitor.visit(program);
	return bindings;
}

function is_require(node: Expression, name: string) {
	if (node.type !== 'CallExpression' || node.callee.type !== 'Identifier' || node.callee.name !== 'require') return false;
	const [request] = node.arguments;
	return request?.type === 'Literal' && request.value === name;
}

function has_dirname({ arguments: [dir] }: CallExpression) {
	return dir?.type === 'Identifier' && dir.name === '__dirname';
}
