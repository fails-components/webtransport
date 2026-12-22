import {
  validateDictionary,
  validateFunction,
  validateInteger,
  validateObject,
  validateOneOf,
  validateString
} from '@fails-components/webtransport-node-backports'
import { HttpWTSession } from './session.js'

export { WebTransportError } from './error.js'

/**
 * Creates a validated HttpWTSession instance.
 * @param {ConstructorParameters<typeof HttpWTSession>[0]} options
 * @returns {HttpWTSession}
 */
export function createHttpWTSession(options) {
  validateObject(options, 'options')
  if (options.onClientConnected !== undefined) {
    validateFunction(options.onClientConnected, 'options.onClientConnected')
  }
  if (options.control !== undefined) {
    validateObject(options.control, 'options.control')
  }
  if (options.creator !== undefined) {
    validateObject(options.creator, 'options.creator')
  }
  if (options.onSessionSetter !== undefined) {
    validateFunction(options.onSessionSetter, 'options.onSessionSetter')
  }
  if (options.header !== undefined) {
    validateDictionary(options.header, 'options.header')
  }
  if (options.userData !== undefined) {
    validateDictionary(options.userData, 'options.userData')
  }
  if (options.peerAddress !== undefined) {
    validateString(options.peerAddress, 'options.peerAddress')
  }
  if (options.datagramsReadableType !== undefined) {
    validateOneOf(
      options.datagramsReadableType,
      'options.datagramsReadableType',
      ['bytes']
    )
  }
  if (options.sendBudget !== undefined) {
    validateInteger(options.sendBudget, 'options.sendBudget', 0)
  }
  return new HttpWTSession(options)
}

/**
 * @typedef {import('./error.js').WebTransportErrorSource} WebTransportErrorSource
 * @typedef {import('./error.js').WebTransportErrorOptions} WebTransportErrorOptions
 *
 * @typedef {import('./session.js').WebTransportReliabilityMode} WebTransportReliabilityMode
 * @typedef {import('./session.js').WebTransportCongestionControl} WebTransportCongestionControl
 * @typedef {import('./session.js').WebTransportCloseInfo} WebTransportCloseInfo
 * @typedef {import('./session.js').WebTransportDatagramStats} WebTransportDatagramStats
 * @typedef {import('./session.js').WebTransportConnectionStats} WebTransportConnectionStats
 * @typedef {import('./session.js').WebTransportDatagramsWritable} WebTransportDatagramsWritable
 * @typedef {import('./session.js').WebTransportSendOptions} WebTransportSendOptions
 * @typedef {import('./session.js').WebTransportDatagramDuplexStream} WebTransportDatagramDuplexStream
 * @typedef {import('./session.js').WebTransportBidirectionalStream} WebTransportBidirectionalStream
 * @typedef {import('./session.js').WebTransportSendStreamOptions} WebTransportSendStreamOptions
 * @typedef {import('./session.js').WebTransportSession} WebTransportSession
 *
 * @typedef {import('./stream.js').WebTransportSendStreamStats} WebTransportSendStreamStats
 * @typedef {import('./stream.js').WebTransportSendGroup} WebTransportSendGroup
 * @typedef {import('./stream.js').WebTransportSendStream} WebTransportSendStream
 * @typedef {import('./stream.js').WebTransportReceiveStreamStats} WebTransportReceiveStreamStats
 * @typedef {import('./stream.js').WebTransportReceiveStream} WebTransportReceiveStream
 */
