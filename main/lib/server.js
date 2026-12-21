import { ReadableStream } from 'node:stream/web'
import { HttpWTSession } from './common/session.js'
import { WebTransportError } from './common/error.js'
import { Http2WebTransportServer } from './node/http2node/index.js'
import { isIPv4 } from 'net'
import { logger } from './common/utils.js'
import { Http3QuicheSession } from './http3quiche/index.js'

const log = logger(`webtransport:httpserver(${process?.pid})`)

/**
 * @type {(arg: { path: string; } | undefined) => void}
 */
let checkQuicheInit
/**
 * @type {new (arg: HttpServerInit) => any}
 */
let Http3WebTransportServer
/**
 * @type {new (arg: HttpServerInit) => any}
 */
let Http3WebTransportServerSocket
const quicheLoaded = new Promise((resolve, reject) => {
  // @ts-ignore
  import('@fails-components/webtransport-transport-http3-quiche')
    .then(
      (
        /** @type {import("./http3quiche/session.js").TransportHttp3Quiche} */ http3lib
      ) => {
        ;({
          checkQuicheInit,
          Http3WebTransportServer,
          Http3WebTransportServerSocket
        } = http3lib)
        resolve(undefined)
      }
    )
    .catch((error) => {
      console.error('Problem loading http3-quiche transport')
      console.error(
        'Did you install @fails-components/webtransport-transport-http3-quiche?'
      )
      log('Problem loading http3-quiche transport', error)
      log(
        'Did you install @fails-components/webtransport-transport-http3-quiche?'
      )
      reject(error)
    })
}).catch((error) => {
  console.log('http3 loader:', error)
})

const nodeNativeAvailable =
  Boolean(process?.versions?.openssl) &&
  !process?.env?.NODE_SKIP_CRYPTO &&
  // @ts-ignore
  !!process?.features?.quic &&
  parseInt(process?.versions?.node?.split?.('.')?.[0], 10) >= 27

/** @type {typeof import('./node/http3native/index.js').Http3WebTransportServerNative} */
let Http3WebTransportServerNative
let nodeNativeLoaded = false
const loadNodeNative = async () => {
  if (nodeNativeAvailable && !nodeNativeLoaded) {
    try {
      const module = await import('./node/http3native/index.js')
      // Use the module here
      Http3WebTransportServerNative = module.Http3WebTransportServerNative
      nodeNativeLoaded = true
    } catch (err) {
      console.warn('Feature is flagged but failed to load:', err)
    }
  } else {
    console.log('Node native support for quic and http3 is not available')
  }
}

/**
 * @typedef {import('./common/session.js').WebTransportSession} WebTransportSession
 * @typedef {import('./common/session.js').NativeWebTransportSessionControl} NativeWebTransportSessionControl
 * @typedef {import('./common/session.js').NativeWebTransportSessionStreamCreator} NativeWebTransportSessionStreamCreator
 * @typedef {import('./common/session.js').HttpWTSessionVisitorEventLegacy} HttpWTSessionVisitorEventLegacy
 * @typedef {import('./common/session.js').HttpWTSessionVisitorEventCurrent} HttpWTSessionVisitorEventCurrent
 * @typedef {import('./webtransportbase.js').HttpWebTransportInit} HttpWebTransportInit
 */

/**
 * @typedef {Object} NativeServerOptions
 * @property {string | number | 443} port
 * @property {string} [secret]
 * @property {string} host
 * @property {string | string[]} cert
 * @property {string} [certhttp2]
 * @property {string | string[]} privKey
 * @property {string} [privKeyhttp2]
 * @property {number} [initialBidirectionalSendStreams]
 * @property {number} [initialBidirectionalReceiveStreams]
 * @property {number} [initialUnidirectionalSendStreams]
 * @property {number} [initialUnidirectionalReceiveStreams]
 * @property {number} [initialStreamFlowControlWindow]
 * @property {boolean} [streamShouldAutoTuneReceiveWindow]
 * @property {number} [streamFlowControlWindowSizeLimit]
 * @property {number} [initialSessionFlowControlWindow]
 * @property {boolean} [sessionShouldAutoTuneReceiveWindow]
 * @property {number} [sessionFlowControlWindowSizeLimit]
 * @property {number} [initialBidirectionalStreams]
 * @property {number} [initialUnidirectionalStreams]
 */

/**
 * @typedef {Object} NativeFinishSessionRequest
 * @property {string} path
 * @property {import('http2').IncomingHttpHeaders} header
 * @property {string} peerAddress
 * @property {import('http2').ServerHttp2Stream} session
 * @property {number} status
 * @property {'capsule' | 'websocket' | 'websocketoverhttp1' | 'http3'} protocol
 * @property {Buffer} [head]
 * @property {object} [userData]
 * @property {object} [transportPrivate]
 * @property {string} [selectedProtocol]
 */

/**
 * @typedef {'unreliableOnly' | 'reliableOnly' | 'both'} WebTransportServerReliability
 */

/**
 * @typedef {HttpWTSessionVisitorEventLegacy & {
 *   path: string,
 *   header: Object,
 *   peerAddress: string,
 *   userData?: Object | undefined
 * }} HttpWTServerSessionVisitorEventLegacy
 * @typedef {HttpWTSessionVisitorEventCurrent & {
 *   path: string,
 *   header: Object,
 *   peerAddress: string,
 *   userData?: Object | undefined
 * }} HttpWTServerSessionVisitorEventCurrent
 * @typedef {HttpWTServerSessionVisitorEventLegacy | HttpWTServerSessionVisitorEventCurrent} HttpWTServerSessionVisitorEvent
 */

/**
 * @typedef {Object} ServerSessionRequestEvent
 * @property {Object} header
 * @property {Buffer | undefined} [head]
 * @property {any} [promise]
 * @property {any} session
 * @property {any} [object]
 * @property {string} peerAddress
 * @property {string} protocol
 * @property {Object} [transportPrivate]
 */

/**
 * The Http server is listening on the specified port
 * @typedef {Object} HttpServerListeningEvent
 * @property {number | undefined} port
 * @property {string | undefined} host
 */

/**
 * @typedef {Object} HttpServerEventHandler
 * @property {(evt: HttpWTServerSessionVisitorEvent) => void} onHttpWTSessionVisitor
 * @property {(error?: Error) => void} onServerError
 * @property {(evt: HttpServerListeningEvent) => void} onServerListening
 * @property {() => void} onServerClose
 */

/**
 * @typedef {HttpWebTransportInit & {
 *   port: string | number,
 *   host: string,
 *   secret: string,
 *   cert: string | string[],
 *   privKey: string | string[],
 *   maxConnections?: number,
 *   initialStreamFlowControlWindow?: number,
 *   streamShouldAutoTuneReceiveWindow?: boolean,
 *   streamFlowControlWindowSizeLimit?: number,
 *   initialSessionFlowControlWindow?: number,
 *   sessionShouldAutoTuneReceiveWindow?: boolean,
 *   sessionFlowControlWindowSizeLimit?: number,
 *   reliability?: WebTransportServerReliability,
 *   defaultDatagramsReadableMode: ReadableStreamType,
 *   quicheNodeSocketOptions?: import('dgram').SocketOptions
 * }} HttpServerInit
 */

// @ts-ignore
class TransportIntServerProxy {
  /**
   * @param {Array<any>} transportInts
   * */
  constructor(transportInts) {
    this.transportsInts = new Set(transportInts)
  }

  startServer() {
    this.transportsInts.forEach((transport) => {
      if (transport.startServer) transport.startServer()
    })
  }

  stopServer() {
    this.transportsInts.forEach((transport) => {
      if (transport.stopServer) transport.stopServer()
    })
  }

  /**
   * @param {string|string[]} cert
   * @param {string|string[]} privKey
   * @param {boolean} http2only
   * */
  updateCert(cert, privKey, http2only) {
    this.transportsInts.forEach((transport) => {
      if (transport.updateCert) transport.updateCert(cert, privKey, http2only)
    })
  }

  /**
   * @param {boolean} hasHandler
   */
  setJSRequestHandler(hasHandler) {
    this.transportsInts.forEach((transport) =>
      transport.setJSRequestHandler(hasHandler)
    )
  }

  /**
   * @param {string} path
   */
  addPath(path) {
    this.transportsInts.forEach((transport) => transport.addPath(path))
  }

  set jsobj(newJSobj) {
    this.transportsInts.forEach((transport) => (transport.jsobj = newJSobj))
  }

  get jsobj() {
    return this.transportsInts.values().next().value
  }
}

/**
 * @implements {HttpServerEventHandler}
 */
export class HttpServer {
  /**
   *
   * @param {HttpServerInit} args
   */
  constructor(args) {
    this.args = args
    if (this.args.nodenativequic) {
      log('Experimental node native quic is requested')
      if (!nodeNativeAvailable)
        throw new WebTransportError(
          'Native node quic support is not available for binary: ' +
            process?.execPath
        )
    }
    /** @type {Record<string, ReadableStream>} */
    this.sessionStreams = {}

    /** @type {Record<string, ReadableStreamDefaultController<HttpWTSession>>} */
    this.sessionController = {}

    this.port = null
    this.host = null

    this.defaultDatagramsReadableMode_ = args.defaultDatagramsReadableMode

    // FIX ME TYPE
    /** @type {any} */
    this.requestHandler = null

    /** @type {PromiseWithResolvers<void>} */
    this._ready = Promise.withResolvers()
    this.ready = this._ready.promise

    /** @type {PromiseWithResolvers<void>} */
    this._closed = Promise.withResolvers()
    this.closed = this._closed.promise
    /**
     * @type {string[]}
     */
    this._pendingPaths = []

    /**
     * @type {undefined|boolean}
     */
    this._pendingRequestCallback = undefined
  }

  startServer() {
    this.createTransportInt()
      .then(() => {
        if (this.transportInt.startServer) this.transportInt.startServer()
        while (this._pendingPaths.length > 0) {
          const path = this._pendingPaths.shift()
          this.transportInt.addPath(path)
        }
        if (typeof this._pendingRequestCallback !== 'undefined') {
          this.transportInt.setJSRequestHandler(this._pendingRequestCallback)
          delete this._pendingRequestCallback
        }
      })
      .catch((error) => {
        log('Problem in startServer', error)
      })
  }

  stopServer() {
    this.transportInt.stopServer()
    for (const i in this.sessionController) {
      this.sessionController[i].close() // inform the controller, that we are closing
      delete this.sessionController[i]
    }
    this.stopped = true
  }

  /**
   * @param {string} cert
   * @param {string} privKey
   * @param {boolean} http2only
   * */
  updateCert(cert, privKey, http2only) {
    if (this.transportInt.updateCert)
      this.transportInt.updateCert(cert, privKey, http2only)
  }

  /**
   * @returns {{ port: number, host: string, family: 'IPv4' | 'IPv6' } | null}
   */
  address() {
    if (this.port == null || this.host == null) {
      return null
    }

    return {
      port: this.port,
      host: this.host,
      family: isIPv4(this.host) ? 'IPv4' : 'IPv6'
    }
  }

  /**
   * @param {any} callback
   */
  setRequestCallback(callback) {
    this.requestHandler = callback

    if (this.transportInt) this.transportInt.setJSRequestHandler(!!callback)
    else this._pendingRequestCallback = !!callback
  }

  /**
   * @param {string} path
   * @param {object} [args]
   * @param {boolean} [args.noAutoPaths]
   * @returns {ReadableStream<WebTransportSession>}
   */
  sessionStream(path, args) {
    if (path in this.sessionStreams) {
      return this.sessionStreams[path]
    }
    this.sessionStreams[path] = new ReadableStream({
      /**
       * @param {ReadableStreamDefaultController<HttpWTSession>} controller
       */
      start: async (controller) => {
        this.sessionController[path] = controller
      },
      cancel: () => {
        delete this.sessionController[path]
      }
    })
    if (!args || !args.noAutoPaths) {
      if (this.transportInt) this.transportInt.addPath(path)
      else this._pendingPaths.push(path)
    }
    return this.sessionStreams[path]
  }

  /**
   * @param {ServerSessionRequestEvent} args
   */
  onSessionRequest(args) {
    if ((args.promise || args.protocol !== 'http3:libquiche') && args.header) {
      if (!this.requestHandler) throw new Error('Request handler not set')
      this.requestHandler({ header: args.header })
        .then((/** @type {any} */ result) => {
          log('oSR', result)
          this.transportInt.finishSessionRequest({
            peerAddress: args.peerAddress,
            promise: args.promise,
            header: args.header,
            session: args.session,
            head: args.head,
            transportPrivate: args.transportPrivate,
            protocol: args.protocol,
            ...result
          })
        })
        .catch((/** @type {any} */ err) => {
          log.error(err)
        })
    } else throw new Error('onSessionRequest')
  }

  /**
   * @param {HttpWTServerSessionVisitorEvent} args
   */
  onHttpWTSessionVisitor(args) {
    // create Http3 Visitor
    const sessOpts = {
      /** @type {NativeWebTransportSessionControl|undefined} */
      control: undefined,
      /** @type {NativeWebTransportSessionStreamCreator|undefined} */
      creator: undefined,
      header: args.header,
      peerAddress: args.peerAddress,
      userData: args.userData ?? {},
      datagramsReadableType: this.defaultDatagramsReadableMode_,
      parentobj: this,
      sendBudget: args.sendBudget
    }
    if ('session' in args) {
      const wrappedQuiche = new Http3QuicheSession(
        args.session,
        /** @type {((protocol: string) => void)}  */
        // eslint-disable-next-line no-unused-vars
        (protocol) => {
          // no protocol handling for server?
          sesobj.onReady()
        }
      )
      sessOpts.control = wrappedQuiche
      sessOpts.creator = wrappedQuiche
    }
    if ('control' in args && 'creator' in args) {
      sessOpts.control = args.control
      sessOpts.creator = args.creator
      process.nextTick(() => {
        sesobj.onReady()
      })
    }
    const sesobj = new HttpWTSession(sessOpts)
    if (this.sessionController[args.path])
      this.sessionController[args.path].enqueue(sesobj)
  }

  /**
   * @param {Error} [error]
   */
  onServerError(error) {
    this._ready.reject(error)
  }

  /**
   * @param {HttpServerListeningEvent} evt
   */
  onServerListening(evt) {
    if (evt.host) this.host = evt.host
    if (evt.port) this.port = evt.port
    this._ready.resolve()
  }

  /**
   */
  onServerClose() {
    this._closed.resolve()
  }

  /**
   * @param{{path: string} |undefined} [args]
   **/
  async createTransportInt(args) {
    if (this.transportInt != null) {
      return
    }

    if (
      // @ts-ignore
      this.args &&
      // @ts-ignore
      (this.args?.reliability === 'unreliableOnly' ||
        // @ts-ignore
        typeof this.args?.reliability === 'undefined' ||
        // @ts-ignore
        this.args?.reliability === 'both') &&
      !this.args?.nodenativequic
    ) {
      await quicheLoaded
      checkQuicheInit(args)
    }

    if (
      this.args?.nodenativequic &&
      this.args?.reliability !== 'reliableOnly'
    ) {
      if (!nodeNativeLoaded) {
        await loadNodeNative()
      }
      if (!nodeNativeLoaded) {
        throw new WebTransportError('Unable to load node native quic support')
      }
    }

    try {
      let socket
      // @ts-ignore
      const reliability = this.args?.reliability || 'unreliableOnly'
      switch (reliability) {
        case 'unreliableOnly':
          if (this.args?.nodenativequic) {
            this.transportInt = new Http3WebTransportServerNative(this.args)
          } else {
            socket = new Http3WebTransportServerSocket(this.args)
            this.transportInt = new Http3WebTransportServer(this.args)
            this.transportInt.stopServer = socket.stopServer.bind(socket)
            socket.cobj = this.transportInt
            // @ts-ignore
            socket.jsobj = this
            // @ts-ignore
            this.transportInt.socket = socket
            socket.init()
          }
          break
        case 'reliableOnly':
          // @ts-ignore
          this.transportInt = new Http2WebTransportServer(this.args)
          break
        case 'both':
          {
            let server3
            if (this.args?.nodenativequic) {
              server3 = new Http3WebTransportServerNative(this.args)
            } else {
              socket = new Http3WebTransportServerSocket(this.args)
              server3 = new Http3WebTransportServer(this.args)
              server3.stopServer = socket.stopServer.bind(socket)
              socket.cobj = server3
              // @ts-ignore
              socket.jsobj = this
              server3.socket = socket
              socket.init()
            }

            // @ts-ignore
            const server2 = new Http2WebTransportServer(this.args)
            server2.jsobj = this
            this.transportInt = new TransportIntServerProxy([server2, server3])
          }
          break
      }
    } catch (/** @type {any} */ err) {
      log('Problem opening transports:', err)
      const error = new WebTransportError('Opening transport failed.')
      error.stack = err.stack

      throw error
    }

    this.transportInt.jsobj = this
    if (this.transportInt.createTransport) {
      this.transportInt.createTransport()
    }
  }
}

export class Http3Server extends HttpServer {
  /**
   *
   * @param {HttpServerInit} args
   */
  constructor(args) {
    super({ ...args, reliability: 'unreliableOnly' })
  }
}

export class Http2Server extends HttpServer {
  /**
   *
   * @param {HttpServerInit} args
   */
  constructor(args) {
    super({ ...args, reliability: 'reliableOnly' })
  }
}
