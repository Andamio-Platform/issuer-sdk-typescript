import type { IssuerMeta } from "./generated/contract.js";
import {
  flows,
  type AccountResult,
  type CheckResult,
  type SubmitResult,
  type WaitOptions,
  type WaitResult,
} from "./flows.js";
import {
  call,
  operations,
  type AnyOperation,
  type Input,
  type Output,
} from "./operations.js";
import { serverTime, type BuildPending, type Pending } from "./pending.js";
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

/** A build's pending record without the fields the client adds: what the write is about. */
type Without<P> = P extends unknown
  ? Omit<P, "v" | "alias" | "since" | "tx_hash">
  : never;
type Described = Without<BuildPending>;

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
   *
   * `landed` carries the `tx_hash` of the row that matched, when the row has
   * one. An account creation has none.
   */
  check(pending: Pending, options?: RequestOptions): Promise<CheckResult>;
  /**
   * Calls `check` until the write lands or `timeoutMs` passes. The first check
   * runs at once. A transient error (no answer, an unusable answer, a 5xx or a
   * 429) counts as a pending check: the wait checks again after `intervalMs`.
   * Any other error propagates at once. A check still running at the deadline
   * is cut short, and the wait returns `stalled`. A non-positive or non-finite
   * `intervalMs` or `timeoutMs` throws a `TypeError` before any request.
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

  const server = flows(transport, body);

  return {
    config: (options) => body("issuer-v1-config-get")(undefined, options),
    quota: (options) => body("issuer-v1-quota")(undefined, options),
    submit: server.submit,
    check: server.check,
    wait: server.wait,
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
      getOrCreate: server.getOrCreate,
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
