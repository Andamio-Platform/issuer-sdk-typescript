// Stands in for libsodium-wrappers-sumo. Only @cardano-sdk/crypto's key
// operations (Ed25519, BIP32 derivation) use libsodium, and the signers never
// run them: the wallets hold the keys. `ready` resolves, so module setup that
// awaits it goes on; any other use throws, naming what is missing.
const missing = (name) => () => {
  throw new Error(`libsodium ${name} is not part of @andamio/issuer-browser`);
};

export default new Proxy(
  {},
  {
    get(_target, name) {
      if (name === "ready") return Promise.resolve();
      // Not a thenable, so awaiting the module or the object is safe.
      if (name === "then" || typeof name === "symbol") return undefined;
      return missing(name);
    },
  },
);
