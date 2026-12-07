import { afterEach, describe, expect, it, vi } from "vitest";

import { createIssuer } from "./client.js";
import { IssuerApiError, IssuerResponseError } from "./errors.js";
import type { Pending } from "./pending.js";
import { api, BASE, sent, type Answer } from "./test/mock-api.js";

const API = `${BASE}/issuer/v1`;
const DATE = "Wed, 02 Dec 2026 10:00:00 GMT";

afterEach(() => {
  vi.useRealTimers();
});

const SINCE = "2026-12-02T10:00:00.000Z";
const ACCOUNT = { alias: "ana", address: "addr_test1q" };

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
    { name: "500", answer: errorAnswer(500, "INTERNAL_ERROR") },
    { name: "400 BAD_REQUEST", answer: errorAnswer(400, "BAD_REQUEST") },
    {
      name: "503 with no error code: the API key could not be checked, nothing was sent",
      answer: { status: 503, body: {} },
    },
    {
      name: "503 SERVICE_UNAVAILABLE",
      answer: errorAnswer(503, "SERVICE_UNAVAILABLE"),
    },
    {
      name: "400 MISSING_SIGNATURE",
      answer: errorAnswer(400, "MISSING_SIGNATURE"),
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
    { name: "a 504 with no error code", status: 504 },
    { name: "a 502 with no error code", status: 502 },
  ])(
    "returns unknown for $name from infrastructure in front of the gateway",
    async ({ status }) => {
      const { issuer } = api({ status, body: "<html>" });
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
      rebuild: false,
    });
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

function errorAnswer(status: number, code: string): Answer {
  return {
    status,
    body: { error: { code, message: `${code} happened` } },
  };
}

describe("accounts.getOrCreate", () => {
  it("returns exists with the requested alias when the address holds it", async () => {
    const { issuer, calls } = api({
      body: { data: { accounts: ["ana", "bo"] } },
    });
    expect(
      await issuer.accounts.getOrCreate({ ...ACCOUNT, alias: "bo" }),
    ).toEqual({
      status: "exists",
      alias: "bo",
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(`${API}/addresses/addr_test1q/accounts`);
  });

  it("returns exists with the first listed alias when the requested one is not listed", async () => {
    const { issuer } = api({ body: { data: { accounts: ["ana", "bo"] } } });
    expect(
      await issuer.accounts.getOrCreate({ ...ACCOUNT, alias: "zed" }),
    ).toEqual({
      status: "exists",
      alias: "ana",
    });
  });

  it("returns taken when the alias is not available and the address still lists no alias", async () => {
    const { issuer, calls } = api(
      { body: { data: { accounts: [] } } },
      { body: { data: { alias: "ana", available: false } } },
      { body: { data: { accounts: [] } } },
    );
    expect(await issuer.accounts.getOrCreate(ACCOUNT)).toEqual({
      status: "taken",
    });
    expect(calls[1]?.url).toBe(`${API}/accounts/ana/availability`);
    expect(calls).toHaveLength(3);
    expect(calls[2]?.url).toBe(`${API}/addresses/addr_test1q/accounts`);
  });

  it("returns exists when the alias is listed by the second lookup after an unavailable alias", async () => {
    const { issuer, calls } = api(
      { body: { data: { accounts: [] } } },
      { body: { data: { alias: "ana", available: false } } },
      { body: { data: { accounts: ["ana"] } } },
    );
    expect(await issuer.accounts.getOrCreate(ACCOUNT)).toEqual({
      status: "exists",
      alias: "ana",
    });
    expect(calls).toHaveLength(3);
  });

  it("creates the account and returns its account_create pending record", async () => {
    const { issuer, calls } = api(
      { body: { data: { accounts: [] } } },
      { body: { data: { alias: "ana", available: true } } },
      { body: { tx_hash: "cd34" }, headers: { Date: DATE } },
    );
    const result = await issuer.accounts.getOrCreate(ACCOUNT);
    expect(sent(calls[2])).toEqual({
      method: "POST",
      url: `${API}/accounts/create`,
      body: { alias: "ana", receiver_address: "addr_test1q" },
    });
    expect(result).toEqual({
      status: "created",
      pending: {
        v: 1,
        kind: "account_create",
        address: "addr_test1q",
        alias: "ana",
        since: "2026-12-02T10:00:00.000Z",
        tx_hash: "cd34",
      },
    });
  });

  it("omits tx_hash from the pending record when the answer has none", async () => {
    const { issuer } = api(
      { body: { data: { accounts: [] } } },
      { body: { data: { available: true } } },
      { body: {} },
    );
    const result = await issuer.accounts.getOrCreate(ACCOUNT);
    expect(result).toMatchObject({ status: "created" });
    expect(result).not.toHaveProperty("pending.tx_hash");
  });

  it.each([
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
    "returns unknown for $name, with the pending record",
    async ({ answer }) => {
      const { issuer } = api(
        { body: { data: { accounts: [] } } },
        { body: { data: { available: true } } },
        answer,
      );
      const result = await issuer.accounts.getOrCreate(ACCOUNT);
      expect(result).toEqual({
        status: "unknown",
        pending: {
          v: 1,
          kind: "account_create",
          address: "addr_test1q",
          alias: "ana",
          since: expect.any(String) as string,
        },
      });
    },
  );

  it("returns taken for 409 ALIAS_NOT_AVAILABLE", async () => {
    const { issuer, calls } = api(
      { body: { data: { accounts: [] } } },
      { body: { data: { available: true } } },
      errorAnswer(409, "ALIAS_NOT_AVAILABLE"),
      { body: { data: { accounts: [] } } },
    );
    expect(await issuer.accounts.getOrCreate(ACCOUNT)).toEqual({
      status: "taken",
    });
    expect(calls[3]?.url).toBe(`${API}/addresses/addr_test1q/accounts`);
  });

  it("returns exists when the second lookup after 409 ALIAS_NOT_AVAILABLE lists the alias", async () => {
    const { issuer, calls } = api(
      { body: { data: { accounts: [] } } },
      { body: { data: { available: true } } },
      errorAnswer(409, "ALIAS_NOT_AVAILABLE"),
      { body: { data: { accounts: ["ana"] } } },
    );
    expect(await issuer.accounts.getOrCreate(ACCOUNT)).toEqual({
      status: "exists",
      alias: "ana",
    });
    expect(calls).toHaveLength(4);
  });

  it.each([502, 504])(
    "returns unknown for a bare %i from infrastructure",
    async (status) => {
      const { issuer } = api(
        { body: { data: { accounts: [] } } },
        { body: { data: { available: true } } },
        { status, body: "<html>" },
      );
      expect(await issuer.accounts.getOrCreate(ACCOUNT)).toMatchObject({
        status: "unknown",
        pending: { kind: "account_create", alias: "ana" },
      });
    },
  );

  it("returns unknown when the caller aborts the create", async () => {
    const controller = new AbortController();
    const fetch = vi.fn((url: string, init: RequestInit) => {
      if (url.endsWith("/accounts/create")) {
        controller.abort(new Error("stop"));
        return hangUntilAbort(init);
      }
      const answer = url.endsWith("/availability")
        ? { data: { alias: "ana", available: true } }
        : { data: { accounts: [] } };
      return Promise.resolve(new Response(JSON.stringify(answer)));
    });
    const issuer = createIssuer({ apiKey: "key-1", baseUrl: BASE, fetch });
    expect(
      await issuer.accounts.getOrCreate(ACCOUNT, {
        signal: controller.signal,
      }),
    ).toMatchObject({ status: "unknown", pending: { kind: "account_create" } });
  });

  it("throws the signal's reason, without sending the create, when aborted before it", async () => {
    const controller = new AbortController();
    const reason = new Error("stop");
    const fetch = vi.fn((url: string) => {
      const available = url.endsWith("/availability");
      if (available) controller.abort(reason);
      const answer = available
        ? { data: { alias: "ana", available: true } }
        : { data: { accounts: [] } };
      return Promise.resolve(new Response(JSON.stringify(answer)));
    });
    const issuer = createIssuer({ apiKey: "key-1", baseUrl: BASE, fetch });
    await expect(
      issuer.accounts.getOrCreate(ACCOUNT, { signal: controller.signal }),
    ).rejects.toBe(reason);
    const urls = fetch.mock.calls.map(([url]) => url);
    expect(urls.some((url) => url.endsWith("/accounts/create"))).toBe(false);
  });

  it.each([
    { code: "BAD_REQUEST", status: 400 },
    { code: "TRANSACTION_FAILED", status: 400 },
    { code: "TRANSACTION_TOO_LARGE", status: 422 },
    { code: "BAD_GATEWAY", status: 502 },
    { code: "SERVICE_UNAVAILABLE", status: 503 },
    { code: "NOT_FOUND", status: 404 },
    { code: "GONE", status: 410 },
    { code: "INTERNAL_ERROR", status: 500 },
    { code: "UNAUTHORIZED", status: 401 },
    { code: "FORBIDDEN", status: 403 },
  ])("throws IssuerApiError for $status $code", async ({ code, status }) => {
    const { issuer } = api(
      { body: { data: { accounts: [] } } },
      { body: { data: { available: true } } },
      errorAnswer(status, code),
    );
    await expect(issuer.accounts.getOrCreate(ACCOUNT)).rejects.toBeInstanceOf(
      IssuerApiError,
    );
  });

  it("runs the address lookup first on a re-call after unknown", async () => {
    const { issuer, calls } = api(
      { body: { data: { accounts: [] } } },
      { body: { data: { available: true } } },
      errorAnswer(502, "SUBMISSION_ERROR"),
      { body: { data: { accounts: ["ana"] } } },
    );
    const first = await issuer.accounts.getOrCreate(ACCOUNT);
    expect(first).toMatchObject({ status: "unknown" });
    const second = await issuer.accounts.getOrCreate(ACCOUNT);
    expect(second).toEqual({ status: "exists", alias: "ana" });
    expect(calls).toHaveLength(4);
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

    it("stalls at timeoutMs when a check never answers", async () => {
      vi.useFakeTimers({ now: new Date("2026-12-02T10:00:10Z") });
      const fetch = vi.fn((_url: string, init: RequestInit) =>
        hangUntilAbort(init),
      );
      const issuer = createIssuer({ apiKey: "key-1", baseUrl: BASE, fetch });
      const waiting = issuer.wait(pending, {
        intervalMs: 1000,
        timeoutMs: 2500,
      });
      await vi.advanceTimersByTimeAsync(2500);
      expect(await waiting).toEqual({ status: "stalled" });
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

    it("throws the last transient error when no check answered by the deadline", async () => {
      vi.useFakeTimers({ now: new Date("2026-12-02T10:00:10Z") });
      const { issuer, calls } = api(errorAnswer(502, "BAD_GATEWAY"));
      const waiting = issuer
        .wait(pending, { intervalMs: 1000, timeoutMs: 2500 })
        .catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(10000);
      expect(await waiting).toBeInstanceOf(IssuerApiError);
      expect(calls).toHaveLength(4);
    });

    it("stalls when a check answered pending and later checks failed", async () => {
      vi.useFakeTimers({ now: new Date("2026-12-02T10:00:10Z") });
      const { issuer } = api(activityPage([]), errorAnswer(502, "BAD_GATEWAY"));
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

/** Answers each request after `ms`, as a network round trip does. Rejects with the signal's reason when it aborts. */
function lateApi(ms: number, ...answers: Answer[]) {
  let count = 0;
  const fetch = vi.fn((_url: string, init: RequestInit) => {
    const answer = answers[Math.min(count++, answers.length - 1)] ?? {
      body: {},
    };
    return new Promise<Response>((resolve, reject) => {
      const timer = setTimeout(
        () =>
          resolve(
            new Response(JSON.stringify(answer.body), {
              status: answer.status ?? 200,
              headers: { "Content-Type": "application/json" },
            }),
          ),
        ms,
      );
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

/** A request that never answers. Like fetch, it rejects with the signal's reason once the signal aborts. */
function hangUntilAbort(init: RequestInit): Promise<never> {
  const signal = init.signal;
  if (signal?.aborted) return Promise.reject(signal.reason);
  return new Promise((_, reject) => {
    signal?.addEventListener("abort", () => reject(signal.reason));
  });
}

describe("accounts.getOrCreate: answers it cannot read", () => {
  it("returns unknown with the pending record when the create answer is unreadable", async () => {
    const { issuer } = api(
      { body: { data: { accounts: [] } } },
      { body: { data: { alias: "ana", available: true } } },
      { body: "not an object", headers: { Date: DATE } },
    );
    expect(await issuer.accounts.getOrCreate(ACCOUNT)).toMatchObject({
      status: "unknown",
      pending: { kind: "account_create", address: "addr_test1q", alias: "ana" },
    });
  });

  it("takes since from the local clock when a create fails with no answer", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-02T10:00:10Z") });
    const { issuer } = api(
      { body: { data: { accounts: [] } } },
      { body: { data: { available: true } } },
      { body: {}, network: true },
    );
    expect(await issuer.accounts.getOrCreate(ACCOUNT)).toStrictEqual({
      status: "unknown",
      pending: {
        v: 1,
        kind: "account_create",
        address: "addr_test1q",
        alias: "ana",
        since: "2026-12-02T10:00:10.000Z",
      },
    });
  });

  it("still throws for 503", async () => {
    const { issuer } = api(
      { body: { data: { accounts: [] } } },
      { body: { data: { available: true } } },
      errorAnswer(503, "SERVICE_UNAVAILABLE"),
    );
    await expect(issuer.accounts.getOrCreate(ACCOUNT)).rejects.toBeInstanceOf(
      IssuerApiError,
    );
  });
});

describe("accounts.getOrCreate: availability answers", () => {
  it.each([
    { name: "a string", body: { data: { alias: "ana", available: "yes" } } },
    { name: "no available field", body: { data: { alias: "ana" } } },
    { name: "no data envelope", body: {} },
  ])("throws IssuerResponseError when available is $name", async ({ body }) => {
    const { issuer, calls } = api(
      { body: { data: { accounts: [] } } },
      { body, headers: { "X-Request-Id": "req-5" } },
    );
    const error = await issuer.accounts
      .getOrCreate(ACCOUNT)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(IssuerResponseError);
    expect(error).toMatchObject({ status: 200, requestId: "req-5" });
    expect(calls).toHaveLength(2);
  });
});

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
  ])("throws a TypeError before any read for $name", async ({ options }) => {
    const { issuer, calls } = api(activityPage([]));
    await expect(issuer.wait(pending, options)).rejects.toThrow(TypeError);
    expect(calls).toHaveLength(0);
  });
});
