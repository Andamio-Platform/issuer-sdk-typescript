import { describe, expect, it, vi } from "vitest";

import { HexBlob, Serialization, TxCBOR } from "@meshsdk/core-cst";

import {
  addVkeyWitnesses,
  createSigner,
  type Network,
  SignerError,
  type WalletPort,
} from "./signer.js";
import {
  bodyHexOf,
  enterpriseAddress,
  POOL_RELAY,
  populatedTx,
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

  it("keeps a body that is not canonical CBOR byte-for-byte", () => {
    // The same body as an indefinite-length map: a re-encode would change it.
    const canonical = unsignedTx(payTo);
    const body = bodyHexOf(canonical);
    expect(body.slice(0, 2)).toBe("a3");
    const indefinite = `bf${body.slice(2)}ff`;
    const tx = canonical.replace(body, indefinite);
    expect(bodyHexOf(tx)).toBe(indefinite);

    const signed = addVkeyWitnesses(
      tx,
      witnessSetHex([vkeyWitnessFor(tx, testKey())]),
    );

    expect(bodyHexOf(signed)).toBe(indefinite);
    expect(signed.includes(indefinite)).toBe(true);
  });

  it("keeps Plutus datums and scripts byte-for-byte", () => {
    // Witness-set datums feed script_data_hash: re-encoding them would make a
    // script transaction fail at submit. The datums are encoded the way other
    // tools may write them, not the way cardano-sdk would: an indefinite-length
    // list and a non-minimal integer, so any re-encoding changes their bytes.
    const indefiniteList = "9f0102ff";
    const nonMinimalSeven = "1b0000000000000007";
    const unsigned = Serialization.Transaction.fromCbor(
      TxCBOR(populatedTx(["11".repeat(32), "22".repeat(64)])),
    );
    const witnesses = unsigned.witnessSet();
    witnesses.setPlutusData(
      Serialization.CborSet.fromCbor(
        HexBlob(`d9010282${indefiniteList}${nonMinimalSeven}`),
        Serialization.PlutusData.fromCbor,
      ),
    );
    unsigned.setWitnessSet(witnesses);
    const tx = unsigned.toCbor();
    const before = Serialization.Transaction.fromCbor(TxCBOR(tx)).witnessSet();
    const datums = before.plutusData()?.toCbor();
    const scripts = before.plutusV2Scripts()?.toCbor();
    expect(datums).toContain(indefiniteList + nonMinimalSeven);
    expect(scripts).toBeDefined();

    const signed = addVkeyWitnesses(
      tx,
      witnessSetHex([vkeyWitnessFor(tx, testKey())]),
    );

    const after = Serialization.Transaction.fromCbor(
      TxCBOR(signed),
    ).witnessSet();
    expect(after.plutusData()?.toCbor()).toBe(datums);
    expect(after.plutusV2Scripts()?.toCbor()).toBe(scripts);
    expect(signed.includes(datums!)).toBe(true);
    expect(signed.includes(scripts!)).toBe(true);
  });

  it("keeps existing witnesses, redeemers, metadata and pool relays", () => {
    const existing: [string, string] = ["11".repeat(32), "22".repeat(64)];
    const tx = populatedTx(existing);
    const before = Serialization.Transaction.fromCbor(TxCBOR(tx));
    const added = vkeyWitnessFor(tx, testKey());

    const signed = addVkeyWitnesses(tx, witnessSetHex([added]));

    const after = Serialization.Transaction.fromCbor(TxCBOR(signed));
    expect(after.body().toCbor()).toBe(before.body().toCbor());
    expect(after.witnessSet().vkeys()?.toCore()).toEqual([existing, added]);
    expect(after.witnessSet().redeemers()?.toCbor()).toBe(
      before.witnessSet().redeemers()?.toCbor(),
    );
    expect(after.auxiliaryData()?.toCbor()).toBe(
      before.auxiliaryData()?.toCbor(),
    );
    const certificate = after.body().toCore().certificates?.[0];
    expect(
      certificate !== undefined && "poolParameters" in certificate
        ? certificate.poolParameters.relays
        : undefined,
    ).toEqual([POOL_RELAY]);
  });
});

const mine = enterpriseAddress("preprod", "aa");
const other = enterpriseAddress("preprod", "bb");

/** A wallet that holds `mine` on preprod; `overrides` replace its calls. */
function fakePort(overrides: Partial<WalletPort> = {}): WalletPort {
  return {
    changeAddress: vi.fn(async () => mine),
    heldAddresses: vi.fn(async () => [mine]),
    onNetwork: vi.fn(async (network: Network) => network === "preprod"),
    signData: vi.fn(async () => ({ signature: "84", key: "a4" })),
    signTx: vi.fn(async () => "a0"),
    disconnect: vi.fn(async () => undefined),
    ...overrides,
  };
}

function signerOver(open: () => Promise<WalletPort>, address?: string) {
  return createSigner(
    { network: "preprod", address },
    { open, classify: () => "refused" },
  );
}

async function codeOf(promise: Promise<unknown>): Promise<string | undefined> {
  const error: unknown = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(Error);
  return error instanceof SignerError ? error.code : undefined;
}

describe("createSigner", () => {
  it("rejects a network it does not serve", () => {
    expect(() =>
      createSigner(
        { network: "preview" as Network },
        { open: async () => fakePort(), classify: () => "refused" },
      ),
    ).toThrow(TypeError);
  });

  it("answers an overlapping call with busy and leaves the open one alone", async () => {
    let release: (port: WalletPort) => void = () => undefined;
    const signer = signerOver(
      () => new Promise<WalletPort>((resolve) => (release = resolve)),
      mine,
    );

    const first = signer.connect();
    expect(await codeOf(signer.connect())).toBe("busy");
    expect(await codeOf(signer.signIn("n"))).toBe("busy");
    expect(await codeOf(signer.sign("84"))).toBe("busy");
    release(fakePort());

    await expect(first).resolves.toEqual({
      address: mine,
      addresses: [mine],
    });
    // The signer takes calls again once the open one settles.
    await expect(signer.signIn("n")).resolves.toMatchObject({ address: mine });
  });

  it("checks for the session address before the connection", async () => {
    const signer = signerOver(async () => fakePort());

    await expect(signer.sign("84")).rejects.toBeInstanceOf(TypeError);
  });

  describe("the session address", () => {
    const tx = unsignedTx(payTo);

    /** A connected signer whose wallet holds `mine` and signs `tx`. */
    async function connected(factoryAddress?: string) {
      const port = fakePort({
        signTx: vi.fn(async () =>
          witnessSetHex([vkeyWitnessFor(tx, testKey())]),
        ),
      });
      const signer = signerOver(async () => port, factoryAddress);
      await signer.connect();
      return { port, signer };
    }

    it("signs for the address passed to sign() when the factory has none", async () => {
      const { signer } = await connected();

      await expect(signer.sign(tx, { address: mine })).resolves.toContain(
        bodyHexOf(tx),
      );
    });

    it("signs for the factory's address when sign() passes none", async () => {
      const { signer } = await connected(mine);

      await expect(signer.sign(tx)).resolves.toContain(bodyHexOf(tx));
    });

    it("takes the address passed to sign() over the factory's", async () => {
      const held = await connected(other);
      await expect(held.signer.sign(tx, { address: mine })).resolves.toContain(
        bodyHexOf(tx),
      );

      const notHeld = await connected(mine);
      expect(await codeOf(notHeld.signer.sign(tx, { address: other }))).toBe(
        "wrong_address",
      );
      expect(notHeld.port.signTx).not.toHaveBeenCalled();
    });

    it("throws a TypeError with neither, and never takes signIn's address", async () => {
      const { port, signer } = await connected();
      await signer.signIn("n");

      await expect(signer.sign(tx)).rejects.toBeInstanceOf(TypeError);
      expect(port.signTx).not.toHaveBeenCalled();
    });
  });

  describe("addresses", () => {
    const third = enterpriseAddress("preprod", "dd");

    it("lists every held address once, in the wallet's order, with the change address included", async () => {
      const signer = signerOver(async () =>
        fakePort({
          heldAddresses: vi.fn(async () => [other, mine, mine, third]),
        }),
      );

      await expect(signer.connect()).resolves.toEqual({
        address: mine,
        addresses: [other, mine, third],
      });
    });
  });

  describe("signIn with an address", () => {
    it("signs with the chosen address when the wallet holds it", async () => {
      const port = fakePort({
        heldAddresses: vi.fn(async () => [mine, other]),
      });
      const signer = signerOver(async () => port);
      await signer.connect();

      await expect(signer.signIn("n", { address: other })).resolves.toEqual({
        address: other,
        signature: "84",
        key: "a4",
      });
      expect(port.signData).toHaveBeenCalledWith(other, "6e");
    });

    it("throws wrong_address, before any signature, when the wallet does not hold it", async () => {
      const port = fakePort();
      const signer = signerOver(async () => port);
      await signer.connect();

      expect(await codeOf(signer.signIn("n", { address: other }))).toBe(
        "wrong_address",
      );
      expect(port.signData).not.toHaveBeenCalled();
    });

    it("signs with the change address when none is chosen", async () => {
      const port = fakePort({
        heldAddresses: vi.fn(async () => [other, mine]),
      });
      const signer = signerOver(async () => port);
      await signer.connect();

      await signer.signIn("n");
      expect(port.signData).toHaveBeenCalledWith(mine, "6e");
    });
  });

  describe("disconnect", () => {
    it("signs the wallet out and leaves the signer not connected", async () => {
      const port = fakePort();
      const signer = signerOver(async () => port);
      await signer.connect();

      await expect(signer.disconnect()).resolves.toBeUndefined();
      expect(port.disconnect).toHaveBeenCalledTimes(1);
      expect(await codeOf(signer.signIn("n"))).toBe("not_connected");
      expect(await codeOf(signer.sign("84", { address: mine }))).toBe(
        "not_connected",
      );
    });

    it("stays connected when the wallet fails, and maps the failure", async () => {
      const port = fakePort({
        disconnect: vi.fn(async () => {
          throw new Error("closed");
        }),
      });
      const signer = signerOver(async () => port);
      await signer.connect();

      expect(await codeOf(signer.disconnect())).toBe("refused");
      await expect(signer.signIn("n")).resolves.toMatchObject({
        address: mine,
      });
    });

    it("answers a call while it is open with busy", async () => {
      let release: () => void = () => undefined;
      const port = fakePort({
        disconnect: vi.fn(() => new Promise<void>((r) => (release = r))),
      });
      const signer = signerOver(async () => port);
      await signer.connect();

      const first = signer.disconnect();
      expect(await codeOf(signer.disconnect())).toBe("busy");
      release();
      await expect(first).resolves.toBeUndefined();
    });

    it("throws not_connected when the adapter needs a connection and there is none", async () => {
      const signer = createSigner(
        { network: "preprod" },
        {
          open: async () => fakePort(),
          classify: () => "refused",
          disconnectNeedsWallet: true,
        },
      );

      expect(await codeOf(signer.disconnect())).toBe("not_connected");
    });

    it("resolves when nothing is connected and the adapter has nothing to end", async () => {
      const signer = signerOver(async () => fakePort());

      await expect(signer.disconnect()).resolves.toBeUndefined();
    });
  });

  it("leaves no wallet connected after a failed reconnect", async () => {
    const port = fakePort();
    const open = vi
      .fn<() => Promise<WalletPort>>()
      .mockResolvedValueOnce(port)
      .mockRejectedValueOnce(new Error("the wallet went away"));
    const signer = signerOver(open, mine);
    await signer.connect();

    expect(await codeOf(signer.connect())).toBe("refused");
    expect(await codeOf(signer.sign("84"))).toBe("not_connected");
    expect(port.signTx).not.toHaveBeenCalled();
  });

  it.each([
    ["onNetwork", "sign"],
    ["heldAddresses", "sign"],
    ["changeAddress", "signIn"],
  ] as const)(
    "maps a failing %s during %s to refused, before any signature",
    async (call, operation) => {
      const port = fakePort();
      const signer = signerOver(async () => port, mine);
      await signer.connect();
      vi.mocked(port[call]).mockRejectedValue(new Error("wallet locked"));

      const result =
        operation === "sign" ? signer.sign("84") : signer.signIn("n");

      expect(await codeOf(result)).toBe("refused");
      expect(port.signTx).not.toHaveBeenCalled();
      expect(port.signData).not.toHaveBeenCalled();
    },
  );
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
