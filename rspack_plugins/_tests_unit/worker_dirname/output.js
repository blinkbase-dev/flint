/* oxlint-disable unicorn/prefer-module */
const path = require('node:path');
const threads = require('node:worker_threads');
const { Worker } = require('node:worker_threads');
const file = path.join(__dirname, 'worker.cjs');

exports.expression = () => require("./worker.cjs?node_worker").default();
exports.options = data => require("./worker.cjs?node_worker").default({ workerData: data });
exports.member = () => require("./worker.cjs?node_worker").default();
exports.resolve = () => require("./worker.cjs?node_worker").default();
exports.no_extension = () => require("./worker_no_ext.js?node_worker").default();
exports.code = () => new Worker('process.exit()', { eval: true });

import { Worker } from "node:worker_threads";
export default options => new Worker(new URL("./worker.cjs", import.meta.url), options);

import { Worker } from "node:worker_threads";
export default options => new Worker(new URL("./worker_no_ext.js", import.meta.url), options);
