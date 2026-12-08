// The jsdom environment gives tests a Uint8Array of its own, so the bytes Node
// and TextEncoder produce fail `instanceof` in cardano-sdk's encoders (bech32,
// CBOR). Browsers have one realm, so this only restores that for the tests.
Object.defineProperty(globalThis, "Uint8Array", {
  value: Object.getPrototypeOf(Buffer),
  configurable: true,
  writable: true,
});
