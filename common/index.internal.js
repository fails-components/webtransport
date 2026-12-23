'use strict';

const { HttpClient, kSetSessionSetter } = require('./lib/client.js');
const { kState, konInitialError } = require('./lib/session.js');
const { HttpWTStream } = require('./lib/stream.js');
const { WebTransportBase,
        kCreateClient,
        kStartUpConnection } = require('./lib/webtransportbase.js');
const { logger } = require('./lib/utils.js');

module.exports = {
  HttpClient,
  kCreateClient,
  kStartUpConnection,
  kSetSessionSetter,
  kState,
  konInitialError,
  HttpWTStream,
  WebTransportBase,
  logger,
};

/**
 * @typedef {import('./lib/client.js').NativeClientOptions} NativeClientOptions
 * @typedef {import('./lib/client.js').WebTransportHash} WebTransportHash
 * @typedef {import('./lib/client.js').ClientConnectedEvent} ClientConnectedEvent
 * @typedef {import('./lib/client.js').ClientWebtransportSupportEvent} ClientWebtransportSupportEvent
 * @typedef {import('./lib/client.js').HttpWTClientSessionVisitorEventCurrent} HttpWTClientSessionVisitorEventCurrent
 * @typedef {import('./lib/client.js').HttpWTClientSessionVisitorEvent} HttpWTClientSessionVisitorEvent
 * @typedef {import('./lib/client.js').HttpClientEventHandler} HttpClientEventHandler
 * @typedef {import('./lib/client.js').HttpClientInit} HttpClientInit
 * @typedef {import('./lib/session.js').WebTransportSessionImpl} WebTransportSessionImpl
 * @typedef {import('./lib/session.js').NativeWebTransportSessionControl} NativeWebTransportSessionControl
 * @typedef {import('./lib/session.js').NativeWebTransportSessionStreamCreator} NativeWebTransportSessionStreamCreator
 * @typedef {import('./lib/session.js').HttpWTSessionVisitorEventBase} HttpWTSessionVisitorEventBase
 * @typedef {import('./lib/session.js').HttpWTSessionVisitorEventCurrent} HttpWTSessionVisitorEventCurrent
 * @typedef {import('./lib/session.js').SetSessionObjArgs} SetSessionObjArgs
 * @typedef {import('./lib/session.js').SetSessionObjCallback} SetSessionObjCallback
 * @typedef {import('./lib/session.js').SessionCloseEvent} SessionCloseEvent
 * @typedef {import('./lib/session.js').WebTransportSessionState} WebTransportSessionState
 * @typedef {import('./lib/session.js').StreamControl} StreamControl
 * @typedef {{
 *   addNewSession?: (session: WebTransportSessionImpl) => void,
 *   onHttpWTSessionVisitor?: (evt: any) => void,
 *   [key: string]: any
 * }} HttpServerLike
 * @typedef {import('./lib/stream.js').OnStreamErrorCallback} OnStreamErrorCallback
 * @typedef {import('./lib/stream.js').MinimalStreamWriter} MinimalStreamWriter
 * @typedef {import('./lib/stream.js').StreamWriter} StreamWriter
 * @typedef {import('./lib/stream.js').NativeWebTransportStream} NativeWebTransportStream
 * @typedef {import('./lib/utils.js').Logger} Logger
 * @typedef {import('./lib/webtransportbase.js').WebTransportOptions} WebTransportOptions
 * @typedef {import('./lib/webtransportbase.js').HttpWebTransportInit} HttpWebTransportInit
 * @typedef {import('./lib/webtransportbase.js').WebTransport} WebTransport
 */
