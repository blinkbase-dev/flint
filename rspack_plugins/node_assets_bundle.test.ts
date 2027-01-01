import type { Configuration, Stats } from '@rspack/core';

import { rspack } from '@rspack/core';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { beforeAll, expect, test } from 'vite-plus/test';

import config from './rspack.config.ts';
import { get_server_config } from './server_config.ts';

const cases_dir = path.join(import.meta.dirname, '_tests_integration');
const platforms = ['darwin-arm64', 'darwin-x64', 'linux-arm64-gnu', 'linux-arm64-musl', 'linux-x64-gnu', 'linux-x64-musl', 'win32-arm64-msvc', 'win32-x64-msvc'];
const addons = platforms.map(platform => `parser.${platform}.node`);

const output_dir = path.join(fs.realpathSync.native(os.tmpdir()), 'node_assets_bundle');
const first_build = path.join(output_dir, 'first', 'node_assets.js');

beforeAll(async () => {
	fs.rmSync(output_dir, { recursive: true, force: true }); // not removed at the end, because windows locks a loaded addon until the process ends
	const stats = await build({ ...config, output: { ...config.output, path: path.dirname(first_build) }, context: import.meta.dirname });
	if (stats.hasWarnings()) throw new Error(stats.toString('errors-warnings'));
}, 60_000);

test('first build', { tags: ['ecosystem'], timeout: 60_000 }, async () => {
	expect(list_files(path.dirname(first_build))).toEqual(expect.arrayContaining(['_proxy.js', 'dts.d.ts', 'dts.js', 'node_assets.d.ts', 'node_assets.js', ...addons]));
	await expect(bundle_and_run_apps(first_build, ['bcrypt.js', 'thread_stream.ts'])).resolves.toBeDefined();
});

test.each(['esm/main.mjs', 'commonjs/main.cjs'])('second build %s', { tags: ['ecosystem'], timeout: 60_000 }, async (output_file) => {
	const second_build = path.join(output_dir, output_file);
	const { NodeAssetsPlugin } = createRequire(import.meta.url)(first_build) as typeof import('./node_assets.ts');
	const is_esm = output_file.endsWith('.mjs');
	const stats = await build({
		entry: first_build,
		output: {
			path: path.dirname(second_build),
			filename: path.basename(second_build),
			assetModuleFilename: '[name][ext]',
			library: { type: is_esm ? 'modern-module' : 'commonjs2' },
			module: is_esm,
		},
		target: 'node',
		mode: 'production',
		context: path.dirname(first_build),
		plugins: [new NodeAssetsPlugin()],
	});
	expect(stats.toJson({ all: false, warnings: true }).warnings).toEqual([]);
	expect(list_files(path.dirname(second_build))).toEqual(['_proxy.js', path.basename(output_file), ...addons]);
	await expect(bundle_and_run_apps(second_build, ['bcrypt.js', 'thread_stream.ts'])).resolves.toBeDefined();
});

test('second build of shared libraries', { tags: ['ecosystem'], timeout: 60_000 }, async () => {
	const library_dir = path.join(output_dir, 'library');
	await build({ ...config, entry: { sharp: './sharp.js' }, output: { ...config.output, path: library_dir }, context: cases_dir });
	await expect(bundle_and_run_apps(first_build, ['sharp.js'], library_dir)).resolves.toBeDefined();
});

async function bundle_and_run_apps(plugin_file: string, names: string[], dir = cases_dir) {
	const { NodeAssetsPlugin } = createRequire(import.meta.url)(plugin_file) as typeof import('./node_assets.ts');
	return Promise.all(names.map(async (name) => {
		const output_dir = path.join(path.dirname(plugin_file), 'apps', name);
		const config = get_server_config({ entry: { main: path.join(dir, name) }, mode: 'production', config_path: import.meta.filename });
		await build({ ...config, output: { ...config.output, path: path.join(output_dir, 'dist') }, plugins: [new NodeAssetsPlugin()] });
		const permissions = ['--permission', `--allow-fs-read=${output_dir}`, `--allow-fs-write=${output_dir}`, '--allow-addons', '--allow-worker'];
		return promisify(execFile)(process.execPath, [...permissions, path.join(output_dir, 'dist/main.js')], { cwd: output_dir, timeout: 30_000 });
	}));
}

async function build(options: Configuration) {
	const { promise, resolve, reject } = Promise.withResolvers<Stats>();
	const compiler = rspack(options);
	compiler.run((error, stats) => {
		compiler.close(() => {
			if (stats && !stats.hasErrors()) resolve(stats);
			else reject(error ?? new Error(stats?.toString('errors-only')));
		});
	});
	return promise;
}

function list_files(dir: string) {
	const entries = fs.readdirSync(dir, { recursive: true, withFileTypes: true });
	return entries.filter(entry => entry.isFile()).map(entry => entry.name).sort();
}
