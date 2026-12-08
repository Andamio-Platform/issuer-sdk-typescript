// Bundles src/index.ts into one browser ES module, dist/index.js, with every
// third-party dependency inlined. Integrators need no bundler setup, no
// aliases and no polyfills. The .d.ts files come from `tsc` (see package.json).
//
// Dependencies are rewritten at build time, and only here. Each rewrite keeps
// the paths this package uses and makes any other use throw, naming the
// missing piece, so the build cannot ship a silent gap:
//   - Spark SDKs (@buildonspark/*): UTXOS imports them at load, but no path this
//     package uses runs their code. Every export throws when called.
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
//
// Usage: node build.mjs [metafile-path]
import { rmSync, writeFileSync } from "node:fs";
import process from "node:process";
import { dirname, join, resolve } from "node:path";

import { fileURLToPath } from "node:url";

import { build } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const shim = (file) => join(here, "build", "shims", file);
const stub = (file) => join(here, "build", "stubs", file);

const SHIMS = {
  crypto: shim("crypto.js"),
  events: shim("events.js"),
  util: shim("util.js"),
};

// The Spark SDKs that UTXOS imports at load. Module evaluation does not touch
// them, and each export throws when called or constructed. esbuild fails the
// build if UTXOS imports a name missing from this list.
const SPARK_STUBS = {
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
    // Registered first: it must win over the side-effect marking below.
    b.onResolve(
      { filter: /^@buildonspark\/(spark-sdk|issuer-sdk)$/ },
      (args) => ({
        path: args.path,
        namespace: "spark-stub",
      }),
    );
    b.onLoad({ filter: /.*/, namespace: "spark-stub" }, (args) => ({
      contents: stubModule(SPARK_STUBS[args.path]),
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
  entryPoints: [resolve(here, "src", "index.ts")],
  outfile: resolve(here, "dist", "index.js"),
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2023",
  minify: true,
  legalComments: "none",
  metafile: metafilePath !== undefined,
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
