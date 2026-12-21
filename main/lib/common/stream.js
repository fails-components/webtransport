import { ReadableStream, WritableStream } from '../webstreams.js'
import { logger } from './utils.js'
import {
  WebTransportError,
  mapTransportError,
  normalizeStreamErrorCode
} from './error.js'
import { canByteStream } from './features.js'
import {
  drainableProtocol,
  primordials
} from '@fails-components/webtransport-node-backports'
import { kSendGroupId } from './session.js'

const {
  ArrayBuffer,
  ArrayBufferIsView,
  DataView,
  DataViewPrototypeGetBuffer,
  DataViewPrototypeGetByteLength,
  DataViewPrototypeGetByteOffset,
  Number,
  ObjectDefineProperties,
  PromiseResolve,
  Symbol,
  SymbolAsyncIterator,
  TypeError,
  TypedArrayPrototypeGetBuffer,
  TypedArrayPrototypeGetByteLength,
  TypedArrayPrototypeGetByteOffset,
  Uint8Array
} = primordials

const pid = typeof process !== 'undefined' ? process.pid : 0
const log = logger(`webtransport:http3wtstream(${pid})`)

/**
 * @param {any} reason
 * @returns {number}
 */
function extractStreamErrorCode(reason) {
  let code = 0
  if (reason instanceof WebTransportError && reason.streamErrorCode !== null) {
    code = reason.streamErrorCode
  }
  if (code < 0) return 0
  if (code > 4294967295) return 4294967295
  return code
}

/** @type {unique symbol} */
export const kErrorReceiveStream = Symbol('kErrorReceiveStream')
/** @type {unique symbol} */
export const kErrorSendStream = Symbol('kErrorSendStream')

/**
 * @typedef {(this: NativeWebTransportStream, error: any) => void} OnStreamErrorCallback
 */

/**
 * @typedef {Object} MinimalStreamWriter
 * @property {(chunk: any) => boolean} writeSync
 * @property {(arg0: { errorcode: number }) => unknown} fail
 * @property {() => number} endSync
 * @property {() => number} end
 */

/**
 * @typedef {Object} StreamWriter
 * @property {(chunk: any) => boolean} writeSync
 * @property {(arg0: { errorcode: number }) => unknown} fail
 * @property {(chunk: Uint8Array[] | Uint8Array | string, options?: { signal?: AbortSignal }) => Promise<void>} write
 * @property {(options?: { signal?: AbortSignal }) => Promise<number>} end
 * @property {() => number} endSync
 */

/**
 * Native NativeWebTransportStream
 * matches node.js QuicStream in properties
 * @typedef {Object} NativeWebTransportStream
 * @property {StreamWriter | MinimalStreamWriter} writer
 * @property {'bidi' | 'uni'} direction
 * @property {boolean} pending
 * @property {Promise<void>} opened
 * @property {bigint} [sendGroupId]
 * @property {number} [sendOrder]
 * @property {bigint | undefined} [id]
 * @property {(args: { sendOrder: number, sendGroupId: bigint }) => void} updateSendOrderAndGroup
 * @property {(code: number) => void} stopSending
 * @property {(code: number) => void} resetStream
 * @property {OnStreamErrorCallback} onreset
 * @property {OnStreamErrorCallback} onstopsending
 * @property {(this: NativeWebTransportStream, sessionid: bigint | null) => void} [onsessionid]
 * @property {(this: NativeWebTransportStream, headers: object) => void} [onheaders]
 * @property {(option?: { reason?: string, code?: number }) => void} destroy
 * @property {{ bytesReceived: bigint, bytesSent: bigint, maxOffsetAcknowledged?: bigint }} [stats]
 */

/**
 * @typedef {Object} WebTransportSendStreamStats
 * @property {number} bytesWritten
 * @property {number} bytesSent
 * @property {number} bytesAcknowledged
 */

/**
 * @typedef {Object} WebTransportSendGroup
 * @property {() => Promise<WebTransportSendStreamStats>} getStats
 */

/**
 * @typedef {WritableStream<Uint8Array> & {
 *   sendGroup: WebTransportSendGroup | null,
 *   sendOrder: number,
 *   getStats: () => Promise<WebTransportSendStreamStats>
 * }} WebTransportSendStream
 */

/**
 * @typedef {Object} WebTransportReceiveStreamStats
 * @property {number} bytesReceived
 * @property {number} bytesRead
 */

/**
 * @typedef {ReadableStream<Uint8Array> & {
 *   getStats: () => Promise<WebTransportReceiveStreamStats>
 * }} WebTransportReceiveStream
 */

/**
 * @typedef {import('./session.js').StreamControl} StreamControl
 */

export class HttpWTStream {
  #inner = {
    __proto__: null,
    /** @type {NativeWebTransportStream|undefined} */
    strobj: undefined,
    /** @type {StreamControl|undefined} */
    parentobj: undefined,
    /** @type {WebTransportSendGroup | null} */
    sendGroup: null,
    /** @type {number} */
    sendOrder: 0,
    /** @type {boolean} */
    bidirectional: true,
    /** @type {boolean} */
    incoming: false,
    closed: false,
    writableclosed: false,
    readableclosed: false,
    bytesRead: 0,
    bytesWritten: 0,
    /** @type {WebTransportReceiveStream|undefined} */
    readable: undefined,
    /** @type {WebTransportSendStream|undefined} */
    writable: undefined,
    /** @type {WritableStreamDefaultController|undefined} */
    writableController: undefined,
    /** @type {ReadableByteStreamController|ReadableStreamController<Uint8Array>|undefined} */
    readableController: undefined
  }

  /**
   * @param {object} args
   * @param {NativeWebTransportStream} args.object
   * @param {StreamControl} args.parentobj
   * @param {boolean} args.bidirectional
   * @param {boolean} args.incoming
   * @param {WebTransportSendGroup | null | undefined} args.sendGroup
   * @param {number} args.sendOrder
   */
  constructor(args) {
    const inner = this.#inner
    // the internal object uses node.js compatible callbacks,
    // instead of direct calls to the js obj
    const strobj = args.object
    const webstrobj = this
    // TODO copy the callbacks over
    strobj.onstopsending = function (code) {
      // on stopsending start
      let parentcleanup = true
      const parentstate = inner.parentobj?.state
      if (
        parentstate === 'closed' ||
        parentstate === 'failed' ||
        typeof parentstate === 'undefined'
      ) {
        log('no parent cleanup as parent was closed or failed')
        parentcleanup = false
      }
      // stop sending
      if (webstrobj.writable) {
        if (parentcleanup) inner.parentobj?.removeSendStream(webstrobj)
        if (!inner.writableclosed) {
          inner.writableclosed = true
          const errorCode = normalizeStreamErrorCode(code)
          inner.writableController?.error(
            new WebTransportError('StopSending with code:' + (errorCode ?? 0), {
              source: 'stream',
              streamErrorCode: errorCode
            })
          )
        }
      } else {
        log.error('stopSending without writable')
      }
      // onstopsending end
    }
    strobj.onreset = function (code) {
      // on reset start
      let parentcleanup = true
      const parentstate = inner.parentobj?.state
      if (
        parentstate === 'closed' ||
        parentstate === 'failed' ||
        typeof parentstate === 'undefined'
      ) {
        log('no parent cleanup as parent was closed or failed')
        parentcleanup = false
      }
      // reset stream
      if (webstrobj.readable) {
        if (parentcleanup) inner.parentobj?.removeReceiveStream(webstrobj)
        if (!inner.readableclosed) {
          inner.readableclosed = true
          const errorCode = normalizeStreamErrorCode(code)
          inner.readableController?.error(
            new WebTransportError('Resetstream with code:' + (errorCode ?? 0), {
              source: 'stream',
              streamErrorCode: errorCode
            })
          )
        }
      } else {
        log.error('resetStream without readable')
      }
      // on reset end
    }
    inner.strobj = strobj

    inner.parentobj = args.parentobj
    inner.bidirectional = args.bidirectional
    inner.incoming = args.incoming
    inner.closed = false

    inner.sendGroup = args.sendGroup ?? null
    inner.sendOrder = args.sendOrder

    const updateSendOrderAndGroup = function () {
      strobj.updateSendOrderAndGroup({
        sendOrder: inner.sendOrder,
        // 0n is reserved for no sendgroup
        // @ts-ignore kSendGroupId is internal
        sendGroupId: inner.sendGroup?.[kSendGroupId] || 0n
      })
    }

    if (inner.bidirectional || inner.incoming) {
      let readableopts

      /**
       * @type {AsyncIterator<Uint8Array<ArrayBufferLike>[]>}
       */
      let readiterator
      /**
       * @type {Promise<IteratorResult<Uint8Array<ArrayBufferLike>[]>> | undefined}
       */
      let readiteratorFirst
      readableopts = {
        start: (/** @type {ReadableByteStreamController} */ controller) => {
          inner.readableController = controller
          // @ts-ignore
          readiterator = strobj[SymbolAsyncIterator]()
          readiteratorFirst = readiterator.next()
        },
        pull: async (
          /** @type {ReadableByteStreamController} */ controller
        ) => {
          if (inner.readableclosed) {
            return PromiseResolve()
          }
          let readprom
          if (!readiteratorFirst) {
            readprom = readiterator.next()
          } else {
            readprom = readiteratorFirst
            readiteratorFirst = undefined
          }
          let value
          let done
          try {
            ;({ value, done } = await readprom)
          } catch (err) {
            throw mapTransportError(err, {
              state: inner.parentobj?.state,
              closedAs: 'session',
              fallbackMessage: 'Stream error',
              fallback: 'stream'
            })
          }
          if (value)
            for (const chunk of value) {
              inner.bytesRead += TypedArrayPrototypeGetByteLength(chunk)
              controller.enqueue(chunk)
            }
          if (done) controller.close()
        },
        cancel: (/** @type {any} */ reason) => {
          const code = extractStreamErrorCode(reason)
          inner.readableclosed = true
          inner.parentobj?.removeReceiveStream(this)
          strobj.stopSending(code)
        } // note type bytes will detach the array buffers, we can not allow this.
      }

      if (!canByteStream) {
        // @ts-ignore
        delete readableopts.type
      }
      /** @type {WebTransportReceiveStream} */
      // @ts-expect-error `getStats` property is missing from ReadableStream
      const readable = new ReadableStream(
        // @ts-ignore
        readableopts
      )
      readable.getStats = () => {
        return PromiseResolve({
          bytesReceived: Number(strobj.stats?.bytesReceived ?? 0n),
          bytesRead: inner.bytesRead
        })
      }
      // @ts-ignore
      inner.readable = readable
      inner.parentobj.addReceiveStream(this)
    }
    if (inner.bidirectional || !inner.incoming) {
      inner.writableclosed = false
      /** @type {StreamWriter|MinimalStreamWriter} */
      let writer
      // @ts-expect-error `getStats` property is missing from WritableStream
      inner.writable = new WritableStream(
        {
          start: (/** @type {any} */ controller) => {
            inner.writableController = controller
            writer = strobj.writer
          },
          write: async (/** @type {any} */ chunk) => {
            if (inner.writableclosed) {
              return PromiseResolve()
            }
            let wchunk
            if (chunk instanceof ArrayBuffer) {
              wchunk = new Uint8Array(chunk)
            } else if (ArrayBufferIsView(chunk)) {
              if (chunk instanceof Uint8Array) {
                wchunk = chunk
              } else if (chunk instanceof DataView) {
                wchunk = new Uint8Array(
                  DataViewPrototypeGetBuffer(chunk),
                  DataViewPrototypeGetByteOffset(chunk),
                  DataViewPrototypeGetByteLength(chunk)
                )
              } else {
                wchunk = new Uint8Array(
                  TypedArrayPrototypeGetBuffer(chunk),
                  TypedArrayPrototypeGetByteOffset(chunk),
                  TypedArrayPrototypeGetByteLength(chunk)
                )
              }
            } else {
              throw new TypeError('chunk is not a BufferSource')
            }
            const byteLength = TypedArrayPrototypeGetByteLength(wchunk)
            if (byteLength === 0) {
              return
            }
            try {
              while (!writer.writeSync(wchunk)) {
                // @ts-ignore
                const drainable = writer[drainableProtocol]()
                if (drainable) await drainable
              }
              inner.bytesWritten += byteLength
              if (inner.sendGroup) {
                inner.parentobj?.addSendGroupBytesWritten(
                  inner.sendGroup,
                  byteLength
                )
              }
            } catch (err) {
              throw mapTransportError(err, {
                state: inner.parentobj?.state,
                closedAs: 'session',
                fallbackMessage: 'Stream error',
                fallback: 'stream'
              })
            }
          },
          close: async () => {
            if (inner.writableclosed) {
              return PromiseResolve()
            }
            inner.writableclosed = true
            try {
              const res = writer.endSync()
              if (res < 0) {
                await writer.end()
              }
            } catch (err) {
              throw mapTransportError(err, {
                state: inner.parentobj?.state,
                closedAs: 'session',
                fallbackMessage: 'Stream error',
                fallback: 'stream'
              })
            } finally {
              inner.parentobj?.removeSendStream(this)
            }
          },
          abort: (/** @type {any} */ reason) => {
            if (inner.writableclosed) {
              return PromiseResolve()
            }
            inner.writableclosed = true
            const code = extractStreamErrorCode(reason)
            inner.parentobj?.removeSendStream(this)
            strobj.resetStream(code)
            writer.fail({ errorcode: code })
          }
        },
        { highWaterMark: 4 }
      )

      this.writable.getStats = () => {
        return PromiseResolve({
          bytesWritten: inner.bytesWritten,
          bytesSent: Number(strobj.stats?.bytesSent ?? 0n),
          bytesAcknowledged: Number(strobj.stats?.maxOffsetAcknowledged ?? 0n)
        })
      }
      ObjectDefineProperties(inner.writable, {
        sendOrder: {
          get: () => {
            return inner.sendOrder
          },
          /**
           * @param {number} value
           */
          set: (value) => {
            if (value !== inner.sendOrder) {
              inner.sendOrder = value
              updateSendOrderAndGroup()
            }
          }
        },
        sendGroup: {
          get: () => {
            return inner.sendGroup
          },
          /**
           * @param {WebTransportSendGroup | null} value
           */
          set: (value) => {
            if (value !== null && !inner.parentobj?.hasSendGroup(value)) {
              throw new DOMException(
                'sendGroup does not belong to this WebTransport session',
                'InvalidStateError'
              )
            }
            if (value !== inner.sendGroup) {
              inner.sendGroup = value
              updateSendOrderAndGroup()
            }
          }
        }
      })
      inner.parentobj.addSendStream(this)
    }
  }

  /** @param { WebTransportError} wterror */
  [kErrorReceiveStream](wterror) {
    const inner = this.#inner
    if (!inner.readableclosed && inner.readableController) {
      inner.readableController.error(wterror)
    }
  }

  /** @param { WebTransportError} wterror */
  [kErrorSendStream](wterror) {
    const inner = this.#inner
    if (!inner.writableclosed && inner.writableController) {
      inner.writableController.error(wterror)
    }
  }

  /** @type {WebTransportSendStream} */
  get writable() {
    const inner = this.#inner
    // @ts-ignore This is ok, as for bidi stream we will always return a stream,
    // otherwise this is not the right interface and will never face anyone outside the lib
    return inner.writable
  }

  /** @type {WebTransportReceiveStream} */
  get readable() {
    const inner = this.#inner
    // @ts-ignore This is ok, as for bidi stream we will always return a stream,
    // otherwise this is not the right interface and will never face anyone outside the lib
    return inner.readable
  }
}
