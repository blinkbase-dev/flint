/* oxlint-disable unicorn/prefer-module */
const fs = require('node:fs');
const path = require('node:path');
const { join } = path;
const file = path.join(__dirname, 'build', 'dummy.node');
const missing_file = path.join(__dirname, 'prebuilds', `${process.platform}-${process.arch}.node`);

exports.expression = require("./build/dummy.node");
exports.variable = require("./build/dummy.node");
exports.destructured = require("./build/dummy.node");
exports.platform = require("./build/dummy.node");
exports.missing_library = () => require.resolve(path.join(__dirname, 'build', 'missing.so'));

module.exports = __non_webpack_require__(__webpack_require__.ab + "dba27c31/dummy/build/dummy.node");
