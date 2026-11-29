import { FlowController } from './quicheport/flowcontroller.js'
import { ParserBase } from './parser/parserbase.js'
import { logger } from '../utils.js'
import { WebTransportError } from '../error.js'
// @ts-ignore
import { primordials, getWriter } from '../nodebackports/index.js'

const {
  // @ts-ignore
  ArrayPrototypeFilter,
  // @ts-ignore
  ArrayPrototypeMap,
  // @ts-ignore
  ArrayPrototypePush,
  // @ts-ignore
  ArrayPrototypeReduce,
  // @ts-ignore
  ArrayPrototypeShift,
  // @ts-ignore
  ArrayPrototypeUnshift,
  // @ts-ignore
  BigInt,
  // @ts-ignore
  FunctionPrototypeBind,
  // @ts-ignore
  Number,
  // @ts-ignore
  PromiseWithResolvers,
  // @ts-ignore
  Symbol,
  // @ts-ignore
  TypedArrayPrototypeGetBuffer,
  // @ts-ignore
  TypedArrayPrototypeGetByteOffset,
  // @ts-ignore
  TypedArrayPrototypeGetByteLength,
  // @ts-ignore
  TypedArrayPrototypeSet,
  // @ts-ignore
  Uint8Array
} = primordials

export const kSetStreamId = Symbol('setStreamId')

const pid = typeof process !== 'undefined' ? process.pid : 0
const log = logger(`webtransport:capsulewebtransportstream(${pid})`)
/**
 * WebTransport stream events
 * @typedef {import('./session').CapsuleWebTransportSession} CapsuleWebTransportSession
 * @typedef {import('./session.js').StreamControlable} StreamControlable
 *
 * @typedef {import('./quicheport/flowcontroller.js').FlowControlable} FlowControlable
 * @typedef {import('./quicheport/streamidmanager.js').StreamIdManager} StreamIdManager
 */

/**
 * @typedef {Object} MinimalStreamWriter
 * @property {(chunk: *) => boolean} writeSync
 * @property {(arg0: { errorcode: number }) => *} fail
 * @property {() => number} endSync
 * @property {() => number} end - to have it compatible, endSync never fails
 */

/**
 * Native NativeWebTransportStream
 * matches node.js QuicStream in properties
 * @typedef {Object} NativeWebTransportStream
 * @property {StreamWriter | MinimalStreamWriter} writer
 * @property {'bidi' | 'uni'} direction
 * @property {boolean} pending
 * @property {Promise<void>} ready
 * @property {bigint=} sendGroupId
 * @property {number=} sendOrder
 * @property {bigint=} id
 * @property {(args: { sendOrder: number, sendGroupId: bigint }) => void} updateSendOrderAndGroup
 * @property {(code: number) => void} stopSending
 * @property {(code: number) => void} resetStream
 * @property {OnStreamErrorCallback} onreset
 * @property {OnStreamErrorCallback} onstopsending
 * @property {((this: NativeWebTransportStream, sessionid: bigint | null) => void)=} onsessionid
 * @property {((this: NativeWebTransportStream, headers: Object) => void)=} onheaders
 * @property {(option?: { reason?: string, code?: number }) => void} destroy
 */

/**
 * @typedef {Object} ReadDataInt
 * @property {Uint8Array=} data
 * @property {boolean} fin
 */

/**
 * @callback OnStreamErrorCallback
 * @this {NativeWebTransportStream}
 * @param {*} error
 * @returns {void}
 */

/**
 * @typedef {Object} StreamWriter
 * @property {(chunk: *) => boolean} writeSync
 * @property {(arg0: { errorcode: number }) => *} fail
 * @property {(chunk: Uint8Array[] | Uint8Array | string, options?: { signal?: AbortSignal }) => Promise<void>} write
 * @property {(options?: { signal?: AbortSignal }) => Promise<number>} end
 * @property {() => number} endSync
 */

/**
 * @typedef {Object} CapsuleStreamHandler
 * @property {() => void} drainWrites - Flushes pending writes.
 * @property {(params: { data: Uint8Array[] | undefined; fin: boolean }) => void} recvData - Receives incoming data chunk with a FIN flag.
 * @property {(offset: bigint) => boolean | undefined} updateSendWindowOffset - Updates the send window offset and returns status.
 * @property {() => void} onFin - Handles the FIN signal reception.
 * @property {(type: "resetStream" | "stopSending", code: number, reliableSize?: bigint) => void} onStreamSignal - Handles incoming stream signals like resets or stops.
 * @property {(sessionid: bigint|null) => void} receiveSessionId
 */

/**
 * Called when session id (e.g. for Webtransport streams) is determined
 * @callback OnSessionIdCallback
 * @this {NativeWebTransportStream}
 * @param {bigint|null|undefined} sessionid Id of the session stream or undefined
 *   if no session stream is determined.
 * @returns {void}
 */

let processnextTick = (/** @type {{ (): void;  }} */ func) =>
  setTimeout(func, 0)
// @ts-ignore
if (typeof process !== 'undefined') processnextTick = process.nextTick

/**
 * @param {{ readerWait: PromiseWithResolvers<void>|undefined; readerWaitTimeOut: boolean; }} inner
 */
function handleReaderWake(inner) {
  const wait = inner.readerWait
  inner.readerWait = undefined
  inner.readerWaitTimeOut = false
  wait?.resolve()
}

export class CapsuleWebTransportStream {
  #inner = {
    __proto__: null,
    /** @type {bigint | undefined} */
    streamid: undefined,
    /** @type {ParserBase | undefined} */
    capsuleParser: undefined,
    /**  @type {FlowController | undefined} */
    flowController: undefined,
    /**  @type {StreamIdManager | undefined} */
    streamIdManager: undefined,
    /**  @type {FlowController | undefined} */
    sessionFlowController: undefined,
    /**  @type {StreamControlable | undefined} */
    sessionControl: undefined,
    /**  @type {FlowControlable| undefined} */
    flowControlable: undefined,
    /** @type {StreamWriter|undefined} */
    writer: undefined,
    /** @type {CapsuleStreamHandler|undefined} */
    parserTarget: undefined,
    /** @type {Array<ReadDataInt>} */
    incomdata: [],
    /** @type {Array<{buf?:Uint8Array,fin:boolean}>} */
    outgochunks: [],
    /** @type {PromiseWithResolvers<void>|undefined} */
    readerWait: undefined,
    /** @type {boolean} */
    readerWaitTimeOut: false,
    /** @type {PromiseWithResolvers<void>} */
    readyProm: PromiseWithResolvers(),
    final: false,
    finalmessagesend: false,
    iteratorLocked: false,
    stopReading: true,
    drainReads: false,
    recvBytes: 0,
    outgoingClosed: false,
    incomingClosed: false,
    closed: false,
    unidirectional: false,
    incoming: false,
    /**@type {bigint|undefined} */
    sendGroupId: undefined,
    /**@type {number|undefined} */
    sendOrder: undefined,
    /* callbacks */
    /** @type {OnStreamErrorCallback | undefined} */
    onreset: undefined,
    /** @type {OnSessionIdCallback | undefined} */
    onsessionid: undefined,
    /** @type {OnStreamErrorCallback | undefined} */
    onstopsending: undefined,
    /** @type {((arg: {errorCode: Number} | undefined) => void)|undefined} */
    writerOnStopSending: undefined,
    /** @type {(() => void)|undefined} */
    drainWrites: undefined
  }
  /**
   * @param {{streamid?: bigint,
   * unidirectional: boolean,
   * incoming: boolean,
   * budget: number | undefined,
   * capsuleParser: ParserBase
   * sessionControl: StreamControlable
   * sessionFlowController: FlowController,
   * streamIdManager: StreamIdManager,
   * sendGroupId: bigint,
   * sendOrder: number,
   * }} args
   * */
  constructor({
    streamid,
    unidirectional,
    // eslint-disable-next-line no-unused-vars
    budget,
    incoming,
    capsuleParser,
    sessionControl,
    sessionFlowController,
    streamIdManager,
    sendGroupId,
    sendOrder
  }) {
    const inner = this.#inner
    inner.streamid = streamid
    inner.capsuleParser = capsuleParser
    if (typeof streamid !== 'undefined') {
      capsuleParser.setParserTarget(streamid, this.#parserTarget)
    }
    inner.sessionControl = sessionControl
    if (typeof sessionControl === 'undefined') {
      throw new Error('No sessionControl, you crazy person')
    }
    inner.unidirectional = unidirectional
    inner.incoming = incoming

    inner.flowController = new FlowController({
      tocontrol: this.#flowControlable,
      sendWindowOffset: unidirectional
        ? capsuleParser.initialStreamSendWindowOffsetUnidi
        : capsuleParser.initialStreamSendWindowOffsetBidi,
      receiveWindowOffset: capsuleParser.initialStreamReceiveWindowOffset,
      shouldAutoTuneReceiveWindow:
        capsuleParser.streamShouldAutoTuneReceiveWindow,
      receiveWindowSizeLimit: capsuleParser.streamReceiveWindowSizeLimit,
      sessionFlowController
    })
    // inner.budget = budget
    inner.sessionFlowController = sessionFlowController
    inner.streamIdManager = streamIdManager
    inner.sendGroupId = sendGroupId
    inner.sendOrder = sendOrder

    if (unidirectional) {
      if (incoming) {
        inner.outgoingClosed = true
      } else {
        inner.incomingClosed = true
      }
    }

    if (typeof streamid !== 'undefined') {
      this.#maySendInitialParameters()
      inner.readyProm.resolve()
    }
  }
  /**
   *
   * @param {bigint} streamid
   */
  [kSetStreamId](streamid) {
    const inner = this.#inner
    if (typeof inner.streamid !== 'undefined')
      throw new Error('Streamid is already set')
    inner.streamid = streamid
    inner.capsuleParser?.setParserTarget(streamid, this.#parserTarget)
    this.#maySendInitialParameters()
    inner.readyProm.resolve()
  }

  #maySendInitialParameters() {
    const inner = this.#inner
    // Note inside node.js this should be dropped
    let skip = false //skips the initial parameters at environment with settings
    if (typeof process !== 'undefined') {
      if (process.version) {
        const majorVersion = parseInt(
          process.version.split('.')[0].substring(1)
        )
        if (majorVersion >= 20) skip = true
      }
    }
    if (!skip || inner.capsuleParser?.initialParametersMandatory()) {
      inner.flowController?.sendWindowUpdate()
    }
  }

  get #parserTarget() {
    const inner = this.#inner
    if (inner.parserTarget) return inner.parserTarget

    const stream = this

    const processRead = function () {
      if (inner.readerWait && !inner.readerWaitTimeOut) {
        inner.readerWaitTimeOut = true
        setTimeout(handleReaderWake, 0, inner)
      }
    }

    /**
     *
     * @param {bigint|null} sessionid
     */
    const receiveSessionId = function (sessionid) {
      inner.onsessionid?.call(stream, sessionid)
    }

    /**
     * @param {Object} obj
     * @param {Uint8Array[]|undefined} obj.data
     * @param {Boolean} obj.fin
     */
    const recvData = function ({ data, fin }) {
      let datasize = 0
      if (data) {
        const newincomdata = ArrayPrototypeMap(
          data,
          (
            /** @type {Uint8Array|undefined} */ el,
            /** @type {number} */ ind,
            /** @type {Uint8Array[]} */ array
          ) => ({
            data: el,
            fin: fin && ind + 1 === array.length
          })
        )
        datasize = ArrayPrototypeReduce(
          data,
          (/** @type {number} */ acc, /** @type {Uint8Array} */ curVal) =>
            acc + TypedArrayPrototypeGetByteLength(curVal),
          0
        )
        ArrayPrototypePush(inner.incomdata, ...newincomdata)
      } else if (fin) {
        ArrayPrototypePush(inner.incomdata, { data: undefined, fin })
      }
      if (datasize > 0) {
        const checkstream =
          inner.flowController?.updateHighestReceivedOffset(datasize)
        const checksession =
          inner.sessionFlowController?.updateHighestReceivedOffset(datasize)
        if (checksession && checkstream) {
          // As the highest received offset has changed, check to see if this is a
          // violation of flow control.

          if (
            inner.flowController?.flowControlViolation() ||
            inner.sessionFlowController?.flowControlViolation()
          ) {
            stream.#flowControlable.closeConnection({
              code: 63 /* QUIC_FLOW_CONTROL_SENT_TOO_MUCH_DATA */,
              reason: 'Flow control violation after increasing offset'
            })

            return
          }
        }
      }
      if (inner.incomdata.length > 0) {
        if (!inner.stopReading) processRead()
      }
    }

    const drainWrites = function () {
      let finsend = false
      if (
        !inner.capsuleParser ||
        !inner.flowController ||
        !inner.sessionFlowController ||
        typeof inner.streamid === 'undefined'
      )
        return

      /**
       * @type {Uint8Array<ArrayBufferLike>[]}
       */
      const capsuleChunks = []
      let fin = false
      let windowSize
      let bytesToSend = 0n
      if (
        inner.flowController.sendWindowSize() <
        inner.sessionFlowController.sendWindowSize()
      ) {
        windowSize = inner.flowController.sendWindowSize()
      } else {
        windowSize = inner.sessionFlowController.sendWindowSize()
      }
      let outgoChunkSend = true
      while (
        inner.outgochunks.length > 0 &&
        (!inner.capsuleParser?.blocked ||
          inner.final ||
          !inner.capsuleParser?.shouldYieldStream(inner.streamid)) &&
        windowSize > 0n
      ) {
        const cur = ArrayPrototypeShift(inner.outgochunks)
        if (cur) {
          let payload = cur.buf
          if (typeof payload !== 'undefined') {
            let payl = payload
            if (TypedArrayPrototypeGetByteLength(payl) === 0 && !cur.fin) {
              throw new WebTransportError(
                'Trying to send zero length capsule without a fin'
              )
            }
            if (BigInt(TypedArrayPrototypeGetByteLength(payl)) > windowSize) {
              const len = Number(windowSize)
              // ok we have to split
              {
                const src = new Uint8Array(
                  TypedArrayPrototypeGetBuffer(payl),
                  TypedArrayPrototypeGetByteOffset(payl) + len,
                  TypedArrayPrototypeGetByteLength(payl) - len
                )
                const dest = new Uint8Array(payload.byteLength - len)
                TypedArrayPrototypeSet(dest, src)
                ArrayPrototypeUnshift(inner.outgochunks, {
                  fin: cur.fin,
                  buf: dest
                })
                outgoChunkSend = false // remaing part is send later
              }
              cur.fin = false
              cur.buf = payl = new Uint8Array(
                payload.buffer,
                payload.byteOffset,
                len
              )
            }
            const plength = BigInt(payl.byteLength)
            windowSize -= plength
            bytesToSend += plength
            ArrayPrototypePush(capsuleChunks, payl)
          }
          fin ||= !!cur?.fin
        }
      }

      if (fin || bytesToSend > 0n) {
        inner.capsuleParser.writeCapsule({
          type: fin ? ParserBase.WT_STREAM_WFIN : ParserBase.WT_STREAM_WOFIN,
          headerVints: [inner.streamid],
          payload: bytesToSend > 0n ? capsuleChunks : undefined
        })
      }
      finsend ||= fin

      if (bytesToSend > 0n) {
        inner.flowController.addBytesSent(bytesToSend)
        inner.sessionFlowController.addBytesSent(bytesToSend)
      }
      if (outgoChunkSend) {
        inner.drainWrites?.()
      }

      if (finsend) {
        stream.#closeOutgoing()
        return
      }

      if (
        inner.capsuleParser.blocked &&
        !inner.final &&
        inner.capsuleParser.shouldYieldStream(inner.streamid) &&
        inner.outgochunks.length > 0
      ) {
        inner.capsuleParser.scheduleDrainWriteStream(inner.streamid)
      }
      /*
    if (
      inner.final &&
      inner.outgochunks.length === 0 &&
      !inner.finalmessagesend
    ) {
      processnextTick(() => {
        inner.jsobj?.onStreamNetworkFinish({
          nettask: 'streamFinal'
        })
      })
      this.finalmessagesend = true
    }
    */
    }

    /**
     * @param {bigint} offset
     */
    const updateSendWindowOffset = function (offset) {
      return inner.flowController?.updateSendWindowOffset(offset)
    }

    /**
     * @param {'resetStream'|'stopSending'} type
     * @param {number} code
     * @param {bigint|undefined} reliableSize
     */
    // eslint-disable-next-line no-unused-vars
    const onStreamSignal = function (type, code, reliableSize) {
      // FIXME check for error in reliableSize
      switch (type) {
        case 'resetStream':
          stream.#closeIncoming(code)
          break
        case 'stopSending':
          stream.#closeOutgoing(code)
          break
      }
    }

    const onFin = function () {
      stream.#closeIncoming()
    }

    return (inner.parserTarget = {
      drainWrites,
      recvData,
      receiveSessionId,
      updateSendWindowOffset,
      onFin,
      onStreamSignal
    })
  }

  // old drain reads
  /*
    const inner = this.#inner
    if (!inner.jsobj) return
    let buffer
    let bufferoffset = 0
    while (
      inner.incomdata.length > 0 &&
      (!inner.stopReading || inner.drainReads)
    ) {
      if (!buffer) {
        const bytes = inner.incomdata.reduce(
          (prevVal, val) => prevVal + ((val && val.data?.byteLength) || 0),
          0
        )
        if (bytes > 0) {
          buffer = inner.jsobj.getReadBuffer({
            byteSize: inner.incomdata.reduce(
              (prevVal, val) => prevVal + ((val && val.data?.byteLength) || 0),
              0
            )
          })
          if (buffer) buffer.readBytes = 0
          bufferoffset = 0
        }
      }
      const cur = inner.incomdata.shift()
      if (cur?.data && cur.data.byteLength > 0 && buffer && buffer.buffer) {
        const len = Math.min(
          buffer.buffer.byteLength - bufferoffset,
          cur.data.byteLength
        )
        const srcview = new Uint8Array(
          cur.data.buffer,
          cur.data.byteOffset,
          len
        )
        const destview = new Uint8Array(buffer.buffer.buffer, bufferoffset, len)
        destview.set(srcview)
        bufferoffset += len
        // @ts-ignore
        buffer.readBytes += len
        buffer.drained = true
        if (cur.data.byteLength !== len) {
          buffer.drained = false
          inner.incomdata.unshift({
            data: new Uint8Array(
              cur.data.buffer,
              cur.data.byteOffset + len,
              cur.data.byteLength - len
            ),
            fin: cur.fin
          })
          buffer.fin = false // next round
        } else {
          buffer.fin ||= cur.fin
        }
        if (inner.incomdata.length > 0) buffer.drained = false
        if (
          bufferoffset === buffer.buffer.byteLength ||
          inner.incomdata.length === 0
        ) {
          inner.flowController?.addBytesConsumed(buffer.readBytes || 0)
          inner.sessionFlowController?.addBytesConsumed(buffer.readBytes || 0)
          const { stopReading } = inner.jsobj.commitReadBuffer(buffer)
          if (stopReading) this.stopReading_ = true
          buffer = undefined
          bufferoffset = 0
        }
        inner.recvBytes += len
      } else if (cur?.fin) {
        inner.jsobj.commitReadBuffer({ fin: true })
      }
    }
  }


  drainReads() {
    const inner = this.#inner
    inner.drainReads = true
    inner.stopReading = false
    this.processRead()
  }
*/

  /**
   * @param {number} [code]
   */
  #closeIncoming(code) {
    const inner = this.#inner
    inner.incomingClosed = true
    if (inner.outgoingClosed) this.#onClose()

    const stream = this
    if (typeof code !== 'undefined')
      processnextTick(() => {
        if (inner.writerOnStopSending)
          inner.writerOnStopSending({ errorCode: code })
        inner.onstopsending?.call(stream, code)
      })
  }

  /**
   * @param {number} [code]
   */
  #closeOutgoing(code) {
    const inner = this.#inner
    inner.outgoingClosed = true
    if (inner.incomingClosed) this.#onClose()

    const stream = this
    if (typeof code !== 'undefined')
      processnextTick(() => {
        // if ( inner.writerOnStopSending)
        //  inner.readerOnReset({ errorCode: code })
        inner.onreset?.call(stream, code)
      })
  }

  #onClose() {
    const inner = this.#inner
    if (inner.closed) return
    // ok, inform our session id manager
    if (typeof inner.streamid !== 'undefined') {
      inner.streamIdManager?.onStreamClosed(inner.streamid)
      // also remove from capsule parser
      inner.capsuleParser?.removeStream(inner.streamid)
    }
    inner.closed = true
  }

  /**
   *
   * @param {object} [args]
   * @param {number} [args.code]
   * @param {string} [args.reason]
   */
  // eslint-disable-next-line no-unused-vars
  destroy({ reason, code } = {}) {
    this.#closeIncoming(code)
    this.#closeOutgoing(code)
  }

  /**
   * @param {number|bigint} code
   */
  stopSending(code) {
    const inner = this.#inner
    inner.stopReading = true
    if (typeof inner.streamid !== 'undefined')
      inner.capsuleParser?.writeCapsule({
        type: ParserBase.WT_STOP_SENDING,
        headerVints: [inner.streamid, Number(code)],
        payload: undefined
      })
  }

  /**
   * @param {number|bigint} code
   */
  resetStream(code) {
    const inner = this.#inner
    this.#closeOutgoing()
    const reliableSize = inner.flowController?.bytesSent
    if (typeof inner.streamid !== 'undefined')
      inner.capsuleParser?.writeCapsule({
        type: ParserBase.WT_RESET_STREAM,
        headerVints: [inner.streamid, Number(code), reliableSize ?? 0n],
        payload: undefined
      })
  }

  /**
   *
   * @param {{sendOrder: number, sendGroupId: bigint}} args
   */
  updateSendOrderAndGroup({ sendOrder, sendGroupId }) {
    const inner = this.#inner
    if (!inner.capsuleParser || typeof inner.streamid === 'undefined') return
    inner.capsuleParser.streamUpdateSendOrderAndGroup(inner.streamid, {
      sendOrder,
      sendGroupId
    })
  }

  get #flowControlable() {
    const inner = this.#inner
    if (inner.flowControlable !== undefined) return inner.flowControlable

    /**
     * @param {bigint} windowOffset
     */
    function sendWindowUpdate(windowOffset) {
      if (!inner.capsuleParser || typeof inner.streamid === 'undefined') return
      log('sendwindow offset stream:', windowOffset)
      inner.capsuleParser.writeCapsule({
        type: ParserBase.WT_MAX_STREAM_DATA,
        headerVints: [inner.streamid, windowOffset],
        payload: undefined
      })
    }

    /**
     * @param {bigint} windowOffset
     */
    function sendBlocked(windowOffset) {
      if (!inner.capsuleParser || typeof inner.streamid === 'undefined') return
      inner.capsuleParser.writeCapsule({
        type: ParserBase.WT_STREAM_DATA_BLOCKED,
        headerVints: [inner.streamid, windowOffset],
        payload: undefined
      })
    }

    function connected() {
      return inner.sessionControl?.connected ?? false
    }

    /**
     * @param {{ code: number, reason: string }} arg
     */
    function closeConnection({ code, reason }) {
      if (inner.sessionControl)
        inner.sessionControl.closeConnection({ code, reason })
    }

    function smoothedRtt() {
      if (inner.sessionControl) return Number(inner.sessionControl.smoothedRtt)
      return 333
    }

    const flowControlable = {
      __proto__: null,
      sendWindowUpdate,
      sendBlocked,
      connected,
      closeConnection,
      smoothedRtt
    }

    return (inner.flowControlable = flowControlable)
  }

  // Copied from node.js and modified
  /**
   * Returns a Writer for pushing data to this stream incrementally.
   * Non-writable streams return an already-closed Writer.
   * @type {StreamWriter}
   */
  get writer() {
    const inner = this.#inner
    if (inner.writer !== undefined) return inner.writer

    const stream = this

    /**
     * @param {(() => void)} fn
     */
    function setDrainCallback(fn) {
      inner.drainWrites = fn
    }
    /**
     * @param {((arg: { errorCode: number; } | undefined) => void) | undefined} fn
     */
    function setStopSendingCallback(fn) {
      inner.writerOnStopSending = fn
    }
    function writeEnded() {
      return inner.final
    }
    function writeDesiredSize() {
      const ochunksize = inner.outgochunks.reduce(
        (accu, el) => accu + (el?.buf?.byteLength || 0),
        0
      )
      const streamSize = Number(inner.flowController?.sendWindowSize() ?? 0)
      const sessSize = Number(
        inner.sessionFlowController?.sendWindowSize() ?? 0
      )
      if (streamSize < sessSize) {
        return streamSize - ochunksize
      }
      return sessSize - ochunksize
    }
    /**
     * @param {Uint8Array<ArrayBufferLike>[]} chunks
     */
    function writeChunks(chunks) {
      const outgochunks = ArrayPrototypeMap(
        chunks,
        (/** @type {Uint8Array} */ buf) => ({
          buf,
          fin: false
        })
      )
      ArrayPrototypePush(inner.outgochunks, ...outgochunks)
      if (!inner.capsuleParser || typeof inner.streamid === 'undefined') return
      inner.capsuleParser.scheduler.Schedule(inner.streamid)
      inner.capsuleParser.scheduleDrainWrites()
      return true
    }

    /**
     * @param {{ errorCode: any; } | Error | undefined} error
     */
    function resetStream(error) {
      const code = error && 'errorCode' in error ? error.errorCode : 0

      stream.#closeOutgoing()
      if (inner.streamid)
        inner.capsuleParser?.writeCapsule({
          type: ParserBase.WT_RESET_STREAM,
          headerVints: [inner.streamid, code],
          payload: undefined
        })
      processnextTick(() => inner.onreset?.call(stream, code))
    }
    function endWrite() {
      inner.final = true
      ArrayPrototypePush(inner.outgochunks, { fin: true })
      if (!inner.capsuleParser || typeof inner.streamid === 'undefined') return
      inner.capsuleParser.scheduleDrainWriteStream(inner.streamid)
      inner.capsuleParser.scheduleDrainWrites()
    }

    function nonWritableStream() {
      return !inner.capsuleParser || inner.outgoingClosed
    }
    function initStreamingSource() {
      // no init as far as I know...
    }

    const writer = getWriter({
      setDrainCallback,
      setStopSendingCallback,
      writeDesiredSize,
      writeEnded,
      writeChunks,
      resetStream,
      endWrite,
      nonWritableStream,
      initStreamingSource
    })
    return (inner.writer = /** @type {StreamWriter} */ (writer))
  }

  // portions from node.js's QuicStream, see node.js license in backports dir
  /**
   * Returns an AsyncIterator that yields Uint8Array[] batches of
   * incoming data. Only one iterator can be obtained per stream.
   * Non-readable streams return an immediately-finished iterator.
   * @yields {Uint8Array[]}
   */
  async *[Symbol.asyncIterator]() {
    const inner = this.#inner
    if (inner.iteratorLocked) {
      throw new Error('Stream is already being read')
    }
    inner.stopReading = false
    inner.iteratorLocked = true
    if (
      inner.incomingClosed &&
      ((inner.unidirectional && !inner.incoming) ||
        inner.incomdata.length === 0)
    )
      return // probably unidirectional or already closed
    while (
      !inner.stopReading ||
      inner.drainReads ||
      inner.incomdata.length > 0
    ) {
      if (inner.incomdata.length > 0) {
        const deliverData = inner.incomdata
        inner.incomdata = []
        let fin = false
        const data = ArrayPrototypeFilter(
          ArrayPrototypeMap(
            deliverData,
            (
              /** @type {{ fin: boolean; data: Uint8Array|undefined; }} */ el
            ) => {
              fin ||= el.fin
              return el.data
            }
          ),
          (/** @type {Uint8Array|undefined} */ el) =>
            typeof el !== 'undefined' && el.byteLength > 0
        )
        const datalength = ArrayPrototypeReduce(
          data,
          (
            /** @type {number} */ curval,
            /** @type {Uint8Array|undefined} */ chunk
          ) =>
            curval +
            ((typeof chunk !== 'undefined' &&
              TypedArrayPrototypeGetByteLength(chunk)) ??
              0),
          0
        )
        if (datalength > 0) {
          yield data
          inner.flowController?.addBytesConsumed(datalength || 0)
          inner.sessionFlowController?.addBytesConsumed(datalength || 0)
        }
        if (fin) {
          return
        }
      }

      if (inner.drainReads) return // to be verified

      if (inner.incomdata.length === 0) {
        const wait = (inner.readerWait = PromiseWithResolvers())
        // wait for promise to fulfill
        await wait.promise
      }
    }
  }

  // callbacks setter and getters
  /** @type {OnStreamErrorCallback} */
  get onreset() {
    // @ts-ignore
    return this.#inner.onreset
  }

  set onreset(fn) {
    const inner = this.#inner
    if (fn === undefined) {
      inner.onreset = undefined
    } else {
      // validateFunction(fn, 'onreset')
      inner.onreset = FunctionPrototypeBind(fn, this)
    }
  }

  /** @type {OnSessionIdCallback} */
  get onsessionid() {
    // @ts-ignore
    return this.#inner.onsessionid
  }

  set onsessionid(fn) {
    const inner = this.#inner
    if (fn === undefined) {
      inner.onsessionid = undefined
    } else {
      // validateFunction(fn, 'onsessionid')
      inner.onsessionid = FunctionPrototypeBind(fn, this)
    }
  }

  /** @type {OnStreamErrorCallback} */
  get onstopsending() {
    // @ts-ignore
    return this.#inner.onstopsending
  }

  set onstopsending(fn) {
    const inner = this.#inner
    if (fn === undefined) {
      inner.onstopsending = undefined
    } else {
      // validateFunction(fn, 'onstopsending')
      inner.onstopsending = FunctionPrototypeBind(fn, this)
    }
  }

  get direction() {
    return this.#inner.unidirectional ? 'uni' : 'bidi'
  }

  get pending() {
    return typeof this.#inner.streamid === 'undefined'
  }

  get id() {
    return this.#inner.streamid
  }

  get ready() {
    return this.#inner.readyProm.promise
  }

  get sendGroupId() {
    return this.#inner.sendGroupId
  }

  get sendOrder() {
    return this.#inner.sendOrder
  }
}
