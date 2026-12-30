import { useState } from "react";
import { focusPlace, type FocusPlace } from "@/lib/focusPlace";

/**
 * What had focus as `open` came true, for `giveFocusBack` when it closes.
 * Read while rendering: by the first effect a field of the overlay's own
 * may have focus, and what opened it may have gone in the same commit.
 */
export function useFocusPlace(open: boolean): FocusPlace | null {
  const [wasOpen, setWasOpen] = useState(false);
  const [place, setPlace] = useState<FocusPlace | null>(null);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setPlace(focusPlace());
  }
  return place;
}
