import { readFileSync } from "node:fs";

import { describe, expect, expectTypeOf, it } from "vitest";

import type {
  AccountActivityItem,
  AccountCourseItem,
  Accounts,
} from "./generated/contract.js";
import type { PendingKind } from "./pending.js";

/** The named members of an open enum, without its `string & {}`. */
type Named<T> = T extends string ? (string extends T ? never : T) : never;

// Type-level checks of the enum rule in scripts/generate-contract.mjs.
describe("generated enums", () => {
  it("keeps a parameter enum closed", () => {
    type Relationship = NonNullable<
      Accounts.IssuerV1ListAccountCourses.RequestQuery["relationship"]
    >;
    expectTypeOf<"owned">().toExtend<Relationship>();
    expectTypeOf<"other">().not.toExtend<Relationship>();
  });

  it("leaves a response enum open", () => {
    expectTypeOf<"a_new_kind">().toExtend<
      NonNullable<AccountActivityItem["kind"]>
    >();
    expectTypeOf<"a_new_relationship">().toExtend<
      NonNullable<AccountCourseItem["relationship"]>
    >();
  });
});

describe("the contract's models", () => {
  it("names every activity pending kind among the activity kinds", () => {
    // account_create is waited on through the address's account list, not the
    // activity feed. Not through NonNullable: it folds the named members into
    // `string & {}`.
    expectTypeOf<Exclude<PendingKind, "account_create">>().toExtend<
      Named<AccountActivityItem["kind"]>
    >();
  });

  it("are all exported from the package", () => {
    const read = (file: string) =>
      readFileSync(new URL(file, import.meta.url), "utf8");
    const models = Array.from(
      read("./generated/contract.ts").matchAll(/^export interface (\w+)/gm),
      (m) => String(m[1]),
    );
    const block =
      /export type \{([^}]*)\} from "\.\/generated\/contract\.js"/.exec(
        read("./index.ts"),
      );
    const exported = new Set(block?.[1]?.match(/\w+/g));
    expect(models.length).toBeGreaterThan(0);
    expect(models.filter((name) => !exported.has(name))).toEqual([]);
  });
});
