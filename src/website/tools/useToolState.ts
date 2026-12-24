import { useCallback, useSyncExternalStore } from "react";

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

/** One calculator's answers while its page is open, for each of its parts
 *  to read. They start from the example, take what the address asks for,
 *  and are gone when the page is left. */
function answersFor<T extends object>(address: ToolAddress<T>) {
  let state = address.example;
  let later: ReturnType<typeof setTimeout> | undefined;
  const parts = new Set<() => void>();
  const set = (next: T) => {
    state = next;
    for (const redraw of parts) redraw();
  };
  const arrive = () => {
    const params = asked();
    if (!params) return;
    clearTimeout(later);
    set(address.read(params));
  };
  return {
    now: () => state,
    subscribe(redraw: () => void) {
      parts.add(redraw);
      if (parts.size === 1) {
        arrive();
        window.addEventListener("hashchange", arrive);
      }
      return () => {
        parts.delete(redraw);
        if (parts.size > 0) return;
        window.removeEventListener("hashchange", arrive);
        clearTimeout(later);
        state = address.example;
      };
    },
    /* Written a moment after the last change: Safari refuses more than 100
       rewrites in half a minute, which a slider passes in one drag. */
    change(part: Partial<T>) {
      set({ ...state, ...part });
      clearTimeout(later);
      later = setTimeout(
        () =>
          window.history.replaceState(
            window.history.state,
            "",
            `#${address.write(state)}`
          ),
        400
      );
    },
  };
}

const answers = new WeakMap<object, unknown>();

/**
 * What a visitor typed, kept after the `#` in the page's address, so a link
 * carries it and a reload keeps it. A browser never sends that part of an
 * address to a server.
 */
export function useToolState<T extends object>(
  address: ToolAddress<T>
): [state: T, change: (part: Partial<T>) => void] {
  let shared = answers.get(address) as
    ReturnType<typeof answersFor<T>> | undefined;
  if (!shared) {
    shared = answersFor(address);
    answers.set(address, shared);
  }
  const { subscribe, now, change } = shared;
  const example = useCallback(() => address.example, [address]);
  return [useSyncExternalStore(subscribe, now, example), change];
}
