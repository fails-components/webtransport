import { randomBytes } from 'node:crypto'
import { ParserBase } from '../parserbase.js'
import {
  advanceBufferToOffset,
  lengthVarInt,
  readVarInt,
  writeVarInt,
  writeUInt8,
  writeUint16BE,
  writeUint32BE,
  writeBigInt64BE,
  readUInt8,
  readUint32,
  advanceBuffer,
  getUint8ArrayfromBuffer,
  getUint8ArraysfromBuffer,
  advanceBufferBy,
  readUInt16BE,
  readString,
  detachReadBuffers
} from '../bufferHelper.js'
import { ParserBaseHttp2 } from '../parserbasehttp2.js'
import { logger } from '../../../utils.js'

import { primordials } from '../../../nodebackports/primordials.cjs'

const {
  // @ts-ignore
  ArrayPrototypePush,
  // @ts-ignore
  ArrayPrototypeReduce,
  // @ts-ignore
  BigInt,
  // @ts-ignore
  BigUint64Array,
  // @ts-ignore
  MapPrototypeGet,
  // @ts-ignore
  MathMin,
  // @ts-ignore
  Number,
  // @ts-ignore
  TypedArrayPrototypeGetByteOffset,
  // @ts-ignore
  TypedArrayPrototypeGetByteLength,
  // @ts-ignore
  Uint8Array
} = primordials

const log = logger(`webtransport:http2:node:websocketparser(${process?.pid})`)
/**
 * @typedef {import('node:http2').Http2Stream} Http2Stream
 */

/**
 * @param{{offset: Number, buffer: Uint8Array[], size: Number, curBuf: Number, curBufOffset: Number}} bs
 */
function readByte(bs) {
  const val = readUInt8(bs)
  advanceBuffer(bs)
  return val
}

/**
 * @param{{offset: Number, buffer: Uint8Array[], size: Number, curBuf: Number, curBufOffset: Number}} bs
 */
function readWord(bs) {
  let val = readUInt8(bs)
  advanceBuffer(bs)
  val = (val << 8) | readUInt8(bs)
  advanceBuffer(bs)
  return val
}

/**
 * @param{{offset: Number, buffer: Uint8Array[], size: Number, curBuf: Number, curBufOffset: Number}} bs
 * @param{{offset: Number, mask: Uint8Array}} ms
 */
export function readVarIntMasked(bs, ms) {
  let val = readUInt8(bs) ^ ms.mask[ms.offset % 4]
  advanceBuffer(bs)
  ms.offset++
  const prefix = val >>> 6
  const intlength = 1 << prefix

  if (bs.offset + intlength - 1 > bs.size) {
    return undefined
  }
  val = val & 0x3f
  for (let i = 0; i < intlength - 1; i++) {
    val = (val << 8) | (readUInt8(bs) ^ ms.mask[ms.offset % 4])
    advanceBuffer(bs)
    ms.offset++
  }
  return val
}

/**
 * @param{{offset: Number, buffer: Uint8Array[], size: Number, curBuf: Number, curBufOffset: Number}} bs
 */
function readQWord(bs) {
  let val = BigInt(readUInt8(bs))
  advanceBuffer(bs)
  val = (val << 8n) | BigInt(readUInt8(bs))
  advanceBuffer(bs)
  val = (val << 8n) | BigInt(readUInt8(bs))
  advanceBuffer(bs)
  val = (val << 8n) | BigInt(readUInt8(bs))
  advanceBuffer(bs)
  val = (val << 8n) | BigInt(readUInt8(bs))
  advanceBuffer(bs)
  val = (val << 8n) | BigInt(readUInt8(bs))
  advanceBuffer(bs)
  val = (val << 8n) | BigInt(readUInt8(bs))
  advanceBuffer(bs)
  val = (val << 8n) | BigInt(readUInt8(bs))
  advanceBuffer(bs)
  return val
}

/**
 * @param{{offset: Number, mask: Uint8Array}} ms
 * @param{Uint8Array} data
 * @param{number} offset
 * @param{number} length
 */
function applyMask(ms, data, offset, length) {
  // Note offset: includes the byteOffset into the buffer
  if (length > 24) {
    let run = 0
    // alignment preamble, inspired from ws bufferutil
    while (
      run < length &&
      (offset + run + TypedArrayPrototypeGetByteOffset(data)) % 8
    ) {
      data[run + offset] ^= ms.mask[(run + ms.offset) % 4]
      run++
    }
    // construct workmask
    const workmask = new Uint8Array(8)
    workmask[0] = ms.mask[(0 + run + ms.offset) % 4]
    workmask[1] = ms.mask[(1 + run + ms.offset) % 4]
    workmask[2] = ms.mask[(2 + run + ms.offset) % 4]
    workmask[3] = ms.mask[(3 + run + ms.offset) % 4]
    workmask[4] = ms.mask[(4 + run + ms.offset) % 4]
    workmask[5] = ms.mask[(5 + run + ms.offset) % 4]
    workmask[6] = ms.mask[(6 + run + ms.offset) % 4]
    workmask[7] = ms.mask[(7 + run + ms.offset) % 4]
    const data64 = new BigUint64Array(
      data.buffer,
      run + offset + data.byteOffset,
      Math.floor((length - run) / 8)
    )
    const workmask64 = new BigUint64Array(workmask.buffer)
    let run64 = 0
    while (run + 8 < length) {
      data64[run64] ^= workmask64[0]
      run += 8
      run64++
    }
    // alignment end
    while (run < length) {
      data[run + offset] ^= ms.mask[(run + ms.offset) % 4]
      run++
    }
  } else {
    const workmask = new Uint8Array(4)
    workmask[0] = ms.mask[(0 + ms.offset) % 4]
    workmask[1] = ms.mask[(1 + ms.offset) % 4]
    workmask[2] = ms.mask[(2 + ms.offset) % 4]
    workmask[3] = ms.mask[(3 + ms.offset) % 4]
    for (let run = 0 /* Math.round(length / 4) * 4 */; run < length; run++) {
      data[run + offset] ^= workmask[run % 4]
    }
  }
  ms.offset += length
}
/**
 * @param{{offset: Number, mask: Uint8Array}} ms
 * @param{{offset: Number, buffer: Uint8Array[], size: Number, curBuf: Number, curBufOffset: Number}} bs
 * @param{number} length
 */
function applyMaskBuffer(ms, bs, length) {
  let curBufOffset = bs.curBufOffset
  let curBuf = bs.curBuf
  let remainLen = length

  while (remainLen > 0) {
    let buf = bs.buffer[curBuf]
    let curbufsize = MathMin(
      TypedArrayPrototypeGetByteLength(buf) - curBufOffset,
      remainLen
    )
    applyMask(ms, buf, curBufOffset, curbufsize)
    curBufOffset = 0
    curBuf++
    remainLen -= curbufsize
  }
}

/**
 * @param{{offset: Number, buffer: Uint8Array[], size: Number, curBuf: Number, curBufOffset: Number}} bs
 */
function readMask(bs) {
  const val = new Uint8Array(4)
  val[0] = readUInt8(bs)
  advanceBuffer(bs)
  val[1] = readUInt8(bs)
  advanceBuffer(bs)
  val[2] = readUInt8(bs)
  advanceBuffer(bs)
  val[3] = readUInt8(bs)
  advanceBuffer(bs)
  return val
}

export class WebSocketParser extends ParserBaseHttp2 {
  static WS_CONTINUE = 0x0
  static WS_TEXT = 0x1
  static WS_BINARY = 0x2
  static WS_CLOSE = 0x8
  static WS_PING = 0x9
  static WS_PONG = 0xa
  /**
   * @param {import('../parserbasehttp2.js').ParserHttp2Init} stream
   */
  constructor({
    stream,
    nativesession,
    sessionControlable,
    isclient,
    initialStreamSendWindowOffsetUnidi,
    initialStreamSendWindowOffsetBidi,
    initialStreamReceiveWindowOffset,
    streamShouldAutoTuneReceiveWindow,
    streamReceiveWindowSizeLimit
  }) {
    super({
      stream,
      nativesession,
      sessionControlable,
      isclient,
      initialStreamSendWindowOffsetUnidi,
      initialStreamSendWindowOffsetBidi,
      initialStreamReceiveWindowOffset,
      streamShouldAutoTuneReceiveWindow,
      streamReceiveWindowSizeLimit
    })
    this.mode = 's' // frame start
    this.bufferstate = {
      /** @type {number} */
      offset: 0,
      /** @type {number} */
      size: 0,
      /** @type {Uint8Array[]} */
      buffer: [],
      /** @type {number} */
      curBuf: 0,
      /** @type {number} */
      curBufOffset: 0
    }
    /** @type {boolean|undefined} */
    this.rfin = undefined
    /** @type {Number|undefined} */
    this.rtype = undefined

    this.bidirectionalLimitsSet = false
    this.unidirectionalLimitsSet = false

    /**
     * @type {Uint8Array[]| undefined}
     */
    this.contframes = undefined
    this.remainlength = 0

    /** @type {number|undefined} */
    this.lastopcode = undefined
  }

  /**
   * @param {Uint8Array[]} data
   */
  parseData(data) {
    const bufferstate = this.bufferstate
    ArrayPrototypePush(bufferstate.buffer, ...data)
    bufferstate.size += ArrayPrototypeReduce(
      data,
      (/** @type {number} */ sum, /** @type {Uint8Array} */ chunk) =>
        sum + TypedArrayPrototypeGetByteLength(chunk),
      0
    )
    while (bufferstate.size - bufferstate.offset > 0) {
      switch (this.mode) {
        case 's':
          {
            const framestart = bufferstate.offset
            const frameCurBuf = bufferstate.curBuf
            const frameCurBufOffset = bufferstate.curBufOffset
            const frameSize = bufferstate.size
            // we are at frame start
            if (bufferstate.size < 2 + bufferstate.offset) {
              bufferstate.offset = framestart
              bufferstate.curBuf = frameCurBuf
              bufferstate.curBufOffset = frameCurBufOffset
              bufferstate.size = frameSize
              detachReadBuffers(bufferstate)
              return
            }
            let curbyte = readByte(bufferstate)
            const wsfin = !!((curbyte & 0x80) >>> 7)
            const rsv = (curbyte & 0x30) >>> 4
            if (rsv !== 0) {
              log('Rsv bits set, should not happen!')
            }
            const opcode = curbyte & 0x0f
            curbyte = readByte(bufferstate)
            const mask = (curbyte & 0x80) >>> 7
            const mlength = mask ? 4 : 0
            /** @type {Number|undefined} */
            let plength = curbyte & 0x7f
            if (plength === 126) {
              if (bufferstate.size < 2 + bufferstate.offset) {
                bufferstate.offset = framestart
                bufferstate.curBuf = frameCurBuf
                bufferstate.curBufOffset = frameCurBufOffset
                bufferstate.size = frameSize
                detachReadBuffers(bufferstate)
                return
              }
              plength = readWord(bufferstate)
            } else if (plength === 127) {
              if (bufferstate.size < 8 + bufferstate.offset) {
                bufferstate.offset = framestart
                bufferstate.curBuf = frameCurBuf
                bufferstate.curBufOffset = frameCurBufOffset
                bufferstate.size = frameSize
                detachReadBuffers(bufferstate)
                return
              }
              let longlength = readQWord(bufferstate)

              if (
                typeof longlength !== 'undefined' &&
                longlength <= BigInt(Number.MAX_SAFE_INTEGER)
              ) {
                plength = Number(longlength)
              } else {
                plength = undefined
              }
            }
            if (
              typeof plength === 'undefined' ||
              plength >
                Math.max(
                  16 * Number(this.sessionControlable.receiveWindowSize),
                  1000000
                )
            ) {
              // too long abort, could be an attack vector
              this.sessionControlable.closeConnection({
                code: 63, // QUIC_FLOW_CONTROL_SENT_TOO_MUCH_DATA, // probably the right one...
                reason: plength
                  ? 'Frame length too big :' + plength
                  : 'Frame length overflow'
              })
              return
            }
            if (bufferstate.size < mlength + bufferstate.offset) {
              bufferstate.offset = framestart
              bufferstate.curBuf = frameCurBuf
              bufferstate.curBufOffset = frameCurBufOffset
              bufferstate.size = frameSize
              detachReadBuffers(bufferstate)
              return
            }
            if (mask) {
              this.maskcontext = {
                mask: readMask(bufferstate),
                offset: 0
              }
            } else {
              this.maskcontext = undefined
            }
            if (!wsfin && opcode !== WebSocketParser.WS_CONTINUE) {
              this.lastopcode = opcode
              this.contframes = undefined // reset
            }
            const lastopcode = this.lastopcode // local copy
            if (wsfin) this.lastopcode = undefined
            if (
              opcode === WebSocketParser.WS_CLOSE ||
              opcode === WebSocketParser.WS_PING ||
              opcode === WebSocketParser.WS_PONG
            ) {
              const length = plength

              if (
                typeof length === 'undefined' ||
                length > 4 * Number(this.sessionControlable.receiveWindowSize)
              ) {
                // too long abort, could be an attack vector
                this.sessionControlable.closeConnection({
                  code: 63, // QUIC_FLOW_CONTROL_SENT_TOO_MUCH_DATA, // probably the right one...
                  reason: length
                    ? 'Frame length too big :' + length
                    : 'Frame length overflow'
                })
                return
              } else {
                if (bufferstate.size < length + bufferstate.offset) {
                  bufferstate.offset = framestart
                  bufferstate.curBuf = frameCurBuf
                  bufferstate.curBufOffset = frameCurBufOffset
                  bufferstate.size = frameSize
                  this.lastopcode = lastopcode
                  detachReadBuffers(bufferstate)
                  return
                }
              }
              switch (opcode) {
                case WebSocketParser.WS_CLOSE:
                  if (!this.closesend) {
                    if (this.maskcontext)
                      applyMaskBuffer(this.maskcontext, bufferstate, length)
                    this.sendCloseInt(
                      getUint8ArrayfromBuffer(bufferstate, length)
                    )
                    let code = 0
                    let error = 'Session websocket closed'
                    if (length > 2) {
                      const wbufferstate = { ...bufferstate } // working copy
                      code = readUInt16BE(wbufferstate)
                      const terror = readString(wbufferstate, length - 2)
                      let tokens = terror.split(':')
                      if (tokens.length > 1) {
                        code = parseInt(tokens[0])
                        tokens = tokens.slice(1)
                      }
                      error = tokens.join(':')
                    }
                    this.sessionControlable.receiveClose({
                      code,
                      reason: error
                    })
                  } else {
                    // just the answer
                  }
                  break
                case WebSocketParser.WS_PING:
                  if (this.maskcontext)
                    applyMaskBuffer(this.maskcontext, bufferstate, length)
                  this.sendPong(
                    getUint8ArrayfromBuffer(bufferstate, length) ||
                      new Uint8Array()
                  )
                  break
                default: // aka pong
              }
              advanceBufferBy(bufferstate, length)
            } else if (
              opcode === WebSocketParser.WS_BINARY ||
              (opcode === WebSocketParser.WS_CONTINUE &&
                lastopcode === WebSocketParser.WS_BINARY)
            ) {
              let typelength
              let type
              let continuep

              if (plength === 0) {
                log('warning empty data frame')
                // empty frame ?
                advanceBufferBy(bufferstate, plength)
                continue
              }

              if (opcode === WebSocketParser.WS_BINARY) {
                if (bufferstate.size < 2 + bufferstate.offset) {
                  bufferstate.offset = framestart
                  bufferstate.curBuf = frameCurBuf
                  bufferstate.curBufOffset = frameCurBufOffset
                  bufferstate.size = frameSize
                  this.lastopcode = lastopcode
                  detachReadBuffers(bufferstate)
                  return
                }
                continuep = false
                typelength = -bufferstate.offset
                // we are at capsule start
                if (this.maskcontext)
                  type = readVarIntMasked(bufferstate, this.maskcontext)
                else type = readVarInt(bufferstate)
                typelength += bufferstate.offset
                if (
                  typeof type === 'undefined' ||
                  bufferstate.size < 1 + bufferstate.offset
                ) {
                  bufferstate.offset = framestart
                  bufferstate.curBuf = frameCurBuf
                  bufferstate.curBufOffset = frameCurBufOffset
                  bufferstate.size = frameSize
                  this.lastopcode = lastopcode
                  detachReadBuffers(bufferstate)
                  return
                }
                this.curtype = type
              } else {
                // for the case of a continuation packet
                continuep = true
                typelength = 0
                type = this.curtype
              }
              const length = plength - typelength

              let checklength = length // we want to read most times the full capsule
              const offsetend = MathMin(
                bufferstate.offset + length,
                bufferstate.size
              )
              const offsetbegin = bufferstate.offset
              if (
                type === ParserBase.PADDING ||
                type === ParserBase.WT_STREAM_WOFIN ||
                type ===
                  ParserBase.WT_STREAM_WFIN /* || type === ParserBase.DATAGRAM */
              ) {
                checklength = MathMin(length, 64) // stream id + some Data
              }
              if (bufferstate.size < checklength + bufferstate.offset) {
                bufferstate.offset = framestart
                bufferstate.curBuf = frameCurBuf
                bufferstate.curBufOffset = frameCurBufOffset
                bufferstate.size = frameSize
                this.lastopcode = lastopcode
                detachReadBuffers(bufferstate)
                return
              }
              // all safeguards passed now apply the mask
              if (this.maskcontext)
                applyMaskBuffer(
                  this.maskcontext,
                  bufferstate,
                  offsetend - bufferstate.offset
                )
              let streamid
              let wbufferstate
              if (
                type !== ParserBase.WT_STREAM_WOFIN ||
                type !== ParserBase.WT_STREAM_WFIN
              ) {
                if (wsfin) {
                  wbufferstate = { ...bufferstate }
                  if (this.contframes) {
                    const newframes = getUint8ArraysfromBuffer(
                      bufferstate,
                      offsetend - bufferstate.offset
                    )
                    if (newframes)
                      ArrayPrototypePush(this.contframes, ...newframes)
                    // we need to concat all buffers super
                    const nsize = ArrayPrototypeReduce(
                      this.contframes,
                      (
                        /** @type {number} */ length,
                        /** @type {Uint8Array} */ val
                      ) => length + TypedArrayPrototypeGetByteLength(val),
                      0
                    )
                    wbufferstate = {
                      offset: 0,
                      size: nsize,
                      buffer: this.contframes, // Fix me
                      curBuf: 0,
                      curBufOffset: 0
                    }
                    this.contframes = undefined // reset
                  }
                } else {
                  if (!this.contframes)
                    /**
                     * @type {Uint8Array[]}
                     */
                    this.contframes = []
                  const newframes = getUint8ArraysfromBuffer(
                    bufferstate,
                    offsetend - bufferstate.offset
                  )
                  if (newframes)
                    ArrayPrototypePush(this.contframes, ...newframes)
                }
              }

              switch (type) {
                case ParserBase.PADDING:
                  // only padding do nothing
                  break
                case ParserBase.WT_RESET_STREAM:
                case ParserBase.WT_STOP_SENDING:
                  if (wbufferstate) {
                    const streamid = readVarInt(wbufferstate)
                    if (typeof streamid !== 'undefined') {
                      const stream = MapPrototypeGet(this.wtstreams, streamid)
                      const code = readVarInt(wbufferstate)
                      const reliableSize =
                        type === ParserBase.WT_RESET_STREAM
                          ? readVarInt(bufferstate)
                          : undefined
                      if (stream && typeof code !== 'undefined') {
                        stream.onStreamSignal(
                          type === ParserBase.WT_RESET_STREAM
                            ? 'resetStream'
                            : 'stopSending',
                          Number(code),
                          reliableSize
                        )
                      }
                    }
                  }
                  break
                case ParserBase.WT_STREAM_WOFIN:
                case ParserBase.WT_STREAM_WFIN:
                  if (!continuep) {
                    streamid = readVarInt(bufferstate)
                    this.cstreamid = streamid
                  } else {
                    streamid = this.cstreamid
                  }
                  if (typeof streamid !== 'undefined') {
                    let object = MapPrototypeGet(this.wtstreams, streamid)
                    if (!object) {
                      object = this.newStream(streamid, {
                        sendOrder: 0,
                        sendGroupId: 0n
                      })
                      if (!object) return // stream broken
                    }
                    // TODO submit data
                    if (offsetend - bufferstate.offset >= 0) {
                      const fin =
                        wsfin /* The WS packet might be broken into pieces */ &&
                        type === ParserBase.WT_STREAM_WFIN &&
                        bufferstate.size >= length + offsetbegin
                      if (fin || offsetend - bufferstate.offset > 0)
                        object.recvData({
                          data:
                            offsetend - bufferstate.offset > 0
                              ? getUint8ArraysfromBuffer(
                                  bufferstate,
                                  offsetend - bufferstate.offset
                                )
                              : undefined,
                          fin
                        })
                      if (fin) object.onFin()
                    }
                  }
                  break
                case ParserBase.WT_MAX_DATA:
                  this.onMaxData(readVarInt(bufferstate))
                  break
                case ParserBase.WT_MAX_STREAM_DATA:
                  {
                    const streamid = readVarInt(bufferstate)
                    const offset = readVarInt(bufferstate)
                    if (
                      typeof streamid !== 'undefined' &&
                      typeof offset !== 'undefined'
                    )
                      this.onMaxStreamData(streamid, offset)
                  }
                  break
                case ParserBase.WT_MAX_STREAMS_BIDI:
                  this.onMaxStreamBiDi(readVarInt(bufferstate))
                  break
                case ParserBase.WT_MAX_STREAMS_UNIDI:
                  this.onMaxStreamUniDi(readVarInt(bufferstate))
                  break
                case ParserBase.WT_DATA_BLOCKED:
                  this.onDataBlocked(readVarInt(bufferstate))
                  break
                case ParserBase.WT_STREAM_DATA_BLOCKED:
                  {
                    const streamid = readVarInt(bufferstate)
                    const offset = readVarInt(bufferstate)
                    if (
                      typeof streamid !== 'undefined' &&
                      typeof offset !== 'undefined'
                    )
                      this.onStreamDataBlocked(streamid, offset)
                  }
                  break
                case ParserBase.WT_STREAMS_BLOCKED_UNIDI:
                  this.onStreamsBlockedUnidi(readVarInt(bufferstate))
                  break
                case ParserBase.WT_STREAMS_BLOCKED_BIDI:
                  this.onStreamsBlockedBidi(readVarInt(bufferstate))
                  break
                case ParserBase.WT_CLOSE_SESSION:
                  {
                    const code = readUint32(bufferstate) || 0
                    const decoder = new TextDecoder()
                    const reason =
                      offsetend - bufferstate.offset > 0
                        ? decoder.decode(
                            getUint8ArrayfromBuffer(
                              bufferstate,
                              offsetend - bufferstate.offset
                            )
                          )
                        : ''
                    this.onCloseWebTransportSession({ code, reason })
                  }
                  break
                case ParserBase.WT_DRAIN_SESSION:
                  this.onDrain()
                  break
                case ParserBase.DATAGRAM:
                  if (wbufferstate) {
                    this.sessionControlable.receiveDatagram(
                      getUint8ArrayfromBuffer(
                        wbufferstate,
                        offsetend - wbufferstate.offset
                      ) || new Uint8Array(0)
                    )
                  }
                  break
                default:
                // do nothing
              }

              if (bufferstate.size < length + offsetbegin) {
                this.remainlength = length + offsetbegin - bufferstate.size
                this.mode = 'c'
                if (typeof streamid !== 'undefined') {
                  this.rstreamid = streamid
                  this.rfin = type === ParserBase.WT_STREAM_WFIN && wsfin
                }
              }
              advanceBufferToOffset(bufferstate, offsetend)
            } else {
              const length = plength
              if (bufferstate.offset + length > bufferstate.size) {
                this.mode = 'c'
                this.rstreamid = undefined
                this.remainlength =
                  bufferstate.offset + length - bufferstate.size
                advanceBufferToOffset(bufferstate, bufferstate.size)
              } else {
                advanceBufferBy(bufferstate, length)
              }
            }
          }
          break
        case 'c':
          {
            const clength = MathMin(
              bufferstate.size - bufferstate.offset,
              this.remainlength
            )
            if (typeof this.rstreamid !== 'undefined') {
              // not in j mode
              // TODO submitData
              const object = MapPrototypeGet(this.wtstreams, this.rstreamid)
              const fin = !!this.rfin && this.remainlength === clength
              if (object) {
                if (this.maskcontext)
                  applyMaskBuffer(this.maskcontext, bufferstate, clength)
                // TODO submit data
                object.recvData({
                  data: getUint8ArraysfromBuffer(bufferstate, clength),
                  fin
                })
                if (fin) object.onFin()
              }
            }

            this.remainlength = this.remainlength - clength
            advanceBufferBy(bufferstate, clength)
            if (this.remainlength === 0) {
              this.maskcontext = undefined
              this.mode = 's'
              delete this.rfin
              delete this.rstreamid
            }
          }
          break
      }
    }
    detachReadBuffers(bufferstate)
  }

  /**
   * @param{{code: Number, reason: string}}arg
   */
  sendClose({ code, reason }) {
    super.sendClose({ code, reason })
    this.sendCloseInt()
  }

  /**
   * @param {Uint8Array} [payload]
   */
  sendCloseInt(payload) {
    this.writeWSFrame({ opcode: WebSocketParser.WS_CLOSE, payload })
    this.closesend = true
  }

  /**
   * @param {Uint8Array} payload
   */
  sendPong(payload) {
    this.writeWSFrame({ opcode: WebSocketParser.WS_PONG, payload })
  }

  /**
   * @param{{type: Number, headerVints: Array<Number|bigint>, payload: Uint8Array[]|undefined, end?: () => void}} bs
   */
  writeCapsule({ type, headerVints, payload, end }) {
    let plength = 0
    for (const ind in headerVints) plength += lengthVarInt(headerVints[ind])
    plength += lengthVarInt(type)
    let headlength = plength + 2
    let mask = 0
    if (this.isclient) {
      headlength += 4
      mask = 1
    }
    if (payload)
      plength += ArrayPrototypeReduce(
        payload,
        (/** @type {number} */ val, /** @type {Uint8Array} */ ele) =>
          val + TypedArrayPrototypeGetByteLength(ele),
        0
      )
    if (plength > 0xffff) {
      headlength += 8
    } else if (plength > 125) {
      headlength += 2
    }

    const cdata = new Uint8Array(headlength)
    const bufferstate = {
      offset: 0,
      size: cdata.length,
      buffer: [cdata],
      curBuf: 0,
      curBufOffset: 0
    }
    const maskstate = this.writeHeader(bufferstate, {
      opcode: WebSocketParser.WS_BINARY,
      plength,
      mask
    })
    const beginmask = bufferstate.offset

    writeVarInt(bufferstate, type)

    for (const ind in headerVints) writeVarInt(bufferstate, headerVints[ind])
    const endmask = bufferstate.offset
    if (maskstate) {
      applyMaskBuffer(maskstate, bufferstate, endmask - beginmask)
      if (payload) {
        for (const plchunk of payload) {
          applyMask(maskstate, plchunk, 0, plchunk.byteLength)
        }
      }
    }
    let blocked = false
    if (payload) {
      blocked = !this.stream.write(cdata)
      for (const plchunk of payload) {
        blocked = !this.stream.write(plchunk, end) || blocked
      }
    } else {
      blocked = !this.stream.write(cdata, end)
    }
    // do something if blocked
    if (blocked) this.blocked = true
    return blocked
  }

  /**
   * @param{{offset: Number, buffer: Uint8Array[], size: Number, curBuf: Number, curBufOffset: Number}} bs
   * @param {{ opcode: number; plength: number; mask: number; }} args
   */
  writeHeader(bs, { opcode, plength, mask }) {
    writeUInt8(bs, 0x80 | (opcode & 0x0f))
    advanceBuffer(bs)
    let splength = plength
    if (plength > 0xffff) {
      splength = 127
    } else if (plength > 125) {
      splength = 126
    }

    writeUInt8(bs, (mask && 0x80) | (splength & 0x7f))
    advanceBuffer(bs)
    if (plength > 0xffff) {
      writeBigInt64BE(bs, BigInt(plength))
    } else if (plength > 125) {
      writeUint16BE(bs, plength)
    }
    let maskstate
    if (mask) {
      maskstate = { offset: 0, mask: randomBytes(4) }
      writeUint32BE(bs, maskstate.mask.readUInt32BE(0))
    }
    return maskstate
  }

  /**
   * @param {{ opcode: number; payload: Uint8Array|undefined; }} args
   */
  writeWSFrame({ opcode, payload }) {
    const plength = payload?.byteLength || 0
    let headlength = 2
    let mask = 0
    if (this.isclient) {
      headlength += 4
      mask = 1
    }
    if (plength > 0xffff) {
      headlength += 8
    } else if (plength > 125) {
      headlength += 2
    }
    const cdata = new Uint8Array(headlength)
    const bufferstate = {
      offset: 0,
      size: cdata.length,
      buffer: [cdata],
      curBuf: 0,
      curBufOffset: 0
    }
    const maskstate = this.writeHeader(bufferstate, { opcode, plength, mask })

    if (bufferstate.offset !== headlength)
      throw new Error('Headlength does not match pos')

    let blocked = !this.stream.write(cdata)
    if (maskstate && payload)
      applyMask(maskstate, payload, 0, payload.byteLength)
    if (payload) blocked = !this.stream.write(payload) || blocked
    // do something if blocked
    if (blocked) this.blocked = true
    return blocked
  }

  /**
   * @param {number} code
   */
  // eslint-disable-next-line no-unused-vars
  closeHttp2Stream(code) {
    const stream = this.stream
    if (stream.close) {
      stream.setTimeout(1000, () =>
        stream.close(0x00 /* aka NGHTTP2_NO_ERROR */)
      )
    } else if (stream.end) stream.end()
    else throw new Error('http2:session not close method')
  }

  initialParametersMandatory() {
    return true
  }
}
