// Golden CIP-8 proofs made by another implementation, checked with
// `signIn.verify`, so a change on our side that breaks wallet interop fails
// here. The fixture's `generator` names the implementation and the key that
// made them. Ed25519 signing is deterministic, so that key and nonce always
// give these bytes.
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { signIn, type SignInNetwork } from "./signin.js";

interface Vector {
  name: string;
  network: SignInNetwork;
  address: string;
  nonce: string;
  signature: string;
  key: string;
}

const { vectors } = JSON.parse(
  readFileSync(
    new URL("./test/fixtures/mesh-signdata.json", import.meta.url),
    "utf8",
  ),
) as { vectors: Vector[] };

// The fixture's nonce never expires here.
const issuedFor = (v: Vector) => ({
  nonce: v.nonce,
  expires_at: "9999-12-31T23:59:59.000Z",
});
const proofOf = (v: Vector) => ({
  address: v.address,
  signature: v.signature,
  key: v.key,
});
const other = (network: SignInNetwork): SignInNetwork =>
  network === "mainnet" ? "preprod" : "mainnet";

describe("golden signData proofs against signIn.verify", () => {
  it.each(vectors)("accepts the $name, returned in lowercase", (v) => {
    expect(
      signIn.verify(proofOf(v), issuedFor(v), { network: v.network }),
    ).toEqual({ ok: true, address: v.address.toLowerCase() });
  });

  it.each(vectors)(
    "accepts the $name sent in uppercase, returned in lowercase",
    (v) => {
      expect(
        signIn.verify(
          { ...proofOf(v), address: v.address.toUpperCase() },
          issuedFor(v),
          { network: v.network },
        ),
      ).toEqual({ ok: true, address: v.address.toLowerCase() });
    },
  );

  it.each(vectors)("refuses the $name on the other network", (v) => {
    expect(
      signIn.verify(proofOf(v), issuedFor(v), { network: other(v.network) }),
    ).toEqual({ ok: false, reason: "wrong_network" });
  });

  it.each(vectors)("refuses the $name for another nonce", (v) => {
    expect(
      signIn.verify(
        proofOf(v),
        { ...issuedFor(v), nonce: `${v.nonce}0` },
        { network: v.network },
      ),
    ).toEqual({ ok: false, reason: "nonce_mismatch" });
  });
});
