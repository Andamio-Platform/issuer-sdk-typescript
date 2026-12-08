// Stands in for @meshsdk/bitcoin. UTXOS imports two names from it:
//   - `resolveAddress`: kept, as in @meshsdk/bitcoin 1.9.0-beta.89 (Apache-2.0).
//     It derives a p2wpkh address from a public key with bitcoinjs-lib and
//     needs no elliptic-curve library, unlike the package's root module.
//   - `EmbeddedWallet`: UTXOS constructs one on every enable and assigns its
//     own methods to it; it never calls the class's methods. Any other method
//     throws, naming what is missing.
import { networks, payments } from "bitcoinjs-lib";
import { Buffer } from "buffer";

export function resolveAddress(publicKey, network) {
  const p2wpkh = payments.p2wpkh({
    pubkey:
      typeof publicKey === "string" ? Buffer.from(publicKey, "hex") : publicKey,
    network:
      network === "mainnet"
        ? networks.bitcoin
        : network === "testnet"
          ? networks.testnet
          : network,
  });
  if (!p2wpkh?.address) {
    throw new Error("Address is not initialized.");
  }
  const pubKeyHex = Buffer.isBuffer(publicKey)
    ? publicKey.toString("hex")
    : publicKey;
  return {
    address: p2wpkh.address,
    publicKey: pubKeyHex,
    purpose: "payment",
    addressType: "p2wpkh",
  };
}

export class EmbeddedWallet {
  constructor(options) {
    this.options = options;
    return new Proxy(this, {
      get(target, name, receiver) {
        // Not a thenable: UTXOS returns the wallet from an async function.
        if (name in target || name === "then" || typeof name === "symbol") {
          return Reflect.get(target, name, receiver);
        }
        return () => {
          throw new Error(
            `EmbeddedWallet.${name} is not part of @andamio/issuer-browser`,
          );
        };
      },
    });
  }
}
