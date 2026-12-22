import { ReadableStream, WritableStream } from '../webstreams.js'
import {
  HttpWTStream,
  kErrorReceiveStream,
  kErrorSendStream
} from './stream.js'
import {
  WebTransportError,
  createDOMException,
  isStreamLimitError,
  mapTransportError
} from './error.js'
import { logger } from './utils.js'
import { canByteStream } from './features.js'
import {
  readVarInt,
  writeVarInt,
  lengthVarInt
} from '@fails-components/webtransport-capsules'
import {
  primordials,
  validateDictionary,
  validateInteger,
  validateNumber
} from '@fails-components/webtransport-node-backports'

const {
  ArrayBuffer,
  ArrayBufferIsView,
  ArrayBufferPrototypeSlice,
  ArrayIsArray,
  ArrayPrototypePush,
  ArrayPrototypeShift,
  Boolean,
  DataView,
  DataViewPrototypeGetBuffer,
  DataViewPrototypeGetByteLength,
  DataViewPrototypeGetByteOffset,
  DataViewPrototypeSetBigUint64,
  Error,
  Int8Array,
  MathMin,
  MathTrunc,
  Number,
  NumberIsFinite,
  NumberIsNaN,
  ObjectDefineProperties,
  ObjectEntries,
  PromisePrototypeCatch,
  PromisePrototypeThen,
  PromiseWithResolvers,
  RangeError,
  SafeMap,
  SafeSet,
  String,
  StringPrototypeMatch,
  StringPrototypeSlice,
  StringPrototypeStartsWith,
  Symbol,
  TypeError,
  TypedArrayPrototypeGetBuffer,
  TypedArrayPrototypeGetByteLength,
  TypedArrayPrototypeGetByteOffset,
  TypedArrayPrototypeSet,
  Uint8Array,
  Uint8ClampedArray
} = primordials

const pid = typeof process !== 'undefined' ? process.pid : 0
const log = logger(`webtransport:httpwtsession(${pid})`)
const textEncoder = new TextEncoder()

/**
 * Truncate string to maximal UTF-16 code-unit prefix whose UTF-8 encoded byte length <= maxBytes
 * @param {string} str
 * @param {number} maxBytes
 * @returns {string}
 */
function truncateUtf8(str, maxBytes) {
  const { read } = textEncoder.encodeInto(str, new Uint8Array(maxBytes))
  return StringPrototypeSlice(str, 0, read)
}

/**
 * Copies bytes from a BufferSource into a new Uint8Array.
 * @param {BufferSource} source
 * @param {string} name
 * @returns {Uint8Array}
 */
function copyBufferSource(source, name) {
  if (source instanceof ArrayBuffer) {
    return new Uint8Array(ArrayBufferPrototypeSlice(source, 0))
  }
  if (ArrayBufferIsView(source)) {
    if (source instanceof DataView) {
      const byteOffset = DataViewPrototypeGetByteOffset(source)
      return new Uint8Array(
        ArrayBufferPrototypeSlice(
          DataViewPrototypeGetBuffer(source),
          byteOffset,
          byteOffset + DataViewPrototypeGetByteLength(source)
        )
      )
    }
    const byteOffset = TypedArrayPrototypeGetByteOffset(source)
    return new Uint8Array(
      ArrayBufferPrototypeSlice(
        TypedArrayPrototypeGetBuffer(source),
        byteOffset,
        byteOffset + TypedArrayPrototypeGetByteLength(source)
      )
    )
  }
  throw new TypeError(`${name} is not a BufferSource`)
}

/**
 * @typedef {import('./stream.js').NativeWebTransportStream} NativeWebTransportStream
 * @typedef {import('./stream.js').WebTransportSendStream} WebTransportSendStream
 * @typedef {import('./stream.js').WebTransportReceiveStream} WebTransportReceiveStream
 * @typedef {import('./stream.js').WebTransportSendGroup} WebTransportSendGroup
 *
 * @typedef {import('../server.js').HttpServer} HttpServer
 * @typedef {import('./client.js').HttpClient} HttpClient
 */

/**
 * @typedef {Object} HttpWTSessionVisitorEventBase
 * @property {boolean} [reliable]
 * @property {number} sendBudget
 */

/**
 * @typedef {HttpWTSessionVisitorEventBase & {
 *   control: NativeWebTransportSessionControl,
 *   creator: NativeWebTransportSessionStreamCreator
 * }} HttpWTSessionVisitorEventCurrent
 */

/**
 * @typedef {Object} SetSessionObjArgs
 * @property {NativeWebTransportSessionControl} control
 * @property {NativeWebTransportSessionStreamCreator} creator
 * @property {boolean} [reliable]
 * @property {object} [responseHeader]
 * @property {boolean} isclient
 * @property {number} sendBudget
 */

/**
 * @typedef {(args: SetSessionObjArgs) => void} SetSessionObjCallback
 */

/**
 * @typedef {Object} SessionCloseEvent
 * @property {number} errorcode
 * @property {string} error
 */

/**
 * This interface matches a subset of QuicSession properties
 * @typedef {Object} NativeWebTransportSessionStreamCreator
 * @property {{
 *   readonly bytesReceived: bigint,
 *   readonly bytesSent: bigint,
 *   readonly minRtt: bigint,
 *   readonly rttVar: bigint,
 *   readonly smoothedRtt: bigint,
 *   readonly datagramsLost: bigint
 * }} stats
 * @property {{
 *   readonly remoteTransportParams: { readonly maxDatagramFrameSize: bigint },
 *   readonly streamId?: bigint | null,
 *   exportKeyingMaterial?: (length: number, label: string, context?: Uint8Array) => Uint8Array | Promise<Uint8Array> | undefined
 * }} connection
 * @property {(this: NativeWebTransportSessionStreamCreator, error: any) => void} onerror
 * @property {(this: NativeWebTransportSessionStreamCreator) => void} ongoaway
 * @property {(this: NativeWebTransportSessionStreamCreator, stream: NativeWebTransportStream) => void} onstream
 * @property {(this: NativeWebTransportSessionStreamCreator, datagram: Uint8Array) => void} ondatagram
 * @property {(option: {
 *   incremental: boolean,
 *   waitUntilAvailable: boolean,
 *   budget: number,
 *   sendGroupId: bigint,
 *   sendOrder: number,
 *   webtransportSession: NativeWebTransportSessionControl
 * }) => NativeWebTransportStream} createBidirectionalStream
 * @property {(option: {
 *   incremental: boolean,
 *   waitUntilAvailable: boolean,
 *   budget: number,
 *   sendGroupId: bigint,
 *   sendOrder: number,
 *   webtransportSession: NativeWebTransportSessionControl
 * }) => NativeWebTransportStream} createUnidirectionalStream
 * @property {(datagram: Uint8Array) => Promise<bigint>} sendDatagram
 * @property {(option?: {
 *   code?: bigint | number,
 *   type?: 'transport' | 'application',
 *   reason?: string
 * }) => void} close
 */

/**
 * This interface matches a subset of QuicStream properties
 * related to the WebTransport control stream
 * @typedef {Object} NativeWebTransportSessionControl
 * @property {(this: NativeWebTransportSessionControl, error: any) => void} onerror
 * @property {(this: NativeWebTransportSessionStreamCreator, datagram: Uint8Array) => void} ondatagram
 * @property {(this: NativeWebTransportSessionControl, code: number, reason: string | undefined) => void} onwtsessionclose
 * @property {bigint | null} id
 * @property {Promise<void>} closed
 * @property {(code: number, reason: string | undefined) => void} closeWebtransportSessionStream
 * @property {(datagram: Uint8Array) => Promise<bigint>} sendDatagram
 */

/**
 * @see https://www.w3.org/TR/webtransport/#dom-webtransport-state-slot
 * @typedef {'connecting' | 'connected' | 'draining' | 'closed' | 'failed'} WebTransportSessionState
 */

/**
 * @typedef {'pending' | 'reliable-only' | 'supports-unreliable'} WebTransportReliabilityMode
 */

/**
 * @typedef {'default' | 'throughput' | 'low-latency'} WebTransportCongestionControl
 */

/**
 * @typedef {Object} WebTransportCloseInfo
 * @property {number} [closeCode]
 * @property {string} [reason]
 */

/**
 * @typedef {Object} WebTransportDatagramStats
 * @property {number} expiredIncoming
 * @property {number} expiredOutgoing
 * @property {number} droppedIncoming
 * @property {number} lostOutgoing
 */

/**
 * @typedef {Object} WebTransportConnectionStats
 * @property {number} bytesSent
 * @property {number} [bytesSentOverhead]
 * @property {number} [bytesAcknowledged]
 * @property {number} [packetsSent]
 * @property {number} [bytesLost]
 * @property {number} [packetsLost]
 * @property {number} bytesReceived
 * @property {number} [packetsReceived]
 * @property {number} smoothedRtt
 * @property {number} rttVariation
 * @property {number} minRtt
 * @property {WebTransportDatagramStats} datagrams
 * @property {number | null} [estimatedSendRate]
 * @property {boolean} atSendCapacity
 */

/**
 * @typedef {WritableStream & {
 *   sendGroup: WebTransportSendGroup | null,
 *   sendOrder: number
 * }} WebTransportDatagramsWritable
 */

/**
 * @typedef {Object} WebTransportSendOptions
 * @property {WebTransportSendGroup | null} [sendGroup]
 * @property {number} [sendOrder]
 */

/**
 * @typedef {Object} WebTransportDatagramDuplexStream
 * @property {(options?: WebTransportSendOptions) => WebTransportDatagramsWritable} createWritable
 * @property {ReadableStream<Uint8Array>} readable
 * @property {number} maxDatagramSize
 * @property {number | null} incomingMaxAge
 * @property {number} outgoingMaxAge
 * @property {number} incomingMaxBufferedDatagrams
 * @property {number} outgoingMaxBufferedDatagrams
 */

/**
 * @typedef {Object} WebTransportBidirectionalStream
 * @property {WebTransportReceiveStream} readable
 * @property {WebTransportSendStream} writable
 */

/**
 * @typedef {Object} WebTransportSendStreamOptions
 * @property {WebTransportSendGroup | null} [sendGroup]
 * @property {number} [sendOrder]
 * @property {boolean} [waitUntilAvailable]
 */

/**
 * @typedef {Object} WebTransportSession
 * @property {() => Promise<WebTransportConnectionStats>} getStats
 * @property {(label: BufferSource, context: BufferSource, outputLength: number) => Promise<Uint8Array>} exportKeyingMaterial
 * @property {Promise<void>} ready
 * @property {WebTransportReliabilityMode} reliability
 * @property {WebTransportCongestionControl} congestionControl
 * @property {number | null} anticipatedConcurrentIncomingUnidirectionalStreams
 * @property {number | null} anticipatedConcurrentIncomingBidirectionalStreams
 * @property {Headers | null} responseHeaders
 * @property {string} protocol
 * @property {Promise<WebTransportCloseInfo>} closed
 * @property {Promise<void>} draining
 * @property {(closeInfo?: WebTransportCloseInfo) => void} close
 * @property {WebTransportDatagramDuplexStream} datagrams
 * @property {(opts?: WebTransportSendStreamOptions) => Promise<WebTransportBidirectionalStream>} createBidirectionalStream
 * @property {ReadableStream<WebTransportBidirectionalStream>} incomingBidirectionalStreams
 * @property {(opts?: WebTransportSendStreamOptions) => Promise<WebTransportSendStream>} createUnidirectionalStream
 * @property {ReadableStream<WebTransportReceiveStream>} incomingUnidirectionalStreams
 * @property {() => WebTransportSendGroup} createSendGroup
 */

/**
 * @typedef {Object} StreamControl
 * @property {(streamobj: HttpWTStream) => void} addSendStream
 * @property {(streamobj: HttpWTStream) => void} removeSendStream
 * @property {(streamobj: HttpWTStream) => void} addReceiveStream
 * @property {(streamobj: HttpWTStream) => void} removeReceiveStream
 * @property {(sendGroup: WebTransportSendGroup) => boolean} hasSendGroup
 * @property {(sendGroup: WebTransportSendGroup, bytes: number) => void} addSendGroupBytesWritten
 * @property {WebTransportSessionState} state
 */

/** @type {unique symbol} */
export const konClose = Symbol('konClose')
/** @type {unique symbol} */
export const konInitialError = Symbol('konInitialError')
/** @type {unique symbol} */
export const kState = Symbol('kState')
/** @type {unique symbol} */
export const kSetCloseHook = Symbol('kSetCloseHook')
/** @type {unique symbol} */
export const kSendGroupId = Symbol('kSendGroupId')

/**
 * @implements {WebTransportSession}
 */
export class HttpWTSession {
  #inner = {
    __proto__: null,

    /** @type {HttpServer | HttpClient | undefined} */
    parentobj: undefined,

    /** @type {NativeWebTransportSessionStreamCreator|undefined} */
    streamCreator: undefined,
    /** @type {NativeWebTransportSessionControl|undefined} */
    sessionControl: undefined,

    /** @type {undefined|StreamControl} */
    streamControl: undefined,
    /** @type {(() => void) | null | undefined} */
    closeHook: null,

    isclient: false,
    /** @type {WebTransportSessionState} */
    state: 'connecting',
    /** @type {WebTransportReliabilityMode} */
    reliability: 'pending',
    /** @type {WebTransportCongestionControl} */
    congestionControl: 'default',

    /** @type {(string | undefined)} */
    peerAddress: undefined,
    /** @type {number|undefined} */
    sendBudget: undefined,
    /** @type {(Object | undefined)} */
    responseHeader: undefined,
    /** @type {Headers | null} */
    responseHeadersObj: null,
    /** @type {number | null} */
    anticipatedConcurrentIncomingUnidirectionalStreams: null,
    /** @type {number | null} */
    anticipatedConcurrentIncomingBidirectionalStreams: null,
    /** @type {(Object | undefined)} */
    header: undefined,
    /** @type {(Object | undefined)} */
    userData: undefined,
    /** @type {ReadableStreamType | undefined} */
    datagramsReadableType: undefined,

    /** @type {WebTransportDatagramsWritable| undefined} */
    datagramWritablePolyfilled: undefined,
    /** @type {PromiseWithResolvers<void>} */
    ready: PromiseWithResolvers(),
    /** @type {PromiseWithResolvers<WebTransportCloseInfo>} */
    closed: PromiseWithResolvers(),
    /** @type {PromiseWithResolvers<void>} */
    draining: PromiseWithResolvers(),

    /** @type {Set<HttpWTStream>} */
    sendStreams: new SafeSet(),
    /** @type {Set<HttpWTStream>} */
    receiveStreams: new SafeSet(),
    /** @type {Set<import('node:stream/web').WritableStreamDefaultController>} */
    datagramWritableControllers: new SafeSet(),

    /** @type {WebTransportDatagramDuplexStream|undefined} */
    datagrams: undefined,
    /** @type {ReadableByteStreamController | undefined} */
    incomDatagramControllerBytes: undefined,
    /** @type {ReadableStreamController<Uint8Array> | undefined} */
    incomDatagramController: undefined,
    /** @type {{ data: Uint8Array, timestamp: number }[]} */
    incomingDatagramsQueue: [],
    /** @type {PromiseWithResolvers<void> | undefined} */
    incomingDatagramsPull: undefined,
    /** @type {number | null} */
    incomingMaxAge: null,
    outgoingMaxAge: Infinity,
    incomingMaxBufferedDatagrams: 1024,
    outgoingMaxBufferedDatagrams: 1024,
    datagramStats: {
      expiredIncoming: 0,
      expiredOutgoing: 0,
      droppedIncoming: 0
    },
    lastGetMaxDatagramSize: 0,
    /** @type {PromiseWithResolvers<WebTransportBidirectionalStream>[]} */
    promBiDi: [],
    /** @type {PromiseWithResolvers<WebTransportSendStream>[]} */
    promUniDi: [],
    /** @type {ReadableStreamDefaultController<WebTransportBidirectionalStream>|undefined} */
    incomBiDiController: undefined,
    /** @type {ReadableStreamDefaultController<WebTransportReceiveStream>|undefined} */
    incomUniDiController: undefined,
    /** @type {ReadableStream<WebTransportBidirectionalStream>|undefined} */
    incomingBidirectionalStreams: undefined,
    /** @type {ReadableStream<WebTransportReceiveStream>|undefined} */
    incomingUnidirectionalStreams: undefined,

    sendGroupNum: 1n, // 0n is reserved for no sendgroup
    /** @type {Map<bigint,WebTransportSendGroup>} */
    sendGroupIndex: new SafeMap(),
    /** @type {Map<bigint, import('./stream.js').WebTransportSendStreamStats>} */
    sendGroupStats: new SafeMap(),
    /** @type {string|undefined} */
    selectedProtocol: undefined
  }

  /**
   * @param {object} args
   * @param {NativeWebTransportSessionStreamCreator} [args.creator]
   * @param {NativeWebTransportSessionControl} [args.control]
   * @param {HttpServer | HttpClient} args.parentobj
   * @param {Object | undefined} [args.header= undefined]
   * @param {Object | undefined} [args.userData= undefined]
   * @param {string | undefined} [args.peerAddress= undefined]
   * @param {ReadableStreamType} [args.datagramsReadableType]
   * @param {number | null} [args.anticipatedConcurrentIncomingUnidirectionalStreams]
   * @param {number | null} [args.anticipatedConcurrentIncomingBidirectionalStreams]
   * @param {number} args.sendBudget
   * @param {(setter: SetSessionObjCallback) => void} [args.onSessionSetter]
   */
  constructor(args) {
    const inner = this.#inner

    if (args.control && args.creator) {
      this.#setSessionObj({
        control: args.control,
        creator: args.creator,
        isclient: false,
        sendBudget: args.sendBudget || 16 * 1024 // 16 KB
      })
    } else if (args.onSessionSetter) {
      args.onSessionSetter((obj) => this.#setSessionObj(obj))
    }
    inner.parentobj = args.parentobj

    /** @type {(Object | null | undefined)} */
    inner.header = args.header
    /** @type {(Object | null | undefined)} */
    inner.userData = args.userData

    /** @type {(string | undefined)} */
    inner.peerAddress = args.peerAddress

    inner.datagramsReadableType = args.datagramsReadableType
    if (args.anticipatedConcurrentIncomingUnidirectionalStreams !== undefined) {
      this.anticipatedConcurrentIncomingUnidirectionalStreams =
        args.anticipatedConcurrentIncomingUnidirectionalStreams
    }
    if (args.anticipatedConcurrentIncomingBidirectionalStreams !== undefined) {
      this.anticipatedConcurrentIncomingBidirectionalStreams =
        args.anticipatedConcurrentIncomingBidirectionalStreams
    }

    /** @type {ReadableStream<WebTransportBidirectionalStream>} */
    // @ts-ignore
    inner.incomingBidirectionalStreams = new ReadableStream({
      /** @param {ReadableStreamDefaultController<WebTransportBidirectionalStream>} controller */
      start: (controller) => {
        inner.incomBiDiController = controller
      },
      cancel: () => {
        delete inner.incomBiDiController
      }
    })
    /** @type {ReadableStream<WebTransportReceiveStream>} */
    // @ts-ignore
    inner.incomingUnidirectionalStreams = new ReadableStream({
      /** @param {ReadableStreamDefaultController<WebTransportReceiveStream>} controller */
      start: (controller) => {
        inner.incomUniDiController = controller
      },
      cancel: () => {
        delete inner.incomUniDiController
      }
    })

    const readableopts = {
      start: (
        /** @type {ReadableByteStreamController | ReadableStreamController<Uint8Array>} */ controller
      ) => {
        if (inner.datagramsReadableType === 'bytes') {
          inner.incomDatagramControllerBytes =
            /** @type {ReadableByteStreamController} */ (controller)
        } else {
          inner.incomDatagramController =
            /** @type {ReadableStreamController<Uint8Array>} */ (controller)
        }
      },
      pull: () => {
        this.#pruneExpiredIncomingDatagrams()
        const entry = ArrayPrototypeShift(inner.incomingDatagramsQueue)
        if (entry) {
          this.#deliverIncomingDatagram(entry.data)
          return
        }
        if (inner.state === 'closed' || inner.state === 'failed') {
          return
        }
        const pull = PromiseWithResolvers()
        inner.incomingDatagramsPull = pull
        return pull.promise
      },
      cancel: () => {
        inner.incomingDatagramsQueue.length = 0
        if (inner.incomingDatagramsPull) {
          inner.incomingDatagramsPull.resolve()
          inner.incomingDatagramsPull = undefined
        }
        if (inner.incomDatagramControllerBytes)
          delete inner.incomDatagramControllerBytes
        if (inner.incomDatagramController) delete inner.incomDatagramController
      },
      /** @type {undefined | 'bytes'} */
      type: undefined
    }
    if (inner.datagramsReadableType === 'bytes') {
      readableopts.type = 'bytes'
    }
    if (!canByteStream) {
      // @ts-ignore
      delete readableopts.type
    }
    const getMaxDatagramSize = function () {
      inner.lastGetMaxDatagramSize = Number(
        inner.streamCreator?.connection?.remoteTransportParams
          ?.maxDatagramFrameSize || inner.lastGetMaxDatagramSize
      )
      return inner.lastGetMaxDatagramSize
    }
    inner.datagrams = {
      /** @type {ReadableStream<Uint8Array>} */
      // @ts-ignore
      readable: new ReadableStream(readableopts),
      /**
       *  @param {WebTransportSendOptions|undefined} [options]
       *  @return {WebTransportDatagramsWritable}
       */
      createWritable: (options) => {
        validateDictionary(options, 'options')
        let sendGroup = options?.sendGroup ?? null
        if (sendGroup !== null && !this.#hasSendGroup(sendGroup)) {
          throw new TypeError(
            'sendGroup does not belong to this WebTransport session'
          )
        }
        if (inner.state === 'closed' || inner.state === 'failed') {
          throw new DOMException(
            'Session is failed or closed',
            'InvalidStateError'
          )
        }
        let sendOrder = options?.sendOrder ?? 0
        /** @type {import('node:stream/web').WritableStreamDefaultController | undefined} */
        let writableController
        /** @type {WebTransportDatagramsWritable} */
        // @ts-expect-error some props are initially missing
        const retWritable = new WritableStream({
          start: (controller) => {
            writableController = controller
            inner.datagramWritableControllers.add(controller)
          },
          // eslint-disable-next-line no-unused-vars
          write: async (chunk, controller) => {
            if (inner.state === 'closed' || inner.state === 'failed') {
              throw new DOMException('Session is closed', 'InvalidStateError')
            }
            let bytes
            if (chunk instanceof ArrayBuffer) {
              bytes = new Uint8Array(chunk)
            } else if (ArrayBufferIsView(chunk)) {
              if (chunk instanceof Uint8Array) {
                bytes = chunk
              } else if (chunk instanceof DataView) {
                bytes = new Uint8Array(
                  DataViewPrototypeGetBuffer(chunk),
                  DataViewPrototypeGetByteOffset(chunk),
                  DataViewPrototypeGetByteLength(chunk)
                )
              } else {
                bytes = new Uint8Array(
                  TypedArrayPrototypeGetBuffer(chunk),
                  TypedArrayPrototypeGetByteOffset(chunk),
                  TypedArrayPrototypeGetByteLength(chunk)
                )
              }
            } else {
              throw new TypeError('chunk is not a BufferSource')
            }
            const bytesLen = TypedArrayPrototypeGetByteLength(bytes)
            if (bytesLen > getMaxDatagramSize()) {
              return
            }
            try {
              if (inner.streamCreator && 'settings' in inner.streamCreator) {
                // workaround to be removed
                const sessionId = (inner.sessionControl?.id ?? 0n) / 4n // quarter stream id
                const byteLengthSessId = lengthVarInt(sessionId)
                // in case, node js changes handling of datagrams we can remove the varint stuff
                const toSend = new Uint8Array(bytesLen + byteLengthSessId)
                writeVarInt(
                  {
                    offset: 0,
                    buffer: [toSend],
                    size: byteLengthSessId,
                    curBuf: 0,
                    curBufOffset: 0
                  },
                  sessionId
                )

                const dest = new Uint8Array(
                  TypedArrayPrototypeGetBuffer(toSend),
                  byteLengthSessId
                )
                TypedArrayPrototypeSet(dest, bytes) // copy over
                await inner.streamCreator.sendDatagram(toSend)
                return
              }
              await inner.sessionControl?.sendDatagram(bytes)
            } catch (err) {
              throw mapTransportError(err, {
                state: /** @type {WebTransportSessionState} */ (inner.state),
                closedMessage: 'Session is closed',
                fallbackMessage: 'Failed to send datagram',
                fallback: 'session'
              })
            }
          },
          close: () => {
            if (writableController) {
              inner.datagramWritableControllers.delete(writableController)
            }
          },
          abort: () => {
            if (writableController) {
              inner.datagramWritableControllers.delete(writableController)
            }
          }
        })
        ObjectDefineProperties(retWritable, {
          sendOrder: {
            get: () => {
              return sendOrder
            },
            /**
             * @param {number} value
             */
            set: (value) => {
              sendOrder = value
            }
          },
          sendGroup: {
            get: () => {
              return sendGroup
            },
            /**
             * @param {WebTransportSendGroup | null} value
             */
            set: (value) => {
              if (value !== null && !this.#hasSendGroup(value)) {
                throw new DOMException(
                  'sendGroup does not belong to this WebTransport session',
                  'InvalidStateError'
                )
              }
              if (value !== sendGroup) {
                sendGroup = value
              }
            }
          }
        })
        return retWritable
      },
      // @ts-ignore
      get writable() {
        if (!inner.datagramWritablePolyfilled) {
          console.warn('datagrams.writable is deprecated')
        }
        return (inner.datagramWritablePolyfilled ||= this.createWritable())
      },
      get maxDatagramSize() {
        // @ts-ignore
        return getMaxDatagramSize()
      },
      get incomingMaxAge() {
        return inner.incomingMaxAge
      },
      /** @param {number | null} value */
      set incomingMaxAge(value) {
        if (value === null || value === undefined) {
          inner.incomingMaxAge = null
          return
        }
        const num = Number(value)
        validateNumber(num, 'incomingMaxAge', 0)
        inner.incomingMaxAge = num === 0 ? null : num
      },
      get outgoingMaxAge() {
        return inner.outgoingMaxAge
      },
      /** @param {number} value */
      set outgoingMaxAge(value) {
        const num = Number(value)
        if (NumberIsNaN(num) || num <= 0) {
          throw new RangeError('outgoingMaxAge must be positive')
        }
        inner.outgoingMaxAge = num
      },
      get incomingMaxBufferedDatagrams() {
        return inner.incomingMaxBufferedDatagrams
      },
      /** @param {number} value */
      set incomingMaxBufferedDatagrams(value) {
        const num = MathTrunc(Number(value))
        inner.incomingMaxBufferedDatagrams =
          NumberIsNaN(num) || num < 1 ? 1 : MathMin(num, 4294967295)
      },
      get outgoingMaxBufferedDatagrams() {
        return inner.outgoingMaxBufferedDatagrams
      },
      /** @param {number} value */
      set outgoingMaxBufferedDatagrams(value) {
        const num = MathTrunc(Number(value))
        inner.outgoingMaxBufferedDatagrams =
          NumberIsNaN(num) || num < 1 ? 1 : MathMin(num, 4294967295)
      }
    }
  }

  /**
   * @param {{ code: number, reason: string }} arg
   */
  #closeInt({ code, reason }) {
    const inner = this.#inner
    if (!inner.sessionControl || !inner.streamCreator)
      throw new Error('Neither sessionControl nor streamCreator set')
    const creator = inner.streamCreator
    // FIXME should be inner
    inner.sessionControl.closeWebtransportSessionStream(code, reason)
    PromisePrototypeCatch(
      PromisePrototypeThen(inner.sessionControl.closed, () => {
        // a server can have multiple wt sessions
        if (inner.isclient) creator.close({ code, reason })
      }),
      () => {
        // a server can have multiple wt sessions
        if (inner.isclient) creator.close({ code, reason })
      }
    )
  }

  /**
   * @param {object} args
   * @param {NativeWebTransportSessionControl} args.control
   * @param {NativeWebTransportSessionStreamCreator} args.creator
   * @param {boolean} [args.reliable]
   * @param {object} [args.responseHeader]
   * @param {boolean} args.isclient
   * @param {number} args.sendBudget
   */
  #setSessionObj({
    reliable,
    responseHeader,
    control,
    creator,
    isclient,
    sendBudget
  }) {
    const inner = this.#inner
    inner.isclient = isclient
    if (creator && control) {
      inner.streamCreator = creator
      inner.sessionControl = control
      inner.sendBudget = sendBudget
      if (typeof reliable !== 'undefined') {
        inner.reliability = reliable ? 'reliable-only' : 'supports-unreliable'
      }
      if (typeof responseHeader !== 'undefined') {
        inner.responseHeader = responseHeader
        inner.responseHeadersObj = null
      }
      // FIX ME
      /* if (this.objint.sendInitialParameters) {
        this.objint.sendInitialParameters()
      } */
      // install various handlers
      const session = this

      creator.onerror = () => {
        if (inner.state === 'connecting') {
          // TODO
          if (inner.parentobj && 'onClientConnected' in inner.parentobj)
            // only for clients
            inner.parentobj?.onClientConnected({
              success: false
            })
        }
      }
      creator.ongoaway = () => {
        if (inner.state === 'closed' || inner.state === 'failed') return // no sense to drain with no connection
        inner.draining.resolve(undefined)
        inner.state = 'draining'
      }
      creator.onstream = (stream) => {
        stream.onheaders = () => {
          // well we do not support this kind of response
          // actually it should not happen on client side
          // currently it is not supported the other way round either, if we have already a session
          stream.destroy({
            reason:
              'Additional non wt streams, either initiated by server are unsupported, or for a second session client side are unsupported'
          })
        }
        stream.onsessionid = (sessionid) => {
          // deinstall handlers
          stream.onheaders = undefined
          stream.onsessionid = undefined
          if (sessionid === control.id) {
            try {
              setTimeout(() => {
                session.#onStream({
                  bidirectional: stream.direction !== 'uni',
                  incoming: true,
                  stream: stream,
                  sendGroupId: stream.sendGroupId ?? 0n,
                  sendOrder: stream.sendOrder ?? 0
                })
              })
            } catch (error) {
              log('Error receiving wt stream:', error)
            }
          } else {
            stream.destroy({
              reason: 'Only one session is supported'
            })
          }
        }
      }

      /**
       * @param {number} code
       * @param {string|undefined} reason
       *
       * */
      control.onwtsessionclose = (code, reason) => {
        if (!(inner.state === 'failed' || inner.state === 'closed')) {
          session[konClose]({
            errorcode: code,
            error: reason ?? ''
          })
        }
      }
      // @ts-ignore
      if (control !== creator)
        control.onerror = () => {
          // @ts-ignore
          if (
            inner.state === 'connecting' &&
            inner.parentobj &&
            'onClientConnected' in inner.parentobj
          ) {
            inner.parentobj.onClientConnected({
              success: false
            })
          } else {
            session.#closeInt?.({
              code: 0,
              reason: 'Session stream error'
            })
          }
        }

      if ('settings' in creator) {
        /**
         * @param {Uint8Array} datagram
         *
         * */
        creator.ondatagram = (datagram) => {
          if ('settings' in creator) {
            // detect a QuicSession for the workaround
            // This is a workaround and will be soon removed
            const datagramLen = TypedArrayPrototypeGetByteLength(datagram)
            const buffer = {
              offset: 0,
              buffer: [datagram],
              size: datagramLen,
              curBuf: 0,
              curBufOffset: 0
            }
            const sessionId = readVarInt(buffer)
            if (control.id === null || sessionId !== control.id / 4n) return
            session.#onDatagramReceived(
              new Uint8Array(
                TypedArrayPrototypeGetBuffer(datagram),
                buffer.offset + TypedArrayPrototypeGetByteOffset(datagram),
                datagramLen - buffer.offset
              )
            )
            return
          }
          // This is the code, that should be kept, or onDatagramReceived should be copied to here
          session.#onDatagramReceived(new Uint8Array(datagram))
        }
      } else {
        /**
         * @param {Uint8Array} datagram
         *
         * */
        control.ondatagram = (datagram) => {
          session.#onDatagramReceived(new Uint8Array(datagram))
        }
      }
    } else {
      throw new Error('Insufficient paramaeters to setSessionObj')
    }
  }

  get protocol() {
    const inner = this.#inner
    if (typeof inner.selectedProtocol === 'undefined') {
      // @ts-ignore
      if (inner.responseHeader?.['wt-protocol']) {
        const match = StringPrototypeMatch(
          // @ts-ignore
          inner.responseHeader['wt-protocol'],
          /\s*"([^"]+)"\s*/
        )
        if (match) {
          inner.selectedProtocol = match[1]
        } else {
          inner.selectedProtocol = ''
        }
      }
    }
    if (typeof inner.selectedProtocol === 'undefined') return ''
    return inner.selectedProtocol
  }

  /**
   * @return {Promise<WebTransportConnectionStats>}
   */
  async getStats() {
    const inner = this.#inner
    if (inner.state === 'failed') {
      throw new DOMException('Session is failed', 'InvalidStateError')
    }
    if (inner.state === 'connecting') {
      await PromisePrototypeCatch(inner.ready.promise, () => {})
      if (/** @type {WebTransportSessionState} */ (inner.state) === 'failed') {
        throw new DOMException('Session is failed', 'InvalidStateError')
      }
    }
    const stats = inner.streamCreator?.stats
    return {
      datagrams: {
        expiredIncoming: inner.datagramStats.expiredIncoming,
        expiredOutgoing: inner.datagramStats.expiredOutgoing,
        droppedIncoming: inner.datagramStats.droppedIncoming,
        lostOutgoing: Number(stats?.datagramsLost || 0)
      },
      // non Datagram
      minRtt: Number(stats?.minRtt || 0),
      smoothedRtt: Number(stats?.smoothedRtt || 0),
      rttVariation: Number(stats?.rttVar || 0),
      estimatedSendRate: null,
      bytesSent: Number(stats?.bytesSent || 0),
      bytesReceived: Number(stats?.bytesReceived || 0),
      atSendCapacity: false
    }
  }

  /**
   * @param {WebTransportSendGroup} sendGroup
   * @returns {boolean}
   */
  #hasSendGroup(sendGroup) {
    // @ts-ignore kSendGroupId is internal
    const id = sendGroup?.[kSendGroupId]
    return (
      typeof id === 'bigint' && this.#inner.sendGroupIndex.get(id) === sendGroup
    )
  }

  /**
   * Exports keying material from the underlying TLS connection bound to this session.
   * @param {BufferSource} label
   * @param {BufferSource} context
   * @param {number} outputLength
   * @returns {Promise<Uint8Array>}
   */
  async exportKeyingMaterial(label, context, outputLength) {
    const inner = this.#inner
    const labelBytes = copyBufferSource(label, 'label')
    const labelLen = TypedArrayPrototypeGetByteLength(labelBytes)
    if (labelLen > 255) {
      throw new RangeError('label byte length must not exceed 255')
    }
    const contextBytes = copyBufferSource(context, 'context')
    const contextLen = TypedArrayPrototypeGetByteLength(contextBytes)
    if (contextLen > 255) {
      throw new RangeError('context byte length must not exceed 255')
    }
    const len = Number(outputLength)
    validateInteger(len, 'outputLength', 1, 4096)
    if (inner.state === 'closed' || inner.state === 'failed') {
      throw new DOMException('Session is closed or failed', 'InvalidStateError')
    }
    if (inner.state === 'connecting') {
      await PromisePrototypeCatch(inner.ready.promise, () => {})
    }
    const state = /** @type {WebTransportSessionState} */ (inner.state)
    if (state === 'closed' || state === 'failed') {
      throw new DOMException('Session is closed or failed', 'InvalidStateError')
    }
    const connection = inner.streamCreator?.connection
    const sessionId = inner.sessionControl?.id ?? connection?.streamId ?? null
    if (
      typeof connection?.exportKeyingMaterial !== 'function' ||
      typeof sessionId !== 'bigint'
    ) {
      throw new DOMException(
        'exportKeyingMaterial is not supported by this transport',
        'NotSupportedError'
      )
    }
    const wtContext = new Uint8Array(8 + 1 + labelLen + 1 + contextLen)
    const view = new DataView(TypedArrayPrototypeGetBuffer(wtContext))
    DataViewPrototypeSetBigUint64(view, 0, sessionId, false)
    wtContext[8] = labelLen
    TypedArrayPrototypeSet(wtContext, labelBytes, 9)
    wtContext[9 + labelLen] = contextLen
    TypedArrayPrototypeSet(wtContext, contextBytes, 10 + labelLen)
    const res = await connection.exportKeyingMaterial(
      len,
      'EXPORTER-WebTransport',
      wtContext
    )
    const afterState = /** @type {WebTransportSessionState} */ (inner.state)
    if (afterState === 'closed' || afterState === 'failed') {
      throw new DOMException('Session is closed or failed', 'InvalidStateError')
    }
    if (!res) {
      throw new DOMException(
        'exportKeyingMaterial is not supported by this transport',
        'NotSupportedError'
      )
    }
    return res instanceof Uint8Array ? res : new Uint8Array(res)
  }

  /**
   * @type {StreamControl}
   */
  get #streamControl() {
    const inner = this.#inner

    if (inner.streamControl) return inner.streamControl

    /**
     * @param {HttpWTStream} streamobj
     */
    const addSendStream = function (streamobj) {
      inner.sendStreams.add(streamobj)
    }

    /**
     * @param {HttpWTStream} streamobj
     */
    const removeSendStream = function (streamobj) {
      inner.sendStreams.delete(streamobj)
    }

    /**
     * @param {HttpWTStream} streamobj
     */
    const addReceiveStream = function (streamobj) {
      inner.receiveStreams.add(streamobj)
    }

    /**
     * @param {HttpWTStream} streamobj
     */
    const removeReceiveStream = function (streamobj) {
      inner.receiveStreams.delete(streamobj)
    }

    /**
     * @param {WebTransportSendGroup} sendGroup
     * @returns {boolean}
     */
    const hasSendGroup = (sendGroup) => {
      return this.#hasSendGroup(sendGroup)
    }

    /**
     * @param {WebTransportSendGroup} sendGroup
     * @param {number} bytes
     */
    const addSendGroupBytesWritten = (sendGroup, bytes) => {
      // @ts-ignore kSendGroupId is internal
      const id = sendGroup?.[kSendGroupId]
      const stats = typeof id === 'bigint' ? inner.sendGroupStats.get(id) : null
      if (stats) {
        stats.bytesWritten += bytes
      }
    }

    const streamControl = (inner.streamControl = {
      addSendStream,
      removeSendStream,
      addReceiveStream,
      removeReceiveStream,
      hasSendGroup,
      addSendGroupBytesWritten,
      get state() {
        return inner.state
      }
    })

    return streamControl
  }

  /**
   * Validates sendGroup and ensures the session is ready to create outgoing streams.
   * @param {WebTransportSendGroup | null} sendGroup
   */
  async #ensureCanCreateStream(sendGroup) {
    const inner = this.#inner
    if (sendGroup !== null && !this.#hasSendGroup(sendGroup)) {
      throw new TypeError(
        'sendGroup does not belong to this WebTransport session'
      )
    }
    if (inner.state === 'closed' || inner.state === 'failed') {
      throw new DOMException(
        'Session is failed or closed and can not open streams',
        'InvalidStateError'
      )
    }
    if (
      inner.state === 'connecting' &&
      (!inner.sessionControl || !inner.streamCreator)
    ) {
      await PromisePrototypeCatch(inner.ready.promise, () => {})
    }
    const state = /** @type {WebTransportSessionState} */ (inner.state)
    if (state === 'closed' || state === 'failed') {
      throw new DOMException(
        'Session is failed or closed and can not open streams',
        'InvalidStateError'
      )
    }
    if (!inner.sessionControl || !inner.streamCreator) {
      throw new DOMException(
        'Session control or stream creator is not initialized',
        'InvalidStateError'
      )
    }
    if (!inner.parentobj) throw new Error('Parentobject is not set')
  }

  /**
   * @param {any} err
   * @param {boolean} waitUntilAvailable
   * @returns {Error}
   */
  #mapStreamCreationError(err, waitUntilAvailable) {
    const mapped = mapTransportError(err, {
      state: this.#inner.state,
      closedMessage: 'Session is failed or closed and can not open streams'
    })
    if (mapped === err && !waitUntilAvailable && isStreamLimitError(err)) {
      return createDOMException(
        'Stream limit exceeded',
        'QuotaExceededError',
        err
      )
    }
    return mapped
  }

  /**
   * @param {WebTransportSendStreamOptions} [opts]
   * @returns {Promise<WebTransportBidirectionalStream>}
   */
  async createBidirectionalStream(opts) {
    validateDictionary(opts, 'options')
    const inner = this.#inner
    const sendGroup = opts?.sendGroup ?? null
    await this.#ensureCanCreateStream(sendGroup)

    const sendOrder = opts?.sendOrder || 0
    let stream
    try {
      stream = /** @type {NativeWebTransportSessionStreamCreator} */ (
        inner.streamCreator
      ).createBidirectionalStream({
        incremental: true,
        waitUntilAvailable: opts?.waitUntilAvailable || false,
        budget: inner.sendBudget || 0,
        // @ts-ignore
        sendGroupId: sendGroup?.[kSendGroupId] || 0n,
        sendOrder: sendOrder ?? 0,
        webtransportSession: /** @type {NativeWebTransportSessionControl} */ (
          inner.sessionControl
        ) /* that is the session stream */
      })
      if (stream.pending) {
        await stream.opened
      }
    } catch (err) {
      throw this.#mapStreamCreationError(err, Boolean(opts?.waitUntilAvailable))
    }
    if (
      /** @type {WebTransportSessionState} */ (inner.state) === 'closed' ||
      /** @type {WebTransportSessionState} */ (inner.state) === 'failed'
    ) {
      throw new DOMException(
        'Session is failed or closed and can not open streams',
        'InvalidStateError'
      )
    }

    /** @type {NativeWebTransportStream} */
    let newstream
    newstream = stream
    const strobj = new HttpWTStream({
      object: newstream,
      parentobj: this.#streamControl,
      bidirectional: true,
      incoming: false,
      sendGroup,
      sendOrder: sendOrder
    })
    return strobj
  }

  /**
   * @param {WebTransportSendStreamOptions} [opts]
   * @returns {Promise<WebTransportSendStream>}
   */
  async createUnidirectionalStream(opts) {
    validateDictionary(opts, 'options')
    const inner = this.#inner
    const sendGroup = opts?.sendGroup ?? null
    await this.#ensureCanCreateStream(sendGroup)

    const sendOrder = opts?.sendOrder || 0
    let stream
    try {
      stream = /** @type {NativeWebTransportSessionStreamCreator} */ (
        inner.streamCreator
      ).createUnidirectionalStream({
        incremental: true,
        waitUntilAvailable: opts?.waitUntilAvailable || false,
        budget: inner.sendBudget || 0,
        // @ts-ignore
        sendGroupId: sendGroup?.[kSendGroupId] || 0n,
        sendOrder: sendOrder ?? 0,
        webtransportSession: /** @type {NativeWebTransportSessionControl} */ (
          inner.sessionControl
        ) /* that is the session stream */
      })
      if (stream.pending) {
        await stream.opened
      }
    } catch (err) {
      throw this.#mapStreamCreationError(err, Boolean(opts?.waitUntilAvailable))
    }
    if (
      /** @type {WebTransportSessionState} */ (inner.state) === 'closed' ||
      /** @type {WebTransportSessionState} */ (inner.state) === 'failed'
    ) {
      throw new DOMException(
        'Session is failed or closed and can not open streams',
        'InvalidStateError'
      )
    }

    /** @type {NativeWebTransportStream} */
    let newstream

    newstream = stream
    const strobj = new HttpWTStream({
      object: newstream,
      parentobj: this.#streamControl,
      bidirectional: false,
      incoming: false,
      sendGroup,
      sendOrder: sendOrder
    })
    return strobj.writable
  }

  /**
   * @param {WebTransportCloseInfo} [closeInfo]
   * @returns {void}
   */
  close(closeInfo) {
    validateDictionary(closeInfo, 'closeInfo')
    const inner = this.#inner
    log('closeinfo', closeInfo)
    if (inner.state === 'closed' || inner.state === 'failed') return
    if (inner.state === 'connecting') {
      const error = new WebTransportError('Session closed while connecting', {
        source: 'session'
      })
      this.#cleanup(error)
      return
    }
    const code = closeInfo?.closeCode ?? 0
    const reason = truncateUtf8(closeInfo?.reason ?? '', 1024)
    this.#closeInt?.({ code, reason })
    this.#cleanup(new DOMException('Session closed', 'AbortError'), {
      closeCode: code,
      reason
    })
  }

  /**
   * @returns {WebTransportSendGroup}
   */
  createSendGroup() {
    const inner = this.#inner
    if (inner.state === 'closed' || inner.state === 'failed')
      throw new DOMException('Session is failed or closed', 'InvalidStateError')
    const sendGroupId = inner.sendGroupNum++
    const stats = {
      bytesWritten: 0,
      bytesSent: 0,
      bytesAcknowledged: 0
    }
    inner.sendGroupStats.set(sendGroupId, stats)
    const sendGroup = {
      [kSendGroupId]: sendGroupId,
      getStats: async () => {
        return {
          bytesWritten: stats.bytesWritten,
          bytesSent: stats.bytesSent,
          bytesAcknowledged: stats.bytesAcknowledged
        }
      }
    }
    inner.sendGroupIndex.set(sendGroupId, sendGroup)
    return sendGroup
  }

  onReady() {
    const inner = this.#inner
    if (inner.state !== 'connecting') return
    inner.state = 'connected'
    setTimeout(() => {
      // maybe to sth to prevent two times calling ready
      inner.ready.resolve()
    }, 0)
  }

  /**
   * @param {Error} error
   * @param {WebTransportCloseInfo} [closeInfo]
   */
  #cleanup(error, closeInfo) {
    const inner = this.#inner
    if (inner.sessionControl) delete inner.sessionControl
    if (inner.streamCreator) delete inner.streamCreator

    inner.state = closeInfo ? 'closed' : 'failed'

    for (let i = 0; i < inner.promBiDi.length; i++) {
      inner.promBiDi[i].reject(error)
    }
    for (let i = 0; i < inner.promUniDi.length; i++) {
      inner.promUniDi[i].reject(error)
    }
    inner.promBiDi = []
    inner.promUniDi = []

    inner.sendStreams.forEach((stream) =>
      stream[kErrorSendStream](/** @type {WebTransportError} */ (error))
    )
    inner.receiveStreams.forEach((ele) =>
      ele[kErrorReceiveStream](/** @type {WebTransportError} */ (error))
    )
    inner.sendStreams.clear()
    inner.receiveStreams.clear()

    inner.datagramWritableControllers.forEach((controller) =>
      controller.error(error)
    )
    inner.datagramWritableControllers.clear()

    inner.incomingDatagramsQueue.length = 0
    if (inner.incomingDatagramsPull) {
      inner.incomingDatagramsPull.resolve()
      inner.incomingDatagramsPull = undefined
    }

    if (closeInfo) {
      inner.closed.resolve({
        closeCode: closeInfo.closeCode ?? 0,
        reason: closeInfo.reason ?? ''
      })
      inner.incomBiDiController?.close()
      delete inner.incomBiDiController
      inner.incomUniDiController?.close()
      delete inner.incomUniDiController
      inner.incomDatagramController?.close()
      delete inner.incomDatagramController
      inner.incomDatagramControllerBytes?.close()
      delete inner.incomDatagramControllerBytes
    } else {
      PromisePrototypeCatch(inner.ready.promise, () => {})
      PromisePrototypeCatch(inner.closed.promise, () => {})
      inner.ready.reject(error)
      inner.closed.reject(error)
      inner.incomBiDiController?.error(error)
      delete inner.incomBiDiController
      inner.incomUniDiController?.error(error)
      delete inner.incomUniDiController
      inner.incomDatagramController?.error(error)
      delete inner.incomDatagramController
      inner.incomDatagramControllerBytes?.error(error)
      delete inner.incomDatagramControllerBytes
    }

    if (inner.closeHook) {
      inner.closeHook()
      delete inner.closeHook
    }
  }

  /**
   * @param {SessionCloseEvent} args
   */
  [konClose](args) {
    const inner = this.#inner
    if (inner.state === 'closed' || inner.state === 'failed') return

    if (inner.state !== 'connected' && inner.state !== 'draining') {
      log.error(
        'session was closed before state was "connected" - it was "%s"',
        inner.state
      )
      // closed before connected
      const error = new WebTransportError('Opening handshake failed.', {
        source: 'session'
      })
      this.#cleanup(error)
      return
    }

    log('onClose')
    const wtError = new WebTransportError(
      `Session closed (on process ${pid}) with code ` +
        args.errorcode +
        ' and reason ' +
        args.error,
      { source: 'session' }
    )
    this.#cleanup(wtError, {
      closeCode: args.errorcode,
      reason: args.error ? args.error : ''
    })
  }

  /** @param {WebTransportError} error */
  [konInitialError](error) {
    this.#cleanup(error)
  }

  /**
   * @param {{
   *   stream: NativeWebTransportStream,
   *   bidirectional: boolean,
   *   incoming: true,
   *   sendGroupId?: bigint,
   *   sendOrder: number
   * }} args
   */
  #onStream(args) {
    const inner = this.#inner
    if (inner.state === 'closed' || inner.state === 'failed') {
      log('received stream after session closing')
      if (args.bidirectional || args.incoming) args.stream.stopSending(0)
      if (args.bidirectional || !args.incoming) args.stream.resetStream(0)
      return
    }
    if (!inner.parentobj) return

    const strobj = new HttpWTStream({
      object: args.stream,
      parentobj: this.#streamControl,
      bidirectional: args.bidirectional,
      incoming: args.incoming,
      sendGroup: inner.sendGroupIndex.get(args.sendGroupId || 0n),
      sendOrder: args.sendOrder
    })
    if (args.incoming) {
      if (args.bidirectional) {
        inner.incomBiDiController?.enqueue(strobj)
      } else {
        inner.incomUniDiController?.enqueue(strobj.readable)
      }
    } else {
      if (args.bidirectional) {
        if (inner.promBiDi.length === 0)
          throw new Error('Got bidirectional stream without asking for it')
        const curres = ArrayPrototypeShift(inner.promBiDi)?.resolve

        if (
          curres != null &&
          strobj.readable != null &&
          strobj.writable != null
        ) {
          curres({
            readable: strobj.readable,
            writable: strobj.writable
          })
        }
      } else {
        if (inner.promUniDi.length === 0)
          throw new Error('Got unidirectional stream without asking for it')
        const curres = ArrayPrototypeShift(inner.promUniDi)?.resolve

        if (curres != null && strobj.writable != null) {
          curres(strobj.writable)
        }
      }
    }
  }

  #pruneExpiredIncomingDatagrams() {
    const inner = this.#inner
    const maxAge = inner.incomingMaxAge
    if (maxAge === null) return
    const now = performance.now()
    while (
      inner.incomingDatagramsQueue.length > 0 &&
      now - inner.incomingDatagramsQueue[0].timestamp > maxAge
    ) {
      ArrayPrototypeShift(inner.incomingDatagramsQueue)
      inner.datagramStats.expiredIncoming++
    }
  }

  /**
   * @param {Uint8Array} datagram
   */
  #deliverIncomingDatagram(datagram) {
    const inner = this.#inner
    if (inner.incomDatagramControllerBytes?.byobRequest) {
      const byob = inner.incomDatagramControllerBytes?.byobRequest
      const view = byob?.view
      if (
        !(
          view instanceof Uint8Array ||
          view instanceof Int8Array ||
          view instanceof Uint8ClampedArray
        )
      ) {
        inner.incomDatagramControllerBytes.error(
          new TypeError('BYOB view must have element size of 1')
        )
        return
      }
      const datagramLen = TypedArrayPrototypeGetByteLength(datagram)
      if (TypedArrayPrototypeGetByteLength(view) < datagramLen) {
        inner.incomDatagramControllerBytes.error(
          new RangeError('Supplied view is not large enough.')
        )
        return
      }
      const destview = new Uint8Array(
        TypedArrayPrototypeGetBuffer(view),
        TypedArrayPrototypeGetByteOffset(view),
        datagramLen
      )
      TypedArrayPrototypeSet(destview, datagram)
      byob.respond(datagramLen)
    } else {
      // only one of them is set
      inner.incomDatagramController?.enqueue(new Uint8Array(datagram))
      inner.incomDatagramControllerBytes?.enqueue(new Uint8Array(datagram))
    }
  }

  /**
   * @param {Uint8Array} datagram
   */
  #onDatagramReceived(datagram) {
    const inner = this.#inner
    log('datagram received', datagram)
    if (inner.state === 'closed' || inner.state === 'failed') {
      log('datagram dropped, session in wrong state')
      return
    }
    // streams spec says zero length chunk on byob stream is illegal
    if (
      TypedArrayPrototypeGetByteLength(datagram) === 0 &&
      inner.datagramsReadableType === 'bytes'
    ) {
      log('zerolength datagram dropped for a byte stream')
      return
    }
    this.#pruneExpiredIncomingDatagrams()
    if (inner.incomingDatagramsPull) {
      const pull = inner.incomingDatagramsPull
      inner.incomingDatagramsPull = undefined
      this.#deliverIncomingDatagram(datagram)
      pull.resolve()
      return
    }
    ArrayPrototypePush(inner.incomingDatagramsQueue, {
      data: new Uint8Array(datagram),
      timestamp: performance.now()
    })
    while (
      inner.incomingDatagramsQueue.length > inner.incomingMaxBufferedDatagrams
    ) {
      ArrayPrototypeShift(inner.incomingDatagramsQueue)
      inner.datagramStats.droppedIncoming++
    }
  }

  get peerAddress() {
    return this.#inner.peerAddress
  }

  get congestionControl() {
    return this.#inner.congestionControl ?? 'default'
  }

  get reliability() {
    return this.#inner.reliability
  }

  /** @returns {Headers | null} */
  get responseHeaders() {
    const inner = this.#inner
    if (!inner.responseHeader) return null
    if (!inner.responseHeadersObj) {
      const headers = new Headers()
      const entries = ObjectEntries(inner.responseHeader)
      for (let i = 0; i < entries.length; i++) {
        const key = entries[i][0]
        const value = entries[i][1]
        if (StringPrototypeStartsWith(key, ':')) continue
        try {
          if (ArrayIsArray(value)) {
            for (let j = 0; j < value.length; j++) {
              headers.append(key, String(value[j]))
            }
          } else if (value !== undefined) {
            headers.append(key, String(value))
          }
        } catch {
          // ignore non-Fetch-compatible header names
        }
      }
      inner.responseHeadersObj = headers
    }
    return inner.responseHeadersObj
  }

  /** @returns {number | null} */
  get anticipatedConcurrentIncomingUnidirectionalStreams() {
    return this.#inner.anticipatedConcurrentIncomingUnidirectionalStreams
  }

  /** @param {number | null} value */
  set anticipatedConcurrentIncomingUnidirectionalStreams(value) {
    if (value === null || value === undefined) {
      this.#inner.anticipatedConcurrentIncomingUnidirectionalStreams = null
      return
    }
    const num = Number(value)
    if (!NumberIsFinite(num) || num < 0 || num > 65535) {
      throw new TypeError(
        'anticipatedConcurrentIncomingUnidirectionalStreams must be an unsigned short (0..65535) or null'
      )
    }
    this.#inner.anticipatedConcurrentIncomingUnidirectionalStreams =
      MathTrunc(num)
  }

  /** @returns {number | null} */
  get anticipatedConcurrentIncomingBidirectionalStreams() {
    return this.#inner.anticipatedConcurrentIncomingBidirectionalStreams
  }

  /** @param {number | null} value */
  set anticipatedConcurrentIncomingBidirectionalStreams(value) {
    if (value === null || value === undefined) {
      this.#inner.anticipatedConcurrentIncomingBidirectionalStreams = null
      return
    }
    const num = Number(value)
    if (!NumberIsFinite(num) || num < 0 || num > 65535) {
      throw new TypeError(
        'anticipatedConcurrentIncomingBidirectionalStreams must be an unsigned short (0..65535) or null'
      )
    }
    this.#inner.anticipatedConcurrentIncomingBidirectionalStreams =
      MathTrunc(num)
  }

  get draining() {
    return this.#inner.draining.promise
  }

  get ready() {
    return this.#inner.ready.promise
  }

  get closed() {
    return this.#inner.closed.promise
  }

  /** @type{WebTransportDatagramDuplexStream} */
  get datagrams() {
    if (typeof this.#inner.datagrams === 'undefined')
      throw new Error('Datagrams not defined')
    return this.#inner.datagrams
  }
  /** @type{ReadableStream<WebTransportBidirectionalStream>} */
  get incomingBidirectionalStreams() {
    if (typeof this.#inner.incomingBidirectionalStreams === 'undefined')
      throw new Error('incomingBidirectionalStream is not defined')
    return this.#inner.incomingBidirectionalStreams
  }

  /** @type{ReadableStream<WebTransportReceiveStream>} */
  get incomingUnidirectionalStreams() {
    if (typeof this.#inner.incomingUnidirectionalStreams === 'undefined')
      throw new Error('incomingUnidirectionalStream is not defined')
    return this.#inner.incomingUnidirectionalStreams
  }

  get userData() {
    return this.#inner.userData
  }

  get [kState]() {
    return this.#inner.state
  }

  /**
   * @param {(() => void)} hook
   */
  [kSetCloseHook](hook) {
    this.#inner.closeHook = hook
  }
}
