import { Http2CapsuleParser } from './parser/node/capsuleparser.js'
import { WebSocketParser } from './parser/node/websocketparser.js'
import { BrowserParser } from './parser/browser/browserparser.js'
import * as capsuleApi from './index.js'

capsuleApi.setupNodejsParser({
  Http2CapsuleParser,
  WebSocketParser
})
capsuleApi.setupBrowserParser({ BrowserParser })

export * from './index.js'
