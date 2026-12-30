import { useEffect, useRef } from "react";
import { focusPageHeading, heldFocus } from "@/lib/focusPlace";

/**
 * Focus the heading of a screen that takes another's place at the same
 * address, where `RouteFocus` sees no change of page: the button that was
 * pressed has gone, and VoiceOver was left at the top of the document.
 * `screen` names the one shown.
 */
export function useScreenFocus(screen: string): void {
  const shown = useRef(screen);
  useEffect(() => {
    if (shown.current === screen) return;
    shown.current = screen;
    if (!heldFocus()) focusPageHeading();
  }, [screen]);
}
