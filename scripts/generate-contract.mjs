// Generates the contract types of @andamio/issuer-server from
// contract/issuer_swagger.json. Run with `npm run generate`; CI runs it too
// and fails when the committed file differs.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "packages/issuer-server/src/generated");
const outFile = "contract.ts";

execFileSync(
  join(root, "node_modules/.bin/swagger-typescript-api"),
  [
    "generate",
    "--path",
    join(root, "contract/issuer_swagger.json"),
    "--output",
    outDir,
    "--name",
    outFile,
    // Types only: the client is hand-written.
    "--no-client",
    // One named type per operation for its parameters, request body,
    // response body and error body.
    "--extract-request-params",
    "--extract-request-body",
    "--extract-response-body",
    "--extract-response-error",
    "--silent",
  ],
  { stdio: "inherit" },
);

// The generator marks its output `// @ts-nocheck`, which would turn a broken
// type reference into a silent `any`. The file is type-checked like the rest.
const path = join(outDir, outFile);
const source = readFileSync(path, "utf8");
const checked = source.replace(/^\/\/ @ts-nocheck\n/m, "");
if (checked === source) {
  throw new Error(`${outFile}: expected a "// @ts-nocheck" line to remove`);
}
writeFileSync(path, checked);
