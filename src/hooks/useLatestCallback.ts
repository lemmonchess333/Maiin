import { useCallback, useInsertionEffect, useRef } from "react";

/**
 * One function for the life of the component that calls `callback` as the
 * render on screen has it. For handing a handler to a memoised child: the
 * child is not drawn again because its parent was, and the handler never
 * works from the values of an older render.
 *
 * For event handlers only: called while rendering, it runs the handler of
 * the render before.
 */
export function useLatestCallback<Args extends unknown[], Result>(
  callback: (...args: Args) => Result
): (...args: Args) => Result {
  const latest = useRef(callback);
  // Before layout effects, so a child's own effect calls the new one.
  useInsertionEffect(() => {
    latest.current = callback;
  });
  return useCallback((...args: Args) => latest.current(...args), []);
}
