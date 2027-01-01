import { oxlint_config } from '@camp-org/config/oxlint';
import { configDefaults, defineConfig } from 'vite-plus';

export default defineConfig({
	lint: {
		extends: [oxlint_config],
		ignorePatterns: ['rspack_plugins/_tests_unit/*/output.js'],
		options: {
			typeAware: true,
			typeCheck: true,
		},
	},
	test: {
		coverage: {
			autoAttachSubprocess: true,
			include: ['rspack_plugins/*.ts'],
			reporter: ['text', 'lcovonly'],
			reportsDirectory: 'node_modules/.vitest/coverage',
		},
		reporters: [
			...configDefaults.reporters,
			['junit', { outputFile: 'node_modules/.vitest/coverage/junit.xml' }],
		],
		tags: [{ name: 'ecosystem' }],
		// @ts-expect-error the option is missing from the types
		tagsFilter: ['!ecosystem'],
	},
});
