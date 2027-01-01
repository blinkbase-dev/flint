import type { Stats } from '@rspack/core';

import { rspack } from '@rspack/core';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, onTestFinished, test } from 'vite-plus/test';

import { NodeAssetsPlugin } from './node_assets.ts';

const cases_dir = path.join(import.meta.dirname, '_tests_integration');
const cases = fs.readdirSync(cases_dir).filter(name => /\.[jt]s$/.test(name));

// some packages look for files one folder above the bundle, which must be readable too
describe.each(['dist/main.cjs', 'dist/main.mjs'])('%s', (output_file) => {
	test.each(cases)('%s', { tags: ['ecosystem'], timeout: 60_000 }, async (name) => {
		// the temporary path may contain a symbolic link or a short name, which the permission model does not resolve
		const output_dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), `${name}_`)));
		onTestFinished(() => fs.rmSync(output_dir, { recursive: true, force: true }));
		await build(name, output_dir, output_file);
		await expect(run(output_dir, output_file)).resolves.toBeDefined();
	});
});

async function build(name: string, output_dir: string, output_file: string) {
	const { promise, resolve, reject } = Promise.withResolvers<Stats>();
	const compiler = rspack({
		entry: `./${name}`,
		output: { path: output_dir, filename: output_file, module: output_file.endsWith('.mjs') },
		target: 'node',
		mode: 'production',
		context: cases_dir,
		plugins: [new NodeAssetsPlugin()],
		module: { rules: [{ test: /\.ts$/, loader: 'builtin:swc-loader', options: { jsc: { parser: { syntax: 'typescript' } } } }] },
	});
	compiler.run((error, stats) => {
		compiler.close(() => {
			if (stats && !stats.hasErrors()) resolve(stats);
			else reject(error ?? new Error(stats?.toString('errors-only')));
		});
	});
	return promise;
}

// the app can only access its output, so it fails if it still needs node_modules
async function run(output_dir: string, output_file: string) {
	const permissions = ['--permission', `--allow-fs-read=${output_dir}`, `--allow-fs-write=${output_dir}`, '--allow-addons', '--allow-worker'];
	return promisify(execFile)(process.execPath, [...permissions, path.join(output_dir, output_file)], { cwd: output_dir, timeout: 30_000 });
}
