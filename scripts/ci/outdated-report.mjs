// Renders the Markdown body of the weekly dependency report issue
// (outdated-report.yml): `npm outdated --json` plus the GitHub Actions the
// workflows use. Dependabot opens PRs for security updates only; every other
// update is listed here, to be picked up by hand.
//
// Usage: npm outdated --json --long --workspaces --include-workspace-root > outdated.json
//        node scripts/ci/outdated-report.mjs outdated.json > report.md
// GH_TOKEN, when set, authenticates the GitHub API calls for the Actions part.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const major = (v) => Number(String(v).replace(/^v/, "").split(".")[0]);

// "wanted" is the newest version the package.json range allows, so reaching
// it is a lockfile-only change. Anything past it needs the range bumped.
export function classify({ current, wanted, latest }) {
  if (current !== wanted) return "in-range";
  if (major(latest) > major(current)) return "major";
  return "range-bump";
}

const SECTIONS = [
  ["in-range", "In range — `npm update`, lockfile only"],
  ["range-bump", "Minor / patch past the range — bump package.json"],
  ["major", "Major — needs its own migration"],
];

// Every `uses: owner/repo[/path]@ref` in the workflows, keyed by
// "owner/repo@ref" and holding the files using it. A ref pinned to a commit
// SHA carries its release in a trailing comment (`@<sha> # v7.0.1`), which is
// kept as the version. Local (./) and docker:// actions are skipped.
export function collectActions(workflows) {
  const used = new Map();
  for (const [file, text] of workflows) {
    for (const [, repo, ref, comment] of text.matchAll(
      /uses:\s*["']?([\w.-]+\/[\w.-]+)(?:\/[^@\s"']*)?@([^\s"'#]+)["']?(?:[ \t]*#[ \t]*(v?\d[\w.-]*))?/g,
    )) {
      const key = `${repo}@${ref}`;
      const sha = /^[0-9a-f]{40}$/.test(ref);
      const entry = used.get(key) ?? {
        version: comment ?? (sha ? undefined : ref),
        files: [],
      };
      if (!entry.files.includes(file)) entry.files.push(file);
      used.set(key, entry);
    }
  }
  return used;
}

const parts = (v) =>
  String(v)
    .replace(/^v/, "")
    .split(".")
    .map((n) => Number(n) || 0);

// -1, 0 or 1 as a is older than, equal to or newer than b, comparing only the
// components both have.
function compareVersions(a, b) {
  const [pa, pb] = [parts(a), parts(b)];
  for (let i = 0; i < Math.min(pa.length, pb.length); i++)
    if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  return 0;
}

// A SHA pin is compared at full precision, since it does not float. A major
// tag (v7) floats within its major, so only a newer major is an update. A ref
// with no version (a bare SHA or a branch) cannot be compared.
export function actionRows(used, latestTags) {
  return [...used]
    .map(([key, { version, files }]) => {
      const [repo, ref] = key.split("@");
      const latest = latestTags.get(repo);
      let status;
      if (!latest) status = "could not check";
      else if (!/^v?\d/.test(version ?? "")) status = "no version to compare";
      else if (major(latest) > major(version)) status = "major";
      else if (version !== ref && compareVersions(version, latest) < 0)
        status = "minor / patch";
      else return null;
      return {
        repo,
        ref: version ?? ref,
        latest: latest ?? "?",
        status,
        files,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.repo.localeCompare(b.repo));
}

// With --workspaces, a dependency outdated in more than one workspace maps to
// an array of entries, one per dependent; --long adds each entry's type.
export function render(outdated, actions, date, repo) {
  const rows = Object.entries(outdated)
    .flatMap(([name, info]) =>
      [info].flat().map((i) => ({ name, ...i, kind: classify(i) })),
    )
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name) ||
        String(a.dependent).localeCompare(String(b.dependent)),
    );

  const out = [
    `Weekly dependency report for \`main\`, last run ${date}. This issue is edited in place each week.`,
    "",
    "Security updates are not listed here: Dependabot opens a PR for each " +
      `alert ([alerts](https://github.com/${repo}/security/dependabot)).`,
    "",
  ];
  if (rows.length === 0 && actions.length === 0)
    return [...out, "Everything is up to date."].join("\n");

  for (const [kind, title] of SECTIONS) {
    const section = rows.filter((r) => r.kind === kind);
    if (section.length === 0) continue;
    out.push(`### npm: ${title} (${section.length})`, "");
    out.push(
      "| Package | Used by | Type | Current | Wanted | Latest |",
      "|---|---|---|---|---|---|",
    );
    for (const r of section) {
      const type = r.type === "devDependencies" ? "dev" : "prod";
      out.push(
        `| \`${r.name}\` | ${r.dependent ?? "?"} | ${type} | ${r.current ?? "missing"} | ${r.wanted} | ${r.latest} |`,
      );
    }
    out.push("");
  }

  if (actions.length > 0) {
    out.push(`### GitHub Actions (${actions.length})`, "");
    out.push(
      "| Action | Used | Latest | Status | Workflows |",
      "|---|---|---|---|---|",
    );
    for (const a of actions) {
      const files = a.files.map((f) => `\`${f}\``).join(", ");
      out.push(
        `| \`${a.repo}\` | ${a.ref} | ${a.latest} | ${a.status} | ${files} |`,
      );
    }
    out.push("");
  }
  return out.join("\n");
}

async function latestRelease(repo) {
  const headers = { Accept: "application/vnd.github+json" };
  if (process.env.GH_TOKEN)
    headers.Authorization = `Bearer ${process.env.GH_TOKEN}`;
  const res = await fetch(
    `https://api.github.com/repos/${repo}/releases/latest`,
    {
      headers,
    },
  );
  if (!res.ok) return undefined;
  return (await res.json()).tag_name;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const raw = readFileSync(process.argv[2], "utf8").trim();
  const outdated = raw ? JSON.parse(raw) : {};

  const dir = ".github/workflows";
  const workflows = readdirSync(dir)
    .filter((f) => /\.ya?ml$/.test(f))
    .map((f) => [f, readFileSync(join(dir, f), "utf8")]);
  const used = collectActions(workflows);
  const repos = [...new Set([...used.keys()].map((k) => k.split("@")[0]))];
  const latestTags = new Map(
    await Promise.all(repos.map(async (r) => [r, await latestRelease(r)])),
  );

  process.stdout.write(
    render(
      outdated,
      actionRows(used, latestTags),
      new Date().toISOString().slice(0, 10),
      process.env.GITHUB_REPOSITORY,
    ) + "\n",
  );
}
