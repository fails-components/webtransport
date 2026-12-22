import { createHttpWTSession } from './common/index.js'
import {
  HttpClient,
  kSetSessionSetter,
  konInitialError,
  logger
} from './common/index.internal.js'
import { WebTransportBase } from './webtransportbase.js'
import { Http2WebTransportClient } from './nodeclient/http2node/index.js'
import { loadQuiche } from './quicheloader.js'

const log = logger(`webtransportnode(${process?.pid})`)

const nodeNativeAvailable =
  Boolean(process?.versions?.openssl) &&
  !process?.env?.NODE_SKIP_CRYPTO &&
  // @ts-ignore
  !!process?.features?.quic &&
  parseInt(process?.versions?.node?.split?.('.')?.[0], 10) >= 27

/** @type {typeof import('./nodeclient/http3native/index.js').Http3WebTransportClientNative} */
let Http3WebTransportClientNative
let nodeNativeLoaded = false
const loadNodeNative = async () => {
  if (nodeNativeAvailable && !nodeNativeLoaded) {
    try {
      const module = await import('./nodeclient/http3native/index.js')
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
 * @typedef {import('./common/index.internal.js').HttpWTSession} HttpWTSession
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
    const nodenativequic = !!args?.nodenativequic
    if (nodenativequic && !nodeNativeLoaded) {
      throw new Error('Lib node native attempt did not end')
    }
    const createUnreliableClient = async function (/** @type {any} */ _client) {
      if (nodenativequic) {
        return new Http3WebTransportClientNative(args)
      }
      const {
        checkQuicheInit,
        Http3WebTransportClientSocket,
        Http3WebTransportClient
      } = await loadQuiche()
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
    const client = new HttpClient({
      // eslint-disable-next-line no-unused-vars
      createReliableClient: function (client) {
        // @ts-ignore
        return new Http2WebTransportClient({ ...args })
      },
      createUnreliableClient,
      ...args
    })
    const sessionint = createHttpWTSession({
      /* object: args.session, */
      datagramsReadableType: args.datagramsReadableType,
      anticipatedConcurrentIncomingUnidirectionalStreams:
        args.anticipatedConcurrentIncomingUnidirectionalStreams,
      anticipatedConcurrentIncomingBidirectionalStreams:
        args.anticipatedConcurrentIncomingBidirectionalStreams,
      parentobj: client,
      sendBudget: args.sendBudget ?? 64 * 1024,
      onSessionSetter: (setter) => client[kSetSessionSetter](setter)
    })
    return { client, sessionint }
  }
}
