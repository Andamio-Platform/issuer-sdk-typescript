// Packs both packages the way `npm publish` would, installs the tarballs into
// a fresh project and imports them, from Node and from TypeScript. Catches a
// broken `exports` map, a file left out of `files`, a tarball without the
// license text, or types that don't resolve for a consumer. Run after
// `npm run build`.
//
// npm only packs a LICENSE from the package's own directory, so each package
// keeps a copy of the root LICENSE.
//
// Usage: node scripts/ci/pack-check.mjs
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const PACKAGES = ["issuer-server", "issuer-browser"];
const root = resolve(".");
const work = mkdtempSync(join(tmpdir(), "pack-check-"));
const run = (cmd, args, cwd) =>
  execFileSync(cmd, args, {
    cwd,
    stdio: ["ignore", "pipe", "inherit"],
    encoding: "utf8",
  });

try {
  const tarballs = PACKAGES.map((name) => {
    const [packed] = JSON.parse(
      run(
        "npm",
        ["pack", "--json", "--pack-destination", work],
        join(root, "packages", name),
      ),
    );
    if (!packed.files.some((f) => f.path === "LICENSE")) {
      throw new Error(`${packed.name}: no LICENSE in the tarball`);
    }
    console.log(
      `packed ${packed.name}@${packed.version}: ${packed.files.length} files`,
    );
    return join(work, packed.filename);
  });

  const app = join(work, "app");
  mkdirSync(app);
  writeFileSync(
    join(app, "package.json"),
    JSON.stringify({ name: "pack-check", private: true, type: "module" }),
  );
  run(
    "npm",
    ["install", "--no-audit", "--no-fund", "--ignore-scripts", ...tarballs],
    app,
  );

  const names = PACKAGES.map((name) => `@andamio/${name}`);
  writeFileSync(
    join(app, "import.mjs"),
    names
      .map(
        (n, i) =>
          `import * as p${i} from "${n}";\nconsole.log("${n}", Object.keys(p${i}));`,
      )
      .join("\n"),
  );
  process.stdout.write(run("node", ["import.mjs"], app));

  writeFileSync(
    join(app, "types.ts"),
    names
      .map(
        (n, i) =>
          `import * as p${i} from "${n}";\nexport type T${i} = typeof p${i};`,
      )
      .join("\n"),
  );
  writeFileSync(
    join(app, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        module: "nodenext",
        moduleResolution: "nodenext",
        target: "es2023",
        strict: true,
        noEmit: true,
        types: [],
      },
      files: ["types.ts"],
    }),
  );
  run(join(root, "node_modules", ".bin", "tsc"), ["-p", "tsconfig.json"], app);
  console.log(
    "ok: both packages install, import and type-check from their tarballs",
  );
} finally {
  rmSync(work, { recursive: true, force: true });
}
