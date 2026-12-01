// Gates the Dependency audit job (ci.yml): fails on a high or critical
// advisory in a runtime dependency that this repo's allowlist does not cover,
// and on an allowlist entry the audit no longer reports, so the list holds
// only live exceptions.
//
// Usage: npm audit --omit=dev --json > audit.json || true
//        node scripts/ci/audit-check.mjs audit.json scripts/ci/audit-allowlist.json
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
  const [auditFile, allowFile] = process.argv.slice(2);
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
  const { problems, uncovered, stale, allowed } = check(
    findings(audit),
    allowlist,
  );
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
    "\nNo high or critical advisory in a runtime dependency outside the allowlist.",
  );
}
