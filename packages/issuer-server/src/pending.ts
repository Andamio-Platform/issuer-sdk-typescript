/**
 * The activity `kind` a build's write shows as once its transaction lands.
 * Both evidence builds, submit and update, show as `evidence_submit`.
 */
export type PendingKind =
  | "course_create"
  | "course_teachers_update"
  | "credential_create"
  | "credential_remove"
  | "evidence_submit"
  | "evidence_approve"
  | "credential_claim";

/**
 * What a wait needs to find a build's write in the caller's activity. Every
 * build returns one. It is plain JSON and not sealed: keep it on your server,
 * next to the session it belongs to, and never take it back from a browser.
 */
export interface Pending {
  kind: PendingKind;
  /** The caller: the `alias` the build was made for. */
  alias: string;
  course_id: string;
  /** The credentials the write is about, when it names any. */
  credential_hashes?: string[];
  /** The learners the write is about: the approved ones, for `evidence_approve`. */
  learners?: string[];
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

/** The server time of an answer, from its `Date` header, as ISO 8601. */
export function serverTime(headers: Headers): string {
  const time = Date.parse(headers.get("Date") ?? "");
  return new Date(Number.isNaN(time) ? Date.now() : time).toISOString();
}
