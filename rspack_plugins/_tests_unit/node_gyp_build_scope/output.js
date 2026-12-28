/* oxlint-disable unicorn/prefer-module */
const load = require('node-gyp-build');
const path = require('node:path');
const dir = __dirname;
const nested_dir = path.join(dir, 'nested');
let reassigned_dir = __dirname;
reassigned_dir = process.cwd();
let binding;
const init = () => (binding = require("./build/dummy.node"));

exports.outer = () => require("./build/dummy.node");
exports.inner = () => {
	const dir = path.join(__dirname, 'nested');
	return require("./nested/build/dummy.node");
};
exports.outer_from_inner = () => {
	const dir = process.cwd();
	return [require("./nested/build/dummy.node"), load(dir)];
};
exports.parameter = dir => load(dir);
exports.parameter_tool = load => load(dir);
exports.reassigned = () => load(reassigned_dir);
exports.wrapper = () => {
	init();
	return binding;
};


module.exports = __non_webpack_require__(__webpack_require__.ab + "dba27c31/dummy/build/dummy.node");

module.exports = __non_webpack_require__(__webpack_require__.ab + "dba27c31/dummy/nested/build/dummy.node");
