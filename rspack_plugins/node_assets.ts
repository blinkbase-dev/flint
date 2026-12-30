import type { Chunk, Compilation, Compiler } from '@rspack/core';

import path from 'node:path';

const filter = /(?:\.node|bindings|node-gyp-build(?:-optional-packages)?|node-pre-gyp|worker_threads)["'`]/;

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
		const loader = path.join(import.meta.dirname, `node_assets_loader${path.extname(import.meta.filename)}`);
		parser.javascript = { createRequire: true, ...parser.javascript }; // includes the packages loaded with createRequire
		rules.push({
			test: /\.(?:node|[cm]?[jt]sx?)$/,
			enforce: 'post', // runs after the other loaders, so typescript is already compiled
			use: [{ loader, options: { asset_base }, codeFilter: filter }], // addons aren't valid utf-8, so the filter lets them through
		}, {
			resourceQuery: /^\?node_worker$/,
			enforce: 'post',
			type: 'javascript/esm', // the generated code is an es module even if the package is not
			use: [{ loader, options: { asset_base } }],
		}, {
			test: /\.(?:dll|dylib|so(?:\.\d+)*)$/i,
			type: 'asset/resource', // some packages refer to a shared library in their code
			generator: { emit: false }, // it is already copied together with the addon
		});
		compiler.hooks.compilation.tap(NodeAssetsPlugin.name, (compilation) => {
			compilation.hooks.runtimeRequirementInTree.for(RuntimeGlobals.require).tap(NodeAssetsPlugin.name, (chunk) => {
				compilation.addRuntimeModule(chunk, create_runtime_module(compilation, chunk, asset_base));
			});
		});
	}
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
