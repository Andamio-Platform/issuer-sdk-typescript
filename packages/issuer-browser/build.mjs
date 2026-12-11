// Bundles src/index.ts, src/social.ts and src/browser-wallet.ts into browser ES
// modules in dist/ (dist/index.js, dist/social.js, dist/browser-wallet.js and
// the shared chunks in dist/chunks/), with every third-party dependency
// inlined. Integrators need no bundler setup, no aliases and no polyfills.
// Code the entries share, such as SignerError, is in shared chunks, so it is one
// copy whichever entry an app imports; UTXOS is reachable from the social
// signer only, so dist/browser-wallet.js loads none of it. The .d.ts files
// come from `tsc` (see package.json).
//
// Dependencies are rewritten at build time, and only here. Each rewrite keeps
// the paths this package uses and makes any other use throw, naming the
// missing piece, so the build cannot ship a silent gap:
//   - Spark SDKs (@buildonspark/*) and @utxos/api-contracts: UTXOS imports
//     them at load, but no path this package uses runs their code. Every
//     export throws when called.
//   - libsodium-wrappers-sumo: only @cardano-sdk/crypto's key operations use it,
//     and none runs on the signing paths. A Proxy stands in (build/stubs/);
//     `ready` resolves.
//   - @meshsdk/bitcoin: UTXOS uses two names from it at init. `resolveAddress`
//     is real (the payment address is derived from a public key, with
//     bitcoinjs-lib, no signing); `EmbeddedWallet` is a plain holder, since
//     UTXOS constructs it on every enable and never calls its methods
//     (build/stubs/).
//   - Node built-ins that the bundled SDKs import resolve to the small stand-ins
//     in build/shims/, and `process` and `Buffer` globals are injected.
//     `buffer` and `string_decoder` resolve to their npm packages.
//   - Packages that are pure ESM with no side effects on import are marked
//     `sideEffects: false`, so esbuild drops the ones this bundle never uses.
//     UTXOS's root module still runs its setup, which the smoke test covers.
//     That setup stays in the chunks of the social path (package.json
//     `sideEffects` lists them), and the browser-wallet entry never loads it.
//
// The build also writes a source map beside every output file and
// dist/THIRD_PARTY_NOTICES.md (name, version, licence and licence text of
// every bundled package), and fails when a @meshsdk package would be bundled
// twice or the @meshsdk/bitcoin stand-in no longer matches the version UTXOS
// depends on.
//
// Usage: node build.mjs [metafile-path]
import {
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import process from "node:process";
import { dirname, join, resolve } from "node:path";

import { fileURLToPath } from "node:url";

import { build } from "esbuild";

import { bundledPaths } from "../../scripts/ci/audit-check.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..");
// The @meshsdk/bitcoin version build/stubs/meshsdk-bitcoin.js copies from.
const BITCOIN_STUB_VERSION = "1.9.0-beta.89";
const shim = (file) => join(here, "build", "shims", file);
const stub = (file) => join(here, "build", "stubs", file);

const SHIMS = {
  crypto: shim("crypto.js"),
  events: shim("events.js"),
  util: shim("util.js"),
};

// Modules UTXOS imports at load whose code no path this package uses runs.
// Module evaluation does not touch them, and each export throws when called or
// constructed. esbuild fails the build if UTXOS imports a name missing here.
//   - Spark SDKs.
//   - @utxos/api-contracts: UTXOS re-exports two zod validators from it and
//     never calls them; the stub keeps zod out of the bundle.
const THROWING_STUBS = {
  "@buildonspark/spark-sdk": [
    "SparkWallet",
    "ConnectionManager",
    "DefaultSparkSigner",
    "SparkError",
    "SparkRequestError",
    "SparkValidationError",
    "TokenTransactionService",
    "UnsafeStatelessSparkSigner",
    "WalletConfig",
    "collectResponses",
    "decodeBech32mTokenIdentifier",
    "decodeSparkAddress",
    "encodeBech32mTokenIdentifier",
    "encodeSparkAddress",
    "hashFinalTokenTransaction",
    "getNetworkFromSparkAddress",
    "bech32mDecode",
    "isValidSparkAddress",
    "getNetworkFromBech32mTokenIdentifier",
  ],
  "@buildonspark/issuer-sdk": ["IssuerSparkWallet"],
  "@utxos/api-contracts": [
    "validateMultiChainWalletInfo",
    "isValidMultiChainWalletInfo",
  ],
};

// Packages whose imports have no side effects the bundle relies on, except
// UTXOS's root module, whose setup call survives because it is a call.
const PURE_IMPORTS =
  /^(@utxos\/sdk|@meshsdk\/.+|bip39|bitcoinjs-lib|@cardano-sdk\/.+|@harmoniclabs\/.+)$/;

const stubModule = (names) =>
  names
    .map(
      (name) =>
        `export function ${name}() { throw new Error(${JSON.stringify(`${name} is not part of @andamio/issuer-browser`)}); }`,
    )
    .join("\n");

const dependencyRewrites = {
  name: "dependency-rewrites",
  setup(b) {
    b.onResolve(
      {
        filter:
          /^(@buildonspark\/(spark-sdk|issuer-sdk)|@utxos\/api-contracts)$/,
      },
      (args) => ({
        path: args.path,
        namespace: "throwing-stub",
      }),
    );
    b.onLoad({ filter: /.*/, namespace: "throwing-stub" }, (args) => ({
      contents: stubModule(THROWING_STUBS[args.path]),
      loader: "js",
    }));
    // Every copy of libsodium (dependencies pin different versions) and
    // @meshsdk/bitcoin resolve to stand-ins. Registered before the side-effect
    // marking below, which would otherwise claim @meshsdk/bitcoin.
    b.onResolve({ filter: /^libsodium-wrappers-sumo$/ }, () => ({
      path: stub("libsodium.js"),
    }));
    b.onResolve({ filter: /^@meshsdk\/bitcoin$/ }, () => ({
      path: stub("meshsdk-bitcoin.js"),
    }));
    b.onResolve({ filter: PURE_IMPORTS }, async (args) => {
      if (args.pluginData?.resolved) return undefined;
      const resolved = await b.resolve(args.path, {
        resolveDir: args.resolveDir,
        kind: args.kind,
        pluginData: { resolved: true },
      });
      if (resolved.errors.length > 0) return { errors: resolved.errors };
      return { ...resolved, sideEffects: false };
    });
    b.onResolve({ filter: /^(node:)?(crypto|events|util)$/ }, (args) => ({
      path: SHIMS[args.path.replace(/^node:/, "")],
    }));
  },
};

const metafilePath = process.argv[2];
// tsc writes declarations into dist/ after this step, so start from an empty dist/.
rmSync(resolve(here, "dist"), { recursive: true, force: true });
const result = await build({
  entryPoints: {
    index: resolve(here, "src", "index.ts"),
    social: resolve(here, "src", "social.ts"),
    "browser-wallet": resolve(here, "src", "browser-wallet.ts"),
  },
  outdir: resolve(here, "dist"),
  chunkNames: "chunks/[name]-[hash]",
  splitting: true,
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2023",
  minify: true,
  sourcemap: true,
  // The licences go in dist/THIRD_PARTY_NOTICES.md instead.
  legalComments: "none",
  // Metafile paths are relative to the repo root, as npm audit's install paths are.
  absWorkingDir: root,
  metafile: true,
  logLevel: "warning",
  // Free `process` references in the bundled code resolve to the browser stand-in.
  inject: [shim("process.js"), shim("buffer.js")],
  plugins: [dependencyRewrites],
  define: {
    global: "globalThis",
    "process.env.NODE_ENV": '"production"',
  },
});

if (metafilePath !== undefined)
  writeFileSync(metafilePath, JSON.stringify(result.metafile));

const bundled = bundledPackages(result.metafile);
checkMeshCopies(bundled);
writeFileSync(
  resolve(here, "dist", "THIRD_PARTY_NOTICES.md"),
  notices(bundled),
);

/** Every bundled package's install directories (relative to the repo root), by name. */
function bundledPackages(metafile) {
  const dirs = new Map();
  for (const dir of bundledPaths(metafile)) {
    const name = dir.slice(
      dir.lastIndexOf("node_modules/") + "node_modules/".length,
    );
    if (!dirs.has(name)) dirs.set(name, new Set());
    dirs.get(name).add(dir);
  }
  return dirs;
}

// The signers' Mesh must be the copy UTXOS uses: our @meshsdk pins follow
// @utxos/sdk's. The bitcoin stand-in must match what UTXOS would load.
function checkMeshCopies(bundled) {
  const problems = [];
  for (const [name, dirs] of bundled) {
    if (name.startsWith("@meshsdk/") && dirs.size > 1) {
      problems.push(
        `${name} is bundled from ${[...dirs].join(", ")}: pin the version @utxos/sdk depends on`,
      );
    }
  }
  const utxos = readJson(
    join(root, "node_modules", "@utxos", "sdk", "package.json"),
  );
  const bitcoin = utxos.dependencies["@meshsdk/bitcoin"];
  if (bitcoin !== BITCOIN_STUB_VERSION) {
    problems.push(
      `@utxos/sdk depends on @meshsdk/bitcoin ${bitcoin}, the stand-in copies ${BITCOIN_STUB_VERSION}: re-check build/stubs/meshsdk-bitcoin.js`,
    );
  }
  if (problems.length > 0) throw new Error(problems.join("\n"));
}

function notices(bundled) {
  const entries = new Map();
  for (const dirs of bundled.values()) {
    for (const dir of dirs) {
      const pkg = readJson(join(root, dir, "package.json"));
      const id = `${pkg.name}@${pkg.version}`;
      if (entries.has(id)) continue;
      // Every licence file: a dual-licensed package can ship one per licence.
      const files = readdirSync(join(root, dir))
        .filter((f) => /^(licen[cs]e|copying)/i.test(f))
        .sort();
      entries.set(id, {
        id,
        license: pkg.license ?? "not declared",
        text:
          files.length === 0
            ? undefined
            : files
                .map((f) => readFileSync(join(root, dir, f), "utf8").trim())
                .join("\n\n"),
      });
    }
  }
  // build/stubs/meshsdk-bitcoin.js carries code copied from @meshsdk/bitcoin.
  entries.set(`@meshsdk/bitcoin@${BITCOIN_STUB_VERSION}`, {
    id: `@meshsdk/bitcoin@${BITCOIN_STUB_VERSION}`,
    license: "Apache-2.0",
    text: "Parts of `resolveAddress` are copied into this bundle. Licensed under the Apache License, Version 2.0.",
  });
  const sorted = [...entries.values()].sort((a, b) => a.id.localeCompare(b.id));
  return [
    "# Third-party notices",
    "",
    "The files in dist/ bundle the packages below. Each entry gives the package, its",
    "version, the licence its package.json declares and the licence text it ships.",
    "",
    ...sorted.flatMap((e) => [
      `## ${e.id}`,
      "",
      `License: ${e.license}`,
      "",
      e.text === undefined
        ? "The package ships no licence file."
        : "```\n" + e.text + "\n```",
      "",
    ]),
  ].join("\n");
}

function readJson(path) {
  if (!existsSync(path)) throw new Error(`missing ${path}`);
  return JSON.parse(readFileSync(path, "utf8"));
}
