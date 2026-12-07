// The package's `browser` export. A bundler building for the browser resolves
// the package here, and the bundle throws when it loads. It cannot keep a key
// out of the bundle: the key comes from the caller, so keep it in server-only
// configuration.
const serverOnly = (): never => {
  throw new Error(
    "@andamio/issuer-server runs on a server only: it holds the Issuer API key. " +
      "Use @andamio/issuer-browser in the browser.",
  );
};

// The server entry's runtime names, so a named import links and the importer
// sees the message above, not a missing-export error. The pack check imports
// every one of them under the `browser` condition.
export {
  serverOnly as createIssuer,
  serverOnly as IssuerApiError,
  serverOnly as IssuerConnectionError,
  serverOnly as IssuerError,
  serverOnly as IssuerResponseError,
  serverOnly as isSignInNetwork,
  serverOnly as signIn,
};

serverOnly();
