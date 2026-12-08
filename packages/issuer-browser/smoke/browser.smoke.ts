import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { Serialization, TxCBOR } from "@meshsdk/core-cst";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  bodyHexOf,
  enterpriseAddress,
  installCip30Wallet,
  removeCip30Wallets,
  testKey,
  unsignedTx,
  vkeyWitnessFor,
  witnessSetHex,
} from "../src/test/fixtures.js";

// Every public path of both signers, run against the built bundle, not src/:
// the bundle's dependency rewrites (build.mjs) must leave each of them working.
// Only the outside world is faked: UTXOS's hosted window (window.open and its
// postMessage reply) and a CIP-30 wallet on window.cardano. UTXOS, Mesh and
// cardano-sdk run as bundled.
//
// Run from the package directory (check:smoke). ANDAMIO_SMOKE_DIST overrides
// the bundle, so a copy built with a broken stub can prove the test fails; the
// copy must sit inside the package directory, or Vite refuses to load it.
const dist = process.env.ANDAMIO_SMOKE_DIST ?? resolve("dist", "index.js");

type Network = "mainnet" | "preprod";
interface Signer {
  connect(): Promise<{ address: string }>;
  signIn(
    nonce: string,
  ): Promise<{ address: string; signature: string; key: string }>;
  sign(unsignedTx: string): Promise<string>;
}
interface Bundle {
  SignerError: new (...args: never[]) => Error & { code: string };
  createSocialSigner(options: {
    network: Network;
    projectId: string;
    address?: string;
  }): Signer;
  createBrowserWalletSigner(options: {
    network: Network;
    walletId: string;
    address?: string;
  }): Signer;
}

let bundle: Bundle;

beforeAll(async () => {
  if (!existsSync(dist)) {
    throw new Error(`${dist} is missing: run npm run build first`);
  }
  bundle = (await import(
    /* @vite-ignore */ pathToFileURL(dist).href
  )) as Bundle;
});

/** The SignerError code a call fails with; the error must be the bundle's own SignerError. */
async function codeOf(promise: Promise<unknown>): Promise<string> {
  const error: unknown = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(bundle.SignerError);
  return (error as { code: string }).code;
}

function vkeysOf(tx: string): unknown {
  return Serialization.Transaction.fromCbor(TxCBOR(tx))
    .witnessSet()
    .vkeys()
    ?.toCore();
}

const key = testKey();
const payTo = enterpriseAddress("preprod", "cc");
const nonce = "nonce-ü-123";
const nonceHex = Buffer.from(nonce, "utf8").toString("hex");

describe("social signer (UTXOS), built bundle", () => {
  const WALLET_ORIGIN = "https://utxos.dev";
  const PAYMENT_KEY_HASH = "ab".repeat(28);
  const STAKE_KEY_HASH = "cd".repeat(28);
  // A valid compressed secp256k1 public key, used for the Bitcoin and Spark hashes.
  const SECP256K1_PUBKEY =
    "03c01d16a85cb1b85a40f1091a5707612e61383e22ae0f78607832b9647e88288c";

  /** What the hosted window does when it is opened: reply, get closed, or be blocked. */
  type WindowAnswer = { data: Record<string, unknown> } | "close" | "block";
  let answers: WindowAnswer[];
  let openSpy: ReturnType<typeof vi.fn>;

  const enabled: WindowAnswer = {
    data: {
      method: "enable",
      user: { id: "smoke-user" },
      cardanoPubKeyHash: PAYMENT_KEY_HASH,
      cardanoStakeCredentialHash: STAKE_KEY_HASH,
      bitcoinMainnetPubKeyHash: SECP256K1_PUBKEY,
      bitcoinTestnetPubKeyHash: SECP256K1_PUBKEY,
      sparkMainnetPubKeyHash: SECP256K1_PUBKEY,
      sparkRegtestPubKeyHash: SECP256K1_PUBKEY,
      sparkMainnetStaticDepositAddress: "",
      sparkRegtestStaticDepositAddress: "",
    },
  };

  /** The query of the window URL opened by call `index`. */
  function windowQuery(index: number): URLSearchParams {
    return new URL(String(openSpy.mock.calls[index]?.[0])).searchParams;
  }

  /** A social signer, connected; its address is the one UTXOS derives from the enable reply. */
  async function connected(
    network: Network,
    address?: (connectedAddress: string) => string,
  ): Promise<{ signer: Signer; address: string }> {
    answers.push(enabled);
    const probe = bundle.createSocialSigner({
      network,
      projectId: "smoke-project",
    });
    const { address: connectedAddress } = await probe.connect();
    answers.push(enabled);
    const signer = bundle.createSocialSigner({
      network,
      projectId: "smoke-project",
      address: address?.(connectedAddress) ?? connectedAddress,
    });
    await signer.connect();
    return { signer, address: connectedAddress };
  }

  beforeEach(() => {
    answers = [];
    openSpy = vi.fn((url: string) => {
      const answer = answers.shift();
      if (answer === undefined) throw new Error(`unexpected window: ${url}`);
      if (answer === "block") return null;
      const popup = {
        closed: answer === "close",
        close() {
          this.closed = true;
        },
      };
      if (answer !== "close") {
        // Answer after UTXOS has registered its message listener.
        setTimeout(() => {
          const reply = new MessageEvent("message", {
            data: { target: "utxos", success: true, data: answer.data },
            origin: WALLET_ORIGIN,
          });
          Object.defineProperty(reply, "source", { value: popup });
          window.dispatchEvent(reply);
        }, 0);
      }
      return popup;
    });
    window.open = openSpy as unknown as typeof window.open;
  });

  afterEach(() => {
    expect(answers).toEqual([]);
    vi.restoreAllMocks();
  });

  it("connect runs UTXOS enable through the wallet init and resolves a preprod address", async () => {
    answers.push(enabled);
    const signer = bundle.createSocialSigner({
      network: "preprod",
      projectId: "smoke-project",
    });

    const { address } = await signer.connect();

    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(String(openSpy.mock.calls[0]?.[0])).toContain(WALLET_ORIGIN);
    expect(windowQuery(0).get("networkId")).toBe("0");
    expect(address).toMatch(/^addr_test1[0-9a-z]+$/);
  });

  it("connect on mainnet enables network id 1 and resolves a mainnet address", async () => {
    answers.push(enabled);
    const signer = bundle.createSocialSigner({
      network: "mainnet",
      projectId: "smoke-project",
    });

    const { address } = await signer.connect();

    expect(windowQuery(0).get("networkId")).toBe("1");
    expect(address).toMatch(/^addr1[0-9a-z]+$/);
  });

  it("connect maps a blocked popup to popup_blocked", async () => {
    answers.push("block");
    const signer = bundle.createSocialSigner({
      network: "preprod",
      projectId: "smoke-project",
    });

    expect(await codeOf(signer.connect())).toBe("popup_blocked");
  });

  it("signIn sends the nonce's UTF-8 bytes as hex and returns the window's proof", async () => {
    const { signer, address } = await connected("preprod");
    answers.push({
      data: {
        method: "cardano-sign-data",
        dataSignature: { signature: "8458aa", key: "a4010103" },
      },
    });

    const proof = await signer.signIn(nonce);

    expect(proof).toEqual({ address, signature: "8458aa", key: "a4010103" });
    const query = windowQuery(openSpy.mock.calls.length - 1);
    expect(query.get("method")).toBe("cardano-sign-data");
    expect(query.get("payload")).toBe(nonceHex);
    expect(query.get("address")).toBe(address);
  });

  it("signIn maps a closed window to declined", async () => {
    const { signer } = await connected("preprod");
    answers.push("close");

    expect(await codeOf(signer.signIn(nonce))).toBe("declined");
  });

  it("sign adds the window's witness, keeps the body bytes and asks for a witness set only", async () => {
    const { signer } = await connected("preprod");
    const tx = unsignedTx(payTo);
    answers.push({
      data: {
        method: "cardano-sign-tx",
        tx: witnessSetHex([vkeyWitnessFor(tx, key)]),
      },
    });

    const signed = await signer.sign(tx);

    expect(bodyHexOf(signed)).toBe(bodyHexOf(tx));
    expect(vkeysOf(signed)).toEqual([vkeyWitnessFor(tx, key)]);
    const query = windowQuery(openSpy.mock.calls.length - 1);
    expect(query.get("method")).toBe("cardano-sign-tx");
    expect(query.get("partialSign")).toBe("true");
    expect(query.get("returnFullTx")).toBe("false");
  });

  it("sign maps a closed window to declined", async () => {
    const { signer } = await connected("preprod");
    answers.push("close");

    expect(await codeOf(signer.sign(unsignedTx(payTo)))).toBe("declined");
  });

  it("sign maps a blocked popup to popup_blocked", async () => {
    const { signer } = await connected("preprod");
    answers.push("block");

    expect(await codeOf(signer.sign(unsignedTx(payTo)))).toBe("popup_blocked");
  });

  it("sign refuses a witness set that adds no vkey witness", async () => {
    const { signer } = await connected("preprod");
    answers.push({
      data: { method: "cardano-sign-tx", tx: witnessSetHex([]) },
    });

    expect(await codeOf(signer.sign(unsignedTx(payTo)))).toBe("refused");
  });

  it("sign throws wrong_address when the window's account is not the signer", async () => {
    const { signer } = await connected("preprod", () =>
      enterpriseAddress("preprod", "bb"),
    );

    expect(await codeOf(signer.sign(unsignedTx(payTo)))).toBe("wrong_address");
  });

  it("signIn and sign throw not_connected before connect", async () => {
    const signer = bundle.createSocialSigner({
      network: "preprod",
      projectId: "smoke-project",
      address: payTo,
    });

    expect(await codeOf(signer.signIn(nonce))).toBe("not_connected");
    expect(await codeOf(signer.sign(unsignedTx(payTo)))).toBe("not_connected");
    expect(openSpy).not.toHaveBeenCalled();
  });
});

describe("browser wallet signer (CIP-30 through Mesh), built bundle", () => {
  const WALLET = "smokewallet";
  const mine = enterpriseAddress("preprod", "aa");
  const other = enterpriseAddress("preprod", "bb");

  function cip30Error(code: number, info: string): Error {
    return Object.assign(new Error(info), { code, info });
  }

  async function connected(
    options: { networkId?: 0 | 1; used?: string[]; address?: string } = {},
  ) {
    const api = installCip30Wallet(WALLET, {
      networkId: options.networkId ?? 0,
      used: options.used ?? [other],
      change: mine,
    });
    const signer = bundle.createBrowserWalletSigner({
      network: "preprod",
      walletId: WALLET,
      address: options.address ?? mine,
    });
    await signer.connect();
    return { api, signer };
  }

  afterEach(() => {
    removeCip30Wallets();
  });

  it("connect enables the wallet and returns its change address as bech32", async () => {
    installCip30Wallet(WALLET, { networkId: 0, used: [other], change: mine });
    const signer = bundle.createBrowserWalletSigner({
      network: "preprod",
      walletId: WALLET,
    });

    expect(await signer.connect()).toEqual({ address: mine });
  });

  it("connect maps a refused enable (APIError -3) to declined", async () => {
    installCip30Wallet(WALLET, {
      networkId: 0,
      used: [],
      change: mine,
      enableError: cip30Error(-3, "user refused"),
    });
    const signer = bundle.createBrowserWalletSigner({
      network: "preprod",
      walletId: WALLET,
    });

    expect(await codeOf(signer.connect())).toBe("declined");
  });

  it("signIn signs the nonce's UTF-8 bytes as hex with the change address", async () => {
    const { api, signer } = await connected();
    api.signData.mockResolvedValue({ signature: "8458aa", key: "a4010103" });

    const proof = await signer.signIn(nonce);

    expect(proof).toEqual({
      address: mine,
      signature: "8458aa",
      key: "a4010103",
    });
    const [addressArg, payloadArg] = api.signData.mock.calls[0] ?? [];
    expect(payloadArg).toBe(nonceHex);
    expect(addressArg).toBe(mine);
  });

  it("signIn maps a declined data signature (DataSignError 3) to declined", async () => {
    const { api, signer } = await connected();
    api.signData.mockRejectedValue(cip30Error(3, "user declined"));

    expect(await codeOf(signer.signIn(nonce))).toBe("declined");
  });

  it("sign adds the wallet's witness, keeps the body bytes and asks for a witness set only", async () => {
    const { api, signer } = await connected({ used: [mine] });
    const tx = unsignedTx(payTo);
    api.signTx.mockResolvedValue(witnessSetHex([vkeyWitnessFor(tx, key)]));

    const signed = await signer.sign(tx);

    expect(bodyHexOf(signed)).toBe(bodyHexOf(tx));
    expect(vkeysOf(signed)).toEqual([vkeyWitnessFor(tx, key)]);
    expect(api.signTx).toHaveBeenCalledWith(tx, true);
  });

  it("sign maps a declined signature (TxSignError 2) to declined", async () => {
    const { api, signer } = await connected();
    api.signTx.mockRejectedValue(cip30Error(2, "user declined"));

    expect(await codeOf(signer.sign(unsignedTx(payTo)))).toBe("declined");
  });

  it("sign maps any other signTx failure to refused", async () => {
    const { api, signer } = await connected();
    api.signTx.mockRejectedValue(cip30Error(1, "proof generation"));

    expect(await codeOf(signer.sign(unsignedTx(payTo)))).toBe("refused");
  });

  it("sign throws wrong_network when the wallet is on another network", async () => {
    const { signer } = await connected({ networkId: 1 });

    expect(await codeOf(signer.sign(unsignedTx(payTo)))).toBe("wrong_network");
  });

  it("sign throws wrong_address when the wallet does not hold the signer's address", async () => {
    const { signer } = await connected({
      address: enterpriseAddress("preprod", "dd"),
    });

    expect(await codeOf(signer.sign(unsignedTx(payTo)))).toBe("wrong_address");
  });

  it("signIn and sign throw not_connected before connect", async () => {
    installCip30Wallet(WALLET, { networkId: 0, used: [mine], change: mine });
    const signer = bundle.createBrowserWalletSigner({
      network: "preprod",
      walletId: WALLET,
      address: mine,
    });

    expect(await codeOf(signer.signIn(nonce))).toBe("not_connected");
    expect(await codeOf(signer.sign(unsignedTx(payTo)))).toBe("not_connected");
  });
});
