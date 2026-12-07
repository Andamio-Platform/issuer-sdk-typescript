import { vi } from "vitest";

import { createIssuer } from "../client.js";
import { createTransport, type FetchLike } from "../request.js";

export const BASE = "https://gateway.example";

export type Answer = {
  status?: number;
  body: unknown;
  headers?: Record<string, string>;
  /** Fails the request at the network: no answer at all. */
  network?: boolean;
};

/** A mocked API: answers each request with the next answer, the last one repeating. */
export function api(...answers: Answer[]) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch: FetchLike = vi.fn((url: string, init: RequestInit) => {
    calls.push({ url, init });
    // Like fetch: an aborted call rejects with the signal's reason.
    if (init.signal?.aborted) return Promise.reject(init.signal.reason);
    const answer = answers[Math.min(calls.length, answers.length) - 1] ?? {
      body: {},
    };
    if (answer.network) return Promise.reject(new TypeError("fetch failed"));
    return Promise.resolve(respond(answer));
  });
  const options = { apiKey: "key-1", baseUrl: BASE, fetch };
  return {
    issuer: createIssuer(options),
    transport: createTransport(options),
    calls,
  };
}

/** The JSON response an answer describes. */
export function respond(answer: Answer): Response {
  return new Response(JSON.stringify(answer.body), {
    status: answer.status ?? 200,
    headers: { "Content-Type": "application/json", ...answer.headers },
  });
}

export function sent(call: { url: string; init: RequestInit } | undefined) {
  return {
    method: call?.init.method,
    url: call?.url,
    body:
      typeof call?.init.body === "string"
        ? (JSON.parse(call.init.body) as unknown)
        : undefined,
  };
}

export function errorAnswer(status: number, code: string): Answer {
  return {
    status,
    body: { error: { code, message: `${code} happened` } },
  };
}

/** A request that never answers. Like fetch, it rejects with the signal's reason once the signal aborts. */
export function hangUntilAbort(init: RequestInit): Promise<never> {
  const signal = init.signal;
  if (signal?.aborted) return Promise.reject(signal.reason);
  return new Promise((_, reject) => {
    signal?.addEventListener("abort", () => reject(signal.reason));
  });
}
