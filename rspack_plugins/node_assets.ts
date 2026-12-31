import type { Chunk, Compilation, Compiler } from '@rspack/core';

import path from 'node:path';
import url from 'node:url';

import { get_asset_path, get_modules_dir } from './_lib.ts';
import { node_assets_loader } from './node_assets_loader.ts';

const filter = /(?:\.(?:node|dll|dylib|so(?:\.\d+)*)|bindings|node-gyp-build(?:-optional-packages)?|node-pre-gyp|worker_threads)["'`]/;

export interface NodeAssetsPluginOptions {
	asset_base?: string;
}

export class NodeAssetsPlugin {
	asset_base: string;

	constructor({ asset_base = 'assets' }: NodeAssetsPluginOptions = {}) {
		this.asset_base = asset_base;
	}

	apply(compiler: Compiler): void {
		const { asset_base } = this;
		const { RuntimeGlobals } = compiler.rspack;
		const { parser, rules } = compiler.options.module;
		const proxy = url.fileURLToPath(new URL('_proxy.ts', import.meta.url));
		parser.javascript = { createRequire: true, ...parser.javascript }; // includes the packages loaded with createRequire
		rules.push({
			test: /\.(?:node|[cm]?[jt]sx?)$/,
			enforce: 'post', // runs after the other loaders, so typescript is already compiled
			use: [{ loader: proxy, options: { loader: node_assets_loader, asset_base }, codeFilter: filter }], // addons aren't valid utf-8, so the filter lets them through
		}, {
			resourceQuery: /^\?node_worker$/,
			enforce: 'post',
			type: 'javascript/esm', // the generated code is an es module even if the package is not
			use: [{ loader: proxy, options: { loader: node_assets_loader, asset_base } }],
		}, {
			test: /\.(?:dll|dylib|so(?:\.\d+)*)$/i,
			dependency: { not: ['url'] },
			use: [{ loader: proxy, options: { loader: node_assets_loader, asset_base } }], // some packages refer to a shared library in their code
		}, {
			test: /\.(?:dll|dylib|so(?:\.\d+)*)$/i,
			dependency: 'url',
			type: 'asset/resource',
			generator: { filename: ({ filename = '' }) => get_library_filename(compiler.context, asset_base, filename) },
		});
		compiler.hooks.compilation.tap(NodeAssetsPlugin.name, (compilation) => {
			compilation.hooks.runtimeRequirementInTree.for(RuntimeGlobals.require).tap(NodeAssetsPlugin.name, (chunk) => {
				compilation.addRuntimeModule(chunk, create_runtime_module(compilation, chunk, asset_base));
			});
		});
	}
}

// makes rspack write the library to the same file as the loader instead of adding a second copy
function get_library_filename(project_dir: string, asset_base: string, filename: string) {
	const file = path.resolve(project_dir, filename);
	return path.posix.join(asset_base, get_asset_path(project_dir, get_modules_dir(file), file));
}

function create_runtime_module(compilation: Compilation, chunk: Chunk, asset_base: string) {
	const { compiler } = compilation;
	const { RuntimeGlobals, RuntimeModule } = compiler.rspack;
	const { JavascriptModulesPlugin } = compiler.rspack.javascript;
	const mod = new RuntimeModule('node_assets');
	mod.generate = () => {
		const { module, path: output_dir = '' } = compilation.outputOptions;
		const template = JavascriptModulesPlugin.getChunkFilenameTemplate(chunk, compilation.outputOptions);
		const filename = compilation.getPath(template ?? '', { chunk });
		const chunk_dir = path.dirname(path.join(output_dir, filename));
		const asset_dir = path.join(output_dir, asset_base);
		const relative = path.relative(chunk_dir, asset_dir).replaceAll(path.sep, '/');
		return `${RuntimeGlobals.require}.ab = ${module ? 'import.meta.dirname' : '__dirname'} + "/${relative}/";`;
	};
	return mod;
}
