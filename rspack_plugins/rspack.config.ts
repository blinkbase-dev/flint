import type { Configuration } from '@rspack/core';

import path from 'node:path';

import { NodeAssetsPlugin } from './node_assets.ts';

// matches every warning except those about a missing addon for a platform we support
const unsupported_platform = /^(?!.*Can't resolve '@oxc-parser\/binding-(?:darwin-(?:arm64|x64)|linux-(?:arm64|x64)-(?:gnu|musl)|win32-(?:arm64|x64)-msvc)['/])/s;

const config: Configuration = {
	entry: { node_assets: './node_assets.ts' },
	output: {
		path: path.join(import.meta.dirname, '.build'),
		clean: true,
		filename: '[name].js',
		assetModuleFilename: '[name]_[contenthash:8].mjs',
		library: { type: 'modern-module' },
		module: true,
	},
	target: 'node24',
	mode: 'production',
	devtool: false,
	ignoreWarnings: [{ module: /[\\/]oxc-parser[\\/]/, message: unsupported_platform }],
	optimization: { minimize: false }, // the plugin finds the addon by its code when the output is bundled again
	plugins: [new NodeAssetsPlugin()],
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
