# Manual test: browser signers against a real login and wallet

The unit and smoke tests fake UTXOS's window and the CIP-30 wallet. This page
runs both signers against the real ones, on preprod. It uses the packed
packages, as an integrator would install them, built with Vite.

## Run

Needs Node from `.nvmrc`, a UTXOS project whose allowed origins include
`http://localhost:3001`, and for the wallet steps a CIP-30 wallet extension
(Eternl, Lace, …) on preprod. The sign steps need each connected address to
hold one UTxO of at least 1.2 test ADA on preprod: fund it from the
[testnet faucet](https://docs.cardano.org/cardano-testnets/tools/faucet).

```sh
SOCIAL_PROJECT_ID=<project id> manual-test/run.sh
```

Open http://localhost:3001 and click through the steps. Each result shows in
the page log. The server issues a real `signIn.challenge()`, checks the proof
with `signIn.verify()` from `@andamio/issuer-server`, builds the unsigned
transaction and checks the signed one.

| #   | Step                                                                               | Expected                                  |
| --- | ---------------------------------------------------------------------------------- | ----------------------------------------- |
| S1  | Social: Connect (the window opens twice, once per signer; log in and approve both) | an `addr_test1…` address                  |
| S2  | Social: Sign in                                                                    | `verdict.ok: true`, same address          |
| S3  | Social: Sign tx                                                                    | `bodyUnchanged: true`, `vkeyWitnesses: 1` |
| S4  | Social: Sign tx, then close the window                                             | `signerError: declined`                   |
| W1  | Wallet (pick one): Connect                                                         | the wallet's preprod change address       |
| W2  | Wallet: Sign in                                                                    | `verdict.ok: true`                        |
| W3  | Wallet: Sign tx                                                                    | `bodyUnchanged: true`, `vkeyWitnesses: 1` |
| W4  | Wallet: Sign tx, then decline                                                      | `signerError: declined`                   |
| W5  | Wallet switched to mainnet: Sign tx                                                | `signerError: wrong_network`              |

The transaction spends the connected address's largest preprod UTxO back to
the same address, tokens included, with a fixed 0.2 ADA fee. The server looks
the UTxO up on Koios's public preprod API. The transaction is never submitted.
An address with no UTxO, or none large enough, fails the sign step with a
message saying so.
