// Browser stand-in for Node's `events`: the EventEmitter that readable-stream
// subclasses. The signing path never emits events.
function EventEmitter() {
  this._events = Object.create(null);
}

EventEmitter.prototype.on = function on(type, listener) {
  (this._events[type] ||= []).push(listener);
  return this;
};
EventEmitter.prototype.addListener = EventEmitter.prototype.on;

EventEmitter.prototype.once = function once(type, listener) {
  const wrapper = (...args) => {
    this.removeListener(type, wrapper);
    listener.apply(this, args);
  };
  return this.on(type, wrapper);
};

EventEmitter.prototype.removeListener = function removeListener(
  type,
  listener,
) {
  this._events[type] = (this._events[type] || []).filter((l) => l !== listener);
  return this;
};

EventEmitter.prototype.emit = function emit(type, ...args) {
  const listeners = this._events[type] || [];
  for (const listener of [...listeners]) listener.apply(this, args);
  return listeners.length > 0;
};

EventEmitter.prototype.listenerCount = function listenerCount(type) {
  return (this._events[type] || []).length;
};

EventEmitter.listenerCount = (emitter, type) => emitter.listenerCount(type);
EventEmitter.EventEmitter = EventEmitter;

export { EventEmitter };
export default EventEmitter;
