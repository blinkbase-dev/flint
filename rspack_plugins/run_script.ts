import type { Compiler, Stats } from '@rspack/core';
import type { ChildProcess } from 'node:child_process';

import { fork } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';

export interface RunScriptPluginOptions {
	start_entries?: string[];
}

export class RunScriptPlugin {
	private start_entries?: string[];
	private logger?: ReturnType<Compiler['getInfrastructureLogger']>;
	private terminal?: readline.Interface;
	private hash?: string | null;
	private files = new Map<string, string>();
	private readonly children = new Map<string, ChildProcess>();
	private readonly crashed = new Set<string>();

	constructor({ start_entries }: RunScriptPluginOptions = {}) {
		this.start_entries = start_entries;
	}

	apply(compiler: Compiler): void {
		this.logger = compiler.getInfrastructureLogger(RunScriptPlugin.name);
		compiler.hooks.watchRun.tapPromise(RunScriptPlugin.name, async () => this.open(compiler));
		compiler.hooks.afterDone.tap(RunScriptPlugin.name, stats => this.update(stats));
		compiler.hooks.watchClose.tap(RunScriptPlugin.name, () => this.close());
	}

	private async open(compiler: Compiler) {
		if (this.terminal) return;
		const { entry } = compiler.options;
		this.start_entries = get_start_entries(Object.keys(typeof entry === 'function' ? await entry() : entry), this.start_entries);
		this.terminal = readline.createInterface({ input: process.stdin }).on('line', line => this._run_command(line));
		process.once('exit', this._stop);
	}

	private update(stats: Stats) {
		if (!this.terminal || stats.hasErrors() || stats.hash === this.hash) return;
		const is_first = !this.hash;
		this.hash = stats.hash;
		this.files = get_files(stats);
		if (is_first) for (const name of this.start_entries ?? []) this._start(name);
		else {
			for (const child of this.children.values()) child.send(stats.hash!); // received by _hot_client.ts
			for (const name of this.crashed) this._start(name);
		}
	}

	private close() {
		this.terminal?.close();
		process.off('exit', this._stop);
		this._stop();
	}

	private _run_command(line: string) {
		const words = line.trim().split(/\s+/);
		const is_restart = words[0] === 'rs';
		const name = words[is_restart ? 1 : 0];
		if (!this.hash) this.logger?.warn('no successful build is available yet');
		else if (name && !this.files.has(name)) this.logger?.warn(`unknown entry "${name}", available entries: ${[...this.files.keys()].join(', ')}`);
		else if (is_restart) for (const entry of name ? [name] : new Set([...this.start_entries ?? [], ...this.children.keys()])) this._restart(entry);
		else if (name) this._start(name);
	}

	private _start(name: string) {
		const file = this.files.get(name);
		if (!file) return;
		if (this.children.has(name)) {
			this.logger?.info(`${name} is already running`);
			return;
		}
		const child = fork(file, {
			execArgv: [...process.execArgv, '--import', new URL('_proxy_cp.ts', import.meta.url).href],
			stdio: ['ignore', 'inherit', 'inherit', 'ipc'], // stdin is reserved for the commands
		});
		this.children.set(name, child);
		this.crashed.delete(name);
		this.logger?.info(`started ${name}`);
		child.on('message', message => message === 'restart' && this._restart(name)); // sent by _hot_client.ts
		child.once('exit', (code, signal) => {
			this.children.delete(name);
			if (child.killed) return;
			this.logger?.info(`${name} exited with ${signal ?? `code ${code}`}`);
			if (code === 0) return;
			this.crashed.add(name);
			this.logger?.info(`${name} will start again after the next successful build`);
		});
	}

	private _restart(name: string) {
		const child = this.children.get(name);
		if (!child) {
			this._start(name);
			return;
		}
		this.logger?.info(`restarting ${name}`);
		child.once('exit', () => this._start(name));
		child.kill();
	}

	private _stop = () => {
		for (const child of this.children.values()) child.kill();
	};
}

function get_start_entries(names: string[], start_entries: string[] | undefined) {
	if (!start_entries && names.length > 1) throw new Error(`start_entries must be specified, available entries: ${names.join(', ')}`);
	const unknown = start_entries?.find(name => !names.includes(name));
	if (unknown !== undefined) throw new Error(`unknown entry "${unknown}", available entries: ${names.join(', ')}`);
	return start_entries ?? names;
}

function get_files({ compilation }: Stats) {
	const files = new Map<string, string>();
	for (const [name, entrypoint] of compilation.entrypoints) {
		const chunk_files = [...entrypoint.getEntrypointChunk().files];
		const file = chunk_files.find(file => /\.[cm]?js$/.test(file) && !compilation.getAsset(file)?.info.hotModuleReplacement);
		if (file) files.set(name, path.join(compilation.compiler.outputPath, file));
	}
	return files;
}
