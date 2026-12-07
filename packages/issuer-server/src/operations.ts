import type {
  Accounts,
  Addresses,
  Config,
  Courses,
  Quota,
  Submit,
} from "./generated/contract.js";
import type {
  ApiResponse,
  QueryValue,
  RequestOptions,
  Transport,
} from "./request.js";

/**
 * One Issuer API operation: its contract identity, which input fields are
 * query parameters, and the request and response types of its generated route
 * namespace. `Q`, `B` and `R` live only in the type.
 */
export interface Operation<P extends string, Q, B, R> {
  /** The contract's `operationId`. */
  readonly id: string;
  readonly method: "GET" | "POST";
  /** The contract's path below `/issuer/v1`, with `{name}` placeholders. */
  readonly path: P;
  /** The query parameter names, in the contract's order. */
  readonly query: readonly (keyof Q & string)[];
  /** Carries the types; never set. */
  readonly types?: { query: Q; body: B; response: R };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyOperation = Operation<string, any, any, any>;

type PathKeys<P extends string> = P extends `${string}{${infer K}}${infer Rest}`
  ? K | PathKeys<Rest>
  : never;

type Types<O extends AnyOperation> = NonNullable<O["types"]>;

type Flatten<T> = { [K in keyof T]: T[K] } & {};

/**
 * The one input object of an operation: its path parameters, query parameters
 * and body fields side by side, under the contract's own names. The contract
 * has no operation where two of them share a name; `operations.test.ts`
 * checks it.
 */
export type Input<O extends AnyOperation> = Flatten<
  { [K in PathKeys<O["path"]>]: string } & Types<O>["query"] &
    ([Types<O>["body"]] extends [never] ? unknown : Types<O>["body"])
>;

/** The response body of an operation. */
export type Output<O extends AnyOperation> = Types<O>["response"];

/**
 * Declares an operation. Its types are named once, from one route namespace;
 * its id, method, path and query names are checked against the contract by
 * `operations.test.ts`.
 */
function define<Q, B, R>() {
  return <const P extends string>(op: {
    id: string;
    method: "GET" | "POST";
    path: P;
    query: readonly (keyof Q & string)[];
  }): Operation<P, Q, B, R> => op;
}

/** The operations by `operationId`. */
export type Ops = typeof operations;
/** An operation's input object, by `operationId`. */
export type In<K extends keyof Ops> = Input<Ops[K]>;
/** An operation's response body, by `operationId`. */
export type Out<K extends keyof Ops> = Output<Ops[K]>;

/**
 * Every Issuer API operation, keyed by the contract's `operationId`. Add an
 * operation here when the contract gains one; `operations.test.ts` fails until
 * it is.
 */
export const operations = {
  "issuer-v1-accounts-create": define<
    Accounts.IssuerV1AccountsCreate.RequestQuery,
    Accounts.IssuerV1AccountsCreate.RequestBody,
    Accounts.IssuerV1AccountsCreate.ResponseBody
  >()({
    id: "issuer-v1-accounts-create",
    method: "POST",
    path: "/accounts/create",
    query: [],
  }),
  "issuer-v1-list-account-activity": define<
    Accounts.IssuerV1ListAccountActivity.RequestQuery,
    Accounts.IssuerV1ListAccountActivity.RequestBody,
    Accounts.IssuerV1ListAccountActivity.ResponseBody
  >()({
    id: "issuer-v1-list-account-activity",
    method: "GET",
    path: "/accounts/{alias}/activity",
    query: ["role", "course_id", "cursor", "limit"],
  }),
  "issuer-v1-check-alias-availability": define<
    Accounts.IssuerV1CheckAliasAvailability.RequestQuery,
    Accounts.IssuerV1CheckAliasAvailability.RequestBody,
    Accounts.IssuerV1CheckAliasAvailability.ResponseBody
  >()({
    id: "issuer-v1-check-alias-availability",
    method: "GET",
    path: "/accounts/{alias}/availability",
    query: [],
  }),
  "issuer-v1-list-account-courses": define<
    Accounts.IssuerV1ListAccountCourses.RequestQuery,
    Accounts.IssuerV1ListAccountCourses.RequestBody,
    Accounts.IssuerV1ListAccountCourses.ResponseBody
  >()({
    id: "issuer-v1-list-account-courses",
    method: "GET",
    path: "/accounts/{alias}/courses",
    query: ["relationship", "page", "limit"],
  }),
  "issuer-v1-list-account-credentials": define<
    Accounts.IssuerV1ListAccountCredentials.RequestQuery,
    Accounts.IssuerV1ListAccountCredentials.RequestBody,
    Accounts.IssuerV1ListAccountCredentials.ResponseBody
  >()({
    id: "issuer-v1-list-account-credentials",
    method: "GET",
    path: "/accounts/{alias}/credentials",
    query: ["page", "limit"],
  }),
  "issuer-v1-list-account-reviews": define<
    Accounts.IssuerV1ListAccountReviews.RequestQuery,
    Accounts.IssuerV1ListAccountReviews.RequestBody,
    Accounts.IssuerV1ListAccountReviews.ResponseBody
  >()({
    id: "issuer-v1-list-account-reviews",
    method: "GET",
    path: "/accounts/{alias}/reviews",
    query: ["status", "course_id", "page", "limit"],
  }),
  "issuer-v1-list-account-submissions": define<
    Accounts.IssuerV1ListAccountSubmissions.RequestQuery,
    Accounts.IssuerV1ListAccountSubmissions.RequestBody,
    Accounts.IssuerV1ListAccountSubmissions.ResponseBody
  >()({
    id: "issuer-v1-list-account-submissions",
    method: "GET",
    path: "/accounts/{alias}/submissions",
    query: ["status", "page", "limit"],
  }),
  "issuer-v1-accounts-get": define<
    Addresses.IssuerV1AccountsGet.RequestQuery,
    Addresses.IssuerV1AccountsGet.RequestBody,
    Addresses.IssuerV1AccountsGet.ResponseBody
  >()({
    id: "issuer-v1-accounts-get",
    method: "GET",
    path: "/addresses/{address}/accounts",
    query: [],
  }),
  "issuer-v1-config-get": define<
    Config.IssuerV1ConfigGet.RequestQuery,
    Config.IssuerV1ConfigGet.RequestBody,
    Config.IssuerV1ConfigGet.ResponseBody
  >()({
    id: "issuer-v1-config-get",
    method: "GET",
    path: "/config",
    query: [],
  }),
  "issuer-v1-list-courses": define<
    Courses.IssuerV1ListCourses.RequestQuery,
    Courses.IssuerV1ListCourses.RequestBody,
    Courses.IssuerV1ListCourses.ResponseBody
  >()({
    id: "issuer-v1-list-courses",
    method: "GET",
    path: "/courses",
    query: ["page", "limit"],
  }),
  "issuer-v1-courses-create": define<
    Courses.IssuerV1CoursesCreate.RequestQuery,
    Courses.IssuerV1CoursesCreate.RequestBody,
    Courses.IssuerV1CoursesCreate.ResponseBody
  >()({
    id: "issuer-v1-courses-create",
    method: "POST",
    path: "/courses/create",
    query: [],
  }),
  "issuer-v1-get-course": define<
    Courses.IssuerV1GetCourse.RequestQuery,
    Courses.IssuerV1GetCourse.RequestBody,
    Courses.IssuerV1GetCourse.ResponseBody
  >()({
    id: "issuer-v1-get-course",
    method: "GET",
    path: "/courses/{course_id}",
    query: [],
  }),
  "issuer-v1-credentials-claim": define<
    Courses.IssuerV1CredentialsClaim.RequestQuery,
    Courses.IssuerV1CredentialsClaim.RequestBody,
    Courses.IssuerV1CredentialsClaim.ResponseBody
  >()({
    id: "issuer-v1-credentials-claim",
    method: "POST",
    path: "/courses/{course_id}/credentials/claim",
    query: [],
  }),
  "issuer-v1-credentials-create": define<
    Courses.IssuerV1CredentialsCreate.RequestQuery,
    Courses.IssuerV1CredentialsCreate.RequestBody,
    Courses.IssuerV1CredentialsCreate.ResponseBody
  >()({
    id: "issuer-v1-credentials-create",
    method: "POST",
    path: "/courses/{course_id}/credentials/create",
    query: [],
  }),
  "issuer-v1-evidence-approve": define<
    Courses.IssuerV1EvidenceApprove.RequestQuery,
    Courses.IssuerV1EvidenceApprove.RequestBody,
    Courses.IssuerV1EvidenceApprove.ResponseBody
  >()({
    id: "issuer-v1-evidence-approve",
    method: "POST",
    path: "/courses/{course_id}/credentials/evidence/approve",
    query: [],
  }),
  "issuer-v1-list-course-credential-issuances": define<
    Courses.IssuerV1ListCourseCredentialIssuances.RequestQuery,
    Courses.IssuerV1ListCourseCredentialIssuances.RequestBody,
    Courses.IssuerV1ListCourseCredentialIssuances.ResponseBody
  >()({
    id: "issuer-v1-list-course-credential-issuances",
    method: "GET",
    path: "/courses/{course_id}/credentials/issuances",
    query: ["page", "limit", "claimed"],
  }),
  "issuer-v1-credentials-remove": define<
    Courses.IssuerV1CredentialsRemove.RequestQuery,
    Courses.IssuerV1CredentialsRemove.RequestBody,
    Courses.IssuerV1CredentialsRemove.ResponseBody
  >()({
    id: "issuer-v1-credentials-remove",
    method: "POST",
    path: "/courses/{course_id}/credentials/remove",
    query: [],
  }),
  "issuer-v1-evidence-submit": define<
    Courses.IssuerV1EvidenceSubmit.RequestQuery,
    Courses.IssuerV1EvidenceSubmit.RequestBody,
    Courses.IssuerV1EvidenceSubmit.ResponseBody
  >()({
    id: "issuer-v1-evidence-submit",
    method: "POST",
    path: "/courses/{course_id}/credentials/{credential_hash}/evidence/submit",
    query: [],
  }),
  "issuer-v1-evidence-update": define<
    Courses.IssuerV1EvidenceUpdate.RequestQuery,
    Courses.IssuerV1EvidenceUpdate.RequestBody,
    Courses.IssuerV1EvidenceUpdate.ResponseBody
  >()({
    id: "issuer-v1-evidence-update",
    method: "POST",
    path: "/courses/{course_id}/credentials/{credential_hash}/evidence/update",
    query: [],
  }),
  "issuer-v1-list-course-learners": define<
    Courses.IssuerV1ListCourseLearners.RequestQuery,
    Courses.IssuerV1ListCourseLearners.RequestBody,
    Courses.IssuerV1ListCourseLearners.ResponseBody
  >()({
    id: "issuer-v1-list-course-learners",
    method: "GET",
    path: "/courses/{course_id}/learners",
    query: ["page", "limit"],
  }),
  "issuer-v1-list-course-teacher-stats": define<
    Courses.IssuerV1ListCourseTeacherStats.RequestQuery,
    Courses.IssuerV1ListCourseTeacherStats.RequestBody,
    Courses.IssuerV1ListCourseTeacherStats.ResponseBody
  >()({
    id: "issuer-v1-list-course-teacher-stats",
    method: "GET",
    path: "/courses/{course_id}/stats/teachers",
    query: ["page", "limit"],
  }),
  "issuer-v1-list-course-teachers": define<
    Courses.IssuerV1ListCourseTeachers.RequestQuery,
    Courses.IssuerV1ListCourseTeachers.RequestBody,
    Courses.IssuerV1ListCourseTeachers.ResponseBody
  >()({
    id: "issuer-v1-list-course-teachers",
    method: "GET",
    path: "/courses/{course_id}/teachers",
    query: ["page", "limit"],
  }),
  "issuer-v1-courses-teachers": define<
    Courses.IssuerV1CoursesTeachers.RequestQuery,
    Courses.IssuerV1CoursesTeachers.RequestBody,
    Courses.IssuerV1CoursesTeachers.ResponseBody
  >()({
    id: "issuer-v1-courses-teachers",
    method: "POST",
    path: "/courses/{course_id}/teachers",
    query: [],
  }),
  "issuer-v1-quota": define<
    Quota.IssuerV1Quota.RequestQuery,
    Quota.IssuerV1Quota.RequestBody,
    Quota.IssuerV1Quota.ResponseBody
  >()({
    id: "issuer-v1-quota",
    method: "GET",
    path: "/quota",
    query: [],
  }),
  "issuer-v1-submit": define<
    Submit.IssuerV1Submit.RequestQuery,
    Submit.IssuerV1Submit.RequestBody,
    Submit.IssuerV1Submit.ResponseBody
  >()({
    id: "issuer-v1-submit",
    method: "POST",
    path: "/submit",
    query: [],
  }),
};

/**
 * Fills a path's `{name}` placeholders from `values`, encoding each. A
 * missing, empty, `.` or `..` value throws: the URL parser would resolve it
 * to a different route.
 */
export function fillPath(
  template: string,
  values: Readonly<Record<string, unknown>>,
): string {
  return template.replace(/\{([^}]+)\}/g, (_, name: string) => {
    const value = values[name];
    if (
      typeof value !== "string" ||
      value === "" ||
      value === "." ||
      value === ".."
    ) {
      throw new TypeError(
        `${name} must be a string other than "", "." and ".."`,
      );
    }
    try {
      return encodeURIComponent(value);
    } catch {
      // URIError: a lone surrogate, e.g. an emoji cut in half.
      throw new TypeError(`${name} is not well-formed Unicode`);
    }
  });
}

/**
 * Sends one operation. The input's path parameters go into the path, its
 * query parameters into the query string, and, for a POST, every other field
 * into the JSON body.
 */
export function call<O extends AnyOperation>(
  transport: Transport,
  op: O,
  input: Input<O>,
  options: RequestOptions = {},
): Promise<ApiResponse<Output<O>>> {
  const fields: Readonly<Record<string, unknown>> = input;
  const path = fillPath(op.path, fields);
  const pathKeys = new Set(
    Array.from(op.path.matchAll(/\{([^}]+)\}/g), (m) => m[1]),
  );
  const query: Record<string, QueryValue> = {};
  for (const name of op.query) query[name] = fields[name] as QueryValue;
  let body: Record<string, unknown> | undefined;
  if (op.method === "POST") {
    body = {};
    for (const [key, value] of Object.entries(fields)) {
      if (!pathKeys.has(key) && !op.query.includes(key)) body[key] = value;
    }
  }
  return transport<Output<O>>({
    method: op.method,
    path,
    query,
    body,
    signal: options.signal,
  });
}

/** One operation's call: its input and options, to the full answer. */
export type Respond = <K extends keyof Ops>(
  key: K,
) => (input?: In<K>, options?: RequestOptions) => Promise<ApiResponse<Out<K>>>;

/** The client's call for one operation: its input and options, to its response body. */
export type Body = <K extends keyof Ops>(
  key: K,
) => (input?: In<K>, options?: RequestOptions) => Promise<Out<K>>;

/** The `respond` helper over a transport. Use it where the status or headers are needed. */
export function respondFor(transport: Transport): Respond {
  return (key) => (input, options) =>
    call<AnyOperation>(transport, operations[key], input ?? {}, options);
}

/** The `body` helper over a transport: the response body of an operation's call. */
export function bodyFor(transport: Transport): Body {
  const respond = respondFor(transport);
  return (key) => async (input, options) =>
    (await respond(key)(input, options)).body;
}
