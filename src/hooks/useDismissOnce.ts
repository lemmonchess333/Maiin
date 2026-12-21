import { useState, useSyncExternalStore } from "react";
import { useUidForStorageKey } from "@/lib/auth";
import { readString, subscribeLocalStore, writeString } from "@/lib/localStore";

/**
 * Generic dismiss-once primitive backed by localStorage.
 *
 * Six+ inline copies of the same pattern were scattered across
 * banners and tip surfaces (WelcomeBackCard, ContextualTipBanner,
 * DeloadBanner, etc.) — each with a slightly different storage key
 * prefix and slightly different try/catch wrapping. Consolidated
 * here so:
 *
 *   - The localStorage access is safe in Safari private mode (try/
 *     catch around both read and write; quota errors are swallowed
 *     because dismissal persistence is a nice-to-have, not load-
 *     bearing).
 *   - The SSR / no-window guard happens in one place.
 *   - Future banner authors get the right behaviour by default.
 *
 * Pass a stable `key` per dismissal surface. Do NOT put the uid in it —
 * see below. Examples:
 *   - "wb-dismissed:2026-05-27" (per-day welcome card)
 *   - "tropos-home-tip-dismissed:race-progress" (per-tip banner)
 *   - "tropos-pgm-deload-dismissed:2026-W21" (per-week deload note)
 *
 * The boolean second element is the in-memory state — the hook
 * re-renders the consumer once on dismiss, then never again.
 *
 * The first-use guide's "seen" flags are dismissals too (`useGuideHint`);
 * it is the app's one kind of one-time hint since the coach marks went
 * (FV2).
 *
 * ── uid scoping is THIS hook's job, not the caller's ─────────────────
 *
 * localStorage is per-device, so an unscoped dismissal is shared by every
 * account that signs in on that device. CLAUDE.md names this as a
 * recurring mistake (the offline + share queues were fixed for it in
 * #820), and scoping was left to whoever built the key — so of the nine
 * dismissal call sites, six didn't:
 *
 *   - the Home welcome checklist, on a literal constant key, so a second
 *     account on a shared device never saw the onboarding checklist at all
 *   - the deload and recovery-reduction banners, keyed by week — two
 *     people training on one device, same week, and only the first is told
 *     their programme cut load
 *   - the contextual tip banner, keyed by tip
 *   - the challenge finale card, keyed by CHALLENGE id — and challenge ids
 *     are global by construction, so this one collides by design
 *   - every coach mark
 *
 * Prefixing here rather than asking callers to remember is the same fix
 * shape as the sheet that now owns its own eased-week marker: when a
 * caller can forget, stop asking it to.
 */
export function useDismissOnce(key: string): {
  dismissed: boolean;
  dismiss: () => void;
} {
  const scoped = `${useUidForStorageKey()}:${key}`;
  /* Read through `useSyncExternalStore` on `localStore` so two kept-alive
     tabs sharing a dismissal key (e.g. Home and Train showing the starter
     goal's Done card) agree immediately — including when one tab was hidden
     inside React `<Activity>` at the moment the other tab dismissed it. */
  const storedDismissed = useSyncExternalStore(
    subscribeLocalStore,
    () => readDismissed(scoped),
    () => false
  );
  // Private-mode / quota-exceeded fallback when `writeString` returns false:
  // still hides the surface for this mounted session without leaking across
  // accounts (`fallbackKey === scoped`).
  const [fallbackKey, setFallbackKey] = useState<string | null>(null);

  const dismiss = () => {
    if (!writeString(scoped, "1")) {
      setFallbackKey(scoped);
    }
  };

  return {
    dismissed: storedDismissed || fallbackKey === scoped,
    dismiss,
  };
}

function readDismissed(scopedKey: string): boolean {
  if (typeof window === "undefined") return false;
  return readString(scopedKey) === "1";
}
