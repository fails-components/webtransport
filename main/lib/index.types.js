// Copyright (c) 2022 Marten Richter or other contributers (see commit). All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

/**
 * // Spec
 * @typedef {import('./common/index.js').WebTransportDatagramStats} WebTransportDatagramStats
 * @typedef {import('./common/index.js').WebTransportConnectionStats} WebTransportConnectionStats
 * @typedef {import('./common/index.js').WebTransportCloseInfo} WebTransportCloseInfo
 * @typedef {import('./common/index.js').WebTransportDatagramDuplexStream} WebTransportDatagramDuplexStream
 * @typedef {import('./common/index.js').WebTransportBidirectionalStream} WebTransportBidirectionalStream
 * @typedef {import('./common/index.js').WebTransportSendStreamStats} WebTransportSendStreamStats
 * @typedef {import('./common/index.js').WebTransportSendStream} WebTransportSendStream
 * @typedef {import('./common/index.js').WebTransportReceiveStreamStats} WebTransportReceiveStreamStats
 * @typedef {import('./common/index.js').WebTransportReceiveStream} WebTransportReceiveStream
 * @typedef {import('./webtransportbase.js').WebTransportHash} WebTransportHash
 * @typedef {import('./webtransportbase.js').WebTransportOptions} WebTransportOptions
 * @typedef {import('./common/index.js').WebTransportReliabilityMode} WebTransportReliabilityMode
 * @typedef {import('./common/index.js').WebTransportSession} WebTransportSession
 *
 * Public API
 * @typedef {import('./server.js').HttpServerInit} HttpServerInit
 */

// both imports from the browser side and for nodes to generate a joint type file
export { HttpServer, Http3Server, Http2Server } from './server.js'
export { WebTransport } from './webtransport.node.js'
export { WebTransportError } from './common/index.js'

export {
  WebTransportPonyfill,
  WebTransportPolyfill
} from './webtransport.browser.js'
