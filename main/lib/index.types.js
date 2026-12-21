// Copyright (c) 2022 Marten Richter or other contributers (see commit). All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

/**
 * // Spec
 * @typedef {import('./common/session.js').WebTransportDatagramStats} WebTransportDatagramStats
 * @typedef {import('./common/session.js').WebTransportConnectionStats} WebTransportConnectionStats
 * @typedef {import('./common/session.js').WebTransportCloseInfo} WebTransportCloseInfo
 * @typedef {import('./common/session.js').WebTransportDatagramDuplexStream} WebTransportDatagramDuplexStream
 * @typedef {import('./common/session.js').WebTransportBidirectionalStream} WebTransportBidirectionalStream
 * @typedef {import('./common/stream.js').WebTransportSendStreamStats} WebTransportSendStreamStats
 * @typedef {import('./common/stream.js').WebTransportSendStream} WebTransportSendStream
 * @typedef {import('./common/stream.js').WebTransportReceiveStreamStats} WebTransportReceiveStreamStats
 * @typedef {import('./common/stream.js').WebTransportReceiveStream} WebTransportReceiveStream
 * @typedef {import('./webtransportbase.js').WebTransportHash} WebTransportHash
 * @typedef {import('./webtransportbase.js').WebTransportOptions} WebTransportOptions
 * @typedef {import('./common/session.js').WebTransportReliabilityMode} WebTransportReliabilityMode
 * @typedef {import('./common/session.js').WebTransportSession} WebTransportSession
 *
 * Public API
 * @typedef {import('./server.js').HttpServerInit} HttpServerInit
 */

// both imports from the browser side and for nodes to generate a joint type file
export { HttpServer, Http3Server, Http2Server } from './server.js'
export { WebTransport, quicheLoaded } from './webtransport.node.js'

export {
  WebTransportPonyfill,
  WebTransportPolyfill
} from './webtransport.browser.js'
