export const nodeNativeAvailable =
  Boolean(process?.versions?.openssl) &&
  !process?.env?.NODE_SKIP_CRYPTO &&
  // @ts-ignore
  !!process?.features?.quic &&
  parseInt(process?.versions?.node?.split?.('.')?.[0], 10) >= 27

/**
 * Dynamically imports a Node.js native QUIC module when supported.
 * @param {() => Promise<any>} importer
 * @returns {Promise<any | undefined>}
 */
async function loadNodeNative(importer) {
  if (!nodeNativeAvailable) {
    console.log('Node native support for quic and http3 is not available')
    return undefined
  }
  try {
    return await importer()
  } catch (err) {
    console.warn('Feature is flagged but failed to load:', err)
    return undefined
  }
}

/**
 * @returns {Promise<typeof import('../nodeclient/http3native/index.js') | undefined>}
 */
export function loadNodeNativeClient() {
  return loadNodeNative(() => import('../nodeclient/http3native/index.js'))
}

/**
 * @returns {Promise<typeof import('../nodeserver/http3native/index.js') | undefined>}
 */
export function loadNodeNativeServer() {
  return loadNodeNative(() => import('../nodeserver/http3native/index.js'))
}
