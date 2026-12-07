import {
  IssuerApiError,
  IssuerConnectionError,
  IssuerResponseError,
} from "./errors.js";
import type { AccountActivityItem } from "./generated/contract.js";
import { call, operations, type Input, type Output } from "./operations.js";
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

type Ops = typeof operations;
type In<K extends keyof Ops> = Input<Ops[K]>;
type Out<K extends keyof Ops> = Output<Ops[K]>;

/** The client's call for one operation: its input and options, to its response body. */
export type Body = <K extends keyof Ops>(
  key: K,
) => (input?: In<K>, options?: RequestOptions) => Promise<Out<K>>;

/** The error codes a submit refuses with, as `refused` reports them. */
export type SubmitRefusalCode =
  | "BUILD_EXPIRED"
  | "BUILD_NOT_FOUND"
  | "TRANSACTION_FAILED"
  | "QUOTA_EXHAUSTED"
  | "ACCOUNT_DISABLED";

/** A write's status after a submit: `submitted` has the hash, `unknown` needs a look at the chain, `refused` needs a new build or a new quota. */
export type SubmitResult =
  | { status: "submitted"; pending: Pending & { tx_hash: string } }
  | { status: "unknown"; pending: Pending }
  | { status: "refused"; code: SubmitRefusalCode; rebuild: boolean };

/** An account creation's status. */
export type AccountResult =
  | { status: "exists"; alias: string }
  | { status: "taken" }
  | { status: "created"; pending: AccountPending }
  | { status: "unknown"; pending: AccountPending };

/** A write's status in the caller's activity or account list. `landed` has the matched row's transaction hash, when the row has one. */
export type CheckResult =
  { status: "landed"; tx_hash?: string } | { status: "pending" };

/** The end of a wait: the write landed, or the wait gave up first. */
export type WaitResult =
  { status: "landed"; tx_hash?: string } | { status: "stalled" };

export interface WaitOptions {
  /** Time between checks, in milliseconds: finite and above 0. Defaults to 5 s. */
  intervalMs?: number;
  /**
   * How long to wait before giving up, in milliseconds: finite and above 0.
   * Defaults to 10 min. A timeout shorter than the indexer's lag weakens the
   * safety of building again after `stalled`, because the write may land after
   * the wait gives up. Keep the default unless there is a reason.
   */
  timeoutMs?: number;
  /** Aborts the wait; it then throws the signal's `reason`. */
  signal?: AbortSignal;
}

/** The submit answers that refuse the write, by error code: the code, and whether a rebuild helps. */
const SUBMIT_REFUSALS: readonly (readonly [
  number,
  SubmitRefusalCode,
  boolean,
])[] = [
  [410, "BUILD_EXPIRED", true],
  [404, "BUILD_NOT_FOUND", true],
  [400, "TRANSACTION_FAILED", true],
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
 * cannot be used, 409 ALREADY_SUBMITTED, 502 SUBMISSION_ERROR, a 502 or 504
 * with no error code (an answer from infrastructure in front of the gateway),
 * or an abort of the caller's `signal` (the gateway sends on a context that
 * outlives the call).
 */
function mayHaveLanded(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  if (
    error instanceof IssuerConnectionError ||
    error instanceof IssuerResponseError ||
    isApiError(error, 409, "ALREADY_SUBMITTED") ||
    isApiError(error, 502, "SUBMISSION_ERROR")
  ) {
    return true;
  }
  return (
    error instanceof IssuerApiError &&
    error.code === null &&
    (error.status === 502 || error.status === 504)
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
    default:
      return true;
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

/** The server flows over a transport. `body` is the client's helper for one operation. */
export function flows(transport: Transport, body: Body) {
  const submit = async (
    signedTx: string,
    pending: Pending,
    options?: RequestOptions,
  ): Promise<SubmitResult> => {
    let answer: { tx_hash?: unknown };
    try {
      answer = (
        await call(
          transport,
          operations["issuer-v1-submit"],
          { tx: signedTx },
          options,
        )
      ).body;
    } catch (error) {
      // An answer that leaves the write's state open: the caller checks the
      // chain before it acts.
      if (mayHaveLanded(error, options?.signal) || isApiError(error, 503)) {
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
    const takenUnlessListed = async (): Promise<AccountResult> =>
      (await holdings()).includes(alias)
        ? { status: "exists", alias }
        : { status: "taken" };

    const listed = await holdings();
    if (listed.length > 0) {
      return {
        status: "exists",
        alias: listed.includes(alias) ? alias : (listed[0] ?? alias),
      };
    }
    const availabilityOp = operations["issuer-v1-check-alias-availability"];
    const lookup = await call(transport, availabilityOp, { alias }, options);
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
    try {
      const response = await call(
        transport,
        operations["issuer-v1-accounts-create"],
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
        ? { status: "landed" }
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
      if (match !== undefined) {
        return match.tx_hash
          ? { status: "landed", tx_hash: match.tx_hash }
          : { status: "landed" };
      }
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
   * One check, cut short after `ms`: resolves `undefined` when the bound ends
   * it first. A caller abort rejects with the caller's reason.
   */
  const boundedCheck = async (
    pending: Pending,
    ms: number,
    signal?: AbortSignal,
  ): Promise<CheckResult | undefined> => {
    const bound = new AbortController();
    const timer = setTimeout(() => bound.abort(), ms);
    const onAbort = (): void => bound.abort(signal?.reason);
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      return await check(pending, { signal: bound.signal });
    } catch (error) {
      if (signal?.aborted) throw signal.reason;
      if (bound.signal.aborted && error === bound.signal.reason) {
        return undefined;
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
      if (!Number.isFinite(value) || value <= 0) {
        throw new TypeError(`${name} must be a finite number above 0`);
      }
    }
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      signal?.throwIfAborted();
      let checked: CheckResult | undefined;
      try {
        checked = await boundedCheck(
          pending,
          Math.max(deadline - Date.now(), 0),
          signal,
        );
      } catch (error) {
        if (signal?.aborted || !isTransient(error)) throw error;
        // No answer about the write: check again after the interval.
        checked = { status: "pending" };
      }
      if (checked?.status === "landed") return checked;
      const remaining = deadline - Date.now();
      if (checked === undefined || remaining <= 0) return { status: "stalled" };
      await sleep(Math.min(intervalMs, remaining), signal);
    }
  };
  return { submit, getOrCreate, check, wait };
}
