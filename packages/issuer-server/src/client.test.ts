import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";

import type { Issuer } from "./client.js";
import { IssuerResponseError } from "./errors.js";
import type { CredentialIssuanceItem } from "./generated/contract.js";
import { call, operations } from "./operations.js";
import { api, BASE, sent } from "./test/mock-api.js";

const API = `${BASE}/issuer/v1`;
const DATE = "Wed, 02 Dec 2026 10:00:00 GMT";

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

  it.each([
    { name: "no unsigned_tx", body: { course_id: "c1" } },
    {
      name: "an empty unsigned_tx",
      body: { unsigned_tx: "", course_id: "c1" },
    },
    {
      name: "an unsigned_tx that is not a string",
      body: { unsigned_tx: 7, course_id: "c1" },
    },
  ])(
    "throws IssuerResponseError when a build answer has $name",
    async ({ body }) => {
      const { issuer } = api({ body, headers: { "X-Request-Id": "req-10" } });
      const error = await issuer.build
        .createCourse({ alias: "ana", teachers: [] })
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(IssuerResponseError);
      expect(error).toMatchObject({ status: 200, requestId: "req-10" });
    },
  );
});
