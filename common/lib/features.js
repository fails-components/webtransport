'use strict';

let canByteStream_ = true;
try {
  // @ts-ignore
  // eslint-disable-next-line no-unused-vars
  const teststream = new ReadableStream({
    // @ts-ignore
    start: (

      /** @type {ReadableByteStreamController} */ controller,
    ) => {},
    type: 'bytes',
  });
  // eslint-disable-next-line no-unused-vars
} catch (error) {
  canByteStream_ = false;
}

module.exports = {
  canByteStream: canByteStream_,
};
