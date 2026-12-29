/* oxlint-disable unicorn/prefer-module, unicorn/prefer-node-protocol */
var __importDefault = (this && this.__importDefault) || function (mod) {
	return (mod && mod.__esModule) ? mod : { default: mod };
};
const path_1 = require('path');
const node_gyp_build_1 = __importDefault(require('node-gyp-build'));
const load = require('node-gyp-build');
const alias = load;
const helper_alias = __importDefault(load);
const package_dir = path_1.resolve(__dirname);

exports.path = require("./build/dummy.node");
exports.variable = require("./build/dummy.node");
exports.function = require("./build/dummy.node");
exports.typescript = require("./build/dummy.node");
exports.alias = require("./build/dummy.node");
exports.helper_alias = require("./build/dummy.node");
exports.filename = require("./build/dummy.node");
exports.optional_packages = require("./build/dummy.node");

function get_package_dir() {
	return path_1.resolve(__dirname);
}


module.exports = __non_webpack_require__(__webpack_require__.ab + "dba27c31/dummy/build/dummy.node");
