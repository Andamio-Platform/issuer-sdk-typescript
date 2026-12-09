import { readFileSync } from "node:fs";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  IssuerApiError,
  IssuerConnectionError,
  IssuerError,
  IssuerResponseError,
} from "./errors.js";
import {
  BASE_PATH,
  createTransport,
  DEFAULT_BASE_URL,
  type FetchLike,
} from "./request.js";

const BASE = "https://gateway.example";

function stub(response: () => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch: FetchLike = vi.fn((url: string, init: RequestInit) => {
    calls.push({ url, init });
    return Promise.resolve(response());
  });
  return { fetch, calls };
}

function json(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

/** A response whose body fails to read after the headers arrived. */
function brokenBody(status: number, cause: Error): Response {
  const response = new Response(null, {
    status,
    headers: { "X-Request-Id": "req-3" },
  });
  vi.spyOn(response, "text").mockRejectedValue(cause);
  return response;
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw");
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("BASE_PATH", () => {
  it("is the contract's basePath", () => {
    const contract = JSON.parse(
      readFileSync(
        new URL("../../../contract/issuer_swagger.json", import.meta.url),
        "utf8",
      ),
    ) as { basePath: string };
    expect(BASE_PATH).toBe(contract.basePath);
  });
});

describe("createTransport", () => {
  it.each([undefined, null, "", "with space", "line\nbreak", "nul\0"])(
    "rejects the apiKey %j without quoting it",
    (apiKey) => {
      const error = (() => {
        try {
          createTransport({ apiKey: apiKey as string, baseUrl: BASE });
        } catch (e) {
          return e;
        }
        throw new Error("expected a throw");
      })();
      expect(error).toBeInstanceOf(TypeError);
      if (apiKey) expect((error as Error).message).not.toContain(apiKey);
    },
  );

  it.each([
    "not a url",
    "localhost:8080",
    "ftp://gateway.example",
    "https://user:pw@gateway.example",
    "https://gateway.example/?x=1",
    "https://gateway.example/#x",
  ])("rejects the baseUrl %j", (baseUrl) => {
    expect(() => createTransport({ apiKey: "k", baseUrl })).toThrow(TypeError);
  });

  it("leaves the baseUrl value out of the error message", () => {
    expect(() =>
      createTransport({ apiKey: "k", baseUrl: "sk_live_secret" }),
    ).toThrow(
      expect.objectContaining({
        message: expect.not.stringContaining("sk_live_secret") as string,
      }),
    );
  });

  it("accepts a plain-http baseUrl", async () => {
    const { fetch, calls } = stub(() => json(200, {}));
    await createTransport({
      apiKey: "k",
      baseUrl: "http://gateway.internal:8080",
      fetch,
    })({ method: "GET", path: "/config" });
    expect(calls[0]?.url).toBe("http://gateway.internal:8080/issuer/v1/config");
  });

  it.each([`${BASE}/issuer/v1`, `${BASE}/issuer/v1/`])(
    "rejects the baseUrl %j, which already carries the base path",
    (baseUrl) => {
      expect(() => createTransport({ apiKey: "k", baseUrl })).toThrow(
        /must not include/,
      );
    },
  );

  it("builds the URL from baseUrl, base path, path and query", async () => {
    const { fetch, calls } = stub(() => json(200, {}));
    const request = createTransport({
      apiKey: "k",
      baseUrl: `${BASE}/prefix/`,
      fetch,
    });
    await request({
      method: "GET",
      path: "/courses",
      query: { page: 2, mine: true, q: "a&b", skipped: undefined },
    });
    expect(calls[0]?.url).toBe(
      `${BASE}/prefix/issuer/v1/courses?page=2&mine=true&q=a%26b`,
    );
  });

  it("omits the query string when every value is undefined", async () => {
    const { fetch, calls } = stub(() => json(200, {}));
    await createTransport({ apiKey: "k", baseUrl: BASE, fetch })({
      method: "GET",
      path: "/courses",
      query: { page: undefined },
    });
    expect(calls[0]?.url).toBe(`${BASE}/issuer/v1/courses`);
  });

  it("sends the API key, a JSON body with its content type, and redirect: manual", async () => {
    const { fetch, calls } = stub(() => json(200, { tx_hash: "ab" }));
    const request = createTransport({ apiKey: "secret", baseUrl: BASE, fetch });

    await request({ method: "GET", path: "/config" });
    const get = new Headers(calls[0]?.init.headers);
    expect(calls[0]?.init.method).toBe("GET");
    expect(calls[0]?.init.redirect).toBe("manual");
    expect(get.get("X-API-Key")).toBe("secret");
    expect(get.get("Accept")).toBe("application/json");
    expect(get.has("Content-Type")).toBe(false);
    expect(calls[0]?.init.body).toBeUndefined();

    await request({ method: "POST", path: "/submit", body: { tx: "84a4" } });
    const post = new Headers(calls[1]?.init.headers);
    expect(post.get("Content-Type")).toBe("application/json");
    expect(calls[1]?.init.body).toBe('{"tx":"84a4"}');
  });

  it("keeps the key it was created with", async () => {
    const { fetch, calls } = stub(() => json(200, {}));
    const options = { apiKey: "secret", baseUrl: BASE, fetch };
    const request = createTransport(options);
    options.apiKey = "bad\nkey";
    await request({ method: "GET", path: "/config" });
    expect(new Headers(calls[0]?.init.headers).get("X-API-Key")).toBe("secret");
  });

  it("calls the Issuer API when no baseUrl is given", async () => {
    const { fetch, calls } = stub(() => json(200, {}));
    await createTransport({ apiKey: "k", fetch })({
      method: "GET",
      path: "/x",
    });
    expect(calls[0]?.url).toBe(`${DEFAULT_BASE_URL}${BASE_PATH}/x`);
  });

  it("uses the global fetch by default", async () => {
    const global = vi.fn(() => Promise.resolve(json(200, { ok: 1 })));
    vi.stubGlobal("fetch", global);
    const answer = await createTransport({ apiKey: "k", baseUrl: BASE })({
      method: "GET",
      path: "/x",
    });
    expect(answer.body).toEqual({ ok: 1 });
    expect(global).toHaveBeenCalledOnce();
  });

  it("returns the body verbatim, with the status and headers", async () => {
    const body = { data: [{ course_id: "c1" }], meta: { page: 1 } };
    const { fetch } = stub(() =>
      json(200, body, { "X-Quota-Remaining": "41" }),
    );
    const answer = await createTransport({ apiKey: "k", baseUrl: BASE, fetch })(
      { method: "GET", path: "/x" },
    );
    expect(answer.body).toEqual(body);
    expect(answer.status).toBe(200);
    expect(answer.headers.get("X-Quota-Remaining")).toBe("41");
  });

  it("throws IssuerApiError with the envelope's code, message and request ID", async () => {
    const { fetch } = stub(() =>
      json(
        409,
        { error: { code: "ALIAS_TAKEN", message: "alias is taken" } },
        { "X-Request-Id": "req-1" },
      ),
    );
    const error = await rejection(
      createTransport({ apiKey: "k", baseUrl: BASE, fetch })({
        method: "POST",
        path: "/x",
      }),
    );
    expect(error).toBeInstanceOf(IssuerApiError);
    expect(error).toBeInstanceOf(IssuerError);
    expect(error).toMatchObject({
      name: "IssuerApiError",
      status: 409,
      code: "ALIAS_TAKEN",
      message: "alias is taken",
      requestId: "req-1",
    });
  });

  it.each([
    ["no message", { code: "BAD_REQUEST" }],
    ["an empty message", { code: "BAD_REQUEST", message: "" }],
  ])(
    "uses the code as the message when the envelope has %s",
    async (_label, envelope) => {
      const { fetch } = stub(() => json(400, { error: envelope }));
      const error = await rejection(
        createTransport({ apiKey: "k", baseUrl: BASE, fetch })({
          method: "GET",
          path: "/x",
        }),
      );
      expect(error).toMatchObject({
        code: "BAD_REQUEST",
        message: "BAD_REQUEST",
      });
    },
  );

  it.each([
    ["error is a string", { error: "boom" }],
    ["error is null", { error: null }],
    ["error.code is not a string", { error: { code: 1, message: "m" } }],
    ["there is no error key", { message: "m" }],
  ])("throws IssuerApiError with a null code when %s", async (_label, body) => {
    const { fetch } = stub(() => json(400, body));
    const error = await rejection(
      createTransport({ apiKey: "k", baseUrl: BASE, fetch })({
        method: "GET",
        path: "/x",
      }),
    );
    expect(error).toBeInstanceOf(IssuerApiError);
    expect(error).toMatchObject({
      code: null,
      message: "HTTP 400 from GET /issuer/v1/x",
    });
  });

  it("throws IssuerApiError with a null code when the error body is not an envelope", async () => {
    const { fetch } = stub(
      () => new Response("<html>bad gateway</html>", { status: 502 }),
    );
    const error = await rejection(
      createTransport({ apiKey: "k", baseUrl: BASE, fetch })({
        method: "GET",
        path: "/x",
      }),
    );
    expect(error).toBeInstanceOf(IssuerApiError);
    expect(error).toMatchObject({
      status: 502,
      code: null,
      requestId: null,
      message: "HTTP 502 from GET /issuer/v1/x",
    });
  });

  it("throws IssuerApiError for a redirect", async () => {
    const { fetch } = stub(
      () =>
        new Response(null, {
          status: 301,
          headers: {
            Location: "https://elsewhere.example/",
            "X-Request-Id": "req-4",
          },
        }),
    );
    const error = await rejection(
      createTransport({ apiKey: "k", baseUrl: BASE, fetch })({
        method: "POST",
        path: "/submit",
      }),
    );
    expect(error).toBeInstanceOf(IssuerApiError);
    expect(error).toMatchObject({
      status: 301,
      code: null,
      requestId: "req-4",
    });
  });

  it.each([
    ["not JSON", "ok"],
    ["empty", ""],
    ["JSON null", "null"],
    ["a JSON array", "[]"],
    ["a JSON number", "1"],
  ])(
    "throws IssuerResponseError when a 2xx body is %s",
    async (_label, text) => {
      const { fetch } = stub(
        () =>
          new Response(text, {
            status: 200,
            headers: { "X-Request-Id": "req-2" },
          }),
      );
      const error = await rejection(
        createTransport({ apiKey: "k", baseUrl: BASE, fetch })({
          method: "POST",
          path: "/submit",
        }),
      );
      expect(error).toBeInstanceOf(IssuerResponseError);
      expect(error).toBeInstanceOf(IssuerError);
      expect(error).toMatchObject({
        name: "IssuerResponseError",
        status: 200,
        requestId: "req-2",
      });
    },
  );

  it("throws IssuerResponseError when a 2xx body fails to read", async () => {
    const cause = new TypeError("terminated");
    const { fetch } = stub(() => brokenBody(200, cause));
    const error = await rejection(
      createTransport({ apiKey: "k", baseUrl: BASE, fetch })({
        method: "POST",
        path: "/submit",
      }),
    );
    expect(error).toBeInstanceOf(IssuerResponseError);
    expect(error).toMatchObject({ status: 200, requestId: "req-3", cause });
  });

  it.each([409, 410, 502])(
    "throws IssuerApiError with a null code when a %i body fails to read",
    async (status) => {
      const cause = new TypeError("terminated");
      const { fetch } = stub(() => brokenBody(status, cause));
      const error = await rejection(
        createTransport({ apiKey: "k", baseUrl: BASE, fetch })({
          method: "POST",
          path: "/submit",
        }),
      );
      expect(error).toBeInstanceOf(IssuerApiError);
      expect(error).toMatchObject({
        status,
        code: null,
        requestId: "req-3",
        cause,
      });
    },
  );

  it("throws IssuerConnectionError with the cause when there is no answer", async () => {
    const cause = new TypeError("fetch failed");
    const fetch: FetchLike = () => Promise.reject(cause);
    const error = await rejection(
      createTransport({ apiKey: "k", baseUrl: BASE, fetch })({
        method: "POST",
        path: "/submit",
      }),
    );
    expect(error).toBeInstanceOf(IssuerConnectionError);
    expect(error).toBeInstanceOf(IssuerError);
    expect(error).toMatchObject({ name: "IssuerConnectionError", cause });
  });

  it("throws IssuerConnectionError when a passed signal never aborted", async () => {
    const cause = new TypeError("fetch failed");
    const fetch: FetchLike = () => Promise.reject(cause);
    const error = await rejection(
      createTransport({ apiKey: "k", baseUrl: BASE, fetch })({
        method: "GET",
        path: "/x",
        signal: new AbortController().signal,
      }),
    );
    expect(error).toBeInstanceOf(IssuerConnectionError);
    expect(error).toMatchObject({ cause });
  });

  it("passes the signal through and throws the abort reason", async () => {
    const controller = new AbortController();
    let seen: AbortSignal | null | undefined;
    const fetch: FetchLike = (_url, init) => {
      seen = init.signal;
      controller.abort("stopped");
      return Promise.reject(new Error("wrapped by some fetch wrapper"));
    };
    const error = await rejection(
      createTransport({ apiKey: "k", baseUrl: BASE, fetch })({
        method: "GET",
        path: "/x",
        signal: controller.signal,
      }),
    );
    expect(seen).toBe(controller.signal);
    expect(error).toBe("stopped");
  });

  it("throws the abort reason when the abort comes while the body is read", async () => {
    const controller = new AbortController();
    const { fetch } = stub(() => {
      const response = brokenBody(200, new Error("body stream aborted"));
      controller.abort("timed out");
      return response;
    });
    const error = await rejection(
      createTransport({ apiKey: "k", baseUrl: BASE, fetch })({
        method: "POST",
        path: "/submit",
        signal: controller.signal,
      }),
    );
    expect(error).toBe("timed out");
  });
});
