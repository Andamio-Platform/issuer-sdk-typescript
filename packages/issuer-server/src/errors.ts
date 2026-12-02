/**
 * The parent of the errors about an Issuer API call. Two errors are not
 * among them: an aborted call throws its signal's `reason`, and a path
 * parameter the URL cannot carry (missing, empty, `.`, `..` or not
 * well-formed Unicode) throws a `TypeError` before any request is sent.
 */
export class IssuerError extends Error {
  override readonly name: string = "IssuerError";
}

/**
 * The Issuer API answered with a status outside 2xx. Redirects are not
 * followed, so a 3xx lands here too. When the body could not be read, `code`
 * is null and `cause` holds the read error.
 */
export class IssuerApiError extends IssuerError {
  override readonly name = "IssuerApiError";
  /** The HTTP status of the answer. */
  readonly status: number;
  /** The error envelope's `error.code`, or null when the body is not an Issuer error envelope. */
  readonly code: string | null;
  /**
   * The answer's `X-Request-Id` header, or null when it has none. The gateway
   * sets it on its answers; one from something in front of the gateway, such
   * as a load balancer, may have none. The contract does not declare it.
   * Quote it when reporting a problem.
   */
  readonly requestId: string | null;

  constructor(
    init: {
      status: number;
      code: string | null;
      message: string;
      requestId: string | null;
    },
    options?: { cause: unknown },
  ) {
    super(init.message, options);
    this.status = init.status;
    this.code = init.code;
    this.requestId = init.requestId;
  }
}

/**
 * The Issuer API answered with a 2xx, but its body could not be used: reading
 * it failed, or it is not a JSON object, or a course create's answer names no
 * `course_id` (its write could not be waited on). The call may have taken
 * effect. `cause` holds the read error, if any.
 */
export class IssuerResponseError extends IssuerError {
  override readonly name = "IssuerResponseError";
  /** The HTTP status of the answer. */
  readonly status: number;
  /** The answer's `X-Request-Id` header, or null when it has none. */
  readonly requestId: string | null;

  constructor(
    init: { status: number; message: string; requestId: string | null },
    options?: { cause: unknown },
  ) {
    super(init.message, options);
    this.status = init.status;
    this.requestId = init.requestId;
  }
}

/**
 * The Issuer API gave no answer: the request failed on the network. A POST
 * may still have reached the API and taken effect. `cause` holds the
 * underlying error. A request the caller aborted through its `signal` throws
 * the signal's `reason` instead.
 */
export class IssuerConnectionError extends IssuerError {
  override readonly name = "IssuerConnectionError";

  constructor(message: string, options: { cause: unknown }) {
    super(message, options);
  }
}
