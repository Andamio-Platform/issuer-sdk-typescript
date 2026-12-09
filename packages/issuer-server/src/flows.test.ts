import { afterEach, describe, expect, it, vi } from "vitest";

import { createIssuer } from "./client.js";
import { IssuerApiError, IssuerConnectionError } from "./errors.js";
import type { Pending } from "./pending.js";
import {
  api,
  BASE,
  errorAnswer,
  hangUntilAbort,
  respond,
  sent,
  type Answer,
} from "./test/mock-api.js";

const API = `${BASE}/issuer/v1`;

afterEach(() => {
  vi.useRealTimers();
});

const SINCE = "2026-12-02T10:00:00.000Z";

describe("submit", () => {
  const pending: Pending = {
    v: 1,
    kind: "course_create",
    alias: "ana",
    course_id: "c1",
    since: SINCE,
  };

  it("returns submitted with the hash, and a copy of the pending record", async () => {
    const { issuer, calls } = api({ body: { tx_hash: "ab12" } });
    const result = await issuer.submit("84a5", pending);
    expect(sent(calls[0])).toEqual({
      method: "POST",
      url: `${API}/submit`,
      body: { tx: "84a5" },
    });
    expect(result).toEqual({
      status: "submitted",
      pending: { ...pending, tx_hash: "ab12" },
    });
    expect(pending).not.toHaveProperty("tx_hash");
  });

  it.each([
    { name: "a 200 without tx_hash", answer: { body: {} } },
    {
      name: "an unreadable 2xx body",
      answer: { body: "not an object" },
    },
    {
      name: "409 ALREADY_SUBMITTED",
      answer: errorAnswer(409, "ALREADY_SUBMITTED"),
    },
    {
      name: "502 SUBMISSION_ERROR",
      answer: errorAnswer(502, "SUBMISSION_ERROR"),
    },
    { name: "a network failure", answer: { body: {}, network: true } },
  ])(
    "returns unknown with the pending unchanged for $name",
    async ({ answer }) => {
      const { issuer } = api(answer);
      expect(await issuer.submit("84a5", pending)).toEqual({
        status: "unknown",
        pending,
      });
    },
  );

  it.each([
    { code: "BUILD_EXPIRED", status: 410, rebuild: true },
    { code: "BUILD_NOT_FOUND", status: 404, rebuild: true },
    { code: "TRANSACTION_FAILED", status: 400, rebuild: true },
    { code: "MISSING_SIGNATURE", status: 400, rebuild: false },
    { code: "QUOTA_EXHAUSTED", status: 402, rebuild: false },
    { code: "ACCOUNT_DISABLED", status: 402, rebuild: false },
  ])(
    "returns refused for $status $code, rebuild $rebuild",
    async ({ code, status, rebuild }) => {
      const { issuer } = api(errorAnswer(status, code));
      expect(await issuer.submit("84a5", pending)).toEqual({
        status: "refused",
        code,
        rebuild,
      });
    },
  );

  it.each([
    { name: "400 BAD_REQUEST", answer: errorAnswer(400, "BAD_REQUEST") },
    {
      name: "503 SERVICE_UNAVAILABLE: the API key could not be checked, nothing was sent",
      answer: errorAnswer(503, "SERVICE_UNAVAILABLE"),
    },
    {
      name: "502 BAD_GATEWAY: the build or sponsoring failed, nothing was sent",
      answer: errorAnswer(502, "BAD_GATEWAY"),
    },
    { name: "401", answer: errorAnswer(401, "UNAUTHORIZED") },
    { name: "403", answer: errorAnswer(403, "FORBIDDEN") },
    { name: "410 with another code", answer: errorAnswer(410, "OTHER") },
    { name: "402 with another code", answer: errorAnswer(402, "OTHER") },
    { name: "a 4xx with no error envelope", answer: { status: 400, body: {} } },
  ])("throws IssuerApiError for $name", async ({ answer }) => {
    const { issuer } = api({ ...answer, headers: { "X-Request-Id": "req-3" } });
    const error = await issuer.submit("84a5", pending).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(IssuerApiError);
    expect(error).toMatchObject({ requestId: "req-3" });
  });

  it.each([
    { name: "a 500 with no error code", status: 500 },
    { name: "a 504 with no error code", status: 504 },
    { name: "a 502 with no error code", status: 502 },
    { name: "a 503 with no error code", status: 503 },
  ])(
    "returns unknown for $name from infrastructure in front of the API",
    async ({ status }) => {
      const { issuer } = api({ status, body: "<html>" });
      expect(await issuer.submit("84a5", pending)).toEqual({
        status: "unknown",
        pending,
      });
    },
  );

  it.each([
    {
      name: "500 INTERNAL_SERVER_ERROR",
      status: 500,
      code: "INTERNAL_SERVER_ERROR",
    },
    { name: "504 with an error code", status: 504, code: "GATEWAY_TIMEOUT" },
  ])(
    "returns unknown for $name: the fault may come after the send",
    async ({ status, code }) => {
      const { issuer } = api(errorAnswer(status, code));
      expect(await issuer.submit("84a5", pending)).toEqual({
        status: "unknown",
        pending,
      });
    },
  );

  it("returns unknown when the caller aborts the submit", async () => {
    const controller = new AbortController();
    const fetch = vi.fn((_url: string, init: RequestInit) =>
      hangUntilAbort(init),
    );
    const issuer = createIssuer({ apiKey: "key-1", baseUrl: BASE, fetch });
    const sending = issuer.submit("84a5", pending, {
      signal: controller.signal,
    });
    controller.abort(new Error("stop"));
    expect(await sending).toEqual({ status: "unknown", pending });
  });

  it("refuses a transaction the gateway would send over the size limit, without a request", async () => {
    const { issuer, calls } = api({ body: { tx_hash: "ab12" } });
    // 16384 - 101 bytes is the largest that the gateway sends with its witness.
    const over = "00".repeat(16284);
    expect(await issuer.submit(over, pending)).toEqual({
      status: "refused",
      code: "TRANSACTION_FAILED",
      rebuild: true,
    });
    expect(calls).toHaveLength(0);
  });

  it("throws the signal's reason for an oversized transaction when the signal is already aborted", async () => {
    const { issuer, calls } = api({ body: { tx_hash: "ab12" } });
    const controller = new AbortController();
    const reason = new Error("stop");
    controller.abort(reason);
    await expect(
      issuer.submit("00".repeat(16284), pending, {
        signal: controller.signal,
      }),
    ).rejects.toBe(reason);
    expect(calls).toHaveLength(0);
  });

  it("sends a transaction at the size limit", async () => {
    const { issuer, calls } = api({ body: { tx_hash: "ab12" } });
    const atLimit = "00".repeat(16283);
    expect(await issuer.submit(atLimit, pending)).toMatchObject({
      status: "submitted",
    });
    expect(calls).toHaveLength(1);
  });

  it("throws the signal's reason, without sending, when the signal is already aborted", async () => {
    const { issuer, calls } = api({ body: { tx_hash: "ab12" } });
    const controller = new AbortController();
    const reason = new Error("stop");
    controller.abort(reason);
    await expect(
      issuer.submit("84a5", pending, { signal: controller.signal }),
    ).rejects.toBe(reason);
    expect(calls).toHaveLength(0);
  });
});

describe("check and wait", () => {
  describe("account_create", () => {
    const pending: Pending = {
      v: 1,
      kind: "account_create",
      address: "addr_test1q",
      alias: "ana",
      since: SINCE,
    };

    it("lands once the address lists the alias", async () => {
      const { issuer, calls } = api({ body: { data: { accounts: ["ana"] } } });
      expect(await issuer.check(pending)).toStrictEqual({ status: "landed" });
      expect(calls[0]?.url).toBe(`${API}/addresses/addr_test1q/accounts`);
    });

    it("is pending while the address does not list the alias", async () => {
      const { issuer } = api({ body: { data: { accounts: [] } } });
      expect(await issuer.check(pending)).toEqual({ status: "pending" });
    });

    it("carries the pending record's tx_hash once it lands", async () => {
      const { issuer } = api({ body: { data: { accounts: ["ana"] } } });
      expect(await issuer.check({ ...pending, tx_hash: "cc" })).toStrictEqual({
        status: "landed",
        tx_hash: "cc",
      });
    });
  });

  describe("activity matching", () => {
    const base = {
      v: 1 as const,
      alias: "ana",
      course_id: "c1",
      since: SINCE,
    };

    it("sends one activity request with the course and limit 100", async () => {
      const { issuer, calls } = api(activityPage([]));
      await issuer.check({ ...base, kind: "course_create" });
      expect(calls[0]?.url).toBe(
        `${API}/accounts/ana/activity?course_id=c1&limit=100`,
      );
    });

    it("lands on a tx_hash match of the same kind, and ignores other kinds with that hash", async () => {
      const { issuer } = api(
        activityPage([
          item({ kind: "enrollment", tx_hash: "ab" }),
          item({ kind: "evidence_submit", tx_hash: "cd" }),
        ]),
      );
      expect(
        await issuer.check({
          ...base,
          kind: "evidence_submit",
          credential_hashes: ["h1"],
          tx_hash: "ab",
        }),
      ).toEqual({ status: "pending" });
      const second = api(
        activityPage([item({ kind: "enrollment", tx_hash: "ab" })]),
      );
      expect(
        await second.issuer.check({
          ...base,
          kind: "evidence_submit",
          credential_hashes: ["h1"],
          tx_hash: "ab",
        }),
      ).toEqual({ status: "pending" });
      const third = api(
        activityPage([item({ kind: "evidence_submit", tx_hash: "ab" })]),
      );
      expect(
        await third.issuer.check({
          ...base,
          kind: "evidence_submit",
          credential_hashes: ["h1"],
          tx_hash: "ab",
        }),
      ).toEqual({ status: "landed", tx_hash: "ab" });
    });

    it("matches a credential write by kind, time and credential_hash", async () => {
      const pending = {
        ...base,
        kind: "credential_create" as const,
        credential_hashes: ["h1"],
      };
      const landed = api(
        activityPage([
          item({ kind: "credential_create", credential_hash: "h1" }),
        ]),
      );
      expect(await landed.issuer.check(pending)).toEqual({ status: "landed" });
      const otherHash = api(
        activityPage([
          item({ kind: "credential_create", credential_hash: "h2" }),
        ]),
      );
      expect(await otherHash.issuer.check(pending)).toEqual({
        status: "pending",
      });
    });

    it("ignores a row older than since", async () => {
      const { issuer } = api(
        activityPage([
          item({
            kind: "course_create",
            timestamp: "2026-12-02T09:59:59Z",
          }),
        ]),
      );
      expect(await issuer.check({ ...base, kind: "course_create" })).toEqual({
        status: "pending",
      });
    });

    it("accepts a row at exactly since", async () => {
      const { issuer } = api(
        activityPage([
          item({ kind: "course_create", timestamp: "2026-12-02T10:00:00Z" }),
        ]),
      );
      expect(await issuer.check({ ...base, kind: "course_create" })).toEqual({
        status: "landed",
      });
    });

    it("matches an evidence approval by kind, time, and a learner in submission_author", async () => {
      const pending = {
        ...base,
        kind: "evidence_approve" as const,
        learners: ["lu", "mo"],
      };
      const landed = api(
        activityPage([
          item({
            kind: "evidence_approve",
            submission_author: "mo",
            decision: "accept",
          }),
        ]),
      );
      expect(await landed.issuer.check(pending)).toEqual({ status: "landed" });
      const other = api(
        activityPage([
          item({
            kind: "evidence_approve",
            submission_author: "bo",
            decision: "accept",
          }),
        ]),
      );
      expect(await other.issuer.check(pending)).toEqual({ status: "pending" });
    });

    it("ignores an approval that refuses the learner's evidence", async () => {
      const pending = {
        ...base,
        kind: "evidence_approve" as const,
        learners: ["mo"],
      };
      const { issuer } = api(
        activityPage([
          item({
            kind: "evidence_approve",
            submission_author: "mo",
            decision: "refuse",
          }),
        ]),
      );
      expect(await issuer.check(pending)).toEqual({ status: "pending" });
    });

    it("ignores a write another actor made, with the same kind and time", async () => {
      const { issuer } = api(
        activityPage([item({ kind: "course_create", actor: "bo" })]),
      );
      expect(await issuer.check({ ...base, kind: "course_create" })).toEqual({
        status: "pending",
      });
    });

    it("ignores a row whose timestamp does not parse", async () => {
      const { issuer } = api(
        activityPage([
          item({ kind: "course_create", timestamp: "not-a-date" }),
        ]),
      );
      expect(await issuer.check({ ...base, kind: "course_create" })).toEqual({
        status: "pending",
      });
    });

    it("stops paging when the last row's timestamp does not parse", async () => {
      const { issuer, calls } = api(
        activityPage(
          [item({ kind: "enrollment", timestamp: "not-a-date" })],
          "n2",
        ),
        activityPage([item({ kind: "course_create" })]),
      );
      expect(await issuer.check({ ...base, kind: "course_create" })).toEqual({
        status: "pending",
      });
      expect(calls).toHaveLength(1);
    });

    it("throws a TypeError for a since that does not parse, before any request", async () => {
      const { issuer, calls } = api(activityPage([]));
      await expect(
        issuer.check({ ...base, kind: "course_create", since: "not-a-date" }),
      ).rejects.toThrow(TypeError);
      expect(calls).toHaveLength(0);
    });

    it("matches a course create by kind and time alone", async () => {
      const { issuer } = api(activityPage([item({ kind: "course_create" })]));
      expect(await issuer.check({ ...base, kind: "course_create" })).toEqual({
        status: "landed",
      });
    });

    it("does not report the hash of a row matched without a pending hash", async () => {
      const { issuer } = api(
        activityPage([item({ kind: "course_create", tx_hash: "ee" })]),
      );
      expect(
        await issuer.check({ ...base, kind: "course_create" }),
      ).toStrictEqual({ status: "landed" });
    });

    it("ignores another same-kind write's hash when the pending record has none", async () => {
      const { issuer } = api(
        activityPage([
          item({ kind: "course_create", timestamp: "2026-12-02T10:00:05Z" }),
          item({
            kind: "course_create",
            tx_hash: "bb",
            timestamp: "2026-12-02T10:00:06Z",
          }),
        ]),
      );
      expect(
        await issuer.check({ ...base, kind: "course_create" }),
      ).toStrictEqual({ status: "landed" });
    });

    it("matches a row by tx_hash alone, ignoring its actor and time", async () => {
      const { issuer } = api(
        activityPage([
          item({
            kind: "course_create",
            tx_hash: "ab",
            actor: "bo",
            timestamp: "2026-12-02T09:00:00Z",
          }),
        ]),
      );
      expect(
        await issuer.check({ ...base, kind: "course_create", tx_hash: "ab" }),
      ).toStrictEqual({ status: "landed", tx_hash: "ab" });
    });

    it("pages with the cursor until it finds the write", async () => {
      const { issuer, calls } = api(
        activityPage([item({ kind: "enrollment" })], "n2"),
        activityPage([item({ kind: "course_create" })]),
      );
      expect(await issuer.check({ ...base, kind: "course_create" })).toEqual({
        status: "landed",
      });
      expect(calls[1]?.url).toBe(
        `${API}/accounts/ana/activity?course_id=c1&cursor=n2&limit=100`,
      );
    });

    it("stops paging once a page's oldest row is older than since", async () => {
      const { issuer, calls } = api(
        activityPage(
          [
            item({ kind: "enrollment", timestamp: "2026-12-02T10:00:01Z" }),
            item({ kind: "enrollment", timestamp: "2026-12-02T09:00:00Z" }),
          ],
          "n2",
        ),
        activityPage([item({ kind: "course_create" })]),
      );
      expect(await issuer.check({ ...base, kind: "course_create" })).toEqual({
        status: "pending",
      });
      expect(calls).toHaveLength(1);
    });

    it("is pending when the feed ends without the write", async () => {
      const { issuer, calls } = api(activityPage([]));
      expect(await issuer.check({ ...base, kind: "course_create" })).toEqual({
        status: "pending",
      });
      expect(calls).toHaveLength(1);
    });

    it("throws a TypeError naming the version when v is not 1", async () => {
      const { issuer, calls } = api(activityPage([]));
      const stale = {
        ...base,
        kind: "course_create",
        v: 2,
      } as unknown as Pending;
      await expect(issuer.check(stale)).rejects.toThrow(TypeError);
      await expect(issuer.check(stale)).rejects.toThrow("version 2");
      const missing = {
        alias: "ana",
        course_id: "c1",
        since: SINCE,
        kind: "course_create",
      } as unknown as Pending;
      await expect(issuer.wait(missing)).rejects.toThrow("version none");
      // The version is read before any request goes out.
      expect(calls).toHaveLength(0);
    });

    it("propagates an error from the feed", async () => {
      const { issuer } = api(errorAnswer(500, "INTERNAL_ERROR"));
      await expect(
        issuer.check({ ...base, kind: "course_create" }),
      ).rejects.toBeInstanceOf(IssuerApiError);
    });
  });

  describe("wait", () => {
    const pending: Pending = {
      v: 1,
      kind: "course_create",
      alias: "ana",
      course_id: "c1",
      since: SINCE,
    };

    afterEach(() => {
      vi.useRealTimers();
    });

    it("checks at once and returns landed without waiting", async () => {
      vi.useFakeTimers({ now: new Date("2026-12-02T10:00:10Z") });
      const { issuer, calls } = api(
        activityPage([item({ kind: "course_create" })]),
      );
      expect(await issuer.wait(pending)).toEqual({ status: "landed" });
      expect(calls).toHaveLength(1);
    });

    it("polls at intervalMs until the write lands", async () => {
      vi.useFakeTimers({ now: new Date("2026-12-02T10:00:10Z") });
      const { issuer, calls } = api(
        activityPage([]),
        activityPage([]),
        activityPage([item({ kind: "course_create" })]),
      );
      const waiting = issuer.wait(pending, { intervalMs: 1000 });
      await vi.advanceTimersByTimeAsync(2000);
      expect(await waiting).toEqual({ status: "landed" });
      expect(calls).toHaveLength(3);
    });

    it("returns stalled when the timeout passes", async () => {
      vi.useFakeTimers({ now: new Date("2026-12-02T10:00:10Z") });
      const { issuer } = api(activityPage([]));
      const waiting = issuer.wait(pending, {
        intervalMs: 1000,
        timeoutMs: 2500,
      });
      await vi.advanceTimersByTimeAsync(10000);
      expect(await waiting).toEqual({ status: "stalled" });
    });

    it("checks three times before 2500 ms, then a fourth at the deadline", async () => {
      vi.useFakeTimers({ now: new Date("2026-12-02T10:00:10Z") });
      const { issuer, calls } = api(activityPage([]));
      const waiting = issuer.wait(pending, {
        intervalMs: 1000,
        timeoutMs: 2500,
      });
      await vi.advanceTimersByTimeAsync(2499);
      expect(calls).toHaveLength(3);
      await vi.advanceTimersByTimeAsync(1);
      expect(calls).toHaveLength(4);
      expect(await waiting).toEqual({ status: "stalled" });
    });

    it("throws IssuerConnectionError at timeoutMs when a check never answers", async () => {
      vi.useFakeTimers({ now: new Date("2026-12-02T10:00:10Z") });
      const fetch = vi.fn((_url: string, init: RequestInit) =>
        hangUntilAbort(init),
      );
      const issuer = createIssuer({ apiKey: "key-1", baseUrl: BASE, fetch });
      const waiting = issuer
        .wait(pending, { intervalMs: 1000, timeoutMs: 2500 })
        .catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(2500);
      expectNoAnswer(await waiting);
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it("throws IssuerConnectionError when the check at the deadline never answers after a transient error", async () => {
      vi.useFakeTimers({ now: new Date("2026-12-02T10:00:10Z") });
      let count = 0;
      const fetch = vi.fn((_url: string, init: RequestInit) =>
        count++ === 0
          ? Promise.resolve(respond(errorAnswer(502, "BAD_GATEWAY")))
          : hangUntilAbort(init),
      );
      const issuer = createIssuer({ apiKey: "key-1", baseUrl: BASE, fetch });
      const waiting = issuer
        .wait(pending, { intervalMs: 1000, timeoutMs: 2500 })
        .catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(10000);
      expectNoAnswer(await waiting);
      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it("throws IssuerConnectionError when the check at the deadline never answers after a pending check", async () => {
      vi.useFakeTimers({ now: new Date("2026-12-02T10:00:10Z") });
      const fetch = answersThenHangs(3, activityPage([]));
      const issuer = createIssuer({ apiKey: "key-1", baseUrl: BASE, fetch });
      const waiting = issuer
        .wait(pending, { intervalMs: 1000, timeoutMs: 2500 })
        .catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(10000);
      expectNoAnswer(await waiting);
      expect(fetch).toHaveBeenCalledTimes(4);
    });

    it("throws IssuerConnectionError when the budget ends while the answer's body is read", async () => {
      vi.useFakeTimers({ now: new Date("2026-12-02T10:00:10Z") });
      // The status arrives; the body never does. Like fetch, the body fails
      // with the signal's reason once the signal aborts.
      const fetch = vi.fn((_url: string, init: RequestInit) => {
        const signal = init.signal;
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            signal?.addEventListener("abort", () =>
              controller.error(signal.reason),
            );
          },
        });
        return Promise.resolve(
          new Response(body, {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
        );
      });
      const issuer = createIssuer({ apiKey: "key-1", baseUrl: BASE, fetch });
      const waiting = issuer
        .wait(pending, { intervalMs: 1000, timeoutMs: 2500 })
        .catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(2500);
      expectNoAnswer(await waiting);
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it("cuts a check short when its budget of one interval ends, not at the deadline", async () => {
      vi.useFakeTimers({ now: new Date("2026-12-02T10:00:10Z") });
      // Checks at 0 and 1000 answer; the one at 2000 hangs, with a budget of
      // one interval because 500 ms are left.
      const fetch = answersThenHangs(2, activityPage([]));
      const issuer = createIssuer({ apiKey: "key-1", baseUrl: BASE, fetch });
      let outcome: unknown;
      void issuer.wait(pending, { intervalMs: 1000, timeoutMs: 2500 }).then(
        (value) => {
          outcome = value;
        },
        (error: unknown) => {
          outcome = error;
        },
      );
      await vi.advanceTimersByTimeAsync(2999);
      expect(fetch).toHaveBeenCalledTimes(3);
      expect(outcome).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      expectNoAnswer(outcome);
    });

    it("throws the caller's reason when the caller aborts while a check hangs", async () => {
      vi.useFakeTimers({ now: new Date("2026-12-02T10:00:10Z") });
      const fetch = answersThenHangs(0, activityPage([]));
      const issuer = createIssuer({ apiKey: "key-1", baseUrl: BASE, fetch });
      const controller = new AbortController();
      const reason = new Error("stop waiting");
      const waiting = issuer
        .wait(pending, { signal: controller.signal })
        .catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(100);
      controller.abort(reason);
      expect(await waiting).toBe(reason);
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it("rejects with the caller's reason when aborted while sleeping, and makes no more calls", async () => {
      vi.useFakeTimers({ now: new Date("2026-12-02T10:00:10Z") });
      const { issuer, calls } = api(activityPage([]));
      const controller = new AbortController();
      const reason = new Error("stop waiting");
      const waiting = issuer.wait(pending, {
        intervalMs: 1000,
        signal: controller.signal,
      });
      const outcome = waiting.catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(500);
      controller.abort(reason);
      expect(await outcome).toBe(reason);
      await vi.advanceTimersByTimeAsync(5000);
      expect(calls).toHaveLength(1);
    });

    it("uses the defaults of 5 s and 600 s", async () => {
      vi.useFakeTimers({ now: new Date("2026-12-02T10:00:10Z") });
      const { issuer, calls } = api(activityPage([]));
      const waiting = issuer.wait(pending);
      await vi.advanceTimersByTimeAsync(4999);
      expect(calls).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(calls).toHaveLength(2);
      await vi.advanceTimersByTimeAsync(600000);
      expect(await waiting).toEqual({ status: "stalled" });
    });

    it("throws the signal's reason when aborted", async () => {
      vi.useFakeTimers({ now: new Date("2026-12-02T10:00:10Z") });
      const { issuer } = api(activityPage([]));
      const controller = new AbortController();
      const reason = new Error("stop waiting");
      const waiting = issuer.wait(pending, { signal: controller.signal });
      const outcome = waiting.catch((e: unknown) => e);
      controller.abort(reason);
      expect(await outcome).toBe(reason);
    });

    it.each([
      { name: "400", answer: errorAnswer(400, "BAD_REQUEST") },
      { name: "404", answer: errorAnswer(404, "NOT_FOUND") },
    ])(
      "propagates a $name check error at once rather than polling on",
      async ({ answer }) => {
        vi.useFakeTimers({ now: new Date("2026-12-02T10:00:10Z") });
        const { issuer, calls } = api(answer);
        await expect(issuer.wait(pending)).rejects.toBeInstanceOf(
          IssuerApiError,
        );
        expect(calls).toHaveLength(1);
      },
    );

    it.each([
      { name: "a connection failure", answer: { body: {}, network: true } },
      { name: "a 502 with a code", answer: errorAnswer(502, "BAD_GATEWAY") },
      { name: "a 429", answer: errorAnswer(429, "RATE_LIMITED") },
      { name: "an unusable 2xx", answer: { body: "not an object" } },
    ])("checks again after $name and returns landed", async ({ answer }) => {
      vi.useFakeTimers({ now: new Date("2026-12-02T10:00:10Z") });
      const { issuer, calls } = api(
        answer,
        activityPage([item({ kind: "course_create" })]),
      );
      const waiting = issuer.wait(pending, { intervalMs: 1000 });
      await vi.advanceTimersByTimeAsync(1000);
      expect(await waiting).toStrictEqual({ status: "landed" });
      expect(calls).toHaveLength(2);
    });

    it("returns the pending record's tx_hash when the write lands", async () => {
      const { issuer } = api(
        activityPage([item({ kind: "course_create", tx_hash: "ee" })]),
      );
      expect(await issuer.wait({ ...pending, tx_hash: "ee" })).toStrictEqual({
        status: "landed",
        tx_hash: "ee",
      });
    });

    it("throws the last check's transient error at the deadline", async () => {
      vi.useFakeTimers({ now: new Date("2026-12-02T10:00:10Z") });
      const { issuer, calls } = api(
        errorAnswer(502, "BAD_GATEWAY"),
        errorAnswer(504, "GATEWAY_TIMEOUT"),
      );
      const waiting = issuer
        .wait(pending, { intervalMs: 1000, timeoutMs: 2500 })
        .catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(10000);
      expect(await waiting).toMatchObject({
        status: 504,
        code: "GATEWAY_TIMEOUT",
      });
      expect(calls).toHaveLength(4);
    });

    it("throws the last check's error even when an earlier check answered pending", async () => {
      vi.useFakeTimers({ now: new Date("2026-12-02T10:00:10Z") });
      const { issuer } = api(activityPage([]), errorAnswer(502, "BAD_GATEWAY"));
      const waiting = issuer
        .wait(pending, { intervalMs: 1000, timeoutMs: 2500 })
        .catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(10000);
      expect(await waiting).toMatchObject({ status: 502, code: "BAD_GATEWAY" });
    });

    it("stalls when the last check answers pending after earlier checks failed", async () => {
      vi.useFakeTimers({ now: new Date("2026-12-02T10:00:10Z") });
      const { issuer } = api(errorAnswer(502, "BAD_GATEWAY"), activityPage([]));
      const waiting = issuer.wait(pending, {
        intervalMs: 1000,
        timeoutMs: 2500,
      });
      await vi.advanceTimersByTimeAsync(10000);
      expect(await waiting).toEqual({ status: "stalled" });
    });

    it("lands on a write that lands during the final interval", async () => {
      vi.useFakeTimers({ now: new Date("2026-12-02T10:00:10Z") });
      const { issuer, fetch } = lateApi(
        100,
        activityPage([]),
        activityPage([]),
        activityPage([]),
        activityPage([item({ kind: "course_create" })]),
      );
      const waiting = issuer.wait(pending, {
        intervalMs: 1000,
        timeoutMs: 2500,
      });
      await vi.advanceTimersByTimeAsync(10000);
      expect(await waiting).toEqual({ status: "landed" });
      expect(fetch).toHaveBeenCalledTimes(4);
    });

    it("runs the check at the deadline with a full interval, so it can return up to one interval late", async () => {
      vi.useFakeTimers({ now: new Date("2026-12-02T10:00:10Z") });
      const { issuer, fetch } = lateApi(100, activityPage([]));
      let outcome: unknown;
      const waiting = issuer.wait(pending, {
        intervalMs: 1000,
        timeoutMs: 2500,
      });
      void waiting.then((value) => {
        outcome = value;
      });
      await vi.advanceTimersByTimeAsync(2500);
      expect(fetch).toHaveBeenCalledTimes(4);
      expect(outcome).toBeUndefined();
      await vi.advanceTimersByTimeAsync(100);
      expect(await waiting).toEqual({ status: "stalled" });
    });
  });
});

function activityPage(items: Record<string, unknown>[], next?: string): Answer {
  return {
    body: {
      data: items,
      meta: {
        pagination: next
          ? { has_more: true, next_cursor: next }
          : { has_more: false },
      },
    },
  };
}

function item(fields: Record<string, unknown>): Record<string, unknown> {
  return { timestamp: "2026-12-02T10:00:05Z", actor: "ana", ...fields };
}

/** The error a wait throws when a check got no answer within its budget. */
function expectNoAnswer(error: unknown): void {
  expect(error).toBeInstanceOf(IssuerConnectionError);
  expect(error).toMatchObject({
    message: "wait: the check got no answer before the deadline",
    cause: { name: "AbortError" },
  });
}

/** Answers the first `n` requests with `answer`, then never answers. */
function answersThenHangs(n: number, answer: Answer) {
  let count = 0;
  return vi.fn((_url: string, init: RequestInit) =>
    count++ < n ? Promise.resolve(respond(answer)) : hangUntilAbort(init),
  );
}

/** Answers each request after `ms`, as a network round trip does. Rejects with the signal's reason when it aborts. */
function lateApi(ms: number, ...answers: Answer[]) {
  let count = 0;
  const fetch = vi.fn((_url: string, init: RequestInit) => {
    const answer = answers[Math.min(count++, answers.length - 1)] ?? {
      body: {},
    };
    return new Promise<Response>((resolve, reject) => {
      const timer = setTimeout(() => resolve(respond(answer)), ms);
      init.signal?.addEventListener("abort", () => {
        clearTimeout(timer);
        reject(init.signal?.reason);
      });
    });
  });
  return {
    issuer: createIssuer({ apiKey: "key-1", baseUrl: BASE, fetch }),
    fetch,
  };
}

describe("wait: options", () => {
  const pending: Pending = {
    v: 1,
    kind: "course_create",
    alias: "ana",
    course_id: "c1",
    since: SINCE,
  };

  it.each([
    { name: "intervalMs 0", options: { intervalMs: 0 } },
    { name: "intervalMs negative", options: { intervalMs: -1 } },
    { name: "intervalMs NaN", options: { intervalMs: Number.NaN } },
    {
      name: "intervalMs Infinity",
      options: { intervalMs: Number.POSITIVE_INFINITY },
    },
    { name: "timeoutMs 0", options: { timeoutMs: 0 } },
    { name: "timeoutMs negative", options: { timeoutMs: -5 } },
    { name: "timeoutMs NaN", options: { timeoutMs: Number.NaN } },
    {
      name: "timeoutMs Infinity",
      options: { timeoutMs: Number.POSITIVE_INFINITY },
    },
    { name: "intervalMs above 2147483647", options: { intervalMs: 2 ** 31 } },
    { name: "timeoutMs above 2147483647", options: { timeoutMs: 2 ** 31 } },
    {
      name: "timeoutMs as a string",
      options: { timeoutMs: "600000" as unknown as number },
    },
    {
      name: "intervalMs as a string",
      options: { intervalMs: "5000" as unknown as number },
    },
  ])("throws a TypeError before any read for $name", async ({ options }) => {
    const { issuer, calls } = api(activityPage([]));
    await expect(issuer.wait(pending, options)).rejects.toThrow(TypeError);
    expect(calls).toHaveLength(0);
  });

  it("accepts 2147483647 for both options", async () => {
    const { issuer } = api(activityPage([item({ kind: "course_create" })]));
    expect(
      await issuer.wait(pending, {
        intervalMs: 2147483647,
        timeoutMs: 2147483647,
      }),
    ).toEqual({ status: "landed" });
  });
});
