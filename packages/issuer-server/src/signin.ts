import {
  createPublicKey,
  randomBytes,
  timingSafeEqual,
  verify as verifySignature,
} from "node:crypto";

import { blake2b } from "@noble/hashes/blake2.js";
import { decode, encode } from "cborg";

import { bech32Decode, fromWords } from "./bech32.js";

/** The network an address must be on. */
export type SignInNetwork = "mainnet" | "preprod";

/** Whether a value is a sign-in network name. Pass a network from `config()` through it before `verify`. */
export function isSignInNetwork(value: unknown): value is SignInNetwork {
  return value === "mainnet" || value === "preprod";
}

/** A nonce the integrator issued for one sign-in. */
export interface SignInChallenge {
  /** The text the wallet signs, exactly. */
  nonce: string;
  /** When the nonce stops being accepted, as ISO 8601. */
  expires_at: string;
}

/** What the browser sends back: the wallet's CIP-30 `signData` answer. */
export interface SignInProof {
  /** The bech32 address the wallet signed for. */
  address: string;
  /** The COSE_Sign1 from `signData`, hex. */
  signature: string;
  /** The COSE_Key from `signData`, hex. */
  key: string;
}

export type SignInFailure =
  | "expired"
  | "nonce_mismatch"
  | "malformed"
  | "bad_signature"
  | "address_mismatch"
  | "unsupported_address"
  | "wrong_network";

export type SignInResult =
  { ok: true; address: string } | { ok: false; reason: SignInFailure };

const DEFAULT_TTL_MS = 5 * 60 * 1000;
const DEFAULT_STATEMENT = "This proves the wallet is yours and moves no funds.";
const NETWORK_NIBBLE: Record<SignInNetwork, number> = {
  mainnet: 1,
  preprod: 0,
};
// The human-readable part that goes with each network nibble.
const HRP_FOR_NIBBLE: Record<number, string> = { 1: "addr", 0: "addr_test" };
// Address header types with a key payment credential, and each one's length.
const ADDRESS_LENGTH: Record<number, number> = { 0: 57, 2: 57, 6: 29 };
const EDDSA = -8;
const OKP = 1;
const ED25519 = 6;
// The 14 encodings of the 8 small-order Ed25519 points (those whose order
// divides 8), including the aliases whose y is at or above the field prime,
// with the sign bit (the top bit of the last byte) cleared: 7 values. A key
// that encodes one of these points makes forgeries easy, so it is refused.
const SMALL_ORDER_KEYS = new Set([
  "0000000000000000000000000000000000000000000000000000000000000000",
  "0100000000000000000000000000000000000000000000000000000000000000",
  "26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05",
  "c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a",
  "ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f",
  "edffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f",
  "eeffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f",
]);

/** Raised inside `verify` to stop at the first failed check. */
class Rejected extends Error {
  constructor(readonly reason: SignInFailure) {
    super(reason);
  }
}

function reject(reason: SignInFailure): never {
  throw new Rejected(reason);
}

/**
 * Whether the text holds a character the wallet would not show plainly: a C0
 * or C1 control (newlines included), a format character such as a
 * bidirectional override or a zero-width space, a line or paragraph
 * separator, or a lone surrogate.
 */
const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}]/u;
function hasHidden(text: string): boolean {
  return HIDDEN.test(text);
}

const isBytes = (value: unknown): value is Uint8Array =>
  value instanceof Uint8Array;

const isObject = (value: unknown): value is object =>
  typeof value === "object" && value !== null;

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}

function hexBytes(text: string): Uint8Array {
  if (!/^(?:[0-9a-fA-F]{2})*$/.test(text)) reject("malformed");
  return Uint8Array.from(Buffer.from(text, "hex"));
}

function decodeCbor(bytes: Uint8Array): unknown {
  try {
    return decode(bytes, { useMaps: true });
  } catch {
    return reject("malformed");
  }
}

/** The bytes of a bech32 address on `network`, after the checks that name its reason. */
function addressBytes(text: string, network: number): Uint8Array {
  const decoded = bech32Decode(text);
  if (!decoded) reject("malformed");
  const bytes = fromWords(decoded.words);
  if (!bytes || bytes.length === 0) reject("malformed");
  const type = (bytes[0] ?? 0) >> 4;
  const nibble = (bytes[0] ?? 0) & 0x0f;
  if (!(type in ADDRESS_LENGTH)) reject("unsupported_address");
  if (HRP_FOR_NIBBLE[nibble] !== decoded.hrp) reject("malformed");
  if (nibble !== network) reject("wrong_network");
  if (bytes.length !== ADDRESS_LENGTH[type]) reject("malformed");
  return bytes;
}

function publicKeyOf(x: Uint8Array): ReturnType<typeof createPublicKey> {
  try {
    return createPublicKey({
      key: {
        kty: "OKP",
        crv: "Ed25519",
        x: Buffer.from(x).toString("base64url"),
      },
      format: "jwk",
    });
  } catch {
    return reject("malformed");
  }
}

export const signIn = {
  /**
   * Issues a nonce for one sign-in. The integrator keeps it in the session
   * and passes it to `verify`. The wallet signs `nonce` exactly, as its
   * payload bytes (UTF-8). The SDK keeps no nonce store.
   *
   * The nonce names `domain`, the site the wallet is asked to sign in to, so a
   * signature for one site does not verify for another: `verify` compares the
   * signed text with the whole nonce. Give the site's own domain, e.g.
   * `app.example.com`. The text must be non-empty, with no control or format
   * characters, newlines, line separators or unpaired surrogates.
   *
   * The nonce reads `<domain> asks you to sign in. <statement> Nonce: <hex>`.
   * `statement` defaults to "This proves the wallet is yours and moves no
   * funds."; pass your own to tell the user what signing in is for. It has the
   * same rules as `domain`, and may not be only spaces.
   *
   * @param options.domain The site the nonce is issued for. Required.
   * @param options.statement The sentence between the domain and the nonce.
   * @param options.ttlMs How long the nonce is accepted. Defaults to 5 minutes.
   */
  challenge(options: {
    domain: string;
    statement?: string | undefined;
    ttlMs?: number;
  }): SignInChallenge {
    const { domain, statement = DEFAULT_STATEMENT } = options;
    if (typeof domain !== "string" || domain === "" || hasHidden(domain)) {
      throw new TypeError(
        "domain must be a non-empty string with no control or format characters, newlines, line separators or unpaired surrogates",
      );
    }
    if (
      typeof statement !== "string" ||
      statement.trim() === "" ||
      hasHidden(statement)
    ) {
      throw new TypeError(
        "statement must be a non-blank string with no control or format characters, newlines, line separators or unpaired surrogates",
      );
    }
    const ttl = options.ttlMs ?? DEFAULT_TTL_MS;
    if (!Number.isFinite(ttl) || ttl <= 0) {
      throw new TypeError("ttlMs must be a positive number");
    }
    return {
      nonce: `${domain} asks you to sign in. ${statement} Nonce: ${Buffer.from(randomBytes(32)).toString("hex")}`,
      expires_at: new Date(Date.now() + ttl).toISOString(),
    };
  },

  /**
   * Checks a wallet's signed nonce: the signature over `issued.nonce`, that
   * the key hashes to the address's payment credential, and that the address
   * is a key-payment address on `options.network`. Fails closed on anything
   * it does not recognise: a field of the wrong type is `malformed`, never a
   * thrown error.
   *
   * On success `address` is the bech32 address in lowercase, its canonical
   * form.
   *
   * The integrator must remove the nonce from its session before calling
   * this, so every attempt, passed or failed, uses the nonce up. Call it
   * before trusting `address`.
   *
   * `options.network` is typed, not checked at runtime. A network name from
   * `config()` should pass `isSignInNetwork` first.
   */
  verify(
    proof: SignInProof,
    issued: SignInChallenge,
    options: { network: SignInNetwork },
  ): SignInResult {
    if (!isObject(proof) || !isObject(issued) || !isObject(options)) {
      return { ok: false, reason: "malformed" };
    }
    if (
      typeof proof.address !== "string" ||
      typeof proof.signature !== "string" ||
      typeof proof.key !== "string" ||
      typeof issued.nonce !== "string" ||
      typeof issued.expires_at !== "string"
    ) {
      return { ok: false, reason: "malformed" };
    }
    try {
      return { ok: true, address: checkProof(proof, issued, options.network) };
    } catch (error) {
      if (error instanceof Rejected) return { ok: false, reason: error.reason };
      throw error;
    }
  },
};

function checkProof(
  proof: SignInProof,
  issued: SignInChallenge,
  network: SignInNetwork,
): string {
  const expiry = Date.parse(issued.expires_at);
  if (Number.isNaN(expiry)) reject("malformed");
  if (Date.now() >= expiry) reject("expired");

  const sign1: unknown = decodeCbor(hexBytes(proof.signature));
  if (!Array.isArray(sign1) || sign1.length !== 4) reject("malformed");
  const [protectedBytes, unprotected, payload, signature] = sign1 as unknown[];
  if (
    !isBytes(protectedBytes) ||
    !(unprotected instanceof Map) ||
    !isBytes(payload) ||
    !isBytes(signature)
  ) {
    reject("malformed");
  }
  // A hashed payload would sign a digest, not the nonce. Wallets send
  // `hashed: false`, which is the same as no flag.
  if (unprotected.has("hashed") && unprotected.get("hashed") !== false) {
    reject("malformed");
  }
  if (signature.length !== 64) reject("malformed");

  const claimed = addressBytes(proof.address, NETWORK_NIBBLE[network]);

  // An empty protected header decodes to nothing, so it is refused outright.
  if (protectedBytes.length === 0) reject("malformed");
  const header: unknown = decodeCbor(protectedBytes);
  if (!(header instanceof Map) || header.get(1) !== EDDSA) reject("malformed");
  const headerAddress = header.get("address");
  if (!isBytes(headerAddress)) reject("malformed");
  if (!equalBytes(headerAddress, claimed)) reject("address_mismatch");

  if (!equalBytes(payload, new TextEncoder().encode(issued.nonce))) {
    reject("nonce_mismatch");
  }

  const key: unknown = decodeCbor(hexBytes(proof.key));
  if (!(key instanceof Map) || key.get(1) !== OKP) reject("malformed");
  if (key.has(-1) && key.get(-1) !== ED25519) reject("malformed");
  const publicBytes = key.get(-2);
  if (!isBytes(publicBytes) || publicBytes.length !== 32) reject("malformed");
  const masked = Buffer.from(publicBytes);
  masked[31] = (masked[31] ?? 0) & 0x7f;
  if (SMALL_ORDER_KEYS.has(masked.toString("hex"))) reject("malformed");

  const publicKey = publicKeyOf(publicBytes);
  const sigStructure = encode([
    "Signature1",
    protectedBytes,
    new Uint8Array(0),
    payload,
  ]);
  if (!verifySignature(null, sigStructure, publicKey, signature)) {
    reject("bad_signature");
  }

  const keyHash = blake2b(publicBytes, { dkLen: 28 });
  if (!timingSafeEqual(keyHash, claimed.subarray(1, 29))) {
    reject("address_mismatch");
  }
  return proof.address.toLowerCase();
}
