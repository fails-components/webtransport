import { readCertHash } from './fixtures/read-cert-hash.js'
import WebTransport from './fixtures/webtransport.js'
import { expect } from './fixtures/chai.js'
import { quicheLoaded } from './fixtures/quiche.js'

/**
 * @template T
 * @typedef {import('../lib/types').Deferred<T>} Deferred<T>
 */
describe('streamlimits', function () {
  this.timeout(6000) // for debugging remove before commit
  let forceReliable = false
  let adjustlimit = 1
  let adjustlimituni = 0
  if (process.env.USE_HTTP2 === 'true') {
    forceReliable = true
    adjustlimit = 0
    adjustlimituni = 0
  }
  let nodenativequic = false
  if (process.env.USE_HTTP3_NODE_NATIVE === 'true') nodenativequic = true
  const forceCapsules = process.env.USE_HTTP3_CAPSULE === 'true'
  let nodenativeserver = false
  if (process.env.SERVER_HTTP3_NODE_NATIVE === 'true') nodenativeserver = true

  if (forceCapsules) {
    adjustlimit = 0
    adjustlimituni = 0
  } else if (nodenativeserver) {
    adjustlimituni = 3
  }
  const browser = process.env.BROWSER
  const isOurImpl = !browser || process.env.USE_PONYFILL === 'true'
  /*  const handshakemess =
    browser !== 'firefox' ||
    process.env.USE_POLYFILL === 'true' ||
    process.env.USE_PONYFILL === 'true'
      ? 'Opening handshake failed.'
      : 'WebTransport connection rejected' */

  const skipall =
    browser === 'firefox' &&
    process.env.USE_POLYFILL !== 'true' &&
    process.env.USE_PONYFILL !== 'true'

  if (skipall) {
    console.log(
      'all streamlimits test skipped, as firefox does not support these!'
    )
  }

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

  let dowaitUntilAvailable =
    process.env.USE_POLYFILL === 'true' || process.env.USE_PONYFILL === 'true' // remove after implementation

  before(async function () {
    // detect support for waituntilavailable
    let supported = false
    try {
      const wt = new WebTransport(
        `${process.env.SERVER_URL}/streamlimits_getunidis_wua`,
        { ...wtOptions }
      )
      await wt.ready
      await wt.createUnidirectionalStream({
        get waitUntilAvailable() {
          supported = true
          return true
        }
      })
      await wt.close()
    } catch (error) {
      console.log('Problem in waitUntilAvailable detection', error)
    }
    dowaitUntilAvailable ||= supported
    if (!dowaitUntilAvailable) {
      console.log('waitUntilAvailable is not supported skipping!')
    }
  })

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

  it('should detect stream limit bidi outgoing with waitUntilAvailable = true', async function () {
    if (!dowaitUntilAvailable || skipall) {
      this.skip()
    }
    client = new WebTransport(
      `${process.env.SERVER_URL}/streamlimits_getbidis_wua`,
      { ...wtOptions }
    )
    await client.ready
    const bidistreams = []
    let numbidi = 0
    for (let i = 0; i < 150; i++) {
      const curstream = client.createBidirectionalStream({
        waitUntilAvailable: true
      })
      bidistreams.push(curstream)
      curstream
        .then(() => {
          numbidi++
        })
        .catch(() => {})
    }
    await client.createUnidirectionalStream({
      waitUntilAvailable: true
    })
    expect(numbidi).to.equal(100 - adjustlimit)
    await client.createUnidirectionalStream({
      waitUntilAvailable: true
    })
    for (let i = 0; i < 50 + adjustlimit; i++) {
      const curstream = await bidistreams.shift()
      await curstream.readable.cancel()
      await curstream.writable.close()
    }
    await Promise.allSettled(bidistreams)
    await client.createUnidirectionalStream({
      waitUntilAvailable: true
    })
    expect(numbidi).to.equal(150)

    const result = await client.closed
    expect(result).to.have.property('closeCode', 0)
    expect(result).to.have.property('reason', '')
  })

  if (!skipall) {
    it('should detect stream limit bidi outgoing', async () => {
      client = new WebTransport(
        `${process.env.SERVER_URL}/streamlimits_getbidis`,
        { ...wtOptions }
      )
      await client.ready
      const bidistreams = []
      let numbidi = 0
      let numfailed = 0
      for (let i = 0; i < 150; i++) {
        const curstream = client.createBidirectionalStream()
        bidistreams.push(curstream)
        curstream
          .then(() => {
            numbidi++
          })
          .catch(() => {
            numfailed++
          })
      }
      await Promise.allSettled(bidistreams)
      expect(numbidi).to.equal(100 - adjustlimit)
      expect(numfailed).to.equal(50 + adjustlimit)
      numfailed = 0
      for (let i = 0; i < 50 + adjustlimit; i++) {
        const curstream = await bidistreams.shift()
        await curstream.readable.cancel()
        await curstream.writable.close()
      }
      // as close is not a save measure, that the limit is updated
      // actually no save measure exist, waiting for a typical rtt could be a way
      // to ensure that the update of maxstreams arrives
      await new Promise((resolve) => setTimeout(resolve, 200))

      for (let i = 0; i < 50 + adjustlimit; i++) {
        const curstream = client.createBidirectionalStream()
        bidistreams.push(curstream)
        curstream
          .then(() => {
            numbidi++
          })
          .catch(() => {
            numfailed++
          })
      }
      await Promise.allSettled(bidistreams)
      await client.createUnidirectionalStream()
      expect(numbidi).to.equal(150)
      expect(numfailed).to.equal(0)

      const result = await client.closed
      expect(result).to.have.property('closeCode', 0)
      expect(result).to.have.property('reason', '')
    })
  }

  it('should detect stream limit unidi outgoing with waitUntilAvailable = true', async function () {
    if (!dowaitUntilAvailable || skipall) {
      this.skip()
    }
    client = new WebTransport(
      `${process.env.SERVER_URL}/streamlimits_getunidis_wua`,
      { ...wtOptions }
    )
    await client.ready
    const unidistreams = []
    let numunidi = 0
    for (let i = 0; i < 150; i++) {
      const curstream = client.createUnidirectionalStream({
        waitUntilAvailable: true
      })
      unidistreams.push(curstream)
      curstream
        .then(() => {
          numunidi++
        })
        .catch(() => {})
    }
    await client.createBidirectionalStream({
      waitUntilAvailable: true
    })
    expect(numunidi + adjustlimituni).to.equal(100)
    await client.createBidirectionalStream({
      waitUntilAvailable: true
    })
    for (let i = 0; i < 50 + adjustlimituni; i++) {
      const curstream = await unidistreams.shift()
      await curstream.close()
    }
    await Promise.allSettled(unidistreams)
    await client.createBidirectionalStream({
      waitUntilAvailable: true
    })
    expect(numunidi).to.equal(150)

    const result = await client.closed
    expect(result).to.have.property('closeCode', 0)
    expect(result).to.have.property('reason', '')
  })

  if (!skipall) {
    it('should detect stream limit unidi outgoing', async () => {
      client = new WebTransport(
        `${process.env.SERVER_URL}/streamlimits_getunidis`,
        { ...wtOptions }
      )
      await client.ready
      const unidistreams = []
      let numunidi = 0
      let numfailed = 0
      for (let i = 0; i < 150; i++) {
        const curstream = client.createUnidirectionalStream()
        unidistreams.push(curstream)
        curstream
          .then(() => {
            numunidi++
          })
          .catch(() => {
            numfailed++
          })
      }
      await Promise.allSettled(unidistreams)
      expect(numunidi + adjustlimituni).to.equal(100)
      expect(numfailed - adjustlimituni).to.equal(50)
      numfailed = 0
      for (let i = 0; i < 50 + adjustlimituni; i++) {
        const curstream = await unidistreams.shift()
        await curstream.close()
      }
      // as close is not a save measure, that the limit is updated
      // actually no save measure exist, waiting for a typical rtt could be a way
      // to ensure that the update of maxstreams arrives
      await new Promise((resolve) => setTimeout(resolve, 200))
      for (let i = 0; i < 50 + adjustlimituni; i++) {
        const curstream = client.createUnidirectionalStream()
        unidistreams.push(curstream)
        curstream
          .then(() => {
            numunidi++
          })
          .catch(() => {
            numfailed++
          })
      }
      await Promise.allSettled(unidistreams)
      await client.createBidirectionalStream()
      expect(numunidi).to.equal(150)
      expect(numfailed).to.equal(0)

      const result = await client.closed
      expect(result).to.have.property('closeCode', 0)
      expect(result).to.have.property('reason', '')
    })
  }

  if (isOurImpl) {
    it('rejects createBidirectionalStream with QuotaExceededError when stream limit is hit', async () => {
      client = new WebTransport(
        `${process.env.SERVER_URL}/bidirectional_client_initiated_echo`,
        wtOptions
      )
      await client.ready

      const attempts = []
      for (let i = 0; i < 110; i++) {
        attempts.push(
          client.createBidirectionalStream({ waitUntilAvailable: false })
        )
      }

      const results = await Promise.allSettled(attempts)
      const rejected = results.filter((r) => r.status === 'rejected')
      expect(rejected.length).to.be.greaterThan(0)
      for (const r of rejected) {
        expect(r.reason).to.be.instanceOf(DOMException)
        expect(r.reason).to.have.property('name', 'QuotaExceededError')
      }
    })

    it('rejects createUnidirectionalStream with QuotaExceededError when stream limit is hit', async () => {
      client = new WebTransport(
        `${process.env.SERVER_URL}/bidirectional_client_initiated_echo`,
        wtOptions
      )
      await client.ready

      const attempts = []
      for (let i = 0; i < 110; i++) {
        attempts.push(
          client.createUnidirectionalStream({ waitUntilAvailable: false })
        )
      }

      const results = await Promise.allSettled(attempts)
      const rejected = results.filter((r) => r.status === 'rejected')
      expect(rejected.length).to.be.greaterThan(0)
      for (const r of rejected) {
        expect(r.reason).to.be.instanceOf(DOMException)
        expect(r.reason).to.have.property('name', 'QuotaExceededError')
      }
    })
  }
})
