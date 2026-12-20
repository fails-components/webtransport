import type {
  WebTransportHash,
  WebTransportOptions
} from './dom'
import type { IncomingHttpHeaders, ServerHttp2Stream } from 'http2'
import { HttpClient } from './client'
import { SocketOptions } from 'dgram'
import { MessageReceiverStream } from './http3quiche/stream.js'
import type { NativeWebTransportStream } from './stream.js'
import type {
  DatagramsReadableMode,
  NativeWebTransportSessionStreamCreator,
  NativeWebTransportSessionControl
} from './session.js'


type NativeWriteDatagramResult = { 
  code: 'success' | 'blocked' | 'internalError' | 'tooBig'; 
  message?: string;
};

export interface OrderStreamOptions {
  sendGroupId:  bigint|undefined
  sendOrder?: number
  waitUntilAvailable?: boolean
}

/**
 * Native HttpWTSession counterpart
 */
export interface NativeHttpWTSession {
  sendInitialParameters?: () => void
  writeDatagram: (chunk: Uint8Array) => NativeWriteDatagramResult | Promise<NativeWriteDatagramResult>
  orderUnidiStream?: (opts: OrderStreamOptions) => boolean
  orderUnidiStreamAsync?: (opts: OrderStreamOptions) => Promise<NativeHttpWTStream>
  orderBidiStream?: (opts: OrderStreamOptions)  => boolean
  orderBidiStreamAsync?: (opts: OrderStreamOptions)  => Promise<NativeHttpWTStream>
  getSessionStats: () =>  SessionStats
  notifySessionDraining: () => void
  getMaxDatagramSize: () => number
  close: (arg: { code: number; reason: string }) => void
}

/**
 * Native HttpWTStream counterpart
 */
export interface NativeHttpWTStream {
  jsobj: MessageReceiverStream
  readbuffer: ArrayBuffer | undefined
  pullData: () => {data: (Uint8Array | undefined), fin: boolean}
  stopSending: (code: number) => void
  resetStream: (code: number) => void
  writeChunks: (buf: Uint8Array[]) => boolean
  streamFinal: () => void
  updateSendOrderAndGroup: (args :{
    sendOrder: number,
    sendGroupId: bigint
  }) => void
  messageReceiver:  MessageReceiverStream
}


export type OnSessionIdCallback = (this: NativeWebTransportStream, error: any) => void;


export interface NativeServerOptions {
  port: string | number | 443
  secret?: string
  host: string
  cert: string | string[]
  certhttp2?: string // if http2 has a different cert
  privKey: string | string[]
  privKeyhttp2?: string // if http2 has a different cert
  initialBidirectionalSendStreams?: number
  initialBidirectionalReceiveStreams?: number
  initialUnidirectionalSendStreams?: number
  initialUnidirectionalReceiveStreams?: number
  initialStreamFlowControlWindow?: number
  streamShouldAutoTuneReceiveWindow?: boolean
  streamFlowControlWindowSizeLimit?: number
  initialSessionFlowControlWindow?: number
  sessionShouldAutoTuneReceiveWindow?: boolean
  sessionFlowControlWindowSizeLimit?: number
  initialBidirectionalStreams?: number
  initialUnidirectionalStreams?: number
}

export interface NativeClientOptions {
  port: number|string
  host: string
  serverCertificateHashes?: WebTransportHash[]
  localPort?: number
  allowPooling?: boolean
  forceIpv6?: boolean
  initialBidirectionalSendStreams?: number
  initialBidirectionalReceiveStreams?: number
  initialUnidirectionalSendStreams?: number
  initialUnidirectionalReceiveStreams?: number
  initialStreamFlowControlWindow?: number
  streamShouldAutoTuneReceiveWindow?: boolean
  streamFlowControlWindowSizeLimit?: number
  initialSessionFlowControlWindow?: number
  sessionShouldAutoTuneReceiveWindow?: boolean
  sessionFlowControlWindowSizeLimit?: number
  protocols?: string[]
}

export interface ReadBuffer {
  buffer?: Uint8Array
  readBytes?: number
  byob?: ReadableStreamBYOBRequest
  drained?: boolean
  fin: boolean
}

export interface NativeFinishSessionRequest {
  path: string
  header: IncomingHttpHeaders
  peerAddress: string
  session: ServerHttp2Stream
  status: number
  protocol: 'capsule' | 'websocket' | 'websocketoverhttp1' | 'http3'
  head?: Buffer
  userData?: object
  transportPrivate?: object,
  selectedProtocol?: string
}


export interface StreamResetEvent {}

export interface SessionReadyEvent {
  object: NativeHttpWTSession
  protocol?: string
}

export interface SessionStats {
  timestamp: number
  expiredOutgoing: number
  lostOutgoing: number

  // non Datagram
  minRtt: number
  smoothedRtt: number
  rttVariation: number
  estimatedSendRateBps: number
  applicationBytesAcknowledge: number
}

export interface DatagramReceivedEvent {
  datagram: Uint8Array
}

export interface GoawayReceivedEvent {}

export interface ClientConnectedEvent {
  success: boolean
}

export interface ClientWebtransportSupportEvent {}

export interface HttpWTSessionVisitorEventBase {
  reliable?: boolean
  sendBudget: number
}

export interface HttpWTSessionVisitorEventLegacy extends HttpWTSessionVisitorEventBase {
  session: NativeHttpWTSession
}

export interface HttpWTSessionVisitorEventCurrent extends HttpWTSessionVisitorEventBase {
  control: NativeWebTransportSessionControl
  creator: NativeWebTransportSessionStreamCreator
}

export type HttpWTSessionVisitorEvent = HttpWTSessionVisitorEventLegacy | HttpWTSessionVisitorEventCurrent

export interface HttpWTClientSessionVisitorEventLegacy
  extends HttpWTSessionVisitorEventLegacy { 
    responseHeader: Object
  }

export interface HttpWTClientSessionVisitorEventCurrent
  extends HttpWTSessionVisitorEventCurrent { 
    responseHeader: Object
  }

export type HttpWTClientSessionVisitorEvent = HttpWTClientSessionVisitorEventLegacy | HttpWTClientSessionVisitorEventCurrent

export interface HttpClientEventHandler {
  onClientConnected: (evt: ClientConnectedEvent) => void
  onClientWebTransportSupport: (evt: ClientWebtransportSupportEvent) => void
  onHttpWTSessionVisitor: (evt: HttpWTClientSessionVisitorEvent|undefined) => void
}

export interface HttpWTServerSessionVisitorEventLegacy
  extends HttpWTSessionVisitorEventLegacy {
  path: string
  header: Object
  peerAddress: string
  userData?: Object | undefined
}

export interface HttpWTServerSessionVisitorEventCurrent
  extends HttpWTSessionVisitorEventCurrent {
  path: string
  header: Object
  peerAddress: string
  userData?: Object | undefined
}

export type HttpWTServerSessionVisitorEvent = HttpWTServerSessionVisitorEventLegacy | HttpWTServerSessionVisitorEventCurrent

export interface ServerSessionRequestEvent {
  header: Object
  head?: Buffer | undefined
  promise?: any
  session: any
  object?: any // the actual transport object itself, actually present on all messages, but required here
  peerAddress: string
  protocol: string //'capsule' | 'websocket' | 'http3'
  transportPrivate?: Object //private information from the transport object
}

/**
 * The Http server is listening on the specified port
 */
export interface HttpServerListeningEvent {
  port: number | undefined
  host: string | undefined
}

export interface HttpServerEventHandler {
  onHttpWTSessionVisitor: (evt: HttpWTServerSessionVisitorEvent) => void
  onServerError: (error?: Error) => void
  onServerListening: (evt: HttpServerListeningEvent) => void
  onServerClose: () => void
}

/**
 * A defered promise with the value T
 */
export interface Deferred<T = unknown> {
  promise: Promise<T>
  resolve: (value?: T) => void
  reject: (reason?: any) => void
}

export type QUICHE_LOG_OFF = -1
export type QUICHE_LOG_INFO = 0
export type QUICHE_LOG_WARNING = 1
export type QUICHE_LOG_ERROR = 2
export type QUICHE_LOG_FATAL = 3
export type QUICHE_LOG = QUICHE_LOG_OFF | QUICHE_LOG_INFO | QUICHE_LOG_WARNING | QUICHE_LOG_ERROR | QUICHE_LOG_FATAL

export interface HttpWebTransportInit extends WebTransportOptions {
  host: string
  port: string | number
  quicheLogVerbose?: QUICHE_LOG
  forceIpv6?: boolean
  localPort?: number
  nodenativequic?: boolean
  sendBudget?: number
}

export interface Http3QuicheServerWebTransportInit extends HttpWebTransportInit {
  quicheNodeSocketOptions?: SocketOptions
}

export type WebTransportServerReliability =
  | 'unreliableOnly'
  | 'reliableOnly'
  | 'both'

// see HttpServerJS C++ type
export interface HttpServerInit extends HttpWebTransportInit {
  port: string | number
  host: string
  secret: string
  cert: string | string[]
  privKey: string | string[]
  maxConnections?: number
  initialStreamFlowControlWindow?: number
  streamShouldAutoTuneReceiveWindow?: boolean
  streamFlowControlWindowSizeLimit?: number
  initialSessionFlowControlWindow?: number
  sessionShouldAutoTuneReceiveWindow?: boolean
  sessionFlowControlWindowSizeLimit?: number
  reliability?: WebTransportServerReliability
  defaultDatagramsReadableMode: DatagramsReadableMode
  quicheNodeSocketOptions?: SocketOptions // options only for quiche and node
}

// see HttpClientJS C++ type
export interface HttpClientInit extends HttpWebTransportInit {
  forceReliable?: any
  forceIpv6?: boolean
  localPort?: number
  initialStreamFlowControlWindow?: number
  streamShouldAutoTuneReceiveWindow?: boolean
  streamFlowControlWindowSizeLimit?: number
  initialSessionFlowControlWindow?: number
  sessionShouldAutoTuneReceiveWindow?: boolean
  sessionFlowControlWindowSizeLimit?: number
  createReliableClient?: (cklient: HttpClient) => any
  createUnreliableClient?: (client: HttpClient) => any
}

export interface TransportHttp3Quiche {
  checkQuicheInit: () => void

  Http3WebTransportServer: new (init: HttpServerInit) => any
  Http3WebTransportServerSocket: new (init: HttpServerInit) => any
}

export interface Logger {
  (formatter: any, ...args: any[]): void
  error: (formatter: any, ...args: any[]) => void
  trace: (formatter: any, ...args: any[]) => void
}

export interface ReadDataInt {
  data: Uint8Array|undefined
  fin: boolean
}
