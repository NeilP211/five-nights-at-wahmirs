// loading.js - one place that knows whether the game's files are in. Every
// model, texture and environment map that goes through a three.js loader is
// counted (assets.js hooks the default LoadingManager), and anything else that
// has to finish before play can be added with loading.track(promise).
//
//   loading.progress        0..1, never goes down
//   loading.done            true once everything counted so far has arrived
//   loading.ready           Promise, resolves (never rejects) at that moment
//   loading.failed          urls and labels that did not load
//   loading.onChange(fn)    fn(loading) now and on every change; returns an
//                           unsubscribe function
//   loading.track(promise, label)  count a promise as one more file
//
// "Done" waits for a short quiet spell with nothing pending, because one file
// finishing often starts the next (a model starts its textures). Nothing here
// imports three.js or touches the DOM, so node tests can load it.

const QUIET_MS = 120;

let started = 0, finished = 0;
let quiet = null;
let resolveReady;
const listeners = new Set();

function changed() {
  const p = started ? finished / started : 0;
  if (!loading.done) loading.progress = Math.max(loading.progress, Math.min(p, 0.99));
  for (const fn of listeners) fn(loading);
}

function settle() {
  quiet = null;
  if (loading.done || finished < started) return;
  loading.done = true;
  loading.progress = 1;
  changed();
  resolveReady(loading);
}

function begin() {
  started++;
  if (quiet) { clearTimeout(quiet); quiet = null; }
  changed();
}

function end() {
  finished++;
  changed();
  if (finished >= started && !quiet) quiet = setTimeout(settle, QUIET_MS);
}

export const loading = {
  progress: 0,
  done: false,
  failed: [],
  ready: new Promise((resolve) => { resolveReady = resolve; }),

  get pending() { return started - finished; },

  onChange(fn) {
    listeners.add(fn);
    fn(loading);
    return () => listeners.delete(fn);
  },

  // count a promise as one more thing to wait for; returns the same promise
  track(promise, label = 'task') {
    begin();
    promise.then(end, () => { loading.failed.push(label); end(); });
    return promise;
  },

  // count everything a three.js LoadingManager loads from now on
  watch(manager) {
    const { itemStart, itemEnd, itemError } = manager;
    manager.itemStart = (url) => { begin(); itemStart(url); };
    manager.itemEnd = (url) => { end(); itemEnd(url); };
    manager.itemError = (url) => { loading.failed.push(String(url)); itemError(url); };
  },
};
