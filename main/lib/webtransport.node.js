import { createWebTransportSession } from '@fails-components/webtransport-common'
import {
  HttpClient,
  kSetSessionSetter,
  konInitialError,
  logger
} from '@fails-components/webtransport-common/internal'
import {
  WebTransportBase,
  kCreateClient,
  kStartUpConnection
} from './webtransportbase.js'
import { Http2WebTransportClient } from './nodeclient/http2node/index.js'
import { loadQuiche } from './quicheloader.js'
import {
  loadNodeNativeClient,
  nodeNativeAvailable
} from './nodenativeloader.js'

const log = logger(`webtransportnode(${process?.pid})`)

/** @type {typeof import('./nodeclient/http3native/index.js').Http3WebTransportClientNative} */
let Http3WebTransportClientNative
let nodeNativeLoaded = false
if (nodeNativeAvailable) {
  const module = await loadNodeNativeClient()
  if (module) {
    Http3WebTransportClientNative = module.Http3WebTransportClientNative
    nodeNativeLoaded = true
  }
}

/**
 * @typedef {import('@fails-components/webtransport-common/internal').WebTransportSessionImpl} WebTransportSessionImpl
 * @typedef {import('./webtransportbase.js').WebTransport} WebTransportInterface
 *
 * @implements {WebTransportInterface}
 */
export class WebTransport extends WebTransportBase {
  /**
   * @param{{client: HttpClient, sessionint: WebTransportSessionImpl, ourl: URL}} args
   */
  [kStartUpConnection]({ client, sessionint, ourl }) {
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
   * @return {{sessionint: WebTransportSessionImpl, client: HttpClient}}
   */
  [kCreateClient](args) {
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
    const sessionint = createWebTransportSession({
      /* object: args.session, */
      datagramsReadableType: args.datagramsReadableType,
      anticipatedConcurrentIncomingUnidirectionalStreams:
        args.anticipatedConcurrentIncomingUnidirectionalStreams,
      anticipatedConcurrentIncomingBidirectionalStreams:
        args.anticipatedConcurrentIncomingBidirectionalStreams,
      onClientConnected: (evt) => client.onClientConnected(evt),
      sendBudget: args.sendBudget ?? 64 * 1024,
      onSessionSetter: (setter) => client[kSetSessionSetter](setter)
    })
    return { client, sessionint }
  }
}
