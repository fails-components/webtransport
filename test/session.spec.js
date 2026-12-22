import { readCertHash } from './fixtures/read-cert-hash.js'
import { WebTransport } from './fixtures/webtransport.js'
import { expect, expectRejectsDOMException } from './fixtures/chai.js'
import { getReaderValue } from './fixtures/reader-value.js'
import { readStream, readStringFromStream } from './fixtures/read-stream.js'
import { writeStream } from './fixtures/write-stream.js'
import { KNOWN_BYTES, KNOWN_BYTES_LENGTH } from './fixtures/known-bytes.js'
import * as ui8 from 'uint8arrays'

/**
 * @template T
 * @typedef {import('../lib/types').Deferred<T>} Deferred<T>
 */

describe('session', function () {
  let forceReliable = false
  if (process.env.USE_HTTP2 === 'true') forceReliable = true
  const browser = process.env.BROWSER
  const isNode = !browser
  const isPolyfill = process.env.USE_POLYFILL === 'true'
  const isPonyfill = process.env.USE_PONYFILL === 'true'
  const isOurImpl = isNode || isPonyfill
  let nodenativequic = false
  if (process.env.USE_HTTP3_NODE_NATIVE === 'true') nodenativequic = true
  const forceCapsules = process.env.USE_HTTP3_CAPSULE === 'true'
  const handshakemess =
    (browser !== 'firefox' &&
      (browser !== 'localserver' || !navigator.userAgent.includes('Gecko/'))) ||
    isPolyfill ||
    isPonyfill
      ? 'Opening handshake failed.'
      : 'WebTransport connection rejected'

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

  // @ts-ignore
  afterEach(async () => {
    if (client != null) {
      client.close()
      client = undefined
    }
  })

  it('should detect session closure', async () => {
    client = new WebTransport(
      `${process.env.SERVER_URL}/session_close`,
      wtOptions
    )
    await client.ready

    const result = await client.closed
    expect(result).to.have.property('closeCode', 0)
    expect(result).to.have.property('reason', '')
  })

  it('should detect session closure with close info', async () => {
    // client context - connects to the server, sends some datagrams and reads the response
    client = new WebTransport(
      `${process.env.SERVER_URL}/session_close_with_reason`,
      wtOptions
    )
    await client.ready

    const result = await client.closed
    expect(result).to.have.property('closeCode', 7)
    expect(result).to.have.property('reason', 'this is the reason')
  })

  it('should parse user data', async () => {
    client = new WebTransport(
      `${process.env.SERVER_URL}/session_with_userdata?foo=bar`,
      wtOptions
    )
    await client.ready

    const stream = await getReaderValue(client.incomingUnidirectionalStreams)
    const string = await readStringFromStream(stream)
    const userData = JSON.parse(string)
    expect(userData).to.have.property('search', '?foo=bar')
  })

  if (browser === 'firefox') this.timeout(31000) // really firefox?
  it('should error when connecting to a server that does not exist', async function () {
    if (
      browser === 'firefox' &&
      (process.env.USE_POLYFILL === 'true' ||
        process.env.USE_PONYFILL === 'true')
    )
      this.skip(
        'This tests does work on Firefox but will crashes other tests afterwards'
      )
    client = new WebTransport(`https://127.0.0.1:39821`, {
      quicConnectTimeout: 100,
      webTransportConnectTimeout: 100,
      ...wtOptions
    })

    const [closedResult, readyResult] = await Promise.all([
      client.closed.catch((err) => err),
      client.ready.catch((err) => err)
    ])

    expect(closedResult)
      .to.be.a('WebTransportError')
      .with.property('message', handshakemess)
    expect(readyResult)
      .to.be.a('WebTransportError')
      .with.property('message', handshakemess)
  })

  it('should error when connecting to a hostname that does not exist', async () => {
    client = new WebTransport(`https://nonexistent.invalid:39821`, {
      quicConnectTimeout: 5000,
      webTransportConnectTimeout: 100,
      ...wtOptions
    })

    const [closedResult, readyResult] = await Promise.all([
      client.closed.catch((err) => err),
      client.ready.catch((err) => err)
    ])

    expect(closedResult)
      .to.be.a('WebTransportError')
      .with.property('message', handshakemess)
    expect(readyResult)
      .to.be.a('WebTransportError')
      .with.property('message', handshakemess)
  })

  it('should error when connecting to a path that does not exist', async () => {
    client = new WebTransport(
      `${process.env.SERVER_URL}/non_existant`,
      wtOptions
    )

    const [closedResult, readyResult] = await Promise.all([
      client.closed.catch((err) => err),
      client.ready.catch((err) => err)
    ])

    expect(closedResult)
      .to.be.a('WebTransportError')
      .with.property('message', handshakemess)
    expect(readyResult)
      .to.be.a('WebTransportError')
      .with.property('message', handshakemess)
  })

  it('should select the last protocol while connecting', async function () {
    if (browser === 'firefox') this.skip()
    client = new WebTransport(`${process.env.SERVER_URL}/session_close`, {
      protocols: ['protA', 'protB', 'prot_C'],
      ...wtOptions
    })

    await client.ready

    if (!('protocol' in client)) {
      console.log('Application protocol is not implemented skipping')
      return // not implemented is also fine
    }

    expect(client.protocol).to.equal('prot_C')
    await client.closed
  })

  it('should select the no protocol while connecting', async function () {
    if (browser === 'firefox') this.skip()
    client = new WebTransport(`${process.env.SERVER_URL}/session_close`, {
      protocols: ['protA', 'protB', 'noprot'],
      ...wtOptions
    })

    await client.ready

    if (!('protocol' in client)) {
      console.log('Application protocol is not implemented skipping')
      return // not implemented is also fine
    }
    expect(client.protocol).to.equal('')
    await client.closed
  })
  if (browser !== 'chromium' && browser !== 'firefox' && browser !== 'webkit') {
    it('should error when connecting with a bad certificate (non serverCertificateHashes)', async () => {
      client = new WebTransport(`${process.env.SERVER_URL}/session_close`, {
        // @ts-ignore
        forceReliable
      })

      const [closedResult, readyResult] = await Promise.all([
        client.closed.catch((err) => err),
        client.ready.catch((err) => err)
      ])

      expect(closedResult)
        .to.be.a('WebTransportError')
        .with.property('message', handshakemess)
      expect(readyResult)
        .to.be.a('WebTransportError')
        .with.property('message', handshakemess)
    })
  }

  if (
    process.env.USE_POLYFILL !== 'true' &&
    process.env.USE_PONYFILL !== 'true' &&
    wtOptions.serverCertificateHashes
  ) {
    // deactivated in polyfill case, no test necessary
    it('should error when connecting with a bad certificate', async () => {
      client = new WebTransport(`${process.env.SERVER_URL}/session_close`, {
        serverCertificateHashes: [
          {
            algorithm: 'sha-256',
            value: readCertHash(process.env.CERT_HASH + ':DE:AD:BE:EF')
          }
        ],
        // @ts-ignore
        forceReliable
      })

      const [closedResult, readyResult] = await Promise.all([
        client.closed.catch((err) => err),
        client.ready.catch((err) => err)
      ])

      expect(closedResult)
        .to.be.a('WebTransportError')
        .with.property('message', handshakemess)
      expect(readyResult)
        .to.be.a('WebTransportError')
        .with.property('message', handshakemess)
    })

    it('should error when connecting with the wrong certificate', async () => {
      client = new WebTransport(`${process.env.SERVER_URL}/session_close`, {
        serverCertificateHashes: [
          {
            algorithm: 'sha-256',
            value: readCertHash(
              'DE:AD:BE:EF:' + process.env.CERT_HASH?.substring(12)
            )
          }
        ],
        // @ts-ignore
        forceReliable
      })

      const [closedResult, readyResult] = await Promise.all([
        client.closed.catch((err) => err),
        client.ready.catch((err) => err)
      ])

      expect(closedResult)
        .to.be.a('WebTransportError')
        .with.property('message', handshakemess)
      expect(readyResult)
        .to.be.a('WebTransportError')
        .with.property('message', handshakemess)
    })
  }

  if (isOurImpl || isPolyfill) {
    it('exposes supportsReliableOnly as a static getter and not an instance property', async () => {
      // @ts-ignore
      expect(WebTransport.supportsReliableOnly).to.equal(true)

      client = new WebTransport(
        `${process.env.SERVER_URL}/bidirectional_client_initiated_echo`,
        wtOptions
      )
      await client.ready

      // @ts-ignore
      expect(client.supportsReliableOnly).to.equal(undefined)
    })
  }

  if (isOurImpl) {
    it('reports expected reliability mode after ready', async () => {
      client = new WebTransport(
        `${process.env.SERVER_URL}/bidirectional_client_initiated_echo`,
        wtOptions
      )
      await client.ready

      const expectReliable = forceReliable || forceCapsules || isPonyfill
      expect(client.reliability).to.equal(
        expectReliable ? 'reliable-only' : 'supports-unreliable'
      )
    })

    it('exposes responseHeaders as Headers without pseudo-headers after ready', async () => {
      client = new WebTransport(
        `${process.env.SERVER_URL}/bidirectional_client_initiated_echo`,
        {
          ...wtOptions,
          protocols: ['protA']
        }
      )
      expect(client.responseHeaders).to.equal(null)

      await client.ready

      const headers = client.responseHeaders
      expect(headers).to.be.instanceOf(Headers)
      for (const [key] of headers) {
        expect(key.startsWith(':')).to.equal(false)
      }
    })

    it('validates anticipatedConcurrentIncoming stream limits', async () => {
      client = new WebTransport(
        `${process.env.SERVER_URL}/bidirectional_client_initiated_echo`,
        wtOptions
      )
      await client.ready

      expect(
        client.anticipatedConcurrentIncomingUnidirectionalStreams
      ).to.equal(null)
      expect(client.anticipatedConcurrentIncomingBidirectionalStreams).to.equal(
        null
      )

      for (const valid of [0, 10, 65535, null]) {
        client.anticipatedConcurrentIncomingUnidirectionalStreams = valid
        expect(
          client.anticipatedConcurrentIncomingUnidirectionalStreams
        ).to.equal(valid)

        client.anticipatedConcurrentIncomingBidirectionalStreams = valid
        expect(
          client.anticipatedConcurrentIncomingBidirectionalStreams
        ).to.equal(valid)
      }

      for (const invalid of [-1, 65536, NaN, Infinity, -Infinity]) {
        expect(() => {
          client.anticipatedConcurrentIncomingUnidirectionalStreams = invalid
        }).to.throw(TypeError)

        expect(() => {
          client.anticipatedConcurrentIncomingBidirectionalStreams = invalid
        }).to.throw(TypeError)
      }
    })

    it('returns numeric counters and datagram stats from session.getStats()', async () => {
      client = new WebTransport(
        `${process.env.SERVER_URL}/bidirectional_client_initiated_echo`,
        wtOptions
      )
      await client.ready

      const stream = await client.createBidirectionalStream()
      await writeStream(stream.writable, KNOWN_BYTES)
      const output = await readStream(stream.readable, KNOWN_BYTES_LENGTH)
      expect(ui8.concat(output)).to.deep.equal(ui8.concat(KNOWN_BYTES))

      const stats = await client.getStats()
      expect(stats.bytesSent).to.be.at.least(KNOWN_BYTES_LENGTH)
      if (forceReliable || forceCapsules || nodenativequic) {
        expect(stats.bytesReceived).to.be.at.least(KNOWN_BYTES_LENGTH)
      } else {
        expect(stats.bytesReceived).to.be.a('number').and.at.least(0)
      }
      expect(stats.minRtt).to.be.a('number').and.at.least(0)
      expect(stats.smoothedRtt).to.be.a('number').and.at.least(0)
      expect(stats.rttVariation).to.be.a('number').and.at.least(0)
      expect(stats.atSendCapacity).to.be.a('boolean')
      expect(
        stats.estimatedSendRate === null ||
          typeof stats.estimatedSendRate === 'number'
      ).to.equal(true)

      expect(stats.datagrams).to.be.an('object')
      expect(stats.datagrams.expiredIncoming).to.be.a('number').and.at.least(0)
      expect(stats.datagrams.expiredOutgoing).to.be.a('number').and.at.least(0)
      expect(stats.datagrams.droppedIncoming).to.be.a('number').and.at.least(0)
      expect(stats.datagrams.lostOutgoing).to.be.a('number').and.at.least(0)
    })

    it('truncates close() reason to at most 1024 UTF-8 bytes without splitting surrogate pairs', async () => {
      client = new WebTransport(
        `${process.env.SERVER_URL}/bidirectional_client_initiated_echo`,
        wtOptions
      )
      await client.ready

      // 'a' (1 byte) + 300 * '😀' (4 bytes each = 1200 bytes) => 1 + 255*4 = 1021 bytes
      const emojiReason = 'a' + '😀'.repeat(300)
      client.close({ closeCode: 42, reason: emojiReason })
      const closedInfo = await client.closed

      const encoded = new TextEncoder().encode(closedInfo.reason)
      expect(closedInfo.closeCode).to.equal(42)
      expect(encoded.byteLength).to.be.at.most(1024)
      expect(encoded.byteLength).to.equal(1021)
      expect(closedInfo.reason).to.equal('a' + '😀'.repeat(255))
      if (typeof closedInfo.reason.isWellFormed === 'function') {
        expect(closedInfo.reason.isWellFormed()).to.equal(true)
      }

      client = new WebTransport(
        `${process.env.SERVER_URL}/bidirectional_client_initiated_echo`,
        wtOptions
      )
      await client.ready

      const asciiReason = 'x'.repeat(1500)
      client.close({ closeCode: 1, reason: asciiReason })
      const closedInfo2 = await client.closed
      expect(closedInfo2.reason.length).to.equal(1024)
    })

    describe('exportKeyingMaterial()', function () {
      it('validates label, context, outputLength, and closed session state', async () => {
        client = new WebTransport(
          `${process.env.SERVER_URL}/bidirectional_client_initiated_echo`,
          wtOptions
        )
        await client.ready

        const validLabel = new Uint8Array([1, 2, 3])
        const validContext = new Uint8Array([4, 5, 6])

        await expect(
          // @ts-ignore
          client.exportKeyingMaterial('not-buffer', validContext, 32)
        ).to.be.rejectedWith(TypeError)

        await expect(
          // @ts-ignore
          client.exportKeyingMaterial(validLabel, 'not-buffer', 32)
        ).to.be.rejectedWith(TypeError)

        await expect(
          client.exportKeyingMaterial(new Uint8Array(256), validContext, 32)
        ).to.be.rejectedWith(RangeError)

        await expect(
          client.exportKeyingMaterial(validLabel, new Uint8Array(256), 32)
        ).to.be.rejectedWith(RangeError)

        for (const badLen of [0, -1, 4097, 1.5]) {
          await expect(
            client.exportKeyingMaterial(validLabel, validContext, badLen)
          ).to.be.rejectedWith(RangeError)
        }

        client.close()
        await client.closed

        await expectRejectsDOMException(
          client.exportKeyingMaterial(validLabel, validContext, 32),
          'InvalidStateError'
        )
      })

      if (isNode && process.env.USE_HTTP2 === 'true') {
        it('derives identical keying material on client and server over HTTP/2', async () => {
          client = new WebTransport(
            `${process.env.SERVER_URL}/export_keying_material`,
            wtOptions
          )
          await client.ready

          /**
           * @param {Uint8Array} label
           * @param {Uint8Array} context
           * @param {number} outputLength
           */
          const fetchServerKey = async (label, context, outputLength) => {
            const bidi = await client.createBidirectionalStream()
            const payload = new TextEncoder().encode(
              JSON.stringify({
                label: Array.from(label),
                context: Array.from(context),
                outputLength
              })
            )
            await writeStream(bidi.writable, [payload])
            const chunks = await readStream(bidi.readable, outputLength)
            return ui8.concat(chunks)
          }

          const encoder = new TextEncoder()
          const label1 = encoder.encode('test-label-1')
          const label2 = encoder.encode('test-label-2')
          const context1 = encoder.encode('test-context-1')
          const context2 = encoder.encode('test-context-2')

          const [clientKey, serverKey] = await Promise.all([
            client.exportKeyingMaterial(label1, context1, 32),
            fetchServerKey(label1, context1, 32)
          ])

          expect(clientKey).to.be.instanceOf(Uint8Array)
          expect(clientKey.byteLength).to.equal(32)
          expect(clientKey).to.deep.equal(serverKey)

          const diffLabelKey = await client.exportKeyingMaterial(
            label2,
            context1,
            32
          )
          expect(diffLabelKey).to.be.instanceOf(Uint8Array)
          expect(diffLabelKey.byteLength).to.equal(32)
          expect(diffLabelKey).to.not.deep.equal(clientKey)

          const diffContextKey = await client.exportKeyingMaterial(
            label1,
            context2,
            32
          )
          expect(diffContextKey).to.be.instanceOf(Uint8Array)
          expect(diffContextKey.byteLength).to.equal(32)
          expect(diffContextKey).to.not.deep.equal(clientKey)
        })
      } else {
        it('rejects with NotSupportedError on transports without TLS exporter', async () => {
          client = new WebTransport(
            `${process.env.SERVER_URL}/bidirectional_client_initiated_echo`,
            wtOptions
          )
          await client.ready

          await expectRejectsDOMException(
            client.exportKeyingMaterial(
              new Uint8Array([1, 2]),
              new Uint8Array([3, 4]),
              32
            ),
            'NotSupportedError'
          )
        })
      }
    })
  }
})
