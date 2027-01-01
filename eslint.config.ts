import { eslint_config } from '@camp-org/config/eslint';

export default [
	...eslint_config,
	{ ignores: ['rspack_plugins/_tests_unit/*/output.js'] },
	{
		files: ['rspack_plugins/**/*.ts'],
		rules: { 'import-x/no-extraneous-dependencies': ['error', { devDependencies: false, whitelist: ['eslint-scope', 'oxc-parser', 'thread-stream', 'vite-plus'] }] },
	},
];
