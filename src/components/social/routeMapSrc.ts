/**
 * The map image a run post names for each theme (`routeMap`, Soc15 call
 * 5). Validates this project's Storage bucket prefix as defense-in-depth
 * alongside `firestore.rules` so no third-party origin can render as a map.
 */

const ROUTE_MAP_URL_RE =
  /^https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/adaptive-fitness-af8bb\.(?:firebasestorage\.app|appspot\.com)\/o\/route-maps%2F[A-Za-z0-9_-]{1,128}%2F[A-Za-z0-9_-]{1,128}%2F(?:light|dark)\.jpg(?:[?#].*)?$/;

/** The image a post names for the theme on screen, if it names one. */
export function routeMapSrc(routeMap: unknown, dark: boolean): string | null {
  if (!routeMap || typeof routeMap !== "object") return null;
  const url = (routeMap as Record<string, unknown>)[dark ? "dark" : "light"];
  if (typeof url !== "string" || url.length > 2048 || url.includes("..")) {
    return null;
  }
  return ROUTE_MAP_URL_RE.test(url) ? url : null;
}

/** Whether a post names its map in both themes, as every map is made. */
export function hasRouteMap(routeMap: unknown): boolean {
  return (
    routeMapSrc(routeMap, false) !== null &&
    routeMapSrc(routeMap, true) !== null
  );
}
