import debug from 'debug'

/**
 * @typedef {((formatter: any, ...args: any[]) => void) & {
 *   error: (formatter: any, ...args: any[]) => void,
 *   trace: (formatter: any, ...args: any[]) => void
 * }} Logger
 */

/**
 * @param {string} name
 * @returns {Logger}
 */
export function logger(name) {
  const dtrace = !!(typeof process === 'undefined' || process.env.DEBUG_TRACE)
  return Object.assign(debug(name), {
    error: debug(`${name}:error`),
    trace: dtrace ? debug(`${name}:trace`) : () => {}
  })
}
