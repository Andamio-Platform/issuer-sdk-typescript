# @andamio/issuer-server

Server client for the [Andamio Issuer API](https://github.com/Andamio-Platform/issuer-sdk-typescript):
typed reads and transaction builds, plus the flows around them: sign-in
check, account get-or-create, submit, and checking that a write landed. It
holds your API key, so it runs on your server only; it throws when loaded in a
browser. Your users sign with [`@andamio/issuer-browser`](https://github.com/Andamio-Platform/issuer-sdk-typescript/tree/main/packages/issuer-browser).

```sh
npm install @andamio/issuer-server@next
```

Node 24 or later.

```ts
import { createIssuer } from "@andamio/issuer-server";

const apiKey = process.env.ANDAMIO_API_KEY;
if (!apiKey) throw new Error("ANDAMIO_API_KEY is not set");

const issuer = createIssuer({ apiKey }); // calls https://mainnet.api.andamio.io

const { data } = await issuer.config(); // the key's network and login project
```

The [integration guide](https://github.com/Andamio-Platform/issuer-sdk-typescript/blob/main/docs/integrate.md)
shows the routes your server adds, sign-in, accounts, a transaction from build
to landed, the errors, and versioning.

## License

Apache-2.0
