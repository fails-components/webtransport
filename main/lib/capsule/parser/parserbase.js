import { CapsuleWebTransportStream } from '../stream.js'
import { logger } from '../../utils.js'
import { PriorityScheduler } from '../quicheport/priorityscheduler.js'

import { primordials } from '../../nodebackports/primordials.cjs'

const {
  // @ts-ignore
  Map,
  // @ts-ignore
  MapPrototypeDelete,
  // @ts-ignore
  MapPrototypeGet,
  // @ts-ignore
  MapPrototypeSet,
  // @ts-ignore
  MapPrototypeForEach,
  // @ts-ignore
  PromisePrototypeThen,
  // @ts-ignore
  PromisePrototypeCatch
} = primordials

/**
 *
 * @typedef {import('../stream.js').CapsuleStreamHandler} CapsuleStreamHandler
 * @typedef {import('../session.js').CapsParserControlable} CapsParserControlable
 * @typedef {import('../session.js').CapsuleWebTransportSession} CapsuleWebTransportSession
 */
const pid = typeof process !== 'undefined' ? process.pid : 0
const log = logger(`webtransport:parserbase(${pid})`)

/**
 * @typedef {Object} ParserInit
 * @property {boolean} isclient
 * @property {CapsuleWebTransportSession} nativesession
 * @property {CapsParserControlable} sessionControlable
 * @property {number} initialStreamSendWindowOffsetBidi
 * @property {number} initialStreamSendWindowOffsetUnidi
 * @property {number} initialStreamReceiveWindowOffset
 * @property {boolean} streamShouldAutoTuneReceiveWindow
 * @property {number} streamReceiveWindowSizeLimit
 */

export class ParserBase {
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

  /**
   * @param {ParserInit} arg
   */
  constructor({
    nativesession,
    sessionControlable,
    isclient,
    initialStreamSendWindowOffsetBidi,
    initialStreamSendWindowOffsetUnidi,
    initialStreamReceiveWindowOffset,
    streamShouldAutoTuneReceiveWindow,
    streamReceiveWindowSizeLimit
  }) {
    this.session = nativesession
    this.sessionControlable = sessionControlable
    this.isclient = isclient
    /** @type {boolean} */
    this.blocked = false

    this.initialStreamSendWindowOffsetUnidi = initialStreamSendWindowOffsetUnidi
    this.initialStreamSendWindowOffsetBidi = initialStreamSendWindowOffsetBidi
    this.initialStreamReceiveWindowOffset = initialStreamReceiveWindowOffset
    this.streamShouldAutoTuneReceiveWindow = streamShouldAutoTuneReceiveWindow
    this.streamReceiveWindowSizeLimit = streamReceiveWindowSizeLimit

    /** @type {Map<bigint,CapsuleStreamHandler>} */
    this.wtstreams = new Map()

    this.scheduler = new PriorityScheduler()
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
      type: ParserBase.WT_CLOSE_SESSION,
      headerVints: [],
      payload: [payload],
      end: () => {
        this.closeHttp2Stream(code)
      }
    })
  }

  /**
   * @param {bigint} streamid
   * @param {{sendOrder: number,sendGroupId: bigint}} priority
   */
  newStream(streamid, priority) {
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
      capsuleParser: this,
      budget: unidirectional
        ? this.initialStreamSendWindowOffsetUnidi
        : this.initialStreamSendWindowOffsetBidi,
      sessionFlowController: this.sessionControlable.flowController,
      streamIdManager,
      sendGroupId: priority.sendGroupId,
      sendOrder: priority.sendOrder
    })
    return this.registerNewStream(stream, streamid, priority, incoming)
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
    const parsertarget = MapPrototypeGet(this.wtstreams, streamid)
    if (incoming) parsertarget?.receiveSessionId(null)
    return parsertarget
  }

  /**
   * @param {bigint} streamid
   * @param {CapsuleStreamHandler} parserTarget
   */
  setParserTarget(streamid, parserTarget) {
    MapPrototypeSet(this.wtstreams, streamid, parserTarget)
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
      (/** @type {Error} */ error) => log('Error in drainWrites', error)
    )
  }

  drainWrites() {
    if (!this.blocked) this.sessionControlable.drainWrites()
    while (!this.blocked) {
      const frontId = this.scheduler.PopFront()
      if (typeof frontId === 'undefined') break
      const stream = MapPrototypeGet(this.wtstreams, frontId)
      if (!stream) break
      stream.drainWrites()
    }
  }

  /**
   * @param {bigint|undefined} val
   */
  onMaxData(val) {
    if (
      typeof val !== 'undefined' &&
      this.sessionControlable.flowController.updateSendWindowOffset(val)
    ) {
      let pending = false
      MapPrototypeForEach(
        this.wtstreams,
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
  onMaxStreamData(streamid, offset) {
    const object = MapPrototypeGet(this.wtstreams, streamid)
    if (typeof object !== 'undefined' && typeof offset !== 'undefined') {
      if (object.updateSendWindowOffset(offset)) {
        this.scheduleDrainWriteStream(streamid)
        this.drainWrites()
      }
    }
  }

  /**
   * @param {bigint|undefined} maxOpenStreams
   */
  onMaxStreamUniDi(maxOpenStreams) {
    if (typeof maxOpenStreams === 'undefined') return
    this.sessionControlable.streamIdMngrUni.maybeAllowNewOutgoingStreams(
      maxOpenStreams
    )
    this.sessionControlable.trySendingUnidirectionalStreams()
  }

  /**
   * @param {bigint|undefined} maxOpenStreams
   */
  onMaxStreamBiDi(maxOpenStreams) {
    if (typeof maxOpenStreams === 'undefined') return
    this.sessionControlable.streamIdMngrBi.maybeAllowNewOutgoingStreams(
      maxOpenStreams
    )
    this.sessionControlable.trySendingBidirectionalStreams()
  }

  /**
   * @param {bigint|undefined} val
   */
  onDataBlocked(val) {
    log('Session received blocked frame ' + val)
    // this.session.flowController.reportBlocked(val)
  }

  /**
   * @param {bigint} streamid
   * @param {bigint} offset
   */
  onStreamDataBlocked(streamid, offset) {
    log('Stream ' + streamid + ' received blocked frame ' + offset)
    // const object = this.wtstreams.get(streamid)
    // if (object && offset) object.flowController.reportBlocked(offset)
  }

  /**
   * @param {bigint|undefined} maxstreams
   */
  onStreamsBlockedBidi(maxstreams) {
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
  onStreamsBlockedUnidi(maxstreams) {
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
  onCloseWebTransportSession({ code, reason }) {
    this.sessionControlable.receiveClose({
      code,
      reason
    })
    this.closeHttp2Stream(code) // is this necessary
  }

  onDrain() {
    this.sessionControlable.receivedGoaway()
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
    MapPrototypeDelete(this.wtstreams, streamid)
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
   * @param {number} code
   */
  // eslint-disable-next-line no-unused-vars
  closeHttp2Stream(code) {
    throw new Error('Implement closeHttp2Stream in derived Class')
  }
}
