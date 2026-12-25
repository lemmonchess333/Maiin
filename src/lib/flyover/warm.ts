/**
 * What the flight needs, read before it starts. A tile that comes as the
 * camera passes is a hole in the city and then a jolt as it is cut up, so
 * the map stands at a few places of the film's first third while it is
 * still dark, and the rest of the way is fetched to be at hand. They are
 * the tiles it would have read in flight, only sooner.
 */
import type { Map as MapLibreMap, OverscaledTileID, Source } from "maplibre-gl";
import { TERRAIN_DEM_SOURCE_ID } from "@/lib/basemap";
import type { Reel } from "./flight";

/** Places of the whole film whose tiles are fetched. */
const PLACES = 24;
/** Of its first part, those the map stands at. */
const VISITS = 6;
const VISITED = 1 / 3;
const AT_ONCE = 4;
const LOOK_AGAIN_MS = 16;

interface TiledSource extends Source {
  tiles?: string[];
  scheme?: string;
}

/** The addresses of the tiles the map would read here. */
function tilesHere(map: MapLibreMap): string[] {
  const read = (id: string, tileSize: number, withAbove: boolean) => {
    const source = map.getSource(id) as TiledSource | undefined;
    if (!source?.tiles) return [];
    const { minzoom, maxzoom, calculateTileZoom, tiles, scheme } = source;
    const here = map.coveringTiles({
      tileSize,
      minzoom,
      maxzoom,
      // As the map asks for its own, which its type does not say.
      ...{ calculateTileZoom, terrain: map.getTerrain() ? map.terrain : null },
    });
    const above = withAbove
      ? here
          .filter(({ canonical }) => canonical.z > (minzoom ?? 0))
          .map((tile) => tile.scaledTo(tile.canonical.z - 1))
      : [];
    return [...here, ...above].map(({ canonical }: OverscaledTileID) =>
      canonical.url(tiles, map.getPixelRatio(), scheme)
    );
  };
  return [
    ...read("basemap", 512, false),
    // The hills are drawn from tiles twice the size they come in, and the
    // ones over them.
    ...read(TERRAIN_DEM_SOURCE_ID, 512, true),
  ];
}

/** Into the phone's own cache, where the map finds them. */
async function fetchTiles(urls: string[], signal: AbortSignal) {
  const queue = [...urls];
  const work = async () => {
    for (let url = queue.shift(); url; url = queue.shift()) {
      if (signal.aborted) return;
      try {
        // After what the map asks for itself, on phones that know how.
        const init: RequestInit = { signal, priority: "low" };
        await (await fetch(url, init)).arrayBuffer();
      } catch {
        // The map asks for it again when it gets there.
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
}

type Film = Pick<Reel, "shots" | "viewOf">;

/** The camera is moved and nothing is drawn: which tiles it would see is
 *  worked out from where it stands. */
function tilesFrom(
  map: MapLibreMap,
  { shots, viewOf }: Film,
  shares: readonly number[]
) {
  return new Set(
    shares.flatMap((share) => {
      map.jumpTo(viewOf(shots.at(share * shots.durationMs)));
      return tilesHere(map);
    })
  );
}
const ALONG = Array.from({ length: PLACES }, (_, i) => (i + 1) / PLACES);

/** Fetches all a film goes over, for a map that waits for each of them.
 *  Leaves the camera anywhere. */
export function fetchWay(map: MapLibreMap, film: Film, signal: AbortSignal) {
  void fetchTiles([...tilesFrom(map, film, ALONG)], signal);
}

/** Readies `map` for a film, for `limitMs` at most, and calls back once with
 *  the camera where the film opens. Returns how to stop. */
export function readAhead(
  map: MapLibreMap,
  film: Film,
  limitMs: number,
  onWarm: () => void
): () => void {
  const visits = Array.from(
    { length: VISITS },
    (_, i) => ((i + 1) / VISITS) * VISITED
  );
  const reading = new AbortController();
  const theMapsOwn = tilesFrom(map, film, [0, ...visits]);
  const rest = tilesFrom(map, film, ALONG);
  void fetchTiles(
    [...rest].filter((url) => !theMapsOwn.has(url)),
    reading.signal
  );

  let at = 0;
  let looking: ReturnType<typeof setTimeout> | undefined;
  const stand = (share: number) => {
    const { shots, viewOf } = film;
    map.jumpTo(viewOf(shots.at(share * shots.durationMs)));
    map.redraw();
  };
  const settle = () => {
    clearTimeout(looking);
    clearTimeout(limit);
  };
  const done = () => {
    settle();
    stand(0);
    onWarm();
  };
  const look = () => {
    if (map.areTilesLoaded()) {
      if (++at === visits.length) return done();
      stand(visits[at]);
    }
    looking = setTimeout(look, LOOK_AGAIN_MS);
  };
  const limit = setTimeout(done, limitMs);
  if (limitMs > 0) {
    stand(visits[0]);
    looking = setTimeout(look, LOOK_AGAIN_MS);
  }
  return () => {
    settle();
    reading.abort();
  };
}
