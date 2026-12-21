import { existsSync } from 'fs'
import { createRequire } from 'module'
import * as path from 'path'
import * as url from 'url'
import { arch, platform } from 'node:process'
import { logger } from './utils.js'
import { Http3QuicheSession } from './session.js'

/**
 * @typedef {import('./types.js').QUICHE_LOG} QUICHE_LOG
 */

const log = logger(`webtransport:native(${process?.pid})`)

const binplatform = platform + '_' + arch
const require = createRequire(import.meta.url)
const dirname = url.fileURLToPath(new URL('.', import.meta.url))
let buildpath = '../build_' + binplatform

if (!existsSync(path.join(dirname, buildpath))) buildpath = '../build' // use precompiled only if own compilation does not exist

let wtpath = buildpath + '/Release/webtransport.node'

if (
  process.env.NODE_ENV !== 'production' &&
  existsSync(path.join(dirname, buildpath + '/Debug/webtransport.node'))
) {
  wtpath = buildpath + '/Debug/webtransport.node'
}
log('load webtransport binary:', wtpath)

export const wtrouter = require(wtpath)
export const quicheInit = wtrouter.quicheInit

let quicheInited = false

/**
 * @param {{quicheLogVerbose?: QUICHE_LOG, path?: string}} [args]
 */
export const checkQuicheInit = function (args) {
  if (!quicheInited) {
    quicheInit({
      quicheLogVerbose: args?.quicheLogVerbose ? args.quicheLogVerbose : -1
    })
    quicheInited = true
  }
}

/**
 * Wraps the jsobj visitor so raw C++ quiche sessions are wrapped in
 * Http3QuicheSession and delivered using the standard { control, creator } shape.
 * @param {any} jsobj
 * @param {boolean} isClient
 */
function wrapQuicheVisitor(jsobj, isClient) {
  return new Proxy(jsobj, {
    get(target, prop, receiver) {
      if (prop === 'onHttpWTSessionVisitor') {
        return (/** @type {any} */ args) => {
          if (!args || !('session' in args) || !args.session) {
            return target.onHttpWTSessionVisitor(args)
          }
          /** @type {string} */
          let selprotocol
          const wrapped = new Http3QuicheSession(
            args.session,
            (/** @type {string} */ protocol) => {
              selprotocol = protocol
              if (isClient) {
                const responseHeader = args.responseHeader || {}
                Object.defineProperties(responseHeader, {
                  'wt-protocol': {
                    get: () => selprotocol && '"' + selprotocol + '"'
                  }
                })
                target.onHttpWTSessionVisitor({
                  ...args,
                  responseHeader,
                  control: wrapped,
                  creator: wrapped
                })
              } else {
                target.onHttpWTSessionVisitor({
                  ...args,
                  control: wrapped,
                  creator: wrapped
                })
              }
            }
          )
          wrapped.onwtsessionclose = () => {
            target.onHttpWTSessionVisitor(undefined)
          }
        }
      }
      const value = Reflect.get(target, prop, receiver)
      return typeof value === 'function' ? value.bind(target) : value
    }
  })
}

/**
 * @param {any} args
 */
export function Http3WebTransportClient(args) {
  const obj = new wtrouter.Http3WebTransportClient(args)
  /** @type {any} */
  let rawJsobj
  Object.defineProperty(obj, 'jsobj', {
    get: () => rawJsobj,
    set: (val) => {
      rawJsobj = val ? wrapQuicheVisitor(val, true) : val
    },
    enumerable: true,
    configurable: true
  })
  return obj
}

/**
 * @param {any} args
 */
export function Http3WebTransportServer(args) {
  const obj = new wtrouter.Http3WebTransportServer(args)
  /** @type {any} */
  let rawJsobj
  Object.defineProperty(obj, 'jsobj', {
    get: () => rawJsobj,
    set: (val) => {
      rawJsobj = val ? wrapQuicheVisitor(val, false) : val
    },
    enumerable: true,
    configurable: true
  })
  return obj
}

export { Http3QuicheSession } from './session.js'
export { Http3QuicheStream } from './stream.js'
export { Http3WebTransportClientSocket } from './clientsocket.js'
export { Http3WebTransportServerSocket } from './serversocket.js'
