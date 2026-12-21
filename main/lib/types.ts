import type {
  WebTransportHash,
  WebTransportOptions
} from './webtransportbase.js'
import type { IncomingHttpHeaders, ServerHttp2Stream } from 'http2'
import type { SocketOptions } from 'dgram'
import type { HttpServerInit } from './server.js'
import { MessageReceiverStream } from './http3quiche/stream.js'
import type { NativeWebTransportStream } from './stream.js'
import type {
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

export interface TransportHttp3Quiche {
  checkQuicheInit: () => void

  Http3WebTransportServer: new (init: HttpServerInit) => any
  Http3WebTransportServerSocket: new (init: HttpServerInit) => any
}
