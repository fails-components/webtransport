import { readCertHash } from './fixtures/read-cert-hash.js'
import WebTransport from './fixtures/webtransport.js'
import { expect, expectDOMException } from './fixtures/chai.js'
import { quicheLoaded } from './fixtures/quiche.js'
import { WebTransportError } from '../main/lib/common/error.js'

describe('validation', function () {
  let forceReliable = false
  if (process.env.USE_HTTP2 === 'true') forceReliable = true
  let nodenativequic = false
  if (process.env.USE_HTTP3_NODE_NATIVE === 'true') nodenativequic = true
  const forceCapsules = process.env.USE_HTTP3_CAPSULE === 'true'
  const isNode = !process.env.BROWSER
  const isPonyfill = process.env.USE_PONYFILL === 'true'
  const isOurImpl = isNode || isPonyfill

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

  if (isOurImpl) {
    describe('constructor', function () {
      it('throws SyntaxError for missing or empty URL', () => {
        // @ts-ignore
        expectDOMException(() => new WebTransport(), 'SyntaxError')
        expectDOMException(() => new WebTransport(''), 'SyntaxError')
      })

      it('throws SyntaxError for invalid URL', () => {
        expectDOMException(
          () => new WebTransport('not-a-valid-url'),
          'SyntaxError'
        )
      })

      it('throws SyntaxError for non-https URL scheme', () => {
        expectDOMException(
          () => new WebTransport('http://example.com/wt'),
          'SyntaxError'
        )
        expectDOMException(
          () => new WebTransport('ws://example.com/wt'),
          'SyntaxError'
        )
      })

      it('throws SyntaxError for URL with fragment', () => {
        expectDOMException(
          () => new WebTransport('https://example.com/wt#frag'),
          'SyntaxError'
        )
      })

      it('throws NotSupportedError for allowPooling with serverCertificateHashes', () => {
        expectDOMException(
          () =>
            new WebTransport('https://example.com/wt', {
              allowPooling: true,
              serverCertificateHashes: [
                {
                  algorithm: 'sha-256',
                  value: new Uint8Array(32)
                }
              ]
            }),
          'NotSupportedError'
        )
      })

      it('throws SyntaxError for invalid or duplicate protocols', () => {
        expectDOMException(
          () =>
            new WebTransport('https://example.com/wt', {
              protocols: ['protoA', 'protoA']
            }),
          'SyntaxError'
        )
        expectDOMException(
          () =>
            new WebTransport('https://example.com/wt', {
              protocols: ['']
            }),
          'SyntaxError'
        )
        expectDOMException(
          () =>
            new WebTransport('https://example.com/wt', {
              protocols: ['a'.repeat(513)]
            }),
          'SyntaxError'
        )
      })

      it('throws TypeError for non-dictionary options', () => {
        // @ts-ignore
        expect(() => new WebTransport('https://example.com/wt', 42)).to.throw(
          TypeError
        )
        expect(
          // @ts-ignore
          () => new WebTransport('https://example.com/wt', 'invalid')
        ).to.throw(TypeError)
      })
    })
  }

  describe('WebTransportError', function () {
    it('extends DOMException with source and clamped streamErrorCode', () => {
      const defErr = new WebTransportError()
      expect(defErr).to.be.instanceOf(DOMException)
      expect(defErr).to.have.property('name', 'WebTransportError')
      expect(defErr).to.have.property('message', '')
      expect(defErr).to.have.property('source', 'stream')
      expect(defErr).to.have.property('streamErrorCode', null)

      const sessErr = new WebTransportError('session failure', {
        source: 'session'
      })
      expect(sessErr).to.be.instanceOf(DOMException)
      expect(sessErr).to.have.property('name', 'WebTransportError')
      expect(sessErr).to.have.property('message', 'session failure')
      expect(sessErr).to.have.property('source', 'session')
      expect(sessErr).to.have.property('streamErrorCode', null)

      const validCode = new WebTransportError('stream failure', {
        source: 'stream',
        streamErrorCode: 42
      })
      expect(validCode).to.have.property('streamErrorCode', 42)

      const negCode = new WebTransportError('neg', { streamErrorCode: -5 })
      expect(negCode).to.have.property('streamErrorCode', 0)

      const maxCode = new WebTransportError('max', {
        streamErrorCode: 4294967295
      })
      expect(maxCode).to.have.property('streamErrorCode', 4294967295)

      const overflowCode = new WebTransportError('overflow', {
        streamErrorCode: 4294967296
      })
      expect(overflowCode).to.have.property('streamErrorCode', 4294967295)

      const floatCode = new WebTransportError('float', {
        streamErrorCode: 3.9
      })
      expect(floatCode).to.have.property('streamErrorCode', 3)

      const nanCode = new WebTransportError('nan', { streamErrorCode: NaN })
      expect(nanCode).to.have.property('streamErrorCode', 0)

      const nullCode = new WebTransportError('null', { streamErrorCode: null })
      expect(nullCode).to.have.property('streamErrorCode', null)
    })

    if (isOurImpl) {
      it('throws TypeError for non-dictionary options or invalid source', () => {
        // @ts-ignore
        expect(() => new WebTransportError('bad', 'not-an-object')).to.throw(
          TypeError
        )
        expect(
          // @ts-ignore
          () => new WebTransportError('bad', { source: 'invalid' })
        ).to.throw(TypeError)
        expect(() => new WebTransportError('ok', null)).to.not.throw()
      })
    }
  })

  if (isOurImpl) {
    describe('sendGroup', function () {
      it('defaults sendGroup to null and sendOrder to 0', async () => {
        client = new WebTransport(
          `${process.env.SERVER_URL}/bidirectional_client_initiated_echo`,
          wtOptions
        )
        await client.ready

        const bidi = await client.createBidirectionalStream()
        expect(bidi.writable.sendGroup).to.equal(null)
        expect(bidi.writable.sendOrder).to.equal(0)

        const uni = await client.createUnidirectionalStream()
        expect(uni.sendGroup).to.equal(null)
        expect(uni.sendOrder).to.equal(0)

        const dgWritable = client.datagrams.createWritable()
        expect(dgWritable.sendGroup).to.equal(null)
        expect(dgWritable.sendOrder).to.equal(0)
      })

      it('rejects or throws TypeError for foreign sendGroup in stream creation', async () => {
        client = new WebTransport(
          `${process.env.SERVER_URL}/bidirectional_client_initiated_echo`,
          wtOptions
        )
        const otherClient = new WebTransport(
          `${process.env.SERVER_URL}/bidirectional_client_initiated_echo`,
          wtOptions
        )
        try {
          await Promise.all([client.ready, otherClient.ready])

          const foreignGroup = otherClient.createSendGroup()

          await expect(
            client.createBidirectionalStream({ sendGroup: foreignGroup })
          ).to.be.rejectedWith(TypeError)

          await expect(
            client.createUnidirectionalStream({ sendGroup: foreignGroup })
          ).to.be.rejectedWith(TypeError)

          expect(() =>
            client.datagrams.createWritable({ sendGroup: foreignGroup })
          ).to.throw(TypeError)
        } finally {
          otherClient.close()
        }
      })

      it('throws InvalidStateError when assigning a foreign sendGroup to writable.sendGroup', async () => {
        client = new WebTransport(
          `${process.env.SERVER_URL}/bidirectional_client_initiated_echo`,
          wtOptions
        )
        const otherClient = new WebTransport(
          `${process.env.SERVER_URL}/bidirectional_client_initiated_echo`,
          wtOptions
        )
        try {
          await Promise.all([client.ready, otherClient.ready])

          const foreignGroup = otherClient.createSendGroup()
          const bidi = await client.createBidirectionalStream()
          const uni = await client.createUnidirectionalStream()
          const dgWritable = client.datagrams.createWritable()

          expectDOMException(() => {
            bidi.writable.sendGroup = foreignGroup
          }, 'InvalidStateError')

          expectDOMException(() => {
            uni.sendGroup = foreignGroup
          }, 'InvalidStateError')

          expectDOMException(() => {
            dgWritable.sendGroup = foreignGroup
          }, 'InvalidStateError')
        } finally {
          otherClient.close()
        }
      })

      it('throws InvalidStateError when calling createSendGroup() on closed or failed session', async () => {
        client = new WebTransport(
          `${process.env.SERVER_URL}/bidirectional_client_initiated_echo`,
          wtOptions
        )
        await client.ready
        client.close()
        await client.closed

        expectDOMException(() => client.createSendGroup(), 'InvalidStateError')

        client = new WebTransport(
          `${process.env.SERVER_URL}/non_existant`,
          wtOptions
        )
        await Promise.allSettled([client.ready, client.closed])

        expectDOMException(() => client.createSendGroup(), 'InvalidStateError')
      })
    })

    describe('datagrams', function () {
      it('validates incomingMaxAge and outgoingMaxAge', async () => {
        client = new WebTransport(
          `${process.env.SERVER_URL}/bidirectional_client_initiated_echo`,
          wtOptions
        )
        await client.ready

        expect(client.datagrams.incomingMaxAge).to.equal(null)
        client.datagrams.incomingMaxAge = 500
        expect(client.datagrams.incomingMaxAge).to.equal(500)
        client.datagrams.incomingMaxAge = 0
        expect(client.datagrams.incomingMaxAge).to.equal(null)
        client.datagrams.incomingMaxAge = null
        expect(client.datagrams.incomingMaxAge).to.equal(null)
        expect(() => {
          client.datagrams.incomingMaxAge = -1
        }).to.throw(RangeError)
        expect(() => {
          client.datagrams.incomingMaxAge = NaN
        }).to.throw(RangeError)

        expect(client.datagrams.outgoingMaxAge).to.equal(Infinity)
        client.datagrams.outgoingMaxAge = 1000
        expect(client.datagrams.outgoingMaxAge).to.equal(1000)
        client.datagrams.outgoingMaxAge = Infinity
        expect(client.datagrams.outgoingMaxAge).to.equal(Infinity)
        expect(() => {
          client.datagrams.outgoingMaxAge = 0
        }).to.throw(RangeError)
        expect(() => {
          client.datagrams.outgoingMaxAge = -1
        }).to.throw(RangeError)
        expect(() => {
          client.datagrams.outgoingMaxAge = NaN
        }).to.throw(RangeError)
      })

      it('clamps incomingMaxBufferedDatagrams and outgoingMaxBufferedDatagrams', async () => {
        client = new WebTransport(
          `${process.env.SERVER_URL}/bidirectional_client_initiated_echo`,
          wtOptions
        )
        await client.ready

        client.datagrams.incomingMaxBufferedDatagrams = 0
        expect(client.datagrams.incomingMaxBufferedDatagrams).to.equal(1)
        client.datagrams.incomingMaxBufferedDatagrams = -5
        expect(client.datagrams.incomingMaxBufferedDatagrams).to.equal(1)
        client.datagrams.incomingMaxBufferedDatagrams = 5000000000
        expect(client.datagrams.incomingMaxBufferedDatagrams).to.equal(
          4294967295
        )
        client.datagrams.incomingMaxBufferedDatagrams = 128
        expect(client.datagrams.incomingMaxBufferedDatagrams).to.equal(128)

        client.datagrams.outgoingMaxBufferedDatagrams = 0
        expect(client.datagrams.outgoingMaxBufferedDatagrams).to.equal(1)
        client.datagrams.outgoingMaxBufferedDatagrams = -5
        expect(client.datagrams.outgoingMaxBufferedDatagrams).to.equal(1)
        client.datagrams.outgoingMaxBufferedDatagrams = 5000000000
        expect(client.datagrams.outgoingMaxBufferedDatagrams).to.equal(
          4294967295
        )
        client.datagrams.outgoingMaxBufferedDatagrams = 256
        expect(client.datagrams.outgoingMaxBufferedDatagrams).to.equal(256)
      })

      it('rejects non-BufferSource with TypeError in datagrams writable.write()', async () => {
        client = new WebTransport(
          `${process.env.SERVER_URL}/bidirectional_client_initiated_echo`,
          wtOptions
        )
        await client.ready

        const writable = client.datagrams.createWritable()
        const writer = writable.getWriter()
        await expect(
          // @ts-ignore
          writer.write('not a BufferSource')
        ).to.be.rejectedWith(TypeError)
      })
    })

    describe('streams', function () {
      it('rejects non-BufferSource with TypeError in writable.write()', async () => {
        client = new WebTransport(
          `${process.env.SERVER_URL}/bidirectional_client_initiated_echo`,
          wtOptions
        )
        await client.ready

        const stream = await client.createBidirectionalStream()
        const writer = stream.writable.getWriter()

        await expect(
          // @ts-ignore
          writer.write('not a BufferSource')
        ).to.be.rejectedWith(TypeError)
      })

      it('throws TypeError for non-dictionary stream and close options', async () => {
        client = new WebTransport(
          `${process.env.SERVER_URL}/bidirectional_client_initiated_echo`,
          wtOptions
        )
        await client.ready

        await expect(
          // @ts-ignore
          client.createBidirectionalStream('invalid')
        ).to.be.rejectedWith(TypeError)
        await expect(
          // @ts-ignore
          client.createUnidirectionalStream(123)
        ).to.be.rejectedWith(TypeError)
        expect(() =>
          // @ts-ignore
          client.datagrams.createWritable(true)
        ).to.throw(TypeError)
        // @ts-ignore
        expect(() => client.close('invalid')).to.throw(TypeError)
      })
    })
  }
})
