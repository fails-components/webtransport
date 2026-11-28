import { Http2CapsuleParser } from './capsuleparser.js'
import { setupNodejsParser } from '../capsulesessionfactory.js'
import { WebSocketParser } from './websocketparser.js'

setupNodejsParser({
  Http2CapsuleParser,
  WebSocketParser
})

export { Http2WebTransportClient } from './client.js'
export { Http2WebTransportServer } from './server.js'
