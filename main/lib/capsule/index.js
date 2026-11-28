import { CapsuleWebTransportSession } from './session.js'

export const SETTINGS_WT_INITIAL_MAX_DATA = 0x2b61
export const SETTINGS_WT_INITIAL_MAX_STREAM_DATA_UNI = 0x2b62
export const SETTINGS_WT_INITIAL_MAX_STREAM_DATA_BIDI = 0x2b63
export const SETTINGS_WT_INITIAL_MAX_STREAMS_UNI = 0x2b64
export const SETTINGS_WT_INITIAL_MAX_STREAMS_BIDI = 0x2b65
export const SETTINGS_WT_SET = [
  SETTINGS_WT_INITIAL_MAX_DATA,
  SETTINGS_WT_INITIAL_MAX_STREAM_DATA_UNI,
  SETTINGS_WT_INITIAL_MAX_STREAM_DATA_BIDI,
  SETTINGS_WT_INITIAL_MAX_STREAMS_UNI,
  SETTINGS_WT_INITIAL_MAX_STREAMS_BIDI
]

/**
 * @type {typeof import("./parser/node/capsuleparser.js").Http2CapsuleParser}}
 */
let Http2CapsuleParser
/**
 * @type {typeof import("./parser/node/websocketparser.js").WebSocketParser }
 */
let WebSocketParser

/**
 * @param {object} args
 * @param {typeof import("./parser/node/capsuleparser.js").Http2CapsuleParser} args.Http2CapsuleParser
 * @param {typeof import("./parser/node/websocketparser.js").WebSocketParser} args.WebSocketParser
 */

export function setupNodejsParser({
  Http2CapsuleParser: Http2CapsuleParserImport,
  WebSocketParser: WebSocketParserImport
}) {
  Http2CapsuleParser = Http2CapsuleParserImport
  WebSocketParser = WebSocketParserImport
}

/**
 * @type {typeof import("./parser/browser/browserparser.js").BrowserParser}}
 */
let BrowserParser

/**
 * @param {object} args
 * @param {typeof import("./parser/browser/browserparser.js").BrowserParser} args.BrowserParser
 */

export function setupBrowserParser({ BrowserParser: BrowserParserImport }) {
  BrowserParser = BrowserParserImport
}

/**
 * @typedef {import('./session.js').CapsParserControlable} CapsParserControlable
 */

/**
 * @param {object} args
 * @param {WebSocket} [args.ws]
 * @param {import('node:http2').Http2Stream} [args.stream]
 * @param {boolean} args.isclient
 * @param {boolean} [args.iswebsocket]
 * @param {number} args.streamFlowControlWindow
 * @param {number} args.maxStreamFlowControlWindow
 * @param {boolean} [args.shouldAutoTuneStreamReceiveWindow]
 * @param {number} [args.maxBidirectionalIncomingStream]
 * @param {number} [args.maxUnidirectionIncomingStreams]
 * @param {number} args.sessionFlowControlWindow
 * @param {boolean} [args.shouldAutoTuneSessionReceiveWindow]
 * @param {number} args.maxSessionFlowControlWindow
 * @param {(controller: CapsParserControlable) => void } [args.installCloseHandlers]
 * @param {ReturnType<typeof import('node:http2').getDefaultSettings>} [args.remoteSettings]
 * @param {Uint8Array} [args.head]
 * @returns  {CapsuleWebTransportSession}
 */
export function createCapsuleWebtransportSession({
  ws,
  stream,
  isclient,
  iswebsocket,
  streamFlowControlWindow,
  maxStreamFlowControlWindow,
  shouldAutoTuneStreamReceiveWindow,
  maxBidirectionalIncomingStream,
  maxUnidirectionIncomingStreams,
  sessionFlowControlWindow,
  shouldAutoTuneSessionReceiveWindow,
  maxSessionFlowControlWindow,
  installCloseHandlers,
  remoteSettings,
  head
}) {
  /**@type {number} */
  let initialStreamSendWindowOffsetBidi
  /**@type {number} */
  let initialStreamSendWindowOffsetUnidi
  /**@type {number} */
  let initialStreamReceiveWindowOffset
  /**@type {boolean} */
  let streamShouldAutoTuneReceiveWindow
  /**@type {number} */
  let streamReceiveWindowSizeLimit

  /**@type {number} */
  let sendWindowOffset
  /**@type {number} */
  let receiveWindowOffset
  /**@type {boolean} */
  let shouldAutoTuneReceiveWindow
  /**@type {number} */
  let receiveWindowSizeLimit
  /**@type {number} */
  let initialBidirectionalSendStreams // TODO, once supported by node, use initial settings
  /**@type {number} */
  let initialBidirectionalReceiveStreams = maxBidirectionalIncomingStream ?? 100
  /**@type {number} */
  let initialUnidirectionalSendStreams // TODO, once supported by node, use initial settings
  /**@type {number} */
  let initialUnidirectionalReceiveStreams =
    maxUnidirectionIncomingStreams ?? 100

  if (typeof ws !== 'undefined') {
    initialStreamSendWindowOffsetBidi = 0
    initialStreamSendWindowOffsetUnidi = 0
    initialStreamReceiveWindowOffset = streamFlowControlWindow ?? 16 * 1024 // 16 KB
    streamShouldAutoTuneReceiveWindow =
      shouldAutoTuneStreamReceiveWindow ?? true
    streamReceiveWindowSizeLimit = maxStreamFlowControlWindow ?? 6 * 1024 * 1024
    sendWindowOffset = 0
    receiveWindowOffset = sessionFlowControlWindow ?? 16 * 1024 // 16 KB
    shouldAutoTuneReceiveWindow = shouldAutoTuneSessionReceiveWindow ?? true
    receiveWindowSizeLimit = maxSessionFlowControlWindow ?? 15 * 1024 * 1024
    initialBidirectionalSendStreams = 0
    initialUnidirectionalSendStreams = 0
  } else if (typeof stream !== 'undefined') {
    const {
      [SETTINGS_WT_INITIAL_MAX_STREAMS_BIDI]:
        remoteBidirectionalStreams = undefined,
      [SETTINGS_WT_INITIAL_MAX_STREAMS_UNI]:
        remoteUnidirectionalStreams = undefined,
      [SETTINGS_WT_INITIAL_MAX_STREAM_DATA_BIDI]:
        remoteBidirectionalStreamFlowControlWindow = undefined,
      [SETTINGS_WT_INITIAL_MAX_STREAM_DATA_UNI]:
        remoteUnidirectionalStreamFlowControlWindow = undefined,
      [SETTINGS_WT_INITIAL_MAX_DATA]: remoteSessionFlowControlWindow = undefined
      // @ts-ignore
    } = remoteSettings?.customSettings ?? {}
    // http2 case
    initialStreamSendWindowOffsetBidi =
      remoteBidirectionalStreamFlowControlWindow ?? 0
    initialStreamSendWindowOffsetUnidi =
      remoteUnidirectionalStreamFlowControlWindow ?? 0
    initialStreamReceiveWindowOffset = streamFlowControlWindow ?? 16 * 1024 // 16 KB
    streamShouldAutoTuneReceiveWindow =
      shouldAutoTuneStreamReceiveWindow ?? true
    streamReceiveWindowSizeLimit = maxStreamFlowControlWindow ?? 6 * 1024 * 1024
    sendWindowOffset = remoteSessionFlowControlWindow ?? 0
    receiveWindowOffset = sessionFlowControlWindow ?? 16 * 1024 // 16 KB
    shouldAutoTuneReceiveWindow = shouldAutoTuneSessionReceiveWindow ?? true
    receiveWindowSizeLimit = maxSessionFlowControlWindow ?? 15 * 1024 * 1024
    initialBidirectionalSendStreams = remoteBidirectionalStreams ?? 0
    initialUnidirectionalSendStreams = remoteUnidirectionalStreams ?? 0
  } else throw new Error('neighter a Http2Stream or a ws object supplied')
  const capsuleSession = new CapsuleWebTransportSession({
    ws,
    stream,
    isclient,
    createParser: (
      /** @type {CapsuleWebTransportSession} */ nativesession,
      /** @type  {CapsParserControlable} */ sessionControlable
    ) => {
      let session
      if (typeof ws !== 'undefined') {
        session = new BrowserParser({
          ws,
          nativesession,
          sessionControlable,
          isclient,
          initialStreamSendWindowOffsetBidi,
          initialStreamSendWindowOffsetUnidi,
          initialStreamReceiveWindowOffset,
          streamShouldAutoTuneReceiveWindow,
          streamReceiveWindowSizeLimit
        })
      } else if (typeof stream !== 'undefined') {
        if (isclient || (!isclient && !iswebsocket)) {
          session = new Http2CapsuleParser({
            stream,
            nativesession,
            sessionControlable,
            isclient,
            initialStreamSendWindowOffsetBidi,
            initialStreamSendWindowOffsetUnidi,
            initialStreamReceiveWindowOffset,
            streamShouldAutoTuneReceiveWindow,
            streamReceiveWindowSizeLimit
          })
        } else {
          // websocket case
          session = new WebSocketParser({
            stream,
            nativesession,
            sessionControlable,
            isclient,
            initialStreamSendWindowOffsetBidi,
            initialStreamSendWindowOffsetUnidi,
            initialStreamReceiveWindowOffset,
            streamShouldAutoTuneReceiveWindow,
            streamReceiveWindowSizeLimit
          })
        }
        if (head && head.byteLength > 0) session.parseData([head])
      } else throw new Error('neighter a Http2Stream or a ws object supplied')
      if (installCloseHandlers) {
        installCloseHandlers(sessionControlable)
      }
      return session
    },
    sendWindowOffset,
    receiveWindowOffset,
    shouldAutoTuneReceiveWindow,
    receiveWindowSizeLimit,
    initialBidirectionalSendStreams, // TODO, once supported by node, use initial settings
    initialBidirectionalReceiveStreams,
    initialUnidirectionalSendStreams, // TODO, once supported by node, use initial settings
    initialUnidirectionalReceiveStreams
  })

  return capsuleSession
}
