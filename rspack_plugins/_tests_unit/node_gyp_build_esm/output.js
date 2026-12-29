import load from 'node-gyp-build';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const binding = __create_require(import.meta.url)("./build/dummy.node");
export const binding_from_url = __create_require(import.meta.url)("./build/dummy.node");

import { createRequire as __create_require } from "node:module";


import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

export const binding = __create_require(import.meta.url)("./build/dummy.node");

import { createRequire as __create_require } from "node:module";


module.exports = __non_webpack_require__(__webpack_require__.ab + "dba27c31/dummy/build/dummy.node");
