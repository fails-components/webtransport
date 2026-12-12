'use strict'
const capsuleApi = require('./index.js')
const { Http2CapsuleParser } = require('./parser/node/capsuleparser.js')
const { WebSocketParser } = require('./parser/node/websocketparser.js')
const { BrowserParser } = require('./parser/browser/browserparser.js')

capsuleApi.setupNodejsParser({
  Http2CapsuleParser,
  WebSocketParser
})
capsuleApi.setupBrowserParser({ BrowserParser })

module.exports = { ...require('./index.js') }
