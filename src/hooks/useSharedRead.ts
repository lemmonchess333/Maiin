import { useCallback, useState, useSyncExternalStore } from "react";

const joined = new WeakSet<object>();

/**
 * A shared stream's snapshot, for one screen. A read that failed is asked
 * again as a screen joins (`sharedStreamRegistry.ts`), so a screen that has
 * not joined yet is not shown the failure another one met: until it has, it
 * sees `askingAgain(snapshot)`, which is what the stream then holds itself.
 *
 * `askingAgain` gives a failed snapshot back as one still loading, the same
 * object each time (`onceEach`), and any other as it is. `reader` is for a
 * pool that tells its readers apart.
 */
export function useSharedRead<S extends object>(
  subscribe: (listener: () => void) => () => void,
  getSnapshot: () => S,
  askingAgain: (snapshot: S) => S,
  reader?: object
): S {
  const [own] = useState(() => ({}));
  const me = reader ?? own;
  const listen = useCallback(
    (listener: () => void) => {
      joined.add(me);
      const stop = subscribe(listener);
      return () => {
        joined.delete(me);
        stop();
      };
    },
    [me, subscribe]
  );
  const read = useCallback(() => {
    const snapshot = getSnapshot();
    return joined.has(me) ? snapshot : askingAgain(snapshot);
  }, [me, getSnapshot, askingAgain]);
  return useSyncExternalStore(listen, read, read);
}
