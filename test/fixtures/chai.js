import chai from 'chai'
import dirtyChai from 'dirty-chai'
import chaiAsPromised from 'chai-as-promised'

chai.use(dirtyChai)
chai.use(chaiAsPromised)

export const expect = chai.expect

/**
 * @param {() => void} fn
 * @param {string} name
 */
export function expectDOMException(fn, name) {
  let caught
  try {
    fn()
  } catch (err) {
    caught = err
  }
  expect(caught).to.be.instanceOf(DOMException)
  expect(caught).to.have.property('name', name)
}

/**
 * @param {Promise<any>} promise
 * @param {string} name
 */
export async function expectRejectsDOMException(promise, name) {
  let caught
  try {
    await promise
  } catch (err) {
    caught = err
  }
  expect(caught).to.be.instanceOf(DOMException)
  expect(caught).to.have.property('name', name)
}
