import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/dist/",
      "**/node_modules/",
      "coverage/",
      "packages/issuer-server/src/generated/",
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    rules: {
      "no-empty": ["error", { allowEmptyCatch: false }],
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
      ],
    },
  },
  // Node: the server package, the CI scripts and the tool configs.
  {
    files: ["packages/issuer-server/**", "scripts/**", "*.{js,ts}"],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["packages/issuer-browser/**"],
    languageOptions: { globals: globals.browser },
  },
  // The manual test: a page in the browser, served by a Node script.
  {
    files: ["manual-test/src/**"],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ["manual-test/server.mjs"],
    languageOptions: { globals: globals.node },
  },
);
