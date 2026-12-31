import type { LoaderContext, LoaderDefinition, RawSourceMap } from '@rspack/core';

import { analyze } from 'eslint-scope';
import fs from 'node:fs';
import path from 'node:path';
import { parseSync } from 'oxc-parser';

import type { PackageManifest } from './_types.ts';

import { get_asset_path, get_modules_dir } from './_lib.ts';
import { locate_bindings, shared_library } from './locate_bindings.ts';
import { locate_workers } from './locate_workers.ts';

const node_pre_gyp = /[\\/]@mapbox[\\/]node-pre-gyp[\\/]/;

interface LoaderOptions {
	asset_base: string;
}

export const node_assets_loader: LoaderDefinition<LoaderOptions> = function (source, map) {
	if (this.resourcePath.endsWith('.node')) this.callback(undefined, load_addon(this, source));
	else if (shared_library.test(this.resourcePath)) this.callback(undefined, load_library(this, source));
	else if (this.resourceQuery === '?node_worker') this.callback(undefined, load_worker(this));
	else if (node_pre_gyp.test(this.resourcePath)) this.callback(undefined, "exports.find = () => '';\n"); // the paths it finds are already in the code
	else this.callback(undefined, ...inline_assets(this, source.toString(), map));
};

function load_addon(context: LoaderContext<LoaderOptions>, source: string) {
	const { resourcePath, resourceQuery, rootContext } = context;
	const { asset_base } = context.getOptions();
	const is_bundled = resourceQuery === '?node_bundle';
	const modules_dir = get_modules_dir(resourcePath, is_bundled);
	const asset_path = get_asset_path(rootContext, modules_dir, resourcePath);
	context.emitFile(path.posix.join(asset_base, asset_path), source);
	for (const file of is_bundled ? _list_shared_libraries(modules_dir, true) : _find_shared_libraries(modules_dir, resourcePath)) {
		context.addDependency(file);
		context.emitFile(path.posix.join(asset_base, get_asset_path(rootContext, modules_dir, file)), fs.readFileSync(file));
	}
	return `module.exports = __non_webpack_require__(__webpack_require__.ab + "${asset_path}");\n`;
}

// returns the path of the copied library, because only addons can be loaded with require
function load_library(context: LoaderContext<LoaderOptions>, source: string) {
	const { resourcePath, rootContext } = context;
	const { asset_base } = context.getOptions();
	const asset_path = get_asset_path(rootContext, get_modules_dir(resourcePath), resourcePath);
	context.emitFile(path.posix.join(asset_base, asset_path), source);
	return `module.exports = __webpack_require__.ab + "${asset_path}";\n`;
}

function _find_shared_libraries(modules_dir: string, addon_file: string) {
	// the folder may be the project root, where a recursive search would cover the whole project
	if (path.basename(modules_dir) !== 'node_modules') return _list_shared_libraries(modules_dir, false);
	const [scope = '', name = ''] = path.relative(modules_dir, addon_file).split(path.sep);
	const package_dir = path.join(modules_dir, scope, scope.startsWith('@') ? name : '');
	const manifest = path.join(package_dir, 'package.json');
	const { dependencies, optionalDependencies } = (fs.existsSync(manifest) ? JSON.parse(fs.readFileSync(manifest, 'utf8')) : {}) as PackageManifest; // generated folders such as .prisma have no package.json
	const dependency_dirs = Object.keys({ ...dependencies, ...optionalDependencies }).map(dependency => path.join(modules_dir, dependency));
	return [package_dir, ...dependency_dirs].filter(dir => fs.existsSync(dir)).flatMap(dir => _list_shared_libraries(dir, true));
}

function _list_shared_libraries(dir: string, recursive: boolean) {
	const files = fs.readdirSync(dir, { recursive, encoding: 'utf8' });
	return files.filter(file => shared_library.test(file)).map(file => path.join(dir, file));
}

// rspack only bundles a worker when its class is imported and its path is a url
function load_worker(context: LoaderContext) {
	return [
		'import { Worker } from "node:worker_threads";',
		`export default options => new Worker(new URL("./${path.basename(context.resourcePath)}", import.meta.url), options);`,
		'',
	].join('\n');
}

function inline_assets(context: LoaderContext, source: string, map?: string | RawSourceMap): [string, (string | RawSourceMap)?] {
	const { _compiler, resourcePath } = context;
	const { OriginalSource, ReplaceSource, SourceMapSource } = _compiler.rspack.sources;
	const { module, program } = parseSync(resourcePath, source, { preserveParens: false, range: true });
	const { scopes } = analyze(program as never, { ecmaVersion: 2022, ignoreEval: true, sourceType: 'module' });
	const bindings = locate_bindings(context, source, program, scopes);
	const workers = locate_workers(context, source, program, scopes);
	if (bindings.length === 0 && workers.length === 0) return [source, map];
	const require_name = module.hasModuleSyntax ? '__create_require(import.meta.url)' : 'require'; // rspack ignores require in es modules
	const output = new ReplaceSource(map ? new SourceMapSource(source, resourcePath, map) : new OriginalSource(source, resourcePath));
	for (const { start, end, request } of bindings) {
		const code = `${require_name}("${request}")`;
		const is_bundled = request.endsWith('?node_bundle');
		output.replace(start, end - 1, is_bundled ? `(__webpack_require__, ${code})` : code); // rspack only renames the function of the earlier build if the code still uses it
	}
	for (const { start, end, request, options } of workers) output.replace(start, end - 1, `${require_name}("${request}").default(${options})`);
	if (module.hasModuleSyntax) output.insert(source.length, '\nimport { createRequire as __create_require } from "node:module";\n'); // added at the end to keep the line numbers
	const result = output.sourceAndMap();
	return [result.source.toString(), result.map ?? undefined];
}
