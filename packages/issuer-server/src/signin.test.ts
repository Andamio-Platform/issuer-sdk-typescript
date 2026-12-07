import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";

import { blake2b } from "@noble/hashes/blake2.js";
import { encode } from "cborg";
import { describe, expect, it } from "vitest";

import { bech32Encode } from "./test/bech32-fixture.js";
import {
  isSignInNetwork,
  signIn,
  type SignInNetwork,
  type SignInProof,
} from "./signin.js";

const DOMAIN = "app.example.test";
const LABEL = `${DOMAIN} asks you to sign in. This proves the wallet is yours and moves no funds. Nonce: `;
const NONCE = `${LABEL}${"ab".repeat(32)}`;
const FUTURE = new Date(Date.now() + 60_000).toISOString();
const ISSUED = { nonce: NONCE, expires_at: FUTURE };

type Keys = { privateKey: KeyObject; publicBytes: Uint8Array };

function keys(): Keys {
  const pair = generateKeyPairSync("ed25519");
  const jwk = pair.publicKey.export({ format: "jwk" });
  return {
    privateKey: pair.privateKey,
    publicBytes: Uint8Array.from(Buffer.from(jwk.x ?? "", "base64url")),
  };
}

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");
const utf8 = (text: string) => new TextEncoder().encode(text);

function paymentHash(publicBytes: Uint8Array): Uint8Array {
  return blake2b(publicBytes, { dkLen: 28 });
}

/** A Cardano address: header nibbles, then the credential hashes. */
function addressBytes(
  type: number,
  network: number,
  payment: Uint8Array,
  rest?: Uint8Array,
): Uint8Array {
  const parts = [Uint8Array.of((type << 4) | network), payment];
  if (rest) parts.push(rest);
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function bech32(bytes: Uint8Array): string {
  const network = bytes[0]! & 0x0f;
  return bech32Encode(network === 1 ? "addr" : "addr_test", bytes);
}

interface SignOptions {
  /** The key that signs. */
  signer: Keys;
  /** The key the COSE_Key carries; defaults to the signer's. */
  keyed?: Keys;
  /** The address bytes the protected header carries. */
  header: Uint8Array;
  /** The address string the proof claims. */
  claimed?: string;
  payload?: Uint8Array;
  /** The unprotected header map; empty by default. */
  unprotected?: Map<string, unknown>;
}

/** A CIP-30 style proof: COSE_Sign1 over `payload`, COSE_Key for the key. */
function prove(options: SignOptions): SignInProof {
  const protectedBytes = encode(
    new Map<number | string, unknown>([
      [1, -8],
      ["address", options.header],
    ]),
  );
  const payload = options.payload ?? utf8(NONCE);
  const sigStructure = encode([
    "Signature1",
    protectedBytes,
    new Uint8Array(0),
    payload,
  ]);
  const signature = sign(null, sigStructure, options.signer.privateKey);
  const sign1 = encode([
    protectedBytes,
    options.unprotected ?? new Map(),
    payload,
    Uint8Array.from(signature),
  ]);
  const keyed = options.keyed ?? options.signer;
  const coseKey = encode(
    new Map<number, unknown>([
      [1, 1],
      [-1, 6],
      [-2, keyed.publicBytes],
    ]),
  );
  return {
    address: options.claimed ?? bech32(options.header),
    signature: hex(sign1),
    key: hex(coseKey),
  };
}

const NETWORKS = [
  { name: "mainnet", network: "mainnet", nibble: 1 },
  { name: "preprod", network: "preprod", nibble: 0 },
] as const satisfies readonly {
  name: string;
  network: SignInNetwork;
  nibble: number;
}[];

describe("signIn.challenge", () => {
  it("returns a nonce that names the domain, with 32 random bytes and an expiry five minutes out", () => {
    const before = Date.now();
    const challenge = signIn.challenge({ domain: DOMAIN });
    expect(challenge.nonce).toMatch(
      new RegExp(
        `^${DOMAIN.replace(/[.]/g, "\\.")} asks you to sign in\\. This proves the wallet is yours and moves no funds\\. Nonce: [0-9a-f]{64}$`,
      ),
    );
    const expires = Date.parse(challenge.expires_at);
    expect(expires - before).toBeGreaterThanOrEqual(5 * 60_000 - 1000);
    expect(expires - before).toBeLessThanOrEqual(5 * 60_000 + 1000);
  });

  it("issues a different nonce every time", () => {
    expect(signIn.challenge({ domain: DOMAIN }).nonce).not.toBe(
      signIn.challenge({ domain: DOMAIN }).nonce,
    );
  });

  it("takes a ttlMs override", () => {
    const challenge = signIn.challenge({ domain: DOMAIN, ttlMs: 1000 });
    const expires = Date.parse(challenge.expires_at);
    expect(expires - Date.now()).toBeLessThanOrEqual(1000);
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])(
    "throws a TypeError for ttlMs %s",
    (ttlMs) => {
      expect(() => signIn.challenge({ domain: DOMAIN, ttlMs })).toThrow(
        TypeError,
      );
    },
  );

  it.each([
    { name: "no domain", value: undefined },
    { name: "an empty domain", value: "" },
    { name: "a domain with a newline", value: "app.example.test\nevil" },
    { name: "a domain with a carriage return", value: "app\r.example" },
    { name: "a domain with a NUL", value: "app\u0000.example" },
    { name: "a domain with DEL", value: "app\u007f.example" },
    { name: "a domain with a C1 control", value: "app\u0085.example" },
    { name: "a non-string domain", value: 42 },
  ])("throws a TypeError for $name", ({ value }) => {
    expect(() =>
      signIn.challenge({ domain: value as unknown as string }),
    ).toThrow(TypeError);
  });
});

describe("signIn.verify: accepts", () => {
  for (const { name, network, nibble } of NETWORKS) {
    for (const type of [0, 2, 6]) {
      it(`a type ${type} address on ${name}`, () => {
        const signer = keys();
        const payment = paymentHash(signer.publicBytes);
        const rest =
          type === 6 ? undefined : Uint8Array.from({ length: 28 }, () => 7);
        const header = addressBytes(type, nibble, payment, rest);
        const proof = prove({ signer, header });
        expect(signIn.verify(proof, ISSUED, { network })).toEqual({
          ok: true,
          address: proof.address,
        });
        expect(
          signIn.verify(
            { ...proof, address: proof.address.toUpperCase() },
            ISSUED,
            {
              network,
            },
          ),
        ).toEqual({ ok: true, address: proof.address });
      });
    }
  }
});

describe("signIn.verify: accepts a wallet's unprotected header", () => {
  it("accepts hashed:false, which Mesh sends on every signature", () => {
    const signer = keys();
    const header = addressBytes(
      0,
      1,
      paymentHash(signer.publicBytes),
      new Uint8Array(28).fill(7),
    );
    const proof = prove({
      signer,
      header,
      unprotected: new Map([["hashed", false]]),
    });
    expect(signIn.verify(proof, ISSUED, { network: "mainnet" })).toEqual({
      ok: true,
      address: proof.address,
    });
  });
});

describe("signIn.verify: rejects", () => {
  const signer = keys();
  const payment = paymentHash(signer.publicBytes);
  const header = addressBytes(0, 1, payment, new Uint8Array(28).fill(7));
  const valid = (): SignInProof => prove({ signer, header });
  const check = (proof: SignInProof, issued = ISSUED, network = "mainnet") =>
    signIn.verify(proof, issued, { network: network as "mainnet" });

  it.each([
    { value: true },
    { value: 0 },
    { value: "false" },
    { value: null },
  ])("malformed: an unprotected hashed of $value", ({ value }) => {
    const proof = prove({
      signer,
      header,
      unprotected: new Map([["hashed", value]]),
    });
    expect(check(proof)).toEqual({ ok: false, reason: "malformed" });
  });

  it("malformed: a type 0 address of 29 bytes, correctly signed", () => {
    const proof = prove({ signer, header: addressBytes(0, 1, payment) });
    expect(check(proof)).toEqual({ ok: false, reason: "malformed" });
  });

  it("malformed: an addr_test hrp on a mainnet network nibble", () => {
    const proof = prove({
      signer,
      header,
      claimed: bech32Encode("addr_test", header),
    });
    expect(check(proof)).toEqual({ ok: false, reason: "malformed" });
  });

  it("malformed: an addr hrp on a preprod network nibble", () => {
    const preprod = addressBytes(0, 0, payment, new Uint8Array(28).fill(7));
    const proof = prove({
      signer,
      header: preprod,
      claimed: bech32Encode("addr", preprod),
    });
    expect(check(proof, ISSUED, "preprod")).toEqual({
      ok: false,
      reason: "malformed",
    });
  });

  it("expired: the expiry has passed", () => {
    const past = {
      nonce: NONCE,
      expires_at: new Date(Date.now() - 1).toISOString(),
    };
    expect(check(valid(), past)).toEqual({ ok: false, reason: "expired" });
  });

  it("nonce_mismatch: the payload is not the issued nonce", () => {
    const proof = prove({
      signer,
      header,
      payload: utf8(`${LABEL}${"cd".repeat(32)}`),
    });
    expect(check(proof)).toEqual({ ok: false, reason: "nonce_mismatch" });
  });

  it.each([
    {
      name: "a signature that is not hex",
      edit: (p: SignInProof) => ({ ...p, signature: "zz" }),
    },
    {
      name: "a key that is not hex",
      edit: (p: SignInProof) => ({ ...p, key: "0g" }),
    },
    {
      name: "an address that is not bech32",
      edit: (p: SignInProof) => ({ ...p, address: "addr1nope" }),
    },
    {
      name: "a signature that is not a COSE_Sign1 array",
      edit: (p: SignInProof) => ({ ...p, signature: hex(encode("text")) }),
    },
    {
      name: "a protected header that is empty",
      edit: (p: SignInProof) => ({
        ...p,
        signature: hex(
          encode([
            new Uint8Array(0),
            new Map(),
            utf8(NONCE),
            new Uint8Array(64),
          ]),
        ),
      }),
    },
    {
      name: "a protected header with a different algorithm",
      edit: (p: SignInProof) => ({
        ...p,
        signature: hex(
          encode([
            encode(
              new Map<number | string, unknown>([
                [1, -7],
                ["address", header],
              ]),
            ),
            new Map(),
            utf8(NONCE),
            new Uint8Array(64),
          ]),
        ),
      }),
    },
    {
      name: "a protected header without an address",
      edit: (p: SignInProof) => ({
        ...p,
        signature: hex(
          encode([
            encode(new Map<number, unknown>([[1, -8]])),
            new Map(),
            utf8(NONCE),
            new Uint8Array(64),
          ]),
        ),
      }),
    },
    {
      name: "a hashed unprotected header",
      edit: (p: SignInProof) => ({
        ...p,
        signature: hex(
          encode([
            encode(
              new Map<number | string, unknown>([
                [1, -8],
                ["address", header],
              ]),
            ),
            new Map<string, unknown>([["hashed", true]]),
            utf8(NONCE),
            new Uint8Array(64),
          ]),
        ),
      }),
    },
    {
      name: "a COSE_Key that is not OKP",
      edit: (p: SignInProof) => ({
        ...p,
        key: hex(
          encode(
            new Map<number, unknown>([
              [1, 2],
              [-1, 6],
              [-2, signer.publicBytes],
            ]),
          ),
        ),
      }),
    },
    {
      name: "a COSE_Key that is not Ed25519",
      edit: (p: SignInProof) => ({
        ...p,
        key: hex(
          encode(
            new Map<number, unknown>([
              [1, 1],
              [-1, 5],
              [-2, signer.publicBytes],
            ]),
          ),
        ),
      }),
    },
    {
      name: "a signature of the wrong length",
      edit: (p: SignInProof) => ({
        ...p,
        signature: hex(
          encode([
            encode(
              new Map<number | string, unknown>([
                [1, -8],
                ["address", header],
              ]),
            ),
            new Map(),
            utf8(NONCE),
            new Uint8Array(63),
          ]),
        ),
      }),
    },
  ])("malformed: $name", ({ edit }) => {
    expect(check(edit(valid()))).toEqual({ ok: false, reason: "malformed" });
  });

  it("bad_signature: the signature does not verify", () => {
    const proof = valid();
    const bytes = Buffer.from(proof.signature, "hex");
    const sig = bytes.subarray(bytes.length - 64);
    sig[0] = (sig[0] ?? 0) ^ 0xff;
    expect(check({ ...proof, signature: bytes.toString("hex") })).toEqual({
      ok: false,
      reason: "bad_signature",
    });
  });

  it("address_mismatch: the key does not hash to the address's payment credential", () => {
    const other = keys();
    const proof = prove({ signer: other, header, claimed: bech32(header) });
    expect(check(proof)).toEqual({ ok: false, reason: "address_mismatch" });
  });

  it("address_mismatch: the protected header names another address", () => {
    const otherHeader = addressBytes(
      0,
      1,
      paymentHash(keys().publicBytes),
      new Uint8Array(28),
    );
    const proof = prove({
      signer,
      header: otherHeader,
      claimed: bech32(header),
    });
    expect(check(proof)).toEqual({ ok: false, reason: "address_mismatch" });
  });

  it.each([1, 3, 4, 5, 7, 14, 15])(
    "unsupported_address: header type %i",
    (type) => {
      const unsupported = addressBytes(
        type,
        1,
        new Uint8Array(28).fill(3),
        new Uint8Array(28),
      );
      const proof = prove({ signer, header, claimed: bech32(unsupported) });
      expect(check(proof)).toEqual({
        ok: false,
        reason: "unsupported_address",
      });
    },
  );

  it("wrong_network: a preprod address checked against mainnet", () => {
    const preprod = addressBytes(0, 0, payment, new Uint8Array(28));
    const proof = prove({ signer, header: preprod });
    expect(check(proof, ISSUED, "mainnet")).toEqual({
      ok: false,
      reason: "wrong_network",
    });
  });

  it("wrong_network: a mainnet address checked against preprod", () => {
    expect(check(valid(), ISSUED, "preprod")).toEqual({
      ok: false,
      reason: "wrong_network",
    });
  });
});

describe("isSignInNetwork", () => {
  it.each([
    { value: "mainnet", ok: true },
    { value: "preprod", ok: true },
    { value: "testnet", ok: false },
    { value: "toString", ok: false },
    { value: undefined, ok: false },
    { value: null, ok: false },
  ])("is $ok for $value", ({ value, ok }) => {
    expect(isSignInNetwork(value)).toBe(ok);
  });
});

describe("signIn.verify: input types and binding", () => {
  const signer = keys();
  const header = addressBytes(
    0,
    1,
    paymentHash(signer.publicBytes),
    new Uint8Array(28).fill(7),
  );
  const proof = prove({ signer, header });

  it.each([
    { field: "address", value: 7 },
    { field: "address", value: undefined },
    { field: "signature", value: null },
    { field: "key", value: { hex: "00" } },
  ])(
    "malformed, not a throw, when proof.$field is $value",
    ({ field, value }) => {
      const bad = { ...proof, [field]: value } as unknown as SignInProof;
      expect(signIn.verify(bad, ISSUED, { network: "mainnet" })).toEqual({
        ok: false,
        reason: "malformed",
      });
    },
  );

  it.each([
    {
      name: "a null proof",
      run: () =>
        signIn.verify(null as unknown as SignInProof, ISSUED, {
          network: "mainnet",
        }),
    },
    {
      name: "an undefined issued",
      run: () =>
        signIn.verify(proof, undefined as unknown as typeof ISSUED, {
          network: "mainnet",
        }),
    },
    {
      name: "undefined options",
      run: () =>
        signIn.verify(proof, ISSUED, undefined as unknown as { network: "mainnet" }),
    },
  ])("malformed, not a throw, for $name", ({ run }) => {
    expect(run()).toEqual({ ok: false, reason: "malformed" });
  });

  it.each([
    { field: "nonce", value: 1 },
    { field: "nonce", value: undefined },
    { field: "expires_at", value: 1e12 },
    { field: "expires_at", value: undefined },
    { field: "expires_at", value: "not-a-date" },
  ])(
    "malformed, not a throw, when issued.$field is $value",
    ({ field, value }) => {
      const bad = { ...ISSUED, [field]: value } as unknown as typeof ISSUED;
      expect(signIn.verify(proof, bad, { network: "mainnet" })).toEqual({
        ok: false,
        reason: "malformed",
      });
    },
  );

  it("nonce_mismatch: a nonce issued for another domain", () => {
    const other = signIn.challenge({ domain: "other.example.test" });
    const forOther = prove({
      signer,
      header,
      payload: new TextEncoder().encode(other.nonce),
    });
    expect(signIn.verify(forOther, ISSUED, { network: "mainnet" })).toEqual({
      ok: false,
      reason: "nonce_mismatch",
    });
  });
});
