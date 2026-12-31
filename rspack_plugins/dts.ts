import type { Compiler } from '@rspack/core';

import path from 'node:path';
import { build } from 'vite-plus/pack';

export class DtsPlugin {
	apply(compiler: Compiler): void {
		compiler.hooks.afterEmit.tapPromise(DtsPlugin.name, async () => {
			const { entry, output: { filename } } = compiler.options;
			const extension = typeof filename === 'string' ? path.extname(filename) : '.js';
			const files: Record<string, string> = {};
			for (const [name, { import: requests = [] }] of Object.entries(typeof entry === 'function' ? await entry() : entry)) {
				const [file, ...others] = requests;
				if (!file || others.length > 0) throw new Error(`the entry "${name}" must have exactly one file to get type declarations`);
				files[name] = file;
			}
			await build({
				config: false,
				entry: files,
				outDir: compiler.outputPath,
				clean: false,
				outExtensions: () => ({ dts: `.d${extension.replace('js', 'ts')}` }), // typescript looks for .d.mts next to .mjs
				cwd: compiler.context,
				logLevel: 'warn',
				dts: { dtsOnly: true },
			});
		});
	}
}
