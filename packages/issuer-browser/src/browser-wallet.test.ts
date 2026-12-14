import { afterEach, describe, expect, it } from "vitest";

import { Cardano, Serialization, TxCBOR } from "@meshsdk/core-cst";

import { createBrowserWalletSigner } from "./browser-wallet.js";
import { SignerError } from "./signer.js";
import {
  addressHex,
  bodyHexOf,
  enterpriseAddress,
  installCip30Wallet,
  removeCip30Wallets,
  testKey,
  unsignedTx,
  vkeyWitnessFor,
  witnessSetHex,
} from "./test/fixtures.js";

const WALLET = "testwallet";
const mine = enterpriseAddress("preprod", "aa");
const other = enterpriseAddress("preprod", "bb");
const payTo = enterpriseAddress("preprod", "cc");
const key = testKey();

function cip30Error(
  code: number,
  info: string,
): Error & { code: number; info: string } {
  return Object.assign(new Error(info), { code, info });
}

async function codeOf(promise: Promise<unknown>): Promise<string | undefined> {
  const error: unknown = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(Error);
  return error instanceof SignerError ? error.code : undefined;
}

afterEach(() => {
  removeCip30Wallets();
});

describe("createBrowserWalletSigner", () => {
  describe("connect", () => {
    it("enables the wallet and returns its change address", async () => {
      const api = installCip30Wallet(WALLET, {
        networkId: 0,
        used: [other],
        change: mine,
      });
      const signer = createBrowserWalletSigner({
        network: "preprod",
        walletId: WALLET,
      });

      await expect(signer.connect()).resolves.toEqual({
        address: mine,
        addresses: [other, mine],
      });
      expect(api.getChangeAddress).toHaveBeenCalled();
    });

    it("maps a refused enable (CIP-30 APIError -3) to declined", async () => {
      installCip30Wallet(WALLET, {
        networkId: 0,
        used: [mine],
        change: mine,
        enableError: cip30Error(-3, "Refused"),
      });
      const signer = createBrowserWalletSigner({
        network: "preprod",
        walletId: WALLET,
      });

      expect(await codeOf(signer.connect())).toBe("declined");
    });

    it("maps any other enable failure to refused", async () => {
      installCip30Wallet(WALLET, {
        networkId: 0,
        used: [mine],
        change: mine,
        enableError: new Error("the extension crashed"),
      });
      const signer = createBrowserWalletSigner({
        network: "preprod",
        walletId: WALLET,
      });

      expect(await codeOf(signer.connect())).toBe("refused");
    });

    it("refuses when no wallet with that id is injected", async () => {
      const signer = createBrowserWalletSigner({
        network: "preprod",
        walletId: WALLET,
      });

      expect(await codeOf(signer.connect())).toBe("refused");
    });

    it("leaves no wallet connected when reading the change address fails", async () => {
      const api = installCip30Wallet(WALLET, {
        networkId: 0,
        used: [mine],
        change: mine,
      });
      api.getChangeAddress.mockRejectedValue(new Error("wallet locked"));
      const signer = createBrowserWalletSigner({
        network: "preprod",
        walletId: WALLET,
      });

      expect(await codeOf(signer.connect())).toBe("refused");
      expect(await codeOf(signer.signIn("n"))).toBe("not_connected");
    });
  });

  describe("disconnect", () => {
    it("forgets the enabled wallet, locally", async () => {
      const api = installCip30Wallet(WALLET, {
        networkId: 0,
        used: [mine],
        change: mine,
      });
      const signer = createBrowserWalletSigner({
        network: "preprod",
        walletId: WALLET,
      });
      await signer.connect();

      await expect(signer.disconnect()).resolves.toBeUndefined();
      expect(await codeOf(signer.signIn("n"))).toBe("not_connected");
      expect(api.signData).not.toHaveBeenCalled();
    });

    it("resolves when no wallet was ever connected", async () => {
      const signer = createBrowserWalletSigner({
        network: "preprod",
        walletId: WALLET,
      });

      await expect(signer.disconnect()).resolves.toBeUndefined();
    });

    it("enables the wallet again on the next connect", async () => {
      installCip30Wallet(WALLET, { networkId: 0, used: [mine], change: mine });
      const signer = createBrowserWalletSigner({
        network: "preprod",
        walletId: WALLET,
      });
      await signer.connect();
      await signer.disconnect();

      await expect(signer.connect()).resolves.toMatchObject({ address: mine });
      const enable = (
        globalThis as unknown as {
          cardano: Record<string, { enable: { mock: { calls: unknown[] } } }>;
        }
      ).cardano[WALLET]?.enable;
      expect(enable?.mock.calls).toHaveLength(2);
    });
  });

  describe("signIn", () => {
    it("signs the nonce's UTF-8 bytes as hex with the change address and returns the proof", async () => {
      const api = installCip30Wallet(WALLET, {
        networkId: 0,
        used: [other],
        change: mine,
      });
      api.signData.mockResolvedValue({ signature: "8458aa", key: "a4010103" });
      const signer = createBrowserWalletSigner({
        network: "preprod",
        walletId: WALLET,
        address: mine,
      });
      await signer.connect();

      const proof = await signer.signIn("nonce-ü-123");

      expect(proof).toEqual({
        address: mine,
        signature: "8458aa",
        key: "a4010103",
      });
      // The payload goes through once, as hex: the wallet gets exactly the nonce's UTF-8 bytes.
      const [addressArg, payloadArg] = api.signData.mock.calls[0] ?? [];
      expect(payloadArg).toBe(
        Buffer.from("nonce-ü-123", "utf8").toString("hex"),
      );
      expect(addressArg).toBe(mine);
    });

    it("signs with a chosen address the wallet holds", async () => {
      const api = installCip30Wallet(WALLET, {
        networkId: 0,
        used: [other],
        change: mine,
      });
      api.signData.mockResolvedValue({ signature: "8458aa", key: "a4010103" });
      const signer = createBrowserWalletSigner({
        network: "preprod",
        walletId: WALLET,
      });
      await signer.connect();

      const proof = await signer.signIn("n", { address: other });

      expect(proof.address).toBe(other);
      expect(api.signData.mock.calls[0]?.[0]).toBe(other);
    });

    it("throws wrong_address for an address the wallet does not hold", async () => {
      const api = installCip30Wallet(WALLET, {
        networkId: 0,
        used: [mine],
        change: mine,
      });
      const signer = createBrowserWalletSigner({
        network: "preprod",
        walletId: WALLET,
      });
      await signer.connect();

      expect(await codeOf(signer.signIn("n", { address: other }))).toBe(
        "wrong_address",
      );
      expect(api.signData).not.toHaveBeenCalled();
    });

    it("throws not_connected before connect", async () => {
      const signer = createBrowserWalletSigner({
        network: "preprod",
        walletId: WALLET,
        address: mine,
      });

      expect(await codeOf(signer.signIn("n"))).toBe("not_connected");
    });

    it("maps a declined data signature (DataSignError 3) to declined", async () => {
      const api = installCip30Wallet(WALLET, {
        networkId: 0,
        used: [mine],
        change: mine,
      });
      api.signData.mockRejectedValue(cip30Error(3, "UserDeclined"));
      const signer = createBrowserWalletSigner({
        network: "preprod",
        walletId: WALLET,
        address: mine,
      });
      await signer.connect();

      expect(await codeOf(signer.signIn("n"))).toBe("declined");
    });

    it("maps any other signData failure to refused", async () => {
      const api = installCip30Wallet(WALLET, {
        networkId: 0,
        used: [mine],
        change: mine,
      });
      api.signData.mockRejectedValue(
        cip30Error(2, "not a data signing request"),
      );
      const signer = createBrowserWalletSigner({
        network: "preprod",
        walletId: WALLET,
        address: mine,
      });
      await signer.connect();

      expect(await codeOf(signer.signIn("n"))).toBe("refused");
    });
  });

  describe("sign", () => {
    it("adds the wallet's witness and leaves the body bytes unchanged", async () => {
      const api = installCip30Wallet(WALLET, {
        networkId: 0,
        used: [mine],
        change: mine,
      });
      const tx = unsignedTx(payTo);
      api.signTx.mockResolvedValue(witnessSetHex([vkeyWitnessFor(tx, key)]));
      const signer = createBrowserWalletSigner({
        network: "preprod",
        walletId: WALLET,
        address: mine,
      });
      await signer.connect();

      const signed = await signer.sign(tx);

      expect(bodyHexOf(signed)).toBe(bodyHexOf(tx));
      expect(signed.includes(bodyHexOf(tx))).toBe(true);
      const vkeys = Serialization.Transaction.fromCbor(TxCBOR(signed))
        .witnessSet()
        .vkeys()
        ?.toCore();
      expect(vkeys).toEqual([vkeyWitnessFor(tx, key)]);
    });

    it("asks the wallet for a witness set only (partial sign, no full transaction)", async () => {
      const api = installCip30Wallet(WALLET, {
        networkId: 0,
        used: [mine],
        change: mine,
      });
      const tx = unsignedTx(payTo);
      api.signTx.mockResolvedValue(witnessSetHex([vkeyWitnessFor(tx, key)]));
      const signer = createBrowserWalletSigner({
        network: "preprod",
        walletId: WALLET,
        address: mine,
      });
      await signer.connect();

      await signer.sign(tx);

      expect(api.signTx.mock.calls[0]).toEqual([tx, true]);
    });

    it("signs for the address passed to sign() when the factory has none", async () => {
      const api = installCip30Wallet(WALLET, {
        networkId: 0,
        used: [mine],
        change: mine,
      });
      const tx = unsignedTx(payTo);
      api.signTx.mockResolvedValue(witnessSetHex([vkeyWitnessFor(tx, key)]));
      const signer = createBrowserWalletSigner({
        network: "preprod",
        walletId: WALLET,
      });
      await signer.connect();

      const signed = await signer.sign(tx, { address: mine });

      expect(bodyHexOf(signed)).toBe(bodyHexOf(tx));
    });

    it.each([
      { name: "both", factory: mine, perCall: other, code: "wrong_address" },
      { name: "neither", factory: undefined, perCall: undefined, code: null },
    ])(
      "with the address passed $name ways, refuses before the wallet signs",
      async ({ factory, perCall, code }) => {
        const api = installCip30Wallet(WALLET, {
          networkId: 0,
          used: [mine],
          change: mine,
        });
        const signer = createBrowserWalletSigner({
          network: "preprod",
          walletId: WALLET,
          address: factory,
        });
        await signer.connect();

        const signing = signer.sign(
          unsignedTx(payTo),
          perCall === undefined ? undefined : { address: perCall },
        );

        if (code === null) {
          await expect(signing).rejects.toBeInstanceOf(TypeError);
        } else {
          expect(await codeOf(signing)).toBe(code);
        }
        expect(api.signTx).not.toHaveBeenCalled();
      },
    );

    it("accepts an address the wallet holds as a used address", async () => {
      const api = installCip30Wallet(WALLET, {
        networkId: 0,
        used: [mine],
        change: other,
      });
      const tx = unsignedTx(payTo);
      api.signTx.mockResolvedValue(witnessSetHex([vkeyWitnessFor(tx, key)]));
      const signer = createBrowserWalletSigner({
        network: "preprod",
        walletId: WALLET,
        address: mine,
      });
      await signer.connect();

      await expect(signer.sign(tx)).resolves.toEqual(expect.any(String));
    });

    it("skips a used address that has no bech32 form, such as a Byron address", async () => {
      const api = installCip30Wallet(WALLET, {
        networkId: 0,
        used: [],
        change: other,
      });
      const byron = Cardano.Address.fromBase58(
        "Ae2tdPwUPEZFRbyhz3cpfC2CumGzNkFBN2L42rcUc2yjQpEkxDbkPodpMAi",
      ).toBytes();
      api.getUsedAddresses.mockResolvedValue([byron, addressHex(mine)]);
      const tx = unsignedTx(payTo);
      api.signTx.mockResolvedValue(witnessSetHex([vkeyWitnessFor(tx, key)]));
      const signer = createBrowserWalletSigner({
        network: "preprod",
        walletId: WALLET,
        address: mine,
      });
      await signer.connect();

      const signed = await signer.sign(tx);
      expect(bodyHexOf(signed)).toBe(bodyHexOf(tx));
      const vkeys = Serialization.Transaction.fromCbor(TxCBOR(signed))
        .witnessSet()
        .vkeys()
        ?.toCore();
      expect(vkeys).toEqual([vkeyWitnessFor(tx, key)]);
    });

    it("refuses a witness set that adds no vkey witness", async () => {
      const api = installCip30Wallet(WALLET, {
        networkId: 0,
        used: [mine],
        change: mine,
      });
      api.signTx.mockResolvedValue(witnessSetHex([]));
      const signer = createBrowserWalletSigner({
        network: "preprod",
        walletId: WALLET,
        address: mine,
      });
      await signer.connect();

      expect(await codeOf(signer.sign(unsignedTx(payTo)))).toBe("refused");
    });

    it("maps a declined signature (TxSignError 2) to declined", async () => {
      const api = installCip30Wallet(WALLET, {
        networkId: 0,
        used: [mine],
        change: mine,
      });
      api.signTx.mockRejectedValue(cip30Error(2, "UserDeclined"));
      const signer = createBrowserWalletSigner({
        network: "preprod",
        walletId: WALLET,
        address: mine,
      });
      await signer.connect();

      expect(await codeOf(signer.sign(unsignedTx(payTo)))).toBe("declined");
    });

    it("maps any other signTx failure to refused", async () => {
      const api = installCip30Wallet(WALLET, {
        networkId: 0,
        used: [mine],
        change: mine,
      });
      api.signTx.mockRejectedValue(
        cip30Error(1, "the transaction is malformed"),
      );
      const signer = createBrowserWalletSigner({
        network: "preprod",
        walletId: WALLET,
        address: mine,
      });
      await signer.connect();

      expect(await codeOf(signer.sign(unsignedTx(payTo)))).toBe("refused");
    });

    it("throws wrong_network when the wallet is on another network", async () => {
      const api = installCip30Wallet(WALLET, {
        networkId: 1,
        used: [mine],
        change: mine,
      });
      const signer = createBrowserWalletSigner({
        network: "preprod",
        walletId: WALLET,
        address: mine,
      });
      await signer.connect();

      expect(await codeOf(signer.sign(unsignedTx(payTo)))).toBe(
        "wrong_network",
      );
      expect(api.signTx).not.toHaveBeenCalled();
    });

    it("throws wrong_address when the connected address is not the signer", async () => {
      const api = installCip30Wallet(WALLET, {
        networkId: 0,
        used: [other],
        change: other,
      });
      const signer = createBrowserWalletSigner({
        network: "preprod",
        walletId: WALLET,
        address: mine,
      });
      await signer.connect();

      expect(await codeOf(signer.sign(unsignedTx(payTo)))).toBe(
        "wrong_address",
      );
      expect(api.signTx).not.toHaveBeenCalled();
    });

    it("throws not_connected before connect", async () => {
      const signer = createBrowserWalletSigner({
        network: "preprod",
        walletId: WALLET,
        address: mine,
      });

      expect(await codeOf(signer.sign(unsignedTx(payTo)))).toBe(
        "not_connected",
      );
    });

    it("throws a TypeError when no address is configured", async () => {
      installCip30Wallet(WALLET, { networkId: 0, used: [mine], change: mine });
      const signer = createBrowserWalletSigner({
        network: "preprod",
        walletId: WALLET,
      });
      await signer.connect();

      await expect(signer.sign(unsignedTx(payTo))).rejects.toBeInstanceOf(
        TypeError,
      );
    });
  });
});
