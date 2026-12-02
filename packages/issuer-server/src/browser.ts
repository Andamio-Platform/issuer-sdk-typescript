// The package's `browser` export. A bundler building for the browser resolves
// the package here, so the API key never reaches a browser bundle.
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
};

serverOnly();
