import { loadAhead } from "./lazyRetry";

/** The code of each page a link or a tab opens. App.tsx draws a page from the
 *  same function (`lazyRetry(pageCode.Food)`), which is how one fetched here
 *  is known there to have come. */
export const pageCode = {
  ProgramEngineRoute: () => import("@/features/program/ProgramEngineRoute"),
  Home: () => import("@/pages/Home"),
  Program: () => import("@/pages/Program"),
  Food: () => import("@/pages/Food"),
  Social: () => import("@/pages/Social"),
  History: () => import("@/pages/History"),
  TrainingPlan: () => import("@/pages/TrainingPlan"),
  LiftSession: () => import("@/pages/LiftSession"),
  RunSession: () => import("@/pages/RunSession"),
  ExerciseHistory: () => import("@/pages/ExerciseHistory"),
  YourRoutes: () => import("@/pages/YourRoutes"),
  TrainingHistory: () => import("@/pages/TrainingHistory"),
  WorkoutDetail: () => import("@/pages/WorkoutDetail"),
  RunDetail: () => import("@/pages/RunDetail"),
  WeeklyReview: () => import("@/pages/WeeklyReview"),
  UserProfile: () => import("@/pages/UserProfile"),
  Space: () => import("@/pages/Space"),
  League: () => import("@/pages/League"),
  Upgrade: () => import("@/pages/Upgrade"),
  SettingsIndex: () => import("@/pages/SettingsIndex"),
};

/** A page's code, by the address it is opened at. */
const loaders: [RegExp, (() => Promise<unknown>)[]][] = [
  [/^\/$/, [pageCode.Home]],
  // Train is its page under the route that holds its engine: both at once.
  [/^\/program$/, [pageCode.ProgramEngineRoute, pageCode.Program]],
  [/^\/food$/, [pageCode.Food]],
  [/^\/social$/, [pageCode.Social]],
  [/^\/history$/, [pageCode.History]],
  [/^\/program\/plan$/, [pageCode.TrainingPlan]],
  [/^\/program\/lift\/[^/]+$/, [pageCode.LiftSession]],
  [/^\/program\/run\/[^/]+$/, [pageCode.RunSession]],
  [/^\/(history|program)\/exercise\/[^/]+$/, [pageCode.ExerciseHistory]],
  [/^\/history\/routes$/, [pageCode.YourRoutes]],
  [/^\/history\/sessions$/, [pageCode.TrainingHistory]],
  [/^\/workout\/[^/]+$/, [pageCode.WorkoutDetail]],
  [/^\/run\/[^/]+$/, [pageCode.RunDetail]],
  [/^\/review$/, [pageCode.WeeklyReview]],
  [/^\/user\/[^/]+$/, [pageCode.UserProfile]],
  [/^\/space\/[^/]+$/, [pageCode.Space]],
  [/^\/league$/, [pageCode.League]],
  [/^\/upgrade$/, [pageCode.Upgrade]],
  [/^\/settings$/, [pageCode.SettingsIndex]],
];

const pending = new Map<RegExp, Promise<unknown>>();

/** Warm only the destination the person is approaching. Opening Home used
 * to import Food and Train immediately, including their closed editors.
 * Failed speculation must not navigate, reload, or prevent a later retry. */
export function preloadTab(path: string): Promise<unknown> {
  const match = loaders.find(([address]) => address.test(path));
  if (!match) return Promise.resolve();
  const [address, load] = match;
  let code = pending.get(address);
  if (!code) {
    code = Promise.all(load.map(loadAhead)).catch(() => {
      pending.delete(address);
    });
    pending.set(address, code);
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

/**
 * Fetch a page's code as a finger lands on a link to it. The tap itself is
 * 80 to 150 ms later, which on a phone is most of the fetch, so the page is
 * often there with no placeholder between. One listener on the document, so
 * no link has to ask for it. Returns the way to stop.
 */
export function preloadPressedLinks(): () => void {
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  const onPointerDown = (event: PointerEvent) => {
    const link =
      event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (!(link instanceof HTMLAnchorElement)) return;
    if (link.origin !== location.origin || link.target === "_blank") return;
    if (!link.pathname.startsWith(base)) return;
    preloadTab(link.pathname.slice(base.length) || "/");
  };
  document.addEventListener("pointerdown", onPointerDown, { passive: true });
  return () => document.removeEventListener("pointerdown", onPointerDown);
}
