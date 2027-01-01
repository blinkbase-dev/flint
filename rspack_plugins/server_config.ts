import type { Configuration } from '@rspack/core';

import { rspack } from '@rspack/core';
import path from 'node:path';
import url from 'node:url';

import { NodeAssetsPlugin } from './node_assets.ts';
import { RunScriptPlugin } from './run_script.ts';

type Entry = Configuration['entry'];
type EntryName<E> = E extends () => infer R ? EntryName<Awaited<R>>
	: E extends string | string[] ? 'main'
	: Extract<keyof E, string>;

export interface ServerConfigOptions<E extends Entry = Entry> {
	entry: E;
	mode: 'development' | 'production';
	config_path: string;
	start_entries?: EntryName<E>[];
	transpile_packages?: (string | RegExp)[];
	minimize?: boolean;
}

export function get_server_config<E extends Entry>({ entry, mode, config_path, start_entries, transpile_packages = [], minimize = false }: ServerConfigOptions<E>): Configuration {
	const is_dev = mode === 'development';
	const project_path = path.dirname(config_path);
	const tsconfig_path = path.join(project_path, 'tsconfig.json');
	return {
		entry,
		output: {
			path: path.join(project_path, is_dev ? 'node_modules/.flint/build' : '.flint/build'),
			clean: true,
			publicPath: is_dev ? 'auto' : undefined,
			filename: '[name].js',
			module: true,
		},
		target: 'node24',
		mode,
		cache: is_dev && { type: 'persistent', buildDependencies: [import.meta.filename, config_path, tsconfig_path] },
		context: project_path,
		optimization: { minimize, emitOnErrors: false }, // output of a failed build breaks hot reload
		resolve: { extensions: ['...', '.ts'], tsConfig: tsconfig_path },
		plugins: [
			new rspack.ProgressPlugin(),
			new NodeAssetsPlugin(),
			is_dev && new rspack.HotModuleReplacementPlugin(),
			is_dev && new rspack.EntryPlugin(project_path, url.fileURLToPath(new URL('_hot_client.ts', import.meta.url)), { name: undefined }), // no name adds it to every entry
			is_dev && new RunScriptPlugin({ start_entries }),
		],
		module: {
			rules: [{
				test: /\.[cm]?ts$/,
				exclude: { and: [/[\\/]node_modules[\\/]/], not: transpile_packages.map(name => new RegExp(name)) },
				loader: 'builtin:swc-loader',
				options: { jsc: { parser: { syntax: 'typescript' } } },
			}],
		},
	};
}
