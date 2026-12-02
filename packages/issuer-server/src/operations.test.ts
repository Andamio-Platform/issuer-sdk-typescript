import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { call, fillPath, operations } from "./operations.js";
import type { ApiRequest, Transport } from "./request.js";

interface SwaggerParameter {
  in: "path" | "query" | "body" | "header";
  name: string;
  schema?: { $ref?: string };
}
interface Swagger {
  paths: Record<
    string,
    Record<string, { operationId: string; parameters?: SwaggerParameter[] }>
  >;
  definitions: Record<string, { properties?: Record<string, unknown> }>;
}

const contract = JSON.parse(
  readFileSync(
    new URL("../../../contract/issuer_swagger.json", import.meta.url),
    "utf8",
  ),
) as Swagger;

const contractOperations = Object.entries(contract.paths).flatMap(
  ([path, methods]) =>
    Object.entries(methods).map(([method, op]) => {
      const params = op.parameters ?? [];
      const named = (where: SwaggerParameter["in"]) =>
        params.filter((p) => p.in === where).map((p) => p.name);
      const ref = params.find((p) => p.in === "body")?.schema?.$ref;
      const definition = ref?.replace("#/definitions/", "");
      return {
        id: op.operationId,
        method: method.toUpperCase(),
        path,
        query: named("query"),
        pathParams: named("path"),
        bodyFields: Object.keys(
          (definition && contract.definitions[definition]?.properties) ?? {},
        ),
      };
    }),
);

describe("operations", () => {
  it("has one entry per contract operation, matching its id, method, path and query", () => {
    const table = Object.entries(operations).map(([key, op]) => ({
      key,
      id: op.id,
      method: op.method,
      path: op.path,
      query: [...op.query],
    }));
    const expected = contractOperations.map(({ id, method, path, query }) => ({
      key: id,
      id,
      method,
      path,
      query,
    }));
    const byId = (a: { id: string }, b: { id: string }) =>
      a.id.localeCompare(b.id);
    expect(table.sort(byId)).toEqual(expected.sort(byId));
  });

  it("finds no operation whose path, query and body fields share a name", () => {
    // The body fields are read from the contract's definitions.
    expect(
      contractOperations.find((op) => op.id === "issuer-v1-evidence-submit")
        ?.bodyFields,
    ).toEqual(["alias", "evidence_info"]);
    for (const op of contractOperations) {
      const names = [...op.pathParams, ...op.query, ...op.bodyFields];
      expect(new Set(names).size, op.id).toBe(names.length);
    }
  });
});

describe("fillPath", () => {
  it("encodes each path parameter", () => {
    expect(
      fillPath("/courses/{course_id}/credentials/{credential_hash}", {
        course_id: "a b/c",
        credential_hash: "h?1",
      }),
    ).toBe("/courses/a%20b%2Fc/credentials/h%3F1");
  });

  it.each(["", ".", "..", "\uD83D", undefined, 7])(
    "rejects the parameter %j, naming it",
    (value) => {
      expect(() => fillPath("/accounts/{alias}", { alias: value })).toThrow(
        expect.objectContaining({
          name: "TypeError",
          message: expect.stringContaining("alias") as unknown,
        }),
      );
    },
  );
});

describe("call", () => {
  function recorder() {
    const requests: ApiRequest[] = [];
    const transport = vi.fn((request: ApiRequest) => {
      requests.push(request);
      return Promise.resolve({ body: {}, status: 200, headers: new Headers() });
    }) as unknown as Transport;
    return { transport, requests };
  }

  it("puts path parameters in the path, query parameters in the query, and no body on a GET", async () => {
    const { transport, requests } = recorder();
    await call(transport, operations["issuer-v1-list-account-reviews"], {
      alias: "ana",
      status: "pending",
      page: 2,
    });
    expect(requests[0]).toEqual({
      method: "GET",
      path: "/accounts/ana/reviews",
      query: {
        status: "pending",
        course_id: undefined,
        page: 2,
        limit: undefined,
      },
      body: undefined,
      signal: undefined,
    });
  });

  it("sends every other field of a POST as the body, and passes the signal", async () => {
    const { transport, requests } = recorder();
    const signal = new AbortController().signal;
    await call(
      transport,
      operations["issuer-v1-evidence-submit"],
      {
        course_id: "c1",
        credential_hash: "h1",
        alias: "ana",
        evidence_info: "e",
      },
      { signal },
    );
    expect(requests[0]).toMatchObject({
      method: "POST",
      path: "/courses/c1/credentials/h1/evidence/submit",
      query: {},
      body: { alias: "ana", evidence_info: "e" },
    });
    expect(requests[0]?.signal).toBe(signal);
  });
});
