// @ts-nocheck not helpful as long as we have no type definitions
import { listen, QuicEndpoint } from 'node:quic'
import { createCapsuleWebtransportSession } from '@fails-components/webtransport-capsules'
import { primordials } from '@fails-components/webtransport-node-backports'
import { logger } from '@fails-components/webtransport-common/internal'
import dns from 'node:dns/promises'
import { isIP } from 'node:net'
import { createPrivateKey } from 'node:crypto'

const {
  ArrayPrototypeMap,
  ArrayPrototypeSome,
  BigInt,
  Boolean,
  Error,
  Number,
  NumberPrototypeToString,
  PromisePrototypeCatch,
  PromisePrototypeThen,
  RegExpPrototypeTest,
  StringPrototypeAt,
  StringPrototypeReplace,
  StringPrototypeSlice,
  StringPrototypeSplit,
  StringPrototypeTrim
} = primordials

const log = logger(`webtransport:http3:native:server(${process?.pid})`)

export class Http3WebTransportServerNative {
  /**
   * @param {import('../../../lib/server.js').NativeServerOptions} args
   */
  constructor(args) {
    let port = args?.port
    if (typeof port === 'undefined') port = 443
    this.port = Number(port)
    this.secret = args?.secret
    if (!this.secret) throw new Error('No secret set for Http3Server')
    this.host = args?.host || 'localhost'
    if (!args?.cert) throw new Error('No cert set for Http3Server')
    const encoder = new TextEncoder()
    this.cert_ = encoder.encode(args?.cert)
    this.key_ = createPrivateKey(encoder.encode(args?.privKey))
    if (!this.key_) throw new Error('No privKey set for Http3Server')
    // this.maxConnections = args?.maxConnections
    this.initialStreamFlowControlWindow =
      args?.initialStreamFlowControlWindow || 16 * 1024 // 16 KB
    this.initialSessionFlowControlWindow =
      args?.initialSessionFlowControlWindow || 16 * 1024 // 16 KB

    this.initialBidirectionalStreams = args?.initialBidirectionalStreams || 100
    this.initialUnidirectionalStreams =
      args?.initialUnidirectionalStreams || 100

    this.streamShouldAutoTuneReceiveWindow =
      args.streamShouldAutoTuneReceiveWindow || true
    this.streamFlowControlWindowSizeLimit =
      args?.streamFlowControlWindowSizeLimit || 6 * 1024 * 1024

    this.sessionShouldAutoTuneReceiveWindow =
      args.sessionShouldAutoTuneReceiveWindow || true
    this.sessionFlowControlWindowSizeLimit =
      args?.sessionFlowControlWindowSizeLimit || 15 * 1024 * 1024

    /** @type {Record<string, boolean>} */
    this.paths = {}
    this.hasrequesthandler = false
    /** @type {import('@fails-components/webtransport-common').HttpServerLike} */
    // @ts-ignore
    this.jsobj = undefined // the transport will set this

    this.forceCapsules = Boolean(args?.forceCapsules)
    this.serverStatus_ = 'unstarted'
  }

  startServer() {
    if (this.serverStatus_ != 'unstarted') {
      log('Server was already started, abort')
      return
    }
    this.serverStatus_ = 'starting'

    const sni = {}
    sni[isIP(this.host) == 0 ? this.host : '*'] = {
      keys: [this.key_],
      certs: [this.cert_]
    }

    const getHostaddress = async () => {
      const iptype = isIP(this.host)
      if (iptype === 4 || iptype === 6) {
        return { ip: this.host, family: iptype }
      }
      const { address, family } = await dns.lookup(this.host)

      return { ip: address, family }
    }

    PromisePrototypeCatch(
      PromisePrototypeThen(
        PromisePrototypeThen(
          getHostaddress(),
          // eslint-disable-next-line no-unused-vars
          async ({ ip, family }) => {
            this.endpoint = new QuicEndpoint({
              address: { address: ip, port: this.port }
            })
            const servernative = this
            return await listen(
              async (serverSession) => {
                // yay we got a server session
                serverSession.onerror = (error) => {
                  log('Unknown serverSession error:', error)
                }
                // what we really want is the client opening a webtransport session
                serverSession.onsettings = (aopts) => {
                  if (
                    servernative.forceCapsules ||
                    !aopts.enableDatagrams ||
                    !aopts.enableWebtransport
                  ) {
                    serverSession.useCapsules = true
                  }
                }
                // eslint-disable-next-line no-unused-vars
                serverSession.connection.onhandshake = function (info) {
                  if (
                    !this?.remoteTransportParams?.maxDatagramFrameSize ||
                    BigInt(this?.remoteTransportParams?.maxDatagramFrameSize) <=
                      0
                  ) {
                    serverSession.useCapsules = true
                  }
                }
                // eslint-disable-next-line no-unused-vars
                serverSession.onstream = function (stream) {
                  // console.log('onstream', stream)
                }
              },
              {
                alpn: ['h3'],
                sni,
                application: {
                  enableConnectProtocol: true, // needed to start a webtransport session
                  enableDatagrams: !this.forceCapsules,
                  enableWebtransport: !this.forceCapsules,
                  maxStreamWindow: this.streamFlowControlWindowSizeLimit,
                  maxWindow: this.sessionFlowControlWindowSizeLimit
                },
                transportParams: {
                  initialMaxStreamDataBidiLocal:
                    this.initialStreamFlowControlWindow,
                  initialMaxStreamDataBidiRemote:
                    this.initialStreamFlowControlWindow,
                  initialMaxStreamDataUni: this.initialStreamFlowControlWindow,
                  initialMaxData: this.sessionFlowControlWindowSizeLimit, // or something else
                  initialMaxStreamsBidi: this.initialBidirectionalStreams,
                  initialMaxStreamsUni: this.initialUnidirectionalStreams,
                  maxDatagramFrameSize: 1200 // required to start a webtransport session
                },
                endpoint: this.endpoint,
                onheaders(headers) {
                  // we got a stream with headers
                  if (
                    !headers[':path'] ||
                    headers?.[':scheme'] !== 'https' ||
                    headers?.[':method'] !== 'CONNECT' ||
                    (headers?.[':protocol'] !== 'webtransport' &&
                      headers?.[':protocol'] !== 'webtransport-h3')
                  ) {
                    // no webtransport no nothing, go away I do not like you
                    this.sendHeaders({ ':status': '404' })
                    this.writer.endSync()
                    return
                  }

                  if (headers['wt-available-protocols']) {
                    let splitted = ArrayPrototypeMap(
                      StringPrototypeSplit(
                        // @ts-ignore
                        headers['wt-available-protocols'],
                        ','
                      ),
                      (/** @type {string} */ el) => StringPrototypeTrim(el)
                    )
                    if (
                      ArrayPrototypeSome(
                        splitted,
                        (/** @type {string} */ el) =>
                          typeof el !== 'string' ||
                          el.length < 2 ||
                          el[0] !== '"' ||
                          StringPrototypeAt(el, -1) !== '"'
                      )
                    ) {
                      this.sendHeaders({ ':status': '406' }, { terminal: true })
                      return
                    }
                    splitted = ArrayPrototypeMap(
                      splitted,
                      (/** @type {string} */ el) =>
                        StringPrototypeSlice(el, 1, -1)
                    )
                    if (
                      ArrayPrototypeSome(splitted, (/** @type {string} */ el) =>
                        RegExpPrototypeTest(/\\([^"\\])/, el)
                      )
                    ) {
                      this.sendHeaders({ ':status': '406' })
                      this.writer.endSync()
                      return
                    }
                    headers['wt-available-protocols'] = ArrayPrototypeMap(
                      splitted,
                      (/** @type {string} */ el) =>
                        StringPrototypeReplace(el, /\\(["\\])/g, '$1')
                    )
                  }
                  let path = headers[':path']
                  while (
                    path.length > 1 &&
                    path[0] === '/' &&
                    path[1] === '/'
                  ) {
                    path = StringPrototypeSlice(path, 1)
                  }
                  headers[':path'] = path // also adapt it for the middleware
                  const session = this.session
                  const handshake = session.opened
                  const useCapsules = Boolean(
                    servernative.forceCapsules ||
                    session.useCapsules ||
                    headers['capsule-protocol'] === '?1'
                  )
                  this.useCapsules = useCapsules
                  if (servernative.hasrequesthandler) {
                    const retObj = {
                      header: headers,
                      peerAddress:
                        handshake?.remote?.address +
                        ':' +
                        handshake?.remote?.port,
                      protocol: 'http3:node:native',
                      session: this /* the session stream */
                    }
                    servernative.jsobj.onSessionRequest(retObj)
                  } else if (servernative.paths[path]) {
                    if (useCapsules) {
                      this.sendHeaders(
                        { ':status': '200', 'capsule-protocol': '?1' },
                        { terminal: false }
                      )
                      const capsuleSession = createCapsuleWebtransportSession({
                        stream: this,
                        isclient: false,
                        iswebsocket: false,
                        streamFlowControlWindow:
                          servernative.initialStreamFlowControlWindow,
                        maxStreamFlowControlWindow:
                          servernative.streamFlowControlWindowSizeLimit,
                        shouldAutoTuneStreamReceiveWindow:
                          servernative.streamShouldAutoTuneReceiveWindow,
                        sessionFlowControlWindow:
                          servernative.initialSessionFlowControlWindow,
                        shouldAutoTuneSessionReceiveWindow:
                          servernative.sessionShouldAutoTuneReceiveWindow,
                        maxSessionFlowControlWindow:
                          servernative.sessionFlowControlWindowSizeLimit,
                        headers
                      })
                      const retObj = {
                        control: capsuleSession,
                        creator: capsuleSession,
                        path,
                        header: headers,
                        peerAddress:
                          handshake?.remote?.address +
                          ':' +
                          handshake?.remote?.port,
                        reliable: true,
                        object: servernative // My server
                      }
                      servernative.jsobj.onHttpWTSessionVisitor(retObj)
                    } else {
                      const retObj = {
                        control: this,
                        creator: session,
                        path,
                        header: headers,
                        peerAddress:
                          handshake?.remote?.address +
                          ':' +
                          handshake?.remote?.port,
                        reliable: false,
                        object: servernative // My server
                      }
                      this.sendHeaders(
                        { ':status': '200' },
                        { terminal: false, webtransport: true }
                      )
                      // may be we need another call, see nghttp3 docu
                      servernative.jsobj.onHttpWTSessionVisitor(retObj)
                    }
                  } else {
                    this.sendHeaders({ ':status': '404' })
                    this.writer.writeSync('Path does not exist')
                    this.writer.endSync()
                    // eslint-disable-next-line no-useless-return
                    return
                  }
                }
              }
            )
          }
        ),
        (server) => {
          this.serverInt = server
          this.serverStatus_ = 'started'
          const addr = this.serverInt.address
          const retObj = {
            // @ts-ignore
            port: addr?.port,
            // @ts-ignore
            host: addr?.address
          }
          // @ts-ignore
          this.jsobj.onServerListening(retObj)
          log('Server to ', this.host, 'started')
        }
      ),
      (error) => {
        this.serverStatus_ = 'error'
        log('Error starting webtransport server:', this.host, error)
        this.jsobj.onServerError(error)
      }
    )
  }

  stopServer() {
    log('Call destroy on server')
    this.serverInt.destroy()
  }

  /**
   * @param {string|string[]} cert
   * @param {string|string[]} privKey
   * @param {boolean} http2only
   * */
  updateCert(cert, privKey, http2only) {
    if (!http2only) {
      const encoder = new TextEncoder()
      this.cert_ = encoder.encode(cert)
      this.key_ = createPrivateKey(encoder.encode(privKey))
      if (this.endpoint) {
        const sni = {}
        sni[this.host] = {
          keys: [this.key_],
          certs: [this.cert_]
        }
        this.endpoint.setSNIContexts(sni)
      }
    }
    this.serverInt.setSecureContext({ key: privKey, cert })
  }

  /**
   * @param {boolean} isset
   */
  setJSRequestHandler(isset) {
    this.hasrequesthandler = isset
  }

  /**
   * @param {string} path
   */
  addPath(path) {
    this.paths[path] = true
  }

  /**
   * @param {import('../../../lib/server.js').NativeFinishSessionRequest} args
   */
  finishSessionRequest({
    header,
    peerAddress,
    userData,
    session: stream,
    status,
    path,
    selectedProtocol
  }) {
    if (status !== 200) {
      stream.sendHeaders({ ':status': NumberPrototypeToString(status) })
      stream.writer.endSync()
      return
    }
    const resp = {
      ':status': '200'
    }
    if (selectedProtocol)
      // @ts-ignore
      resp['wt-protocol'] = '"' + selectedProtocol + '"'
    const useCapsules = Boolean(
      this.forceCapsules ||
      stream.useCapsules ||
      header?.['capsule-protocol'] === '?1'
    )
    if (useCapsules) {
      resp['capsule-protocol'] = '?1'
      stream.sendHeaders(resp, { terminal: false })
      const capsuleSession = createCapsuleWebtransportSession({
        stream,
        isclient: false,
        iswebsocket: false,
        streamFlowControlWindow: this.initialStreamFlowControlWindow,
        maxStreamFlowControlWindow: this.streamFlowControlWindowSizeLimit,
        shouldAutoTuneStreamReceiveWindow:
          this.streamShouldAutoTuneReceiveWindow,
        sessionFlowControlWindow: this.initialSessionFlowControlWindow,
        shouldAutoTuneSessionReceiveWindow:
          this.sessionShouldAutoTuneReceiveWindow,
        maxSessionFlowControlWindow: this.sessionFlowControlWindowSizeLimit,
        headers: header
      })
      const retObj = {
        control: capsuleSession,
        creator: capsuleSession,
        path,
        header,
        peerAddress,
        userData,
        reliable: true,
        object: this // My server
      }
      this.jsobj.onHttpWTSessionVisitor(retObj)
      return
    }
    const retObj = {
      control: stream,
      creator: stream.session,
      path,
      header,
      peerAddress,
      userData,
      reliable: false,
      object: this // My server
    }
    stream.sendHeaders(resp, { terminal: false, webtransport: true })
    // may be we need to do something else
    this.jsobj.onHttpWTSessionVisitor(retObj)
  }
}
