/* eslint-disable */
/* tslint:disable */
/*
 * ---------------------------------------------------------------
 * ## THIS FILE WAS GENERATED VIA SWAGGER-TYPESCRIPT-API        ##
 * ##                                                           ##
 * ## AUTHOR: acacode                                           ##
 * ## SOURCE: https://github.com/acacode/swagger-typescript-api ##
 * ---------------------------------------------------------------
 */

export interface AccountActivityItem {
  /** Actor is the alias of the account that performed this event. */
  actor?: string;
  /** CourseID identifies the course this event relates to, when applicable. */
  course_id?: string;
  /**
   * CredentialHash identifies the credential this event relates to — see
   * info.description for the full definition. Set on submit/switch/leave/
   * modules events. Never set on credential_claim events: a claim records
   * the learner's cumulative state, not one credential, so those carry
   * CredentialHashes instead.
   */
  credential_hash?: string;
  /**
   * CredentialHashes lists the credentials swept by a credential_claim
   * event — what the learner actually earned. Set only on credential_claim
   * events.
   */
  credential_hashes?: string[];
  /** Decision is the assessment outcome, set only on evidence_approve events. */
  decision?: "accept" | "refuse" | (string & {});
  /** Kind determines which other fields on this object are populated. */
  kind?:
    | "course_create"
    | "course_teachers_update"
    | "credential_create"
    | "credential_remove"
    | "evidence_submit"
    | "evidence_approve"
    | "credential_claim"
    | "enrollment"
    | "credential_update"
    | "assignment_switch"
    | "assignment_leave"
    | (string & {});
  /** Slot is the on-chain slot the event was recorded at. */
  slot?: number;
  /**
   * SubmissionAuthor is the alias of the learner whose submission this event
   * relates to, set on submit/switch/leave/assess events.
   */
  submission_author?: string;
  /**
   * TeachersAdded lists teacher aliases added by this event, set only on
   * course_teachers_update.
   */
  teachers_added?: string[];
  /**
   * TeachersRemoved lists teacher aliases removed by this event, set only
   * on course_teachers_update.
   */
  teachers_removed?: string[];
  /** Timestamp is the ISO timestamp the event occurred. */
  timestamp?: string;
  /** TxHash is the on-chain transaction hash for this event. */
  tx_hash?: string;
}

export interface AccountActivityMeta {
  pagination?: AccountActivityPagination;
}

export interface AccountActivityPagination {
  has_more?: boolean;
  next_cursor?: string;
}

export interface AccountActivityResponse {
  data?: AccountActivityItem[];
  meta?: AccountActivityMeta;
}

export interface AccountCourseItem {
  /** CourseID identifies the course. */
  course_id?: string;
  /** Owner is the alias of the course's owning account. */
  owner?: string;
  /**
   * Relationship is one of owned/teaching/enrolled. enrolled excludes anyone
   * who has since claimed a credential — they move to
   * /accounts/{alias}/credentials.
   */
  relationship?: "owned" | "teaching" | "enrolled" | (string & {});
  /**
   * Since marks a different event depending on relationship: course
   * creation (owned), teacher-add (teaching), or enrolment (enrolled).
   */
  since?: string;
}

export interface AccountCoursesResponse {
  data?: AccountCourseItem[];
  meta?: IssuerMeta;
}

export interface AccountCredentialItem {
  /** ClaimedAt is the ISO timestamp the credential was claimed. */
  claimed_at?: string;
  /** ClaimedTx is the on-chain transaction hash of the claim. */
  claimed_tx?: string;
  /** CourseID identifies the course the credential belongs to. */
  course_id?: string;
  /**
   * CredentialHash identifies the credential, scoped to this course — see
   * info.description for the full credential_hash definition.
   */
  credential_hash?: string;
}

export interface AccountCredentialsResponse {
  data?: AccountCredentialItem[];
  meta?: IssuerMeta;
}

export interface AccountQuotaAllocation {
  /** Limit is the total quota for this allocation. */
  limit?: number;
  /** Remaining is Limit minus Used. */
  remaining?: number;
  /**
   * Scope uses the "route:<key>" vocabulary shared with the per-call
   * X-Quota-Scope header. Course-scope allocations are not listed.
   */
  scope?: string;
  /** Used is how much of Limit has been consumed. */
  used?: number;
}

export interface AccountQuotaResponse {
  allocations?: AccountQuotaAllocation[];
}

export interface AccountQuotaResponseEnvelope {
  data?: AccountQuotaResponse;
  meta?: object;
}

export interface AccountReviewItem {
  /** CourseID identifies the course the review belongs to. */
  course_id?: string;
  /**
   * CredentialHash identifies the credential under review, scoped to this
   * course — see info.description for the full credential_hash definition.
   */
  credential_hash?: string;
  /** The `evidence_info` sent with the submission, returned exactly as sent. If the on-chain value is not text, its hex is returned. */
  evidence_hash?: string;
  /** Learner is the alias of the account that submitted the evidence. */
  learner?: string;
  /**
   * Status is derived from the latest decision for (course, credential,
   * learner). pending means no decision has been made yet; ended means the
   * commitment closed without one, because the learner left the assignment
   * or switched away from it. A decision outlives a later end, so a refused
   * submission stays rejected.
   */
  status?: "pending" | "accepted" | "rejected" | "ended" | (string & {});
  /** When the latest submission or update was made. On `GET /accounts/{alias}/submissions`, `submitted_at` stays the original. */
  submitted_at?: string;
  /** The transaction hash of the latest submission or update. */
  submitted_tx?: string;
}

export interface AccountReviewsResponse {
  data?: AccountReviewItem[];
  meta?: IssuerMeta;
}

export interface AccountSubmissionItem {
  /** CourseID identifies the course the submission belongs to. */
  course_id?: string;
  /**
   * CredentialHash identifies the credential being submitted for, scoped to
   * this course — see info.description for the full credential_hash definition.
   */
  credential_hash?: string;
  /** The `evidence_info` sent with the submission, returned exactly as sent. If the on-chain value is not text, its hex is returned. */
  evidence_hash?: string;
  /**
   * Status is derived from the latest decision for (course, credential,
   * learner). pending means no decision has been made yet; ended means the
   * commitment closed without one, because the learner left the assignment
   * or switched away from it. A decision outlives a later end, so a refused
   * submission stays rejected.
   */
  status?: "pending" | "accepted" | "rejected" | "ended" | (string & {});
  /** SubmittedAt is the original submission timestamp. */
  submitted_at?: string;
  /** The transaction hash of the latest submission or update. */
  submitted_tx?: string;
  /** UpdatedAt is the latest submission-update timestamp. */
  updated_at?: string;
}

export interface AccountSubmissionsResponse {
  data?: AccountSubmissionItem[];
  meta?: IssuerMeta;
}

export interface AliasAvailabilityEnvelope {
  data?: AliasAvailabilityResponse;
}

export interface AliasAvailabilityResponse {
  /** Alias is the alias that was checked. */
  alias?: string;
  /** Available is true if the alias is not yet taken on-chain. */
  available?: boolean;
}

export interface ApproveEvidenceRequest {
  /**
   * Plain text alias of the teacher approving the evidence.
   * @minLength 1
   * @maxLength 31
   * @example "AcmeIssuer"
   */
  alias: string;
  /**
   * Aliases of learners whose evidence is being accepted. One to 30 aliases;
   * each alias may appear once (aliases compare exactly, case-sensitive).
   * @maxItems 30
   * @minItems 1
   * @uniqueItems true
   * @example ["alice","bob"]
   */
  approvals: string[];
}

export interface ClaimCredentialRequest {
  /**
   * Plain text alias of the learner claiming earned credentials.
   * @minLength 1
   * @maxLength 31
   * @example "alice"
   */
  alias: string;
}

export interface CourseCredentialItem {
  /**
   * CredentialHash identifies the credential, scoped to this course — see
   * info.description for the full credential_hash definition.
   */
  credential_hash?: string;
  /** DefinedAt is the ISO timestamp the credential was defined. */
  defined_at?: string;
  /** DefinedTx is the transaction hash that defined the credential. */
  defined_tx?: string;
  /**
   * Slts are the learning-target texts this credential was defined from —
   * credential_hash's preimage. Lets an issuer identify which submitted
   * definition each listed credential_hash corresponds to, without protocol
   * tooling.
   */
  slts?: string[];
}

export interface CourseDetailItem {
  /** CourseID is the on-chain course identifier. */
  course_id?: string;
  /** CreatedAt is the ISO timestamp of course creation. */
  created_at?: string;
  /** CreatedTx is the transaction hash of course creation. */
  created_tx?: string;
  /** Credentials are the credentials this course defines. */
  credentials?: CourseCredentialItem[];
  /** Owner is the course owner's account alias. */
  owner?: string;
}

export interface CourseDetailResponse {
  data?: CourseDetailItem;
  meta?: IssuerMeta;
}

export interface CourseLearnerItem {
  /** Alias is the learner's account alias. */
  alias?: string;
  /** EnrolledAt is the ISO timestamp of enrolment. */
  enrolled_at?: string;
  /** EnrolledTx is the transaction hash that enrolled the learner. */
  enrolled_tx?: string;
}

export interface CourseLearnersResponse {
  data?: CourseLearnerItem[];
  meta?: IssuerMeta;
}

export interface CourseListItem {
  /** CourseID is the on-chain course identifier. */
  course_id?: string;
  /** CreatedAt is the ISO timestamp of course creation. */
  created_at?: string;
  /** CreatedTx is the transaction hash of course creation. */
  created_tx?: string;
  /** Owner is the course owner's account alias. */
  owner?: string;
}

export interface CourseTeacherItem {
  /** AddedAt is the ISO timestamp the teacher was added to the course. */
  added_at?: string;
  /** AddedTx is the transaction hash that added the teacher. */
  added_tx?: string;
  /** Alias is the teacher's account alias. */
  alias?: string;
}

export interface CourseTeacherStatsResponse {
  data?: TeacherStatsItem[];
  meta?: IssuerMeta;
}

export interface CourseTeachersResponse {
  data?: CourseTeacherItem[];
  meta?: IssuerMeta;
}

export interface CoursesListResponse {
  data?: CourseListItem[];
  meta?: IssuerMeta;
}

export interface CreateAccountRequest {
  /**
   * Plain text alias, 1 to 31 ASCII characters.
   * @minLength 1
   * @maxLength 31
   * @example "JohnDoe"
   */
  alias: string;
  /** Wallet address of the end-user the account is created for. Must be the end-user's own wallet, not Andamio's. */
  receiver_address: string;
}

export interface CreateCourseRequest {
  /**
   * Plain text alias of the course owner, 1 to 31 ASCII characters.
   * @minLength 1
   * @maxLength 31
   * @example "AcmeIssuer"
   */
  alias: string;
  /**
   * The course's first Teachers, at most 10. Include the owner's alias if the owner should teach.
   * @maxItems 10
   * @minItems 1
   * @uniqueItems true
   */
  teachers: string[];
}

export interface CreateCredentialsRequest {
  /**
   * Plain text alias of the teacher issuing the credentials.
   * @minLength 1
   * @maxLength 31
   * @example "AcmeIssuer"
   */
  alias: string;
  /**
   * Credential definitions to create. One credential definition defines exactly
   * one claimable credential. 1 to 25 entries, none the same as another: two
   * entries with the same `slts` in the same order are the same credential,
   * whatever their `prereq_credential_hashes` or `allowed_student_state_ids`.
   * Each entry needs at least one item in `slts`, each item at most 140 ASCII
   * characters. Each value in `prereq_credential_hashes` is a 64-character hex
   * credential hash. Each value in `allowed_student_state_ids` is a 56-character
   * hex state id; send `[]` for none.
   * @maxItems 25
   * @minItems 1
   * @uniqueItems true
   */
  credentials_to_add: MintModuleV2[];
}

export interface CreateCredentialsResponse {
  /**
   * Per-definition credential hashes, index-aligned with the submitted
   * credentials_to_add array (same order the caller submitted).
   */
  credential_hashes?: string[];
  /** Unsigned transaction (hex-encoded), ready for the client to sign. */
  unsigned_tx?: string;
}

export interface CredentialIssuanceItem {
  /** Alias is the recipient account's alias. */
  alias?: string;
  /** ApprovedAt is the ISO timestamp the issuance was approved. */
  approved_at?: string;
  /** ApprovedTx is the transaction hash of the approval. */
  approved_tx?: string;
  /** ClaimedAt is the ISO timestamp the credential was claimed; absent if not yet claimed. */
  claimed_at?: string;
  /** ClaimedTx is the transaction hash of the claim; absent if not yet claimed. */
  claimed_tx?: string;
  /**
   * CredentialHash identifies the credential, scoped to this course — see
   * info.description for the full credential_hash definition.
   */
  credential_hash?: string;
}

export interface CredentialIssuancesListResponse {
  data?: CredentialIssuanceItem[];
  meta?: IssuerMeta;
}

export interface GetAccountsEnvelope {
  data?: GetAccountsResponse;
}

export interface GetAccountsResponse {
  /**
   * Aliases of the user accounts held at this address.
   * @example ["alice","bob"]
   */
  accounts?: string[];
  /** Address is the Cardano address that was queried. */
  address?: string;
}

/** Error code and message */
export interface IssuerErrorDetail {
  /**
   * Code is a stable machine-readable error identifier.
   * @example "BAD_REQUEST"
   */
  code: string;
  /**
   * Message is a human-readable description of the error.
   * @example "Invalid input provided"
   */
  message: string;
}

/** Issuer error response envelope */
export interface IssuerErrorEnvelope {
  /** Error code and message */
  error: IssuerErrorDetail;
}

export interface IssuerMeta {
  pagination?: IssuerPagination;
}

export interface IssuerPagination {
  /**
   * Page is the current page number (1-based).
   * @example 1
   */
  page: number;
  /**
   * PageSize is the number of items per page.
   * @example 20
   */
  page_size: number;
  /**
   * Total is the total number of items across all pages.
   * @example 100
   */
  total: number;
}

export interface LoginConfigEnvelope {
  data?: LoginConfigResponse;
}

export interface LoginConfigResponse {
  /** NetworkId is the Cardano network derived from the API key prefix (mainnet or preprod). */
  network_id?: string;
  /** The social login project ID for this environment. The same for every key in the environment. */
  project_id?: string;
}

export interface ManageTeachersRequest {
  /**
   * Plain text alias of the course owner performing the change.
   * @minLength 1
   * @maxLength 31
   * @example "AcmeIssuer"
   */
  alias: string;
  /**
   * Aliases of teachers to add to the course, at most 30. Name at least one alias in `teachers_to_add` or `teachers_to_remove`; an alias can appear only once across both lists.
   * @maxItems 30
   * @uniqueItems true
   */
  teachers_to_add?: string[];
  /** Aliases of teachers to remove from the course. Name at least one alias in `teachers_to_add` or `teachers_to_remove`; an alias can appear only once across both lists. */
  teachers_to_remove?: string[];
}

export interface MintModuleV2 {
  allowed_student_state_ids?: string[];
  prereq_credential_hashes?: string[];
  slts?: string[];
}

export interface RemoveCredentialsRequest {
  /**
   * Plain text alias of the teacher removing the credentials.
   * @minLength 1
   * @maxLength 31
   * @example "AcmeIssuer"
   */
  alias: string;
  /**
   * Credential hashes to remove: 1 to 25, each a 64-character hex credential
   * hash (upper or lower case), none the same as another. The same hash in
   * different case counts as the same hash.
   * @maxItems 25
   * @minItems 1
   * @uniqueItems true
   */
  credentials_to_remove: string[];
}

export interface SubmitEvidenceRequest {
  /**
   * Plain text alias of the learner submitting evidence.
   * @minLength 1
   * @maxLength 31
   * @example "alice"
   */
  alias: string;
  /**
   * A reference to the submitted evidence, at most 140 characters. A hash of
   * the evidence is recommended; a public URL is fine where the evidence is
   * already public. This value is written to the blockchain verbatim and is
   * public and permanent. Do not put private information here. Required;
   * missing or empty is rejected with 400 before any build. At most 140
   * ASCII characters (every character U+007F or below); longer or non-ASCII
   * values are rejected with 400.
   * @minLength 1
   * @maxLength 140
   */
  evidence_info: string;
}

export interface SubmitRequest {
  /**
   * The signed transaction (hex).
   * @example "84a40081..."
   */
  tx: string;
}

export interface SubmittedTxResponse {
  /** Transaction hash (hex-encoded). */
  tx_hash?: string;
}

export interface TeacherStatsItem {
  /** Alias is the teacher's account alias. */
  alias?: string;
  /** AssessmentsAccepted is the count of those assessments that accepted the submission. */
  assessments_accepted?: number;
  /** AssessmentsRejected is the count of those assessments that rejected the submission. */
  assessments_rejected?: number;
  /** AssessmentsTotal is the count of assessments this teacher has made. */
  assessments_total?: number;
  /**
   * CredentialsDefined is the count of credentials this teacher has defined
   * for the course.
   */
  credentials_defined?: number;
  /** LastActiveAt is the ISO timestamp of the teacher's most recent activity on the course. */
  last_active_at?: string;
  /** LastActiveSlot is the native Cardano slot for LastActiveAt (precise ordering). */
  last_active_slot?: number;
}

export interface UnsignedTxResponse {
  /** Unsigned transaction (hex-encoded), ready for the client to sign. */
  unsigned_tx?: string;
}

export interface UnsignedTxResponseWithCourseId {
  /** The newly created course identifier. */
  course_id?: string;
  /** Unsigned transaction (hex-encoded), ready for the client to sign. */
  unsigned_tx?: string;
}

export interface UpdateEvidenceRequest {
  /**
   * Plain text alias of the learner updating evidence.
   * @minLength 1
   * @maxLength 31
   * @example "alice"
   */
  alias: string;
  /**
   * A reference to the submitted evidence, at most 140 characters. A hash of
   * the evidence is recommended; a public URL is fine where the evidence is
   * already public. This value is written to the blockchain verbatim and is
   * public and permanent. Do not put private information here. Required;
   * missing or empty is rejected with 400 before any build. At most 140
   * ASCII characters (every character U+007F or below); longer or non-ASCII
   * values are rejected with 400.
   * @minLength 1
   * @maxLength 140
   */
  evidence_info: string;
}

export type IssuerV1AccountsCreateData = SubmittedTxResponse;

export type IssuerV1ListAccountActivityData = AccountActivityResponse;

export type IssuerV1CheckAliasAvailabilityData = AliasAvailabilityEnvelope;

export type IssuerV1ListAccountCoursesData = AccountCoursesResponse;

export type IssuerV1ListAccountCredentialsData = AccountCredentialsResponse;

export type IssuerV1ListAccountReviewsData = AccountReviewsResponse;

export type IssuerV1ListAccountSubmissionsData = AccountSubmissionsResponse;

export type IssuerV1AccountsGetData = GetAccountsEnvelope;

export type IssuerV1ConfigGetData = LoginConfigEnvelope;

export type IssuerV1ListCoursesData = CoursesListResponse;

export type IssuerV1CoursesCreateData = UnsignedTxResponseWithCourseId;

export type IssuerV1GetCourseData = CourseDetailResponse;

export type IssuerV1CredentialsClaimData = UnsignedTxResponse;

export type IssuerV1CredentialsCreateData = CreateCredentialsResponse;

export type IssuerV1EvidenceApproveData = UnsignedTxResponse;

export type IssuerV1ListCourseCredentialIssuancesData =
  CredentialIssuancesListResponse;

export type IssuerV1CredentialsRemoveData = UnsignedTxResponse;

export type IssuerV1EvidenceSubmitData = UnsignedTxResponse;

export type IssuerV1EvidenceUpdateData = UnsignedTxResponse;

export type IssuerV1ListCourseLearnersData = CourseLearnersResponse;

export type IssuerV1ListCourseTeacherStatsData = CourseTeacherStatsResponse;

export type IssuerV1ListCourseTeachersData = CourseTeachersResponse;

export type IssuerV1CoursesTeachersData = UnsignedTxResponse;

export type IssuerV1QuotaData = AccountQuotaResponseEnvelope;

export type IssuerV1SubmitData = SubmittedTxResponse;

export namespace Accounts {
  /**
   * @description Create an account for an end-user. Andamio builds, sponsors, and submits the transaction in a single call — the transaction hash is returned directly, with no signing or follow-up submit needed.
   * @tags Issuer
   * @name IssuerV1AccountsCreate
   * @summary Create an account for an end-user (submitted by Andamio — returns a transaction hash, no signing step)
   * @request POST:/accounts/create
   * @secure
   */
  export namespace IssuerV1AccountsCreate {
    export type RequestParams = {};
    export type RequestQuery = {};
    export type RequestBody = CreateAccountRequest;
    export type RequestHeaders = {};
    export type ResponseBody = IssuerV1AccountsCreateData;
  }

  /**
   * @description An account's on-chain activity feed (cursor/keyset-paginated). Scoped to the calling key's allocated courses.
   * @tags Issuer
   * @name IssuerV1ListAccountActivity
   * @summary List an account's activity
   * @request GET:/accounts/{alias}/activity
   * @secure
   */
  export namespace IssuerV1ListAccountActivity {
    export type RequestParams = {
      /** Account alias to query */
      alias: string;
    };
    export type RequestQuery = {
      /**
       * Lens: admin, teacher, learner, all
       * @default "all"
       */
      role?: string;
      /** Filter to one course */
      course_id?: string;
      /** Keyset cursor from a prior next_cursor */
      cursor?: string;
      /** Items per page (max 100) */
      limit?: number;
    };
    export type RequestBody = never;
    export type RequestHeaders = {};
    export type ResponseBody = IssuerV1ListAccountActivityData;
  }

  /**
   * @description Checks whether an on-chain alias is available. Requires an enterprise API key; intended for client-side form validation when adding collaborators. Platform-global (not tenant-scoped) — exposes only identity existence, never enterprise data.
   * @tags Issuer
   * @name IssuerV1CheckAliasAvailability
   * @summary Check alias availability
   * @request GET:/accounts/{alias}/availability
   * @secure
   */
  export namespace IssuerV1CheckAliasAvailability {
    export type RequestParams = {
      /** Access Token Alias */
      alias: string;
    };
    export type RequestQuery = {};
    export type RequestBody = never;
    export type RequestHeaders = {};
    export type ResponseBody = IssuerV1CheckAliasAvailabilityData;
  }

  /**
   * @description An account's course relationships (owned, teaching, enrolled) with the ISO since-timestamp. Scoped to the calling key's allocated courses.
   * @tags Issuer
   * @name IssuerV1ListAccountCourses
   * @summary List an account's courses
   * @request GET:/accounts/{alias}/courses
   * @secure
   */
  export namespace IssuerV1ListAccountCourses {
    export type RequestParams = {
      /** Account alias to query */
      alias: string;
    };
    export type RequestQuery = {
      /** Filter by relationship */
      relationship?: "owned" | "teaching" | "enrolled";
      /**
       * Page number
       * @default 1
       */
      page?: number;
      /**
       * Items per page (max 100)
       * @default 25
       */
      limit?: number;
    };
    export type RequestBody = never;
    export type RequestHeaders = {};
    export type ResponseBody = IssuerV1ListAccountCoursesData;
  }

  /**
   * @description An account's credentials currently held, with the ISO claimed-timestamp. Scoped to the calling key's allocated courses.
   * @tags Issuer
   * @name IssuerV1ListAccountCredentials
   * @summary List an account's credentials
   * @request GET:/accounts/{alias}/credentials
   * @secure
   */
  export namespace IssuerV1ListAccountCredentials {
    export type RequestParams = {
      /** Account alias to query */
      alias: string;
    };
    export type RequestQuery = {
      /**
       * Page number
       * @default 1
       */
      page?: number;
      /**
       * Items per page (max 100)
       * @default 25
       */
      limit?: number;
    };
    export type RequestBody = never;
    export type RequestHeaders = {};
    export type ResponseBody = IssuerV1ListAccountCredentialsData;
  }

  /**
   * @description An account's submissions to assess, across the courses they teach. Scoped to the calling key's allocated courses.
   * @tags Issuer
   * @name IssuerV1ListAccountReviews
   * @summary List an account's reviews
   * @request GET:/accounts/{alias}/reviews
   * @secure
   */
  export namespace IssuerV1ListAccountReviews {
    export type RequestParams = {
      /** Account alias to query */
      alias: string;
    };
    export type RequestQuery = {
      /** Filter by submission status. Omit to receive all four, including ended. */
      status?: "pending" | "accepted" | "rejected" | "ended";
      /** Filter to one course */
      course_id?: string;
      /**
       * Page number
       * @default 1
       */
      page?: number;
      /**
       * Items per page (max 100)
       * @default 25
       */
      limit?: number;
    };
    export type RequestBody = never;
    export type RequestHeaders = {};
    export type ResponseBody = IssuerV1ListAccountReviewsData;
  }

  /**
   * @description An account's assignment submissions; submitted_at is the original, updated_at the latest. Scoped to the calling key's allocated courses.
   * @tags Issuer
   * @name IssuerV1ListAccountSubmissions
   * @summary List an account's submissions
   * @request GET:/accounts/{alias}/submissions
   * @secure
   */
  export namespace IssuerV1ListAccountSubmissions {
    export type RequestParams = {
      /** Account alias to query */
      alias: string;
    };
    export type RequestQuery = {
      /** Filter by submission status. Omit to receive all four, including ended. */
      status?: "pending" | "accepted" | "rejected" | "ended";
      /**
       * Page number
       * @default 1
       */
      page?: number;
      /**
       * Items per page (max 100)
       * @default 25
       */
      limit?: number;
    };
    export type RequestBody = never;
    export type RequestHeaders = {};
    export type ResponseBody = IssuerV1ListAccountSubmissionsData;
  }
}

export namespace Addresses {
  /**
   * @description Returns a deduplicated list of accounts (access tokens) held at the given Cardano address.
   * @tags Issuer
   * @name IssuerV1AccountsGet
   * @summary Get accounts present at an address
   * @request GET:/addresses/{address}/accounts
   * @secure
   */
  export namespace IssuerV1AccountsGet {
    export type RequestParams = {
      /** Cardano address to query. */
      address: string;
    };
    export type RequestQuery = {};
    export type RequestBody = never;
    export type RequestHeaders = {};
    export type ResponseBody = IssuerV1AccountsGetData;
  }
}

export namespace Config {
  /**
   * @description Returns the social login project ID for this environment and the Cardano network derived from the authenticated API key.
   * @tags Issuer
   * @name IssuerV1ConfigGet
   * @summary Get issuer configuration
   * @request GET:/config
   * @secure
   */
  export namespace IssuerV1ConfigGet {
    export type RequestParams = {};
    export type RequestQuery = {};
    export type RequestBody = never;
    export type RequestHeaders = {};
    export type ResponseBody = IssuerV1ConfigGetData;
  }
}

export namespace Courses {
  /**
   * @description Paginated list of on-chain courses with their creation facts.
   * @tags Issuer
   * @name IssuerV1ListCourses
   * @summary List courses
   * @request GET:/courses
   * @secure
   */
  export namespace IssuerV1ListCourses {
    export type RequestParams = {};
    export type RequestQuery = {
      /**
       * Page number
       * @default 1
       */
      page?: number;
      /**
       * Items per page (max 100)
       * @default 25
       */
      limit?: number;
    };
    export type RequestBody = never;
    export type RequestHeaders = {};
    export type ResponseBody = IssuerV1ListCoursesData;
  }

  /**
   * @description Create a new course. Returns a transaction to sign and submit via POST /issuer/v1/submit, plus the new course_id.
   * @tags Issuer
   * @name IssuerV1CoursesCreate
   * @summary Create a course
   * @request POST:/courses/create
   * @secure
   */
  export namespace IssuerV1CoursesCreate {
    export type RequestParams = {};
    export type RequestQuery = {};
    export type RequestBody = CreateCourseRequest;
    export type RequestHeaders = {};
    export type ResponseBody = IssuerV1CoursesCreateData;
  }

  /**
   * @description A single course's creation facts plus the credentials it defines.
   * @tags Issuer
   * @name IssuerV1GetCourse
   * @summary Course detail
   * @request GET:/courses/{course_id}
   * @secure
   */
  export namespace IssuerV1GetCourse {
    export type RequestParams = {
      /** Course ID */
      courseId: string;
    };
    export type RequestQuery = {};
    export type RequestBody = never;
    export type RequestHeaders = {};
    export type ResponseBody = IssuerV1GetCourseData;
  }

  /**
   * @description Claim a learner's earned course credentials (claiming also unenrolls the learner). Returns a transaction to sign and submit via POST /issuer/v1/submit.
   * @tags Issuer
   * @name IssuerV1CredentialsClaim
   * @summary Claim earned course credentials
   * @request POST:/courses/{course_id}/credentials/claim
   * @secure
   */
  export namespace IssuerV1CredentialsClaim {
    export type RequestParams = {
      /** Course identifier. */
      courseId: string;
    };
    export type RequestQuery = {};
    export type RequestBody = ClaimCredentialRequest;
    export type RequestHeaders = {};
    export type ResponseBody = IssuerV1CredentialsClaimData;
  }

  /**
   * @description Issue course credentials. Returns a transaction to sign and submit via POST /issuer/v1/submit.
   * @tags Issuer
   * @name IssuerV1CredentialsCreate
   * @summary Create course credentials
   * @request POST:/courses/{course_id}/credentials/create
   * @secure
   */
  export namespace IssuerV1CredentialsCreate {
    export type RequestParams = {
      /** Course identifier. */
      courseId: string;
    };
    export type RequestQuery = {};
    export type RequestBody = CreateCredentialsRequest;
    export type RequestHeaders = {};
    export type ResponseBody = IssuerV1CredentialsCreateData;
  }

  /**
   * @description Accept learners' evidence (course-scoped batch). Accept-only, all-or-nothing: if any learner in `approvals` has no open submission, the whole batch fails and no learner is accepted. Returns a transaction to sign and submit via POST /issuer/v1/submit.
   * @tags Issuer
   * @name IssuerV1EvidenceApprove
   * @summary Approve evidence (accept-only, course-scoped batch, atomic all-or-nothing)
   * @request POST:/courses/{course_id}/credentials/evidence/approve
   * @secure
   */
  export namespace IssuerV1EvidenceApprove {
    export type RequestParams = {
      /** Course identifier. */
      courseId: string;
    };
    export type RequestQuery = {};
    export type RequestBody = ApproveEvidenceRequest;
    export type RequestHeaders = {};
    export type ResponseBody = IssuerV1EvidenceApproveData;
  }

  /**
   * @description Paginated list of (alias, credential_hash) pairs approved for issuance, with approval and optional claim facts.
   * @tags Issuer
   * @name IssuerV1ListCourseCredentialIssuances
   * @summary List credential issuances
   * @request GET:/courses/{course_id}/credentials/issuances
   * @secure
   */
  export namespace IssuerV1ListCourseCredentialIssuances {
    export type RequestParams = {
      /** Course ID */
      courseId: string;
    };
    export type RequestQuery = {
      /**
       * Page number
       * @default 1
       */
      page?: number;
      /**
       * Items per page, max 100
       * @default 25
       */
      limit?: number;
      /** Filter to claimed or unclaimed rows */
      claimed?: boolean;
    };
    export type RequestBody = never;
    export type RequestHeaders = {};
    export type ResponseBody = IssuerV1ListCourseCredentialIssuancesData;
  }

  /**
   * @description Remove course credentials. Returns a transaction to sign and submit via POST /issuer/v1/submit.
   * @tags Issuer
   * @name IssuerV1CredentialsRemove
   * @summary Remove course credentials
   * @request POST:/courses/{course_id}/credentials/remove
   * @secure
   */
  export namespace IssuerV1CredentialsRemove {
    export type RequestParams = {
      /** Course identifier. */
      courseId: string;
    };
    export type RequestQuery = {};
    export type RequestBody = RemoveCredentialsRequest;
    export type RequestHeaders = {};
    export type ResponseBody = IssuerV1CredentialsRemoveData;
  }

  /**
   * @description Commit a learner's evidence for a credential. Returns a transaction to sign and submit via POST /issuer/v1/submit.
   * @tags Issuer
   * @name IssuerV1EvidenceSubmit
   * @summary Submit evidence
   * @request POST:/courses/{course_id}/credentials/{credential_hash}/evidence/submit
   * @secure
   */
  export namespace IssuerV1EvidenceSubmit {
    export type RequestParams = {
      /** Course identifier. */
      courseId: string;
      /** Credential hash, scoped to this course: 64 hex characters (0-9, a-f, A-F). See info.description for the full definition. */
      credentialHash: string;
    };
    export type RequestQuery = {};
    export type RequestBody = SubmitEvidenceRequest;
    export type RequestHeaders = {};
    export type ResponseBody = IssuerV1EvidenceSubmitData;
  }

  /**
   * @description Update a learner's submitted evidence. Returns a transaction to sign and submit via POST /issuer/v1/submit.
   * @tags Issuer
   * @name IssuerV1EvidenceUpdate
   * @summary Update evidence
   * @request POST:/courses/{course_id}/credentials/{credential_hash}/evidence/update
   * @secure
   */
  export namespace IssuerV1EvidenceUpdate {
    export type RequestParams = {
      /** Course identifier. */
      courseId: string;
      /** Not checked. The update applies to the learner's open submission in this course, whichever credential it is for. */
      credentialHash: string;
    };
    export type RequestQuery = {};
    export type RequestBody = UpdateEvidenceRequest;
    export type RequestHeaders = {};
    export type ResponseBody = IssuerV1EvidenceUpdateData;
  }

  /**
   * @description Enrolled learners of a course. Excludes learners who have since claimed a credential — they move to the course's credentials/issuances list.
   * @tags Issuer
   * @name IssuerV1ListCourseLearners
   * @summary List course learners
   * @request GET:/courses/{course_id}/learners
   * @secure
   */
  export namespace IssuerV1ListCourseLearners {
    export type RequestParams = {
      /** Course ID */
      courseId: string;
    };
    export type RequestQuery = {
      /**
       * Page number
       * @default 1
       */
      page?: number;
      /**
       * Items per page (max 100)
       * @default 25
       */
      limit?: number;
    };
    export type RequestBody = never;
    export type RequestHeaders = {};
    export type ResponseBody = IssuerV1ListCourseLearnersData;
  }

  /**
   * @description Per-teacher activity stats for a course.
   * @tags Issuer
   * @name IssuerV1ListCourseTeacherStats
   * @summary List course teacher stats
   * @request GET:/courses/{course_id}/stats/teachers
   * @secure
   */
  export namespace IssuerV1ListCourseTeacherStats {
    export type RequestParams = {
      /** Course ID */
      courseId: string;
    };
    export type RequestQuery = {
      /**
       * Page number
       * @default 1
       */
      page?: number;
      /**
       * Items per page (max 100)
       * @default 25
       */
      limit?: number;
    };
    export type RequestBody = never;
    export type RequestHeaders = {};
    export type ResponseBody = IssuerV1ListCourseTeacherStatsData;
  }

  /**
   * @description Current teachers of a course.
   * @tags Issuer
   * @name IssuerV1ListCourseTeachers
   * @summary List course teachers
   * @request GET:/courses/{course_id}/teachers
   * @secure
   */
  export namespace IssuerV1ListCourseTeachers {
    export type RequestParams = {
      /** Course ID */
      courseId: string;
    };
    export type RequestQuery = {
      /**
       * Page number
       * @default 1
       */
      page?: number;
      /**
       * Items per page (max 100)
       * @default 25
       */
      limit?: number;
    };
    export type RequestBody = never;
    export type RequestHeaders = {};
    export type ResponseBody = IssuerV1ListCourseTeachersData;
  }

  /**
   * @description Add or remove teachers on a course. Returns a transaction to sign and submit via POST /issuer/v1/submit.
   * @tags Issuer
   * @name IssuerV1CoursesTeachers
   * @summary Add or remove course teachers
   * @request POST:/courses/{course_id}/teachers
   * @secure
   */
  export namespace IssuerV1CoursesTeachers {
    export type RequestParams = {
      /** Course identifier. */
      courseId: string;
    };
    export type RequestQuery = {};
    export type RequestBody = ManageTeachersRequest;
    export type RequestHeaders = {};
    export type ResponseBody = IssuerV1CoursesTeachersData;
  }
}

export namespace Quota {
  /**
   * @description Report the calling account's remaining sponsorship quota per allocation scope. Read-only; any key under the account may call it. Never returns 402 for quota exhaustion — the one exception is a disabled account.
   * @tags Issuer
   * @name IssuerV1Quota
   * @summary Read account sponsorship quota
   * @request GET:/quota
   * @secure
   */
  export namespace IssuerV1Quota {
    export type RequestParams = {};
    export type RequestQuery = {};
    export type RequestBody = never;
    export type RequestHeaders = {};
    export type ResponseBody = IssuerV1QuotaData;
  }
}

export namespace Submit {
  /**
   * @description Submit your signed transaction; Andamio's sponsorship is combined automatically. Valid only for transactions built through an Enterprise Issuer endpoint.
   * @tags Issuer
   * @name IssuerV1Submit
   * @summary Submit a sponsored transaction
   * @request POST:/submit
   * @secure
   */
  export namespace IssuerV1Submit {
    export type RequestParams = {};
    export type RequestQuery = {};
    export type RequestBody = SubmitRequest;
    export type RequestHeaders = {};
    export type ResponseBody = IssuerV1SubmitData;
  }
}
