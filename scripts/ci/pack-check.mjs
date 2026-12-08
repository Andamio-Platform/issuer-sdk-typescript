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
import { createRequire } from "node:module";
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
  // Both packages load in plain Node: issuer-browser's bundle replaces libsodium
  // with a stand-in, so libsodium's Node-only loader is not in it.
  // An unhandled rejection during import makes this run exit non-zero.
  writeFileSync(
    join(app, "import.mjs"),
    `import * as server from "@andamio/issuer-server";
import * as browser from "@andamio/issuer-browser";
const names = Object.keys(browser).sort();
const expected = ["SignerError", "createBrowserWalletSigner", "createSocialSigner"];
if (JSON.stringify(names) !== JSON.stringify(expected)) {
  throw new Error(\`@andamio/issuer-browser: exports \${names.join(", ")}\`);
}
console.log("@andamio/issuer-server", Object.keys(server).length, "exports");
console.log("@andamio/issuer-browser", names.join(", "));
`,
  );
  // The bundle's storage dependency reads `localStorage` at import on Node 26 and
  // prints an ExperimentalWarning. Silenced for this one child process only.
  process.stdout.write(
    run("node", ["--disable-warning=ExperimentalWarning", "import.mjs"], app),
  );

  // A browser integrator bundles the installed package with no setup: no
  // aliases, overrides, polyfill plugins or externals. The bundler is the
  // repo's pinned esbuild, and it must build the browser package without error.
  // Loading and running the bundle is covered by the browser smoke test.
  const { build } = createRequire(
    join(root, "packages", "issuer-browser", "package.json"),
  )("esbuild");
  writeFileSync(
    join(app, "browser-entry.js"),
    `export * from "@andamio/issuer-browser";\n`,
  );
  const bundled = await build({
    entryPoints: [join(app, "browser-entry.js")],
    bundle: true,
    platform: "browser",
    format: "iife",
    globalName: "andamioBrowser",
    target: "es2023",
    minify: true,
    write: false,
    logLevel: "silent",
  });
  const code = Buffer.from(bundled.outputFiles[0].contents).toString("utf8");
  console.log(
    `browser bundle: @andamio/issuer-browser builds with no config (${code.length} bytes minified)`,
  );

  // Under the browser condition, a named import of the server package links
  // and then throws the server-only message.
  const server = join(app, "node_modules", "@andamio", "issuer-server");
  const runtime = Object.keys(await import(join(server, "dist", "index.js")));
  writeFileSync(
    join(app, "browser.mjs"),
    `import { ${runtime.join(", ")} } from "@andamio/issuer-server";`,
  );
  try {
    execFileSync("node", ["--conditions=browser", "browser.mjs"], {
      cwd: app,
      stdio: ["ignore", "pipe", "pipe"],
      encoding: "utf8",
    });
    throw new Error("@andamio/issuer-server: the browser export did not throw");
  } catch (error) {
    if (!String(error.stderr).includes("runs on a server only")) throw error;
  }
  console.log(`browser condition: ${runtime.length} names link, then throw`);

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
