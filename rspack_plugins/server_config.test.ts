import type { ChildProcess } from 'node:child_process';

import { fork } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vite-plus/test';

const rspack_dir = path.dirname(createRequire(import.meta.url).resolve('@rspack/cli/package.json'));

let project_dir: string;
let rspack: ChildProcess;
let output = '';
let has_failed = false;

beforeAll(() => {
	project_dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'server_config_')));
	const config = `
	import { get_server_config } from '${new URL('server_config.ts', import.meta.url).href}';
	process.once('disconnect', () => process.exit()); // coverage is only saved if the process exits by itself
	export default get_server_config({
		entry: { main: './main.ts', worker: './worker.ts' },
		mode: 'development',
		config_path: import.meta.filename,
		start_entries: ['main'],
		transpile_packages: ['typescript'],
	});
	`;
	const main = `
	import bcrypt from '${new URL('_tests_integration/node_modules/bcrypt/bcrypt.js', import.meta.url).href}';
	import { text } from 'typescript';
	import { accepted } from './accepted.ts';
	import { unaccepted } from './unaccepted.ts';
	const hash: string = await bcrypt.hash('password', 4);
	console.log('password matches:', await bcrypt.compare('password', hash));
	console.log('package:', text);
	console.log('start:', accepted, unaccepted);
	import.meta.webpackHot.accept('./accepted.ts', () => console.log('hot update:', accepted));
	`;
	fs.writeFileSync(path.join(project_dir, 'tsconfig.json'), '{}');
	fs.writeFileSync(path.join(project_dir, 'rspack.config.ts'), config);
	fs.writeFileSync(path.join(project_dir, 'main.ts'), main);
	fs.writeFileSync(path.join(project_dir, 'accepted.ts'), 'export const accepted = 1;');
	fs.writeFileSync(path.join(project_dir, 'unaccepted.ts'), 'export const unaccepted = 1;');
	fs.writeFileSync(path.join(project_dir, 'worker.ts'), 'console.log("worker is ready");');
	fs.mkdirSync(path.join(project_dir, 'node_modules/typescript'), { recursive: true });
	fs.writeFileSync(path.join(project_dir, 'node_modules/typescript/index.ts'), 'export const text: string = "transpiled";');
	rspack = fork(path.join(rspack_dir, 'bin/rspack.js'), ['build', '--watch'], { cwd: project_dir, execArgv: [], stdio: ['pipe', 'pipe', 'pipe', 'ipc'] });
	for (const stream of [rspack.stdout, rspack.stderr]) stream?.setEncoding('utf8').on('data', (text: string) => output += text);
});

afterAll(async () => {
	if (rspack.connected) {
		rspack.disconnect();
		await once(rspack, 'exit');
	}
	fs.rmSync(project_dir, { recursive: true, force: true, maxRetries: 10 }); // loaded addons remain locked on windows until the app exits
});

// each test continues from the state of the previous one
beforeEach(({ onTestFailed, skip }) => {
	skip(has_failed, 'a previous test failed');
	output = '';
	onTestFailed(() => {
		has_failed = true;
	});
});

test('start', { tags: ['ecosystem'], timeout: 30_000 }, async () => {
	await expect.poll(() => output, { timeout: 10_000 }).toContain('started main');
	await expect.poll(() => output, { timeout: 10_000 }).toContain('password matches: true');
	await expect.poll(() => output, { timeout: 10_000 }).toContain('package: transpiled');
	await expect.poll(() => output, { timeout: 10_000 }).toContain('start: 1 1');
	expect(output).not.toContain('started worker');
});

test('hot update', { tags: ['ecosystem'], timeout: 30_000 }, async () => {
	fs.writeFileSync(path.join(project_dir, 'accepted.ts'), 'export const accepted = 2;');
	await expect.poll(() => output, { timeout: 10_000 }).toContain('hot update: 2');
	await expect.poll(() => output, { timeout: 10_000 }).toContain('[HMR main] update applied: ./accepted.ts');
	expect(output).not.toContain('restarting main');
});

test('restart after an unaccepted update', { tags: ['ecosystem'], timeout: 30_000 }, async () => {
	fs.writeFileSync(path.join(project_dir, 'unaccepted.ts'), 'export const unaccepted = 2;');
	await expect.poll(() => output, { timeout: 10_000 }).toContain('[HMR main] restart required due to an unaccepted update: ./unaccepted.ts -> ./main.ts');
	await expect.poll(() => output, { timeout: 10_000 }).toContain('restarting main');
	await expect.poll(() => output, { timeout: 10_000 }).toContain('start: 2 2');
});

test('syntax error', { tags: ['ecosystem'], timeout: 30_000 }, async () => {
	fs.writeFileSync(path.join(project_dir, 'accepted.ts'), 'export const accepted = ;');
	await expect.poll(() => output, { timeout: 10_000 }).toMatch(/expression expected/i);
	fs.writeFileSync(path.join(project_dir, 'accepted.ts'), 'export const accepted = 3;');
	await expect.poll(() => output, { timeout: 10_000 }).toContain('hot update: 3');
	expect(output).not.toContain('restarting main');
});

test('start after a crash', { tags: ['ecosystem'], timeout: 30_000 }, async () => {
	fs.writeFileSync(path.join(project_dir, 'unaccepted.ts'), 'throw new Error("crash"); export const unaccepted = 3;');
	await expect.poll(() => output, { timeout: 10_000 }).toContain('main exited with code 1');
	await expect.poll(() => output, { timeout: 10_000 }).toContain('main will start again after the next successful build');
	fs.writeFileSync(path.join(project_dir, 'unaccepted.ts'), 'export const unaccepted = 4;');
	await expect.poll(() => output, { timeout: 10_000 }).toContain('start: 3 4');
});

test('start command', { tags: ['ecosystem'], timeout: 30_000 }, async () => {
	rspack.stdin?.write('worker\n');
	await expect.poll(() => output, { timeout: 10_000 }).toContain('started worker');
	await expect.poll(() => output, { timeout: 10_000 }).toContain('worker is ready');
	rspack.stdin?.write('worker\n');
	await expect.poll(() => output, { timeout: 10_000 }).toContain('worker is already running');
	rspack.stdin?.write('unknown\n');
	await expect.poll(() => output, { timeout: 10_000 }).toContain('unknown entry "unknown", available entries: main, worker');
});

test('restart command', { tags: ['ecosystem'], timeout: 30_000 }, async () => {
	rspack.stdin?.write('rs\n');
	await expect.poll(() => output, { timeout: 10_000 }).toContain('restarting main');
	await expect.poll(() => output, { timeout: 10_000 }).toContain('start: 3 4');
	await expect.poll(() => output, { timeout: 10_000 }).toContain('restarting worker');
	await expect.poll(() => output, { timeout: 10_000 }).toContain('worker is ready');
	output = '';
	rspack.stdin?.write('rs worker\n');
	await expect.poll(() => output, { timeout: 10_000 }).toContain('restarting worker');
	await expect.poll(() => output, { timeout: 10_000 }).toContain('worker is ready');
	expect(output).not.toContain('restarting main');
});
