// The routes an integrator's server puts between its browser code and the
// Issuer API. Each handler takes the request's JSON and the user's session and
// returns the JSON to answer with; wire them to your framework's routes, and
// turn what a handler throws into a reply with `errorReply`.
//
// `Session` stands for your session store, kept on the server (a database row,
// a server-side session): the handler changes it, your framework saves it. It
// holds the sign-in nonce and the pending write, which the browser must never
// be able to change. Each handler must read and save the session as one atomic
// step (a row lock, a compare-and-set on a version): a store that lets two
// requests of one session read the same state lets them both send a write.

import { createHash, randomUUID } from "node:crypto";

import {
  IssuerApiError,
  IssuerResponseError,
  createIssuer,
  isSignInNetwork,
  signIn,
  type Pending,
  type SignInChallenge,
  type SignInNetwork,
  type SignInProof,
} from "@andamio/issuer-server";

export interface Session {
  /** The sign-in nonce issued to this session, until the browser answers it. */
  challenge?: SignInChallenge;
  /** The wallet address the user proved they hold. */
  address?: string;
  /** The user's Andamio account, once it is on chain. */
  alias?: string;
  /** An account being created under this alias, until it lands. */
  newAlias?: string;
  /** The user's write in flight: built, or sent, until it lands or stalls. */
  pending?: Pending;
  /** Names the build in `pending`: a submit for another build is refused. */
  buildId?: string;
  /** When `pending` was sent, in ms: it must never be sent again. */
  sentAt?: number;
  /** How the last sent write ended, until the next one is sent. */
  ended?: "landed" | "stalled";
}

/** A route's answer: the HTTP status and the JSON body. */
export interface Reply {
  status: number;
  body: unknown;
}

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

const issuer = createIssuer({ apiKey: env("ANDAMIO_API_KEY") });

/**
 * A deadline for one SDK call: the SDK sets none of its own. A submit or an
 * account create aborted after it was sent comes back `unknown`, and is
 * tracked like any other.
 */
const timeout = () => ({ signal: AbortSignal.timeout(30_000) });

/** Ends the write in flight, built or sent. */
function endWrite(session: Session): void {
  delete session.newAlias;
  delete session.pending;
  delete session.buildId;
  delete session.sentAt;
}

/** The site users sign in to. The wallet shows it in the text it signs. */
const DOMAIN = "app.example.com";

/** The key's network, read once: it does not change for a key. A failed read is not kept. */
let network: Promise<SignInNetwork> | undefined;
function keyNetwork(): Promise<SignInNetwork> {
  network ??= issuer.config(timeout()).then(({ data }) => {
    if (!isSignInNetwork(data?.network_id)) {
      throw new Error(`unexpected network: ${data?.network_id}`);
    }
    return data.network_id;
  });
  network.catch(() => (network = undefined));
  return network;
}

/** GET /api/config: what the browser needs to create its signer. */
export async function getConfig(): Promise<Reply> {
  const { data } = await issuer.config(timeout());
  return {
    status: 200,
    body: { network: data?.network_id, socialProjectId: data?.project_id },
  };
}

/** POST /api/sign-in/challenge: a nonce for the wallet to sign. */
export function postChallenge(session: Session): Reply {
  session.challenge = signIn.challenge({ domain: DOMAIN });
  return { status: 200, body: { nonce: session.challenge.nonce } };
}

/** POST /api/sign-in/verify: the browser's signed nonce, from `signer.signIn`. */
export async function postVerify(
  session: Session,
  proof: SignInProof,
): Promise<Reply> {
  const issued = session.challenge;
  // Use the nonce up before checking it, so it cannot be tried twice.
  delete session.challenge;
  if (!issued) return { status: 400, body: { error: "no_challenge" } };

  const result = signIn.verify(proof, issued, { network: await keyNetwork() });
  if (!result.ok) return { status: 401, body: { error: result.reason } };

  if (session.address !== result.address) {
    // A sent write belongs to the address that sent it: keep it until it
    // lands or stalls, so it is never built and sent a second time.
    if (session.sentAt) {
      return { status: 409, body: { error: "write_in_flight" } };
    }
    delete session.alias;
    delete session.ended;
    endWrite(session);
  }
  // Give the session a new ID here, with your framework's regenerate call,
  // so an ID someone set before the sign-in is not signed in with it.
  session.address = result.address;
  return { status: 200, body: { address: result.address } };
}

/** GET /api/session: who is signed in, for the page after a reload. */
export function getSession(session: Session): Reply {
  if (!session.address) return { status: 401, body: { error: "signed_out" } };
  return {
    status: 200,
    body: { address: session.address, alias: session.alias ?? null },
  };
}

/**
 * POST /api/account: the user's account, created under `alias` if the address
 * has none. An address can hold several accounts: this returns `alias` when the
 * address lists it, else its first account, and `accounts` lists them all.
 */
export async function postAccount(
  session: Session,
  input: { alias: string },
): Promise<Reply> {
  if (!session.address) return { status: 401, body: { error: "signed_out" } };
  if (session.pending)
    return { status: 409, body: { error: "write_in_flight" } };

  const result = await issuer.accounts.getOrCreate(
    { address: session.address, alias: input.alias },
    timeout(),
  );
  switch (result.status) {
    case "exists":
      // `accounts` lists every alias the address holds: with more than one,
      // the page can let the user switch to another.
      session.alias = result.alias;
      return {
        status: 200,
        body: { alias: result.alias, accounts: result.accounts },
      };
    case "taken":
      return { status: 409, body: { error: "alias_taken" } };
    case "created":
    case "unknown":
      // `unknown`: the create may have landed. The status route finds out;
      // the account is usable once it has (see getStatus).
      session.newAlias = input.alias;
      session.pending = result.pending;
      session.sentAt = Date.now();
      delete session.ended;
      return { status: 202, body: { alias: input.alias } };
  }
}

/** POST /api/evidence: builds a learner's evidence submission for the browser to sign. */
export async function postEvidence(
  session: Session,
  input: { courseId: string; credentialHash: string; evidence: string },
): Promise<Reply> {
  if (!session.alias) return { status: 401, body: { error: "no_account" } };
  // One write at a time: a new build would lose track of one already sent.
  if (session.sentAt) {
    return { status: 409, body: { error: "write_in_flight" } };
  }

  const build = await issuer.build.submitEvidence(
    {
      alias: session.alias,
      course_id: input.courseId,
      credential_hash: input.credentialHash,
      // Written on chain, public and permanent: send a hash, keep the text in
      // your own database.
      evidence_info: createHash("sha256").update(input.evidence).digest("hex"),
    },
    timeout(),
  );
  // Every build works the same way: keep its `pending`, send `unsigned_tx`.
  // A new build replaces one not yet sent; `buildId` lets the submit refuse a
  // transaction signed from the old one, in another tab.
  session.pending = build.pending;
  session.buildId = randomUUID();
  // The last write's outcome is no longer the answer to "how did it end".
  delete session.ended;
  return {
    status: 200,
    body: { unsignedTx: build.unsigned_tx, buildId: session.buildId },
  };
}

/** POST /api/submit: the transaction the browser signed with `signer.sign`. */
export async function postSubmit(
  session: Session,
  input: { signedTx: string; buildId: string },
): Promise<Reply> {
  if (!session.pending) return { status: 400, body: { error: "no_build" } };
  // A write is sent once, even when its outcome is unknown: a second click,
  // a resent request or another tab ends here.
  if (session.sentAt) return { status: 409, body: { error: "already_sent" } };
  // Signed from a build that a newer one replaced: build again.
  if (input.buildId !== session.buildId) {
    return { status: 409, body: { error: "build_replaced", rebuild: true } };
  }

  // Marked as sent before the send. With a compare-and-set store, save this
  // mark first: a request that fails to save it sends nothing. Unmarked when
  // the API says nothing was sent.
  session.sentAt = Date.now();
  let result;
  try {
    result = await issuer.submit(input.signedTx, session.pending, timeout());
  } catch (error) {
    // The submit throws only when nothing was sent.
    delete session.sentAt;
    throw error;
  }
  switch (result.status) {
    case "submitted":
      // Keep the record with its tx_hash: the status route matches on it.
      session.pending = result.pending;
      return { status: 202, body: { txHash: result.pending.tx_hash } };
    case "unknown":
      // It may have landed. Never send it again: poll the status route.
      return { status: 202, body: { txHash: null } };
    case "refused":
      // `rebuild`: the build is used up; build again. Otherwise the build is
      // kept: MISSING_SIGNATURE, sign it again; QUOTA_EXHAUSTED, submit it
      // again after a top-up, until it expires; ACCOUNT_DISABLED, nothing the
      // user can do.
      delete session.sentAt;
      if (result.rebuild) endWrite(session);
      return {
        status: 409,
        body: { error: result.code, rebuild: result.rebuild },
      };
  }
}

/**
 * How long a sent write may take to show. A write that has not shown by then
 * has almost certainly failed; the status route checks once more, then lets the
 * user build it again.
 */
const STALL_MS = 10 * 60_000;

/**
 * GET /api/status: one check of the sent write. The browser polls it. With no
 * write in flight it answers how the last one ended, so every tab polling it
 * learns the same outcome, or `none`.
 */
export async function getStatus(session: Session): Promise<Reply> {
  if (!session.pending || !session.sentAt) {
    return { status: 200, body: { status: session.ended ?? "none" } };
  }

  let result;
  try {
    result = await issuer.check(session.pending, timeout());
  } catch (error) {
    // A check that keeps failing must not hold the write open for good.
    if (Date.now() - session.sentAt < STALL_MS) throw error;
    result = { status: "stalled" } as const;
  }
  if (result.status === "landed") {
    // Only an account create sets newAlias: the account is usable now.
    if (session.newAlias) session.alias = session.newAlias;
  } else if (Date.now() - session.sentAt < STALL_MS) {
    return { status: 200, body: result };
  }
  // Landed, or stalled: either way the write is over, and the user may write
  // again. A stalled write is built again from the start.
  endWrite(session);
  session.ended = result.status === "landed" ? "landed" : "stalled";
  return {
    status: 200,
    body: result.status === "landed" ? result : { status: "stalled" },
  };
}

/**
 * Turns a thrown error into a reply. The request ID lets Andamio support find
 * the request; show it to the user. A `code` of null means the answer did not
 * come from the API (a proxy, a rate limit at the edge).
 */
export function errorReply(error: unknown): Reply {
  if (error instanceof IssuerApiError) {
    // Pass on what the user can act on: their input (400, 404, 422), the
    // account's quota or state (402), a course the account does not hold
    // (403 COURSE_NOT_AUTHORIZED). A 401 or another 403 (the API key) or a 5xx
    // is this server's problem.
    // Only what the user can act on carries the API's code.
    const passOn =
      [400, 402, 404, 422].includes(error.status) ||
      (error.status === 403 && error.code === "COURSE_NOT_AUTHORIZED");
    return passOn
      ? {
          status: error.status,
          body: { error: error.code, requestId: error.requestId },
        }
      : {
          status: 502,
          body: { error: "upstream_error", requestId: error.requestId },
        };
  }
  if (error instanceof IssuerResponseError) {
    // An answer the SDK could not use: Andamio support needs its request ID.
    return {
      status: 502,
      body: { error: "upstream_unusable", requestId: error.requestId },
    };
  }
  return { status: 502, body: { error: "upstream_unavailable" } };
}
