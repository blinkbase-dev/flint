import { eslint_config } from '@camp-org/config/eslint';

export default [...eslint_config, { ignores: ['rspack_plugins/_tests_unit/*/output.js'] }];
