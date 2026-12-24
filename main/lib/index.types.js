// Copyright (c) 2022 Marten Richter or other contributers (see commit). All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

/**
 * // Spec
 * @typedef {import('@fails-components/webtransport-common').WebTransportDatagramStats} WebTransportDatagramStats
 * @typedef {import('@fails-components/webtransport-common').WebTransportConnectionStats} WebTransportConnectionStats
 * @typedef {import('@fails-components/webtransport-common').WebTransportCloseInfo} WebTransportCloseInfo
 * @typedef {import('@fails-components/webtransport-common').WebTransportDatagramDuplexStream} WebTransportDatagramDuplexStream
 * @typedef {import('@fails-components/webtransport-common').WebTransportBidirectionalStream} WebTransportBidirectionalStream
 * @typedef {import('@fails-components/webtransport-common').WebTransportSendStreamStats} WebTransportSendStreamStats
 * @typedef {import('@fails-components/webtransport-common').WebTransportSendStream} WebTransportSendStream
 * @typedef {import('@fails-components/webtransport-common').WebTransportReceiveStreamStats} WebTransportReceiveStreamStats
 * @typedef {import('@fails-components/webtransport-common').WebTransportReceiveStream} WebTransportReceiveStream
 * @typedef {import('@fails-components/webtransport-common').WebTransportHash} WebTransportHash
 * @typedef {import('@fails-components/webtransport-common').WebTransportOptions} WebTransportOptions
 * @typedef {import('@fails-components/webtransport-common').WebTransportReliabilityMode} WebTransportReliabilityMode
 * @typedef {import('@fails-components/webtransport-common').WebTransportSession} WebTransportSession
 *
 * Public API
 * @typedef {import('./server.js').HttpServerInit} HttpServerInit
 */

// both imports from the browser side and for nodes to generate a joint type file
export { HttpServer, Http3Server, Http2Server } from './server.js'
export { WebTransport } from '@fails-components/webtransport-nodeclient'
export { WebTransportError } from '@fails-components/webtransport-common'

export {
  WebTransportPonyfill,
  WebTransportPolyfill
} from './browser/webtransport.browser.js'
