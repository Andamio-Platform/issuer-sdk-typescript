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
   * The server's clock when the build answered (its `Date` header), as an ISO
   * 8601 string; the local clock when the answer had no usable `Date` header.
   * The write lands at or after it.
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
