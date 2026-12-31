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

/** The list and its nested links warm just the section being pressed.
 *  The router uses these same factories so lazyRetry can draw it immediately. */
export const settingsCode = {
  profile: () => import("@/pages/settings/SettingsProfile"),
  "run-plan": () => import("@/pages/settings/SettingsRunPlan"),
  "lift-plan": () => import("@/pages/settings/SettingsLiftPlan"),
  nutrition: () => import("@/pages/settings/SettingsNutrition"),
  "coach-voice": () => import("@/pages/settings/SettingsCoachVoice"),
  "units-appearance": () => import("@/pages/settings/SettingsUnitsAppearance"),
  privacy: () => import("@/pages/settings/SettingsPrivacy"),
  shoes: () => import("@/pages/settings/SettingsShoes"),
  notifications: () => import("@/pages/settings/SettingsNotifications"),
  health: () => import("@/pages/settings/SettingsHealth"),
  "support-legal": () => import("@/pages/settings/SettingsSupportLegal"),
  credits: () => import("@/pages/settings/SettingsCredits"),
  account: () => import("@/pages/settings/SettingsAccount"),
  "recently-deleted-meals": () =>
    import("@/pages/settings/SettingsRecentlyDeleted"),
  pantry: () => import("@/pages/settings/SettingsPantry"),
  widgets: () => import("@/pages/settings/SettingsWidgets"),
  "hidden-posts": () => import("@/pages/settings/SettingsHiddenPosts"),
};

/** A page's code, by the address it is opened at. */
type Loader = [string | RegExp, (() => Promise<unknown>)[]];
const loaders: Loader[] = [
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
  ...Object.entries(settingsCode).map(([slug, load]): Loader => [
    `/settings/${slug}`,
    [load],
  ]),
];

const pending = new Map<string | RegExp, Promise<unknown>>();

/** Warm only the destination the person is approaching. Opening Home used
 * to import Food and Train immediately, including their closed editors.
 * Failed speculation must not navigate, reload, or prevent a later retry. */
export function preloadTab(path: string): Promise<unknown> {
  const match = loaders.find(([address]) =>
    typeof address === "string" ? path === address : address.test(path)
  );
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
  const onIntent = (event: PointerEvent | FocusEvent) => {
    const link =
      event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (!(link instanceof HTMLAnchorElement)) return;
    if (event.type === "focusin" && !link.matches(":focus-visible")) return;
    if (link.origin !== location.origin || link.target === "_blank") return;
    if (!link.pathname.startsWith(base)) return;
    preloadTab(link.pathname.slice(base.length) || "/");
  };
  document.addEventListener("pointerdown", onIntent, { passive: true });
  // On the way down: a dialog's trap stops it on the way up.
  document.addEventListener("focusin", onIntent, true);
  return () => {
    document.removeEventListener("pointerdown", onIntent);
    document.removeEventListener("focusin", onIntent, true);
  };
}
