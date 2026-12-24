import { useCallback, useEffect, useRef, useState } from "react";

/** A calculator's answers in and out of its address. */
export interface ToolAddress<T> {
  /** The worked example a page opens on, and what its HTML holds. */
  example: T;
  /** What the address asks for, over the example; anything it cannot read
   *  is left as the example has it. */
  read: (params: URLSearchParams) => T;
  /** The same thing written back: "10k=55:00". */
  write: (state: T) => string;
}

/** The part after the `#`, where it holds a calculator's answers. A plain
 *  place in the page (`#main`) is not one. */
function asked(): URLSearchParams | null {
  const fragment = window.location.hash.slice(1);
  return fragment.includes("=") ? new URLSearchParams(fragment) : null;
}

/**
 * What a visitor typed, kept after the `#` in the page's address, so a link
 * carries it and a reload keeps it. A browser never sends that part of an
 * address to a server. It is written a moment after the last change:
 * Safari refuses more than 100 rewrites in half a minute, which a slider
 * passes in one drag.
 */
export function useToolState<T extends object>(
  address: ToolAddress<T>
): [state: T, change: (part: Partial<T>) => void] {
  const [state, setState] = useState(address.example);
  const typed = useRef(false);

  useEffect(() => {
    const arrive = () => {
      const params = asked();
      if (!params) return;
      typed.current = false;
      setState(address.read(params));
    };
    arrive();
    window.addEventListener("hashchange", arrive);
    return () => window.removeEventListener("hashchange", arrive);
  }, [address]);

  useEffect(() => {
    if (!typed.current) return;
    const { pathname } = window.location;
    const later = setTimeout(() => {
      // The visitor may have left for another page of the site by now.
      if (window.location.pathname !== pathname) return;
      window.history.replaceState(
        window.history.state,
        "",
        `#${address.write(state)}`
      );
    }, 400);
    return () => clearTimeout(later);
  }, [address, state]);

  const change = useCallback((part: Partial<T>) => {
    typed.current = true;
    setState((now) => ({ ...now, ...part }));
  }, []);
  return [state, change];
}
