import { afterEach, describe, expect, it, vi } from "vitest";

import { createIssuer } from "./client.js";
import { IssuerApiError, IssuerResponseError } from "./errors.js";
import {
  api,
  BASE,
  errorAnswer,
  hangUntilAbort,
  sent,
} from "./test/mock-api.js";

const API = `${BASE}/issuer/v1`;
const DATE = "Wed, 02 Dec 2026 10:00:00 GMT";
const ACCOUNT = { alias: "ana", address: "addr_test1q" };

afterEach(() => {
  vi.useRealTimers();
});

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
      accounts: ["ana", "bo"],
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
      accounts: ["ana", "bo"],
    });
  });

  it("returns exists with every listed alias when the address holds one account", async () => {
    const { issuer } = api({ body: { data: { accounts: ["ana"] } } });
    expect(await issuer.accounts.getOrCreate(ACCOUNT)).toEqual({
      status: "exists",
      alias: "ana",
      accounts: ["ana"],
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
      { body: { data: { accounts: ["bo", "ana"] } } },
    );
    expect(await issuer.accounts.getOrCreate(ACCOUNT)).toEqual({
      status: "exists",
      alias: "ana",
      accounts: ["bo", "ana"],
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
    { name: "500 INTERNAL_ERROR", answer: errorAnswer(500, "INTERNAL_ERROR") },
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
      accounts: ["ana"],
    });
    expect(calls).toHaveLength(4);
  });

  it.each([500, 502, 503, 504])(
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
    { code: "SERVICE_UNAVAILABLE", status: 503 },
    { code: "BAD_GATEWAY", status: 502 },
    { code: "NOT_FOUND", status: 404 },
    { code: "GONE", status: 410 },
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
    expect(second).toEqual({
      status: "exists",
      alias: "ana",
      accounts: ["ana"],
    });
    expect(calls).toHaveLength(4);
  });
});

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
