import { useSyncExternalStore } from "react";

const never = () => () => {};

/**
 * False in the page's HTML and while the browser takes it over, true from
 * then on: for a control that only a script can work. Keep its place and
 * hide it (`invisible`) until this is true, so nothing moves as it comes.
 */
export function useInBrowser(): boolean {
  return useSyncExternalStore(
    never,
    () => true,
    () => false
  );
}
