// Generates the contract types of @andamio/issuer-server from
// contract/issuer_swagger.json. Run with `npm run generate`; CI runs it too
// and fails when the output differs from the committed files.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { generateApi } from "swagger-typescript-api";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "packages/issuer-server/src/generated");
const outFile = "contract.ts";

await generateApi({
  input: join(root, "contract/issuer_swagger.json"),
  output: outDir,
  fileName: outFile,
  // Types only: the client is hand-written.
  generateClient: false,
  // One namespace per operation: RequestParams (path), RequestQuery,
  // RequestBody and ResponseBody.
  generateRouteTypes: true,
  extractRequestBody: true,
  extractResponseBody: true,
  silent: true,
  // A named enum definition renders as a union, never a TS enum: the hook
  // below would make an invalid enum member.
  enumStyle: "union",
  hooks: {
    // A response enum stays open, `"a" | "b" | (string & {})`: the API can add
    // a value in a minor release, and an integrator's exhaustive switch must
    // not break on it. Swagger 2 parameters carry `in`, so parameter enums
    // stay closed. Every other enum is widened: a request-body enum would be
    // too, and the contract has none yet.
    onParseSchema(original, parsed) {
      if (original?.enum && !original.in && parsed.schemaType === "enum") {
        parsed.content.push({
          key: "Other",
          type: "string",
          value: "(string & {})",
        });
      }
      return parsed;
    },
  },
});

// The generator marks its output `// @ts-nocheck`, which would turn a broken
// type reference into a silent `any`. The file is type-checked like the rest.
const path = join(outDir, outFile);
const source = readFileSync(path, "utf8");
const checked = source.replace(/^\/\/ @ts-nocheck\n/m, "");
if (checked === source) {
  throw new Error(`${outFile}: expected a "// @ts-nocheck" line to remove`);
}
writeFileSync(path, checked);
