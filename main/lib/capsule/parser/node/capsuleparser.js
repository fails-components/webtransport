import { ParserBaseHttp2 } from '../parserbasehttp2.js'
import {
  lengthVarInt,
  readVarInt,
  writeVarInt,
  advanceBufferToOffset,
  getUint8ArraysfromBuffer,
  advanceBufferBy,
  detachReadBuffers
} from '../bufferHelper.js'

import { primordials } from '../../../nodebackports/index.js'

const {
  // @ts-ignore
  ArrayPrototypePush,
  // @ts-ignore
  MathMin,
  // @ts-ignore
  Number,
  // @ts-ignore
  TypedArrayPrototypeGetByteLength,
  // @ts-ignore
  Uint8Array
} = primordials

export class Http2CapsuleParser extends ParserBaseHttp2 {
  /**
   * @param {import('../parserbasehttp2.js').ParserHttp2Init} stream
   */
  constructor({
    stream,
    nativesession,
    sessionControlable,
    isclient,
    initialStreamSendWindowOffsetBidi,
    initialStreamSendWindowOffsetUnidi,
    initialStreamReceiveWindowOffset,
    streamShouldAutoTuneReceiveWindow,
    streamReceiveWindowSizeLimit
  }) {
    super({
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
    this.mode = 's' // capsule start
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
    this.remainlength = 0
  }

  /**
   * @param {Uint8Array[]} data
   */
  parseData(data) {
    const bufferstate = this.bufferstate
    ArrayPrototypePush(bufferstate.buffer, ...data)
    bufferstate.size += data.reduce(
      (sum, chunk) => sum + TypedArrayPrototypeGetByteLength(chunk),
      0
    )

    while (bufferstate.size - bufferstate.offset > 0) {
      switch (this.mode) {
        case 's':
          {
            const capsulestart = bufferstate.offset
            const capsuleCurBuf = bufferstate.curBuf
            const capsuleCurBufOffset = bufferstate.curBufOffset
            const capsuleSize = bufferstate.size
            // we are at capsule start
            if (bufferstate.size < 2 + bufferstate.offset) {
              bufferstate.offset = capsulestart
              bufferstate.curBuf = capsuleCurBuf
              bufferstate.curBufOffset = capsuleCurBufOffset
              bufferstate.size = capsuleSize
              detachReadBuffers(bufferstate)
              return
            }
            const rtype = readVarInt(bufferstate)
            if (
              typeof rtype === 'undefined' ||
              bufferstate.size < 1 + bufferstate.offset
            ) {
              bufferstate.offset = capsulestart
              bufferstate.curBuf = capsuleCurBuf
              bufferstate.curBufOffset = capsuleCurBufOffset
              bufferstate.size = capsuleSize
              detachReadBuffers(bufferstate)
              return
            }
            const type = Number(rtype)
            const rlength = readVarInt(bufferstate)
            if (typeof rlength === 'undefined') {
              bufferstate.offset = capsulestart
              bufferstate.curBuf = capsuleCurBuf
              bufferstate.curBufOffset = capsuleCurBufOffset
              bufferstate.size = capsuleSize
              detachReadBuffers(bufferstate)
              return
            }
            const length = Number(rlength)
            let checklength = length // we want to read most times the full capsule
            const offsetend = MathMin(
              bufferstate.offset + length,
              bufferstate.size
            )
            const offsetbegin = bufferstate.offset
            if (!this.nonfragmentedType(type)) {
              checklength = MathMin(length, 64) // stream id + some Data
            }
            if (
              checklength >
                4 * Number(this.sessionControlable.receiveWindowSize) ||
              length > 8 * Number(this.sessionControlable.receiveWindowSize)
            ) {
              // too long abort, could be an attack vector
              this.sessionControlable.closeConnection({
                code: 63, // QUIC_FLOW_CONTROL_SENT_TOO_MUCH_DATA, // probably the right one...
                reason: 'Frame length too big :' + length
              })
              return
            }
            if (bufferstate.size < checklength + bufferstate.offset) {
              bufferstate.offset = capsulestart
              bufferstate.curBuf = capsuleCurBuf
              bufferstate.curBufOffset = capsuleCurBufOffset
              bufferstate.size = capsuleSize
              detachReadBuffers(bufferstate)
              return
            }
            const capsuleEnd = bufferstate.size >= length + offsetbegin
            const buffer = getUint8ArraysfromBuffer(
              bufferstate,
              Math.min(bufferstate.size - bufferstate.offset, length)
            )

            this.parseCapsule(type, buffer, true, capsuleEnd)
            this.curtype = type

            if (bufferstate.size < length + offsetbegin) {
              this.remainlength = length + offsetbegin - bufferstate.size
              this.mode = 'c'
            }
            advanceBufferToOffset(bufferstate, offsetend)
          }
          break
        case 'c':
          {
            const clength = MathMin(
              bufferstate.size - bufferstate.offset,
              this.remainlength
            )
            const buffer = getUint8ArraysfromBuffer(bufferstate, clength)

            this.parseCapsule(
              this.curtype,
              buffer,
              false,
              !!this.rfin && this.remainlength === clength
            )

            this.remainlength = this.remainlength - clength
            advanceBufferBy(bufferstate, clength)
            if (this.remainlength === 0) {
              this.mode = 's'
              delete this.rfin
            }
          }
          break
      }
    }
    detachReadBuffers(bufferstate)
  }

  /**
   * @param{{type: Number, headerVints: Array<Number>, payload: Uint8Array[]|undefined, end?: () => void}} bs
   */
  writeCapsule({ type, headerVints, payload, end }) {
    let length = 0
    for (const ind in headerVints) length += lengthVarInt(headerVints[ind])
    let headlength = length
    if (payload)
      length += payload.reduce(
        (val, ele) => val + TypedArrayPrototypeGetByteLength(ele),
        0
      )
    headlength += lengthVarInt(length) + lengthVarInt(type)
    const cdata = new Uint8Array(headlength)
    const bufferstate = {
      offset: 0,
      size: cdata.length,
      buffer: [cdata],
      curBuf: 0,
      curBufOffset: 0
    }
    writeVarInt(bufferstate, type)
    writeVarInt(bufferstate, length)
    for (const ind in headerVints) writeVarInt(bufferstate, headerVints[ind])
    if (!this.stream) return
    // note it might be illegal to split the write
    if (!end) {
      let blocked = !this.stream.write(cdata)
      if (payload)
        for (const plchunk of payload) {
          blocked = !this.stream.write(plchunk) || blocked
        }
      // do something if blocked
      if (blocked) this.blocked = true
      return blocked
    } else {
      if (!payload) this.stream.end(cdata, end)
      else {
        this.stream.write(cdata)
        for (let i = 0; i < payload.length; i++) {
          const plchunk = payload[i]
          if (i !== payload.length - 1) {
            this.stream.write(plchunk)
          } else {
            this.stream.end(plchunk, end)
          }
        }
      }
    }
  }

  /**
   * @param {number} code
   */
  closeHttp2Stream(code) {
    // @ts-ignore
    if (this.stream.close) this.stream.close(code)
    this.stream.destroy()
  }

  initialParametersMandatory() {
    return false
  }
}
