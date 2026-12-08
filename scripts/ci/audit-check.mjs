// Gates the Dependency audit job (ci.yml): fails on a high or critical
// advisory in a runtime dependency that this repo's allowlist does not cover,
// and on an allowlist entry the audit no longer reports, so the list holds
// only live exceptions.
//
// Usage: npm audit --omit=dev --json > audit.json || true
//        node scripts/ci/audit-check.mjs audit.json scripts/ci/audit-allowlist.json
//
// The browser package bundles packages that are dev dependencies here, which
// --omit=dev leaves out. To gate them, audit everything and pass the bundle's
// esbuild metafile: only the install paths the bundle includes then count.
//        npm audit --json > audit-all.json || true
//        node packages/issuer-browser/build.mjs meta.json
//        node scripts/ci/audit-check.mjs audit-all.json scripts/ci/audit-bundle-allowlist.json meta.json
//
// The allowlist is a JSON array, one entry per advisory and install path as
// this script prints them; a missing file is an empty list:
//   [{ "advisory": "GHSA-xxxx-xxxx-xxxx",
//      "path": "node_modules/npm/node_modules/undici",
//      "reason": "why this repo can't upgrade or override it" }]
// npm reports each vulnerable package once, with all its install paths, so an
// advisory is listed against every path of that package.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const GATED = new Set(["high", "critical"]);

// Every gated (advisory, install path) pair. A `via` entry that is a string
// names a vulnerable dependency, which npm reports under its own name, so
// only the advisory objects count.
export function findings(audit) {
  const found = [];
  for (const [name, vuln] of Object.entries(audit.vulnerabilities)) {
    for (const via of vuln.via) {
      if (typeof via === "string" || !GATED.has(via.severity)) continue;
      const advisory = via.url.split("/").pop();
      for (const path of vuln.nodes) {
        found.push({
          advisory,
          path,
          name,
          severity: via.severity,
          title: via.title,
        });
      }
    }
  }
  return found;
}

// The install paths (node_modules/<name>, nested ones included) of every
// package with a file in the bundle. Metafile inputs are relative to the repo
// root, like npm's install paths.
export function bundledPaths(metafile) {
  const paths = new Set();
  for (const input of Object.keys(metafile.inputs)) {
    const at = input.lastIndexOf("node_modules/");
    if (at === -1) continue;
    const [scope, base] = input.slice(at + "node_modules/".length).split("/");
    const name = scope.startsWith("@") ? `${scope}/${base}` : scope;
    paths.add(input.slice(0, at) + "node_modules/" + name);
  }
  return paths;
}

const key = ({ advisory, path }) => `${advisory} ${path}`;

// Malformed entries, then the findings the allowlist doesn't cover, the
// entries no finding matches, and the findings it does cover.
export function check(found, allowlist) {
  const problems = [];
  const seen = new Set();
  for (const entry of allowlist) {
    if (!/^GHSA(-[0-9a-z]{4}){3}$/.test(entry.advisory ?? "")) {
      problems.push(`not a GHSA id: ${JSON.stringify(entry)}`);
    } else if (!/^(packages\/[^/]+\/)?node_modules\//.test(entry.path ?? "")) {
      problems.push(
        `path must be an install path ([packages/<pkg>/]node_modules/...): ${JSON.stringify(entry)}`,
      );
    } else if (!entry.reason?.trim()) {
      problems.push(`no reason: ${key(entry)}`);
    } else if (seen.has(key(entry))) {
      problems.push(`listed twice: ${key(entry)}`);
    }
    seen.add(key(entry));
  }
  const reported = new Set(found.map(key));
  return {
    problems,
    uncovered: found.filter((f) => !seen.has(key(f))),
    stale: allowlist.filter((e) => !reported.has(key(e))),
    allowed: found.filter((f) => seen.has(key(f))),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [auditFile, allowFile, metafileFile] = process.argv.slice(2);
  const audit = JSON.parse(readFileSync(auditFile, "utf8"));
  // `|| true` in the workflow keeps npm's exit code from failing the step,
  // so a run that produced no report has to fail here.
  if (audit.error || !audit.vulnerabilities) {
    console.error(
      `npm audit produced no report: ${audit.error?.summary ?? "no vulnerabilities key"}`,
    );
    process.exit(2);
  }
  const allowlist = existsSync(allowFile)
    ? JSON.parse(readFileSync(allowFile, "utf8"))
    : [];
  let found = findings(audit);
  if (metafileFile !== undefined) {
    const inBundle = bundledPaths(
      JSON.parse(readFileSync(metafileFile, "utf8")),
    );
    if (inBundle.size === 0) {
      console.error(`${metafileFile} lists no bundled package`);
      process.exit(2);
    }
    found = found.filter((f) => inBundle.has(f.path));
  }
  const scope =
    metafileFile === undefined ? "a runtime dependency" : "a bundled package";
  const { problems, uncovered, stale, allowed } = check(found, allowlist);
  const byKey = (a, b) => key(a).localeCompare(key(b));

  for (const p of problems) console.log(`allowlist: ${p}`);
  if (uncovered.length) {
    console.log(
      "\nNot on the allowlist. Upgrade, add an npm `overrides` entry, or allowlist it with a reason:",
    );
    for (const f of uncovered.sort(byKey)) {
      console.log(`  ${f.advisory}  ${f.severity}  ${f.path}  ${f.title}`);
    }
  }
  if (stale.length) {
    console.log("\nOn the allowlist but no longer reported. Remove:");
    for (const e of stale.sort(byKey))
      console.log(`  ${e.advisory}  ${e.path}`);
  }
  if (allowed.length) {
    console.log(`\nAllowlisted (${allowed.length}):`);
    const reasons = new Map(allowlist.map((e) => [key(e), e.reason]));
    for (const f of allowed.sort(byKey)) {
      console.log(`  ${f.advisory}  ${f.path}: ${reasons.get(key(f))}`);
    }
  }
  if (problems.length || uncovered.length || stale.length) process.exit(1);
  console.log(
    `\nNo high or critical advisory in ${scope} outside the allowlist.`,
  );
}
