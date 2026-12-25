import { loadAhead } from "./lazyRetry";

/** The code of each page a tab opens, and of the pages under them. App.tsx
 *  draws a page from the same function (`lazyRetry(pageCode.Food)`), which is
 *  how one fetched here is known there to have come. */
export const pageCode = {
  ProgramEngineRoute: () => import("@/features/program/ProgramEngineRoute"),
  Home: () => import("@/pages/Home"),
  Program: () => import("@/pages/Program"),
  Food: () => import("@/pages/Food"),
  Social: () => import("@/pages/Social"),
  History: () => import("@/pages/History"),
};

const loaders: Record<string, (() => Promise<unknown>)[]> = {
  "/": [pageCode.Home],
  // Train is its page under the route that holds its engine: both at once.
  "/program": [pageCode.ProgramEngineRoute, pageCode.Program],
  "/food": [pageCode.Food],
  "/social": [pageCode.Social],
  "/history": [pageCode.History],
};

const pending = new Map<string, Promise<unknown>>();

/** Warm only the destination the person is approaching. Opening Home used
 * to import Food and Train immediately, including their closed editors.
 * Failed speculation must not navigate, reload, or prevent a later retry. */
export function preloadTab(path: string): Promise<unknown> {
  const load = loaders[path];
  if (!load) return Promise.resolve();
  let code = pending.get(path);
  if (!code) {
    code = Promise.all(load.map(loadAhead)).catch(() => {
      pending.delete(path);
    });
    pending.set(path, code);
  }
  return code;
}

/** How long the first page has to itself before the other tabs' code is
 *  fetched, and the pause between one tab and the next. */
export const WARM_TABS_AFTER_MS = 2_000;
const WARM_TABS_GAP_MS = 250;

let warming = false;

/**
 * Fetch the other tabs' code once the first page has been up for a moment,
 * one tab at a time. A tab opened before its code is here draws a
 * placeholder, and React then holds the page back until the placeholder has
 * been up for 300 ms, however soon the code arrives: a third of a second on
 * the first visit to each tab, every time the app is opened.
 */
export function warmTabs(paths: readonly string[]): void {
  if (warming) return;
  warming = true;
  const left = [...paths];
  const next = () => {
    const path = left.shift();
    if (path === undefined) return;
    void preloadTab(path).then(() => setTimeout(next, WARM_TABS_GAP_MS));
  };
  setTimeout(next, WARM_TABS_AFTER_MS);
}
