import { CapsuleWebTransportStream } from '../stream.js'
import { debug } from '../debug.js'
import { PriorityScheduler } from '../quicheport/priorityscheduler.js'
import {
  readVarInt,
  readUint32,
  getUint8ArrayfromBuffer,
  getUint8ArraysfromBuffer
} from './bufferHelper.js'

import { primordials } from '../../nodebackports/index.js'
import { kSetCapsules } from '../session.js'

const {
  // @ts-ignore
  TypedArrayPrototypeGetByteLength,
  // @ts-ignore
  ArrayPrototypeReduce,
  // @ts-ignore
  PromisePrototypeThen,
  // @ts-ignore
  PromisePrototypeCatch,
  // @ts-ignore
  SafeMap
} = primordials

/**
 *
 * @typedef {import('../stream.js').CapsuleStreamHandler} CapsuleStreamHandler
 * @typedef {import('../session.js').CapsParserControlable} CapsParserControlable
 * @typedef {import('../session.js').CapsuleWebTransportSession} CapsuleWebTransportSession
 */

/**
 * @typedef {Object} CapsuleSink
 * @property {(type: number, buffer: Uint8Array[]|undefined, startcapsule: boolean, endcapsule: boolean) => void} parseCapsule
 * @property {(type: number) => boolean} nonfragmentedType
 * @property {(name: string, length: number|undefined) => boolean} checkLengthSanity
 * @property {(code: number, reason: string) => void} receiveClose
 * @property {() => void} drainWrites
 *
 */

/**
 * @typedef {{}} ParserBaseInit
 */

export class ParserBase {
  constructor(/* options */) {
    /** @type  {CapsuleSink|undefined}  */
    this.capsSink = undefined
    /** @type {boolean} */
    this.blocked = false
  }

  /**
   * @param {CapsuleSink} capsuleSink
   */
  setCapsuleSink(capsuleSink) {
    this.capsSink = capsuleSink
  }

  /**
   * @abstract
   * @param {Uint8Array[]} data
   */
  // eslint-disable-next-line no-unused-vars
  parseData(data) {
    throw new Error('Implement parseData in derived Class')
  }

  /**
   * @abstract
   * @param{{type: Number, headerVints: Array<Number|bigint>, payload: Uint8Array[]|undefined, end?: () => void}} bs
   */
  // eslint-disable-next-line no-unused-vars
  writeCapsule({ type, headerVints, payload, end }) {
    throw new Error('Implement writeCapsule in derived Class')
  }

  /**
   * @abstract
   * @return{boolean}
   */
  initialParametersMandatory() {
    throw new Error('Implement initialParametersMandatory in derived Class')
  }

  /**
   * @param{{code: Number, reason: string}}arg
   */
  sendClose({ code, reason }) {
    const encoder = new TextEncoder()
    const payload = encoder.encode('AAAA' + reason)
    payload[0] = (code >> 24) & 0xff
    payload[1] = (code >> 16) & 0xff
    payload[2] = (code >> 8) & 0xff
    payload[3] = code & 0xff
    this.writeCapsule({
      type: WebTransportCapsules.WT_CLOSE_SESSION,
      headerVints: [],
      payload: [payload],
      end: () => {
        this.closeStream(code)
      }
    })
  }

  /**
   * @param {number} code
   */
  // eslint-disable-next-line no-unused-vars
  closeStream(code) {
    throw new Error('Implement closeHttp2Stream in derived Class')
  }
}

/**
 * @typedef {Object} WebTransportCapsulesInit
 * @property {boolean} isclient
 * @property {CapsuleWebTransportSession} nativesession
 * @property {CapsParserControlable} sessionControlable
 * @property {ParserBase} capsuleParser
 * @property {bigint} initialStreamSendWindowOffsetBidi
 * @property {bigint} initialStreamSendWindowOffsetUnidi
 * @property {bigint} initialStreamReceiveWindowOffset
 * @property {boolean} streamShouldAutoTuneReceiveWindow
 * @property {bigint} streamReceiveWindowSizeLimit
 */

export class WebTransportCapsules {
  static PADDING = 0x190b4d38
  static WT_RESET_STREAM = 0x190b4d39
  static WT_STOP_SENDING = 0x190b4d3a
  static WT_STREAM_WOFIN = 0x190b4d3b
  static WT_STREAM_WFIN = 0x190b4d3c
  static WT_MAX_DATA = 0x190b4d3d
  static WT_MAX_STREAM_DATA = 0x190b4d3e
  static WT_MAX_STREAMS_BIDI = 0x190b4d3f
  static WT_MAX_STREAMS_UNIDI = 0x190b4d40
  static WT_DATA_BLOCKED = 0x190b4d41
  static WT_STREAM_DATA_BLOCKED = 0x190b4d42
  static WT_STREAMS_BLOCKED_UNIDI = 0x190b4d43
  static WT_STREAMS_BLOCKED_BIDI = 0x190b4d44
  static WT_CLOSE_SESSION = 0x2843
  static WT_DRAIN_SESSION = 0x78ae
  static DATAGRAM = 0x00

  #inner = {
    /** @type {CapsuleSink|undefined} */
    capsuleSink: undefined
  }

  /**
   * @param {WebTransportCapsulesInit} arg
   */
  constructor({
    nativesession,
    sessionControlable,
    capsuleParser,
    isclient,
    initialStreamSendWindowOffsetBidi,
    initialStreamSendWindowOffsetUnidi,
    initialStreamReceiveWindowOffset,
    streamShouldAutoTuneReceiveWindow,
    streamReceiveWindowSizeLimit
  }) {
    this.session = nativesession
    nativesession[kSetCapsules](this)
    this.sessionControlable = sessionControlable
    this.capsuleParser = capsuleParser
    this.isclient = isclient

    /** @type {bigint} */
    this.initialStreamSendWindowOffsetUnidi = initialStreamSendWindowOffsetUnidi
    /** @type {bigint} */
    this.initialStreamSendWindowOffsetBidi = initialStreamSendWindowOffsetBidi
    /** @type {bigint} */
    this.initialStreamReceiveWindowOffset = initialStreamReceiveWindowOffset
    /** @type {boolean} */
    this.streamShouldAutoTuneReceiveWindow = streamShouldAutoTuneReceiveWindow
    /** @type {bigint} */
    this.streamReceiveWindowSizeLimit = streamReceiveWindowSizeLimit

    /** @type {Map<bigint,CapsuleStreamHandler>} */
    this.wtstreams = new SafeMap()

    this.scheduler = new PriorityScheduler()
  }

  /**
   * @param {CapsuleWebTransportStream} stream
   * @param {bigint} streamid
   * @param {{sendOrder: number,sendGroupId: bigint}} priority
   * @param {boolean} incoming
   */
  registerNewStream(stream, streamid, priority, incoming) {
    this.scheduler.Register(streamid, priority)
    this.sessionControlable.receiveNewStream(stream)
    const parsertarget = this.wtstreams.get(streamid)
    if (incoming) parsertarget?.receiveSessionId(null)
    return parsertarget
  }

  /**
   * @param {bigint} streamid
   * @param {CapsuleStreamHandler} parserTarget
   */
  setParserTarget(streamid, parserTarget) {
    this.wtstreams.set(streamid, parserTarget)
  }

  scheduleDrainWrites() {
    if (this._scheduledDrainWriteCall) return
    const prom = Promise.resolve()
    this._scheduledDrainWriteCall = prom
    PromisePrototypeCatch(
      PromisePrototypeThen(prom, () => {
        delete this._scheduledDrainWriteCall
        this.drainWrites()
      }),
      (/** @type {Error} */ error) => debug('Error in drainWrites', error)
    )
  }

  drainWrites() {
    if (!this.sessionControlable.blocked) this.sessionControlable.drainWrites()
    while (!this.sessionControlable.blocked) {
      const frontId = this.scheduler.PopFront()
      if (typeof frontId === 'undefined') break
      const stream = this.wtstreams.get(frontId)
      if (!stream) break
      stream.drainWrites()
    }
  }

  /**
   *
   * @param {bigint} streamid
   */
  shouldYieldStream(streamid) {
    return this.scheduler.ShouldYield(streamid)
  }

  /**
   *
   * @param {bigint} streamid
   */
  scheduleDrainWriteStream(streamid) {
    this.scheduler.Schedule(streamid)
  }

  /**
   *
   * @param {bigint} streamid
   */
  removeStream(streamid) {
    this.scheduler.Unregister(streamid)
    this.wtstreams.delete(streamid)
  }

  /**
   *
   * @param {bigint} streamid
   * @param {{sendOrder: number, sendGroupId: bigint}} arg2
   */
  streamUpdateSendOrderAndGroup(streamid, { sendOrder, sendGroupId }) {
    this.scheduler.UpdateSendGroup(streamid, sendGroupId)
    this.scheduler.UpdateSendOrder(streamid, sendOrder)
  }

  /**
   * @param {bigint|undefined} val
   */
  #onMaxData(val) {
    if (
      typeof val !== 'undefined' &&
      this.sessionControlable.flowController.updateSendWindowOffset(val)
    ) {
      let pending = false
      this.wtstreams.forEach(
        (
          /** @type {CapsuleStreamHandler} */ stream,
          /** @type {bigint} */ streamid
        ) => {
          pending = true
          this.scheduleDrainWriteStream(streamid)
        }
      )
      if (pending) this.drainWrites()
    }
  }

  /**
   * @param {bigint} streamid
   * @param {bigint} offset
   */
  #onMaxStreamData(streamid, offset) {
    const object = this.wtstreams.get(streamid)
    if (object && typeof offset !== 'undefined') {
      if (object.updateSendWindowOffset(offset)) {
        this.scheduleDrainWriteStream(streamid)
        this.drainWrites()
      }
    }
  }

  /**
   * @param {bigint|undefined} maxOpenStreams
   */
  #onMaxStreamUniDi(maxOpenStreams) {
    if (typeof maxOpenStreams === 'undefined') return
    this.sessionControlable.streamIdMngrUni.maybeAllowNewOutgoingStreams(
      maxOpenStreams
    )
    this.sessionControlable.trySendingUnidirectionalStreams()
  }

  /**
   * @param {bigint|undefined} maxOpenStreams
   */
  #onMaxStreamBiDi(maxOpenStreams) {
    if (typeof maxOpenStreams === 'undefined') return
    this.sessionControlable.streamIdMngrBi.maybeAllowNewOutgoingStreams(
      maxOpenStreams
    )
    this.sessionControlable.trySendingBidirectionalStreams()
  }

  /**
   * @param {bigint|undefined} val
   */
  #onDataBlocked(val) {
    debug('Session received blocked frame ' + val)
    // this.session.flowController.reportBlocked(val)
  }

  /**
   * @param {bigint} streamid
   * @param {bigint} offset
   */
  #onStreamDataBlocked(streamid, offset) {
    debug('Stream ' + streamid + ' received blocked frame ' + offset)
    // const object = this.wtstreams.get(streamid)
    // if (object && offset) object.flowController.reportBlocked(offset)
  }

  /**
   * @param {bigint|undefined} maxstreams
   */
  #onStreamsBlockedBidi(maxstreams) {
    if (typeof maxstreams === 'undefined') return
    const ret =
      this.sessionControlable.streamIdMngrBi.onStreamsBlockedFrame(maxstreams)
    if (ret.error) {
      this.sessionControlable.closeConnection({
        code: 105, // QUIC_STREAMS_BLOCKED_DATA , // probably the right one...
        reason: ret.error
      })
    }
  }

  /**
   * @param {bigint|undefined} maxstreams
   */
  #onStreamsBlockedUnidi(maxstreams) {
    if (typeof maxstreams === 'undefined') return
    const ret =
      this.sessionControlable.streamIdMngrUni.onStreamsBlockedFrame(maxstreams)
    if (ret.error) {
      this.sessionControlable.closeConnection({
        code: 105, // QUIC_STREAMS_BLOCKED_DATA , // probably the right one...
        reason: ret.error
      })
    }
  }

  /**
   * @param {{code:  number, reason: string}} opts
   */
  #onCloseWebTransportSession({ code, reason }) {
    this.sessionControlable.receiveClose({
      code,
      reason
    })
    this.capsuleParser.closeStream(code) // is this necessary
  }

  #onDrain() {
    this.sessionControlable.receivedGoaway()
  }

  get capsuleSink() {
    const inner = this.#inner
    if (inner.capsuleSink) return inner.capsuleSink

    const caps = this

    /**
     * @param {number} type
     * @param {Uint8Array[]|undefined} buffer Part of the buffer accessible to the capsule
     * @param {boolean} startcapsule the start of wbufferstate is the start of the capsule
     * @param {boolean} endcapsule if not true, more calls will complete the capsule
     */
    const parseCapsule = function (type, buffer, startcapsule, endcapsule) {
      let streamid
      const nsize =
        typeof buffer !== 'undefined'
          ? ArrayPrototypeReduce(
              buffer,
              (/** @type {number} */ length, /** @type {Uint8Array} */ val) =>
                length + TypedArrayPrototypeGetByteLength(val),
              0
            )
          : 0
      const wbufferstate =
        typeof buffer !== 'undefined'
          ? {
              buffer,
              size: nsize,
              offset: 0,
              curBuf: 0,
              curBufOffset: 0
            }
          : undefined
      switch (type) {
        case WebTransportCapsules.PADDING:
          // only padding do nothing
          break
        case WebTransportCapsules.WT_RESET_STREAM:
        case WebTransportCapsules.WT_STOP_SENDING:
          {
            if (
              !endcapsule ||
              !startcapsule ||
              typeof wbufferstate === 'undefined'
            )
              return
            const streamid = readVarInt(wbufferstate)
            if (typeof streamid !== 'undefined') {
              const stream = caps.wtstreams.get(streamid)
              const code = readVarInt(wbufferstate)
              const reliableSize =
                type === WebTransportCapsules.WT_RESET_STREAM
                  ? readVarInt(wbufferstate)
                  : undefined
              if (stream && typeof code !== 'undefined') {
                stream.onStreamSignal(
                  type === WebTransportCapsules.WT_RESET_STREAM
                    ? 'resetStream'
                    : 'stopSending',
                  Number(code),
                  reliableSize
                )
              }
            }
          }
          break
        case WebTransportCapsules.WT_STREAM_WOFIN:
        case WebTransportCapsules.WT_STREAM_WFIN:
          if (typeof wbufferstate === 'undefined') return
          if (startcapsule) {
            streamid = readVarInt(wbufferstate)
            this.cstreamid = streamid
          } else {
            streamid = this.cstreamid
          }
          if (typeof streamid !== 'undefined') {
            let object = caps.wtstreams.get(streamid)
            if (!object) {
              object = caps.#newStream(streamid, {
                sendOrder: 0,
                sendGroupId: 0n
              })
              if (!object) return // stream broken
            }
            // TODO submit data
            if (wbufferstate.size - wbufferstate.offset >= 0) {
              const fin =
                endcapsule /* The WS packet might be broken into pieces */ &&
                type === WebTransportCapsules.WT_STREAM_WFIN
              /*  would mean: wbufferstate.size >= length + offsetbegin */
              if (fin || wbufferstate.size - wbufferstate.offset > 0)
                object.recvData({
                  data:
                    wbufferstate.size - wbufferstate.offset > 0
                      ? getUint8ArraysfromBuffer(
                          wbufferstate,
                          wbufferstate.size - wbufferstate.offset
                        )
                      : undefined,
                  fin
                })
              if (fin) object.onFin()
            }
            if (endcapsule) {
              this.cstreamid = undefined
            }
          }
          break
        case WebTransportCapsules.WT_MAX_DATA:
          if (
            !endcapsule ||
            !startcapsule ||
            typeof wbufferstate === 'undefined'
          )
            return
          caps.#onMaxData(readVarInt(wbufferstate))
          break
        case WebTransportCapsules.WT_MAX_STREAM_DATA:
          {
            if (
              !endcapsule ||
              !startcapsule ||
              typeof wbufferstate === 'undefined'
            )
              return
            const streamid = readVarInt(wbufferstate)
            const offset = readVarInt(wbufferstate)
            if (
              typeof streamid !== 'undefined' &&
              typeof offset !== 'undefined'
            )
              caps.#onMaxStreamData(streamid, offset)
          }
          break
        case WebTransportCapsules.WT_MAX_STREAMS_BIDI:
          if (
            !endcapsule ||
            !startcapsule ||
            typeof wbufferstate === 'undefined'
          )
            return
          caps.#onMaxStreamBiDi(readVarInt(wbufferstate))
          break
        case WebTransportCapsules.WT_MAX_STREAMS_UNIDI:
          if (
            !endcapsule ||
            !startcapsule ||
            typeof wbufferstate === 'undefined'
          )
            return
          caps.#onMaxStreamUniDi(readVarInt(wbufferstate))
          break
        case WebTransportCapsules.WT_DATA_BLOCKED:
          if (
            !endcapsule ||
            !startcapsule ||
            typeof wbufferstate === 'undefined'
          )
            return
          caps.#onDataBlocked(readVarInt(wbufferstate))
          break
        case WebTransportCapsules.WT_STREAM_DATA_BLOCKED:
          {
            if (
              !endcapsule ||
              !startcapsule ||
              typeof wbufferstate === 'undefined'
            )
              return
            const streamid = readVarInt(wbufferstate)
            const offset = readVarInt(wbufferstate)
            if (
              typeof streamid !== 'undefined' &&
              typeof offset !== 'undefined'
            )
              caps.#onStreamDataBlocked(streamid, offset)
          }
          break
        case WebTransportCapsules.WT_STREAMS_BLOCKED_UNIDI:
          if (
            !endcapsule ||
            !startcapsule ||
            typeof wbufferstate === 'undefined'
          )
            return
          caps.#onStreamsBlockedUnidi(readVarInt(wbufferstate))
          break
        case WebTransportCapsules.WT_STREAMS_BLOCKED_BIDI:
          if (
            !endcapsule ||
            !startcapsule ||
            typeof wbufferstate === 'undefined'
          )
            return
          caps.#onStreamsBlockedBidi(readVarInt(wbufferstate))
          break
        case WebTransportCapsules.WT_CLOSE_SESSION:
          {
            if (
              !endcapsule ||
              !startcapsule ||
              typeof wbufferstate === 'undefined'
            )
              return
            const code = readUint32(wbufferstate) || 0
            const decoder = new TextDecoder()
            const reason =
              wbufferstate.size - wbufferstate.offset > 0
                ? decoder.decode(
                    getUint8ArrayfromBuffer(
                      wbufferstate,
                      wbufferstate.size - wbufferstate.offset
                    )
                  )
                : ''
            caps.#onCloseWebTransportSession({ code, reason })
          }
          break
        case WebTransportCapsules.WT_DRAIN_SESSION:
          if (!endcapsule || !startcapsule) return
          caps.#onDrain()
          break
        case WebTransportCapsules.DATAGRAM:
          if (!endcapsule || !startcapsule) return
          caps.sessionControlable.receiveDatagram(
            (typeof wbufferstate !== 'undefined' &&
              getUint8ArrayfromBuffer(
                wbufferstate,
                wbufferstate.size - wbufferstate.offset
              )) ||
              new Uint8Array(0)
          )

          break
        default:
        // do nothing
      }
    }

    /**
     * @param {number} type
     */
    const nonfragmentedType = function (type) {
      return (
        type === WebTransportCapsules.DATAGRAM ||
        type === WebTransportCapsules.WT_MAX_STREAM_DATA ||
        type === WebTransportCapsules.WT_MAX_DATA ||
        type === WebTransportCapsules.WT_RESET_STREAM ||
        type === WebTransportCapsules.WT_STOP_SENDING ||
        type === WebTransportCapsules.WT_MAX_STREAMS_BIDI ||
        type === WebTransportCapsules.WT_MAX_STREAMS_UNIDI ||
        type === WebTransportCapsules.WT_STREAM_DATA_BLOCKED ||
        type === WebTransportCapsules.WT_DATA_BLOCKED ||
        type === WebTransportCapsules.WT_STREAMS_BLOCKED_BIDI ||
        type === WebTransportCapsules.WT_STREAMS_BLOCKED_UNIDI ||
        type === WebTransportCapsules.WT_DRAIN_SESSION ||
        type === WebTransportCapsules.WT_CLOSE_SESSION
      )
    }

    /**
     * @param {string} name
     * @param {number|undefined} length
     */
    const checkLengthSanity = function (name, length) {
      if (
        typeof length === 'undefined' ||
        length > 4 * Number(caps.sessionControlable.receiveWindowSize)
      ) {
        caps.sessionControlable.closeConnection({
          code: 63, // QUIC_FLOW_CONTROL_SENT_TOO_MUCH_DATA, // probably the right one...
          reason: name + ' length too big :' + length
        })
        return false
      }
      return true
    }

    /**
     *
     * @param {number} code
     * @param {string} reason
     */
    const receiveClose = function (code, reason) {
      caps.sessionControlable.receiveClose({
        // @ts-ignore
        code,
        reason
      })
    }

    const drainWrites = function () {
      caps.drainWrites()
    }

    const capsuleSink = {
      checkLengthSanity,
      drainWrites,
      parseCapsule,
      nonfragmentedType,
      receiveClose
    }
    inner.capsuleSink = capsuleSink
    return capsuleSink
  }

  /**
   * @param {bigint} streamid
   * @param {{sendOrder: number,sendGroupId: bigint}} priority
   */
  #newStream(streamid, priority) {
    const incoming = this.isclient ? !!(streamid & 0x1n) : !(streamid & 0x1n)
    const streamIdManager =
      streamid & 0x2n
        ? this.sessionControlable.streamIdMngrUni
        : this.sessionControlable.streamIdMngrBi
    if (incoming) {
      // only check incoming streams
      const res = streamIdManager.maybeIncreaseLargestPeerStreamId(streamid)
      if (typeof res === 'object' && 'error' in res) {
        // ok someone overstayed its welcome
        this.sessionControlable.closeConnection({
          code: 20, // QUIC_STREAM_STREAM_CREATION_ERROR , // probably the right one...
          reason: res.error
        })

        return undefined
      }
    }
    const unidirectional = !!(streamid & 0x2n)
    const stream = new CapsuleWebTransportStream({
      streamid,
      unidirectional,
      incoming,
      sessionControl: this.sessionControlable.streamSessionControl,
      capsuleParser: this.capsuleParser,
      wtCapsules: this,
      budget: Number(
        unidirectional
          ? this.initialStreamSendWindowOffsetUnidi
          : this.initialStreamSendWindowOffsetBidi
      ),
      sessionFlowController: this.sessionControlable.flowController,
      streamIdManager,
      sendGroupId: priority.sendGroupId,
      sendOrder: priority.sendOrder
    })
    return this.registerNewStream(stream, streamid, priority, incoming)
  }
}
