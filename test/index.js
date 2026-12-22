import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execa } from 'execa'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
try {
  process.loadEnvFile?.(path.join(rootDir, '.env.local'))
} catch (/** @type {any} */ err) {
  if (err?.code !== 'ENOENT') throw err
}

const rawNodeBin = process.env.NODE_BIN
const nodeBin = rawNodeBin
  ? rawNodeBin.includes('/') || rawNodeBin.includes('\\')
    ? path.resolve(rootDir, rawNodeBin)
    : rawNodeBin
  : process.execPath
const extraNodeFlags = (process.env.NODE_EXTRA_FLAGS || '')
  .split(/\s+/)
  .filter(Boolean)

async function startServer() {
  let nodenativeServer = false
  let forceCapsules = false
  let http2 = false
  switch (process.argv[3]) {
    case 'http2':
      http2 = true
      break
    case 'http3':
      // the default do notthinh
      break
    case 'http3:native:server':
      nodenativeServer = true
      break
    case 'http3:native:client':
      break
    case 'http3:native':
      nodenativeServer = true
      break
    case 'http3:native:capsule':
      nodenativeServer = true
      forceCapsules = true
      break
  }
  let localserver = false
  if (process.argv[2] === 'localserver') localserver = true
  // eslint-disable-next-line no-unused-vars
  return new Promise((resolve, reject) => {
    let foundAddress = false

    const server = execa(nodeBin, [...extraNodeFlags, './fixtures/server.js'], {
      stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
      env: {
        USE_HTTP2: http2 ? 'true' : 'false',
        LOCAL_SERVER: localserver ? 'true' : 'false',
        USE_HTTP3_NODE_NATIVE: nodenativeServer ? 'true' : 'false',
        USE_HTTP3_CAPSULE: forceCapsules ? 'true' : 'false'
      }
    })
    server.on('message', (data) => {
      if (!foundAddress) {
        foundAddress = true

        resolve(data)
      }
    })
    server.on('exit', (code, signal) => {
      console.log(
        'Server with pid:',
        server.pid,
        'exited with code:',
        code,
        'and signal:',
        signal
      )
    })
  })
}

/**
 * @param {string} certificate
 * @param {string} serverAddress
 */
async function runTests(certificate, serverAddress) {
  const env = process.argv[2]
  let http2 = false
  let nodenativeClient = false
  let nodenativeServer = false
  let forceCapsules = false
  switch (process.argv[3]) {
    case 'http2':
      http2 = true
      break
    case 'http3':
      // the default do notthinh
      break
    case 'http3:native:server':
      nodenativeServer = true
      break
    case 'http3:native:client':
      nodenativeClient = true
      break
    case 'http3:native':
      if (env === 'node') nodenativeClient = true
      nodenativeServer = true
      break
    case 'http3:native:capsule':
      if (env === 'node') nodenativeClient = true
      nodenativeServer = true
      forceCapsules = true
      break
  }

  let polyfill = false
  let ponyfill = false
  let slice = 4
  if (process.argv.length > 3 && process.argv[4] === 'polyfill') {
    polyfill = true
    slice++
    if (env === 'node') throw new Error('Polyfill not supported on node')
  }
  if (process.argv.length > 3 && process.argv[4] === 'ponyfill') {
    ponyfill = true
    slice++
    if (env === 'node') throw new Error('Ponyfill not supported on node')
  }
  /** @type {string} */
  let command = ''
  /** @type {string[]} */
  let args = []

  if (env === 'node') {
    command = nodeBin
    args = [
      ...extraNodeFlags,
      '../node_modules/mocha/bin/mocha.js',
      process.env.CI ? '--no-colors' : '--colors',
      './*.spec.js',
      ...process.argv.slice(4)
    ]
    const tests = execa(command, args, {
      env: {
        DEBUG_COLORS: process.env.CI ? '' : 'true',
        CERT_HASH: certificate,
        SERVER_URL: serverAddress,
        USE_HTTP2: http2 ? 'true' : 'false',
        USE_HTTP3_NODE_NATIVE: nodenativeClient ? 'true' : 'false',
        SERVER_HTTP3_NODE_NATIVE: nodenativeServer ? 'true' : 'false',
        USE_HTTP3_CAPSULE: forceCapsules ? 'true' : 'false'
      },
      stdio: ['inherit', 'inherit', 'inherit']
    })

    await tests
  } else if (env === 'chromium' || env === 'firefox' || env === 'webkit') {
    command = 'playwright-test'
    const otheropts = []
    if (polyfill || ponyfill)
      otheropts.push('--config', './pw-no-https-errors.json')
    args = [
      './*.spec.js',
      '-b',
      env /* the browser */,
      '--runner',
      'mocha',
      '--test-isolation',
      'none',
      ...otheropts,
      ...process.argv.slice(slice)
    ]
    const tests = execa(command, args, {
      env: {
        DEBUG_COLORS: process.env.CI ? '' : 'true',
        CERT_HASH: certificate,
        SERVER_URL: serverAddress,
        USE_HTTP2: http2 ? 'true' : 'false',
        USE_HTTP3_NODE_NATIVE: nodenativeClient ? 'true' : 'false',
        SERVER_HTTP3_NODE_NATIVE: nodenativeServer ? 'true' : 'false',
        USE_HTTP3_CAPSULE: forceCapsules ? 'true' : 'false',
        USE_POLYFILL: polyfill ? 'true' : 'false',
        USE_PONYFILL: ponyfill ? 'true' : 'false',
        //        NO_CERT_HASHES:
        //          env === 'firefox' && !ponyfill && !polyfill ? 'true' : 'false',
        // keep for future browsers without serverCertificateHashes
        BROWSER: env
      },
      stdio: ['inherit', 'inherit', 'inherit']
    })

    await tests
  } else if (env === 'localserver') {
    const testserver = execa(nodeBin, [...extraNodeFlags, 'localserver.js'], {
      env: {
        CERT_HASH: certificate,
        SERVER_URL: serverAddress,
        USE_HTTP2: http2 ? 'true' : 'false',
        USE_POLYFILL: polyfill ? 'true' : 'false',
        USE_PONYFILL: ponyfill ? 'true' : 'false',
        BROWSER: env
      },
      stdio: ['inherit', 'inherit', 'inherit']
    })
    await testserver
  }
}

let success = true

try {
  const { address, certificate } = await startServer()

  await runTests(certificate, address)
} catch (/** @type {any} */ err) {
  if (err.command == null) {
    // was not an execa error
    throw err
  }

  if (err.failed || err.timedOut || err.isCancelled || err.isKilled) {
    console.log('Error cause mocha process', err)
    success = false
  }
} finally {
  // this will cause the server process to exit too as it is a child of this process
  process.exit(success ? 0 : 1)
}
