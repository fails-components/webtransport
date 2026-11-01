import { ReadableStream, WritableStream } from './webstreams.js'
import { HttpWTStream } from './stream.js'
import { WebTransportError } from './error.js'
import { logger } from './utils.js'
import { canByteStream } from './features.js'
import { Http3QuicheStream } from './http3quiche/stream.js'
import { readVarInt, writeVarInt, lengthVarInt } from './http2/bufferHelper.js'

const pid = typeof process !== 'undefined' ? process.pid : 0
const log = logger(`webtransport:httpwtsession(${pid})`)

/**
 * WebTransport session events
 * @typedef {import('./types').WebTransportSessionEventHandler} WebTransportSessionEventHandler
 * @typedef {import('./types').SessionReadyEvent} SessionReadyEvent
 * @typedef {import('./types').SessionCloseEvent} SessionCloseEvent
 * @typedef {import('./types').DatagramReceivedEvent} DatagramReceivedEvent
 * @typedef {import('./types').GoawayReceivedEvent} GoawayReceivedEvent
 * @typedef {import('./types').DatagramStatsEvent} DatagramStatsEvent
 * @typedef {import('./types').SessionStatsEvent} SessionStatsEvent
 * @typedef {import('./types').NewStreamEvent} NewStreamEvent
 * @typedef {import('./types').NativeWebTransportStream} NativeWebTransportStream
 * @typedef {import('./types').NativeWebTransportSessionStreamCreator} NativeWebTransportSessionStreamCreator
 * @typedef {import('./types').NativeWebTransportSessionControl} NativeWebTransportSessionControl
 *
 * @typedef {import('./dom').WebTransportCloseInfo} WebTransportCloseInfo
 * @typedef {import('./dom').WebTransportBidirectionalStream} WebTransportBidirectionalStream
 * @typedef {import('./dom').WebTransportSendStream} WebTransportSendStream
 * @typedef {import('./dom').WebTransportSendStreamOptions} WebTransportSendStreamOptions
 * @typedef {import('./dom').WebTransportReceiveStream} WebTransportReceiveStream
 * @typedef {import('./dom').WebTransportDatagramDuplexStream} WebTransportDatagramDuplexStream
 * @typedef {import('./dom').WebTransportReliabilityMode} WebTransportReliabilityMode
 * @typedef {import('./dom').WebTransportCongestionControl} WebTransportCongestionControl
 * @typedef {import('./dom').WebTransportSendGroup} WebTransportSendGroup
 * @typedef {import('./dom').WebTransportConnectionStats} WebTransportConnectionStats
 * @typedef {import('./dom').WebTransportDatagramStats} WebTransportDatagramStats
 * @typedef {import('./dom').WebTransportSendOptions} WebTransportSendOptions
 * @typedef {import('./dom').WebTransportDatagramsWritable} WebTransportDatagramsWritable
 * @typedef {import('./dom').DatagramsReadableMode} DatagramsReadableMode
 *
 * @typedef {import('./types').NativeHttpWTSession} NativeHttpWTSession
 *
 * Public API
 * @typedef {import('./types').WebTransportSessionImpl} WebTransportSession
 *
 * @typedef {import('./server').HttpServer} HttpServer
 * @typedef {import('./client').HttpClient} HttpClient
 *
 * @typedef {import('stream/web').WritableStreamDefaultController} WritableStreamDefaultController
 */

/**
 * @implements {WebTransportSessionEventHandler}
 * @implements {WebTransportSession}
 */
export class HttpWTSession {
  /**
   * @param {object} args
   * @param {import('./types').NativeHttpWTSession} [args.object]
   * @param {NativeWebTransportSessionStreamCreator} [args.creator]
   * @param {NativeWebTransportSessionControl} [args.control]
   * @param {HttpServer | HttpClient} args.parentobj
   * @param {Object | undefined} [args.header= undefined]
   * @param {Object | undefined} [args.userData= undefined]
   * @param {string | undefined} [args.peerAddress= undefined]
   * @param {DatagramsReadableMode} [args.datagramsReadableMode]
   * @param {number} args.sendBudget
   */
  constructor(args) {
    /** @type {boolean|undefined} */
    this.legacyMode = undefined
    /** @type {NativeWebTransportSessionStreamCreator|undefined} */
    this.streamCreator = undefined
    /** @type {NativeWebTransportSessionControl|undefined} */
    this.sessionControl = undefined

    this.isclient = false

    /** @type {number|undefined} */
    this.sendBudget = undefined
    if (args.object || (args.control && args.creator)) {
      this.setSessionObj({
        object: args.object,
        control: args.control,
        creator: args.creator,
        isclient: false,
        sendBudget: args.sendBudget || 16 * 1024 // 16 KB
      })
    }
    this.parentobj = args.parentobj
    /** @type {import('./types').WebTransportSessionState} */
    this.state = 'connecting'

    /** @type {((value?: any) => void) | null | undefined} */
    this.readyResolve = null
    /** @type {(() => void) | null | undefined} */
    this.closeHook = null
    /** @type {(Object | null | undefined)} */
    this.header = args.header
    /** @type {(Object | null | undefined)} */
    this.userData = args.userData
    /** @type {(Object | null | undefined)} */
    this._responseHeader = undefined

    /** @type {(string | undefined)} */
    this.peerAddress_ = args.peerAddress

    this.datagramsReadableMode_ = args.datagramsReadableMode

    /** @type {Promise<void>} */
    this.ready = new Promise((resolve, reject) => {
      this.readyResolve = resolve
      this.readyReject = reject
    })
    /** @type {WebTransportReliabilityMode} */
    this.reliability = 'pending'
    /** @type {WebTransportCongestionControl} */
    this.congestionControl = 'default'
    /** @type {Promise<WebTransportCloseInfo>} */
    this.closed = new Promise((resolve, reject) => {
      this.closedResolve = resolve
      this.closedReject = reject
    })

    /** @type {Promise<undefined>} */
    this.draining = new Promise((resolve, reject) => {
      this.drainingResolve = resolve
      this.drainingReject = reject
    })

    /** @type {ReadableStreamDefaultController<WebTransportBidirectionalStream> | undefined} */
    this.incomBiDiController = undefined
    /** @type {ReadableStream<WebTransportBidirectionalStream>} */
    // @ts-ignore
    this.incomingBidirectionalStreams = new ReadableStream({
      /** @param {ReadableStreamDefaultController<WebTransportBidirectionalStream>} controller */
      start: (controller) => {
        this.incomBiDiController = controller
      },
      cancel: () => {
        delete this.incomBiDiController
      }
    })
    /** @type {ReadableStreamDefaultController<WebTransportReceiveStream> | undefined} */
    this.incomUniDiController = undefined
    /** @type {ReadableStream<WebTransportReceiveStream>} */
    // @ts-ignore
    this.incomingUnidirectionalStreams = new ReadableStream({
      /** @param {ReadableStreamDefaultController<WebTransportReceiveStream>} controller */
      start: (controller) => {
        this.incomUniDiController = controller
      },
      cancel: () => {
        delete this.incomUniDiController
      }
    })
    /** @type {import("stream/web").ReadableByteStreamController | undefined} */
    this.incomDatagramControllerBytes_ = undefined
    /** @type {import("stream/web").ReadableStreamController<Uint8Array> | undefined} */
    this.incomDatagramController_ = undefined

    const readableopts = {
      start: (
        /** @type {import("stream/web").ReadableByteStreamController | import("stream/web").ReadableStreamController<Uint8Array>} */ controller
      ) => {
        if (this.datagramsReadableMode_ === 'bytes') {
          this.incomDatagramControllerBytes_ =
            /** @type {import("stream/web").ReadableByteStreamController} */ (
              controller
            )
        } else {
          this.incomDatagramController_ =
            /** @type {import("stream/web").ReadableStreamController<Uint8Array>} */ (
              controller
            )
        }
      },
      cancel: () => {
        if (this.incomDatagramControllerBytes_)
          delete this.incomDatagramControllerBytes_
        if (this.incomDatagramController_) delete this.incomDatagramController_
      },
      /** @type {undefined | 'bytes'} */
      type: undefined
    }
    if (this.datagramsReadableMode_ === 'bytes') {
      readableopts.type = 'bytes'
    }
    if (!canByteStream) {
      // @ts-ignore
      delete readableopts.type
    }
    this._lastGetMaxDatagramSize = 0
    const session = this
    const getMaxDatagramSize = function () {
      if (session.legacyMode === false) {
        session._lastGetMaxDatagramSize = Number(
          session.streamCreator?.remoteTransportParams?.maxDatagramFrameSize ||
            session._lastGetMaxDatagramSize
        )
      } else if (session.legacyMode === true) {
        if (session.objint) {
          session._lastGetMaxDatagramSize = session.objint.getMaxDatagramSize()
        }
      }
      return session._lastGetMaxDatagramSize
    }
    /** @type {WebTransportDatagramDuplexStream} */
    this.datagrams = {
      /** @type {ReadableStream<Uint8Array>} */
      // @ts-ignore
      readable: new ReadableStream(readableopts),
      /**
       *  @param {WebTransportSendOptions|undefined} options
       *  @return {import('./dom').WebTransportDatagramsWritable}
       */
      createWritable: (options) => {
        let sendOrder = options?.sendOrder ?? 0
        let sendGroup = options?.sendGroup
        /** @type {WebTransportSendStream} */
        // @ts-expect-error some props are initially missing
        const retWritable = new WritableStream({
          start: (controller) => {
            this.outgoDatagramController = controller
          },
          // eslint-disable-next-line no-unused-vars
          write: async (chunk, controller) => {
            if (this.state === 'closed') throw new Error('Session is closed')
            if (chunk instanceof Uint8Array) {
              if (this.legacyMode === true) {
                /** @type {Promise<void>} */
                if (this.objint == null) {
                  throw new Error('this.objint is not set')
                }
                const { code, message } = await this.objint.writeDatagram(chunk)
                if (
                  code !== 'success' &&
                  code !== 'blocked' &&
                  code !== 'tooBig'
                ) {
                  throw new WebTransportError(code + ':' + message)
                }
              } else if (this.legacyMode === false) {
                if (
                  this.streamCreator &&
                  'applicationOptions' in this.streamCreator
                ) {
                  // workaround to be removed
                  if (chunk.byteLength > getMaxDatagramSize())
                    throw new WebTransportError('DatagramSize is too big')
                  const sessionId = (this.sessionControl?.id ?? 0n) / 4n // quarter stream id
                  const byteLengthSessId = lengthVarInt(sessionId)
                  // in case, node js changes handling of datagrams we can remove the varint stuff
                  const toSend = new Uint8Array(
                    chunk.byteLength + byteLengthSessId
                  )
                  writeVarInt(
                    {
                      offset: 0,
                      buffer: [toSend],
                      size: byteLengthSessId,
                      curBuf: 0,
                      curBufOffset: 0
                    },
                    sessionId
                  )

                  const dest = new Uint8Array(toSend.buffer, byteLengthSessId)
                  dest.set(chunk) // copy over
                  this.streamCreator.sendDatagram(toSend)
                  return
                }
                this.sessionControl?.sendDatagram(chunk)
              } else {
                throw new Error('No legacyMode or nonLegacyMode set')
              }
            } else throw new Error('chunk is not of type Uint8Array')
          },
          close: () => {
            // do nothing
          }
        })
        Object.defineProperties(retWritable, {
          sendOrder: {
            get: () => {
              return sendOrder
            },
            /**
             * @param {number} value
             */
            set: (value) => {
              sendOrder = value
            }
          },
          sendGroup: {
            get: () => {
              return sendGroup
            },
            /**
             * @param {WebTransportSendGroup} value
             */
            set: (value) => {
              if (value !== sendGroup) {
                sendGroup = value
              }
            }
          }
        })
        return retWritable
      },
      // @ts-ignore
      get writable() {
        // @ts-ignore
        if (!this.datagramwritablepolyfilled_) {
          console.warn('datagrams.writable is deprecated')
        }
        // @ts-ignore
        return (this.datagramwritablepolyfilled_ ||= this.createWritable())
      },
      get maxDatagramSize() {
        // @ts-ignore
        return getMaxDatagramSize()
      }
    }

    /** @type {Array<(stream: WebTransportBidirectionalStream) => void>} */
    this.resolveBiDi = []
    /** @type {Array<(stream: WebTransportSendStream) => void>} */
    this.resolveUniDi = []
    /** @type {Array<(err?: Error) => void>} */
    this.rejectBiDi = []
    /** @type {Array<(err?: Error) => void>} */
    this.rejectUniDi = []

    /** @type {Array<(stats: WebTransportConnectionStats) => void>} */
    this.resolveSessionStats = []
    /** @type {Array<(err?: Error) => void>} */
    this.rejectSessionStats = []

    /** @type {Array<(stats: WebTransportDatagramStats) => void>} */
    this.resolveDatagramStats = []
    /** @type {Array<(err?: Error) => void>} */
    this.rejectDatagramStats = []

    /** @type {Set<WebTransportSendStream>} */
    this.sendStreams = new Set()
    /** @type {Set<WebTransportReceiveStream>} */
    this.receiveStreams = new Set()
    /** @type {Set<HttpWTStream>} */
    this.streamObjs = new Set()

    /** @type {Set<WritableStreamDefaultController>} */
    this.sendStreamsController = new Set()
    /** @type {Set<ReadableStreamDefaultController>} */
    this.receiveStreamsController = new Set()

    this._sendGroupNum = 1n // 0n is reserved for no sendgroup
    /** @type {Map<bigint,WebTransportSendGroup>} */
    this._sendGroupIndex = new Map()

    /** @type {string|undefined} */
    this._selectedProtocol = undefined
  }

  /**
   * @param {{ code: number, reason: string }} arg
   */
  closeInt({ code, reason }) {
    if (!this.sessionControl || !this.streamCreator)
      throw new Error('Should not be called in legacy mode')
    const creator = this.streamCreator
    // FIXME should be inner
    this.sessionControl.closeWebtransportSessionStream(code, reason)
    this.sessionControl.closed
      .then(() => {
        // a server can have multiple wt sessions
        if (this.isclient) creator.close({ code, reason })
      })
      .catch(() => {
        // a server can have multiple wt sessions
        if (this.isclient) creator.close({ code, reason })
      })
  }

  /**
   * @param {object} args
   * @param {NativeHttpWTSession} [args.object]
   * @param {NativeWebTransportSessionControl} [args.control]
   * @param {NativeWebTransportSessionStreamCreator} [args.creator]
   * @param {boolean} [args.reliable]
   * @param {object} [args.responseHeader]
   * @param {boolean} args.isclient
   * @param {number} args.sendBudget
   */
  setSessionObj({
    object,
    reliable,
    responseHeader,
    control,
    creator,
    isclient,
    sendBudget
  }) {
    this.isclient = isclient
    if (object) {
      this.legacyMode = true
      this.objint = object
      this.objint.jsobj = this
      if (typeof reliable !== 'undefined') this.reliable = !!reliable
      if (typeof responseHeader !== 'undefined')
        this._responseHeader = responseHeader
      if (this.objint.sendInitialParameters) {
        this.objint.sendInitialParameters()
      }
    } else if (creator && control) {
      this.legacyMode = false
      this.streamCreator = creator
      this.sessionControl = control
      this.sendBudget = sendBudget
      if (typeof reliable !== 'undefined') this.reliable = !!reliable
      if (typeof responseHeader !== 'undefined')
        this._responseHeader = responseHeader
      // FIX ME
      /* if (this.objint.sendInitialParameters) {
        this.objint.sendInitialParameters()
      } */
      // install various handlers
      const session = this


      creator.onerror = () => {
        if (session.state === 'connecting') {
          // TODO
          if ('onClientConnected' in session.parentobj)
            // only for clients
            session.parentobj.onClientConnected({
              success: false
            })
        }
      }
      creator.ongoaway = (lastStreamId) => {
        session.onGoAwayReceived({ lastStreamId })
      }
      creator.onstream = (stream) => {
        stream.onheaders = () => {
          // well we do not support this kind of response
          // actually it should not happen on client side
          // currently it is not supported the other way round either, if we have already a session
          stream.destroy({
            reason:
              'Additional non wt streams, either initiated by server are unsupported, or for a second session client side are unsupported'
          })
        }
        stream.onsessionid = (sessionid) => {
          // deinstall handlers
          stream.onheaders = undefined
          stream.onsessionid = undefined
          if (sessionid === control.id) {
            try {
              setTimeout(() => {
                session.onStream({
                  bidirectional: stream.direction !== 'uni',
                  incoming: true,
                  stream: stream,
                  sendGroupId: 0n,
                  sendOrder: 0
                })
              })
            } catch (error) {
              log('Error receiving wt stream:', error)
            }
          } else {
            stream.destroy({
              reason: 'Only one session is supported'
            })
          }
        }
      }

      /**
       * @param {number} code
       * @param {string|undefined} reason
       *
       * */
      control.onwtsessionclose = (code, reason) => {
        session.onClose({
          errorcode: code,
          error: reason ?? ''
        })
      }
      // @ts-ignore
      if (control !== creator)
        control.onerror = () => {
          // @ts-ignore
          if (
            session.state === 'connecting' &&
            'onClientConnected' in session.parentobj
          ) {
            session.parentobj.onClientConnected({
              success: false
            })
          } else {
            session.closeInt?.({
              code: 0,
              reason: 'Session stream error'
            })
          }
        }

      if ('applicationOptions' in creator) {
        /**
         * @param {Uint8Array} datagram
         *
         * */
        creator.ondatagram = (datagram) => {
          if ('applicationOptions' in creator) {
            // detect a QuicSession for the workaround
            // This is a workaround and will be soon removed
            const buffer = {
              offset: 0,
              buffer: [datagram],
              size: datagram.byteLength,
              curBuf: 0,
              curBufOffset: 0
            }
            const sessionId = readVarInt(buffer)
            if (control.id === null || sessionId !== control.id / 4n) return
            session.onDatagramReceived({
              datagram: new Uint8Array(
                datagram.buffer,
                buffer.offset + datagram.byteOffset,
                datagram.byteLength - buffer.offset
              )
            })
            return
          }
          // This is the code, that should be kept, or onDatagramReceived should be copied to here
          session.onDatagramReceived({
            datagram: new Uint8Array(datagram)
          })
        }
      } else {
        /**
         * @param {Uint8Array} datagram
         *
         * */
        control.ondatagram = (datagram) => {
          session.onDatagramReceived({
            datagram: new Uint8Array(datagram)
          })
        }
      }
    } else {
      throw new Error('Insufficient paramaeters to setSessionObj')
    }
  }

  get protocol() {
    if (typeof this._selectedProtocol === 'undefined') {
      // @ts-ignore
      if (this._responseHeader?.['wt-protocol']) {
        const match =
          // @ts-ignore
          this._responseHeader['wt-protocol'].match(/\s*"([^"]+)"\s*/)
        if (match) {
          this._selectedProtocol = match[1]
        } else {
          this._selectedProtocol = ''
        }
      }
    }
    if (typeof this._selectedProtocol === 'undefined') return ''
    return this._selectedProtocol
  }

  /**
   * @return {Promise<WebTransportConnectionStats>}
   */
  getStats() {
    if (this.legacyMode === false) {
      const stats = this.streamCreator?.stats
      return Promise.resolve({
        datagrams: {
          expiredIncoming: 0n,
          expiredOutgoing: 0n,
          droppedIncoming: 0n,
          lostOutgoing: stats?.datagramsLost || 0n
        },
        // non Datagram
        minRtt: Number(stats?.minRtt || 0),
        smoothedRtt: Number(stats?.smoothedRtt || 0),
        rttVariation: Number(stats?.rttVar || 0),
        estimatedSendRateBps: 0n,
        bytesSent: stats?.bytesSent || 0n,
        bytesReceived: stats?.bytesReceived || 0n,
        atSendCapacity: false
      })
    }
    if (this.objint == null) {
      throw new Error('this.objint not set')
    }
    const prom = new Promise((resolve, reject) => {
      this.resolveSessionStats.push(resolve)
      this.rejectSessionStats.push(reject)
    })
    this.objint.orderSessionStats()
    return prom
  }

  /**
   * @param {SessionStatsEvent} evt
   */
  onSessionStats({
    expiredOutgoing = 0,
    lostOutgoing = 0,
    // non Datagram
    minRtt = 0,
    smoothedRtt = 0,
    rttVariation = 0,
    estimatedSendRateBps
  }) {
    // TO BE removed
    const res = this.resolveSessionStats.pop()
    this.rejectSessionStats.pop()
    if (res)
      res({
        bytesSent: 0n,
        packetsSent: 0n,
        packetsLost: 0n,
        bytesReceived: 0n,
        packetsReceived: 0n,
        smoothedRtt,
        rttVariation,
        minRtt,
        estimatedSendRate: BigInt(estimatedSendRateBps),
        datagrams: {
          expiredIncoming: 0n,
          expiredOutgoing: BigInt(expiredOutgoing),
          droppedIncoming: 0n,
          lostOutgoing: BigInt(lostOutgoing)
        },
        atSendCapacity: false
      })
  }

  /**
   * @param {DatagramStatsEvent} evt
   */
  onDatagramStats({ expiredOutgoing = 0, lostOutgoing = 0 }) {
    // TO BE removed
    const res = this.resolveDatagramStats.pop()
    this.rejectDatagramStats.pop()
    if (res)
      res({
        expiredIncoming: 0n,
        expiredOutgoing: BigInt(expiredOutgoing),
        droppedIncoming: 0n,
        lostOutgoing: BigInt(lostOutgoing)
      })
  }

  notifySessionDraining() {
    if (this.objint == null) {
      throw new Error('this.objint not set')
    }
    this.objint.notifySessionDraining()
  }

  /**
   * @param {HttpWTStream} stream
   */
  addStreamObj(stream) {
    this.streamObjs.add(stream)
  }

  /**
   * @param {HttpWTStream} stream
   */
  removeStreamObj(stream) {
    this.streamObjs.delete(stream)
  }

  /**
   * @param {HttpWTStream} streamobj
   */
  addSendStream(streamobj) {
    this.sendStreams.add(streamobj.writable)
    this.sendStreamsController.add(streamobj.writableController)
  }

  /**
   * @param {HttpWTStream} streamobj
   */
  removeSendStream(streamobj) {
    this.sendStreams.delete(streamobj.writable)
    this.sendStreamsController.delete(streamobj.writableController)
    if (!streamobj.readable || !this.receiveStreams.has(streamobj.readable)) {
      this.streamObjs.delete(streamobj)
    }
  }

  /**
   * @param {HttpWTStream} streamobj
   */
  addReceiveStream(streamobj) {
    this.receiveStreams.add(streamobj.readable)
    this.receiveStreamsController.add(streamobj.readableController)
  }

  /**
   * @param {HttpWTStream} streamobj
   */
  removeReceiveStream(streamobj) {
    this.receiveStreams.delete(streamobj.readable)
    this.receiveStreamsController.delete(streamobj.readableController)
    if (!streamobj.writable || !this.sendStreams.has(streamobj.writable)) {
      this.streamObjs.delete(streamobj)
    }
  }

  /**
   * @param {WebTransportSendStreamOptions} [opts]
   * @returns {Promise<WebTransportBidirectionalStream>}
   */
  async createBidirectionalStream(opts) {
    if (this.state === 'closed' || this.state === 'failed')
      throw new DOMException(
        'Session is failed or closed and can not open streams',
        'InvalidStateError'
      )
    if (this.legacyMode === false) {
      const sendGroup = opts?.sendGroup || null // maybe replace, when implemented
      const sendOrder = opts?.sendOrder || 0

      if (!this.sessionControl || !this.streamCreator)
        throw new Error('Neither control or creator is set')

      const stream = await this.streamCreator.createBidirectionalStream({
        incremental: true,
        waitUntilAvailable: opts?.waitUntilAvailable || false,
        budget: this.sendBudget || 0,
        // @ts-ignore
        sendGroupId: sendGroup?._sendGroupId || 0n,
        sendOrder: sendOrder ?? 0,
        webtransportSession: this.sessionControl /* that is the session stream */
      })
      if (stream.pending) {
        await stream.ready
      }

      /** @type {NativeWebTransportStream} */
      let newstream
      // for Quiche we need to add a js wrapper
      // FIXME: this should go into a session class for the protocol
      if ('pullData' in stream) {
        // @ts-ignore REMOVE ignore one Http3QuicheStream is converted to non legacy
        newstream = new Http3QuicheStream({
          // @ts-ignore REMOVE ignore one Http3QuicheStream is converted to non legacy
          quicheStream: stream,
          unidirectional: false
        })
      } else {
        newstream = stream
      }
      const strobj = new HttpWTStream({
        object: newstream,
        parentobj: this,
        transport: this.parentobj,
        bidirectional: true,
        incoming: false,
        // @ts-ignore
        sendGroup: this._sendGroupIndex.get(sendGroup?._sendGroupId || 0n),
        sendOrder: sendOrder
      })
      this.addStreamObj(strobj)
      return strobj
    }

    if (this.objint == null) {
      throw new Error('this.objint not set')
    }
    if (this.objint.orderBidiStream) {
      /** @type {Promise<WebTransportBidirectionalStream>} */
      const prom = new Promise((resolve, reject) => {
        this.resolveBiDi.push(resolve)
        this.rejectBiDi.push(reject)
      })
      const notblocked = this.objint.orderBidiStream({
        sendGroup: opts?.sendGroup || null, // maybe replace, when implemented
        sendOrder: opts?.sendOrder || 0,
        waitUntilAvailable: opts?.waitUntilAvailable || false
      })
      if (!notblocked) {
        const rej = this.rejectBiDi.pop()
        this.resolveBiDi.pop()
        if (rej)
          rej(new DOMException('No streams available', 'QuotaExceededError'))
      }
      return prom
    } else if (this.objint.orderBidiStreamAsync) {
      const sendGroup = opts?.sendGroup || null // maybe replace, when implemented
      const sendOrder = opts?.sendOrder || 0
      const stream = await this.objint.orderBidiStreamAsync({
        sendGroup,
        sendOrder,
        waitUntilAvailable: opts?.waitUntilAvailable || false
      })
      /** @type {NativeWebTransportStream} */
      let newstream
      // for Quiche we need to add a js wrapper
      // FIXME: this should go into a session class for the protocol
      if ('pullData' in stream) {
        newstream = new Http3QuicheStream({
          quicheStream: stream,
          unidirectional: false
        })
      } else {
        newstream = stream
      }
      const strobj = new HttpWTStream({
        object: newstream,
        parentobj: this,
        transport: this.parentobj,
        bidirectional: true,
        incoming: false,
        // @ts-ignore
        sendGroup: this._sendGroupIndex.get(sendGroup?._sendGroupId || 0n),
        sendOrder: sendOrder
      })
      this.addStreamObj(strobj)
      return strobj
    } else {
      throw new Error(
        'Neither orderBidiStream or orderBidiStreamAsync implemented'
      )
    }
  }

  /**
   * @param {WebTransportSendStreamOptions} [opts]
   * @returns {Promise<WebTransportSendStream>}
   */
  async createUnidirectionalStream(opts) {
    if (this.state === 'closed' || this.state === 'failed')
      throw new DOMException(
        'Session is failed or closed and can not open streams',
        'InvalidStateError'
      )
    if (this.legacyMode === false) {
      const sendGroup = opts?.sendGroup || null // maybe replace, when implemented
      const sendOrder = opts?.sendOrder || 0

      if (!this.sessionControl || !this.streamCreator)
        throw new Error('Neither control or creator is set')

      const stream = await this.streamCreator.createUnidirectionalStream({
        incremental: true,
        waitUntilAvailable: opts?.waitUntilAvailable || false,
        budget: this.sendBudget || 0,
        // @ts-ignore
        sendGroupId: sendGroup?._sendGroupId || 0n,
        sendOrder: sendOrder ?? 0,
        webtransportSession: this.sessionControl /* that is the session stream */
      })
      if (stream.pending) {
        await stream.ready
      }

      /** @type {NativeWebTransportStream} */
      let newstream
      // for Quiche we need to add a js wrapper
      // FIXME: this should go into a session class for the protocol
      if ('pullData' in stream) {
        // @ts-ignore REMOVE ignore one Http3QuicheStream is converted to non legacy
        newstream = new Http3QuicheStream({
          // @ts-ignore REMOVE ignore one Http3QuicheStream is converted to non legacy
          quicheStream: stream,
          unidirectional: true
        })
      } else {
        newstream = stream
      }
      const strobj = new HttpWTStream({
        object: newstream,
        parentobj: this,
        transport: this.parentobj,
        bidirectional: false,
        incoming: false,
        // @ts-ignore
        sendGroup: this._sendGroupIndex.get(sendGroup?._sendGroupId || 0n),
        sendOrder: sendOrder
      })
      this.addStreamObj(strobj)
      return strobj.writable
    }
    if (this.objint == null) {
      throw new Error('this.objint not set')
    }
    if (this.objint.orderUnidiStream) {
      /** @type {Promise<WebTransportSendStream>} */
      const prom = new Promise((resolve, reject) => {
        this.resolveUniDi.push(resolve)
        this.rejectUniDi.push(reject)
      })
      const notblocked = this.objint.orderUnidiStream({
        sendGroup: opts?.sendGroup || null, // maybe replace, when implemented
        sendOrder: opts?.sendOrder || 0,
        waitUntilAvailable: opts?.waitUntilAvailable || false
      })
      if (!notblocked) {
        const rej = this.rejectUniDi.pop()
        this.resolveUniDi.pop()
        if (rej)
          rej(new DOMException('No streams available', 'QuotaExceededError'))
      }
      return prom
    } else if (this.objint.orderUnidiStreamAsync) {
      const sendGroup = opts?.sendGroup || null // maybe replace, when implemented
      const sendOrder = opts?.sendOrder || 0
      const stream = await this.objint.orderUnidiStreamAsync({
        sendGroup, // maybe replace, when implemented
        sendOrder,
        waitUntilAvailable: opts?.waitUntilAvailable || false
      })
      /** @type {NativeWebTransportStream} */
      let newstream
      // for Quiche we need to add a js wrapper
      // FIXME: this should go into a session class for the protocol
      if ('pullData' in stream) {
        newstream = new Http3QuicheStream({
          quicheStream: stream,
          unidirectional: true
        })
      } else {
        newstream = stream
      }
      const strobj = new HttpWTStream({
        object: newstream,
        parentobj: this,
        transport: this.parentobj,
        bidirectional: false,
        incoming: false,
        // @ts-ignore
        sendGroup: this._sendGroupIndex.get(sendGroup?._sendGroupId || 0n),
        sendOrder: sendOrder
      })
      this.addStreamObj(strobj)
      return strobj.writable
    } else {
      throw new Error(
        'Neither orderUnidiStream or orderunidiStreamAsync implemented'
      )
    }
  }

  /**
   * @param {object} [closeInfo]
   * @param {number} closeInfo.closeCode
   * @param {string} closeInfo.reason
   * @returns {void}
   */
  close(closeInfo) {
    log('closeinfo', closeInfo)
    if (this.state === 'closed' || this.state === 'failed') return
    if (this.legacyMode === true) {
      if (this.objint) {
        this.objint.close({
          code: closeInfo?.closeCode ?? 0,
          reason: (closeInfo?.reason ?? '').substring(0, 1023)
        })
      }
    } else if (this.legacyMode === false) {
      // TODO move to inner
      this.closeInt?.({
        code: closeInfo?.closeCode ?? 0,
        reason: (closeInfo?.reason ?? '').substring(0, 1023)
      })
    }
  }

  /**
   * @returns {WebTransportSendGroup}
   */
  createSendGroup() {
    if (this.state === 'closed' || this.state === 'failed')
      throw new Error('InvalidState')
    const _sendGroupId = this._sendGroupNum++
    const sendGroup = {
      _sendGroupId,
      getStats: async () => {
        // TODO implement
        return {
          bytesWritten: 0,
          bytesSent: 0,
          bytesAcknowledged: 0
        }
      }
    }
    this._sendGroupIndex.set(_sendGroupId, sendGroup)
    return sendGroup
  }
  /**
   * @param {{protocol?: string}} arg
   **/
  onReady({ protocol }) {
    if (protocol) this._selectedProtocol = protocol
    this.state = 'connected'
    if (!this.reliable) this.reliability = 'supports-unreliable'
    else this.reliability = 'reliable-only'
    setTimeout(() => {
      if (this.readyResolve) {
        this.readyResolve()
      }
      delete this.readyResolve
    }, 0)
  }

  /**
   * @param {SessionCloseEvent} args
   */
  onClose(args) {
    if (this.objint) delete this.objint // not valid any more
    if (this.sessionControl) delete this.sessionControl
    if (this.streamCreator) delete this.streamCreator

    if (this.state !== 'connected' && this.state !== 'draining') {
      log.error(
        'session was closed before state was "connected" - it was "%s"',
        this.state
      )
      this.state = 'failed'

      // make sure the event loop can still exit
      if (this.closeHook) {
        this.closeHook()
        delete this.closeHook
      }

      // closed before connected
      const error = new WebTransportError('Opening handshake failed.')
      this.readyReject(error)
      this.closedReject(error)
      return
    }

    log('onClose')
    // TODO similar mechanism for Streams
    // this.streamObjs.forEach((ele) => ele.finalDrain())

    const error = new WebTransportError('Session closed')

    for (const rej of this.rejectBiDi) rej(error)
    for (const rej of this.rejectUniDi) rej(error)
    for (const rej of this.rejectSessionStats) rej(error)
    for (const rej of this.rejectDatagramStats) rej(error)

    this.resolveBiDi = []
    this.resolveUniDi = []
    this.rejectBiDi = []
    this.rejectUniDi = []

    this.resolveSessionStats = []
    this.rejectSessionStats = []
    this.resolveDatagramStats = []
    this.rejectDatagramStats = []

    this.incomBiDiController?.close()
    delete this.incomBiDiController
    this.incomUniDiController?.close()
    delete this.incomUniDiController
    ;(
      this.incomDatagramController_ || this.incomDatagramControllerBytes_
    )?.close()
    delete this.incomDatagramController_
    delete this.incomDatagramControllerBytes_
    // this.outgoDatagramController.error(errorcode)
    this.state = 'closed'

    const wtError = new WebTransportError(
      `Session closed (on process ${pid}) with code ` +
        args.errorcode +
        ' and reason ' +
        args.error
    )

    this.sendStreamsController.forEach((ele) => ele.error(wtError))
    this.receiveStreamsController.forEach((ele) => ele.error(wtError))

    this.streamObjs.forEach((ele) => (ele.readableclosed = true))

    this.sendStreams.clear()
    this.receiveStreams.clear()
    this.sendStreamsController.clear()
    this.receiveStreamsController.clear()
    this.streamObjs.clear()

    if (this.closedResolve)
      this.closedResolve({
        closeCode: args.errorcode,
        reason: args.error ? args.error : ''
      })
    if (this.closeHook) {
      this.closeHook()
      delete this.closeHook
    }
  }

  /**
   * @param {NewStreamEvent} args
   */
  onStream(args) {
    if (this.state === 'closed' || this.state === 'failed') {
      log('received stream after session closing')
      if (args.bidirectional || args.incoming) args.stream.stopSending(0)
      if (args.bidirectional || !args.incoming) args.stream.resetStream(0)
      return
    }
    /** @type {NativeWebTransportStream} */
    let newstream
    // for Quiche we need to add a js wrapper
    // FIXME: this should go into a session class for the protocol
    if ('pullData' in args.stream) {
      newstream = new Http3QuicheStream({
        quicheStream: args.stream,
        unidirectional: !args.bidirectional
      })
    } else {
      newstream = args.stream
    }

    const strobj = new HttpWTStream({
      object: newstream,
      parentobj: this,
      transport: this.parentobj,
      bidirectional: args.bidirectional,
      incoming: args.incoming,
      sendGroup: this._sendGroupIndex.get(args.sendGroupId || 0n),
      sendOrder: args.sendOrder
    })
    this.addStreamObj(strobj)
    if (args.incoming) {
      if (args.bidirectional) {
        this.incomBiDiController?.enqueue(strobj)
      } else {
        this.incomUniDiController?.enqueue(strobj.readable)
      }
    } else {
      if (args.bidirectional) {
        if (this.resolveBiDi.length === 0)
          throw new Error('Got bidirectional stream without asking for it')
        this.rejectBiDi.shift()
        const curres = this.resolveBiDi.shift()

        if (
          curres != null &&
          strobj.readable != null &&
          strobj.writable != null
        ) {
          curres({
            readable: strobj.readable,
            writable: strobj.writable
          })
        }
      } else {
        if (this.resolveUniDi.length === 0)
          throw new Error('Got unidirectional stream without asking for it')
        this.rejectUniDi.shift()
        const curres = this.resolveUniDi.shift()

        if (curres != null && strobj.writable != null) {
          curres(strobj.writable)
        }
      }
    }
  }

  /**
   * @param {DatagramReceivedEvent} args
   */
  onDatagramReceived(args) {
    log('datagram received', args.datagram)
    if (this.state === 'closed' || this.state === 'failed') {
      log('datagram dropped, session in wrong state')
      return
    }
    // streams spec says zero length chunk on byob stream is illegal
    if (
      args.datagram.byteLength === 0 &&
      this.datagramsReadableMode_ === 'bytes'
    ) {
      log('zerolength datagram dropped for a byte stream')
      return
    }
    // console.log('datagram received', args.datagram, Date.now())
    if (this.incomDatagramControllerBytes_?.byobRequest) {
      /** @type {ReadableStreamBYOBRequest} */
      const byob = this.incomDatagramControllerBytes_.byobRequest
      /** @type {Uint8Array} */
      // @ts-ignore
      const view = byob?.view
      // @ts-ignore
      if (!(view instanceof Uint8Array))
        throw new Error('byob view is not a Uint8Array')
      if (view.byteLength < args.datagram.byteLength) {
        throw new Error('supplied view is not large enough.')
      }
      const destview = new Uint8Array(
        view.buffer,
        0 + view.byteOffset,
        args.datagram.byteLength
      )
      destview.set(args.datagram)
      byob.respond(args.datagram.byteLength)
    } else {
      ;(
        this.incomDatagramController_ || this.incomDatagramControllerBytes_
      )?.enqueue(new Uint8Array(args.datagram))
    }
  }

  /**
   * @param {GoawayReceivedEvent} args
   */
  // eslint-disable-next-line no-unused-vars
  onGoAwayReceived(args) {
    if (this.state === 'closed' || this.state === 'failed') return // no sense to drain with no connection
    if (this.drainingResolve) this.drainingResolve(undefined)
    this.state = 'draining'
  }

  get peerAddress() {
    return this.peerAddress_
  }
}
