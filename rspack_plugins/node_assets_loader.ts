import type { LoaderContext, LoaderDefinition } from '@rspack/core';

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import type { PackageManifest } from './_types.ts';

import { inline_bindings } from './locate_bindings.ts';

const node_pre_gyp = /[\\/]@mapbox[\\/]node-pre-gyp[\\/]lib[\\/]node-pre-gyp\.js$/;
const shared_library = /\.(?:dll|dylib|so(?:\.\d+)*)$/i;

interface LoaderOptions {
	asset_base: string;
}

const node_assets_loader: LoaderDefinition<LoaderOptions> = function (source, map) {
	if (this.resourcePath.endsWith('.node')) this.callback(undefined, load_addon(this, source));
	else if (node_pre_gyp.test(this.resourcePath)) this.callback(undefined, "exports.find = () => '';"); // the paths it finds are already in the code
	else this.callback(undefined, ...inline_bindings(this, source.toString(), map));
};

export const raw = true; // passes the source as a buffer even though its type is string, because addons are binary

// oxlint-disable-next-line import/no-default-export
export default node_assets_loader;

function load_addon(context: LoaderContext<LoaderOptions>, source: string) {
	const { resourcePath, rootContext } = context;
	const { asset_base } = context.getOptions();
	const modules_dir = get_modules_dir(resourcePath);
	const asset_path = get_asset_path(rootContext, modules_dir, resourcePath);
	context.emitFile(path.posix.join(asset_base, asset_path), source);
	for (const file of find_shared_libraries(modules_dir, resourcePath)) {
		context.addDependency(file);
		context.emitFile(path.posix.join(asset_base, get_asset_path(rootContext, modules_dir, file)), fs.readFileSync(file));
	}
	return `module.exports = __non_webpack_require__(__webpack_require__.ab + "${asset_path}");`;
}

function get_modules_dir(file: string) {
	const segments = file.split(path.sep);
	return segments.slice(0, segments.lastIndexOf('node_modules') + 1).join(path.sep) || path.dirname(file);
}

function get_asset_path(project_dir: string, modules_dir: string, file: string) {
	const id = path.relative(project_dir, modules_dir).replaceAll(path.sep, '/');
	const hash = createHash('sha256').update(id).digest('hex').slice(0, 8); // prevents different versions of the same package from overwriting each other
	return `${hash}/${path.relative(modules_dir, file).replaceAll(path.sep, '/')}`;
}

function find_shared_libraries(modules_dir: string, addon_file: string) {
	// the folder may be the project root, where a recursive search would cover the whole project
	if (path.basename(modules_dir) !== 'node_modules') return list_shared_libraries(modules_dir, false);
	const [scope = '', name = ''] = path.relative(modules_dir, addon_file).split(path.sep);
	const package_dir = path.join(modules_dir, scope, scope.startsWith('@') ? name : '');
	const manifest = path.join(package_dir, 'package.json');
	const { dependencies, optionalDependencies } = (fs.existsSync(manifest) ? JSON.parse(fs.readFileSync(manifest, 'utf8')) : {}) as PackageManifest; // generated folders such as .prisma have no package.json
	const dependency_dirs = Object.keys({ ...dependencies, ...optionalDependencies }).map(dependency => path.join(modules_dir, dependency));
	return [package_dir, ...dependency_dirs].filter(dir => fs.existsSync(dir)).flatMap(dir => list_shared_libraries(dir, true));
}

function list_shared_libraries(dir: string, recursive: boolean) {
	const files = fs.readdirSync(dir, { recursive, encoding: 'utf8' });
	return files.filter(file => shared_library.test(file)).map(file => path.join(dir, file));
}
