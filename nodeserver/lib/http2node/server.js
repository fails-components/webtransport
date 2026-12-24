import { createSecureServer, constants } from 'node:http2'
import { log } from 'node:console'
import { webcrypto as crypto } from 'crypto'
import { supportedVersions } from '@fails-components/webtransport-capsules'
import { clearInterval } from 'node:timers'
import {
  createCapsuleWebtransportSession,
  SETTINGS_WT_SET,
  SETTINGS_WT_ENABLED,
  SETTINGS_WT_INITIAL_MAX_DATA,
  SETTINGS_WT_INITIAL_MAX_STREAM_DATA_BIDI_REMOTE,
  SETTINGS_WT_INITIAL_MAX_STREAM_DATA_UNI,
  SETTINGS_WT_INITIAL_MAX_STREAMS_BIDI,
  SETTINGS_WT_INITIAL_MAX_STREAMS_UNI,
  createWebTransportInit
} from '@fails-components/webtransport-capsules'
import { primordials } from '@fails-components/webtransport-node-backports'

const {
  ArrayFrom,
  ArrayIsArray,
  ArrayPrototypeFilter,
  ArrayPrototypeIncludes,
  ArrayPrototypeJoin,
  ArrayPrototypeMap,
  ArrayPrototypeSlice,
  ArrayPrototypeSome,
  Error,
  Number,
  NumberPrototypeToString,
  PromisePrototypeCatch,
  PromisePrototypeThen,
  RegExpPrototypeTest,
  SafeSet,
  StringPrototypeAt,
  StringPrototypeReplace,
  StringPrototypeSlice,
  StringPrototypeSplit,
  StringPrototypeTrim
} = primordials

/**
 * @typedef {import('@fails-components/webtransport-capsules').CapsParserControlable} CapsParserControlable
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

export class Http2WebTransportServer {
  /**
   * @param {NativeServerOptions} args
   */
  constructor(args) {
    let port = args?.port
    if (typeof port === 'undefined') port = 443
    this.port = Number(port)
    this.secret = args?.secret
    if (!this.secret) throw new Error('No secret set for Http2Server')
    this.host = args?.host || 'localhost'
    const cert = args?.certhttp2 ? args?.certhttp2 : args?.cert
    if (!cert) throw new Error('No cert set for Http2Server')
    const key = args?.privKeyhttp2 ? args?.privKeyhttp2 : args?.privKey
    if (!key) throw new Error('No privKey set for Http2Server')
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
    /** @type {import('@fails-components/webtransport-common/internal').HttpServerLike} */
    // @ts-ignore
    this.jsobj = undefined // the transport will set this

    // @ts-ignore
    this.serverInt = createSecureServer({
      key,
      cert,
      allowHTTP1: true /* Chromium uses http2 only, if there is already an existing http2 connection */,
      // @ts-ignore
      settings: /** @type {any} */ {
        enableConnectProtocol: true,
        // @ts-ignore
        customSettings: {
          [SETTINGS_WT_ENABLED]: 1,
          [SETTINGS_WT_INITIAL_MAX_DATA]: this.initialSessionFlowControlWindow, // SETTINGS_WT_INITIAL_MAX_DATA
          [SETTINGS_WT_INITIAL_MAX_STREAM_DATA_UNI]:
            this.initialStreamFlowControlWindow, // SETTINGS_WT_INITIAL_MAX_STREAM_DATA_UNI
          [SETTINGS_WT_INITIAL_MAX_STREAM_DATA_BIDI_REMOTE]:
            this.initialStreamFlowControlWindow, // SETTINGS_WT_INITIAL_MAX_STREAM_DATA_BIDI
          [SETTINGS_WT_INITIAL_MAX_STREAMS_UNI]:
            this.initialUnidirectionalStreams, // SETTINGS_WT_INITIAL_MAX_STREAMS_UNI
          [SETTINGS_WT_INITIAL_MAX_STREAMS_BIDI]:
            this.initialBidirectionalStreams // SETTINGS_WT_INITIAL_MAX_STREAMS_BIDI
        }
      },
      // @ts-ignore
      remoteCustomSettings: SETTINGS_WT_SET
    })

    this.serverInt.on('listening', () => {
      const addr = this.serverInt.address()
      const retObj = {
        // @ts-ignore
        port: addr?.port,
        // @ts-ignore
        host: addr?.address
      }
      // @ts-ignore
      this.jsobj.onServerListening(retObj)
    })

    this.serverInt.on('error', (error) => {
      this.jsobj.onServerError(error)
      /* TODO (stream) => {
        stream.close(constants.NGHTTP2_CONNECT_ERROR)
      }) */
    })

    this.serverInt.on('session', (session) => {
      let rtt = 100
      let adjust = 1
      // ok we got a session and want to measure RTT
      const pingupdater = () => {
        if (!session.closed)
          // eslint-disable-next-line no-unused-vars
          session.ping((err, duration, payload) => {
            if (!err) {
              rtt = adjust * duration + (1 - adjust) * rtt
              adjust = 0.2
              // @ts-ignore
              session.WTrtt = rtt
            }
          })
        else {
          clearInterval(pingsender)
          // @ts-ignore
          pingsender = undefined
        }
      }
      let pingsender = setInterval(pingupdater, 1000)
      pingupdater()

      session.on('close', () => {
        if (pingsender) clearInterval(pingsender)
      })
    })

    this.serverInt.on('close', () => {
      const retObj = {}
      // @ts-ignore
      this.jsobj.onServerClose(retObj)
    })

    this.serverInt.on(
      'upgrade',
      (request, stream /* actually a socket */, head) => {
        let path = request.url
        if (!path) {
          stream.destroy()
          return
        }
        while (path.length > 1 && path[0] === '/' && path[1] === '/') {
          path = StringPrototypeSlice(path, 1)
        }
        const header = { ...request.headers, ':path': path }
        const { websocketProt, webtransportProt } =
          this.checkProtocolHeader(header)
        if (webtransportProt) {
          header['wt-available-protocols'] = webtransportProt
        }
        if (!websocketProt) {
          stream.destroy()
          return
        }
        if (this.hasrequesthandler) {
          stream.head = head

          const retObj = {
            header,
            peerAddress: stream.remoteAddress + ':' + stream.remotePort,
            session: stream,
            protocol: 'websocketoverhttp1',
            head,
            transportPrivate: { websocketProt }
          }
          this.jsobj.onSessionRequest(retObj)
        } else if (this.paths[path]) {
          PromisePrototypeCatch(
            PromisePrototypeThen(
              this.sendHttp1Headers({
                stream,
                header,
                protocol: websocketProt
              }),
              () => {
                const capsuleSession = createCapsuleWebtransportSession({
                  stream,
                  isclient: false,
                  iswebsocket: true,
                  streamFlowControlWindow: this.initialStreamFlowControlWindow,
                  maxStreamFlowControlWindow:
                    this.streamFlowControlWindowSizeLimit,
                  shouldAutoTuneStreamReceiveWindow:
                    this.streamShouldAutoTuneReceiveWindow,
                  sessionFlowControlWindow:
                    this.initialSessionFlowControlWindow,
                  shouldAutoTuneSessionReceiveWindow:
                    this.sessionShouldAutoTuneReceiveWindow,
                  maxSessionFlowControlWindow:
                    this.sessionFlowControlWindowSizeLimit,
                  head
                })
                const retObj = {
                  control: capsuleSession,
                  creator: capsuleSession,
                  path,
                  header,
                  peerAddress: stream.remoteAddress + ':' + stream.remotePort,
                  reliable: true,
                  sendBudget: this.streamFlowControlWindowSizeLimit,
                  object: this // My server
                }
                this.jsobj.onHttpWTSessionVisitor?.(retObj)
              }
            ),
            (/** @type {any} */ error) => {
              log('Problem sendHttp1Header', error)
              stream.destroy()
            }
          )
        } else {
          stream.destroy()
        }
      }
    )

    this.serverInt.on('stream', (stream, header) => {
      stream.on('error', () => {
        // we ignore errors, here, another handler is installed later
      })
      if (header[':method'] !== 'CONNECT') {
        // Only accept CONNECT requests
        stream.respond({
          ':status': '406'
        })
        stream.close(constants.NGHTTP2_REFUSED_STREAM)
        return
      }
      /**
       * @type {string|undefined}
       */
      let websocketProt
      if (
        header[':protocol'] === 'websocket' &&
        header['sec-websocket-protocol']
      ) {
        let obj = this.checkProtocolHeader(header)
        websocketProt = obj.websocketProt
        if (obj.webtransportProt) {
          header['wt-available-protocols'] = obj.webtransportProt
        }
      }
      if (
        header[':protocol'] === 'webtransport' &&
        header['wt-available-protocols']
      ) {
        let splitted = ArrayPrototypeMap(
          StringPrototypeSplit(
            // @ts-ignore
            header['wt-available-protocols'],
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
          stream.respond({
            ':status': '406'
          })
          stream.close(constants.NGHTTP2_REFUSED_STREAM)
          return
        }
        splitted = ArrayPrototypeMap(splitted, (/** @type {string} */ el) =>
          StringPrototypeSlice(el, 1, -1)
        )
        if (
          ArrayPrototypeSome(splitted, (/** @type {string} */ el) =>
            RegExpPrototypeTest(/\\([^"\\])/, el)
          )
        ) {
          stream.close(constants.NGHTTP2_REFUSED_STREAM)
          return
        }
        header['wt-available-protocols'] = ArrayPrototypeMap(
          splitted,
          (/** @type {string} */ el) =>
            StringPrototypeReplace(el, /\\(["\\])/g, '$1')
        )
      }
      if (header[':protocol'] !== 'webtransport' && !websocketProt) {
        stream.respond({
          ':status': '406'
        })
        stream.close(constants.NGHTTP2_REFUSED_STREAM)
        return
      }
      if (!header[':path']) {
        stream.respond({
          ':status': '406'
        })
        stream.close(constants.NGHTTP2_REFUSED_STREAM)
        return
      }
      let path = header[':path']
      while (path.length > 1 && path[0] === '/' && path[1] === '/') {
        path = path?.slice(1)
      }
      header[':path'] = path // also adapt it for the middleware
      if (this.hasrequesthandler) {
        const socket = stream.session?.socket

        const retObj = {
          header,
          peerAddress: socket?.remoteAddress + ':' + socket?.remotePort,
          session: stream,
          protocol: websocketProt ? 'websocket' : 'capsule',
          transportPrivate: { websocketProt }
        }
        this.jsobj.onSessionRequest(retObj)
      } else if (this.paths[path]) {
        const socket = stream.session?.socket
        const remoteSettings = stream?.session?.remoteSettings
        let capsuleSession
        try {
          capsuleSession = createCapsuleWebtransportSession({
            stream,
            isclient: false,
            iswebsocket: !!websocketProt,
            streamFlowControlWindow: this.initialStreamFlowControlWindow,
            maxStreamFlowControlWindow: this.streamFlowControlWindowSizeLimit,
            shouldAutoTuneStreamReceiveWindow:
              this.streamShouldAutoTuneReceiveWindow,
            sessionFlowControlWindow: this.initialSessionFlowControlWindow,
            shouldAutoTuneSessionReceiveWindow:
              this.sessionShouldAutoTuneReceiveWindow,
            maxSessionFlowControlWindow: this.sessionFlowControlWindowSizeLimit,
            remoteSettings,
            headers: header
          })
        } catch {
          stream.close(constants.NGHTTP2_PROTOCOL_ERROR)
          return
        }
        const retObj = {
          creator: capsuleSession,
          control: capsuleSession,
          path,
          header,
          peerAddress: socket?.remoteAddress + ':' + socket?.remotePort,
          reliable: true,
          sendBudget: this.streamFlowControlWindowSizeLimit,
          object: this // My server
        }
        const resp = {
          ':status': '200'
        }

        if (websocketProt) {
          // @ts-ignore
          resp['sec-websocket-protocol'] = websocketProt
        } else {
          // @ts-ignore
          resp['webtransport-init'] = createWebTransportInit({
            initialUnidirectionalStreams: this.initialUnidirectionalStreams,
            initialBidirectionalLocalStreams: this.initialBidirectionalStreams,
            initialBidirectionalRemoteStreams: this.initialBidirectionalStreams
          })
        }
        stream.respond(resp)
        this.jsobj.onHttpWTSessionVisitor?.(retObj)
      } else {
        stream.respond({
          ':status': '404'
        })
        stream.end()
        stream.close()
        // eslint-disable-next-line no-useless-return
        return
      }
    })
  }

  /**
   * @param {import("http2").IncomingHttpHeaders} header
   * @return {{websocketProt: string|undefined, webtransportProt?: string}}
   */
  checkProtocolHeader(header) {
    const rawHeader = header['sec-websocket-protocol']
    const sechead =
      typeof rawHeader === 'string'
        ? ArrayPrototypeMap(
            StringPrototypeSplit(rawHeader, ','),
            (/** @type {string} */ el) => StringPrototypeTrim(el)
          )
        : undefined
    let prots
    if (!ArrayIsArray(sechead)) {
      prots = [sechead]
    } else {
      prots = sechead
    }
    prots = ArrayPrototypeFilter(
      ArrayPrototypeFilter(
        ArrayPrototypeMap(prots, (/** @type {string | undefined} */ el) =>
          el ? StringPrototypeSplit(el, '_') : [undefined, undefined]
        ),
        (/** @type {(string | undefined)[]} */ el) => el[0] === 'webtransport'
      ),
      (/** @type {(string | undefined)[]} */ el) =>
        el[1] ? ArrayPrototypeIncludes(supportedVersions, el[1]) : false
    )
    if (prots.length > 0) {
      const selWtVersion = prots[0][1]
      prots = ArrayPrototypeFilter(
        prots,
        (/** @type {(string | undefined)[]} */ el) => el[1] === selWtVersion
      )
      /** @type {{websocketProt: string|undefined, webtransportProt?: string}} */
      const retObj = {
        websocketProt: ArrayPrototypeJoin(
          ArrayPrototypeSlice(prots[0], 0, 2),
          '_'
        )
      }
      if (
        ArrayPrototypeSome(
          prots,
          (/** @type {(string | undefined)[]} */ el) => el[2]
        )
      ) {
        // @ts-ignore
        retObj.webtransportProt = ArrayFrom(
          new SafeSet(
            ArrayPrototypeMap(
              ArrayPrototypeFilter(
                prots,
                (/** @type {(string | undefined)[]} */ el) => el[2]
              ),
              (/** @type {(string | undefined)[]} */ el) =>
                ArrayPrototypeJoin(ArrayPrototypeSlice(el, 2), '_')
            )
          )
        )
      }
      return retObj
    } else return { websocketProt: undefined }
  }

  startServer() {
    this.serverInt.listen(this.port, this.host)
  }

  stopServer() {
    this.serverInt.close()
    // TODO call close on all sessions
  }

  /**
   * @param {string|string[]} cert
   * @param {string|string[]} privKey
   * @param {boolean} http2only
   * */
  // eslint-disable-next-line no-unused-vars
  updateCert(cert, privKey, http2only) {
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
   * @param {{stream: import('net').Socket, header: any, protocol: string}} args
   */
  async sendHttp1Headers({ stream, header, protocol }) {
    try {
      const digi = await crypto.subtle.digest(
        'SHA-1',
        new TextEncoder().encode(
          header['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
        )
      )
      const wstoken = Buffer.from(digi).toString('base64')
      stream.write(
        'HTTP/1.1 101 Switching Protocols\r\n' +
          'Upgrade: websocket\r\n' +
          'Connection: Upgrade\r\n' +
          'Sec-WebSocket-Protocol: ' +
          protocol +
          '\r\n' +
          'Sec-WebSocket-Accept: ' +
          wstoken +
          '\r\n' +
          '\r\n'
      )
      // @ts-ignore
    } catch (error) {
      log('Problem decoding websocket token:', error)
      stream.destroy()
    }
  }

  /**
   * @param {NativeFinishSessionRequest} args
   */
  finishSessionRequest({
    header,
    peerAddress,
    userData,
    session: stream,
    status,
    protocol,
    head,
    path,
    transportPrivate,
    selectedProtocol
  }) {
    if (status !== 200) {
      if (protocol === 'websocketoverhttp1') {
        stream.destroy()
      } else {
        stream.respond({
          ':status': NumberPrototypeToString(status)
        })
        stream.end()
        stream.close()
      }
    } else {
      if (protocol === 'websocketoverhttp1') {
        PromisePrototypeCatch(
          PromisePrototypeThen(
            this.sendHttp1Headers({
              // @ts-ignore
              stream,
              header,
              protocol: selectedProtocol
                ? // @ts-ignore
                  transportPrivate.websocketProt + '_' + selectedProtocol
                : // @ts-ignore
                  transportPrivate.websocketProt
            }),
            () => {
              const capsuleSession = createCapsuleWebtransportSession({
                stream,
                isclient: false,
                iswebsocket: true,
                streamFlowControlWindow: this.initialStreamFlowControlWindow,
                maxStreamFlowControlWindow:
                  this.streamFlowControlWindowSizeLimit,
                shouldAutoTuneStreamReceiveWindow:
                  this.streamShouldAutoTuneReceiveWindow,
                sessionFlowControlWindow: this.initialSessionFlowControlWindow,
                shouldAutoTuneSessionReceiveWindow:
                  this.sessionShouldAutoTuneReceiveWindow,
                maxSessionFlowControlWindow:
                  this.sessionFlowControlWindowSizeLimit,
                head
              })
              const retObj = {
                creator: capsuleSession,
                control: capsuleSession,
                path,
                header,
                peerAddress,
                sendBudget: this.streamFlowControlWindowSizeLimit,
                userData
              }
              this.jsobj.onHttpWTSessionVisitor?.(retObj)
            }
          ),
          (/** @type {any} */ error) => {
            log('sendHttp1Headers error', error)
          }
        )
      } else {
        const resp = {
          ':status': '200'
        }
        // @ts-ignore
        if (transportPrivate?.websocketProt)
          // @ts-ignore
          resp['sec-websocket-protocol'] = selectedProtocol
            ? // @ts-ignore
              transportPrivate.websocketProt + '_' + selectedProtocol
            : // @ts-ignore
              transportPrivate.websocketProt
        else {
          if (selectedProtocol)
            // @ts-ignore
            resp['wt-protocol'] = '"' + selectedProtocol + '"'
          // @ts-ignore
          resp['webtransport-init'] = createWebTransportInit({
            initialUnidirectionalStreams: this.initialUnidirectionalStreams,
            initialBidirectionalLocalStreams: this.initialBidirectionalStreams,
            initialBidirectionalRemoteStreams: this.initialBidirectionalStreams
          })
        }
        stream.respond(resp)
        const remoteSettings = stream?.session?.remoteSettings
        let capsuleSession
        try {
          capsuleSession = createCapsuleWebtransportSession({
            stream,
            isclient: false,
            iswebsocket: protocol === 'websocket',
            streamFlowControlWindow: this.initialStreamFlowControlWindow,
            maxStreamFlowControlWindow: this.streamFlowControlWindowSizeLimit,
            shouldAutoTuneStreamReceiveWindow:
              this.streamShouldAutoTuneReceiveWindow,
            sessionFlowControlWindow: this.initialSessionFlowControlWindow,
            shouldAutoTuneSessionReceiveWindow:
              this.sessionShouldAutoTuneReceiveWindow,
            maxSessionFlowControlWindow: this.sessionFlowControlWindowSizeLimit,
            remoteSettings,
            headers: header
          })
        } catch {
          stream.close(constants.NGHTTP2_PROTOCOL_ERROR)
          return
        }
        const retObj = {
          control: capsuleSession,
          creator: capsuleSession,
          path,
          header,
          sendBudget: this.streamFlowControlWindowSizeLimit,
          peerAddress,
          userData
        }
        this.jsobj.onHttpWTSessionVisitor?.(retObj)
      }

      // @ts-ignore
    }
  }
}
