# Integrating the Issuer SDK

This guide adds the Issuer API to a web app: users sign in with a Cardano
wallet or a social login, get an Andamio account, and sign the transactions
your app builds for them. The code it describes is in
[`examples/routes.ts`](examples/routes.ts) (your server) and
[`examples/browser.ts`](examples/browser.ts) (your page); both are typechecked
against the SDK on every change. The API's full reference, with every
operation, field and error code, is its OpenAPI description,
[`contract/issuer_swagger.json`](../contract/issuer_swagger.json).

## How the parts fit

```
browser ── @andamio/issuer-browser ──▶ your server's routes ── @andamio/issuer-server ──▶ Issuer API
          (wallet, social login)                              (holds the API key)
```

- **Your server** holds the API key and calls the Issuer API through
  `@andamio/issuer-server`. The key acts for your project and spends its
  transaction allocation: it never reaches a browser. Andamio pays every
  transaction's network fee, so your users need no ADA.
- **Your page** uses `@andamio/issuer-browser` to sign: a sign-in nonce, and
  the transactions your server builds. It talks only to your server.
- **Your routes** connect the two. The SDK does not ship them, because they
  depend on your framework and your session store; this guide shows what each
  one does.

The Issuer API sends no CORS headers, so a browser cannot call it directly.

### Terms

- **Wallet, address:** a Cardano wallet holds keys; an address is where it
  receives funds and what it signs for. A user proves they hold an address by
  signing with its key.
- **CIP-30:** the standard interface browser wallet extensions (Eternl, Lace,
  …) offer to web pages, on `window.cardano`.
- **Account, alias:** an Andamio account belongs to a wallet address and is
  named by its alias, 1 to 31 ASCII characters. An address can hold several.
- **Course, credential:** a course offers credentials. A credential is
  identified by its course and its `credential_hash`; a learner submits
  evidence for one, a teacher accepts it, and the learner then claims the
  credential.
- **Build, unsigned and signed transaction:** your server asks the API to
  build a transaction for a write (an unsigned transaction, as hex). The
  user's wallet signs it, adding a witness (the signature), and your server
  submits the signed transaction.
- **Landed:** a write is done when its transaction is on chain and shows in
  the API's reads.

## Setup

You need an Andamio Issuer account: the Issuer app at
[issuer.andamio.io](https://issuer.andamio.io) gives you its API key, in the
dashboard's settings. Only an account admin can reveal the key, and it is
shown once: store it before you reveal it. Social login works only on the
sign-in domain you set there.

The packages are in beta, published under the npm tag `next`, so install them
with `@next`. The API may still change before `1.0.0`.

```sh
npm install @andamio/issuer-server@next   # on the server
npm install @andamio/issuer-browser@next  # in the page's bundle
```

Node 24 or later on the server.

```ts
import { createIssuer } from "@andamio/issuer-server";

const apiKey = process.env.ANDAMIO_API_KEY;
if (!apiKey) throw new Error("ANDAMIO_API_KEY is not set");

const issuer = createIssuer({ apiKey });
```

- The client calls the Issuer API on Cardano mainnet,
  `https://mainnet.api.andamio.io`. Pass `baseUrl` only to reach it another
  way, such as through your own proxy: the origin without `/issuer/v1`, which
  the SDK adds.
- `issuer.config()` returns the network as `data.network_id`, together with
  the social login's project id as `data.project_id`. Your page needs both to
  create its signer (`getConfig` in the example).
- `@andamio/issuer-server` throws when it loads in a browser. Browser code that
  needs its types imports them with `import type`.

### Reading responses

A read returns the API's response body unchanged, with the payload under
`data`. A build returns its body with `pending` added (see
[a transaction](#a-transaction)); `submit`, `check`, `wait` and
`accounts.getOrCreate` return results of their own, described below.

```ts
const { data } = await issuer.courses.get({ course_id });
```

Page-numbered lists also have `meta.pagination`, and an `all()` that walks
every page:

```ts
for await (const learner of issuer.courses.learners.all({ course_id })) {
  // ...
}
```

`accounts.activity` is cursor-paged: pass the response's
`meta.pagination.next_cursor` as `cursor` to get the next page.

### What the client offers

| Group              | Methods                                                                                                                                               |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| top level          | `config`, `quota`, `submit`, `check`, `wait`                                                                                                          |
| `issuer.courses`   | `list`, `get`, `learners`, `teachers`, `teacherStats`, `issuances`                                                                                    |
| `issuer.addresses` | `accounts`: the accounts an address holds                                                                                                             |
| `issuer.accounts`  | `availability`, `getOrCreate`, and one account's `courses`, `credentials`, `submissions`, `reviews`, `activity`                                       |
| `issuer.build`     | `createCourse`, `manageTeachers`, `createCredentials`, `removeCredentials`, `submitEvidence`, `updateEvidence`, `approveEvidence`, `claimCredentials` |

Each method takes the operation's input as the reference describes it, and
its types are generated from that reference. A few facts the names do not
show:

- Reads return only what belongs to courses your key holds. The course list
  and an account's reads (`issuer.accounts.*`) leave other courses out, and
  return an empty list when none is left. A read of one course (`courses.get`,
  `learners`, `teachers`, `teacherStats`, `issuances`) answers 404
  `COURSE_NOT_FOUND` for a course your key does not hold.
- `courses.learners` lists learners still working in the course. A learner who
  claimed a credential moves to `courses.issuances`.
- `accounts.activity` reads one account's activity; there is no course-wide
  feed.
- `build.approveEvidence` accepts evidence only, and a batch is all or
  nothing: if one learner has no open submission, no learner is accepted.

## Sign-in

Sign-in proves to your server that the user holds a wallet address. Your own
login says who the user is in your app; this says which wallet is theirs.
Never trust an address the browser sends without it: anyone could send
another user's address.

1. **Challenge** (`postChallenge`): `signIn.challenge({ domain })` returns a
   nonce that names your site and expires after five minutes. `domain` is
   your site's domain, the sign-in domain set in the Issuer app. The wallet
   shows the text it signs, domain included, to the user. The text reads
   `<domain> asks you to sign in. <statement> Nonce: <hex>`; pass
   `statement` to say what signing in is for, in place of the default "This
   proves the wallet is yours and moves no funds.". Keep the nonce in the
   user's session and send `nonce` to the page.
2. **Sign** (page, `connectWallet` then `signIn`): `signer.connect()`, then
   `signer.signIn(nonce)`. Each may open a window, so each runs from its own
   click (see [the signers](#the-signers)). `signIn` signs with the wallet's
   change address; to sign with another address the wallet holds, pass
   `signIn(nonce, { address })`, and a wallet that does not hold it fails with
   `wrong_address`. `connect()` returns every address the wallet holds as
   `addresses`, next to the change `address`.
3. **Verify** (`postVerify`): remove the nonce from the session first, so each
   nonce is tried once, then `signIn.verify(proof, issued, { network })`. On
   `ok`, give the session a new ID (your framework's session regeneration), so
   an ID set before sign-in is not signed in, and store `result.address` in
   it.

`verify` never throws for a bad proof. It returns `ok: false` with a reason:

| Reason                | Meaning                                                     |
| --------------------- | ----------------------------------------------------------- |
| `expired`             | The nonce's time ran out. Start again with a new challenge. |
| `nonce_mismatch`      | The wallet signed another text than this session's nonce.   |
| `malformed`           | The proof is not a signature the SDK can read.              |
| `bad_signature`       | The signature does not verify.                              |
| `address_mismatch`    | The signing key does not belong to the address sent.        |
| `unsupported_address` | Not an address with a key payment part (a script address).  |
| `wrong_network`       | The address is on another network than the key.             |

Pass `network` from `config()`, checked with `isSignInNetwork`.

## The account

An address can hold several Andamio accounts, each named by an alias the user
picks (1 to 31 ASCII characters).
`issuer.accounts.getOrCreate({ address, alias })` (`postAccount`) returns:

| Status    | Meaning                                                                                    | Next                                                                                          |
| --------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| `exists`  | The address already has an account. `alias` is its alias, `accounts` every alias it lists. | Use it; with more than one in `accounts`, let the user choose.                                |
| `taken`   | Another address holds that alias.                                                          | Ask for another alias.                                                                        |
| `created` | The create was sent. `pending` describes it.                                               | Poll the status route; use the account once it has landed.                                    |
| `unknown` | The create may or may not have been sent.                                                  | Poll the status route. If it stalls, call `getOrCreate` again: it looks the address up first. |

When the address lists any account, `getOrCreate` creates nothing. `alias` is
the requested alias if the address lists it, else its first account;
`accounts` lists them all, in the API's order, so an address with several
can offer the user the choice. A build for an account that has not landed yet
fails with 404 `ALIAS_NOT_FOUND`. `issuer.accounts.availability({ alias })`
checks an alias before you send it.

Andamio builds, pays for and submits the account's transaction itself: the
user signs nothing. Each account created draws one unit of your project's
account allocation; with none left, `getOrCreate` throws `IssuerApiError`
402 `QUOTA_EXHAUSTED`. When Andamio could not build or sponsor the create, it
throws 502 `BAD_GATEWAY`: nothing was submitted or charged, so call
`getOrCreate` again after a minute.

## A transaction

Every write is the same four steps. The example uses an evidence submission;
the other builds (`issuer.build.createCourse`, `approveEvidence`,
`claimCredentials`, …) work the same way.

1. **Build** (`postEvidence`): `issuer.build.<verb>(input)` returns
   `unsigned_tx` and `pending`, a small record of the write. Keep `pending` on
   your server, in the session or your database, and send `unsigned_tx` to
   the page. `alias` is always the signed-in user's account. Keep one write in
   flight per user: a new build must not replace a write already sent.
   Checking that no write was sent and marking one as sent must be one atomic
   step in your session store, or two requests can both send a write. The example also gives each
   build an ID that the submit sends back, so a transaction signed from a
   build that another tab replaced is refused.
2. **Sign** (page, `signAndSubmit`): `signer.sign(unsignedTx, { address })`
   returns the signed transaction, for the address the server verified. Run it
   from a click after the build has returned: a build can take longer than a
   browser lets a click open a window (see [the signers](#the-signers)).
3. **Submit** (`postSubmit`): `issuer.submit(signedTx, pending)`.
4. **Status** (`getStatus`): `issuer.check(pending)` reads once whether the
   write landed. The page polls this route (`resume` in the example), on page
   load too, so a reload or a failed poll never asks the user to sign a write
   already sent.

Evidence is written on chain: `evidence_info` is public and permanent, at most
140 ASCII characters. Send a hash of the evidence (the example sends its
SHA-256) or a public URL, never the text itself, and keep the text in your own
database. Anyone can check a guess against a hash: for an answer short enough
to guess, hash it with a random salt you keep beside it.

A learner's path through a course:

1. `submitEvidence` for a credential. The first submission enrols the learner
   in the course.
2. `updateEvidence` replaces evidence that is still open. Pass the
   `credential_hash` of the open submission: the API updates whichever
   submission is open, and the SDK uses the hash to find the write. A teacher
   can only accept evidence, so a teacher who wants changes leaves it open.
3. A teacher's `approveEvidence` accepts it.
4. `claimCredentials`, signed by the learner, claims every credential they
   earned in the course and ends their enrolment.

`accounts.submissions` and `accounts.credentials` show where a learner is.

### What `submit` returns

`submit` does not throw for an outcome you can act on. It returns:

| Result                         | Meaning                                                                              | Next                                                                                            |
| ------------------------------ | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| `submitted`                    | Sent. `pending` now carries `tx_hash`.                                               | Keep the new `pending`; poll status.                                                            |
| `unknown`                      | It may have been sent: no answer, a server error, or a second submit of the build.   | Keep `pending`; poll status. **Do not submit again.**                                           |
| `refused`, `rebuild: true`     | The build cannot be used (`BUILD_EXPIRED`, `BUILD_NOT_FOUND`, `TRANSACTION_FAILED`). | Build again; for a transaction too large, with less content.                                    |
| `refused`, `MISSING_SIGNATURE` | The transaction was not signed.                                                      | Sign the same build and submit again.                                                           |
| `refused`, `QUOTA_EXHAUSTED`   | The project's allocation is used up.                                                 | Tell the user. The build stays usable until the API expires it: submit it again after a top-up. |
| `refused`, `ACCOUNT_DISABLED`  | The project's account is disabled, or the key has no account.                        | Tell the user; nothing to retry.                                                                |

`QUOTA_EXHAUSTED` usually comes at submit, after the user has signed:
allocation is drawn when a write is submitted, not when it is built. Some
builds throw it first (`IssuerApiError` 402): a course creation when its
allocation is used up, and the builds on the way to a credential approval
(teachers, credentials, evidence, approval) when the credential-approval
allocation is. The API's reference gives the rule per operation; account
creation draws on an allocation of its own. To tell the user before they
sign, read what is left with `issuer.quota()` before building.

`submit` throws `IssuerApiError` only when nothing was sent: 400 (not a valid
transaction), 401 or 403 (the API key), 503 with an error code (the key could
not be checked), or another 4xx. A server error that may have come after the
send is `unknown`. So is one that came before it, which the SDK cannot tell
apart: the user then waits for the write to stall (10 minutes in the example)
before building it again.

### Waiting for a write

A submitted write takes some time to show in the API's reads. Two ways to wait:

- **`check(pending)`** reads once and returns `landed` or `pending`. Use it in
  a web app: the page polls a status route, and no server request stays open
  for minutes. The page polls every 5 seconds; the example's status route
  ends a write that has not landed after 10 minutes as `stalled`, so the user
  can build it again.
- **`wait(pending, { intervalMs, timeoutMs })`** calls `check` until the write
  lands or the timeout passes (defaults: 5 s, 10 min). Use it in scripts and
  jobs. It returns `landed`, or `stalled` when the write did not show by the
  deadline. It retries a temporary failure of `check` and throws any other;
  if the last check before the deadline fails, it throws that error instead
  of returning `stalled`. Keep the default timeout: a write that has not shown
  after it has almost certainly failed. A sent transaction has no deadline on
  chain, though, and can still land late, so call `check` once more before
  building it again.

A write landed when it shows in the reads: an account in its address's
accounts, any other write in the signed-in user's activity. A pending record
with a `tx_hash` (after `submitted`) matches that transaction only. Without
one (after `unknown`), it matches by the write's kind, the user and the time;
for a course creation, a teacher change or a claim, that is any write of the
same kind on the course, so two of them in flight can match one landing.

## Errors

The server package throws three errors of its own, all subclasses of
`IssuerError`. Two others are not: a `TypeError` for an argument it cannot use
(a path parameter, `wait` options, a pending record of another version),
thrown before any request, and the signal's `reason` when you abort a call.

| Error                   | When                                                                       | Fields                                   |
| ----------------------- | -------------------------------------------------------------------------- | ---------------------------------------- |
| `IssuerApiError`        | The API answered with an error status.                                     | `status`, `code`, `message`, `requestId` |
| `IssuerResponseError`   | The API answered with a body the SDK cannot use.                           | `status`, `requestId`                    |
| `IssuerConnectionError` | No answer: network failure or timeout. A POST may still have taken effect. | `cause`                                  |

- Branch on `code`, never on `message`. The codes are in the API's reference.
- `code` is `null` when the answer did not come from the API: a proxy, a
  network edge refusing too many requests, an HTML error page. Treat it as
  temporary.
- Show `requestId` to the user, or log it. It is how Andamio support finds the
  request.
- A 401, or a 403 other than `COURSE_NOT_AUTHORIZED`, is about your API key,
  not the user: answer your page with a server error. A 402
  (`QUOTA_EXHAUSTED`, `ACCOUNT_DISABLED`) and a 403 `COURSE_NOT_AUTHORIZED` (a
  course your account does not hold) are for the user to see (`errorReply` in the
  example).
- The SDK sends each request once and never retries. Never retry a submit:
  check the pending write instead. A build or a read can be retried; if you
  pass `createIssuer` a `fetch` that retries, it must not retry POSTs.

### The signers

`@andamio/issuer-browser` has two signers: `createBrowserWalletSigner` for a
CIP-30 wallet extension (Eternl, Lace, …) and `createSocialSigner` for a
social login through UTXOS. Both take the `network` from your config route;
the social signer also takes the social login's project id, `project_id` from
`config()`, as `socialProjectId`. An app that uses one of them can import from
`@andamio/issuer-browser/social` or `@andamio/issuer-browser/browser-wallet`;
the browser-wallet entry leaves out the UTXOS SDK.

One signer serves the whole session. It signs transactions only for the
address your server verified at sign-in: pass it as
`sign(unsignedTx, { address })`. After a page reload the page has a new signer
that is not connected: create it, read the session's address from your server
(`getSession` in the example), call `connect()` from a click (`reconnect`),
then `sign(unsignedTx, { address })` from the next.

With social login, `connect()`, `signIn()` and `sign()` each open a window.
Browsers block a window that does not open soon after a click, and each
window uses up its click, so each call runs from its own click, and slow work
such as a build happens before the click that signs. A user's first write
takes three clicks (connect, sign in, sign), each later write one, and a page
reload one more to connect again. The example calls the browser-wallet signer
the same way, so one flow serves both.

`disconnect()` signs the wallet out. On the social signer it opens a window
to end the login session, so run it from a click; the signer must be
connected first (after a reload, `connect()` then `disconnect()`), and it
stays connected if the call fails. On the browser-wallet signer it only
forgets the enabled wallet, which may still list your site as connected.

A failed call throws a `SignerError`; its codes are in the
[`@andamio/issuer-browser` README](../packages/issuer-browser/README.md).
`declined` (the user closed the window) is the one to expect.

## Versioning

- The SDK's major version follows the Issuer API's: `1.x` is for
  `/issuer/v1`. Minor and patch versions are the SDK's own.
- Releases are on npm's `latest` tag. Pre-releases, such as support for an API
  change not yet live, are on `next`.
- Each package is versioned on its own. Use the same major of both.
