import { useEffect, useState } from "react";

const NATIVE_KEYBOARD_EVENT = "tropos:keyboardinset";

function readCssKeyboardInset(): number {
  if (typeof document === "undefined") return 0;
  const raw =
    document.documentElement.style.getPropertyValue("--keyboard-inset");
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function readVisualViewportOverlap(): number {
  const vv = window.visualViewport;
  if (!vv) return 0;
  // Layout-viewport bottom minus visual-viewport bottom = the region hidden
  // behind the keyboard (and any browser UI the visual viewport excludes).
  const overlap = window.innerHeight - vv.height - vv.offsetTop;
  return overlap > 0 ? Math.round(overlap) : 0;
}

/**
 * The number of pixels the on-screen keyboard currently overlaps the bottom of
 * the layout viewport — 0 when no keyboard is shown.
 *
 * Combines both platform signals:
 *  - Web / Android: `window.visualViewport` resize/scroll overlap.
 *  - Native iOS WKWebView: UIKit `keyboardWillChangeFrame` / `keyboardWillHide`
 *    events pushed by `TroposBridgeViewController.swift` as `--keyboard-inset`
 *    and the `tropos:keyboardinset` CustomEvent (since iOS WKWebView does not
 *    shrink `visualViewport` when the keyboard appears).
 */
export function useKeyboardInset(enabled = true): number {
  const [inset, setInset] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let nativeInset = readCssKeyboardInset();
    let vvInset = readVisualViewportOverlap();

    const commit = () => {
      const next = Math.max(nativeInset, vvInset);
      setInset(next);
    };

    const onVisualViewport = () => {
      vvInset = readVisualViewportOverlap();
      commit();
    };

    const onNativeKeyboard = (event: Event) => {
      const detail = (event as CustomEvent<{ height?: unknown }>).detail;
      const h = typeof detail?.height === "number" ? detail.height : 0;
      nativeInset = Number.isFinite(h) && h > 0 ? Math.round(h) : 0;
      commit();
    };

    commit();
    const vv = window.visualViewport;
    if (vv) {
      vv.addEventListener("resize", onVisualViewport);
      vv.addEventListener("scroll", onVisualViewport);
    }
    window.addEventListener(NATIVE_KEYBOARD_EVENT, onNativeKeyboard);
    return () => {
      if (vv) {
        vv.removeEventListener("resize", onVisualViewport);
        vv.removeEventListener("scroll", onVisualViewport);
      }
      window.removeEventListener(NATIVE_KEYBOARD_EVENT, onNativeKeyboard);
    };
  }, [enabled]);

  return enabled ? inset : 0;
}
