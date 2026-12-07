/**
 * A build's write, as the wait finds it in the caller's activity. Every build
 * returns one, with `v: 1` (the record's version). Each kind carries the
 * fields its wait matches on; `tx_hash` is set once a submit has one.
 */
interface PendingBase {
  /** The record's version. Only 1 is read; `check` and `wait` reject any other. */
  v: 1;
  /** The caller: the `alias` the build was made for. */
  alias: string;
  /**
   * When the build answered, as an ISO 8601 string: the server's clock from
   * the answer's `Date` header, or this machine's clock when the answer has
   * no usable `Date` header. A write lands after its build answered, so it
   * lands at or after a server-clock `since`; a local clock running ahead of
   * the server can put `since` after the write.
   */
  since: string;
  /** The transaction hash, once a submit has one. */
  tx_hash?: string;
}

/** A write on a course: the course's teachers, claims, and course creation. */
export interface CoursePending extends PendingBase {
  kind: "course_create" | "course_teachers_update" | "credential_claim";
  course_id: string;
}

/** A write on credentials, matched by their hashes. */
export interface CredentialPending extends PendingBase {
  kind: "credential_create" | "credential_remove" | "evidence_submit";
  course_id: string;
  /** The credentials the write is about: lowercase hex. */
  credential_hashes: string[];
}

/** The approval of learners' evidence, matched by the learners. */
export interface ApprovalPending extends PendingBase {
  kind: "evidence_approve";
  course_id: string;
  /** The learners whose evidence the approval accepts. */
  learners: string[];
}

/** An account creation, matched by the address's account list. */
export interface AccountPending extends PendingBase {
  kind: "account_create";
  /** The address the account is created for. */
  address: string;
}

/**
 * What a wait needs to find a write: a build's in the caller's activity, or an
 * account creation's in its address's account list. It is plain JSON and not
 * sealed: keep it on your server, next to the session it belongs to, and never
 * take it back from a browser.
 */
export type Pending =
  CoursePending | CredentialPending | ApprovalPending | AccountPending;

/** The activity `kind` a build's write shows as once its transaction lands. */
export type PendingKind = Pending["kind"];

/** A write that has a build: every pending kind but an account creation. */
export type BuildPending = Exclude<Pending, AccountPending>;

/** The server time of an answer, from its `Date` header, as ISO 8601. */
export function serverTime(headers: Headers): string {
  const time = Date.parse(headers.get("Date") ?? "");
  return new Date(Number.isNaN(time) ? Date.now() : time).toISOString();
}
