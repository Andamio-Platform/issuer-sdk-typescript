import { describe, expect, it } from "vitest";

import { bundledPaths, findings } from "./audit-check.mjs";

const metafile = (...inputs) => ({
  inputs: Object.fromEntries(inputs.map((i) => [i, {}])),
});

describe("bundledPaths", () => {
  it("maps each bundled file to its package's install path", () => {
    const paths = bundledPaths(
      metafile(
        "node_modules/safe-buffer/index.js",
        "node_modules/@meshsdk/wallet/dist/index.js",
        "node_modules/@meshsdk/wallet/dist/other.js",
        "node_modules/@cardano-sdk/core/node_modules/@cardano-sdk/util/dist/esm/equals.js",
        "node_modules/@cardano-sdk/core/node_modules/isarray/index.js",
        "packages/issuer-browser/build/stubs/libsodium.js",
        "packages/issuer-browser/src/index.ts",
      ),
    );

    expect([...paths].sort()).toEqual([
      "node_modules/@cardano-sdk/core/node_modules/@cardano-sdk/util",
      "node_modules/@cardano-sdk/core/node_modules/isarray",
      "node_modules/@meshsdk/wallet",
      "node_modules/safe-buffer",
    ]);
  });

  it("matches the install paths npm audit reports, nested ones included", () => {
    const audit = {
      vulnerabilities: {
        "@cardano-sdk/util": {
          via: [
            {
              severity: "high",
              title: "t",
              url: "https://github.com/advisories/GHSA-aaaa-bbbb-cccc",
            },
          ],
          nodes: [
            "node_modules/@cardano-sdk/util",
            "node_modules/@cardano-sdk/core/node_modules/@cardano-sdk/util",
          ],
        },
      },
    };
    const inBundle = bundledPaths(
      metafile(
        "node_modules/@cardano-sdk/core/node_modules/@cardano-sdk/util/dist/esm/equals.js",
      ),
    );

    expect(
      findings(audit)
        .filter((f) => inBundle.has(f.path))
        .map((f) => f.path),
    ).toEqual([
      "node_modules/@cardano-sdk/core/node_modules/@cardano-sdk/util",
    ]);
  });
});
