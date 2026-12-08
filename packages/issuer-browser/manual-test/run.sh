#!/usr/bin/env bash
# Builds both packages, installs their packed tarballs into a temporary app,
# builds the test page with Vite and serves it at http://localhost:3001.
set -euo pipefail
: "${UTXOS_PROJECT_ID:?set UTXOS_PROJECT_ID to a UTXOS project that allows the origin http://localhost:3001}"

here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../.." && pwd)
app=$(mktemp -d)

(cd "$repo" && npm run build)
cp -r "$here/index.html" "$here/server.mjs" "$here/package.json" "$here/src" "$app/"
mkdir "$app/tgz"
(cd "$repo/packages/issuer-browser" && npm pack --silent --pack-destination "$app/tgz")
(cd "$repo/packages/issuer-server" && npm pack --silent --pack-destination "$app/tgz")

cd "$app"
npm install --no-audit --no-fund ./tgz/*.tgz vite@8.4.1
node node_modules/vite/bin/vite.js build
echo "Results are also written to $app/results.jsonl"
node server.mjs "$repo" "$UTXOS_PROJECT_ID" "$app/results.jsonl"
