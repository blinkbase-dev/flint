/* oxlint-disable unicorn/prefer-module */
const path = require('node:path');

exports.name = require("./build/dummy.node");
exports.options = require("./nested/build/dummy.node");
exports.missing = () => require('bindings')('missing');


module.exports = __non_webpack_require__(__webpack_require__.ab + "dba27c31/dummy/build/dummy.node");

module.exports = __non_webpack_require__(__webpack_require__.ab + "dba27c31/dummy/nested/build/dummy.node");
