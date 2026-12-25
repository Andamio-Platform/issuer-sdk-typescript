# Andamio Issuer SDK for TypeScript

TypeScript SDK for the Andamio Issuer API. Two packages:

| Package                   | Runs in              | What it does                                                                                                                                                           |
| ------------------------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@andamio/issuer-server`  | Your server          | Typed client for the Issuer API reads and builds, plus the flows a transaction needs: sign-in check, account get-or-create, submit, check and wait. Holds the API key. |
| `@andamio/issuer-browser` | Your users' browsers | Signers for social login and browser wallets: sign in, and sign transactions with the user's own wallet.                                                               |

`@andamio/issuer-server` throws when it loads in a browser. Browser code that
needs its types imports them with `import type`, which leaves no import of the
package behind.

Status: beta. Both packages are published under the npm tag `next`, so
install them with `@next`. The API may still change before `1.0.0`.

**[Integration guide](docs/integrate.md)**: the routes your server adds, sign-in,
accounts, a transaction from build to landed, errors and versioning.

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
[manual-test](manual-test/README.md).

Client naming and signature rules, and the steps for a new API operation, are
in [CONTRIBUTING.md](CONTRIBUTING.md).

## Releasing

Each package is versioned and released on its own. Bump the version in the
package's `package.json`, merge, then publish a GitHub release tagged
`<package>@<version>` (for example `issuer-server@1.2.0`). Mark pre-releases
(`1.2.0-rc.1`) as pre-release: they publish under the npm tag `next` without an
approval. A stable release publishes under `latest`, after a second person
approves the run.

### First release of a package

npm trusted publishing can only be set up for a package that already exists on
the registry, so a placeholder goes first and the real first version goes
through the workflow like every other, with provenance. For each package,
once, before its first release:

1. The repository's `release` and `release-approval` environments exist, both
   with the tag rule `issuer-*@*`, and `release-approval` with a required
   reviewer who can't be the person releasing.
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
