import { useLayoutEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { watchEarlyFocus } from "@/lib/earlyFocus";

/** Stands in for `RouteFocus` until its code is here. */
export default function RouteFocusWait(): null {
  const { pathname } = useLocation();
  const [openedOn] = useState(pathname);
  useLayoutEffect(() => watchEarlyFocus(openedOn), [openedOn]);
  return null;
}
