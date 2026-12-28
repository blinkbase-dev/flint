import type { Stats } from '@rspack/core';

import { rspack } from '@rspack/core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { NodeAssetsPlugin } from './node_assets.ts';

const cases_dir = path.join(import.meta.dirname, '_tests_unit');
const cases = fs.readdirSync(cases_dir, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name);

test.each(cases)('%s', async (name) => {
	const case_dir = path.join(cases_dir, name);
	const output_dir = fs.mkdtempSync(path.join(os.tmpdir(), `${name}_`));
	onTestFinished(() => fs.rmSync(output_dir, { recursive: true, force: true }));
	const stats = await build(case_dir, output_dir);
	await expect(get_output(case_dir, stats)).toMatchFileSnapshot(path.join(case_dir, 'output.js'));
	await expect(get_output_files(case_dir, output_dir)).toMatchFileSnapshot(path.join(case_dir, 'output_files.txt'));
});

async function build(case_dir: string, output_dir: string) {
	const { promise, resolve, reject } = Promise.withResolvers<Stats>();
	const compiler = rspack({
		entry: './input.js',
		output: { path: output_dir, filename: 'main.js' },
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
		const input = fs.readFileSync(path.join(case_dir, name), 'utf8');
		const output = String(source);
		return output === input ? [] : `${output}\n`;
	});
	return sections.sort().join('\n');
}

// returns every copied file together with the input file that has the same content
function get_output_files(case_dir: string, output_dir: string) {
	const input_files = list_files(case_dir);
	const output_files = list_files(output_dir).filter(file => file !== 'main.js');
	const lines = output_files.map((output_file) => {
		const content = fs.readFileSync(path.join(output_dir, output_file));
		const sources = input_files.filter(input_file => content.equals(fs.readFileSync(path.join(case_dir, input_file))));
		return `${sources.join(' | ') || 'unknown'} -> ${output_file}\n`;
	});
	return lines.sort().join('');
}

function list_files(dir: string) {
	const entries = fs.readdirSync(dir, { recursive: true, withFileTypes: true });
	const files = entries.filter(entry => entry.isFile()).map(entry => path.relative(dir, path.join(entry.parentPath, entry.name)));
	return files.map(file => file.replaceAll(path.sep, '/'));
}
