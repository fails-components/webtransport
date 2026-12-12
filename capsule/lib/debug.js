'use strict';
const debugModule = require('debug');

const debug = debugModule(`capsule`);
/*
let debug = require('internal/util/debuglog').debuglog('capsule', (fn) => {
  debug = fn;
});
*/

module.exports = { debug };
