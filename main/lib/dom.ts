// Types taken from https://www.w3.org/TR/webtransport
// These can be removed when they are added to the default typescript types

import type {
  DatagramsReadableMode,
  WebTransportSession,
  WebTransportCongestionControl
} from './session.js'

export interface WebTransportHash {
  algorithm: string
  value: BufferSource
}

export interface WebTransportOptions {
  allowPooling?: boolean
  requireUnreliable?: boolean
  serverCertificateHashes?: WebTransportHash[]
  datagramsReadableMode?: DatagramsReadableMode;

  /**
   * Nonstandard option - when a new connection is opened, how long to wait for the quic handshake to complete in ms before rejecting or switching to http2
   */
  quicConnectTimeout?: number

   /**
    * Nonstandard option - when a new connection is opened, how long to wait for the webtransport handshake to complete in ms before rejecting or switching to http2
    */
  webTransportConnectTimeout?: number
  congestionControl?: WebTransportCongestionControl
  protocols?: string[] 
}

export interface WebTransport extends WebTransportSession {
  readonly supportsReliableOnly: boolean
  readonly protocol: string | undefined
}

