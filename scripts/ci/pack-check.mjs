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
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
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
  const browserEntries = ["social", "browser-wallet"].map(
    (entry) => `@andamio/issuer-browser/${entry}`,
  );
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
const entries = {
  "@andamio/issuer-browser/social": ["SignerError", "createSocialSigner"],
  "@andamio/issuer-browser/browser-wallet": ["SignerError", "createBrowserWalletSigner"],
};
for (const [specifier, want] of Object.entries(entries)) {
  const entry = await import(specifier);
  const got = Object.keys(entry).sort();
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    throw new Error(\`\${specifier}: exports \${got.join(", ")}\`);
  }
  // One class whichever entry an app imports, so instanceof works across them.
  if (entry.SignerError !== browser.SignerError) {
    throw new Error(\`\${specifier}: SignerError is not the root entry's class\`);
  }
  console.log(specifier, got.join(", "));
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
  // import.mjs loads the root entry first, so every chunk is already evaluated
  // when the subpaths load. Each subpath also has to load on its own.
  for (const specifier of browserEntries) {
    run(
      "node",
      [
        "--disable-warning=ExperimentalWarning",
        "--input-type=module",
        "-e",
        `await import(${JSON.stringify(specifier)});`,
      ],
      app,
    );
    console.log(specifier, "loads on its own");
  }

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

  // An app that imports only the browser-wallet signer must not bundle UTXOS.
  // The installed files are already bundled, so the metafile lists dist files,
  // not the packages inside them: each dist file's source map names what it
  // was built from. The social entry is the control: the same check must find
  // UTXOS there, or it proves nothing.
  const utxosSources = async (specifier) => {
    writeFileSync(join(app, "one-signer.js"), `import "${specifier}";\n`);
    const { metafile } = await build({
      entryPoints: [join(app, "one-signer.js")],
      bundle: true,
      platform: "browser",
      format: "esm",
      target: "es2023",
      write: false,
      metafile: true,
      absWorkingDir: app,
      logLevel: "silent",
    });
    const found = [];
    for (const input of Object.keys(metafile.inputs)) {
      if (!input.startsWith("node_modules/") || !input.endsWith(".js"))
        continue;
      const map = JSON.parse(readFileSync(join(app, `${input}.map`), "utf8"));
      for (const source of map.sources) {
        if (source.includes("node_modules/@utxos/")) found.push(source);
      }
    }
    return found;
  };
  if ((await utxosSources("@andamio/issuer-browser/social")).length === 0) {
    throw new Error("the social entry's bundle lists no @utxos source");
  }
  const walletUtxos = await utxosSources(
    "@andamio/issuer-browser/browser-wallet",
  );
  if (walletUtxos.length > 0) {
    throw new Error(
      `@andamio/issuer-browser/browser-wallet pulls in @utxos: ${walletUtxos[0]}`,
    );
  }
  console.log("browser-wallet entry: no @utxos in its bundle");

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
    [...names, ...browserEntries]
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
    "ok: both packages install, import and type-check from their tarballs, subpaths included",
  );
} finally {
  rmSync(work, { recursive: true, force: true });
}
