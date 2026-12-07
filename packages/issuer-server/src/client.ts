import {
  IssuerApiError,
  IssuerConnectionError,
  IssuerResponseError,
} from "./errors.js";
import type { AccountActivityItem, IssuerMeta } from "./generated/contract.js";
import {
  call,
  operations,
  type AnyOperation,
  type Input,
  type Output,
} from "./operations.js";
import { serverTime, type AccountPending, type Pending } from "./pending.js";
import {
  createTransport,
  unusableAnswer,
  type RequestOptions,
  type Transport,
  type TransportOptions,
} from "./request.js";

type Ops = typeof operations;
type In<K extends keyof Ops> = Input<Ops[K]>;
type Out<K extends keyof Ops> = Output<Ops[K]>;

/** A method's arguments: its input object, optional when every field is, then options. */
type Args<I> =
  Partial<I> extends I
    ? [input?: I, options?: RequestOptions]
    : [input: I, options?: RequestOptions];

type Method<I, R> = (...args: Args<I>) => Promise<R>;

interface ListBody {
  data?: readonly unknown[];
  meta?: IssuerMeta;
}

/** A page-numbered list: one page per call, or every item through `all()`. */
export interface PagedMethod<I, R extends ListBody> extends Method<I, R> {
  /**
   * Yields every item of the list, fetching pages one at a time as they are
   * needed, from page 1. The input takes no `page`; `limit` sets the page
   * size. The options apply to every page request: a signal bounds the whole
   * iteration, so `AbortSignal.timeout(ms)` is a deadline for all of it.
   */
  all(
    ...args: Args<Omit<I, "page">>
  ): AsyncGenerator<NonNullable<R["data"]>[number], void, undefined>;
}

/** A write that has a build: every pending kind but an account creation. */
type BuildPending = Exclude<Pending, AccountPending>;

/** A build's pending record without the fields the client adds: what the write is about. */
type Without<P> = P extends unknown
  ? Omit<P, "v" | "alias" | "since" | "tx_hash">
  : never;
type Described = Without<BuildPending>;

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

/** Whether a write has landed in the caller's activity or account list. */
export type Settlement = "landed" | "pending";

/** The end of a wait: the write landed, or the wait gave up first. */
export type WaitResult = "landed" | "stalled";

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

/** Credential hashes as the chain writes them: lowercase hex. */
const hashes = (values: readonly string[]): string[] =>
  values.map((value) => value.toLowerCase());

/**
 * Adds `all()` to a page-numbered list: it requests page 1, 2, … and stops at
 * an empty page or at the last page the pagination names.
 */
function pagedMethod<I, R extends ListBody>(
  list: (input?: I, options?: RequestOptions) => Promise<R>,
): PagedMethod<I, R> {
  type Item = NonNullable<R["data"]>[number];
  return Object.assign(list, {
    async *all(
      input?: Omit<I, "page">,
      options?: RequestOptions,
    ): AsyncGenerator<Item, void, undefined> {
      for (let page = 1; ; page++) {
        const answer = await list({ ...input, page } as I, options);
        const items: readonly Item[] = answer.data ?? [];
        yield* items;
        const p = answer.meta?.pagination;
        if (items.length === 0 || (p && p.page * p.page_size >= p.total)) {
          return;
        }
      }
    },
  });
}

/** A build's answer: the API's response body plus the record a wait needs. */
export type Build<R> = R & { pending: Pending };

/**
 * The Issuer API client. Its methods return the API's response bodies
 * unchanged; a build adds `pending` to its body.
 */
export interface Issuer {
  /** `GET /config`: the project and network the API key belongs to. */
  config(options?: RequestOptions): Promise<Out<"issuer-v1-config-get">>;
  /** `GET /quota`: the API key's transaction allocations. */
  quota(options?: RequestOptions): Promise<Out<"issuer-v1-quota">>;
  /**
   * `POST /submit`: sends a signed transaction. Never throws for a status the
   * caller can act on: a refused or unknown write comes back as a result. A
   * submit that is `unknown` may still have landed: no answer, an answer that
   * cannot be used, 409 ALREADY_SUBMITTED, 502 SUBMISSION_ERROR, a 502 or 504
   * with no error code, a 503, or an abort of `signal` (the gateway's send
   * outlives the call). `check` the pending record before sending the
   * transaction again.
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
   * ambiguity.
   */
  check(pending: Pending, options?: RequestOptions): Promise<Settlement>;
  /**
   * Calls `check` until the write lands or `timeoutMs` passes. The first check
   * runs at once. A check still running at the deadline is cut short, and the
   * wait returns `stalled`. Errors from `check` propagate. A non-positive or
   * non-finite `intervalMs` or `timeoutMs` throws a `TypeError` before any
   * request.
   */
  wait(pending: Pending, options?: WaitOptions): Promise<WaitResult>;
  courses: {
    /** `GET /courses` */
    list: PagedMethod<
      In<"issuer-v1-list-courses">,
      Out<"issuer-v1-list-courses">
    >;
    /** `GET /courses/{course_id}` */
    get: Method<In<"issuer-v1-get-course">, Out<"issuer-v1-get-course">>;
    /** `GET /courses/{course_id}/learners` */
    learners: PagedMethod<
      In<"issuer-v1-list-course-learners">,
      Out<"issuer-v1-list-course-learners">
    >;
    /** `GET /courses/{course_id}/teachers` */
    teachers: PagedMethod<
      In<"issuer-v1-list-course-teachers">,
      Out<"issuer-v1-list-course-teachers">
    >;
    /** `GET /courses/{course_id}/stats/teachers` */
    teacherStats: PagedMethod<
      In<"issuer-v1-list-course-teacher-stats">,
      Out<"issuer-v1-list-course-teacher-stats">
    >;
    /** `GET /courses/{course_id}/credentials/issuances` */
    issuances: PagedMethod<
      In<"issuer-v1-list-course-credential-issuances">,
      Out<"issuer-v1-list-course-credential-issuances">
    >;
  };
  addresses: {
    /** `GET /addresses/{address}/accounts`: the aliases an address holds. */
    accounts: Method<
      In<"issuer-v1-accounts-get">,
      Out<"issuer-v1-accounts-get">
    >;
  };
  accounts: {
    /** `GET /accounts/{alias}/availability` */
    availability: Method<
      In<"issuer-v1-check-alias-availability">,
      Out<"issuer-v1-check-alias-availability">
    >;
    /**
     * Creates the account for `address` under `alias`, unless the address
     * already holds an account or the alias is taken. The address lookup runs
     * first on every call, so a call repeated after `unknown` finds the account
     * if it landed. `taken` is answered only after one more lookup, which
     * finds the alias if the create landed first. `alias` in `exists` is the
     * requested alias when listed, else the first account the address lists.
     * A create that may have landed is `unknown`; a 503 still throws.
     */
    getOrCreate(
      input: { address: string; alias: string },
      options?: RequestOptions,
    ): Promise<AccountResult>;
    /** `GET /accounts/{alias}/courses` */
    courses: PagedMethod<
      In<"issuer-v1-list-account-courses">,
      Out<"issuer-v1-list-account-courses">
    >;
    /** `GET /accounts/{alias}/credentials` */
    credentials: PagedMethod<
      In<"issuer-v1-list-account-credentials">,
      Out<"issuer-v1-list-account-credentials">
    >;
    /** `GET /accounts/{alias}/submissions`: the account's evidence, as a learner. */
    submissions: PagedMethod<
      In<"issuer-v1-list-account-submissions">,
      Out<"issuer-v1-list-account-submissions">
    >;
    /** `GET /accounts/{alias}/reviews`: the evidence the account reviews, as a teacher. */
    reviews: PagedMethod<
      In<"issuer-v1-list-account-reviews">,
      Out<"issuer-v1-list-account-reviews">
    >;
    /** `GET /accounts/{alias}/activity`: cursor-paged, so it has no `all()`. */
    activity: Method<
      In<"issuer-v1-list-account-activity">,
      Out<"issuer-v1-list-account-activity">
    >;
  };
  /** Transaction builds. `alias` is always the caller. */
  build: {
    /** `POST /courses/create` */
    createCourse: Method<
      In<"issuer-v1-courses-create">,
      Build<Out<"issuer-v1-courses-create">>
    >;
    /** `POST /courses/{course_id}/teachers` */
    manageTeachers: Method<
      In<"issuer-v1-courses-teachers">,
      Build<Out<"issuer-v1-courses-teachers">>
    >;
    /** `POST /courses/{course_id}/credentials/create` */
    createCredentials: Method<
      In<"issuer-v1-credentials-create">,
      Build<Out<"issuer-v1-credentials-create">>
    >;
    /** `POST /courses/{course_id}/credentials/remove` */
    removeCredentials: Method<
      In<"issuer-v1-credentials-remove">,
      Build<Out<"issuer-v1-credentials-remove">>
    >;
    /** `POST /courses/{course_id}/credentials/{credential_hash}/evidence/submit` */
    submitEvidence: Method<
      In<"issuer-v1-evidence-submit">,
      Build<Out<"issuer-v1-evidence-submit">>
    >;
    /** `POST /courses/{course_id}/credentials/{credential_hash}/evidence/update` */
    updateEvidence: Method<
      In<"issuer-v1-evidence-update">,
      Build<Out<"issuer-v1-evidence-update">>
    >;
    /** `POST /courses/{course_id}/credentials/evidence/approve` */
    approveEvidence: Method<
      In<"issuer-v1-evidence-approve">,
      Build<Out<"issuer-v1-evidence-approve">>
    >;
    /** `POST /courses/{course_id}/credentials/claim` */
    claimCredentials: Method<
      In<"issuer-v1-credentials-claim">,
      Build<Out<"issuer-v1-credentials-claim">>
    >;
  };
}

export type IssuerOptions = TransportOptions;

/** Creates an Issuer API client. Server only: it holds the API key. */
export function createIssuer(options: IssuerOptions): Issuer {
  return client(createTransport(options));
}

/** The client over a transport. Exported for the flows and the tests. */
export function client(transport: Transport): Issuer {
  const body =
    <K extends keyof Ops>(key: K) =>
    async (input?: In<K>, options?: RequestOptions): Promise<Out<K>> =>
      (
        await call<AnyOperation>(
          transport,
          operations[key],
          input ?? {},
          options,
        )
      ).body as Out<K>;

  const paged = <K extends keyof Ops>(key: K) =>
    pagedMethod(
      body(key) as (
        input?: In<K>,
        options?: RequestOptions,
      ) => Promise<Out<K> & ListBody>,
    );

  /**
   * Sends a build and adds its pending record. `describe` names what the
   * write is about, from the input and the answer; it calls `unusable` when
   * the answer cannot describe the write.
   */
  const build =
    <K extends keyof Ops>(
      key: K,
      describe: (
        input: In<K>,
        answer: Out<K>,
        unusable: (problem: string) => never,
      ) => Described,
    ) =>
    async (input: In<K>, options?: RequestOptions): Promise<Build<Out<K>>> => {
      const op = operations[key];
      // A copy, so `pending` describes the request sent even when the caller
      // changes the input object while the call runs.
      const sent = structuredClone(input);
      const response = await call<AnyOperation>(transport, op, sent, options);
      const answer = response.body as Out<K>;
      const unusable = (problem: string): never => {
        throw unusableAnswer(response, op, problem);
      };
      const pending: BuildPending = {
        ...describe(sent, answer, unusable),
        v: 1,
        alias: (sent as { alias: string }).alias,
        since: serverTime(response.headers),
      };
      return { ...answer, pending };
    };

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
  ): Promise<Settlement> => {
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
      return listed?.includes(pending.alias) ? "landed" : "pending";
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
      if (items.some((row) => isWrite(pending, row, since))) return "landed";
      // A last row with no usable timestamp counts as older than `since`.
      const last = items[items.length - 1];
      const oldest = Date.parse(last?.timestamp ?? "");
      if (last === undefined || !Number.isFinite(oldest) || oldest < since) {
        return "pending";
      }
      const next = page.meta?.pagination;
      if (!next?.has_more || next.next_cursor === undefined) return "pending";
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
  ): Promise<Settlement | undefined> => {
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
      const settled = await boundedCheck(
        pending,
        Math.max(deadline - Date.now(), 0),
        signal,
      );
      if (settled === "landed") return "landed";
      const remaining = deadline - Date.now();
      if (settled === undefined || remaining <= 0) return "stalled";
      await sleep(Math.min(intervalMs, remaining), signal);
    }
  };

  return {
    config: (options) => body("issuer-v1-config-get")(undefined, options),
    quota: (options) => body("issuer-v1-quota")(undefined, options),
    submit,
    check,
    wait,
    courses: {
      list: paged("issuer-v1-list-courses"),
      get: body("issuer-v1-get-course"),
      learners: paged("issuer-v1-list-course-learners"),
      teachers: paged("issuer-v1-list-course-teachers"),
      teacherStats: paged("issuer-v1-list-course-teacher-stats"),
      issuances: paged("issuer-v1-list-course-credential-issuances"),
    },
    addresses: {
      accounts: body("issuer-v1-accounts-get"),
    },
    accounts: {
      availability: body("issuer-v1-check-alias-availability"),
      getOrCreate,
      courses: paged("issuer-v1-list-account-courses"),
      credentials: paged("issuer-v1-list-account-credentials"),
      submissions: paged("issuer-v1-list-account-submissions"),
      reviews: paged("issuer-v1-list-account-reviews"),
      activity: body("issuer-v1-list-account-activity"),
    },
    build: {
      // Course create is the one build that takes its course from the answer.
      // The wait finds a write by its course, so an answer without one cannot
      // be waited on.
      createCourse: build(
        "issuer-v1-courses-create",
        (_, answer, unusable) => ({
          kind: "course_create",
          course_id:
            answer.course_id || unusable("the answer names no course_id"),
        }),
      ),
      manageTeachers: build("issuer-v1-courses-teachers", (input) => ({
        kind: "course_teachers_update",
        course_id: input.course_id,
      })),
      createCredentials: build(
        "issuer-v1-credentials-create",
        (input, answer, unusable) => ({
          kind: "credential_create",
          course_id: input.course_id,
          // The gateway always names them on a 200; without them the write
          // cannot be found.
          credential_hashes: hashes(
            Array.isArray(answer.credential_hashes)
              ? answer.credential_hashes
              : unusable("the answer names no credential_hashes"),
          ),
        }),
      ),
      removeCredentials: build("issuer-v1-credentials-remove", (input) => ({
        kind: "credential_remove",
        course_id: input.course_id,
        credential_hashes: hashes(input.credentials_to_remove),
      })),
      submitEvidence: build("issuer-v1-evidence-submit", (input) => ({
        kind: "evidence_submit",
        course_id: input.course_id,
        credential_hashes: hashes([input.credential_hash]),
      })),
      updateEvidence: build("issuer-v1-evidence-update", (input) => ({
        kind: "evidence_submit",
        course_id: input.course_id,
        credential_hashes: hashes([input.credential_hash]),
      })),
      approveEvidence: build("issuer-v1-evidence-approve", (input) => ({
        kind: "evidence_approve",
        course_id: input.course_id,
        learners: [...input.approvals],
      })),
      claimCredentials: build("issuer-v1-credentials-claim", (input) => ({
        kind: "credential_claim",
        course_id: input.course_id,
      })),
    },
  };
}
