import { lazy, type ComponentType, type LazyExoticComponent } from "react";

/** Code fetched ahead of its first drawing, by the import that fetched it. */
const here = new WeakMap<() => Promise<unknown>, unknown>();

/** Fetch what `lazyRetry(factory)` will draw. Once it has come, the first
 *  drawing is an ordinary render: no placeholder, and none of the 300 ms
 *  React holds a page back for once it has shown one. */
export function loadAhead(factory: () => Promise<unknown>): Promise<unknown> {
  return factory().then((code) => {
    here.set(factory, code);
    return code;
  });
}

/** React keeps a lazy component's module in `then`'s callback and draws it
 *  in the same render when the callback has already run. A promise never
 *  has: it answers a microtask later, after the placeholder is chosen. */
function answered<T>(code: T): Promise<T> {
  return {
    then: (draw: (value: T) => unknown) => void draw(code),
  } as unknown as Promise<T>;
}

/** Whether an error is a screen's code not arriving, in any browser's words. */
export function isChunkError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return (
    message.includes("Failed to fetch dynamically imported module") ||
    message.includes("Importing a module script failed") ||
    message.includes("error loading dynamically imported module") ||
    message.includes("Loading chunk") ||
    message.includes("Loading CSS chunk")
  );
}

/* Retry wrapper for lazy imports — handles stale cache serving old
   HTML that references chunk hashes that no longer exist after a
   deploy. Also catches "Failed to fetch dynamically imported module"
   errors from stale Service Worker caches.

   Extracted from App.tsx (where it lived for page-level lazy loads)
   so sub-component lazy loads (e.g. Social.tsx's ChallengeList, per
   Soc5 item 10) can share the same chunk-error recovery path. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyRetry<T extends { default: ComponentType<any> }>(
  factory: () => Promise<T>,
  options: { reloadOnChunkError?: boolean } = {}
): LazyExoticComponent<T["default"]> {
  return lazy(() => {
    if (here.has(factory)) return answered(here.get(factory) as T);
    return factory().catch((err: unknown) => {
      const isOffline =
        typeof navigator !== "undefined" && navigator.onLine === false;

      // Optional in-session surfaces use their local error boundary instead
      // of reloading the page and interrupting an active recorder. When the
      // device is offline, clearing SW caches and reloading would brick the
      // cached shell into a browser offline screen, so rethrow locally instead.
      if (
        isChunkError(err) &&
        options.reloadOnChunkError !== false &&
        !isOffline
      ) {
        // Clear SW app caches (preserving form-art) so reload fetches fresh HTML
        if ("caches" in window) {
          caches
            .keys()
            .then((names) =>
              names
                .filter((n) => !n.includes("-form-art-"))
                .forEach((n) => caches.delete(n))
            );
        }
        // Only auto-reload once per session to avoid infinite loops
        const key = "chunk-retry";
        if (!sessionStorage.getItem(key)) {
          sessionStorage.setItem(key, "1");
          window.location.reload();
          // Return a never-resolving promise to prevent React from rendering
          // the error while the page is reloading
          return new Promise<T>(() => {});
        }
      }
      throw err;
    });
  });
}
