import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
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
