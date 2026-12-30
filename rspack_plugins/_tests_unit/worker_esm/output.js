import path from 'node:path';
import { Worker } from 'node:worker_threads';

export const start_with_path = () => __create_require(import.meta.url)("./worker.js?node_worker").default();
export const start_with_url = () => new Worker(new URL('url_worker.js', import.meta.url));

import { createRequire as __create_require } from "node:module";


import { Worker } from "node:worker_threads";
export default options => new Worker(new URL("./worker.js", import.meta.url), options);
