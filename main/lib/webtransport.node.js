import { HttpWTSession, konInitialError } from './common/session.js'
import { WebTransportBase } from './webtransportbase.js'
import { HttpClient } from './common/client.js'
import { Http2WebTransportClient } from './node/http2node/index.js'
import { logger } from './common/utils.js'

const log = logger(`webtransportnode(${process?.pid})`)

/**
 * @type {(arg0: import("./webtransportbase.js").HttpWebTransportInit) => void}
 */
let checkQuicheInit
/**
 * @type {new (arg0: import("./webtransportbase.js").HttpWebTransportInit) => any}
 */
let Http3WebTransportClientSocket
/**
 * @type {new (arg0: import("./webtransportbase.js").HttpWebTransportInit) => any}
 */
let Http3WebTransportClient
/**
 * @type {boolean}
 */
let quicheLoadedReady
// @ts-ignore
export const quicheLoaded = new Promise((resolve, reject) => {
  // @ts-ignore
  import('@fails-components/webtransport-transport-http3-quiche')
    .then(
      (
        /** @type {import("./http3quiche/session.js").TransportHttp3Quiche} */ http3lib
      ) => {
        /**
         * @type {import("./http3quiche/session.js").TransportHttp3Quiche}
         */
        ;({
          checkQuicheInit,
          // @ts-ignore
          Http3WebTransportClientSocket,
          // @ts-ignore
          Http3WebTransportClient
        } = http3lib)
        resolve(undefined)
      }
    )
    .finally(() => {
      quicheLoadedReady = true
    })
    .catch((error) => {
      log('Problem loading http3-quiche transport', error)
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

/** @type {typeof import('./node/http3native/index.js').Http3WebTransportClientNative} */
let Http3WebTransportClientNative
let nodeNativeLoaded = false
const loadNodeNative = async () => {
  if (nodeNativeAvailable && !nodeNativeLoaded) {
    try {
      const module = await import('./node/http3native/index.js')
      // Use the module here
      Http3WebTransportClientNative = module.Http3WebTransportClientNative
      nodeNativeLoaded = true
    } catch (err) {
      console.warn('Feature is flagged but failed to load:', err)
    }
  } else {
    console.log('Node native support for quic and http3 is not available')
  }
}
if (nodeNativeAvailable) {
  await loadNodeNative()
}

/**
 * @typedef {import('./webtransportbase.js').WebTransport} WebTransportInterface
 *
 * @implements {WebTransportInterface}
 */
export class WebTransport extends WebTransportBase {
  /**
   * @param{{client: HttpClient, sessionint: HttpWTSession, ourl: URL}} args
   */
  startUpConnection({ client, sessionint, ourl }) {
    const path = ourl.pathname + (ourl.search ?? '')
    client
      .handleConnection({ createTransport: true, path })
      .then(() => client.createWTSession(sessionint, path))
      .catch((error) => {
        if (client.transportIntSwitchToReliable) {
          log('Connecting to unreliable failed:', error)
          log('Now switching to reliable')
          client.transportIntSwitchToReliable()
          client
            .handleConnection({ createTransport: false, path })
            .then(() => client.createWTSession(sessionint, path))
            .catch((error) => {
              client.closeHookSession()
              sessionint[konInitialError](error)
            })
        } else {
          client.closeHookSession()
          sessionint[konInitialError](error)
        }
      })
  }

  static get supportsReliableOnly() {
    return true
  }

  /**
   * @param {import('./webtransportbase.js').HttpWebTransportInit} args
   * @return {{sessionint: HttpWTSession, client: HttpClient}}
   */
  createClient(args) {
    let createUnreliableClient
    if (
      !quicheLoadedReady &&
      // @ts-ignore
      !args?.forceReliable &&
      !args?.nodenativequic
    )
      throw new Error('Lib quiche loading attempt did not end')
    const nodenativequic = !!args?.nodenativequic
    if (nodenativequic && !nodeNativeLoaded) {
      throw new Error('Lib node native attempt did not end')
    }
    if (checkQuicheInit) {
      createUnreliableClient = function (/** @type {any} */ _client) {
        if (nodenativequic) {
          return new Http3WebTransportClientNative(args)
        }
        if (
          // @ts-ignore
          !args?.forceReliable
        ) {
          checkQuicheInit(args)
        }
        const socket = new Http3WebTransportClientSocket(args)
        const uclient = new Http3WebTransportClient(args)
        uclient.closeClientInt = uclient.closeClient
        uclient.closeClient = socket.closeClient.bind(socket)
        socket.cobj = uclient
        socket.jsobj = _client
        uclient.socket = socket
        socket.init()
        return uclient
      }
    }
    const client = new HttpClient({
      // eslint-disable-next-line no-unused-vars
      createReliableClient: function (client) {
        // @ts-ignore
        return new Http2WebTransportClient({ ...args })
      },
      createUnreliableClient,
      ...args
    })
    const sessionint = new HttpWTSession({
      /* object: args.session, */
      datagramsReadableType: args.datagramsReadableType,
      anticipatedConcurrentIncomingUnidirectionalStreams:
        args.anticipatedConcurrentIncomingUnidirectionalStreams,
      anticipatedConcurrentIncomingBidirectionalStreams:
        args.anticipatedConcurrentIncomingBidirectionalStreams,
      parentobj: client,
      sendBudget: args.sendBudget ?? 64 * 1024
    })
    return { client, sessionint }
  }
}
