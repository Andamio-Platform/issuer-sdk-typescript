# Andamio Issuer SDK for TypeScript

TypeScript SDK for the Andamio Issuer API. Two packages:

| Package                   | Runs in              | What it does                                                                                                                                                           |
| ------------------------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@andamio/issuer-server`  | Your server          | Typed client for the Issuer API reads and builds, plus the flows a transaction needs: sign-in check, account get-or-create, submit, check and wait. Holds the API key. |
| `@andamio/issuer-browser` | Your users' browsers | Signers for social login and browser wallets: sign in, and sign transactions with the user's own wallet.                                                               |

`@andamio/issuer-server` throws when it loads in a browser. Browser code that
needs its types imports them with `import type`, which leaves no import of the
package behind.

Status: in development, not yet published.

## Browser signers

`createSocialSigner` signs through UTXOS's hosted window; `createBrowserWalletSigner`
through a CIP-30 wallet, by its id on `window.cardano` (the `id` of an entry from
`MeshCardanoBrowserWallet.getInstalledWallets()` in `@meshsdk/wallet`, or a key
of `window.cardano`). Call `connect()`, `signIn()` and `sign()` from
a click: browsers block wallet windows otherwise.

A factory given a `network` other than `mainnet` or `preprod` throws a
`TypeError`. A failed call throws a `SignerError` with a `code`:

| Code            | Meaning                                                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `declined`      | The user closed or declined the wallet's prompt. Retryable.                                                              |
| `popup_blocked` | Social signer only: the browser blocked UTXOS's window. Retry from a click.                                              |
| `busy`          | Another call on this signer is still open. That call is unaffected. If the wallet never answers it, create a new signer. |
| `wrong_network` | The wallet is on another network than the signer's.                                                                      |
| `wrong_address` | The wallet does not hold the session's address.                                                                          |
| `not_connected` | `signIn()` or `sign()` before a successful `connect()`.                                                                  |
| `refused`       | Any other wallet failure. Handle codes you don't know, which later versions may add, as this.                            |

A browser wallet reports only mainnet or "a test network", so one on preview
passes the `preprod` check; its transaction then fails at submit.

### What the package contains

`dist/index.js` is one ES module with its dependencies inlined (the UTXOS SDK,
Mesh's wallet and Cardano serialization, cardano-sdk), so it needs no bundler
setup, aliases or polyfills. `dist/THIRD_PARTY_NOTICES.md` lists every bundled
package with its version and licence, and `dist/index.js.map` maps the bundle
back to their sources.

Because those packages are inlined, `npm audit` in your project does not list
them. This repository's CI audits every package in the bundle and fails on a
high or critical advisory.

If your app also uses Mesh, it gets a second copy of it. That costs bundle size
only: the signers take and return strings (CBOR hex and bech32), so no object
from one copy reaches the other.

## Development

Node 24 or later. `.nvmrc` holds the version CI uses for everything but the
test matrix.

```sh
npm ci
npm run typecheck
npm test
npm run build
npm run lint
npm run format:check
npm run format       # apply Prettier formatting
```

To try the browser signers against a real UTXOS login and a real wallet, see
[packages/issuer-browser/manual-test](packages/issuer-browser/manual-test/README.md).

Client naming and signature rules, and the steps for a new API operation, are
in [CONTRIBUTING.md](CONTRIBUTING.md).

## Releasing

Each package is versioned and released on its own. Bump the version in the
package's `package.json`, merge, then publish a GitHub release tagged
`<package>@<version>` (for example `issuer-server@1.2.0`). Mark pre-releases
(`1.2.0-rc.1`) as pre-release: they publish under the npm tag `next`, releases
under `latest`.

### First release of a package

npm trusted publishing can only be set up for a package that already exists on
the registry, so a placeholder goes first and the real first version goes
through the workflow like every other, with provenance. For each package,
once, before its first release:

1. The repository's `release` environment exists, with a required reviewer and
   the tag rule `issuer-*@*`.
2. An npm owner of the `@andamio` scope publishes a placeholder by hand, from
   an empty directory holding only a `package.json` with the package's name and
   version `0.0.0-placeholder.0`:
   `npm publish --access public --tag placeholder`, then
   `npm deprecate @andamio/<package>@0.0.0-placeholder.0 "Placeholder, not for use"`.
3. Configure the trusted publisher:
   `npm trust github @andamio/<package> --repo Andamio-Platform/issuer-sdk-typescript --file publish.yml --env release --allow-publish`.
4. Release the first version through a GitHub release as above.

## License

[Apache-2.0](LICENSE)
