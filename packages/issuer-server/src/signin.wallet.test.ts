// Signs with Mesh's CIP-8 `signData` and checks the proof with `signIn.verify`,
// so a change in either side that breaks wallet interop fails here. Mesh is a
// devDependency only: nothing in the published package imports it.
import {
  Bip32PrivateKey,
  buildBaseAddress,
  buildEnterpriseAddress,
  buildKeys,
  Crypto,
  Hash28ByteBase16,
  deserializeAddress,
  signData,
} from "@meshsdk/core-cst";
import { describe, expect, it } from "vitest";

import { signIn } from "./signin.js";

const DOMAIN = "app.example.test";
// The wallet root of a fixed test mnemonic: 24 words, "abandon" … "art", whose
// entropy is 32 zero bytes. Derived as Mesh's `resolvePrivateKey` derives it.
await Crypto.ready();
const root = Bip32PrivateKey.fromBip39Entropy(Buffer.alloc(32), "").hex();
const { paymentKey, stakeKey } = buildKeys(root, 0, 0);
const paymentHash = Hash28ByteBase16(paymentKey.toPublic().hash().hex());
const stakeHash = Hash28ByteBase16(stakeKey.toPublic().hash().hex());

const PREPROD = 0;
const MAINNET = 1;

const addresses = [
  {
    name: "a base address",
    build: (network: number) =>
      buildBaseAddress(network, paymentHash, stakeHash).toAddress().toBech32(),
  },
  {
    name: "an enterprise address",
    build: (network: number) =>
      buildEnterpriseAddress(network, paymentHash).toAddress().toBech32(),
  },
];

/** The CIP-30 `signData` answer for `nonce`, as a wallet returns it: the payload is hex. */
function walletProof(address: string, nonce: string) {
  const { key, signature } = signData(
    Buffer.from(nonce, "utf8").toString("hex"),
    { key: paymentKey, address: deserializeAddress(address) },
  );
  return { address, signature, key };
}

describe("Mesh signData against signIn.verify", () => {
  it.each(addresses)(
    "accepts $name on preprod, returned in lowercase",
    ({ build }) => {
      const address = build(PREPROD);
      const issued = signIn.challenge({ domain: DOMAIN });
      expect(
        signIn.verify(walletProof(address, issued.nonce), issued, {
          network: "preprod",
        }),
      ).toEqual({ ok: true, address: address.toLowerCase() });
    },
  );

  it("refuses a preprod proof checked as mainnet with wrong_network", () => {
    const address = addresses[0]!.build(PREPROD);
    const issued = signIn.challenge({ domain: DOMAIN });
    expect(
      signIn.verify(walletProof(address, issued.nonce), issued, {
        network: "mainnet",
      }),
    ).toEqual({ ok: false, reason: "wrong_network" });
  });

  it("refuses a mainnet proof checked as preprod with wrong_network", () => {
    const address = addresses[0]!.build(MAINNET);
    const issued = signIn.challenge({ domain: DOMAIN });
    expect(
      signIn.verify(walletProof(address, issued.nonce), issued, {
        network: "preprod",
      }),
    ).toEqual({ ok: false, reason: "wrong_network" });
  });
});
