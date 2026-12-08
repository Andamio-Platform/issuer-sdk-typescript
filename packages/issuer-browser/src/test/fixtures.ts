// Test-only helpers: real Cardano transaction CBOR built by cardano-sdk, real
// ed25519 keys, and a CIP-30 wallet mock injected at `globalThis.cardano`. Never
// shipped: package.json `files` and tsconfig.build.json both exclude src/test.
import { generateKeyPairSync, sign as edSign } from "node:crypto";
import { vi } from "vitest";

import {
  buildEnterpriseAddress,
  Crypto,
  Cardano,
  Serialization,
  TxCBOR,
} from "@meshsdk/core-cst";

export type Network = "mainnet" | "preprod";

/** An enterprise address on the given network, with a made-up key hash. */
export function enterpriseAddress(
  network: Network,
  keyHashByte: string,
): string {
  return buildEnterpriseAddress(
    network === "mainnet" ? 1 : 0,
    keyHashByte.repeat(28) as Parameters<typeof buildEnterpriseAddress>[1],
  )
    .toAddress()
    .toBech32();
}

/** The raw address bytes as hex, which is what a CIP-30 wallet returns. */
export function addressHex(bech32: string): string {
  return Cardano.Address.fromBech32(bech32).toBytes();
}

/** A real, unsigned transaction (empty witness set), built and serialized by cardano-sdk. */
export function unsignedTx(payTo: string): string {
  return Serialization.Transaction.fromCore({
    // The id is metadata, not part of the serialized bytes.
    id: Cardano.TransactionId("ef".repeat(32)),
    body: {
      inputs: [{ txId: Cardano.TransactionId("cd".repeat(32)), index: 0 }],
      outputs: [
        {
          address: Cardano.PaymentAddress(payTo),
          value: { coins: 2_000_000n },
        },
      ],
      fee: 170_000n,
    },
    witness: { signatures: new Map() },
    isValid: true,
  }).toCbor();
}

/** The body bytes of a transaction, exactly as serialized inside it. */
export function bodyHexOf(tx: string): string {
  return Serialization.Transaction.fromCbor(TxCBOR(tx)).body().toCbor();
}

export interface TestKey {
  /** The 32-byte public key, hex. */
  publicKeyHex: string;
  /** ed25519 signature over `message`, hex. */
  sign(message: Uint8Array): string;
}

export function testKey(): TestKey {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const raw = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
  return {
    publicKeyHex: Buffer.from(raw).toString("hex"),
    sign: (message) => edSign(null, message, privateKey).toString("hex"),
  };
}

/** Blake2b of the given hex bytes, `bytes` long, as hex. */
export function blake2bHex(bytesHex: string, bytes: number): string {
  return Buffer.from(
    Crypto.blake2b(bytes).update(Buffer.from(bytesHex, "hex")).digest(),
  ).toString("hex");
}

function blake2b256(bodyHex: string): string {
  return blake2bHex(bodyHex, 32);
}

/** The vkey witness a key adds to a transaction: its signature over blake2b-256 of the body. */
export function vkeyWitnessFor(tx: string, key: TestKey): [string, string] {
  const digest = blake2b256(bodyHexOf(tx));
  return [key.publicKeyHex, key.sign(Buffer.from(digest, "hex"))];
}

/** A CBOR witness set holding the given vkey witnesses, as CIP-30 `signTx` returns it. */
export function witnessSetHex(witnesses: Array<[string, string]>): string {
  return Serialization.TransactionWitnessSet.fromCore({
    signatures: new Map(witnesses as Array<[never, never]>),
  }).toCbor();
}

export interface Cip30Api {
  getNetworkId: ReturnType<typeof vi.fn>;
  getUsedAddresses: ReturnType<typeof vi.fn>;
  getChangeAddress: ReturnType<typeof vi.fn>;
  signTx: ReturnType<typeof vi.fn>;
  signData: ReturnType<typeof vi.fn>;
}

/**
 * Injects a CIP-30 wallet at `cardano[id]` on the global object and returns its API object.
 * `enable` resolves to that object, as in CIP-30. Addresses are given as bech32
 * and returned as hex, which is what the wire format carries.
 */
export function installCip30Wallet(
  id: string,
  options: {
    networkId: 0 | 1;
    used: string[];
    change: string;
    enableError?: unknown;
  },
): Cip30Api {
  const api: Cip30Api = {
    getNetworkId: vi.fn(async () => options.networkId),
    getUsedAddresses: vi.fn(async () => options.used.map(addressHex)),
    getChangeAddress: vi.fn(async () => addressHex(options.change)),
    signTx: vi.fn(),
    signData: vi.fn(),
  };
  (globalThis as unknown as { cardano: Record<string, unknown> }).cardano = {
    ...((globalThis as unknown as { cardano?: object }).cardano ?? {}),
    [id]: {
      name: id,
      icon: "data:,",
      apiVersion: "0.1.0",
      enable: vi.fn(async () => {
        if (options.enableError !== undefined) throw options.enableError;
        return api;
      }),
    },
  };
  return api;
}

export function removeCip30Wallets(): void {
  delete (globalThis as unknown as { cardano?: unknown }).cardano;
}
