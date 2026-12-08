import { createRequire } from "node:module";

import { defineConfig } from "vitest/config";

// The ESM build of libsodium-wrappers-sumo 0.7.16 imports a file it does not ship.
// Tests load the CommonJS build of the same version instead. This is test-only.
const libsodiumCjs = createRequire(import.meta.url).resolve(
  "libsodium-wrappers-sumo",
);
const libsodiumAlias = { alias: { "libsodium-wrappers-sumo": libsodiumCjs } };
const inlineSdk = {
  server: { deps: { inline: [/@meshsdk\//, /@cardano-sdk\//, /libsodium/] } },
};

export default defineConfig({
  test: {
    projects: [
      {
        test: { name: "scripts", root: "scripts", environment: "node" },
      },
      {
        test: {
          name: "issuer-server",
          root: "packages/issuer-server",
          environment: "node",
          ...libsodiumAlias,
          ...inlineSdk,
        },
      },
      {
        test: {
          name: "issuer-browser",
          root: "packages/issuer-browser",
          environment: "jsdom",
          setupFiles: ["./src/test/setup.ts"],
          ...libsodiumAlias,
          ...inlineSdk,
        },
      },
    ],
  },
});
