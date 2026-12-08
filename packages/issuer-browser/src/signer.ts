import { HexBlob, Serialization, TxCBOR } from "@meshsdk/core-cst";

/** The networks the Issuer API serves; the same names as its `/config` `network_id`. */
export type Network = "mainnet" | "preprod";

/** Why a signer call failed. `refused` is the catch-all for any other wallet failure. */
export type SignerErrorCode =
  | "declined"
  | "popup_blocked"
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
  /** Enables the wallet. Call it from a click: browsers block wallet popups otherwise. */
  connect(): Promise<{ address: string }>;
  /** Signs the nonce's UTF-8 bytes with the connected wallet. */
  signIn(nonce: string): Promise<SignInProof>;
  /**
   * Asks the wallet for signatures on a built transaction and returns the same
   * transaction with those witnesses added. The body bytes are not changed.
   */
  sign(unsignedTx: string): Promise<string>;
}

export interface SignerOptions {
  network: Network;
  /**
   * The session's signed-in address (bech32). `sign()` needs it: the wallet must
   * hold it. It is not taken from `signIn`.
   */
  address?: string | undefined;
}

export type Operation = "connect" | "signIn" | "sign";

/**
 * CIP-30 user-declined codes per operation: APIError -3 (Refused) for enable,
 * DataSignError 3 for signData, TxSignError 2 for signTx. UTXOS's window
 * reports a closed or declined window with the same codes.
 */
export const DECLINED_CODE: Record<Operation, number> = {
  connect: -3,
  signIn: 3,
  sign: 2,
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
}

export interface WalletAdapter {
  /** Enables the wallet. Throws the wallet's own error; `classify` maps it. */
  open(): Promise<WalletPort>;
  classify(error: unknown, operation: Operation): SignerErrorCode;
}

/** Builds the connect / signIn / sign triple over one wallet adapter. */
export function createSigner(
  options: SignerOptions,
  adapter: WalletAdapter,
): Signer {
  let port: WalletPort | undefined;

  const failure = (error: unknown, operation: Operation): SignerError =>
    new SignerError(adapter.classify(error, operation), { cause: error });

  const connected = (): WalletPort => {
    if (port === undefined) throw new SignerError("not_connected");
    return port;
  };

  return {
    async connect() {
      // A failed reconnect must not leave an earlier wallet in place for sign().
      port = undefined;
      let opened: WalletPort;
      try {
        opened = await adapter.open();
      } catch (error) {
        throw failure(error, "connect");
      }
      const address = await query(() => opened.changeAddress());
      port = opened;
      return { address };
    },

    async signIn(nonce) {
      const wallet = connected();
      const address = await query(() => wallet.changeAddress());
      let data: { signature: string; key: string };
      try {
        data = await wallet.signData(address, utf8Hex(nonce));
      } catch (error) {
        throw failure(error, "signIn");
      }
      return { address, signature: data.signature, key: data.key };
    },

    async sign(unsignedTx) {
      const wallet = connected();
      if (!(await query(() => wallet.onNetwork(options.network)))) {
        throw new SignerError("wrong_network");
      }
      if (options.address === undefined) {
        throw new TypeError(
          "sign() needs the session's `address`: pass it to the signer factory",
        );
      }
      const address = options.address;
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
    },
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
