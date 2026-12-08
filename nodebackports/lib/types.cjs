// @ts-nocheck
'use strict';

const { primordials } = require('./primordials.cjs');

/* END EDIT for backport */

const {
  SymbolFor,
} = primordials;

let streamiter;
try {
  streamiter = require('stream/iter');
} catch {
  streamiter = undefined;
}

/**
 * Symbol for Drainable protocol - object can signal when backpressure
 * clears. Used to bridge event-driven sources that need drain notification.
 */
const drainableProtocol = streamiter?.drainableProtocol || SymbolFor('Stream.drainableProtocol');

module.exports = {
  drainableProtocol,
};
