/** A page's code, by the address it is opened at. Each import is the same
 *  one App.tsx's lazy route makes, so the module map hands both one promise. */
const loaders: [RegExp, () => Promise<unknown>][] = [
  [/^\/$/, () => import("@/pages/Home")],
  // Train is its page under the route that holds its engine: both at once.
  [
    /^\/program$/,
    () =>
      Promise.all([
        import("@/features/program/ProgramEngineRoute"),
        import("@/pages/Program"),
      ]),
  ],
  [/^\/food$/, () => import("@/pages/Food")],
  [/^\/social$/, () => import("@/pages/Social")],
  [/^\/history$/, () => import("@/pages/History")],
  [/^\/program\/plan$/, () => import("@/pages/TrainingPlan")],
  [/^\/program\/lift\/[^/]+$/, () => import("@/pages/LiftSession")],
  [/^\/program\/run\/[^/]+$/, () => import("@/pages/RunSession")],
  [
    /^\/(history|program)\/exercise\/[^/]+$/,
    () => import("@/pages/ExerciseHistory"),
  ],
  [/^\/history\/routes$/, () => import("@/pages/YourRoutes")],
  [/^\/history\/sessions$/, () => import("@/pages/TrainingHistory")],
  [/^\/workout\/[^/]+$/, () => import("@/pages/WorkoutDetail")],
  [/^\/run\/[^/]+$/, () => import("@/pages/RunDetail")],
  [/^\/review$/, () => import("@/pages/WeeklyReview")],
  [/^\/user\/[^/]+$/, () => import("@/pages/UserProfile")],
  [/^\/space\/[^/]+$/, () => import("@/pages/Space")],
  [/^\/league$/, () => import("@/pages/League")],
  [/^\/upgrade$/, () => import("@/pages/Upgrade")],
  [/^\/settings$/, () => import("@/pages/SettingsIndex")],
];

const pending = new Map<RegExp, Promise<unknown>>();

/** Warm only the destination the person is approaching. Opening Home used
 * to import Food and Train immediately, including their closed editors.
 * Failed speculation must not navigate, reload, or prevent a later retry. */
export function preloadTab(path: string): void {
  const match = loaders.find(([address]) => address.test(path));
  if (!match || pending.has(match[0])) return;
  const [address, load] = match;
  pending.set(
    address,
    load().catch(() => {
      pending.delete(address);
    })
  );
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
