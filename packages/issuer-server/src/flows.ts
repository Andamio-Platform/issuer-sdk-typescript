import {
  IssuerApiError,
  IssuerConnectionError,
  IssuerResponseError,
} from "./errors.js";
import type { AccountActivityItem } from "./generated/contract.js";
import { bodyFor, operations, respondFor } from "./operations.js";
import {
  serverTime,
  type AccountPending,
  type BuildPending,
  type Pending,
} from "./pending.js";
import {
  unusableAnswer,
  type RequestOptions,
  type Transport,
} from "./request.js";

/** The error codes a submit refuses with, as `refused` reports them. */
export type SubmitRefusalCode =
  | "BUILD_EXPIRED"
  | "BUILD_NOT_FOUND"
  | "TRANSACTION_FAILED"
  | "MISSING_SIGNATURE"
  | "QUOTA_EXHAUSTED"
  | "ACCOUNT_DISABLED";

/** A write's status after a submit: `submitted` has the hash, `unknown` needs a look at the chain, `refused` needs a signature, a new build or a new quota. */
export type SubmitResult =
  | { status: "submitted"; pending: Pending & { tx_hash: string } }
  | { status: "unknown"; pending: Pending }
  | { status: "refused"; code: SubmitRefusalCode; rebuild: boolean };

/** An account creation's status. */
export type AccountResult =
  | { status: "exists"; alias: string; accounts: string[] }
  | { status: "taken" }
  | { status: "created"; pending: AccountPending }
  | { status: "unknown"; pending: AccountPending };

/** A write that landed. `tx_hash` is set when the pending record has one. */
type Landed = { status: "landed"; tx_hash?: string };

/** A write's status in the caller's activity or account list. */
export type CheckResult = Landed | { status: "pending" };

/**
 * The end of a wait. `landed` is a write that landed before the deadline.
 * `stalled` means the last check, at the deadline, got an answer and did not
 * find the write. When that check got no answer, `wait` throws instead.
 */
export type WaitResult = Landed | { status: "stalled" };

export interface WaitOptions {
  /**
   * Time between checks, in milliseconds: above 0 and at most 2147483647
   * (about 24.8 days). Defaults to 5 s.
   */
  intervalMs?: number;
  /**
   * How long to wait before giving up, in milliseconds: above 0 and at most
   * 2147483647 (about 24.8 days). Defaults to 10 min. Every check gets a
   * budget of at least one `intervalMs`, so `wait` can return up to
   * `intervalMs` after the timeout. A timeout shorter than the time a landed
   * write takes to show in `check` weakens the safety of building again after `stalled`, because the write
   * may land after the wait gives up. Keep the default unless there is a
   * reason.
   */
  timeoutMs?: number;
  /** Aborts the wait; it then throws the signal's `reason`. */
  signal?: AbortSignal;
}

/** The server flows: a submit, a check and a wait for a build's write, and the account creation. */
export interface Flows {
  /**
   * `POST /submit`: sends a signed transaction. Never throws for a status the
   * caller can act on: a refused or unknown write comes back as a result. A
   * submit that is `unknown` may still have landed: no answer, an answer that
   * cannot be used, 409 ALREADY_SUBMITTED, any 5xx but a 503 with an error
   * code or a 502 BAD_GATEWAY, or an abort of `signal` after the request was
   * sent (the API may still send it). A transaction with no signature is
   * refused as MISSING_SIGNATURE without `rebuild`: sign the same build and
   * send it again. A transaction too large for the network is refused before
   * it is sent, as TRANSACTION_FAILED with `rebuild`: build it again with less
   * content. `check` the pending record before sending the transaction again.
   *
   * Throws `IssuerApiError` only when nothing was sent: 400 BAD_REQUEST (an
   * unparseable body, an empty `tx`, or a `tx` that is not a valid
   * transaction), 401, 403, 503 with an error code (the API key could not be
   * checked), 502 BAD_GATEWAY (the build or sponsoring failed before the
   * send), and any other 4xx the SDK does not know.
   */
  submit(
    signedTx: string,
    pending: Pending,
    options?: RequestOptions,
  ): Promise<SubmitResult>;
  /**
   * Checks a build's write in the caller's activity, or an account's creation
   * in its address's account list. Reads one endpoint, possibly several pages
   * of the activity feed: a page's oldest row older than `since` ends the
   * search. Throws a `TypeError` for a record whose `v` is not 1, or whose
   * `since` does not parse.
   *
   * Without a `tx_hash`, a write is matched by its kind, the caller as
   * `actor`, its time (at or after `since`), and, where the record names them,
   * its credential hashes or learners (an approval also needs `decision`
   * accept). A kind that names neither (`course_create`,
   * `course_teachers_update`, `credential_claim`) matches any write of that
   * kind on the same course at or after `since`. So two such writes in flight
   * can match one landing. Submit gives a `tx_hash`, which removes the
   * ambiguity: a record with one matches by that hash alone.
   *
   * `landed` carries the record's `tx_hash` when it has one. A match made
   * without a hash never reports the matched row's hash, since that row may be
   * another write's.
   */
  check(pending: Pending, options?: RequestOptions): Promise<CheckResult>;
  /**
   * Calls `check` until the write lands or `timeoutMs` passes. The first check
   * runs at once. A transient error (no answer, an unusable answer, a 5xx or a
   * 429) counts as a pending check: the wait checks again after `intervalMs`.
   * Any other error propagates at once. The last check, at the deadline,
   * decides the result: `stalled` when it answered, or its error when it
   * failed transiently. Each check has a budget: the time left to the
   * deadline, and at least one `intervalMs`. A check still running when its
   * budget ends is cut short and throws an `IssuerConnectionError`. An
   * `intervalMs` or `timeoutMs` that is not above 0 and at most 2147483647
   * throws a `TypeError` before any request.
   */
  wait(pending: Pending, options?: WaitOptions): Promise<WaitResult>;
  accounts: {
    /**
     * Creates the account for `address` under `alias`, unless the address
     * already holds an account or the alias is taken. The address lookup runs
     * first on every call, so a call repeated after `unknown` finds the account
     * if it landed. `taken` is answered only after one more lookup, which
     * finds the alias if the create landed first. `alias` in `exists` is the
     * requested alias when listed, else the first account the address lists;
     * `accounts` is every alias the address lists, in the API's order. An
     * address can hold more than one account: when `accounts` has more than
     * one entry, let the user choose instead of taking `alias`.
     * A create that may have landed is `unknown`, by the same rule as
     * `submit`: a 503 with an error code and a 502 BAD_GATEWAY (the create
     * failed before anything was submitted) still throw.
     */
    getOrCreate(
      input: { address: string; alias: string },
      options?: RequestOptions,
    ): Promise<AccountResult>;
  };
}

// Copies of facts the SDK cannot read: the network's maxTxSize protocol
// parameter, which a governance vote can change, and the size of the signature
// the API adds to pay the fee before it sends. Neither is in `/config`.
/** The largest signed transaction the network accepts, in bytes. */
const MAX_TX_BYTES = 16384;
/** The bytes the API adds to a signed transaction when it sends it: the fee payer's signature. */
const SPONSOR_WITNESS_BYTES = 101;

// Node runs a longer timer after 1 ms, so `wait` refuses a longer interval or
// timeout.
/** The longest delay a timer takes, in milliseconds. */
const MAX_TIMER_MS = 2147483647;

/** A submit refusal: the status, the error code, and whether a rebuild helps. */
type SubmitRefusal = readonly [number, SubmitRefusalCode, boolean];

/** The gateway's refusal of a transaction it could not send, one too large among them. */
const TRANSACTION_FAILED: SubmitRefusal = [400, "TRANSACTION_FAILED", true];

/** The submit answers that refuse the write. */
const SUBMIT_REFUSALS: readonly SubmitRefusal[] = [
  [410, "BUILD_EXPIRED", true],
  [404, "BUILD_NOT_FOUND", true],
  TRANSACTION_FAILED,
  // Refused before the build is consumed: the same build, signed, can be sent again.
  [400, "MISSING_SIGNATURE", false],
  [402, "QUOTA_EXHAUSTED", false],
  [402, "ACCOUNT_DISABLED", false],
];

const isApiError = (error: unknown, status: number, code?: string): boolean =>
  error instanceof IssuerApiError &&
  error.status === status &&
  (code === undefined || error.code === code);

/** Whether a failed check says nothing about the write: no answer, an unusable answer, a 5xx or a 429. */
const isTransient = (error: unknown): boolean =>
  error instanceof IssuerConnectionError ||
  error instanceof IssuerResponseError ||
  (error instanceof IssuerApiError &&
    (error.status >= 500 || error.status === 429));

/**
 * Whether a failed write may still have landed: no answer, an answer that
 * cannot be used, 409 ALREADY_SUBMITTED, 502 SUBMISSION_ERROR, any other 5xx
 * but a 503 with an error code or a 502 BAD_GATEWAY (the API key check and a
 * failed build or sponsoring, both before anything is sent; a 5xx with no code
 * came from infrastructure in front of the API, or its body could not be
 * read), or an abort of the caller's `signal` after the request was sent (the
 * API may still send it). A signal already aborted before the request is
 * thrown by the caller instead, and nothing is sent.
 */
function mayHaveLanded(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  if (
    error instanceof IssuerConnectionError ||
    error instanceof IssuerResponseError ||
    isApiError(error, 409, "ALREADY_SUBMITTED")
  ) {
    return true;
  }
  return (
    error instanceof IssuerApiError &&
    error.status >= 500 &&
    !(error.status === 503 && error.code !== null) &&
    !isApiError(error, 502, "BAD_GATEWAY")
  );
}

/** Whether a write in the activity is the one a pending record describes. */
function isWrite(
  pending: BuildPending,
  row: AccountActivityItem,
  since: number,
): boolean {
  if (pending.tx_hash !== undefined) {
    return row.tx_hash === pending.tx_hash && row.kind === pending.kind;
  }
  // A row with no usable timestamp cannot be placed against `since`.
  const at = Date.parse(row.timestamp ?? "");
  if (
    row.kind !== pending.kind ||
    row.actor !== pending.alias ||
    !Number.isFinite(at) ||
    at < since
  ) {
    return false;
  }
  switch (pending.kind) {
    case "course_create":
    case "course_teachers_update":
    case "credential_claim":
      return true;
    case "credential_create":
    case "credential_remove":
    case "evidence_submit":
      return (
        row.credential_hash !== undefined &&
        pending.credential_hashes.includes(row.credential_hash)
      );
    case "evidence_approve":
      return (
        row.decision === "accept" &&
        row.submission_author !== undefined &&
        pending.learners.includes(row.submission_author)
      );
    default: {
      // Adding a build kind without a case here fails to compile.
      const _: never = pending;
      return _;
    }
  }
}

/** Resolves after `ms`, or rejects with the signal's reason when it aborts first. */
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    function onAbort(): void {
      clearTimeout(timer);
      reject(signal?.reason);
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** The `landed` result for a matched write: the record's hash, when it has one. */
function landed(pending: Pending): Landed {
  return pending.tx_hash === undefined
    ? { status: "landed" }
    : { status: "landed", tx_hash: pending.tx_hash };
}

/** The server flows over a transport. */
export function flows(transport: Transport): Flows {
  const body = bodyFor(transport);
  const respond = respondFor(transport);

  const submit = async (
    signedTx: string,
    pending: Pending,
    options?: RequestOptions,
  ): Promise<SubmitResult> => {
    // Thrown before anything is sent: the write has not been submitted.
    options?.signal?.throwIfAborted();
    // Refused before anything is sent when the gateway would send more than
    // the network accepts, with the gateway's own answer to it. `signedTx` is
    // hex: two characters per byte.
    if (signedTx.length / 2 + SPONSOR_WITNESS_BYTES > MAX_TX_BYTES) {
      const [, code, rebuild] = TRANSACTION_FAILED;
      return { status: "refused", code, rebuild };
    }
    let answer: { tx_hash?: unknown };
    try {
      answer = await body("issuer-v1-submit")({ tx: signedTx }, options);
    } catch (error) {
      // An answer that leaves the write's state open: the caller checks the
      // chain before it acts.
      if (mayHaveLanded(error, options?.signal)) {
        return { status: "unknown", pending };
      }
      for (const [status, code, rebuild] of SUBMIT_REFUSALS) {
        if (isApiError(error, status, code)) {
          return { status: "refused", code, rebuild };
        }
      }
      throw error;
    }
    if (typeof answer.tx_hash !== "string" || answer.tx_hash === "") {
      return { status: "unknown", pending };
    }
    return {
      status: "submitted",
      pending: { ...pending, tx_hash: answer.tx_hash },
    };
  };

  const getOrCreate = async (
    input: { address: string; alias: string },
    options?: RequestOptions,
  ): Promise<AccountResult> => {
    const { address, alias } = input;
    const holdings = async (): Promise<readonly string[]> =>
      (await body("issuer-v1-accounts-get")({ address }, options)).data
        ?.accounts ?? [];
    // `taken` only after one more lookup: a create that landed first lists
    // the alias by now.
    const takenUnlessListed = async (): Promise<AccountResult> => {
      const accounts = [...(await holdings())];
      return accounts.includes(alias)
        ? { status: "exists", alias, accounts }
        : { status: "taken" };
    };

    const listed = await holdings();
    if (listed.length > 0) {
      return {
        status: "exists",
        alias: listed.includes(alias) ? alias : (listed[0] ?? alias),
        accounts: [...listed],
      };
    }
    const availabilityOp = operations["issuer-v1-check-alias-availability"];
    const lookup = await respond("issuer-v1-check-alias-availability")(
      { alias },
      options,
    );
    const available = lookup.body.data?.available;
    if (typeof available !== "boolean") {
      throw unusableAnswer(
        lookup,
        availabilityOp,
        "the answer names no boolean available",
      );
    }
    if (!available) return takenUnlessListed();

    // The local clock, read before the request, stands in for the server's
    // when no answer arrives.
    const sentAt = new Date().toISOString();
    const pendingFor = (since: string, tx_hash?: string): AccountPending => ({
      v: 1,
      kind: "account_create",
      address,
      alias,
      since,
      ...(tx_hash !== undefined && { tx_hash }),
    });
    options?.signal?.throwIfAborted();
    try {
      const response = await respond("issuer-v1-accounts-create")(
        { alias, receiver_address: address },
        options,
      );
      const tx_hash = response.body.tx_hash;
      return {
        status: "created",
        pending: pendingFor(
          serverTime(response.headers),
          typeof tx_hash === "string" && tx_hash !== "" ? tx_hash : undefined,
        ),
      };
    } catch (error) {
      // The write may have landed: the caller checks the pending record.
      if (mayHaveLanded(error, options?.signal)) {
        return { status: "unknown", pending: pendingFor(sentAt) };
      }
      if (isApiError(error, 409, "ALIAS_NOT_AVAILABLE")) {
        return takenUnlessListed();
      }
      throw error;
    }
  };

  const check = async (
    pending: Pending,
    options?: RequestOptions,
  ): Promise<CheckResult> => {
    const version: unknown = (pending as { v?: unknown }).v;
    if (version !== 1) {
      throw new TypeError(
        `unsupported pending record: version ${version === undefined ? "none" : String(version)}, expected 1`,
      );
    }
    const since = Date.parse(pending.since);
    if (!Number.isFinite(since)) {
      throw new TypeError(
        `unsupported pending record: since "${String(pending.since)}" is not a date`,
      );
    }
    if (pending.kind === "account_create") {
      const listed = (
        await body("issuer-v1-accounts-get")(
          { address: pending.address },
          options,
        )
      ).data?.accounts;
      return listed?.includes(pending.alias)
        ? landed(pending)
        : { status: "pending" };
    }
    const feed = body("issuer-v1-list-account-activity");
    let cursor: string | undefined;
    for (;;) {
      const page = await feed(
        {
          alias: pending.alias,
          course_id: pending.course_id,
          limit: 100,
          ...(cursor !== undefined && { cursor }),
        },
        options,
      );
      const items = page.data ?? [];
      const match = items.find((row) => isWrite(pending, row, since));
      if (match !== undefined) return landed(pending);
      // A last row with no usable timestamp counts as older than `since`.
      const last = items[items.length - 1];
      const oldest = Date.parse(last?.timestamp ?? "");
      if (last === undefined || !Number.isFinite(oldest) || oldest < since) {
        return { status: "pending" };
      }
      const next = page.meta?.pagination;
      if (!next?.has_more || next.next_cursor === undefined) {
        return { status: "pending" };
      }
      cursor = next.next_cursor;
    }
  };

  /**
   * One check, cut short after `ms`: rejects with an `IssuerConnectionError`
   * when the bound ends it first. A caller abort rejects with the caller's
   * reason.
   */
  const boundedCheck = async (
    pending: Pending,
    ms: number,
    signal?: AbortSignal,
  ): Promise<CheckResult> => {
    const bound = new AbortController();
    const timer = setTimeout(() => bound.abort(), ms);
    const onAbort = (): void => bound.abort(signal?.reason);
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      return await check(pending, { signal: bound.signal });
    } catch (error) {
      if (signal?.aborted) throw signal.reason;
      if (bound.signal.aborted && error === bound.signal.reason) {
        throw new IssuerConnectionError(
          "wait: the check got no answer before the deadline",
          { cause: error },
        );
      }
      throw error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  };

  const wait = async (
    pending: Pending,
    options: WaitOptions = {},
  ): Promise<WaitResult> => {
    const { intervalMs = 5000, timeoutMs = 600000, signal } = options;
    for (const [name, value] of [
      ["intervalMs", intervalMs],
      ["timeoutMs", timeoutMs],
    ] as const) {
      if (typeof value !== "number" || !(value > 0 && value <= MAX_TIMER_MS)) {
        throw new TypeError(
          `${name} must be a number above 0 and at most ${MAX_TIMER_MS}`,
        );
      }
    }
    // A clock that never jumps: a wall-clock step would move the deadline.
    const deadline = performance.now() + timeoutMs;
    for (;;) {
      signal?.throwIfAborted();
      // Why this check said nothing about the write, when it did not.
      let silent: unknown;
      try {
        // A check's budget is the time left, and at least one interval, so the
        // last one scheduled at the deadline still reads. One still running
        // when its budget ends is cut short.
        const checked = await boundedCheck(
          pending,
          Math.max(deadline - performance.now(), intervalMs),
          signal,
        );
        if (checked.status === "landed") return checked;
      } catch (error) {
        if (signal?.aborted || !isTransient(error)) throw error;
        silent = error;
      }
      const remaining = deadline - performance.now();
      if (remaining <= 0) {
        // The last check decides: `stalled` only when it read the write's
        // absence, never on an earlier answer.
        if (silent !== undefined) throw silent;
        return { status: "stalled" };
      }
      await sleep(Math.min(intervalMs, remaining), signal);
    }
  };

  return { submit, check, wait, accounts: { getOrCreate } };
}
