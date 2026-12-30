import { oxlint_config } from '@camp-org/config/oxlint';
import { defineConfig } from 'vite-plus';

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
		tags: [{ name: 'ecosystem' }],
		// @ts-expect-error the option is missing from the types
		tagsFilter: ['!ecosystem'],
	},
});
