/** How wide Train's exercise menu is, and the most of it that can sit
 *  below the press before it is lifted to stay on screen. */
export const POINT_MENU_WIDTH = 200;
const POINT_MENU_ROOM = 220;
/** The menu opens with the press this far in from its left edge. */
const POINT_MENU_INSET = 80;
/** The least room kept between the menu and either side of the screen. */
const POINT_MENU_MARGIN = 8;

/**
 * Where a menu opened by a press sits, and the point it grows from.
 *
 * It opens below the press and a little to its left, moved back on
 * screen near either side and the bottom, so a long press near the left
 * edge keeps the whole menu in view. Wherever that puts it, it
 * grows from the press itself (`transformOrigin`), kept inside the menu,
 * so it reads as coming out of the row that was pressed rather than out
 * of its own middle.
 */
export function menuAtPoint(
  point: { x: number; y: number },
  viewport: { width: number; height: number }
): { top: number; left: number; width: number; transformOrigin: string } {
  const top = Math.min(point.y, viewport.height - POINT_MENU_ROOM);
  const clamp = (v: number, max: number) => Math.max(0, Math.min(max, v));
  const left = Math.max(
    POINT_MENU_MARGIN,
    Math.min(
      point.x - POINT_MENU_INSET,
      viewport.width - POINT_MENU_WIDTH - POINT_MENU_MARGIN
    )
  );
  const originX = clamp(point.x - left, POINT_MENU_WIDTH);
  const originY = clamp(point.y - top, POINT_MENU_ROOM);
  return {
    top,
    left,
    width: POINT_MENU_WIDTH,
    transformOrigin: `${originX}px ${originY}px`,
  };
}
