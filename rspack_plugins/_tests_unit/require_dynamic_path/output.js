/* oxlint-disable unicorn/prefer-module */
const path = require('node:path');
const { join } = path;
const file = path.join(__dirname, 'build', 'dummy.node');

exports.expression = require("./build/dummy.node");
exports.variable = require("./build/dummy.node");
exports.destructured = require("./build/dummy.node");


module.exports = __non_webpack_require__(__webpack_require__.ab + "dba27c31/dummy/build/dummy.node");
