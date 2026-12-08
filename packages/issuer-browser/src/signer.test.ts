import { describe, expect, it } from "vitest";

import { Serialization, TxCBOR } from "@meshsdk/core-cst";

import { addVkeyWitnesses, SignerError } from "./signer.js";
import {
  bodyHexOf,
  enterpriseAddress,
  testKey,
  unsignedTx,
  vkeyWitnessFor,
  witnessSetHex,
} from "./test/fixtures.js";

const payTo = enterpriseAddress("preprod", "ab");

describe("addVkeyWitnesses", () => {
  it("keeps the body bytes exactly as they were", () => {
    const tx = unsignedTx(payTo);
    const key = testKey();
    const signed = addVkeyWitnesses(
      tx,
      witnessSetHex([vkeyWitnessFor(tx, key)]),
    );

    expect(bodyHexOf(signed)).toBe(bodyHexOf(tx));
    // The body's bytes sit verbatim inside the signed transaction, not re-encoded.
    expect(signed.includes(bodyHexOf(tx))).toBe(true);
  });

  it("adds the wallet's vkey witness to the transaction's witness set", () => {
    const tx = unsignedTx(payTo);
    const key = testKey();
    const signed = addVkeyWitnesses(
      tx,
      witnessSetHex([vkeyWitnessFor(tx, key)]),
    );

    const vkeys = Serialization.Transaction.fromCbor(TxCBOR(signed))
      .witnessSet()
      .vkeys()
      ?.toCore();
    expect(vkeys).toEqual([vkeyWitnessFor(tx, key)]);
  });

  it("de-duplicates witnesses by public key, and refuses a merge that adds nothing", () => {
    const tx = unsignedTx(payTo);
    const witness = vkeyWitnessFor(tx, testKey());
    const once = addVkeyWitnesses(tx, witnessSetHex([witness]));
    // The same witness again adds no new vkey, so it is refused rather than duplicated.
    expectRefused(() => addVkeyWitnesses(once, witnessSetHex([witness])));
  });

  it("refuses a witness set that adds no vkey witness", () => {
    expectRefused(() => addVkeyWitnesses(unsignedTx(payTo), witnessSetHex([])));
  });

  it("refuses a witness set that does not parse, such as the unsigned transaction itself", () => {
    const tx = unsignedTx(payTo);
    expectRefused(() => addVkeyWitnesses(tx, tx));
  });
});

function expectRefused(call: () => unknown): void {
  let thrown: unknown;
  try {
    call();
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(SignerError);
  expect((thrown as SignerError).code).toBe("refused");
}
