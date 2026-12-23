/**
 * Back-to-dismiss — context + hooks so the device/browser BACK affordance
 * closes the topmost open overlay instead of navigating the route away.
 *
 * The provider component lives in `BackDismissProvider.tsx` (split out so this
 * file exports only non-components — react-refresh rule). Overlays call
 * `useBackDismiss`; the provider's native backButton listener (Android) calls
 * `dispatchBack`. The provider's header carries the platform scope (native now,
 * web popstate as a fast-follow).
 */
import { createContext, useContext, useEffect, useRef } from "react";

export interface BackDismissApi {
  /** Register a dismisser; returns an unregister fn. The newest registration
   *  is the top of the stack and is invoked first on back (LIFO).
   *  `sticky` (web): the handler INTERCEPTS back without closing the overlay
   *  (e.g. opens a "Leave run?" confirm); the provider re-arms the sentinel so
   *  a second back is trapped too instead of navigating away. */
  register: (handler: () => void, opts?: { sticky?: boolean }) => () => void;
  /** Invoke the topmost dismisser, if any. Returns true when one handled the
   *  back (so the caller must NOT also navigate). The native backButton
   *  listener calls this; the future web popstate handler will too. */
  dispatchBack: () => boolean;
}

export const BackDismissContext = createContext<BackDismissApi | null>(null);

/**
 * Register `onBack` as the back-dismisser while `active` is true. On back, the
 * topmost active dismisser runs (LIFO) and the navigation is swallowed. The
 * handler always sees the latest `onBack` without re-registering.
 *
 * Non-dismissible overlays (forced-choice prompts) should still call this with
 * a NO-OP `onBack` so their presence swallows the back (traps it) rather than
 * letting it navigate the page away.
 *
 * IDEMPOTENCY CONTRACT: `dispatchBack` invokes the top handler but does NOT pop
 * it — the entry is removed when the overlay's own close causes `active→false`.
 * That means a rapid double back-press (two native events before React commits
 * the close) invokes the SAME handler twice. This is deliberate — it absorbs an
 * accidental double-press instead of cascade-closing the overlay beneath — so
 * `onBack` MUST be idempotent (closing an already-closing overlay is a no-op,
 * which every current wiring satisfies via `setOpen(false)`).
 *
 * A NON-DISMISSING handler (e.g. "open a Leave-run? confirm" — it intercepts
 * back but keeps the overlay open) must pass `{ sticky: true }`: on web the
 * first back consumes the overlay's sentinel, so without a re-arm a SECOND back
 * would find no sentinel and navigate the page away. `sticky` tells the
 * provider to re-arm the sentinel after handling, so back stays trapped until
 * the overlay actually closes.
 *
 * No-ops safely when rendered outside a BackDismissProvider (e.g. isolated
 * component tests) so overlays don't need the provider to render.
 */
export function useBackDismiss(
  active: boolean,
  onBack: () => void,
  opts?: { sticky?: boolean }
) {
  const ctx = useContext(BackDismissContext);
  const cb = useRef(onBack);
  useEffect(() => {
    cb.current = onBack;
  });
  const sticky = opts?.sticky ?? false;
  useEffect(() => {
    if (!active || !ctx) return;
    return ctx.register(() => cb.current(), { sticky });
  }, [active, ctx, sticky]);
}

/**
 * Run `then` once the browser's history is back on the page an overlay just
 * closed over. On the web a closing overlay takes its history entry back
 * with `history.back()`, which lands a moment later: a page that replaced
 * its own entry straight away (a saved run keeps its receipt there) would
 * write to the overlay's entry and lose it. With no such entry, as in the
 * iPhone app, it runs at once.
 */
export function afterOverlayLeaves(then: () => void): void {
  const state: unknown = window.history.state;
  const onOverlay =
    typeof state === "object" && state !== null && "__overlayDismiss" in state;
  if (!onOverlay) {
    then();
    return;
  }
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    window.removeEventListener("popstate", run);
    clearTimeout(timer);
    then();
  };
  // A back that never lands must not hold the save.
  const timer = setTimeout(run, 300);
  window.addEventListener("popstate", run);
}

/** Exposes `dispatchBack` (what the native listener calls).
 *
 *  NO production caller today. The provider builds and provides the api
 *  itself, so it never consumes this; the only current consumer is the
 *  test harness, which needs a way to fire a back press. Its doc used to
 *  claim "the provider's interceptor" used it — it does not, and that
 *  false claim is why the export read as live.
 *
 *  Kept rather than deleted because the module header names the real
 *  second consumer: the web popstate handler (platform scope is "native
 *  now, web popstate as a fast-follow"). That handler is what this signature
 *  exists for. Pinned in KNOWN_ORPHAN_EXPORTS until it lands. */
export function useBackDismissController(): BackDismissApi {
  const ctx = useContext(BackDismissContext);
  if (!ctx)
    throw new Error("useBackDismissController must be used within a provider");
  return ctx;
}
