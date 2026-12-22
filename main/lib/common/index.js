export { HttpClient, kSetSessionSetter } from './client.js'
export {
  WebTransportError,
  createDOMException,
  isClosedTransportError,
  isStreamLimitError,
  mapTransportError,
  normalizeStreamErrorCode
} from './error.js'
export { canByteStream } from './features.js'
export {
  HttpWTSession,
  kSendGroupId,
  kSetCloseHook,
  kState,
  konClose,
  konInitialError
} from './session.js'
export {
  HttpWTStream,
  kErrorReceiveStream,
  kErrorSendStream
} from './stream.js'
export { logger } from './utils.js'

/**
 * @typedef {import('./client.js').NativeClientOptions} NativeClientOptions
 * @typedef {import('./client.js').ClientConnectedEvent} ClientConnectedEvent
 * @typedef {import('./client.js').ClientWebtransportSupportEvent} ClientWebtransportSupportEvent
 * @typedef {import('./client.js').HttpWTClientSessionVisitorEventCurrent} HttpWTClientSessionVisitorEventCurrent
 * @typedef {import('./client.js').HttpWTClientSessionVisitorEvent} HttpWTClientSessionVisitorEvent
 * @typedef {import('./client.js').HttpClientEventHandler} HttpClientEventHandler
 * @typedef {import('./client.js').HttpClientInit} HttpClientInit
 *
 * @typedef {import('./error.js').WebTransportErrorSource} WebTransportErrorSource
 * @typedef {import('./error.js').WebTransportErrorOptions} WebTransportErrorOptions
 *
 * @typedef {import('./session.js').NativeWebTransportSessionControl} NativeWebTransportSessionControl
 * @typedef {import('./session.js').NativeWebTransportSessionStreamCreator} NativeWebTransportSessionStreamCreator
 * @typedef {import('./session.js').HttpWTSessionVisitorEventBase} HttpWTSessionVisitorEventBase
 * @typedef {import('./session.js').HttpWTSessionVisitorEventCurrent} HttpWTSessionVisitorEventCurrent
 * @typedef {import('./session.js').SetSessionObjArgs} SetSessionObjArgs
 * @typedef {import('./session.js').SetSessionObjCallback} SetSessionObjCallback
 * @typedef {import('./session.js').SessionCloseEvent} SessionCloseEvent
 * @typedef {import('./session.js').WebTransportSessionState} WebTransportSessionState
 * @typedef {import('./session.js').WebTransportReliabilityMode} WebTransportReliabilityMode
 * @typedef {import('./session.js').WebTransportCongestionControl} WebTransportCongestionControl
 * @typedef {import('./session.js').WebTransportCloseInfo} WebTransportCloseInfo
 * @typedef {import('./session.js').WebTransportDatagramStats} WebTransportDatagramStats
 * @typedef {import('./session.js').WebTransportConnectionStats} WebTransportConnectionStats
 * @typedef {import('./session.js').WebTransportDatagramsWritable} WebTransportDatagramsWritable
 * @typedef {import('./session.js').WebTransportSendOptions} WebTransportSendOptions
 * @typedef {import('./session.js').WebTransportDatagramDuplexStream} WebTransportDatagramDuplexStream
 * @typedef {import('./session.js').WebTransportBidirectionalStream} WebTransportBidirectionalStream
 * @typedef {import('./session.js').WebTransportSendStreamOptions} WebTransportSendStreamOptions
 * @typedef {import('./session.js').WebTransportSession} WebTransportSession
 * @typedef {import('./session.js').StreamControl} StreamControl
 * @typedef {import('./session.js').HttpServer} HttpServer
 *
 * @typedef {import('./stream.js').OnStreamErrorCallback} OnStreamErrorCallback
 * @typedef {import('./stream.js').MinimalStreamWriter} MinimalStreamWriter
 * @typedef {import('./stream.js').StreamWriter} StreamWriter
 * @typedef {import('./stream.js').NativeWebTransportStream} NativeWebTransportStream
 * @typedef {import('./stream.js').WebTransportSendStreamStats} WebTransportSendStreamStats
 * @typedef {import('./stream.js').WebTransportSendGroup} WebTransportSendGroup
 * @typedef {import('./stream.js').WebTransportSendStream} WebTransportSendStream
 * @typedef {import('./stream.js').WebTransportReceiveStreamStats} WebTransportReceiveStreamStats
 * @typedef {import('./stream.js').WebTransportReceiveStream} WebTransportReceiveStream
 *
 * @typedef {import('./utils.js').Logger} Logger
 */
