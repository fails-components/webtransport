/**
 * @typedef {import('./session.js').WebTransportCloseInfo} WebTransportCloseInfo
 * @typedef {import('./session.js').WebTransportBidirectionalStream} WebTransportBidirectionalStream
 * @typedef {import('./stream.js').WebTransportReceiveStream} WebTransportReceiveStream
 * @typedef {import('./stream.js').WebTransportSendStream} WebTransportSendStream
 * @typedef {import('./session.js').WebTransportSendStreamOptions} WebTransportSendStreamOptions
 * @typedef {import('./session.js').HttpWTSession} HttpWTSession
 * @typedef {import('./session.js').HttpClient} HttpClient
 */

/**
 * @typedef {import('./dom.js').WebTransport} WebTransportInterface
 *
 * @implements {WebTransportInterface}
 */
export class WebTransportBase {
  /**
   * @param {string} url
   * @param {import('./dom.js').WebTransportOptions} [args]
   */
  constructor(url, args) {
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
    const { sessionint, client } = this.createClient({ host, port, ...args })
    this.ready = sessionint.ready
    this.closed = sessionint.closed
    this.draining = sessionint.draining

    this.datagrams = sessionint.datagrams

    this.incomingBidirectionalStreams = sessionint.incomingBidirectionalStreams

    this.incomingUnidirectionalStreams =
      sessionint.incomingUnidirectionalStreams

    this.sessionint = sessionint

    this.startUpConnection({ client, sessionint, ourl })
  }

  /**
   * @param{import('./types.js').HttpWebTransportInit} args
   * @return {{sessionint: HttpWTSession, client: HttpClient}}
   * @abstract
   */
  // eslint-disable-next-line no-unused-vars
  createClient(args) {
    throw new Error('Implement createClient')
  }

  /**
   * @param{{client: HttpClient, sessionint: HttpWTSession, ourl: URL}} args
   * @abstract
   */
  // eslint-disable-next-line no-unused-vars
  startUpConnection({ client, sessionint, ourl }) {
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
