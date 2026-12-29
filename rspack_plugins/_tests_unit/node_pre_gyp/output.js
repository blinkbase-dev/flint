/* oxlint-disable unicorn/prefer-module */
const node_pre_gyp = require('@mapbox/node-pre-gyp');
const path = require('node:path');
const binding_path = node_pre_gyp.find(path.join(__dirname, 'package.json'));

exports.variable = require("./build/dummy.node");
exports.expression = require("./build/dummy.node");


exports.find = () => '';

module.exports = __non_webpack_require__(__webpack_require__.ab + "dba27c31/dummy/build/dummy.node");
