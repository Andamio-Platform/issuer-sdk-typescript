// Round trip: a proof from the browser package's browser-wallet signer, produced
// through a mocked CIP-30 wallet whose data signature is a real ed25519 CIP-8
// signature, must be accepted by `signIn.verify`. This lives in the server
// package because issuer-browser must not depend on the server, not even in a
// test. The browser code is imported by relative path, and only its wallet
// adapter, not the UTXOS SDK, so this runs under Node.
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { createRequire } from "node:module";

import {
  buildEnterpriseAddress,
  Cardano,
  Ed25519PrivateKey,
  signData,
} from "@meshsdk/core-cst";

import { createBrowserWalletSigner } from "../../issuer-browser/src/browser-wallet.js";
import {
  blake2bHex,
  installCip30Wallet,
  removeCip30Wallets,
} from "../../issuer-browser/src/test/fixtures.js";

import { signIn } from "./signin.js";

const WALLET = "roundtrip";
const NONCE = "andamio-sign-in-nonce-7f3a";

/** A real ed25519 key and the enterprise address its key hash makes (preprod). */
function keyAndAddress(seedHex: string): {
  key: Ed25519PrivateKey; // gitleaks:allow (a type, not a value)
  address: Cardano.Address;
  bech32: string;
} {
  const key = Ed25519PrivateKey.fromNormalHex(seedHex as never);
  const publicHex = key.toPublic().hex();
  const keyHash = blake2bHex(publicHex, 28);
  const enterprise = buildEnterpriseAddress(0, keyHash as never).toAddress();
  return { key, address: enterprise, bech32: enterprise.toBech32() };
}

beforeAll(async () => {
  // Ed25519 key derivation in the SDK waits for libsodium to load.
  const libsodium = createRequire(import.meta.url)(
    "libsodium-wrappers-sumo",
  ) as { ready: Promise<void> };
  await libsodium.ready;
});

beforeEach(() => {
  // The browser adapter reads `window.cardano`; Node has no `window`.
  vi.stubGlobal("window", globalThis);
});

afterEach(() => {
  removeCip30Wallets();
  vi.unstubAllGlobals();
});

describe("browser-wallet signIn against signIn.verify", () => {
  it("accepts the proof a mocked CIP-30 wallet produces", async () => {
    const { key, bech32 } = keyAndAddress("11".repeat(32));
    const api = installCip30Wallet(WALLET, {
      networkId: 0,
      used: [bech32],
      change: bech32,
    });
    // What a CIP-30 wallet does with a COSE_Sign1 over the payload, signed with its own key.
    api.signData.mockImplementation(
      async (address: string, payloadHex: string) =>
        signData(payloadHex, {
          address: Cardano.Address.fromBech32(address),
          key,
        }),
    );
    const signer = createBrowserWalletSigner({
      network: "preprod",
      walletId: WALLET,
      address: bech32,
    });
    await signer.connect();

    const proof = await signer.signIn(NONCE);

    expect(
      signIn.verify(
        proof,
        { nonce: NONCE, expires_at: "9999-12-31T23:59:59.000Z" },
        { network: "preprod" },
      ),
    ).toEqual({
      ok: true,
      address: bech32,
    });
  });

  it("refuses the same proof when the nonce differs", async () => {
    const { key, bech32 } = keyAndAddress("22".repeat(32));
    const api = installCip30Wallet(WALLET, {
      networkId: 0,
      used: [bech32],
      change: bech32,
    });
    api.signData.mockImplementation(
      async (address: string, payloadHex: string) =>
        signData(payloadHex, {
          address: Cardano.Address.fromBech32(address),
          key,
        }),
    );
    const signer = createBrowserWalletSigner({
      network: "preprod",
      walletId: WALLET,
      address: bech32,
    });
    await signer.connect();
    const proof = await signer.signIn(NONCE);

    expect(
      signIn.verify(
        proof,
        { nonce: "another-nonce", expires_at: "9999-12-31T23:59:59.000Z" },
        { network: "preprod" },
      ),
    ).toEqual({ ok: false, reason: "nonce_mismatch" });
  });
});
