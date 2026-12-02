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
  decision?: "accept" | "refuse";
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
    | "assignment_leave";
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
  relationship?: "owned" | "teaching" | "enrolled";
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
  status?: "pending" | "accepted" | "rejected" | "ended";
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
  status?: "pending" | "accepted" | "rejected" | "ended";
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

export type IssuerV1AccountsCreateError = IssuerErrorEnvelope;

export interface IssuerV1ListAccountActivityParams {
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
  /** Account alias to query */
  alias: string;
}

export type IssuerV1ListAccountActivityData = AccountActivityResponse;

export type IssuerV1ListAccountActivityError = IssuerErrorEnvelope;

export interface IssuerV1CheckAliasAvailabilityParams {
  /** Access Token Alias */
  alias: string;
}

export type IssuerV1CheckAliasAvailabilityData = AliasAvailabilityEnvelope;

export type IssuerV1CheckAliasAvailabilityError = IssuerErrorEnvelope;

export interface IssuerV1ListAccountCoursesParams {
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
  /** Account alias to query */
  alias: string;
}

export type IssuerV1ListAccountCoursesData = AccountCoursesResponse;

export type IssuerV1ListAccountCoursesError = IssuerErrorEnvelope;

export interface IssuerV1ListAccountCredentialsParams {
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
  /** Account alias to query */
  alias: string;
}

export type IssuerV1ListAccountCredentialsData = AccountCredentialsResponse;

export type IssuerV1ListAccountCredentialsError = IssuerErrorEnvelope;

export interface IssuerV1ListAccountReviewsParams {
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
  /** Account alias to query */
  alias: string;
}

export type IssuerV1ListAccountReviewsData = AccountReviewsResponse;

export type IssuerV1ListAccountReviewsError = IssuerErrorEnvelope;

export interface IssuerV1ListAccountSubmissionsParams {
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
  /** Account alias to query */
  alias: string;
}

export type IssuerV1ListAccountSubmissionsData = AccountSubmissionsResponse;

export type IssuerV1ListAccountSubmissionsError = IssuerErrorEnvelope;

export interface IssuerV1AccountsGetParams {
  /** Cardano address to query. */
  address: string;
}

export type IssuerV1AccountsGetData = GetAccountsEnvelope;

export type IssuerV1AccountsGetError = IssuerErrorEnvelope;

export type IssuerV1ConfigGetData = LoginConfigEnvelope;

export type IssuerV1ConfigGetError = IssuerErrorEnvelope;

export interface IssuerV1ListCoursesParams {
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
}

export type IssuerV1ListCoursesData = CoursesListResponse;

export type IssuerV1ListCoursesError = IssuerErrorEnvelope;

export type IssuerV1CoursesCreateData = UnsignedTxResponseWithCourseId;

export type IssuerV1CoursesCreateError = IssuerErrorEnvelope;

export interface IssuerV1GetCourseParams {
  /** Course ID */
  courseId: string;
}

export type IssuerV1GetCourseData = CourseDetailResponse;

export type IssuerV1GetCourseError = IssuerErrorEnvelope;

export interface IssuerV1CredentialsClaimParams {
  /** Course identifier. */
  courseId: string;
}

export type IssuerV1CredentialsClaimData = UnsignedTxResponse;

export type IssuerV1CredentialsClaimError = IssuerErrorEnvelope;

export interface IssuerV1CredentialsCreateParams {
  /** Course identifier. */
  courseId: string;
}

export type IssuerV1CredentialsCreateData = CreateCredentialsResponse;

export type IssuerV1CredentialsCreateError = IssuerErrorEnvelope;

export interface IssuerV1EvidenceApproveParams {
  /** Course identifier. */
  courseId: string;
}

export type IssuerV1EvidenceApproveData = UnsignedTxResponse;

export type IssuerV1EvidenceApproveError = IssuerErrorEnvelope;

export interface IssuerV1ListCourseCredentialIssuancesParams {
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
  /** Course ID */
  courseId: string;
}

export type IssuerV1ListCourseCredentialIssuancesData =
  CredentialIssuancesListResponse;

export type IssuerV1ListCourseCredentialIssuancesError = IssuerErrorEnvelope;

export interface IssuerV1CredentialsRemoveParams {
  /** Course identifier. */
  courseId: string;
}

export type IssuerV1CredentialsRemoveData = UnsignedTxResponse;

export type IssuerV1CredentialsRemoveError = IssuerErrorEnvelope;

export interface IssuerV1EvidenceSubmitParams {
  /** Course identifier. */
  courseId: string;
  /** Credential hash, scoped to this course: 64 hex characters (0-9, a-f, A-F). See info.description for the full definition. */
  credentialHash: string;
}

export type IssuerV1EvidenceSubmitData = UnsignedTxResponse;

export type IssuerV1EvidenceSubmitError = IssuerErrorEnvelope;

export interface IssuerV1EvidenceUpdateParams {
  /** Course identifier. */
  courseId: string;
  /** Not checked. The update applies to the learner's open submission in this course, whichever credential it is for. */
  credentialHash: string;
}

export type IssuerV1EvidenceUpdateData = UnsignedTxResponse;

export type IssuerV1EvidenceUpdateError = IssuerErrorEnvelope;

export interface IssuerV1ListCourseLearnersParams {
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
  /** Course ID */
  courseId: string;
}

export type IssuerV1ListCourseLearnersData = CourseLearnersResponse;

export type IssuerV1ListCourseLearnersError = IssuerErrorEnvelope;

export interface IssuerV1ListCourseTeacherStatsParams {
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
  /** Course ID */
  courseId: string;
}

export type IssuerV1ListCourseTeacherStatsData = CourseTeacherStatsResponse;

export type IssuerV1ListCourseTeacherStatsError = IssuerErrorEnvelope;

export interface IssuerV1ListCourseTeachersParams {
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
  /** Course ID */
  courseId: string;
}

export type IssuerV1ListCourseTeachersData = CourseTeachersResponse;

export type IssuerV1ListCourseTeachersError = IssuerErrorEnvelope;

export interface IssuerV1CoursesTeachersParams {
  /** Course identifier. */
  courseId: string;
}

export type IssuerV1CoursesTeachersData = UnsignedTxResponse;

export type IssuerV1CoursesTeachersError = IssuerErrorEnvelope;

export type IssuerV1QuotaData = AccountQuotaResponseEnvelope;

export type IssuerV1QuotaError = IssuerErrorEnvelope;

export type IssuerV1SubmitData = SubmittedTxResponse;

export type IssuerV1SubmitError = IssuerErrorEnvelope;
