/**
 * Where the line at the top (`SyncLine`) is drawn on a page whose photograph
 * runs under its header: just under that header, on the picture. The header
 * offers the place while it is on screen (`PageShell`), and the shell, which
 * owns the line on every page, draws it there.
 */
let slot: HTMLElement | null = null;
const listeners = new Set<() => void>();

/** A ref for the place. React clears it as the page is hidden or left. */
export function setSyncSlot(element: HTMLElement | null) {
  slot = element;
  listeners.forEach((listener) => listener());
}
export const syncSlot = () => slot;
export function subscribeSyncSlot(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
