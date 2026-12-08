// Browser stand-in for Node's `crypto`, covering only what the bundled SDKs
// call. Random bytes come from Web Crypto. The synchronous hashing and
// key-derivation calls throw, since no browser API offers them synchronously.
const webcrypto = globalThis.crypto;

function randomFillSync(buffer) {
  webcrypto.getRandomValues(buffer);
  return buffer;
}

function randomBytes(size) {
  return webcrypto.getRandomValues(new Uint8Array(size));
}

function unsupported(name) {
  return () => {
    throw new Error(`crypto.${name} is not available in the browser bundle`);
  };
}

const createHash = unsupported("createHash");
const pbkdf2Sync = unsupported("pbkdf2Sync");

export { createHash, pbkdf2Sync, randomBytes, randomFillSync, webcrypto };
export default {
  createHash,
  pbkdf2Sync,
  randomBytes,
  randomFillSync,
  webcrypto,
};
