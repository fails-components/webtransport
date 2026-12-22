/// <reference types="node" />
import { primordials } from '@fails-components/webtransport-node-backports'
import { WebTransportError } from './error.js'
import { konClose, kSetCloseHook } from './session.js'
import { logger } from './utils.js'

const { FunctionPrototypeBind, Promise, PromisePrototypeCatch, Symbol } =
  primordials

/** @type {unique symbol} */
export const kSetSessionSetter = Symbol('kSetSessionSetter')

const pid = typeof process !== 'undefined' ? process.pid : 0
const log = logger(`webtransport:httpclient(${pid})`)

/**
 * @typedef {import('./session.js').HttpWTSession} HttpWTSession
 * @typedef {import('./session.js').SetSessionObjCallback} SetSessionObjCallback
 * @typedef {import('./session.js').NativeWebTransportSessionControl} NativeWebTransportSessionControl
 * @typedef {import('./session.js').NativeWebTransportSessionStreamCreator} NativeWebTransportSessionStreamCreator
 * @typedef {import('./session.js').HttpWTSessionVisitorEventCurrent} HttpWTSessionVisitorEventCurrent
 * @typedef {import('../webtransportbase.js').HttpWebTransportInit} HttpWebTransportInit
 * @typedef {import('../webtransportbase.js').WebTransportHash} WebTransportHash
 */

/**
 * @typedef {Object} NativeClientOptions
 * @property {number | string} port
 * @property {string} host
 * @property {WebTransportHash[]} [serverCertificateHashes]
 * @property {number} [localPort]
 * @property {boolean} [allowPooling]
 * @property {boolean} [forceIpv6]
 * @property {number} [initialBidirectionalSendStreams]
 * @property {number} [initialBidirectionalReceiveStreams]
 * @property {number} [initialUnidirectionalSendStreams]
 * @property {number} [initialUnidirectionalReceiveStreams]
 * @property {number} [initialStreamFlowControlWindow]
 * @property {boolean} [streamShouldAutoTuneReceiveWindow]
 * @property {number} [streamFlowControlWindowSizeLimit]
 * @property {number} [initialSessionFlowControlWindow]
 * @property {boolean} [sessionShouldAutoTuneReceiveWindow]
 * @property {number} [sessionFlowControlWindowSizeLimit]
 * @property {string[]} [protocols]
 */

/**
 * @typedef {Object} ClientConnectedEvent
 * @property {boolean} success
 */

/**
 * @typedef {Object} ClientWebtransportSupportEvent
 */

/**
 * @typedef {HttpWTSessionVisitorEventCurrent & { responseHeader: Object }} HttpWTClientSessionVisitorEventCurrent
 * @typedef {HttpWTClientSessionVisitorEventCurrent} HttpWTClientSessionVisitorEvent
 */

/**
 * @typedef {Object} HttpClientEventHandler
 * @property {(evt: ClientConnectedEvent) => void} onClientConnected
 * @property {(evt: ClientWebtransportSupportEvent) => void} onClientWebTransportSupport
 * @property {(evt: HttpWTClientSessionVisitorEvent | undefined) => void} onHttpWTSessionVisitor
 */

/**
 * @typedef {HttpWebTransportInit & {
 *   forceReliable?: any,
 *   forceIpv6?: boolean,
 *   localPort?: number,
 *   initialStreamFlowControlWindow?: number,
 *   streamShouldAutoTuneReceiveWindow?: boolean,
 *   streamFlowControlWindowSizeLimit?: number,
 *   initialSessionFlowControlWindow?: number,
 *   sessionShouldAutoTuneReceiveWindow?: boolean,
 *   sessionFlowControlWindowSizeLimit?: number,
 *   createReliableClient?: (client: HttpClient) => any,
 *   createUnreliableClient?: (client: HttpClient) => any
 * }} HttpClientInit
 */

/**
 * @implements {HttpClientEventHandler}
 */
export class HttpClient {
  /**
   * @param {HttpClientInit} args
   */
  constructor(args) {
    /** @type {HttpClientInit| undefined} */
    this.args = args

    /** @type {{ resolve: (value?: any) => void, reject: (err?: Error) => void} | null | undefined} */
    this.sessionProm = null

    /** @type {Promise<void> | undefined} */
    this.sessionobj = PromisePrototypeCatch(
      new Promise(
        (
          /** @type {(value?: any) => void} */ resolve,
          /** @type {(err?: Error) => void} */ reject
        ) => {
          this.sessionProm = { resolve, reject }
        }
      ),
      () => {}
    ) // add default handler if no one cares
    /** @type {HttpWTSession | null | undefined} */
    this.sessionobjint = null
    /** @type {SetSessionObjCallback | null | undefined} */
    this.setSessionObj = null
    this.closeHookSession = FunctionPrototypeBind(this.closeHookSession, this)

    /** @type {{ resolve: (value?: any) => void, reject: (err?: Error) => void} | null | undefined} */
    this.webtransportProm = null
    /** @type {{ resolve: (value?: any) => void, reject: (err?: Error) => void} | null | undefined} */
    this.quicconnectedProm = null

    this._quicConnectTimeout = args.quicConnectTimeout ?? 3000
    this._webTransportConnectTimeout = args.webTransportConnectTimeout ?? 1000
  }

  /**
   * @param {Object} args
   * @param {boolean} args.createTransport
   * @param {string} args.path
   */
  async handleConnection({ createTransport, path }) {
    if (createTransport) await this.createTransportInt({ path })

    this.quicconnected = new Promise(
      (
        /** @type {(value?: any) => void} */ resolve,
        /** @type {(err?: Error) => void} */ reject
      ) => {
        this.quicconnectedProm = { resolve, reject }
      }
    )
    this.webtransport = new Promise(
      (
        /** @type {(value?: any) => void} */ resolve,
        /** @type {(err?: Error) => void} */ reject
      ) => {
        this.webtransportProm = { resolve, reject }
      }
    )

    const timeout = setTimeout(() => {
      if (this.quicconnectedProm) {
        log.error('quic connection timeout for path:', path)
        this.quicconnectedProm.reject(
          new WebTransportError('Opening handshake failed.', {
            source: 'session'
          })
        )
        delete this.quicconnectedProm
      }
    }, this._quicConnectTimeout)
    try {
      await this.quicconnected
    } finally {
      clearTimeout(timeout)
    }
  }

  /**
   * @param {HttpWTSession} sessionobj
   * @param {string} path
   * @returns
   */
  async createWTSession(sessionobj, path) {
    // now create Webtransport session
    const timeout = setTimeout(() => {
      if (this.webtransportProm) {
        log.error('webtransport connection timeout')
        this.webtransportProm.reject(
          new WebTransportError('Opening handshake failed.', {
            source: 'session'
          })
        )
        delete this.webtransportProm
      }
    }, this._webTransportConnectTimeout)
    try {
      await this.webtransport // wait for webtransport support
    } finally {
      clearTimeout(timeout)
    }

    // ok now we open the session
    this.sessionobjint = sessionobj
    this.transportInt.openWTSession(path)

    // we wait for a new session
    const sessobj = await this.sessionobj

    delete this.sessionobj

    return sessobj
  }

  closeHookSession() {
    if (this.stopped) return
    this.stopped = true
    if (this.transportInt != null) {
      this.transportInt.closeClient()
    }
  }

  /**
   * @param {import('./session.js').SessionCloseEvent} args
   */
  onClientError(args) {
    if (this.quicconnectedProm) {
      this.quicconnectedProm.reject(
        new WebTransportError('Opening handshake failed.', {
          source: 'session'
        })
      )
      delete this.quicconnectedProm
    } else if (this.webtransportProm) {
      this.webtransportProm.reject(
        new WebTransportError('Opening handshake failed.', {
          source: 'session'
        })
      )
      delete this.webtransportProm
    }
    if (this.sessionobjint != null) {
      this.sessionobjint[konClose](args)
    }
  }

  /**
   * @param {ClientConnectedEvent} args
   */
  onClientConnected(args) {
    this.transportIntSwitchToReliable = undefined
    if (this.quicconnectedProm) {
      if (args.success) this.quicconnectedProm.resolve()
      else
        this.quicconnectedProm.reject(
          new WebTransportError('Opening handshake failed.', {
            source: 'session'
          })
        )
      delete this.quicconnectedProm
    } else if (args.success)
      throw new WebTransportError('Client connected with no pending promise', {
        source: 'session'
      })
  }

  /**
   * @param {ClientWebtransportSupportEvent} args
   */
  // eslint-disable-next-line no-unused-vars
  onClientWebTransportSupport(args) {
    if (this.webtransportProm) {
      this.webtransportProm.resolve()
      delete this.webtransportProm
    }
  }

  /**
   * @param {SetSessionObjCallback} setter
   */
  [kSetSessionSetter](setter) {
    this.setSessionObj = setter
  }

  /**
   * @param {HttpWTClientSessionVisitorEvent|undefined} args
   */
  onHttpWTSessionVisitor(args) {
    if (typeof args === 'undefined') {
      if (this.sessionobjint)
        this.sessionobjint[konClose]({
          errorcode: 0,
          error: 'Session stream errored'
        })
      this.closeHookSession()
      return
    }
    /** @type {NativeWebTransportSessionControl|undefined} */
    let control
    /** @type {NativeWebTransportSessionStreamCreator|undefined} */
    let creator
    if (
      args &&
      'control' in args &&
      'creator' in args &&
      args.control &&
      args.creator
    ) {
      control = args.control
      creator = args.creator
    } else {
      return
    }

    if (this.sessionProm && this.sessionobjint) {
      this.setSessionObj?.({
        control: control,
        creator: creator,
        reliable: !!args.reliable,
        responseHeader: args.responseHeader,
        isclient: true,
        sendBudget: args.sendBudget
      })
      delete this.setSessionObj
      const sessobj = this.sessionobjint
      process.nextTick(() => {
        sessobj.onReady()
      })
      this.sessionobjint[kSetCloseHook](this.closeHookSession)
      delete this.sessionobjint
      this.sessionProm.resolve(this.sessionobjint)
      delete this.sessionProm
    }
    return this.sessionobjint
  }

  /**
   * @param{{path: string}} [args]
   **/
  async createTransportInt(args) {
    const path = args?.path
    if (this.transportInt != null) {
      return
    }

    try {
      // @ts-ignore
      if (this.args?.forceReliable || !this.args.createUnreliableClient) {
        // internal option for unit tests only
        // @ts-ignore
        this.transportInt = this.args.createReliableClient(this)
      } else {
        if (!this.args?.requireUnreliable) {
          const savedArgs = this.args
          this.transportIntSwitchToReliable = () => {
            if (this.transportInt != null) {
              this.transportInt.closeClient()
            }
            // @ts-ignore
            this.transportInt = savedArgs.createReliableClient(this)
            this.transportInt.jsobj = this
            if (this.transportInt.createTransport) {
              this.transportInt.createTransport({ path })
            }
            this.transportIntSwitchToReliable = undefined
          }
        }
        // @ts-ignore
        this.transportInt = await this.args.createUnreliableClient(this)
      }
    } catch (/** @type {any} */ err) {
      const error = new WebTransportError('Opening handshake failed.')
      error.stack = err.stack

      throw error
    }
    delete this.args
    this.transportInt.jsobj = this
    if (this.transportInt.createTransport) {
      this.transportInt.createTransport({ path })
    }
  }
}
