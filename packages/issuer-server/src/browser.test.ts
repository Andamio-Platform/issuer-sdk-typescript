import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

describe("the browser export", () => {
  it("throws when loaded", async () => {
    await expect(import("./browser.js")).rejects.toThrow(
      "@andamio/issuer-server runs on a server only",
    );
  });

  it("is what the package resolves to under the browser condition", () => {
    const pkg = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    ) as {
      exports: { ".": Record<string, string> };
      sideEffects: string[];
    };
    const conditions = Object.entries(pkg.exports["."]);
    // Conditions match in order: `browser` must come before `default`.
    expect(conditions.map(([name]) => name)).toEqual([
      "types",
      "browser",
      "default",
    ]);
    expect(pkg.exports["."].browser).toBe("./dist/browser.js");
    // Its throw is a side effect: a bundler must not drop the module.
    expect(pkg.sideEffects).toEqual(["./dist/browser.js"]);
  });
});
