import { Web3Wallet } from "@utxos/sdk";

import {
  createSigner,
  DECLINED_CODE,
  type Network,
  type Operation,
  type Signer,
  type SignerErrorCode,
  type SignerOptions,
} from "./signer.js";

type SignTxWithFullFlag = (
  tx: string,
  partialSign: boolean,
  returnFullTx: boolean,
) => Promise<string>;

export interface SocialSignerOptions extends SignerOptions {
  /** The social login's project id: `project_id` from the Issuer API's `config()`. */
  socialProjectId: string;
}

/**
 * A signer for a social login through UTXOS. Signing happens in UTXOS's hosted
 * window, a popup, so each step must run from a click of its own. The window
 * holds the account, so the wallet's network follows the network chosen at
 * `connect()`, which is also what `sign()` checks.
 */
export function createSocialSigner(options: SocialSignerOptions): Signer {
  return createSigner(options, {
    async open() {
      // UTXOS enables the wallet on the configured network only: networkId 1 for
      // mainnet, 0 for preprod. The check in `onNetwork` still reads the address
      // the window reports, so it holds if that ever changes.
      const web3 = await Web3Wallet.enable({
        projectId: options.socialProjectId,
        networkId: options.network === "mainnet" ? 1 : 0,
      });
      const cardano = web3.cardano;
      return {
        changeAddress: () => cardano.getChangeAddressBech32(),
        // A UTXOS account is a single address, so used and change are the same.
        heldAddresses: async () => [
          ...(await cardano.getUsedAddressesBech32()),
          await cardano.getChangeAddressBech32(),
        ],
        onNetwork: async (network: Network) =>
          networkOfAddress(await cardano.getChangeAddressBech32()) === network,
        signData: async (address, payloadHex) => {
          const data = await cardano.signData(address, payloadHex);
          return { signature: data.signature, key: data.key };
        },
        // UTXOS replaces `signTx` with a window call that takes a third argument,
        // returnFullTx, which its declarations leave out. false: the window
        // returns the witness set only.
        signTx: (unsignedTx) =>
          (cardano.signTx as SignTxWithFullFlag)(unsignedTx, true, false),
        // Opens the window to end the login session; it rejects when the window
        // is closed or blocked, and the signer then stays connected.
        disconnect: async () => {
          await web3.disable();
        },
      };
    },
    disconnectNeedsWallet: true,
    classify: classifyUtxosError,
  });
}

function classifyUtxosError(
  error: unknown,
  operation: Operation,
): SignerErrorCode {
  // UTXOS rejects with its ApiError ({ code, info } in `json`). Matched by name
  // and shape, not instanceof, so the check holds across copies of @utxos/sdk.
  if (isApiError(error)) {
    return error.json.code === DECLINED_CODE[operation]
      ? "declined"
      : "refused";
  }
  // The browser blocked the window; UTXOS rejects with a plain Error saying so.
  const message = (error as { message?: unknown } | null)?.message;
  if (typeof message === "string" && /popup blocked/i.test(message)) {
    return "popup_blocked";
  }
  return "refused";
}

function isApiError(
  error: unknown,
): error is { name: "ApiError"; json: { code: unknown } } {
  if (typeof error !== "object" || error === null) return false;
  const { name, json } = error as { name?: unknown; json?: unknown };
  return (
    name === "ApiError" &&
    typeof json === "object" &&
    json !== null &&
    "code" in json
  );
}

/** The network a bech32 address belongs to: `addr1` is mainnet, `addr_test1` is a test network. */
function networkOfAddress(address: string): Network | undefined {
  if (address.startsWith("addr1")) return "mainnet";
  if (address.startsWith("addr_test1")) return "preprod";
  return undefined;
}

// This entry point also exports the shared names.
export * from "./shared.js";
