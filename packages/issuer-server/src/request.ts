import {
  IssuerApiError,
  IssuerConnectionError,
  IssuerResponseError,
} from "./errors.js";
import type { IssuerErrorDetail } from "./generated/contract.js";

/** The contract's `basePath`. Every operation path is relative to it. */
export const BASE_PATH = "/issuer/v1";

/**
 * The part of `fetch` the client uses. Pass one for logging or a test double.
 * A wrapper that retries must not retry POSTs: a repeated `submit` can send a
 * transaction twice.
 */
export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface TransportOptions {
  /** The integrator's Issuer API key, sent as `X-API-Key` on every call. */
  apiKey: string;
  /**
   * The gateway's URL without `/issuer/v1`: an origin plus an optional path
   * prefix, e.g. `https://gateway.example`. Plain http is accepted, for a
   * gateway on a private network.
   */
  baseUrl: string;
  /** Defaults to the global `fetch`. */
  fetch?: FetchLike;
}

/** Per-call options, the last argument of every client method. */
export interface RequestOptions {
  /**
   * Aborts the call; the call then throws the signal's `reason`. The client
   * sets no timeout of its own: pass `AbortSignal.timeout(ms)` for one. An
   * abort after the answer's status arrived, while its body is read, also
   * throws the reason: the status is lost, and a write may have taken effect.
   */
  signal?: AbortSignal;
}

export type QueryValue = string | number | boolean | undefined;

export interface ApiRequest {
  method: "GET" | "POST";
  /** Path below `BASE_PATH`, built with {@link path}. */
  path: string;
  query?: Readonly<Record<string, QueryValue>> | undefined;
  body?: unknown;
  signal?: AbortSignal | undefined;
}

/** A successful answer: its parsed body plus the status and headers. */
export interface ApiResponse<T> {
  body: T;
  status: number;
  /** All answer headers, e.g. `X-Quota-Remaining`, which the contract declares. */
  headers: Headers;
}

/** `T` is the operation's `ResponseBody` route type from the generated contract. */
export type Transport = <T>(request: ApiRequest) => Promise<ApiResponse<T>>;

/**
 * Builds an operation path, encoding each interpolated path parameter. An
 * empty, `.` or `..` parameter throws: the URL parser would resolve it to a
 * different route.
 */
export function path(
  strings: TemplateStringsArray,
  ...params: string[]
): string {
  return strings.reduce((out, part, i) => {
    if (i >= params.length) return out + part;
    const param = params[i] ?? "";
    if (param === "" || param === "." || param === "..") {
      throw new TypeError(
        `path parameter ${i + 1} must not be empty, "." or ".."`,
      );
    }
    try {
      return out + part + encodeURIComponent(param);
    } catch {
      // URIError: a lone surrogate, e.g. an emoji cut in half.
      throw new TypeError(`path parameter ${i + 1} is not well-formed Unicode`);
    }
  }, "");
}

export function createTransport(options: TransportOptions): Transport {
  // Visible ASCII only: fetch rejects control characters in a header value
  // with an error that quotes the value.
  // The typeof check comes first: RegExp.test turns undefined into "undefined".
  if (
    typeof options.apiKey !== "string" ||
    !/^[\x21-\x7E]+$/.test(options.apiKey)
  ) {
    throw new TypeError(
      "apiKey is required and must be visible ASCII characters",
    );
  }
  const origin = parseBaseUrl(options.baseUrl);
  const doFetch: FetchLike =
    options.fetch ?? ((input, init) => globalThis.fetch(input, init));

  return async function request<T>(req: ApiRequest): Promise<ApiResponse<T>> {
    const operation = `${req.method} ${BASE_PATH}${req.path}`;
    const url = origin + BASE_PATH + req.path + queryString(req.query);
    const headers: Record<string, string> = {
      "X-API-Key": options.apiKey,
      Accept: "application/json",
    };
    // A followed redirect would send the API key to wherever it points.
    const init: RequestInit = {
      method: req.method,
      headers,
      redirect: "manual",
    };
    if (req.body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(req.body);
    }
    if (req.signal) init.signal = req.signal;

    let response: Response;
    try {
      response = await doFetch(url, init);
    } catch (error) {
      if (req.signal?.aborted) throw req.signal.reason;
      throw new IssuerConnectionError(
        `${operation}: no answer from the Issuer API`,
        { cause: error },
      );
    }

    const requestId = response.headers.get("X-Request-Id");
    let text: string;
    try {
      text = await response.text();
    } catch (error) {
      if (req.signal?.aborted) throw req.signal.reason;
      const message = `HTTP ${response.status} from ${operation}: reading the body failed`;
      const status = response.status;
      if (!response.ok) {
        throw new IssuerApiError(
          { status, code: null, message, requestId },
          { cause: error },
        );
      }
      throw new IssuerResponseError(
        { status, message, requestId },
        { cause: error },
      );
    }
    const body = parseJson(text);

    if (!response.ok) {
      const detail = errorDetail(body);
      throw new IssuerApiError({
        status: response.status,
        code: detail?.code ?? null,
        message: detail?.message ?? `HTTP ${response.status} from ${operation}`,
        requestId,
      });
    }
    // Every 2xx body in the contract is a JSON object.
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      throw new IssuerResponseError({
        status: response.status,
        message: `HTTP ${response.status} from ${operation}: the body is not a JSON object`,
        requestId,
      });
    }
    return {
      body: body as T,
      status: response.status,
      headers: response.headers,
    };
  };
}

function parseBaseUrl(baseUrl: string): string {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    // The value stays out of the message: a swapped config could put the API
    // key here.
    throw new TypeError("baseUrl is not a URL");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new TypeError("baseUrl must be an http(s) URL");
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new TypeError(
      "baseUrl must not carry credentials, a query or a fragment",
    );
  }
  const trimmed = url.origin + url.pathname.replace(/\/+$/, "");
  if (trimmed.endsWith(BASE_PATH)) {
    throw new TypeError(
      `baseUrl must not include ${BASE_PATH}; the client adds it`,
    );
  }
  return trimmed;
}

function queryString(query: ApiRequest["query"]): string {
  if (!query) return "";
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) params.append(key, String(value));
  }
  const encoded = params.toString();
  return encoded ? `?${encoded}` : "";
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * The `error` of an `IssuerErrorEnvelope`, or undefined when the body is not
 * one. A missing or empty message falls back to the code.
 */
function errorDetail(body: unknown): IssuerErrorDetail | undefined {
  if (typeof body !== "object" || body === null || !("error" in body))
    return undefined;
  const error: unknown = body.error;
  if (typeof error !== "object" || error === null) return undefined;
  if (!("code" in error) || typeof error.code !== "string") return undefined;
  const message =
    "message" in error && typeof error.message === "string" && error.message
      ? error.message
      : error.code;
  return { code: error.code, message };
}
