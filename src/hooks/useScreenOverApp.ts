import { useEffect, useLayoutEffect, useRef } from "react";

/**
 * A full-screen surface drawn over the app (the workout): what is under it
 * is out of reach while it is up.
 *
 * The workout is a fixed layer inside the page that opened it, so the tab
 * bar and the Train page under it stayed in the accessibility tree and in
 * the tab order, and the window behind it scrolled. VoiceOver read Train's
 * cards between the sets. Here everything beside the surface's own branch
 * of the document is made `inert`, from its parent up to the app's root,
 * and the body stops scrolling; both are put back as they were when it
 * goes.
 *
 * It stops at the root, and leaves `<body>`'s own children alone: they are
 * the layers drawn over the app (dialogs, sheets, hints), and the surface
 * opens some of its own as it mounts. The workout's "Resume Push A?" and
 * its first-set hint are both there before this runs, and an inert one
 * cannot be pressed. The toasts are left alone too, wherever they are: an
 * Undo on a toast must stay reachable.
 */
const KEEP = "[data-sonner-toaster]";

function holdsKept(element: Element): boolean {
  return element.matches(KEEP) || element.querySelector(KEEP) !== null;
}

function makeInert(element: Element, changed: Element[]) {
  if (
    element instanceof HTMLScriptElement ||
    element instanceof HTMLStyleElement ||
    element instanceof HTMLTemplateElement
  )
    return;
  if (holdsKept(element)) {
    // Out of reach around the toasts, not the toasts themselves.
    if (element.matches(KEEP)) return;
    for (const child of Array.from(element.children)) makeInert(child, changed);
    return;
  }
  if (element.hasAttribute("inert")) return;
  element.setAttribute("inert", "");
  changed.push(element);
}

/** Pass the surface's element (from a callback ref, so it runs once the
 *  element is there), or null while it is not drawn. */
export function useScreenOverApp(surface: HTMLElement | null) {
  const putBack = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!surface) return;
    const changed: Element[] = [];
    let branch: Element = surface;
    // Up to the app's root, never past it: see above.
    while (branch.parentElement && branch.parentElement !== document.body) {
      const parent: Element = branch.parentElement;
      for (const sibling of Array.from(parent.children))
        if (sibling !== branch) makeInert(sibling, changed);
      branch = parent;
    }
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    putBack.current = () => {
      for (const element of changed) element.removeAttribute("inert");
      document.body.style.overflow = overflow;
    };
  }, [surface]);
  /* Put back before any effect of the workout's is cleaned up: focus goes
     back to Start then (WorkoutRise), and an inert button takes none. */
  useLayoutEffect(
    () => () => {
      putBack.current?.();
      putBack.current = null;
    },
    [surface]
  );
}
