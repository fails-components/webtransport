'use strict';
const { primordials } = require('@fails-components/webtransport-node-backports');

// === SHARED CAPSULE CODE ===

const {
  // @ts-ignore
  Symbol,
} = primordials;

const kSetCapsules = Symbol('kSetCapsules');
const kSetStreamId = Symbol('setStreamId');

module.exports = { kSetCapsules, kSetStreamId };
