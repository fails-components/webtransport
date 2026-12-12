'use strict';
const {
  supportedVersions,
  readVarInt,
  writeVarInt,
  lengthVarInt,
  SETTINGS_WT_ENABLED,
  SETTINGS_WT_INITIAL_MAX_DATA,
  SETTINGS_WT_INITIAL_MAX_STREAM_DATA_UNI,
  SETTINGS_WT_INITIAL_MAX_STREAM_DATA_BIDI_LOCAL,
  SETTINGS_WT_INITIAL_MAX_STREAM_DATA_BIDI_REMOTE,
  SETTINGS_WT_INITIAL_MAX_STREAMS_UNI,
  SETTINGS_WT_INITIAL_MAX_STREAMS_BIDI,
  SETTINGS_WT_SET,
  setupNodejsParser,
  setupBrowserParser,
  createCapsuleWebtransportSession,
} = require('./index.js');
const { BrowserParser } = require('./parser/browser/browserparser.js');

setupBrowserParser({ BrowserParser });

module.exports = {
  supportedVersions,
  readVarInt,
  writeVarInt,
  lengthVarInt,
  SETTINGS_WT_ENABLED,
  SETTINGS_WT_INITIAL_MAX_DATA,
  SETTINGS_WT_INITIAL_MAX_STREAM_DATA_UNI,
  SETTINGS_WT_INITIAL_MAX_STREAM_DATA_BIDI_LOCAL,
  SETTINGS_WT_INITIAL_MAX_STREAM_DATA_BIDI_REMOTE,
  SETTINGS_WT_INITIAL_MAX_STREAMS_UNI,
  SETTINGS_WT_INITIAL_MAX_STREAMS_BIDI,
  SETTINGS_WT_SET,
  setupNodejsParser,
  setupBrowserParser,
  createCapsuleWebtransportSession,
};
