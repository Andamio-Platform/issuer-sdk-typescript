import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";

import { createIssuer, type Issuer } from "./client.js";
import { IssuerApiError, IssuerResponseError } from "./errors.js";
import type { CredentialIssuanceItem } from "./generated/contract.js";
import { call, operations } from "./operations.js";
import type { Pending } from "./pending.js";
import { createTransport, type FetchLike } from "./request.js";

const BASE = "https://gateway.example";
const API = `${BASE}/issuer/v1`;
const DATE = "Wed, 02 Dec 2026 10:00:00 GMT";

type Answer = {
  status?: number;
  body: unknown;
  headers?: Record<string, string>;
  /** Fails the request at the network: no answer at all. */
  network?: boolean;
};

/** A mocked API: answers each request with the next answer, the last one repeating. */
function api(...answers: Answer[]) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch: FetchLike = vi.fn((url: string, init: RequestInit) => {
    calls.push({ url, init });
    // Like fetch: an aborted call rejects with the signal's reason.
    if (init.signal?.aborted) return Promise.reject(init.signal.reason);
    const answer = answers[Math.min(calls.length, answers.length) - 1] ?? {
      body: {},
    };
    if (answer.network) return Promise.reject(new TypeError("fetch failed"));
    return Promise.resolve(
      new Response(JSON.stringify(answer.body), {
        status: answer.status ?? 200,
        headers: { "Content-Type": "application/json", ...answer.headers },
      }),
    );
  });
  const options = { apiKey: "key-1", baseUrl: BASE, fetch };
  return {
    issuer: createIssuer(options),
    transport: createTransport(options),
    calls,
  };
}

function sent(call: { url: string; init: RequestInit } | undefined) {
  return {
    method: call?.init.method,
    url: call?.url,
    body:
      typeof call?.init.body === "string"
        ? (JSON.parse(call.init.body) as unknown)
        : undefined,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

type OperationId = keyof typeof operations;

interface Case {
  run: (issuer: Issuer) => Promise<unknown>;
  method: "GET" | "POST";
  url: string;
  body?: unknown;
}

// One case per operation with a public method.
const cases: Partial<Record<OperationId, Case>> = {
  "issuer-v1-config-get": {
    run: (i) => i.config(),
    method: "GET",
    url: "/config",
  },
  "issuer-v1-quota": { run: (i) => i.quota(), method: "GET", url: "/quota" },
  "issuer-v1-list-courses": {
    run: (i) => i.courses.list({ page: 2, limit: 10 }),
    method: "GET",
    url: "/courses?page=2&limit=10",
  },
  "issuer-v1-get-course": {
    run: (i) => i.courses.get({ course_id: "c 1" }),
    method: "GET",
    url: "/courses/c%201",
  },
  "issuer-v1-list-course-learners": {
    run: (i) => i.courses.learners({ course_id: "c1", page: 1, limit: 5 }),
    method: "GET",
    url: "/courses/c1/learners?page=1&limit=5",
  },
  "issuer-v1-list-course-teachers": {
    run: (i) => i.courses.teachers({ course_id: "c1" }),
    method: "GET",
    url: "/courses/c1/teachers",
  },
  "issuer-v1-list-course-teacher-stats": {
    run: (i) => i.courses.teacherStats({ course_id: "c1", limit: 3 }),
    method: "GET",
    url: "/courses/c1/stats/teachers?limit=3",
  },
  "issuer-v1-list-course-credential-issuances": {
    run: (i) => i.courses.issuances({ course_id: "c1", claimed: false }),
    method: "GET",
    url: "/courses/c1/credentials/issuances?claimed=false",
  },
  "issuer-v1-accounts-get": {
    run: (i) => i.addresses.accounts({ address: "addr_test1q" }),
    method: "GET",
    url: "/addresses/addr_test1q/accounts",
  },
  "issuer-v1-check-alias-availability": {
    run: (i) => i.accounts.availability({ alias: "ana" }),
    method: "GET",
    url: "/accounts/ana/availability",
  },
  "issuer-v1-list-account-courses": {
    run: (i) => i.accounts.courses({ alias: "ana", relationship: "owned" }),
    method: "GET",
    url: "/accounts/ana/courses?relationship=owned",
  },
  "issuer-v1-list-account-credentials": {
    run: (i) => i.accounts.credentials({ alias: "ana", page: 3 }),
    method: "GET",
    url: "/accounts/ana/credentials?page=3",
  },
  "issuer-v1-list-account-submissions": {
    run: (i) => i.accounts.submissions({ alias: "ana", status: "pending" }),
    method: "GET",
    url: "/accounts/ana/submissions?status=pending",
  },
  "issuer-v1-list-account-reviews": {
    run: (i) =>
      i.accounts.reviews({ alias: "ana", status: "pending", course_id: "c1" }),
    method: "GET",
    url: "/accounts/ana/reviews?status=pending&course_id=c1",
  },
  "issuer-v1-list-account-activity": {
    run: (i) =>
      i.accounts.activity({
        alias: "ana",
        role: "learner",
        course_id: "c1",
        cursor: "x",
        limit: 20,
      }),
    method: "GET",
    url: "/accounts/ana/activity?role=learner&course_id=c1&cursor=x&limit=20",
  },
  "issuer-v1-courses-create": {
    run: (i) => i.build.createCourse({ alias: "ana", teachers: ["bo"] }),
    method: "POST",
    url: "/courses/create",
    body: { alias: "ana", teachers: ["bo"] },
  },
  "issuer-v1-courses-teachers": {
    run: (i) =>
      i.build.manageTeachers({
        course_id: "c1",
        alias: "ana",
        teachers_to_add: ["bo"],
      }),
    method: "POST",
    url: "/courses/c1/teachers",
    body: { alias: "ana", teachers_to_add: ["bo"] },
  },
  "issuer-v1-credentials-create": {
    run: (i) =>
      i.build.createCredentials({
        course_id: "c1",
        alias: "ana",
        credentials_to_add: [{ slts: ["s1"] }],
      }),
    method: "POST",
    url: "/courses/c1/credentials/create",
    body: { alias: "ana", credentials_to_add: [{ slts: ["s1"] }] },
  },
  "issuer-v1-credentials-remove": {
    run: (i) =>
      i.build.removeCredentials({
        course_id: "c1",
        alias: "ana",
        credentials_to_remove: ["h1"],
      }),
    method: "POST",
    url: "/courses/c1/credentials/remove",
    body: { alias: "ana", credentials_to_remove: ["h1"] },
  },
  "issuer-v1-evidence-submit": {
    run: (i) =>
      i.build.submitEvidence({
        course_id: "c1",
        credential_hash: "h1",
        alias: "ana",
        evidence_info: "e",
      }),
    method: "POST",
    url: "/courses/c1/credentials/h1/evidence/submit",
    body: { alias: "ana", evidence_info: "e" },
  },
  "issuer-v1-evidence-update": {
    run: (i) =>
      i.build.updateEvidence({
        course_id: "c1",
        credential_hash: "h1",
        alias: "ana",
        evidence_info: "e2",
      }),
    method: "POST",
    url: "/courses/c1/credentials/h1/evidence/update",
    body: { alias: "ana", evidence_info: "e2" },
  },
  "issuer-v1-evidence-approve": {
    run: (i) =>
      i.build.approveEvidence({
        course_id: "c1",
        alias: "ana",
        approvals: ["lu"],
      }),
    method: "POST",
    url: "/courses/c1/credentials/evidence/approve",
    body: { alias: "ana", approvals: ["lu"] },
  },
  "issuer-v1-credentials-claim": {
    run: (i) => i.build.claimCredentials({ course_id: "c1", alias: "ana" }),
    method: "POST",
    url: "/courses/c1/credentials/claim",
    body: { alias: "ana" },
  },
};

// Operations whose public method is a flow: account create is reached through
// `accounts.getOrCreate` (several calls, a status instead of the body), and
// submit through `submit` (a status instead of the body). Both are tested
// below, the first through `call`.
const flowOperations: OperationId[] = [
  "issuer-v1-accounts-create",
  "issuer-v1-submit",
];

describe("createIssuer", () => {
  it("has a method for every contract operation but those the flows wrap", () => {
    expect([...Object.keys(cases), ...flowOperations].sort()).toEqual(
      Object.keys(operations).sort(),
    );
  });

  it.each(Object.entries(cases))(
    "%s: sends the request and returns the body",
    async (_, c) => {
      const answer = {
        unsigned_tx: "84a4",
        course_id: "c1",
        data: [],
        credential_hashes: [],
      };
      const { issuer, calls } = api({ body: answer });
      const result = await c.run(issuer);
      expect(sent(calls[0])).toEqual({
        method: c.method,
        url: API + c.url,
        body: c.body,
      });
      expect(new Headers(calls[0]?.init.headers).get("X-API-Key")).toBe(
        "key-1",
      );
      expect(result).toMatchObject(answer);
    },
  );

  it.each([
    {
      id: "issuer-v1-accounts-create" as const,
      input: { alias: "ana", receiver_address: "addr_test1q" },
      url: "/accounts/create",
      body: { alias: "ana", receiver_address: "addr_test1q" },
    },
    {
      id: "issuer-v1-submit" as const,
      input: { tx: "84a5" },
      url: "/submit",
      body: { tx: "84a5" },
    },
  ])(
    "$id: sends the request through call",
    async ({ id, input, url, body }) => {
      const { transport, calls } = api({ body: { tx_hash: "ab" } });
      const response = await call(transport, operations[id], input as never);
      expect(sent(calls[0])).toEqual({ method: "POST", url: API + url, body });
      expect(response.body).toEqual({ tx_hash: "ab" });
    },
  );

  it("passes the signal of the last argument", async () => {
    const { issuer, calls } = api({ body: {} });
    const signal = new AbortController().signal;
    await issuer.config({ signal });
    await issuer.courses.get({ course_id: "c1" }, { signal });
    expect(calls.map((c) => c.init.signal)).toEqual([signal, signal]);
  });

  it("types each method's input with the API's own field names", () => {
    // Never called: the compiler checks these lines.
    void ((i: Issuer) => [
      // @ts-expect-error an input field the contract does not name
      i.courses.learners({ course_id: "c1", courseId: "c1" }),
      // @ts-expect-error a required input left out
      i.courses.get(),
      // @ts-expect-error a closed query enum
      i.accounts.courses({ alias: "ana", relationship: "other" }),
    ]);
    expectTypeOf<Parameters<Issuer["courses"]["learners"]>[0]>().toEqualTypeOf<{
      course_id: string;
      page?: number;
      limit?: number;
    }>();
    expectTypeOf<
      Parameters<Issuer["build"]["submitEvidence"]>[0]
    >().toEqualTypeOf<{
      course_id: string;
      credential_hash: string;
      alias: string;
      evidence_info: string;
    }>();
  });
});

describe("all()", () => {
  const page = (n: number, items: string[], total: number) => ({
    body: {
      data: items.map((alias) => ({ alias })),
      meta: { pagination: { page: n, page_size: 2, total } },
    },
  });

  it("yields every item, page by page, until the last page", async () => {
    const { issuer, calls } = api(page(1, ["a", "b"], 3), page(2, ["c"], 3));
    const seen: unknown[] = [];
    for await (const learner of issuer.courses.learners.all({
      course_id: "c1",
      limit: 2,
    })) {
      seen.push(learner);
    }
    expect(seen).toEqual([{ alias: "a" }, { alias: "b" }, { alias: "c" }]);
    expect(calls.map((c) => c.url)).toEqual([
      `${API}/courses/c1/learners?page=1&limit=2`,
      `${API}/courses/c1/learners?page=2&limit=2`,
    ]);
  });

  it("stops at an empty page when the answer has no pagination", async () => {
    const { issuer, calls } = api(
      { body: { data: [{ course_id: "c1" }] } },
      { body: { data: [] } },
    );
    const seen: unknown[] = [];
    for await (const course of issuer.courses.list.all()) seen.push(course);
    expect(seen).toEqual([{ course_id: "c1" }]);
    expect(calls).toHaveLength(2);
  });

  it("fetches no page before the first item is asked for, and none after the caller stops", async () => {
    const { issuer, calls } = api(page(1, ["a", "b"], 10));
    const items = issuer.accounts.credentials.all({ alias: "ana" });
    expect(calls).toHaveLength(0);
    await items.next();
    expect(calls).toHaveLength(1);
    await items.return();
    expect(calls).toHaveLength(1);
  });

  it("stops when the last page is exactly full", async () => {
    const { issuer, calls } = api(
      page(1, ["a", "b"], 4),
      page(2, ["c", "d"], 4),
    );
    const seen: unknown[] = [];
    for await (const learner of issuer.courses.learners.all({
      course_id: "c1",
      limit: 2,
    })) {
      seen.push(learner);
    }
    expect(seen).toHaveLength(4);
    expect(calls).toHaveLength(2);
  });

  it("follows the page size the answer names, not the limit asked for", async () => {
    const { issuer, calls } = api(page(1, ["a", "b"], 3), page(2, ["c"], 3));
    const seen: unknown[] = [];
    for await (const learner of issuer.courses.learners.all({
      course_id: "c1",
      limit: 500,
    })) {
      seen.push(learner);
    }
    expect(seen).toHaveLength(3);
    expect(calls).toHaveLength(2);
  });

  it("passes the options to every page request", async () => {
    const { issuer, calls } = api(page(1, ["a", "b"], 3), page(2, ["c"], 3));
    const signal = new AbortController().signal;
    for await (const learner of issuer.courses.learners.all(
      { course_id: "c1" },
      { signal },
    )) {
      void learner;
    }
    expect(calls.map((c) => c.init.signal)).toEqual([signal, signal]);
  });

  it("types the items as the list's item type", () => {
    expectTypeOf<
      ReturnType<Issuer["courses"]["issuances"]["all"]>
    >().toEqualTypeOf<
      AsyncGenerator<CredentialIssuanceItem, void, undefined>
    >();
  });
});

describe("builds", () => {
  const answer = {
    unsigned_tx: "84a4",
    course_id: "c9",
    credential_hashes: ["h7", "h8"],
  };

  it.each([
    {
      name: "createCourse",
      run: (i: Issuer) => i.build.createCourse({ alias: "ana", teachers: [] }),
      pending: { kind: "course_create", course_id: "c9" },
    },
    {
      name: "manageTeachers",
      run: (i: Issuer) =>
        i.build.manageTeachers({ course_id: "c1", alias: "ana" }),
      pending: { kind: "course_teachers_update", course_id: "c1" },
    },
    {
      name: "createCredentials",
      run: (i: Issuer) =>
        i.build.createCredentials({
          course_id: "c1",
          alias: "ana",
          credentials_to_add: [{}, {}],
        }),
      pending: {
        kind: "credential_create",
        course_id: "c1",
        credential_hashes: ["h7", "h8"],
      },
    },
    {
      name: "removeCredentials",
      run: (i: Issuer) =>
        i.build.removeCredentials({
          course_id: "c1",
          alias: "ana",
          credentials_to_remove: ["h1"],
        }),
      pending: {
        kind: "credential_remove",
        course_id: "c1",
        credential_hashes: ["h1"],
      },
    },
    {
      name: "submitEvidence",
      run: (i: Issuer) =>
        i.build.submitEvidence({
          course_id: "c1",
          credential_hash: "h1",
          alias: "ana",
          evidence_info: "e",
        }),
      pending: {
        kind: "evidence_submit",
        course_id: "c1",
        credential_hashes: ["h1"],
      },
    },
    {
      name: "updateEvidence",
      run: (i: Issuer) =>
        i.build.updateEvidence({
          course_id: "c1",
          credential_hash: "h1",
          alias: "ana",
          evidence_info: "e",
        }),
      pending: {
        kind: "evidence_submit",
        course_id: "c1",
        credential_hashes: ["h1"],
      },
    },
    {
      name: "approveEvidence",
      run: (i: Issuer) =>
        i.build.approveEvidence({
          course_id: "c1",
          alias: "ana",
          approvals: ["lu", "mo"],
        }),
      pending: {
        kind: "evidence_approve",
        course_id: "c1",
        learners: ["lu", "mo"],
      },
    },
    {
      name: "claimCredentials",
      run: (i: Issuer) =>
        i.build.claimCredentials({ course_id: "c1", alias: "ana" }),
      pending: { kind: "credential_claim", course_id: "c1" },
    },
  ])(
    "$name: returns the body plus its pending record",
    async ({ run, pending }) => {
      const { issuer } = api({ body: answer, headers: { Date: DATE } });
      expect(await run(issuer)).toEqual({
        ...answer,
        pending: {
          v: 1,
          ...pending,
          alias: "ana",
          since: "2026-12-02T10:00:00.000Z",
        },
      });
    },
  );

  it("takes since from the local clock when the answer has no Date header", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-02T11:30:00.000Z") });
    const { issuer } = api({ body: answer });
    const build = await issuer.build.claimCredentials({
      course_id: "c1",
      alias: "ana",
    });
    expect(build.pending.since).toBe("2026-12-02T11:30:00.000Z");
  });

  it("copies the arrays it takes from the input", async () => {
    const approvals = ["lu"];
    const { issuer } = api({ body: answer });
    const build = await issuer.build.approveEvidence({
      course_id: "c1",
      alias: "ana",
      approvals,
    });
    approvals.push("mo");
    expect(build.pending).toMatchObject({ learners: ["lu"] });
  });

  it("describes the request sent, when the caller changes the input during the call", async () => {
    const { issuer, calls } = api({ body: { unsigned_tx: "84a4" } });
    const input = {
      course_id: "c1",
      alias: "ana",
      credentials_to_remove: ["ab12"],
    };
    const pending = issuer.build.removeCredentials(input);
    input.course_id = "c2";
    input.alias = "mo";
    input.credentials_to_remove.push("cd34");
    const build = await pending;
    expect(calls[0]?.url).toContain("/courses/c1/");
    expect(build.pending).toMatchObject({
      course_id: "c1",
      alias: "ana",
      credential_hashes: ["ab12"],
    });
  });

  it("writes credential hashes in lowercase, as the chain does", async () => {
    const { issuer } = api({
      body: { unsigned_tx: "84a4", credential_hashes: ["AB12"] },
    });
    const created = await issuer.build.createCredentials({
      course_id: "c1",
      alias: "ana",
      credentials_to_add: [{}],
    });
    const removed = await issuer.build.removeCredentials({
      course_id: "c1",
      alias: "ana",
      credentials_to_remove: ["CD34"],
    });
    const submitted = await issuer.build.submitEvidence({
      course_id: "c1",
      credential_hash: "EF56",
      alias: "ana",
      evidence_info: "e",
    });
    expect(created.pending).toMatchObject({ credential_hashes: ["ab12"] });
    expect(removed.pending).toMatchObject({ credential_hashes: ["cd34"] });
    expect(submitted.pending).toMatchObject({ credential_hashes: ["ef56"] });
  });

  it.each([
    { name: "no credential_hashes", body: { unsigned_tx: "84a4" } },
    {
      name: "credential_hashes that is not an array",
      body: { unsigned_tx: "84a4", credential_hashes: "h1" },
    },
  ])(
    "throws IssuerResponseError when a credential create answer has $name",
    async ({ body }) => {
      const { issuer } = api({ body, headers: { "X-Request-Id": "req-7" } });
      const error = await issuer.build
        .createCredentials({
          course_id: "c1",
          alias: "ana",
          credentials_to_add: [{}],
        })
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(IssuerResponseError);
      expect(error).toMatchObject({ status: 200, requestId: "req-7" });
    },
  );

  it.each([
    { name: "no course_id", body: { unsigned_tx: "84a4" } },
    {
      name: "an empty course_id",
      body: { unsigned_tx: "84a4", course_id: "" },
    },
  ])(
    "throws IssuerResponseError when a course create answer has $name",
    async ({ body }) => {
      const { issuer } = api({ body, headers: { "X-Request-Id": "req-9" } });
      const error = await issuer.build
        .createCourse({ alias: "ana", teachers: [] })
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(IssuerResponseError);
      expect(error).toMatchObject({ status: 200, requestId: "req-9" });
    },
  );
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
    { name: "503 without a code", answer: { status: 503, body: {} } },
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
      expect(await issuer.check(pending)).toBe("landed");
      expect(calls[0]?.url).toBe(`${API}/addresses/addr_test1q/accounts`);
    });

    it("is pending while the address does not list the alias", async () => {
      const { issuer } = api({ body: { data: { accounts: [] } } });
      expect(await issuer.check(pending)).toBe("pending");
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
      ).toBe("pending");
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
      ).toBe("pending");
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
      ).toBe("landed");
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
      expect(await landed.issuer.check(pending)).toBe("landed");
      const otherHash = api(
        activityPage([
          item({ kind: "credential_create", credential_hash: "h2" }),
        ]),
      );
      expect(await otherHash.issuer.check(pending)).toBe("pending");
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
      expect(await issuer.check({ ...base, kind: "course_create" })).toBe(
        "pending",
      );
    });

    it("accepts a row at exactly since", async () => {
      const { issuer } = api(
        activityPage([
          item({ kind: "course_create", timestamp: "2026-12-02T10:00:00Z" }),
        ]),
      );
      expect(await issuer.check({ ...base, kind: "course_create" })).toBe(
        "landed",
      );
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
      expect(await landed.issuer.check(pending)).toBe("landed");
      const other = api(
        activityPage([
          item({
            kind: "evidence_approve",
            submission_author: "bo",
            decision: "accept",
          }),
        ]),
      );
      expect(await other.issuer.check(pending)).toBe("pending");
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
      expect(await issuer.check(pending)).toBe("pending");
    });

    it("ignores a write another actor made, with the same kind and time", async () => {
      const { issuer } = api(
        activityPage([item({ kind: "course_create", actor: "bo" })]),
      );
      expect(await issuer.check({ ...base, kind: "course_create" })).toBe(
        "pending",
      );
    });

    it("ignores a row whose timestamp does not parse", async () => {
      const { issuer } = api(
        activityPage([
          item({ kind: "course_create", timestamp: "not-a-date" }),
        ]),
      );
      expect(await issuer.check({ ...base, kind: "course_create" })).toBe(
        "pending",
      );
    });

    it("stops paging when the last row's timestamp does not parse", async () => {
      const { issuer, calls } = api(
        activityPage(
          [item({ kind: "enrollment", timestamp: "not-a-date" })],
          "n2",
        ),
        activityPage([item({ kind: "course_create" })]),
      );
      expect(await issuer.check({ ...base, kind: "course_create" })).toBe(
        "pending",
      );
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
      expect(await issuer.check({ ...base, kind: "course_create" })).toBe(
        "landed",
      );
    });

    it("pages with the cursor until it finds the write", async () => {
      const { issuer, calls } = api(
        activityPage([item({ kind: "enrollment" })], "n2"),
        activityPage([item({ kind: "course_create" })]),
      );
      expect(await issuer.check({ ...base, kind: "course_create" })).toBe(
        "landed",
      );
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
      expect(await issuer.check({ ...base, kind: "course_create" })).toBe(
        "pending",
      );
      expect(calls).toHaveLength(1);
    });

    it("is pending when the feed ends without the write", async () => {
      const { issuer, calls } = api(activityPage([]));
      expect(await issuer.check({ ...base, kind: "course_create" })).toBe(
        "pending",
      );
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
      expect(await issuer.wait(pending)).toBe("landed");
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
      expect(await waiting).toBe("landed");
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
      expect(await waiting).toBe("stalled");
    });

    it("checks three times before 2500 ms, then four times and stalls at it", async () => {
      vi.useFakeTimers({ now: new Date("2026-12-02T10:00:10Z") });
      const { issuer, calls } = api(activityPage([]));
      const waiting = issuer.wait(pending, {
        intervalMs: 1000,
        timeoutMs: 2500,
      });
      await vi.advanceTimersByTimeAsync(2499);
      expect(calls).toHaveLength(3);
      await vi.advanceTimersByTimeAsync(1);
      expect(await waiting).toBe("stalled");
      expect(calls).toHaveLength(4);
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
      expect(await waiting).toBe("stalled");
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
      expect(await waiting).toBe("stalled");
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

    it("propagates a check error rather than polling on", async () => {
      vi.useFakeTimers({ now: new Date("2026-12-02T10:00:10Z") });
      const { issuer, calls } = api(errorAnswer(500, "INTERNAL_ERROR"));
      await expect(issuer.wait(pending)).rejects.toBeInstanceOf(IssuerApiError);
      expect(calls).toHaveLength(1);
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
