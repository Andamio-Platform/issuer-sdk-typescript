// The package's `browser` export. A bundler building for the browser resolves
// the package here, so the API key never reaches a browser bundle.
throw new Error(
  "@andamio/issuer-server runs on a server only: it holds the Issuer API key. " +
    "Use @andamio/issuer-browser in the browser.",
);

export {};
