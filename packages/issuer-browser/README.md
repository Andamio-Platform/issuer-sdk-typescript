# @andamio/issuer-browser

Signers for the [Andamio Issuer API](https://github.com/Andamio-Platform/issuer-sdk-typescript):
your users sign in and sign transactions in their own browser, with a
CIP-30 wallet or a social login. Your server builds and submits the
transactions with [`@andamio/issuer-server`](https://www.npmjs.com/package/@andamio/issuer-server),
which holds the API key.

```sh
npm install @andamio/issuer-browser
```

```ts
import { createBrowserWalletSigner } from "@andamio/issuer-browser";

const signer = createBrowserWalletSigner({
  walletId: "eternl",
  network: "mainnet",
});
const { address } = await signer.connect(); // from a click
const proof = await signer.signIn(nonce); // the nonce your server issued
```

The [integration guide](https://github.com/Andamio-Platform/issuer-sdk-typescript/blob/main/docs/integrate.md)
shows the whole flow, server and browser.

## Signers

`createSocialSigner` signs through UTXOS's hosted window; `createBrowserWalletSigner`
through a CIP-30 wallet, by its id on `window.cardano` (the `id` of an entry from
`MeshCardanoBrowserWallet.getInstalledWallets()` in `@meshsdk/wallet`, or a key
of `window.cardano`). Call `connect()`, `signIn()` and `sign()` from
a click: browsers block wallet windows otherwise. Each window needs its own
click, so do slow work, such as building the transaction, before the click
that signs.

`sign()` signs only for the address your server verified at sign-in, the
session's address. Pass it in one of two ways:

- `sign(unsignedTx, { address })`, when sign-in happened on this signer;
- the factory's `address` option, when it is known at creation, as after a
  page reload.

An address passed to `sign()` takes precedence. With neither, `sign()` throws
a `TypeError`. The signer never takes the address from `signIn()`: only your
server knows which address it verified.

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

## What the package contains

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

## License

Apache-2.0
