'use strict'
const capsuleApi = require('./index.js')
const { BrowserParser } = require('./parser/browser/browserparser.js')

capsuleApi.setupBrowserParser({ BrowserParser })

module.exports = { ...require('./index.js') }
