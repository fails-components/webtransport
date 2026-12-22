import { validateDictionary } from '@fails-components/webtransport-node-backports'

export const kCreateClient = Symbol('kCreateClient')
export const kStartUpConnection = Symbol('kStartUpConnection')

/**
 * @typedef {import('@fails-components/webtransport-common').WebTransportCloseInfo} WebTransportCloseInfo
 * @typedef {import('@fails-components/webtransport-common').WebTransportBidirectionalStream} WebTransportBidirectionalStream
 * @typedef {import('@fails-components/webtransport-common').WebTransportReceiveStream} WebTransportReceiveStream
 * @typedef {import('@fails-components/webtransport-common').WebTransportSendStream} WebTransportSendStream
 * @typedef {import('@fails-components/webtransport-common').WebTransportSendStreamOptions} WebTransportSendStreamOptions
 * @typedef {import('@fails-components/webtransport-common').WebTransportCongestionControl} WebTransportCongestionControl
 * @typedef {import('@fails-components/webtransport-common').WebTransportSession} WebTransportSession
 * @typedef {import('@fails-components/webtransport-common/internal').WebTransportSessionImpl} HttpWTSession
 * @typedef {import('@fails-components/webtransport-common/internal').HttpClient} HttpClient
 */

/**
 * @typedef {Object} WebTransportHash
 * @property {string} algorithm
 * @property {BufferSource} value
 */

/**
 * @typedef {Object} WebTransportOptions
 * @property {boolean} [allowPooling]
 * @property {boolean} [requireUnreliable]
 * @property {WebTransportHash[]} [serverCertificateHashes]
 * @property {ReadableStreamType} [datagramsReadableType]
 * @property {number} [quicConnectTimeout] Nonstandard option - when a new connection is opened, how long to wait for the quic handshake to complete in ms before rejecting or switching to http2
 * @property {number} [webTransportConnectTimeout] Nonstandard option - when a new connection is opened, how long to wait for the webtransport handshake to complete in ms before rejecting or switching to http2
 * @property {WebTransportCongestionControl} [congestionControl]
 * @property {number | null} [anticipatedConcurrentIncomingUnidirectionalStreams]
 * @property {number | null} [anticipatedConcurrentIncomingBidirectionalStreams]
 * @property {string[]} [protocols]
 */

/**
 * @typedef {-1} QUICHE_LOG_OFF
 * @typedef {0} QUICHE_LOG_INFO
 * @typedef {1} QUICHE_LOG_WARNING
 * @typedef {2} QUICHE_LOG_ERROR
 * @typedef {3} QUICHE_LOG_FATAL
 * @typedef {QUICHE_LOG_OFF | QUICHE_LOG_INFO | QUICHE_LOG_WARNING | QUICHE_LOG_ERROR | QUICHE_LOG_FATAL} QUICHE_LOG
 */

/**
 * @typedef {WebTransportOptions & {
 *   host: string,
 *   port: string | number,
 *   quicheLogVerbose?: QUICHE_LOG,
 *   forceIpv6?: boolean,
 *   localPort?: number,
 *   nodenativequic?: boolean,
 *   sendBudget?: number
 * }} HttpWebTransportInit
 */

/**
 * @typedef {WebTransportSession} WebTransport
 */

/**
 * @implements {WebTransport}
 */
export class WebTransportBase {
  /**
   * @param {string} url
   * @param {WebTransportOptions} [args]
   */
  constructor(url, args) {
    validateDictionary(args, 'options')
    if (!url) throw new DOMException('No URL supplied', 'SyntaxError')

    let ourl
    try {
      ourl = new URL(url)
    } catch {
      throw new DOMException(`Invalid URL: ${url}`, 'SyntaxError')
    }

    if (ourl.protocol !== 'https:') {
      throw new DOMException(
        'URL scheme must be https for WebTransport',
        'SyntaxError'
      )
    }

    if (ourl.hash !== '') {
      throw new DOMException(
        'URL must not contain a fragment for WebTransport',
        'SyntaxError'
      )
    }

    if (
      args?.allowPooling &&
      Array.isArray(args?.serverCertificateHashes) &&
      args.serverCertificateHashes.length > 0
    ) {
      throw new DOMException(
        'allowPooling cannot be used with serverCertificateHashes',
        'NotSupportedError'
      )
    }

    if (Array.isArray(args?.protocols)) {
      const seen = new Set()
      for (const proto of args.protocols) {
        if (
          typeof proto !== 'string' ||
          proto.length === 0 ||
          proto.length > 512 ||
          seen.has(proto)
        ) {
          throw new DOMException(
            'Invalid or duplicate protocol in WebTransportOptions.protocols',
            'SyntaxError'
          )
        }
        seen.add(proto)
      }
    }

    const host = ourl.hostname
    let port = ourl.port
    if (port === '') port = '443'
    const { sessionint, client } = this[kCreateClient]({ host, port, ...args })
    this.ready = sessionint.ready
    this.closed = sessionint.closed
    this.draining = sessionint.draining

    this.datagrams = sessionint.datagrams

    this.incomingBidirectionalStreams = sessionint.incomingBidirectionalStreams

    this.incomingUnidirectionalStreams =
      sessionint.incomingUnidirectionalStreams

    this.sessionint = sessionint

    this[kStartUpConnection]({ client, sessionint, ourl })
  }

  /**
   * @param {HttpWebTransportInit} args
   * @return {{sessionint: HttpWTSession, client: HttpClient}}
   * @abstract
   */
  // eslint-disable-next-line no-unused-vars
  [kCreateClient](args) {
    throw new Error('Implement createClient')
  }

  /**
   * @param{{client: HttpClient, sessionint: HttpWTSession, ourl: URL}} args
   * @abstract
   */
  // eslint-disable-next-line no-unused-vars
  [kStartUpConnection]({ client, sessionint, ourl }) {
    throw new Error('Implement startUpConnection')
  }

  get reliability() {
    const session = this.sessionint

    if (!session) {
      // should never happen as session is only removed when this instance is garbage collected
      throw new Error('Http3WTSession was undefined')
    }
    return session.reliability
  }

  get congestionControl() {
    const session = this.sessionint

    if (!session) {
      // should never happen as session is only removed when this instance is garbage collected
      throw new Error('Http3WTSession was undefined')
    }
    return session.congestionControl
  }

  getStats() {
    const session = this.sessionint

    if (!session) {
      // should never happen as session is only removed when this instance is garbage collected
      throw new Error('Http3WTSession was undefined')
    }
    return session.getStats()
  }

  /**
   * @param {BufferSource} label
   * @param {BufferSource} context
   * @param {number} outputLength
   * @returns {Promise<Uint8Array>}
   */
  exportKeyingMaterial(label, context, outputLength) {
    const session = this.sessionint

    if (!session) {
      // should never happen as session is only removed when this instance is garbage collected
      throw new Error('Http3WTSession was undefined')
    }
    return session.exportKeyingMaterial(label, context, outputLength)
  }

  /**
   * @param {WebTransportCloseInfo} [closeinfo]
   */
  close(closeinfo) {
    const session = this.sessionint

    if (!session) {
      // should never happen as session is only removed when this instance is garbage collected
      throw new Error('Http3WTSession was undefined')
    }

    return session.close(closeinfo)
  }

  /**
   * @param {WebTransportSendStreamOptions} [opts]
   * @returns {Promise<WebTransportBidirectionalStream>}
   */
  createBidirectionalStream(opts) {
    const session = this.sessionint

    if (!session) {
      // should never happen as session is only removed when this instance is garbage collected
      throw new Error('Http3WTSession was undefined')
    }

    return session.createBidirectionalStream(opts)
  }

  /**
   * @param {WebTransportSendStreamOptions} [opts]
   * @returns {Promise<WebTransportSendStream>}
   */
  createUnidirectionalStream(opts) {
    const session = this.sessionint

    if (!session) {
      // should never happen as session is only removed when this instance is garbage collected
      throw new Error('Http3WTSession was undefined')
    }

    return session.createUnidirectionalStream(opts)
  }

  createSendGroup() {
    const session = this.sessionint

    if (!session) {
      // should never happen as session is only removed when this instance is garbage collected
      throw new Error('Http3WTSession was undefined')
    }

    return session.createSendGroup()
  }

  get responseHeaders() {
    const session = this.sessionint
    if (!session) return null

    return session.responseHeaders
  }

  get anticipatedConcurrentIncomingUnidirectionalStreams() {
    const session = this.sessionint
    if (!session) return null

    return session.anticipatedConcurrentIncomingUnidirectionalStreams
  }

  /** @param {number | null} value */
  set anticipatedConcurrentIncomingUnidirectionalStreams(value) {
    const session = this.sessionint
    if (!session) {
      throw new Error('Http3WTSession was undefined')
    }

    session.anticipatedConcurrentIncomingUnidirectionalStreams = value
  }

  get anticipatedConcurrentIncomingBidirectionalStreams() {
    const session = this.sessionint
    if (!session) return null

    return session.anticipatedConcurrentIncomingBidirectionalStreams
  }

  /** @param {number | null} value */
  set anticipatedConcurrentIncomingBidirectionalStreams(value) {
    const session = this.sessionint
    if (!session) {
      throw new Error('Http3WTSession was undefined')
    }

    session.anticipatedConcurrentIncomingBidirectionalStreams = value
  }

  get protocol() {
    const session = this.sessionint
    if (!session) return ''

    return session.protocol
  }
}
