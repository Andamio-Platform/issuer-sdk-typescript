// The browser side of the routes in routes.ts: sign in, sign a build, submit
// it and poll its status.
//
// Each wallet window needs its own click: browsers block a window that does
// not open soon after one. So every function here that opens a window is the
// handler of its own click, and slow work, such as building a transaction,
// runs before the click that signs:
//
//   click "Connect"  -> connectWallet()  -> nonce
//   click "Sign in"  -> signIn(nonce)    -> the verified address
//   prepareEvidence() (no window)        -> unsignedTx
//   click "Sign"     -> signAndSubmit(unsignedTx, address)
//
// On page load, and after `signAndSubmit` throws, call `resume()`: it waits
// for a write already sent, so the user is not asked to sign it again.
//
// One signer serves the whole session. It signs only for the address the
// server verified, passed to `sign()`. After a page reload the page has a new
// signer that is not connected: create it with the session's address, and
// call `reconnect()` from a click before the click that signs.

import {
  SignerError,
  createBrowserWalletSigner,
  createSocialSigner,
  type Signer,
} from "@andamio/issuer-browser";

/** POSTs JSON. Returns the status and body; throws only for a failure no route answers with. */
async function call(
  path: string,
  body?: unknown,
): Promise<{ status: number; body: unknown }> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  if (res.status >= 500) throw new Error(`${path}: ${res.status}`);
  return { status: res.status, body: await res.json() };
}

/** POSTs JSON and returns the body of a 2xx answer; throws otherwise. */
async function post(path: string, body?: unknown): Promise<unknown> {
  const res = await call(path, body);
  if (res.status >= 300) {
    throw new Error(`${path}: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body;
}

/**
 * A signer for the wallet the user picked, or for social login when they
 * picked none. Create it before the first click. `address` is the session's
 * verified address when it is known at creation, as after a page reload.
 */
export async function createSigner(
  walletId?: string,
  address?: string,
): Promise<Signer> {
  const res = await fetch("/api/config");
  const config = (await res.json()) as {
    network: "mainnet" | "preprod";
    socialProjectId: string;
  };
  return walletId
    ? createBrowserWalletSigner({ walletId, network: config.network, address })
    : createSocialSigner({
        socialProjectId: config.socialProjectId,
        network: config.network,
        address,
      });
}

/** Click "Connect": opens the wallet, then fetches a sign-in challenge. */
export async function connectWallet(signer: Signer): Promise<string> {
  await signer.connect();
  const { nonce } = (await post("/api/sign-in/challenge")) as { nonce: string };
  return nonce;
}

/** Click "Sign in": proves to your server that the user holds the address. */
export async function signIn(signer: Signer, nonce: string): Promise<string> {
  const proof = await signer.signIn(nonce);
  const { address } = (await post("/api/sign-in/verify", proof)) as {
    address: string;
  };
  return address;
}

/**
 * Click "Reconnect", after a page reload when the session is already signed
 * in: `sign()` needs a connected signer, and connecting opens the wallet.
 */
export async function reconnect(signer: Signer): Promise<void> {
  await signer.connect();
}

/** Builds an evidence submission on your server. Opens no window. */
export async function prepareEvidence(input: {
  courseId: string;
  credentialHash: string;
  evidence: string;
}): Promise<string> {
  const { unsignedTx } = (await post("/api/evidence", input)) as {
    unsignedTx: string;
  };
  return unsignedTx;
}

/**
 * What a "Sign" click ended in: the write landed; the user declined (click
 * again); the build is used up, or the write did not land in time (prepare a
 * new one); or the submit was refused with `code` (MISSING_SIGNATURE: click
 * again; QUOTA_EXHAUSTED: tell the user; already_sent: the write was sent
 * before, from another click or tab, so call `resume()`).
 */
export type SignOutcome =
  | { status: "landed" | "declined" | "rebuild" }
  | { status: "refused"; code: string };

/**
 * Click "Sign": signs the build for the verified address, submits it and waits
 * for it to land.
 */
export async function signAndSubmit(
  signer: Signer,
  unsignedTx: string,
  address: string,
): Promise<SignOutcome> {
  let signedTx: string;
  try {
    signedTx = await signer.sign(unsignedTx, { address });
  } catch (error) {
    if (error instanceof SignerError && error.code === "declined") {
      return { status: "declined" };
    }
    throw error;
  }
  const res = await call("/api/submit", { signedTx });
  if (res.status === 409) {
    const { error, rebuild } = res.body as { error: string; rebuild?: boolean };
    return rebuild ? { status: "rebuild" } : { status: "refused", code: error };
  }
  if (res.status !== 202) {
    throw new Error(`/api/submit: ${res.status} ${JSON.stringify(res.body)}`);
  }
  switch (await resume()) {
    case "landed":
      return { status: "landed" };
    case "stalled":
      return { status: "rebuild" };
    case "none":
      throw new Error("the session no longer holds the write it sent");
  }
}

/**
 * Waits for the sent write to end, polling the status route. The server ends
 * it: landed, or stalled after ten minutes. With no write in flight it returns
 * how the last one ended, or `none` when there was none. Opens no window; if it
 * throws (the network, a server error), call it again.
 */
export async function resume(): Promise<"landed" | "stalled" | "none"> {
  for (;;) {
    const res = await fetch("/api/status");
    if (!res.ok) throw new Error(`/api/status: ${res.status}`);
    const { status } = (await res.json()) as { status: string };
    if (status === "landed" || status === "stalled" || status === "none") {
      return status;
    }
    await new Promise((resolve) => setTimeout(resolve, 5_000));
  }
}
