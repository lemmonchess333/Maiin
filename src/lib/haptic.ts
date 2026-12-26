/**
 * Haptic feedback, everywhere the app asks for it.
 *
 * `haptic(name)` names what happened, and the phone plays it:
 *
 * - a press: `light` (the default), `medium`, `heavy`, `soft`, `rigid`
 * - a value moving: `select`, the tick of a picker or a segmented control
 * - an outcome: `success`, `warning`, `error`
 * - a moment with a shape of its own: `tick` and `go` (a countdown),
 *   `split` (a km/mile/time split), `setLogged`, `newBest`, `restOver`,
 *   `intervalHard`, `intervalEasy`, `finish` (`hapticPatterns.ts` holds the shapes)
 *
 * The old forms still work: a length in ms is a press of that weight, and
 * an on/off list in ms is played as taps and buzzes at those times.
 *
 * On iPhone it goes to Tropos's own plugin (`troposHapticsPlugin.ts`),
 * which plays the shapes on one warm Core Haptics engine; a build without
 * it gets Capacitor's Haptics, as every build did before. On the web it
 * goes to `navigator.vibrate`, which some Android browsers honour and
 * iPhone's Safari never has.
 *
 * Several calls in the same moment play once: a control that ticks as its
 * value changes and a caller that taps in the same handler give one tick,
 * the most specific of them (`PRIORITY`). And a shape that is playing keeps
 * out anything that ranks below it until it ends, so a tap does not cut a
 * finish's rumble short.
 *
 * A light press is for a value that changed or a thing that was saved. One
 * asked for by a tap that only opened another page is not played: the page
 * arriving is the answer, and iPhone's own apps are silent there. With a
 * tick on every link, the tick on a logged set said nothing. The other
 * haptics are played wherever they are asked for.
 *
 * The person chooses how much of this plays (`hapticsPreference.ts`):
 * everything, the key moments, or nothing. A sample they asked to feel, on
 * the page where they choose, plays whatever the choice is.
 */
import { hapticsLevel } from "./hapticsPreference";
import { isNativePlatform } from "./platform";
import {
  FALLBACK,
  LIST_PRIORITY,
  PRIORITY,
  SIGNATURES,
  VIBRATE,
  isSignature,
  pressForLength,
  shapeForList,
  shapeLength,
  vibrateForShape,
  type HapticFeedback,
  type HapticName,
  type HapticPattern,
  type HapticShape,
} from "./hapticPatterns";
import { markTroposHapticsMissing, troposHaptics } from "./troposHapticsPlugin";

export type { HapticPattern } from "./hapticPatterns";

type ImpactStyleValue = "LIGHT" | "MEDIUM" | "HEAVY";
type CapacitorHaptics = {
  impact: (opts: { style: ImpactStyleValue }) => Promise<void>;
  notification: (opts: {
    type: "SUCCESS" | "WARNING" | "ERROR";
  }) => Promise<void>;
  selectionStart: () => Promise<void>;
  selectionChanged: () => Promise<void>;
  selectionEnd: () => Promise<void>;
};

// Capacitor's plugin is a Proxy that answers every property, `.then`
// included, so a Promise resolved with it would call `Haptics.then()`,
// which does not exist. The holder hides the proxy from that probe.
type HapticsHolder = { plugin: CapacitorHaptics };
let capacitorHapticsPromise: Promise<HapticsHolder | null> | null = null;

function loadCapacitorHaptics(): Promise<HapticsHolder | null> {
  capacitorHapticsPromise ??= import("@capacitor/haptics")
    .then((mod) => {
      const m = mod as unknown as { Haptics: CapacitorHaptics };
      return m?.Haptics ? { plugin: m.Haptics } : null;
    })
    .catch(() => null);
  return capacitorHapticsPromise;
}

/** What a pattern means: a named feedback, a list, or a shape. */
type Resolved =
  | { kind: "feedback"; name: HapticFeedback }
  | { kind: "shape"; name: HapticName | null; shape: HapticShape }
  | { kind: "list"; list: number[]; shape: HapticShape };

function resolve(pattern: HapticPattern): Resolved {
  if (typeof pattern === "number")
    return { kind: "feedback", name: pressForLength(pattern) };
  if (Array.isArray(pattern))
    return { kind: "list", list: pattern, shape: shapeForList(pattern) };
  if (isSignature(pattern))
    return { kind: "shape", name: pattern, shape: SIGNATURES[pattern] };
  return { kind: "feedback", name: pattern };
}

function rankOf(resolved: Resolved): number {
  if (resolved.kind === "list") return LIST_PRIORITY;
  return resolved.name ? PRIORITY[resolved.name] : LIST_PRIORITY;
}

// ── The web ──────────────────────────────────────────────────────────

function webVibrate(resolved: Resolved) {
  if (typeof navigator === "undefined" || !navigator.vibrate) return;
  try {
    if (resolved.kind === "feedback") navigator.vibrate(VIBRATE[resolved.name]);
    else if (resolved.kind === "list") navigator.vibrate(resolved.list);
    else navigator.vibrate(vibrateForShape(resolved.shape));
  } catch {
    // Vibration not supported.
  }
}

// ── Capacitor's plugin: a phone without Tropos's ────────────────────

function capacitorPlay(resolved: Resolved) {
  void loadCapacitorHaptics().then((holder) => {
    if (!holder) return;
    const h = holder.plugin;
    const press = (style: ImpactStyleValue) => h.impact({ style });
    try {
      const name =
        resolved.kind === "feedback"
          ? resolved.name
          : resolved.kind === "list" || !resolved.name
            ? "heavy"
            : isSignature(resolved.name)
              ? FALLBACK[resolved.name]
              : resolved.name;
      let call: Promise<void>;
      if (name === "select") {
        call = h
          .selectionStart()
          .then(() => h.selectionChanged())
          .then(() => h.selectionEnd());
      } else if (name === "success" || name === "warning" || name === "error") {
        call = h.notification({
          type: name.toUpperCase() as "SUCCESS" | "WARNING" | "ERROR",
        });
      } else if (name === "medium" || name === "rigid") {
        call = press("MEDIUM");
      } else if (name === "heavy") {
        call = press("HEAVY");
      } else {
        call = press("LIGHT");
      }
      call.catch(() => {});
    } catch {
      // The plugin refused (platform or permission). Nothing to do.
    }
  });
}

// ── Tropos's plugin ──────────────────────────────────────────────────

function nativePlay(resolved: Resolved) {
  const plugin = troposHaptics();
  if (!plugin) {
    capacitorPlay(resolved);
    return;
  }
  let call: Promise<void>;
  try {
    if (resolved.kind !== "feedback") {
      call = plugin.play(resolved.shape);
    } else if (resolved.name === "select") {
      call = plugin.selection();
    } else if (
      resolved.name === "success" ||
      resolved.name === "warning" ||
      resolved.name === "error"
    ) {
      call = plugin.notification({ type: resolved.name });
    } else {
      call = plugin.impact({ style: resolved.name });
    }
  } catch {
    call = Promise.reject(new Error("unavailable"));
  }
  call.catch(() => {
    // A build without the plugin: say so once, and play this one the
    // old way.
    markTroposHapticsMissing();
    capacitorPlay(resolved);
  });
}

// ── One haptic a moment ──────────────────────────────────────────────

let pending: { resolved: Resolved; rank: number; page: string } | null = null;
let quiet: { until: number; rank: number } | null = null;

/** The page on screen. The search is left out: a filter or a tab kept in
 *  the address is a value changing, not a page opening. */
const currentPage = () =>
  typeof location === "undefined" ? "" : location.pathname;

const isLightPress = (resolved: Resolved) =>
  resolved.kind === "feedback" && resolved.name === "light";

/** Whether the person's choice lets this one play. */
function wanted(resolved: Resolved): boolean {
  const level = hapticsLevel();
  if (level !== "key") return level === "all";
  return resolved.kind === "feedback"
    ? resolved.name === "error"
    : resolved.kind === "shape";
}

function play(resolved: Resolved) {
  if (isNativePlatform()) nativePlay(resolved);
  else webVibrate(resolved);
}

function flush() {
  const next = pending;
  pending = null;
  if (!next || !wanted(next.resolved)) return;
  if (isLightPress(next.resolved) && currentPage() !== next.page) return;
  const now = Date.now();
  if (quiet && now < quiet.until && next.rank < quiet.rank) return;
  if (next.resolved.kind !== "feedback") {
    const seconds = shapeLength(next.resolved.shape);
    if (seconds > 0) quiet = { until: now + seconds * 1000, rank: next.rank };
  }
  play(next.resolved);
}

/**
 * Play a haptic. Fire and forget: it never throws and never waits, and a
 * phone that cannot play it plays nothing. `sample` is for one the person
 * asked to feel: it plays at once, whatever they have chosen.
 */
export function haptic(
  pattern: HapticPattern = "light",
  { sample = false }: { sample?: boolean } = {}
) {
  let resolved: Resolved;
  try {
    resolved = resolve(pattern);
  } catch {
    return;
  }
  if (sample) {
    play(resolved);
    return;
  }
  const rank = rankOf(resolved);
  if (pending) {
    if (rank > pending.rank) pending = { resolved, rank, page: pending.page };
    return;
  }
  pending = { resolved, rank, page: currentPage() };
  queueMicrotask(flush);
}
