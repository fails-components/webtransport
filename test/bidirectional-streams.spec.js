import { getReaderValue } from './fixtures/reader-value.js'
import { expect } from './fixtures/chai.js'
import { readStream } from './fixtures/read-stream.js'
import { writeStream } from './fixtures/write-stream.js'
import { readCertHash } from './fixtures/read-cert-hash.js'
import WebTransport from './fixtures/webtransport.js'
import { quicheLoaded } from './fixtures/quiche.js'
import { WebTransportError } from '../main/lib/common/error.js'
import * as ui8 from 'uint8arrays'
import {
  KNOWN_BYTES,
  KNOWN_BYTES_LENGTH,
  KNOWN_BYTES_LONG,
  KNOWN_BYTES_LONG_LENGTH
} from './fixtures/known-bytes.js'

/**
 * @template T
 * @typedef {import('../lib/types').Deferred<T>} Deferred<T>
 */
describe('bidirectional streams', function () {
  let forceReliable = false
  if (process.env.USE_HTTP2 === 'true') forceReliable = true
  let nodenativequic = false
  if (process.env.USE_HTTP3_NODE_NATIVE === 'true') nodenativequic = true
  const forceCapsules = process.env.USE_HTTP3_CAPSULE === 'true'
  const browser = process.env.BROWSER
  const isPonyfill = process.env.USE_PONYFILL === 'true'
  const isOurImpl = !browser || isPonyfill
  /** @type {import('../lib/dom').WebTransport | undefined} */
  let client

  const wtOptions = {
    serverCertificateHashes: [
      {
        algorithm: 'sha-256',
        value: readCertHash(process.env.CERT_HASH)
      }
    ],
    // @ts-ignore
    forceReliable,
    nodenativequic,
    forceCapsules
  }
  if (process.env.NO_CERT_HASHES === 'true')
    // @ts-ignore
    delete wtOptions.serverCertificateHashes

  const addDelay =
    (process.env.USE_POLYFILL === 'true' && browser === 'firefox') ||
    (process.env.USE_HTTP2 === 'true' && process.platform === 'win32')

  // @ts-ignore
  beforeEach(async () => {
    if (
      process.env.USE_HTTP2 !== 'true' &&
      process.env.USE_PONYFILL !== 'true' &&
      process.env.USE_POLYFILL !== 'true'
    ) {
      await quicheLoaded
    }
  })

  // @ts-ignore
  afterEach(async () => {
    if (client != null) {
      client.close()
      client = undefined
    }
  })

  it('sends and receives data over an outgoing bidirectional stream', async () => {
    // client context - connects to the server, opens a bidi stream, sends some data and reads the response
    client = new WebTransport(
      `${process.env.SERVER_URL}/bidirectional_client_initiated_echo`,
      wtOptions
    )
    await client.ready

    const stream = await client.createBidirectionalStream()
    await writeStream(stream.writable, KNOWN_BYTES)

    const output = await readStream(stream.readable, KNOWN_BYTES_LENGTH)
    expect(ui8.concat(KNOWN_BYTES)).to.deep.equal(
      ui8.concat(output),
      'Did not receive the same bytes we sent'
    )
  })

  it('sends and receives data over an outgoing bidirectional stream including a zero length chunk', async () => {
    // client context - connects to the server, opens a bidi stream, sends some data and reads the response
    client = new WebTransport(
      `${process.env.SERVER_URL}/bidirectional_client_initiated_echo`,
      wtOptions
    )
    await client.ready

    const stream = await client.createBidirectionalStream()
    await writeStream(stream.writable, [new Uint8Array(), ...KNOWN_BYTES])

    const output = await readStream(stream.readable, KNOWN_BYTES_LENGTH)
    expect(ui8.concat(KNOWN_BYTES)).to.deep.equal(
      ui8.concat(output),
      'Did not receive the same bytes we sent'
    )
  })

  it('sends and receives data over an outgoing bidirectional stream with big buffers', async function () {
    this.timeout(5000)
    // client context - connects to the server, opens a bidi stream, sends some data and reads the response
    client = new WebTransport(
      `${process.env.SERVER_URL}/bidirectional_client_initiated_echo`,
      wtOptions
    )
    await client.ready

    const stream = await client.createBidirectionalStream()
    const [, output] = await Promise.all([
      writeStream(stream.writable, KNOWN_BYTES_LONG),
      readStream(stream.readable, KNOWN_BYTES_LONG_LENGTH)
    ])
    const send = ui8.concat(KNOWN_BYTES_LONG)
    const received = ui8.concat(output)
    let failure = 0
    for (let i = 0; i < Math.max(send.byteLength, received.byteLength); i++) {
      if (send[i] !== received[i] && failure < 100) {
        console.log('d: ', i, ' ,', send[i], ', ', received[i])
        failure++
      }
    }

    expect(ui8.concat(KNOWN_BYTES_LONG)).to.deep.equal(
      ui8.concat(output),
      'Did not receive the same bytes we sent'
    )
  })

  it('sends and receives concurrently data over an outgoing bidirectional stream with big buffers', async function () {
    if (addDelay) this.timeout(12000)
    const CHUNKS = 1024
    const CHUNK_LENGTH = 1024
    // client context - connects to the server, opens a bidi stream, sends some data and reads the response
    client = new WebTransport(
      `${process.env.SERVER_URL}/bidirectional_client_initiated_echo`,
      wtOptions
    )
    await client.ready

    const stream = await client.createBidirectionalStream()
    // count how many bytes have been received
    let received = 0

    // test taken from https://github.com/achingbrain/webtransport-echo-server
    // by achingbrain
    // write and read data simultaneously
    await Promise.all([
      // write data
      (async function writeData() {
        const writer = await stream.writable.getWriter()
        for (let i = 0; i < CHUNKS; i++) {
          await writer.ready

          const buf = Uint8Array.from(new Array(CHUNK_LENGTH).fill(0))
          writer.write(buf).catch((error) => {
            console.log('error from writing', error)
          })
        }

        await writer.close()
      })(),

      // read data
      (async function readData() {
        const reader = await stream.readable.getReader()
        while (true) {
          const result = await reader.read()

          if (result.done) {
            return
          }

          received += result.value.byteLength
          if (received === 1024 * 1024) break
        }
      })()
    ])

    expect(received).to.equal(CHUNKS * CHUNK_LENGTH)
  })

  it('sends and receives data over an incoming bidirectional stream', async () => {
    // client context - waits for the server to open a bidi stream then pipes it back to them
    client = new WebTransport(
      `${process.env.SERVER_URL}/bidirectional_server_initiated_echo`,
      wtOptions
    )
    await client.ready

    const bidiStream = await getReaderValue(client.incomingBidirectionalStreams)

    // redirect input to output
    try {
      await bidiStream.readable.pipeTo(bidiStream.writable)
    } catch (error) {
      console.log('Pipe to error (ignore)', error) // Actually all you can get is, that the fin is catched
    }

    // the remote will close the session
    const result = await client.closed

    // should receive the default close info
    expect(result).to.have.property('reason', '')
    expect(result).to.have.property('closeCode', 0)
  })

  it('sends and receives data over an incoming bidirectional stream with zero length send', async () => {
    // client context - waits for the server to open a bidi stream then pipes it back to them
    client = new WebTransport(
      `${process.env.SERVER_URL}/bidirectional_server_initiated_echo_with_zero_send`,
      wtOptions
    )
    await client.ready

    const bidiStream = await getReaderValue(client.incomingBidirectionalStreams)

    // redirect input to output
    try {
      await bidiStream.readable.pipeTo(bidiStream.writable)
    } catch (error) {
      console.log('Pipe to error (ignore)', error) // Actually all you can get is, that the fin is catched
    }

    // the remote will close the session
    const result = await client.closed

    // should receive the default close info
    expect(result).to.have.property('reason', '')
    expect(result).to.have.property('closeCode', 0)
  })

  it('receives data from server and checks receiving stream fin', async () => {
    // client context - waits for the server to open a bidi stream then pipes it back to them
    client = new WebTransport(
      `${process.env.SERVER_URL}/bidirectional_server_fin_send`,
      wtOptions
    )
    await client.ready

    const bidiStream = await getReaderValue(client.incomingBidirectionalStreams)
    const reader = bidiStream.readable.getReader()

    while (true) {
      const res = await reader.read()
      if (res.done) {
        break
      }
    }
  })

  if (isOurImpl) {
    it('returns numeric stats without timestamp from readable and writable getStats()', async () => {
      client = new WebTransport(
        `${process.env.SERVER_URL}/bidirectional_client_initiated_echo`,
        wtOptions
      )
      await client.ready

      const stream = await client.createBidirectionalStream()
      const writer = stream.writable.getWriter()
      for (const chunk of KNOWN_BYTES) {
        await writer.write(chunk)
      }
      const output = await readStream(stream.readable, KNOWN_BYTES_LENGTH)
      expect(ui8.concat(output)).to.deep.equal(ui8.concat(KNOWN_BYTES))

      // Native browser WebTransport is excluded by isOurImpl since stream
      // stats support varies by browser version; within our implementation,
      // QuicStream and capsules expose transport-level stats while http3quiche does not.
      const hasStreamStats =
        forceReliable || forceCapsules || nodenativequic || isPonyfill

      const rStats = await stream.readable.getStats()
      if (hasStreamStats) {
        expect(rStats.bytesReceived).to.be.at.least(KNOWN_BYTES_LENGTH)
      } else {
        expect(rStats.bytesReceived).to.be.a('number').and.at.least(0)
      }
      expect(rStats.bytesRead).to.equal(KNOWN_BYTES_LENGTH)
      expect(rStats).to.not.have.property('timestamp')

      const wStats = await stream.writable.getStats()
      expect(wStats.bytesWritten).to.equal(KNOWN_BYTES_LENGTH)
      if (hasStreamStats) {
        expect(wStats.bytesSent).to.be.at.least(KNOWN_BYTES_LENGTH)
      } else {
        expect(wStats.bytesSent).to.be.a('number').and.at.least(0)
      }
      expect(wStats.bytesAcknowledged).to.be.a('number').and.at.least(0)
      expect(wStats).to.not.have.property('timestamp')

      // Write additional bytes without reading them so writable != readable
      // and transport-level bytesReceived advances ahead of bytesRead
      const extra1 = new Uint8Array([1, 2, 3, 4, 5])
      const extra2 = new Uint8Array([6, 7, 8, 9, 10, 11, 12, 13, 14, 15])
      await writer.write(extra1)
      if (hasStreamStats) {
        await new Promise((resolve) => setTimeout(resolve, 30))
      }
      await writer.write(extra2)
      await writer.close()
      if (hasStreamStats) {
        await new Promise((resolve) => setTimeout(resolve, 50))
      }

      const totalWritten =
        KNOWN_BYTES_LENGTH + extra1.byteLength + extra2.byteLength
      const rStats2 = await stream.readable.getStats()
      const wStats2 = await stream.writable.getStats()
      expect(wStats2.bytesWritten).to.equal(totalWritten)
      expect(rStats2.bytesRead).to.be.below(wStats2.bytesWritten)
      if (hasStreamStats) {
        expect(rStats2.bytesReceived).to.be.at.least(totalWritten)
        expect(rStats2.bytesReceived).to.be.greaterThan(rStats2.bytesRead)
      }
    })

    it('tracks bytesWritten in sendGroup.getStats()', async () => {
      client = new WebTransport(
        `${process.env.SERVER_URL}/bidirectional_client_initiated_echo`,
        wtOptions
      )
      await client.ready

      const sendGroup = client.createSendGroup()
      const stream = await client.createBidirectionalStream({ sendGroup })
      await writeStream(stream.writable, KNOWN_BYTES)
      const output = await readStream(stream.readable, KNOWN_BYTES_LENGTH)
      expect(ui8.concat(output)).to.deep.equal(ui8.concat(KNOWN_BYTES))

      const sgStats = await sendGroup.getStats()
      expect(sgStats.bytesWritten).to.equal(KNOWN_BYTES_LENGTH)
      expect(sgStats.bytesSent).to.be.a('number').and.at.least(0)
      expect(sgStats.bytesAcknowledged).to.be.a('number').and.at.least(0)
      expect(sgStats).to.not.have.property('timestamp')
    })

    it('accepts optional WebTransportError and undefined in abort() and cancel()', async () => {
      client = new WebTransport(
        `${process.env.SERVER_URL}/bidirectional_client_initiated_echo`,
        wtOptions
      )
      await client.ready

      const stream1 = await client.createBidirectionalStream()
      await stream1.writable.abort()
      await stream1.readable.cancel()

      const stream2 = await client.createBidirectionalStream()
      await stream2.writable.abort(undefined)
      await stream2.readable.cancel(undefined)

      const stream3 = await client.createBidirectionalStream()
      await stream3.writable.abort(
        new WebTransportError('abort reason', { streamErrorCode: 123 })
      )
      await stream3.readable.cancel(
        new WebTransportError('cancel reason', {
          streamErrorCode: 4294967295
        })
      )

      const stream4 = await client.createBidirectionalStream()
      await stream4.writable.abort(
        new WebTransportError('clamped high', {
          streamErrorCode: 9999999999
        })
      )
      await stream4.readable.cancel(
        new WebTransportError('clamped low', { streamErrorCode: -10 })
      )
    })

    it('accepts ArrayBuffer, Int16Array, DataView, and Uint8Array in writable.write()', async () => {
      client = new WebTransport(
        `${process.env.SERVER_URL}/bidirectional_client_initiated_echo`,
        wtOptions
      )
      await client.ready

      const stream = await client.createBidirectionalStream()
      const writer = stream.writable.getWriter()

      const ab = new Uint8Array([1, 2]).buffer
      const i16Buf = new Uint8Array([0, 0, 3, 4, 0, 0]).buffer
      const i16 = new Int16Array(i16Buf, 2, 1)
      const dvBuf = new Uint8Array([0, 5, 6, 0]).buffer
      const dv = new DataView(dvBuf, 1, 2)
      const u8 = new Uint8Array([7, 8])

      await writer.write(ab)
      await writer.write(i16)
      await writer.write(dv)
      await writer.write(u8)
      await writer.close()

      const output = await readStream(stream.readable, 8)
      expect(ui8.concat(output)).to.deep.equal(
        new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])
      )
    })
  }
})
