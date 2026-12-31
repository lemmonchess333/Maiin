import { useEffect, useRef, useState } from "react";
import {
  useLocation,
  useNavigationType,
  type NavigationType,
} from "react-router-dom";
import { bringsKeyboard } from "@/hooks/useOnScreenKeyboard";
import {
  focusPageHeading,
  focusPlace,
  heldFocus,
  overlayAround,
  pageOnShow,
  sheetLeaving,
  tabStops,
  takesFocus,
} from "@/lib/focusPlace";
import { earlyFocus } from "@/lib/earlyFocus";
import { tabBarTapWentTo } from "@/lib/tabBarTap";

/** How long a page's heading is waited for, and looked after while the
 *  loading page it came with is replaced. */
const WATCH_MS = 10_000;
/** How long the row a page was left by may come after its heading. */
const ROW_MS = 1_000;

/** What finds a row again on a page that was taken down and drawn anew. */
interface Row {
  href: string | null;
  name: string;
}

/** A page left for another, and what had focus on it. */
interface Left {
  from: string;
  to: string;
  back: boolean;
  /** Whether anyone asked for the new page: something had focus, or had
   *  just been pressed. A link opened from outside, or a redirect as the
   *  app starts, leaves focus where the browser put it. */
  asked: boolean;
  /** What had focus, then its neighbours. Weakly held: a page's elements
   *  would keep the whole page. */
  held: WeakRef<HTMLElement>[];
  rows: Row[];
}

const rowOf = (el: HTMLElement): Row => ({
  href: el.getAttribute("href"),
  name: (el.getAttribute("aria-label") ?? el.textContent ?? "").trim(),
});

function leave(from: string, to: string, action: NavigationType): Left {
  const place = focusPlace();
  const missed = place.to.length === 0 ? earlyFocus()?.held : null;
  const held = missed ? [missed] : place.to;
  const was = missed ? [missed] : place.was;
  return {
    from,
    to,
    back: action === "POP",
    asked: held.length > 0 || place.pressed,
    held: held.map((el) => new WeakRef(el)),
    rows: was.filter((el) => el.tabIndex >= 0).map(rowOf),
  };
}

/** The same link, or the only button of that name. */
function sameRow(stops: HTMLElement[], row: Row): HTMLElement | undefined {
  if (row.href) {
    const links = stops.filter((el) => el.getAttribute("href") === row.href);
    return links.find((el) => rowOf(el).name === row.name) ?? links[0];
  }
  const named = stops.filter(
    (el) => !el.hasAttribute("href") && rowOf(el).name === row.name
  );
  return row.name && named.length === 1 ? named[0] : undefined;
}

/** Focus what had it when the page was left. No text field, which would
 *  bring the keyboard up over the page. */
function focusRowAgain({ held, rows }: Left): boolean {
  const kept = held.some((ref) => {
    const el = ref.deref();
    return !!el && !bringsKeyboard(el) && takesFocus(el);
  });
  if (kept) return true;
  const stops = tabStops(pageOnShow()).filter((el) => !bringsKeyboard(el));
  return rows.some((row) => {
    const again = sameRow(stops, row);
    return !!again && takesFocus(again);
  });
}

/**
 * Focus follows a change of page. The link that was pressed goes with the
 * page it was on, and focus fell to the document: VoiceOver read on from
 * the top of the screen or from where the last page had been, and Tab
 * started again at the first control.
 *
 * A page that opens gives focus to its heading, and one gone back to gives
 * it to the row it was left by, or to its heading if that has gone. Focus
 * that is already on something is left there: the tab that was pressed, a
 * field or a heading the page focuses itself, a sheet it opens with.
 */
export default function RouteFocus(): null {
  const { pathname } = useLocation();
  const action = useNavigationType();
  /** How each page was last left for one further in. */
  const trail = useRef(new Map<string, Left>());
  /** Asked for, and not given yet: a page that sends you on at once. */
  const owed = useRef(false);
  // The page may have changed before this was here to see it.
  const [on, setOn] = useState(() => earlyFocus()?.path ?? pathname);
  const [left, setLeft] = useState<Left | null>(null);
  if (on !== pathname) {
    // While rendering: once the new page is there the old row has gone.
    setOn(pathname);
    setLeft(leave(on, pathname, action));
  }

  useEffect(() => {
    if (!left) return;
    const before = trail.current.get(left.to);
    // A page's own back button goes to its parent as a new visit.
    const again = before && (left.back || before.to === left.from);
    // Left by going back, a page is opened afresh the next time.
    if (again) trail.current.delete(left.from);
    else trail.current.set(left.from, left);
    // VoiceOver is on the phone's own tab bar, outside the page.
    owed.current = (left.asked || owed.current) && !tabBarTapWentTo(left.to);
    if (!owed.current) return;

    let given: Element | null = null;
    let row = again ? before : null;
    const rowBy = performance.now() + ROW_MS;
    const settle = () => {
      const kept = !!given && document.activeElement === given;
      if (row && given && (!row.rows.length || performance.now() > rowBy))
        row = null;
      if ((kept && !row) || sheetLeaving()) return;
      if (!kept) {
        const held = heldFocus();
        // An overlay gives it back itself, to whatever is there by then.
        if (held && overlayAround(held)) return;
        if (held) return done();
      }
      if (row && focusRowAgain(row)) row = null;
      else if (kept || !focusPageHeading()) return;
      given = document.activeElement;
      owed.current = false;
    };
    const watch = new MutationObserver(settle);
    const stop = () => {
      watch.disconnect();
      clearTimeout(timer);
      document.removeEventListener("pointerdown", done, true);
      document.removeEventListener("keydown", done, true);
    };
    const done = () => {
      owed.current = false;
      stop();
    };
    const timer = setTimeout(done, WATCH_MS);
    watch.observe(document.body, { childList: true, subtree: true });
    // From the first touch or key, focus is the person's to move.
    document.addEventListener("pointerdown", done, true);
    document.addEventListener("keydown", done, true);
    settle();
    return stop;
  }, [left]);

  return null;
}
