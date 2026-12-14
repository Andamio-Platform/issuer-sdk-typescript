import { beforeEach, describe, expect, it, vi } from "vitest";

import { Serialization, TxCBOR } from "@meshsdk/core-cst";
import { Web3Wallet } from "@utxos/sdk";

import { SignerError } from "./signer.js";
import { createSocialSigner } from "./social.js";
import {
  bodyHexOf,
  enterpriseAddress,
  testKey,
  unsignedTx,
  vkeyWitnessFor,
  witnessSetHex,
} from "./test/fixtures.js";

// The hosted UTXOS window is the one place a real popup would open: the SDK is
// replaced by a mock whose `enable` each test sets up.
vi.mock("@utxos/sdk", () => ({ Web3Wallet: { enable: vi.fn() } }));

const mine = enterpriseAddress("preprod", "aa");
const other = enterpriseAddress("preprod", "bb");
const payTo = enterpriseAddress("preprod", "cc");
const mainnetMine = enterpriseAddress("mainnet", "aa");
const key = testKey();

interface UtxosCardano {
  getChangeAddressBech32: ReturnType<typeof vi.fn>;
  getUsedAddressesBech32: ReturnType<typeof vi.fn>;
  signData: ReturnType<typeof vi.fn>;
  signTx: ReturnType<typeof vi.fn>;
}

const disable = vi.fn();

function utxosWallet(address: string): UtxosCardano {
  return {
    getChangeAddressBech32: vi.fn(async () => address),
    getUsedAddressesBech32: vi.fn(async () => [address]),
    signData: vi.fn(),
    signTx: vi.fn(),
  };
}

/** Makes the next `Web3Wallet.enable` resolve to a wallet whose `cardano` is `cardano`. */
function enableResolves(cardano: UtxosCardano): void {
  vi.mocked(Web3Wallet.enable).mockResolvedValueOnce({
    cardano,
    disable,
  } as unknown as Web3Wallet);
}

async function codeOf(promise: Promise<unknown>): Promise<string | undefined> {
  const error: unknown = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(Error);
  return error instanceof SignerError ? error.code : undefined;
}

/** Shaped like @utxos/sdk's ApiError: the signer matches it by name and `json.code`. */
class ApiError extends Error {
  readonly json: { code: number; info: string };
  constructor(json: { code: number; info: string }) {
    super(json.info);
    this.name = "ApiError";
    this.json = json;
  }
}

function apiError(code: number, info: string): ApiError {
  return new ApiError({ code, info });
}

beforeEach(() => {
  disable.mockReset();
  disable.mockResolvedValue({ success: true, data: { method: "disable" } });
  vi.mocked(Web3Wallet.enable).mockReset();
  vi.mocked(Web3Wallet.enable).mockImplementation(async () => {
    throw new Error("enable was not set up for this test");
  });
});

describe("createSocialSigner", () => {
  describe("connect", () => {
    it("opens the UTXOS window for the configured network and returns the wallet address", async () => {
      const cardano = utxosWallet(mine);
      enableResolves(cardano);
      const signer = createSocialSigner({
        network: "preprod",
        socialProjectId: "proj_1",
      });

      await expect(signer.connect()).resolves.toEqual({
        address: mine,
        addresses: [mine],
      });
      expect(Web3Wallet.enable).toHaveBeenCalledWith({
        projectId: "proj_1",
        networkId: 0,
      });
    });

    it("answers a second call while the window is open with busy", async () => {
      let resolveEnable: (wallet: Web3Wallet) => void = () => undefined;
      vi.mocked(Web3Wallet.enable).mockReturnValueOnce(
        new Promise<Web3Wallet>((resolve) => (resolveEnable = resolve)),
      );
      const signer = createSocialSigner({
        network: "preprod",
        socialProjectId: "proj_1",
      });

      const first = signer.connect();
      expect(await codeOf(signer.connect())).toBe("busy");
      resolveEnable({
        cardano: utxosWallet(mine),
        disable,
      } as unknown as Web3Wallet);

      await expect(first).resolves.toEqual({
        address: mine,
        addresses: [mine],
      });
      expect(Web3Wallet.enable).toHaveBeenCalledTimes(1);
    });

    it("enables mainnet with network id 1", async () => {
      enableResolves(utxosWallet(mainnetMine));
      const signer = createSocialSigner({
        network: "mainnet",
        socialProjectId: "proj_1",
      });

      await signer.connect();
      expect(Web3Wallet.enable).toHaveBeenCalledWith({
        projectId: "proj_1",
        networkId: 1,
      });
    });

    it("maps a blocked popup to popup_blocked", async () => {
      vi.mocked(Web3Wallet.enable).mockRejectedValueOnce(
        new Error("Popup blocked. Please allow popups for this site."),
      );
      const signer = createSocialSigner({
        network: "preprod",
        socialProjectId: "proj_1",
      });

      expect(await codeOf(signer.connect())).toBe("popup_blocked");
    });

    it("maps a refused enable (ApiError -3) to declined", async () => {
      vi.mocked(Web3Wallet.enable).mockRejectedValueOnce(
        apiError(-3, "Refused"),
      );
      const signer = createSocialSigner({
        network: "preprod",
        socialProjectId: "proj_1",
      });

      expect(await codeOf(signer.connect())).toBe("declined");
    });

    it("maps any other failure to refused", async () => {
      vi.mocked(Web3Wallet.enable).mockRejectedValueOnce(
        new Error("network down"),
      );
      const signer = createSocialSigner({
        network: "preprod",
        socialProjectId: "proj_1",
      });

      expect(await codeOf(signer.connect())).toBe("refused");
    });
  });

  describe("disconnect", () => {
    async function connectedSigner() {
      enableResolves(utxosWallet(mine));
      const signer = createSocialSigner({
        network: "preprod",
        socialProjectId: "proj_1",
      });
      await signer.connect();
      return signer;
    }

    it("ends the login session through the window and leaves the signer not connected", async () => {
      const signer = await connectedSigner();

      await expect(signer.disconnect()).resolves.toBeUndefined();
      expect(disable).toHaveBeenCalledTimes(1);
      expect(await codeOf(signer.signIn("n"))).toBe("not_connected");
    });

    it("throws not_connected, opening no window, before connect", async () => {
      const signer = createSocialSigner({
        network: "preprod",
        socialProjectId: "proj_1",
      });

      expect(await codeOf(signer.disconnect())).toBe("not_connected");
      expect(disable).not.toHaveBeenCalled();
    });

    it("maps a blocked popup to popup_blocked and stays connected", async () => {
      const signer = await connectedSigner();
      disable.mockRejectedValueOnce(
        new Error("Popup blocked. Please allow popups for this site."),
      );

      expect(await codeOf(signer.disconnect())).toBe("popup_blocked");
      await expect(signer.disconnect()).resolves.toBeUndefined();
    });

    it("maps a closed window (ApiError 2) to declined and stays connected", async () => {
      const signer = await connectedSigner();
      disable.mockRejectedValueOnce(apiError(2, "Closed"));

      expect(await codeOf(signer.disconnect())).toBe("declined");
      expect(await codeOf(signer.signIn("n"))).not.toBe("not_connected");
    });

    it("maps any other failure to refused", async () => {
      const signer = await connectedSigner();
      disable.mockRejectedValueOnce(apiError(9, "Other"));

      expect(await codeOf(signer.disconnect())).toBe("refused");
    });
  });

  describe("signIn", () => {
    it("signs the nonce's UTF-8 bytes as hex with the wallet address and returns the proof", async () => {
      const cardano = utxosWallet(mine);
      cardano.signData.mockResolvedValue({
        signature: "8458aa",
        key: "a4010103",
      });
      enableResolves(cardano);
      const signer = createSocialSigner({
        network: "preprod",
        socialProjectId: "proj_1",
        address: mine,
      });
      await signer.connect();

      const proof = await signer.signIn("nonce-ü-123");

      expect(proof).toEqual({
        address: mine,
        signature: "8458aa",
        key: "a4010103",
      });
      expect(cardano.signData).toHaveBeenCalledWith(
        mine,
        Buffer.from("nonce-ü-123", "utf8").toString("hex"),
      );
    });

    it("signs with a chosen address the window's account holds", async () => {
      const cardano = utxosWallet(mine);
      cardano.getUsedAddressesBech32.mockResolvedValue([other, mine]);
      cardano.signData.mockResolvedValue({ signature: "84", key: "a4" });
      enableResolves(cardano);
      const signer = createSocialSigner({
        network: "preprod",
        socialProjectId: "proj_1",
      });
      await signer.connect();

      const proof = await signer.signIn("n", { address: other });

      expect(proof.address).toBe(other);
      expect(cardano.signData).toHaveBeenCalledWith(other, "6e");
    });

    it("throws wrong_address for an address the window's account does not hold", async () => {
      const cardano = utxosWallet(mine);
      enableResolves(cardano);
      const signer = createSocialSigner({
        network: "preprod",
        socialProjectId: "proj_1",
      });
      await signer.connect();

      expect(await codeOf(signer.signIn("n", { address: other }))).toBe(
        "wrong_address",
      );
      expect(cardano.signData).not.toHaveBeenCalled();
    });

    it("throws not_connected before connect", async () => {
      const signer = createSocialSigner({
        network: "preprod",
        socialProjectId: "proj_1",
        address: mine,
      });

      expect(await codeOf(signer.signIn("n"))).toBe("not_connected");
    });

    it("maps a closed signing window (ApiError 3) to declined", async () => {
      const cardano = utxosWallet(mine);
      cardano.signData.mockRejectedValue(
        apiError(3, "UserDeclined - User declined to sign the data."),
      );
      enableResolves(cardano);
      const signer = createSocialSigner({
        network: "preprod",
        socialProjectId: "proj_1",
        address: mine,
      });
      await signer.connect();

      expect(await codeOf(signer.signIn("n"))).toBe("declined");
    });

    it("maps a blocked signing popup to popup_blocked", async () => {
      const cardano = utxosWallet(mine);
      cardano.signData.mockRejectedValue(
        new Error("Popup blocked. Please allow popups for this site."),
      );
      enableResolves(cardano);
      const signer = createSocialSigner({
        network: "preprod",
        socialProjectId: "proj_1",
        address: mine,
      });
      await signer.connect();

      expect(await codeOf(signer.signIn("n"))).toBe("popup_blocked");
    });

    it("maps any other signData failure to refused", async () => {
      const cardano = utxosWallet(mine);
      cardano.signData.mockRejectedValue(
        apiError(2, "Received the wrong response from the iframe."),
      );
      enableResolves(cardano);
      const signer = createSocialSigner({
        network: "preprod",
        socialProjectId: "proj_1",
        address: mine,
      });
      await signer.connect();

      expect(await codeOf(signer.signIn("n"))).toBe("refused");
    });
  });

  describe("sign", () => {
    it("adds the wallet's witness and leaves the body bytes unchanged", async () => {
      const cardano = utxosWallet(mine);
      const tx = unsignedTx(payTo);
      cardano.signTx.mockResolvedValue(
        witnessSetHex([vkeyWitnessFor(tx, key)]),
      );
      enableResolves(cardano);
      const signer = createSocialSigner({
        network: "preprod",
        socialProjectId: "proj_1",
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

    it("asks the window for a witness set only (partial sign, no full transaction)", async () => {
      const cardano = utxosWallet(mine);
      const tx = unsignedTx(payTo);
      cardano.signTx.mockResolvedValue(
        witnessSetHex([vkeyWitnessFor(tx, key)]),
      );
      enableResolves(cardano);
      const signer = createSocialSigner({
        network: "preprod",
        socialProjectId: "proj_1",
        address: mine,
      });
      await signer.connect();

      await signer.sign(tx);

      expect(cardano.signTx).toHaveBeenCalledWith(tx, true, false);
    });

    it("signs for the address passed to sign() when the factory has none", async () => {
      const cardano = utxosWallet(mine);
      const tx = unsignedTx(payTo);
      cardano.signTx.mockResolvedValue(
        witnessSetHex([vkeyWitnessFor(tx, key)]),
      );
      enableResolves(cardano);
      const signer = createSocialSigner({
        network: "preprod",
        socialProjectId: "proj_1",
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
        const cardano = utxosWallet(mine);
        enableResolves(cardano);
        const signer = createSocialSigner({
          network: "preprod",
          socialProjectId: "proj_1",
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
        expect(cardano.signTx).not.toHaveBeenCalled();
      },
    );

    it("refuses a witness set that adds no vkey witness", async () => {
      const cardano = utxosWallet(mine);
      cardano.signTx.mockResolvedValue(witnessSetHex([]));
      enableResolves(cardano);
      const signer = createSocialSigner({
        network: "preprod",
        socialProjectId: "proj_1",
        address: mine,
      });
      await signer.connect();

      expect(await codeOf(signer.sign(unsignedTx(payTo)))).toBe("refused");
    });

    it("maps a closed signing window (ApiError 2) to declined", async () => {
      const cardano = utxosWallet(mine);
      cardano.signTx.mockRejectedValue(
        apiError(2, "UserDeclined - User declined to sign the message."),
      );
      enableResolves(cardano);
      const signer = createSocialSigner({
        network: "preprod",
        socialProjectId: "proj_1",
        address: mine,
      });
      await signer.connect();

      expect(await codeOf(signer.sign(unsignedTx(payTo)))).toBe("declined");
    });

    it("maps a blocked signing popup to popup_blocked", async () => {
      const cardano = utxosWallet(mine);
      cardano.signTx.mockRejectedValue(
        new Error("Popup blocked. Please allow popups for this site."),
      );
      enableResolves(cardano);
      const signer = createSocialSigner({
        network: "preprod",
        socialProjectId: "proj_1",
        address: mine,
      });
      await signer.connect();

      expect(await codeOf(signer.sign(unsignedTx(payTo)))).toBe(
        "popup_blocked",
      );
    });

    it("maps any other signTx failure to refused", async () => {
      const cardano = utxosWallet(mine);
      cardano.signTx.mockRejectedValue(new Error("unexpected"));
      enableResolves(cardano);
      const signer = createSocialSigner({
        network: "preprod",
        socialProjectId: "proj_1",
        address: mine,
      });
      await signer.connect();

      expect(await codeOf(signer.sign(unsignedTx(payTo)))).toBe("refused");
    });

    it("throws wrong_network when the wallet address is on another network", async () => {
      const cardano = utxosWallet(mainnetMine);
      enableResolves(cardano);
      const signer = createSocialSigner({
        network: "preprod",
        socialProjectId: "proj_1",
        address: mainnetMine,
      });
      await signer.connect();

      expect(await codeOf(signer.sign(unsignedTx(payTo)))).toBe(
        "wrong_network",
      );
      expect(cardano.signTx).not.toHaveBeenCalled();
    });

    it("throws wrong_address when the window's account is not the signer", async () => {
      const cardano = utxosWallet(other);
      enableResolves(cardano);
      const signer = createSocialSigner({
        network: "preprod",
        socialProjectId: "proj_1",
        address: mine,
      });
      await signer.connect();

      expect(await codeOf(signer.sign(unsignedTx(payTo)))).toBe(
        "wrong_address",
      );
      expect(cardano.signTx).not.toHaveBeenCalled();
    });

    it("throws not_connected before connect", async () => {
      const signer = createSocialSigner({
        network: "preprod",
        socialProjectId: "proj_1",
        address: mine,
      });

      expect(await codeOf(signer.sign(unsignedTx(payTo)))).toBe(
        "not_connected",
      );
    });

    it("throws a TypeError when no address is configured", async () => {
      enableResolves(utxosWallet(mine));
      const signer = createSocialSigner({
        network: "preprod",
        socialProjectId: "proj_1",
      });
      await signer.connect();

      await expect(signer.sign(unsignedTx(payTo))).rejects.toBeInstanceOf(
        TypeError,
      );
    });
  });
});
