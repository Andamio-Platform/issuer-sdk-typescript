# @andamio/issuer-browser

Browser signers for the Andamio Issuer API, part of the
[Issuer SDK](https://github.com/Andamio-Platform/issuer-sdk-typescript): your users sign in and sign transactions in their own browser, with a
CIP-30 wallet or a social login. Your server builds and submits the
transactions with [`@andamio/issuer-server`](https://github.com/Andamio-Platform/issuer-sdk-typescript/tree/main/packages/issuer-server),
which holds the API key.

```sh
npm install @andamio/issuer-browser@next
```

```ts
import { createBrowserWalletSigner } from "@andamio/issuer-browser";

const signer = createBrowserWalletSigner({
  walletId: "eternl",
  network: "mainnet",
});
await signer.connect(); // from a click
const proof = await signer.signIn(nonce); // the nonce your server issued
```

The [integration guide](https://github.com/Andamio-Platform/issuer-sdk-typescript/blob/main/docs/integrate.md)
shows the whole flow, server and browser.

## Entry points

`@andamio/issuer-browser` exports both signers. Importing from it includes the
UTXOS SDK, even in an app that uses only the browser-wallet signer. An app
that uses one signer can import from a subpath instead:

```ts
import { createSocialSigner } from "@andamio/issuer-browser/social";
import { createBrowserWalletSigner } from "@andamio/issuer-browser/browser-wallet";
```

`/browser-wallet` leaves out the social signer and the UTXOS SDK. `/social`
leaves out the browser-wallet signer, but still includes the Mesh wallet code,
because the UTXOS SDK depends on it. Each entry point also exports
`SignerError` and the shared types (`Signer`, `Network`, ...), and
`SignerError` is the same class from every entry point, so `instanceof` works
whichever you import it from.

## Signers

`createSocialSigner` signs through UTXOS's hosted window; `createBrowserWalletSigner`
through a CIP-30 wallet, by its id on `window.cardano` (the `id` of an entry from
`MeshCardanoBrowserWallet.getInstalledWallets()` in `@meshsdk/wallet`, or a key
of `window.cardano`). The social signer opens a window on every
`connect()`, `signIn()` and `sign()`, and browsers block a window that does not
open from a click, one window per click: call each from its own click, and do
slow work, such as building the transaction, before the click that signs.
Calling the browser-wallet signer the same way keeps one flow for both.

`sign()` signs only for the address your server verified at sign-in, the
session's address. Pass it in one of two ways:

- `sign(unsignedTx, { address })`;
- the factory's `address` option, when it is known at creation.

An address passed to `sign()` takes precedence. With neither, `sign()` throws
a `TypeError`. The signer never takes the address from `signIn()`: only your
server knows which address it verified.

`connect()` returns `{ address, addresses }`: `address` is the wallet's change
address, and `addresses` is every bech32 address it holds, the used addresses
and the change address, once each.

`signIn(nonce)` signs with the change address. To sign with another address
the wallet holds, pass it: `signIn(nonce, { address })`. A wallet that does not
hold it fails with `wrong_address`, before anything is signed.

`disconnect()` signs the wallet out, and a later `connect()` starts again:

- Social signer: ends the login session in UTXOS's window. It opens a window,
  so run it from a click. The signer must be connected first (after a reload,
  `connect()`, then `disconnect()`), or it throws `not_connected`. If it fails,
  for example with `popup_blocked` or `declined`, the signer stays connected.
- Browser-wallet signer: CIP-30 has no disconnect, so this only makes the
  signer forget the enabled wallet. The wallet may still list your site as
  connected. It opens no window, and fails only with `busy` while another
  call is open.

Either way, `disconnect()` does not end your app's own session: sign the user
out on your server as well.

A factory given a `network` other than `mainnet` or `preprod` throws a
`TypeError`. A failed call throws a `SignerError` with a `code`:

| Code            | Meaning                                                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `declined`      | The user closed or declined the wallet's prompt. Retryable.                                                              |
| `popup_blocked` | Social signer only: the browser blocked UTXOS's window. Retry from a click.                                              |
| `busy`          | Another call on this signer is still open. That call is unaffected. If the wallet never answers it, create a new signer. |
| `wrong_network` | The wallet is on another network than the signer's.                                                                      |
| `wrong_address` | The wallet does not hold the session's address, or the address passed to `signIn()`.                                     |
| `not_connected` | `signIn()` or `sign()` before a successful `connect()`; `disconnect()` on the social signer likewise.                    |
| `refused`       | Any other wallet failure. Handle codes you don't know, which later versions may add, as this.                            |

A browser wallet reports only mainnet or "a test network", so one on preview
passes the `preprod` check; its transaction then fails at submit.

## What the package contains

The package builds to ES modules with their dependencies inlined (the UTXOS
SDK, Mesh's wallet and Cardano serialization, cardano-sdk), so it needs no
bundler setup, aliases or polyfills. Three entry points (`dist/index.js`,
`dist/social.js` and `dist/browser-wallet.js`) share code in `dist/chunks/`.
`dist/THIRD_PARTY_NOTICES.md` lists every bundled package with its version and
licence, and a `.map` file beside each `.js` file maps it back to their
sources.

Because those packages are inlined, `npm audit` in your project does not list
them. This repository's CI audits every package in the bundle and fails on a
high or critical advisory.

If your app also uses Mesh, it gets a second copy of it. That costs bundle size
only: the signers take and return strings (CBOR hex and bech32), so no object
from one copy reaches the other.

## License

Apache-2.0
