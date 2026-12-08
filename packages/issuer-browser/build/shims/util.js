// Browser stand-in for Node's `util`: the helpers the bundled stream and
// buffer code call at load time or in custom inspection.
function inherits(ctor, superCtor) {
  Object.defineProperty(ctor, "super_", {
    value: superCtor,
    writable: true,
    configurable: true,
  });
  Object.setPrototypeOf(ctor.prototype, superCtor.prototype);
}

function inspect(value) {
  return String(value);
}
inspect.custom = Symbol.for("nodejs.util.inspect.custom");

function deprecate(fn) {
  return fn;
}

function debuglog() {
  return () => {};
}

export { debuglog, deprecate, inherits, inspect };
export default { debuglog, deprecate, inherits, inspect };
