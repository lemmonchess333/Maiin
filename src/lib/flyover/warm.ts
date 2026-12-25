/**
 * What the flight needs, read before it starts. A tile that comes as the
 * camera passes is a hole in the city and then a jolt as it is cut up. So
 * the way is fetched to be at hand from the moment the map knows where its
 * tiles are, the first seconds first, and the map stands at a few places of
 * those while it is still dark. They are the tiles it would have read in
 * flight, only sooner.
 */
import type { Map as MapLibreMap, OverscaledTileID, Source } from "maplibre-gl";
import { TERRAIN_DEM_SOURCE_ID } from "@/lib/basemap";
import type { Reel } from "./flight";

/** Places of the whole film whose tiles are fetched, and of its first
 *  seconds, when the camera comes down faster than those could tell. */
const PLACES = 24;
const SOON_SEC = 3;
const SOON_STEP_SEC = 0.2;
/** Where the map stands before it sets off: over the way down, and by the
 *  runner. Each is a wait, so a place further on is only fetched. */
const VISITS_SEC = [1.4, 2.2, 3];
const AT_ONCE = 6;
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

/** Into the phone's own cache, where the map finds them. Tells `came` of
 *  each as it is there, or is not going to be. */
async function fetchTiles(
  queue: string[],
  signal: AbortSignal,
  came?: (url: string) => void
) {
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
      came?.(url);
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
  // Its end first, which a video opens on.
  void fetchTiles([...tilesFrom(map, film, [1, ...ALONG])], signal);
}

export interface ReadAhead {
  /** A source has just said where its tiles are: fetches the way's. */
  fetchFrom: () => void;
  /** Stands the map at its first places, for `limitMs` at most, and calls
   *  back once with the camera where the film opens. */
  warm: (limitMs: number, onWarm: () => void) => void;
  stop: () => void;
}

/** Readies `map` for a film. The camera is where the film opens but for
 *  the visits. */
export function readAhead(map: MapLibreMap, film: Film): ReadAhead {
  const { shots, viewOf } = film;
  const shareAt = (sec: number) => Math.min(1, (sec * 1000) / shots.durationMs);
  const soon = Array.from(
    { length: Math.round(SOON_SEC / SOON_STEP_SEC) },
    (_, i) => shareAt((i + 1) * SOON_STEP_SEC)
  );
  const standAt = (share: number) =>
    map.jumpTo(viewOf(shots.at(share * shots.durationMs)));

  const reading = new AbortController();
  const asked = new Set<string>();
  const waitingFor = new Set<string>();
  const fetchFrom = () => {
    // Where it opens the map is asking for its own already.
    const theMapsOwn = tilesFrom(map, film, [0]);
    const urls = [...tilesFrom(map, film, [...soon, ...ALONG])].filter(
      (url) => !theMapsOwn.has(url) && !asked.has(url)
    );
    standAt(0);
    urls.forEach((url) => {
      asked.add(url);
      waitingFor.add(url);
    });
    void fetchTiles(urls, reading.signal, (url) => waitingFor.delete(url));
  };

  let looking: ReturnType<typeof setTimeout> | undefined;
  let limit: ReturnType<typeof setTimeout> | undefined;
  const settle = () => {
    clearTimeout(looking);
    clearTimeout(limit);
  };
  const warm = (limitMs: number, onWarm: () => void) => {
    const visits = VISITS_SEC.map((sec) => {
      const share = shareAt(sec);
      return { share, tiles: [...tilesFrom(map, film, [share])] };
    });
    standAt(0);
    const done = () => {
      settle();
      standAt(0);
      map.redraw();
      onWarm();
    };
    let at = 0;
    let there = false;
    const look = () => {
      if (there && map.areTilesLoaded()) {
        there = false;
        if (++at === visits.length) return done();
      }
      // Once they have come: gone to sooner, the map would ask for each of
      // them again beside us.
      const { share, tiles } = visits[at];
      if (!there && !tiles.some((url) => waitingFor.has(url))) {
        there = true;
        standAt(share);
        map.redraw();
      }
      looking = setTimeout(look, LOOK_AGAIN_MS);
    };
    limit = setTimeout(done, limitMs);
    if (limitMs > 0) look();
  };
  return {
    fetchFrom,
    warm,
    stop: () => {
      settle();
      reading.abort();
    },
  };
}
