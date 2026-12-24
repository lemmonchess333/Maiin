/**
 * Whether the page being drawn was reached by a link inside the site.
 * `WebsiteRoutes` marks the move; the new page's headline takes the focus
 * once it is drawn (`SiteHeadline`), however long the page took to arrive,
 * so a screen reader and the Tab key start at the page's top. The first
 * page of a visit is the browser's own to place.
 */
let moved = false;

export function markPageMove(): void {
  moved = true;
}

/** True once for each move. */
export function takePageMove(): boolean {
  const was = moved;
  moved = false;
  return was;
}
