/** @type {Promise<any> | undefined} */
let quicheModulePromise

/**
 * Lazily loads the optional @fails-components/webtransport-transport-http3-quiche package.
 * @returns {Promise<any>}
 */
export function loadQuiche() {
  if (!quicheModulePromise) {
    quicheModulePromise = import(
      // @ts-ignore
      '@fails-components/webtransport-transport-http3-quiche'
    )
  }
  return quicheModulePromise
}
