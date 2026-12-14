import { HexBlob, Serialization, TxCBOR } from "@meshsdk/core-cst";

/**
 * The networks the Issuer API serves; the same names as its `/config` `network_id`.
 * A wallet reports only mainnet or "a test network" (CIP-30 `getNetworkId` is 0
 * on every testnet, and testnet addresses share one prefix), so a wallet on
 * preview passes the preprod check; the transaction then fails at submit.
 */
export type Network = "mainnet" | "preprod";

const NETWORKS: readonly string[] = ["mainnet", "preprod"] satisfies Network[];

/**
 * Why a signer call failed. `refused` is the catch-all for any other wallet
 * failure. More codes may be added: handle unknown codes, for example as `refused`.
 *
 * - `declined`: the user closed or declined the wallet's prompt. Retryable.
 * - `popup_blocked`: the browser blocked the social signer's window. Retry from a click.
 * - `busy`: another call on this signer is still open; that call is unaffected.
 *   A wallet that never answers keeps the signer busy: create a new signer.
 */
export type SignerErrorCode =
  | "declined"
  | "popup_blocked"
  | "busy"
  | "wrong_network"
  | "wrong_address"
  | "not_connected"
  | "refused";

export class SignerError extends Error {
  readonly code: SignerErrorCode;

  constructor(code: SignerErrorCode, options?: { cause?: unknown }) {
    super(code, options);
    this.name = "SignerError";
    this.code = code;
  }
}

/**
 * The sign-in proof that the server package's `signIn.verify()` accepts. It is
 * declared here rather than imported: this package must not depend on the server.
 */
export interface SignInProof {
  /** The bech32 address the wallet signed for. */
  address: string;
  /** The COSE_Sign1 from the wallet's data signature, hex. */
  signature: string;
  /** The COSE_Key from the wallet's data signature, hex. */
  key: string;
}

export interface Signer {
  /**
   * Enables the wallet. Call it from a click: browsers block wallet popups
   * otherwise. `address` is the wallet's change address; `addresses` is every
   * bech32 address it holds (used addresses and the change address), once each.
   */
  connect(): Promise<{ address: string; addresses: string[] }>;
  /**
   * Signs the nonce's UTF-8 bytes with the connected wallet: with
   * `options.address` if given, else with the change address. Throws
   * `wrong_address` when the wallet does not hold `options.address`.
   */
  signIn(nonce: string, options?: SignInOptions): Promise<SignInProof>;
  /**
   * Signs the wallet out. The social signer ends the login session in UTXOS's
   * window, so call it from a click; it must be connected first, and it stays
   * connected when the call fails. The browser-wallet signer only forgets the
   * enabled wallet: CIP-30 has no disconnect, so the wallet may still list the
   * site as connected. Either way a later `connect()` starts again. It does not
   * end the app's own session.
   */
  disconnect(): Promise<void>;
  /**
   * Asks the wallet for signatures on a built transaction and returns the same
   * transaction with those witnesses added. The body bytes are not changed.
   *
   * The wallet must hold the session's address: `options.address`, else the
   * factory's `address`. Pass it here when the server verified the sign-in
   * after this signer was created, so the connected wallet signs without a
   * second `connect()`.
   */
  sign(unsignedTx: string, options?: SignOptions): Promise<string>;
}

export interface SignInOptions {
  /** The bech32 address to sign with. The wallet must hold it. Defaults to the change address. */
  address?: string | undefined;
}

export interface SignOptions {
  /**
   * The session's signed-in address (bech32), as the server verified it. Takes
   * precedence over the factory's `address`.
   */
  address?: string | undefined;
}

export interface SignerOptions {
  network: Network;
  /**
   * The session's signed-in address (bech32), when it is known as the signer is
   * created, as after a page reload. `sign()` needs it, here or in its own
   * options: the wallet must hold it. It is never taken from `signIn`: the
   * server decides which address is verified.
   */
  address?: string | undefined;
}

export type Operation = "connect" | "signIn" | "sign" | "disconnect";

/**
 * User-declined codes per operation. CIP-30: APIError -3 (Refused) for enable,
 * DataSignError 3 for signData, TxSignError 2 for signTx. UTXOS's window
 * reports a closed or declined window with the same codes, and with code 2
 * when signing out, which CIP-30 has no call for.
 */
export const DECLINED_CODE: Record<Operation, number> = {
  connect: -3,
  signIn: 3,
  sign: 2,
  // UTXOS's window reports a closed window while signing out as code 2.
  disconnect: 2,
};

/** What a wallet must do for `createSigner`. Each wallet adapter implements one. */
export interface WalletPort {
  changeAddress(): Promise<string>;
  /** Every address the wallet holds: used addresses and the change address. */
  heldAddresses(): Promise<string[]>;
  onNetwork(network: Network): Promise<boolean>;
  signData(
    address: string,
    payloadHex: string,
  ): Promise<{ signature: string; key: string }>;
  /** Asks for a witness set only, and returns it as CBOR hex. */
  signTx(unsignedTx: string): Promise<string>;
  /** Signs the wallet out, or only forgets it where the wallet has no sign-out. */
  disconnect(): Promise<void>;
}

export interface WalletAdapter {
  /** Enables the wallet. Throws the wallet's own error; `classify` maps it. */
  open(): Promise<WalletPort>;
  classify(error: unknown, operation: Operation): SignerErrorCode;
  /** True when signing out needs the wallet's own window, so it needs a connection. */
  disconnectNeedsWallet?: boolean;
}

/**
 * Builds the connect / signIn / disconnect / sign signer over one wallet
 * adapter. Throws a TypeError when `network` is not one of the {@link Network}
 * names.
 */
export function createSigner(
  options: SignerOptions,
  adapter: WalletAdapter,
): Signer {
  if (!NETWORKS.includes(options.network)) {
    throw new TypeError(
      `network must be one of ${NETWORKS.join(", ")}, got ${JSON.stringify(options.network)}`,
    );
  }
  let port: WalletPort | undefined;
  // One call at a time: wallet windows answer whichever call is listening, so
  // overlapping calls could take each other's result.
  let inFlight = false;
  const exclusive =
    <A extends unknown[], T>(run: (...args: A) => Promise<T>) =>
    async (...args: A): Promise<T> => {
      if (inFlight) throw new SignerError("busy");
      inFlight = true;
      try {
        return await run(...args);
      } finally {
        inFlight = false;
      }
    };

  const failure = (error: unknown, operation: Operation): SignerError =>
    new SignerError(adapter.classify(error, operation), { cause: error });

  const connected = (): WalletPort => {
    if (port === undefined) throw new SignerError("not_connected");
    return port;
  };

  return {
    connect: exclusive(async () => {
      // A failed reconnect must not leave an earlier wallet in place for sign().
      port = undefined;
      let opened: WalletPort;
      try {
        opened = await adapter.open();
      } catch (error) {
        throw failure(error, "connect");
      }
      const address = await query(() => opened.changeAddress());
      const addresses = [...new Set(await query(() => opened.heldAddresses()))];
      port = opened;
      return { address, addresses };
    }),

    signIn: exclusive(async (nonce: string, signInOptions?: SignInOptions) => {
      const wallet = connected();
      const address =
        signInOptions?.address ?? (await query(() => wallet.changeAddress()));
      if (
        signInOptions?.address !== undefined &&
        !(await query(() => wallet.heldAddresses())).includes(address)
      ) {
        throw new SignerError("wrong_address");
      }
      let data: { signature: string; key: string };
      try {
        data = await wallet.signData(address, utf8Hex(nonce));
      } catch (error) {
        throw failure(error, "signIn");
      }
      return { address, signature: data.signature, key: data.key };
    }),

    disconnect: exclusive(async () => {
      if (port === undefined) {
        if (adapter.disconnectNeedsWallet === true) {
          throw new SignerError("not_connected");
        }
        return;
      }
      try {
        await port.disconnect();
      } catch (error) {
        throw failure(error, "disconnect");
      }
      port = undefined;
    }),

    sign: exclusive(async (unsignedTx: string, signOptions?: SignOptions) => {
      const address = signOptions?.address ?? options.address;
      if (address === undefined) {
        throw new TypeError(
          "sign() needs the session's `address`: pass it to sign() or to the signer factory",
        );
      }
      const wallet = connected();
      if (!(await query(() => wallet.onNetwork(options.network)))) {
        throw new SignerError("wrong_network");
      }
      if (!(await query(() => wallet.heldAddresses())).includes(address)) {
        throw new SignerError("wrong_address");
      }
      let witnessSet: string;
      try {
        witnessSet = await wallet.signTx(unsignedTx);
      } catch (error) {
        throw failure(error, "sign");
      }
      return addVkeyWitnesses(unsignedTx, witnessSet);
    }),
  };
}

/**
 * Adds the vkey witnesses of `witnessSetHex` to `unsignedTxHex`. cardano-sdk
 * keeps the body's original bytes through a decode and re-encode, so the body
 * is byte-for-byte what it was. Refuses a witness set that adds no vkey witness.
 */
export function addVkeyWitnesses(
  unsignedTxHex: string,
  witnessSetHex: string,
): string {
  let tx: Serialization.Transaction;
  let incoming: Serialization.TransactionWitnessSet;
  try {
    tx = Serialization.Transaction.fromCbor(TxCBOR(unsignedTxHex));
    incoming = Serialization.TransactionWitnessSet.fromCbor(
      HexBlob(witnessSetHex),
    );
  } catch (error) {
    throw new SignerError("refused", { cause: error });
  }

  const witnessSet = tx.witnessSet();
  const existing = witnessSet.vkeys()?.toCore() ?? [];
  const seen = new Set(existing.map(([vkey]) => vkey));
  const added = (incoming.vkeys()?.toCore() ?? []).filter(
    ([vkey]) => !seen.has(vkey),
  );
  if (added.length === 0) throw new SignerError("refused");

  witnessSet.setVkeys(
    Serialization.CborSet.fromCore(
      [...existing, ...added],
      Serialization.VkeyWitness.fromCore,
    ),
  );
  tx.setWitnessSet(witnessSet);
  return tx.toCbor();
}

/** Runs one wallet query; a failure while reading the wallet is a refusal. */
async function query<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    throw new SignerError("refused", { cause: error });
  }
}

function utf8Hex(text: string): string {
  return Array.from(new TextEncoder().encode(text), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
