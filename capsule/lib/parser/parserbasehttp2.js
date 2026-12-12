'use strict';
const { ParserBase } = require('./parserbase.js');

/**
 * @typedef {import('node:http2').Http2Stream} Http2Stream
 * @typedef {import('node:net').Socket} Socket
 */
/**
 * @typedef {{ stream: Http2Stream|Socket }} ParserHttp2Init
 */

class ParserBaseHttp2 extends ParserBase {
  /**
   * @param {ParserHttp2Init} stream
   */
  constructor({ stream }) {
    super();
    this.stream = stream;

    this.stream.on('readable', () => {
      let data;
      while ((data = this.stream.read()) !== null) {
        this.parseData([data]);
      }
    });

    this.stream.on('end', () => {
      // readable end
    });

    this.stream.on(
      'error',
      /**
       * @param {Error} error
       */ (error) => {
        // readable error
        this.capsSink?.receiveClose(
          // @ts-ignore
          this.stream.rstCode ?? 0,
          error.toString(),
        );
      },
    );

    this.stream.on('drain', () => {
      // Writable, can write more data
      this.blocked = false;
      this.capsSink?.drainWrites();
    });

    this.stream.on('close', () => {
      // writable close
      // @ts-ignore
      this.capsSink?.receiveClose(this.stream.rstCode ?? 0, '');
    });
  }

  /**
   * Smoothed round-trip time estimate in milliseconds.
   * @returns {number}
   */
  get smoothedRtt() {
    // @ts-ignore
    return this.stream.session?.WTrtt || 25;
  }
}

exports.ParserBaseHttp2 = ParserBaseHttp2;
