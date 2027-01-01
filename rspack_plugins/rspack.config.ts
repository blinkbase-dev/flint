import type { Configuration } from '@rspack/core';

import path from 'node:path';

import { DtsPlugin } from './dts.ts';
import { NodeAssetsPlugin } from './node_assets.ts';

// matches every warning except those about a missing addon for a platform we support
const unsupported_platform = /^(?!.*Can't resolve '@oxc-parser\/binding-(?:darwin-(?:arm64|x64)|linux-(?:arm64|x64)-(?:gnu|musl)|win32-(?:arm64|x64)-msvc)['/])/s;

const config: Configuration = {
	entry: { dts: './dts.ts', node_assets: './node_assets.ts', run_script: './run_script.ts', server_config: './server_config.ts' },
	output: {
		path: path.join(import.meta.dirname, '.build'),
		clean: true,
		filename: ({ chunk }) => chunk?.name ? '[name].js' : 'chunks/[id].js',
		assetModuleFilename: '[name].js',
		library: { type: 'modern-module' },
		module: true,
	},
	target: 'node24',
	mode: 'production',
	externals: ['@rspack/core', 'vite-plus/pack'],
	devtool: false,
	ignoreWarnings: [{ module: /[\\/]oxc-parser[\\/]/, message: unsupported_platform }],
	optimization: {
		chunkIds: 'named',
		minimize: false, // the plugin finds the addon by its code when the output is bundled again
		runtimeChunk: { name: 'chunks/runtime' }, // one runtime for all entries
	},
	plugins: [new DtsPlugin(), new NodeAssetsPlugin()],
	module: {
		rules: [{
			test: /\.ts$/,
			loader: 'builtin:swc-loader',
			options: { jsc: { parser: { syntax: 'typescript' } } },
			parser: { createRequire: false },
		}],
		parser: { javascript: { url: 'new-url-relative' } }, // keeps the urls in a form that can be bundled again
	},
};

export default config;
