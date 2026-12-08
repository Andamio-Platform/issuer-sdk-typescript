// Browser stand-in for Node's `process`, injected wherever the bundled code
// reads it (readable-stream checks `process.browser`). `versions` has no `node`
// key, so code that checks for Node takes its browser path.
const process = {
  browser: true,
  env: { NODE_ENV: "production" },
  platform: "browser",
  version: "",
  versions: {},
  argv: [],
  cwd: () => "/",
  nextTick: (callback, ...args) => queueMicrotask(() => callback(...args)),
};

export { process };
