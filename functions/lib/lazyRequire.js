"use strict";

/**
 * Defers `require(id)` until a property on the returned namespace is first
 * read, then caches the loaded module for all subsequent accesses.
 *
 * Cloud Functions Gen 1 loads `functions/index.js` once per cold container even
 * though each container serves a single exported function. Deferring handler-
 * only helper modules keeps hot callables (`analyzeFood*`, `completeOnboarding`,
 * `applyProgramCommand`, `getCurrentWeather`) from parsing dozens of unrelated
 * modules on cold start.
 *
 * Pass `require` from the calling file (`lazyRequire(require, "./lib/foo")`)
 * so relative paths resolve against the caller, not this helper.
 */
function lazyRequire(callerRequire, id) {
  let loaded = null;
  const load = () => {
    if (loaded === null) {
      loaded = callerRequire(id);
    }
    return loaded;
  };
  return new Proxy(Object.create(null), {
    get(_target, prop) {
      return Reflect.get(load(), prop);
    },
    has(_target, prop) {
      return prop in load();
    },
    ownKeys() {
      return Reflect.ownKeys(load());
    },
    getOwnPropertyDescriptor(_target, prop) {
      return Object.getOwnPropertyDescriptor(load(), prop);
    },
  });
}

module.exports = { lazyRequire };
