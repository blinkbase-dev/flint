import { Worker } from "node:worker_threads";
export default options => new Worker(new URL("./resolve_worker.js", import.meta.url), options);

import { Worker } from "node:worker_threads";
export default options => new Worker(new URL("./worker.js", import.meta.url), options);

import { createRequire } from 'node:module';
import path from 'node:path';
import { Worker } from 'node:worker_threads';

const require = createRequire(import.meta.url);

export const start_with_path = () => __create_require(import.meta.url)("./worker.js?node_worker").default();
export const start_with_url = () => new Worker(new URL('url_worker.js', import.meta.url));
export const start_with_resolve = () => __create_require(import.meta.url)("./resolve_worker.js?node_worker").default();

import { createRequire as __create_require } from "node:module";
