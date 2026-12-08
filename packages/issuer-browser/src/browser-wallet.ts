import { MeshCardanoBrowserWallet } from "@meshsdk/wallet";

import {
  createSigner,
  DECLINED_CODE,
  type Network,
  type Signer,
  type SignerErrorCode,
  type SignerOptions,
} from "./signer.js";

export interface BrowserWalletSignerOptions extends SignerOptions {
  /** The CIP-30 wallet's id on `window.cardano`, such as `"eternl"` or `"lace"`. */
  walletId: string;
}

/**
 * A signer for a CIP-30 browser wallet, such as Eternl or Lace, through
 * `@meshsdk/wallet`. Only the wallet's own data and witness signing is used;
 * nothing here builds a transaction.
 */
export function createBrowserWalletSigner(
  options: BrowserWalletSignerOptions,
): Signer {
  return createSigner(options, {
    async open() {
      const wallet = await MeshCardanoBrowserWallet.enable(options.walletId);
      return {
        changeAddress: () => wallet.getChangeAddressBech32(),
        heldAddresses: async () => [
          ...(await wallet.getUsedAddressesBech32()),
          await wallet.getChangeAddressBech32(),
        ],
        onNetwork: async (network: Network) =>
          (await wallet.getNetworkId()) === (network === "mainnet" ? 1 : 0),
        // Mesh's `signData(addressBech32, data)`: the bech32 address and the hex payload.
        signData: async (address, payloadHex) => {
          const data = await wallet.signData(address, payloadHex);
          return { signature: data.signature, key: data.key };
        },
        // Partial signing, witness set only: beta.5's `signTx` returns the wallet's
        // CIP-30 witness set. (`signTxReturnFullTx` is not used.)
        signTx: (unsignedTx) => wallet.signTx(unsignedTx, true),
      };
    },
    classify: (error, operation): SignerErrorCode =>
      cip30Code(error) === DECLINED_CODE[operation] ? "declined" : "refused",
  });
}

/**
 * The CIP-30 error code. A wallet rejects with `{ code, info }`, but Mesh's
 * `enable` wraps it in an Error whose message carries that object as JSON.
 */
function cip30Code(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const { code, message } = error as { code?: unknown; message?: unknown };
  if (typeof code === "number") return code;
  if (typeof message === "string") {
    const match = /"code":\s*(-?\d+)/.exec(message);
    if (match?.[1] !== undefined) return Number(match[1]);
  }
  return undefined;
}
