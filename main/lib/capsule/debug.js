import debugModule from 'debug'

export const debug = debugModule(`capsule`)
/*
let debug = require('internal/util/debuglog').debuglog('capsule', (fn) => {
  debug = fn;
});
*/
