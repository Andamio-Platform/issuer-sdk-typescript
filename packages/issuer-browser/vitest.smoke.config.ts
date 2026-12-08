import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

// The test's fixtures (src/test/fixtures.ts) build transactions with cardano-sdk,
// which loads libsodium; they get the same CommonJS alias as the unit tests
// (see the root vitest.config.ts). The bundle under test has no libsodium import.
const libsodiumCjs = createRequire(import.meta.url).resolve(
  "libsodium-wrappers-sumo",
);

// Runs the built bundle (dist/index.js) in a browser-like page. It needs
// `npm run build` first, so it is not part of `npm test`; see check:browser-smoke.
export default defineConfig({
  test: {
    root: fileURLToPath(new URL(".", import.meta.url)),
    include: ["smoke/**/*.smoke.ts"],
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    testTimeout: 120_000,
    alias: { "libsodium-wrappers-sumo": libsodiumCjs },
    server: { deps: { inline: [/@meshsdk\//, /@cardano-sdk\//, /libsodium/] } },
  },
});
