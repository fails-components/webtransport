'use strict'
const { WebTransportCapsules } = require('./webtransportcapsules.js')

/**
 *
 * @typedef {import('../stream.js').CapsuleStreamHandler} CapsuleStreamHandler
 * @typedef {import('../session.js').CapsParserControlable} CapsParserControlable
 * @typedef {import('../session.js').CapsuleWebTransportSession} CapsuleWebTransportSession
 * @typedef {import('./webtransportcapsules.js').CapsuleSink} CapsuleSink
 */

/**
 * @typedef {{}} ParserBaseInit
 */

class ParserBase {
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

exports.ParserBase = ParserBase
