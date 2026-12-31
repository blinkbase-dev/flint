/* oxlint-disable import/no-unassigned-import, unicorn/prefer-module */
require('@dummy/addon/dummy.node');
__create_require(import.meta.url)("./node_modules/@dummy/library/libdummy.so.42");
export const url = new URL('@dummy/library/libdummy.so.42', import.meta.url);

import { createRequire as __create_require } from "node:module";

module.exports = __non_webpack_require__(__webpack_require__.ab + "dba27c31/@dummy/addon/dummy.node");

module.exports = __webpack_require__.ab + "dba27c31/@dummy/library/libdummy.so.42";
