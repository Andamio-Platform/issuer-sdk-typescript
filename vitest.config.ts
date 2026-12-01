import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Until the first package tests land.
    passWithNoTests: true,
    projects: [
      {
        test: {
          name: "issuer-server",
          root: "packages/issuer-server",
          environment: "node",
        },
      },
      {
        test: {
          name: "issuer-browser",
          root: "packages/issuer-browser",
          environment: "jsdom",
        },
      },
    ],
  },
});
