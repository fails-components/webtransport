import { Http2CapsuleParser } from '../capsule/parser/node/capsuleparser.js'
import { setupNodejsParser } from '../capsule/index.js'
import { WebSocketParser } from '../capsule/parser/node/websocketparser.js'

setupNodejsParser({
  Http2CapsuleParser,
  WebSocketParser
})

export { Http2WebTransportClient } from './client.js'
export { Http2WebTransportServer } from './server.js'
