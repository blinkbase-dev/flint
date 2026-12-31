/* oxlint-disable vitest/no-conditional-expect */
import type { Stats } from '@rspack/core';

import { rspack } from '@rspack/core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { expect, onTestFinished, test, vi } from 'vite-plus/test';

import { NodeAssetsPlugin } from './node_assets.ts';

const cases_dir = path.join(import.meta.dirname, '_tests_unit');
const cases = fs.readdirSync(cases_dir, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name);

test.each(cases)('%s', async (name) => {
	if (name === 'node_gyp_build_timeout') _shorten_time_limit();
	const case_dir = path.join(cases_dir, name);
	const output_dir = fs.mkdtempSync(path.join(os.tmpdir(), `${name}_`));
	onTestFinished(() => fs.rmSync(output_dir, { recursive: true, force: true }));
	const stats = await build(case_dir, output_dir);
	await expect(get_output(case_dir, stats)).toMatchFileSnapshot(path.join(case_dir, 'output.js'));
	await expect(get_output_files(case_dir, output_dir, stats)).toMatchFileSnapshot(path.join(case_dir, 'output_files.txt'));
	// a case without warnings needs no output_warnings.txt
	const expects_warnings = fs.existsSync(path.join(case_dir, 'output_warnings.txt'));
	if (expects_warnings || stats.hasWarnings()) await expect(get_output_warnings(stats)).toMatchFileSnapshot(path.join(case_dir, 'output_warnings.txt'));
});

// stops code that never finishes after 100 ms instead of 10 seconds
function _shorten_time_limit() {
	const { runInContext } = vm;
	const spy = vi.spyOn(vm, 'runInContext').mockImplementation((code, context) => runInContext(code, context, { timeout: 100 }) as unknown);
	onTestFinished(() => spy.mockRestore());
}

async function build(case_dir: string, output_dir: string) {
	const { promise, resolve, reject } = Promise.withResolvers<Stats>();
	const compiler = rspack({
		entry: './input.js',
		output: { path: output_dir, filename: 'main.js', assetModuleFilename: '[name][ext]' },
		target: 'node',
		mode: 'development',
		context: case_dir,
		devtool: false,
		plugins: [new NodeAssetsPlugin()],
	});
	compiler.run((error, stats) => {
		compiler.close(() => {
			if (stats && !stats.hasErrors()) resolve(stats);
			else reject(error ?? new Error(stats?.toString('errors-only')));
		});
	});
	return promise;
}

// returns the code of every input file that the loader changed
function get_output(case_dir: string, stats: Stats) {
	const { modules = [] } = stats.toJson({ all: false, modules: true, source: true });
	const sections = modules.flatMap(({ name, source }) => {
		if (!name?.startsWith('./')) return []; // the names of input files start with ./, unlike those of runtime and external modules
		if (name.endsWith('|sync')) return []; // rspack adds a module for the whole folder when a path is only known at runtime
		const input = fs.readFileSync(path.join(case_dir, name.replace(/\?.*/, '')), 'utf8'); // the name may end with a query
		const output = String(source);
		return output === input ? [] : output;
	});
	return sections.sort().join('\n').replaceAll('\r\n', '\n'); // git may check out the input files with crlf on windows
}

// returns every output file together with the input files it was made from
function get_output_files(case_dir: string, output_dir: string, stats: Stats) {
	const { chunks = [] } = stats.toJson({ all: false, chunks: true, chunkModules: true });
	const input_files = list_files(case_dir);
	const output_files = list_files(output_dir).filter(file => file !== 'main.js');
	const lines = output_files.map((output_file) => {
		const chunk = chunks.find(({ files }) => files?.includes(output_file));
		const content = fs.readFileSync(path.join(output_dir, output_file));
		const copied_files = input_files.filter(input_file => content.equals(fs.readFileSync(path.join(case_dir, input_file))));
		const bundled_files = chunk?.modules?.flatMap(({ name }) => name?.startsWith('./') ? [name.slice(2)] : []);
		return `${(bundled_files ?? copied_files).join(' | ') || 'unknown'} -> ${output_file}\n`;
	});
	return lines.sort().join('');
}

// returns every warning without the path of the loader, which differs between machines
function get_output_warnings(stats: Stats) {
	const { warnings = [] } = stats.toJson({ all: false, warnings: true, colors: false });
	return warnings.map(({ message }) => message.replace(/ \(from .*\)/, '').replaceAll(/^ {2}/gm, '')).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).join('');
}

function list_files(dir: string) {
	const entries = fs.readdirSync(dir, { recursive: true, withFileTypes: true });
	const files = entries.filter(entry => entry.isFile()).map(entry => path.relative(dir, path.join(entry.parentPath, entry.name)));
	return files.map(file => file.replaceAll(path.sep, '/'));
}
