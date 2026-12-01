// Fails when @andamio/issuer-browser depends on or imports
// @andamio/issuer-server. The server package holds the API key, so a path from
// the browser package to it could put the key in a browser bundle.
//
// Usage: node scripts/ci/check-browser-isolation.mjs
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SERVER = "@andamio/issuer-server";
const BROWSER_DIR = "packages/issuer-browser";
const problems = [];

const pkg = JSON.parse(readFileSync(join(BROWSER_DIR, "package.json"), "utf8"));
for (const field of [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
]) {
  if (pkg[field] && SERVER in pkg[field]) {
    problems.push(`${BROWSER_DIR}/package.json: ${field} names ${SERVER}`);
  }
}

// A bare import of the server package, or a relative path into its directory,
// in any string quote (a template literal included).
const pattern =
  /["'`](@andamio\/issuer-server|(?:\.\.\/)+(?:packages\/)?issuer-server)(\/[^"'`]*)?["'`]/;
const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? e.name === "node_modules"
        ? []
        : walk(join(dir, e.name))
      : [join(dir, e.name)],
  );
for (const file of walk(BROWSER_DIR).filter((f) => /\.[cm]?[jt]sx?$/.test(f))) {
  readFileSync(file, "utf8")
    .split("\n")
    .forEach((line, i) => {
      if (pattern.test(line)) problems.push(`${file}:${i + 1}: ${line.trim()}`);
    });
}

if (problems.length > 0) {
  console.error(`issuer-browser must not depend on or import ${SERVER}:`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log(`ok: issuer-browser does not depend on or import ${SERVER}`);
