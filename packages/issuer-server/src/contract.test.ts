import { describe, expectTypeOf, it } from "vitest";

import type {
  AccountActivityItem,
  AccountCourseItem,
  Accounts,
} from "./generated/contract.js";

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
