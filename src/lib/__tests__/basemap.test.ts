/**
 * The basemap and its credit (src/lib/basemap.ts).
 *
 * Three things hold the move off CARTO together, and each can drift on its
 * own without anything else noticing:
 *  - the CSP in index.html must allow the one origin the styles load from,
 *    or every map is blank (in the iOS app too: the shell serves the same
 *    index.html);
 *  - every map built in src/ must add the credit, because the maps are
 *    built with `attributionControl: false` so the credit can be placed;
 *  - the credit starts folded to its (i): it folds the moment MapLibre
 *    opens it, and again on a tap on the map, and a map torn down first
 *    does not leave a listener reaching into it.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve, relative } from "node:path";

const credit = vi.hoisted(() => ({
  made: [] as {
    options: unknown;
    fold: ReturnType<typeof vi.fn>;
    container: FakeElement;
  }[],
}));
/** The one part of MapLibre's control element the credit reads: its
 *  classes, which MapLibre sets to open it. This suite runs in node. */
interface FakeElement {
  classList: Pick<DOMTokenList, "add" | "contains">;
}
vi.mock("maplibre-gl", () => ({
  AttributionControl: class {
    options: unknown;
    _updateCompactMinimize = vi.fn();
    // MapLibre's control element, which it marks open with a class.
    _container: FakeElement = (() => {
      const names = new Set<string>();
      return {
        classList: {
          add: (...added: string[]) => added.forEach((n) => names.add(n)),
          contains: (name: string) => names.has(name),
        },
      };
    })();
    constructor(options: unknown) {
      this.options = options;
      credit.made.push({
        options,
        fold: this._updateCompactMinimize,
        container: this._container,
      });
    }
  },
}));

import {
  BASEMAP_ORIGIN,
  BASEMAP_STYLES,
  TERRAIN_DEM_SOURCE_ID,
  addBasemapCredit,
  applyFlyoverTerrain,
  basemapCreditText,
  basemapStyle,
  burnBasemapCredit,
  dressBasemap,
} from "../basemap";
import { BASEMAP_CREDIT } from "../basemapCreditText";
import { FLYOVER_TILES, flyoverStyle } from "../flyoverStyle";
import { lightFor } from "../flyover/light";

const repoRoot = resolve(__dirname, "../../..");
const indexHtml = readFileSync(resolve(repoRoot, "index.html"), "utf8");
const policy =
  indexHtml.match(
    /http-equiv="Content-Security-Policy"\s+content="([\s\S]*?)"/
  )?.[1] ?? "";
const directives = new Map(
  policy.split(";").map((part) => {
    const [name, ...sources] = part.trim().split(/\s+/);
    return [name, sources];
  })
);

describe("the basemap's origin and the CSP", () => {
  it("both styles load from the one basemap origin", () => {
    expect(BASEMAP_STYLES.light).toBe(
      "https://tiles.openfreemap.org/styles/positron"
    );
    expect(BASEMAP_STYLES.dark).toBe(
      "https://tiles.openfreemap.org/styles/dark"
    );
    expect(basemapStyle(true)).toBe(BASEMAP_STYLES.dark);
    expect(basemapStyle(false)).toBe(BASEMAP_STYLES.light);
  });

  it("takes the flyover's own style from the same origin", () => {
    expect(FLYOVER_TILES.startsWith(`${BASEMAP_ORIGIN}/`)).toBe(true);
    const { sources, glyphs, sprite } = flyoverStyle({
      light: lightFor([]),
      lat: 51.5,
      hills: false,
      cityFrom: 12.6,
    });
    expect(sources).toEqual({
      basemap: { type: "vector", url: FLYOVER_TILES },
    });
    // No words on it, so nothing more to load.
    expect(glyphs).toBeUndefined();
    expect(sprite).toBeUndefined();
  });

  it("allows the origin for fetches (style, TileJSON, tiles, glyphs, sprites)", () => {
    expect(directives.get("connect-src")).toContain(BASEMAP_ORIGIN);
  });

  it("allows the origin for images (sprite sheets, raster tiles)", () => {
    expect(directives.get("img-src")).toContain(BASEMAP_ORIGIN);
  });

  it("allows the AWS Open Data Terrarium elevation DEM origin for 3D flyover terrain", () => {
    expect(directives.get("connect-src")).toContain("https://s3.amazonaws.com");
    expect(directives.get("img-src")).toContain(
      "https://s3.amazonaws.com/elevation-tiles-prod/"
    );
  });

  it("no longer allows CARTO anywhere in the policy", () => {
    expect(policy).toContain("connect-src");
    expect(policy).not.toMatch(/carto/i);
  });
});

describe("dressBasemap", () => {
  /** A map whose style holds these layers, and what they are painted. */
  function styled(layers: string[]) {
    const painted = new Map<string, string>();
    let arrive = () => {};
    const map = {
      on: (event: string, run: () => void) => {
        if (event === "style.load") arrive = run;
      },
      getLayer: (id: string) => (layers.includes(id) ? {} : undefined),
      setPaintProperty: (id: string, _property: string, colour: string) =>
        painted.set(id, colour),
    };
    return { map: map as never, painted, arrive: () => arrive() };
  }
  /** WCAG relative luminance contrast of two #rrggbb colours. */
  function contrast(a: string, b: string) {
    const light = (hex: string) =>
      [1, 3, 5]
        .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
        .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
    const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  }

  it("lifts the dark map's roads and names off its ground", () => {
    const { map, painted, arrive } = styled([
      "background",
      "highway_minor",
      "highway_name_other",
    ]);
    dressBasemap(map, true);
    // Nothing before the style is there to paint.
    expect(painted.size).toBe(0);
    arrive();
    const ground = painted.get("background") ?? "";
    // As served a street is 1.1:1 on its ground.
    expect(
      contrast(painted.get("highway_minor") ?? "", ground)
    ).toBeGreaterThan(1.6);
    expect(
      contrast(painted.get("highway_name_other") ?? "", ground)
    ).toBeGreaterThan(4.5);
  });

  it("passes over a layer the style no longer has", () => {
    const { map, painted, arrive } = styled(["water"]);
    dressBasemap(map, true);
    arrive();
    expect([...painted.keys()]).toEqual(["water"]);
  });

  it("leaves the light map as served", () => {
    const { map, painted, arrive } = styled(["background", "water"]);
    dressBasemap(map, false);
    arrive();
    expect(painted.size).toBe(0);
  });

  it("is called on every map drawn on the basemap", () => {
    for (const file of [
      "src/components/run/RunMap.tsx",
      "src/components/run/RoutePlannerSheet.tsx",
      "src/lib/routeMapImage.ts",
    ]) {
      expect(readFileSync(resolve(repoRoot, file), "utf8"), file).toMatch(
        /dressBasemap\(map, /
      );
    }
  });
});

describe("applyFlyoverTerrain", () => {
  it("adds Terrarium raster-dem source, the hillshade it is given under the route, and enables 3D terrain", () => {
    const sources = new Map<string, unknown>();
    const layers = new Map<string, unknown>([["flyover-ghost-line", {}]]);
    const map = {
      getSource: vi.fn((id: string) => sources.get(id)),
      addSource: vi.fn((id: string, def: unknown) => sources.set(id, def)),
      getLayer: vi.fn((id: string) => layers.get(id)),
      addLayer: vi.fn((def: { id: string }) => layers.set(def.id, def)),
      setLayoutProperty: vi.fn(),
      setTerrain: vi.fn(),
    };

    const ok = applyFlyoverTerrain(map as never, {
      enabled: true,
      shade: { "hillshade-exaggeration": 0.55 },
      beforeLayerId: "flyover-ghost-line",
    });

    expect(ok).toBe(true);
    expect(map.addSource).toHaveBeenCalledWith(
      TERRAIN_DEM_SOURCE_ID,
      expect.objectContaining({
        type: "raster-dem",
        encoding: "terrarium",
        tiles: [
          "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png",
        ],
      })
    );
    expect(map.addLayer).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "hillshade",
        source: TERRAIN_DEM_SOURCE_ID,
        paint: { "hillshade-exaggeration": 0.55 },
      }),
      "flyover-ghost-line"
    );
    expect(map.setTerrain).toHaveBeenCalledWith({
      source: TERRAIN_DEM_SOURCE_ID,
      exaggeration: 1.35,
    });

    applyFlyoverTerrain(map as never, { enabled: false });
    expect(map.setTerrain).toHaveBeenLastCalledWith(null);
    expect(map.setLayoutProperty).toHaveBeenLastCalledWith(
      "tropos-terrain-hillshade",
      "visibility",
      "none"
    );
  });

  it("degrades silently to flat when MapLibre terrain APIs are unavailable", () => {
    expect(applyFlyoverTerrain({} as never, { enabled: true })).toBe(false);
  });
});

/** Every non-test source file under src/. */
function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name !== "__tests__") sourceFiles(full, out);
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name)) {
      out.push(full);
    }
  }
  return out;
}

describe("every map carries the credit", () => {
  const files = sourceFiles(resolve(repoRoot, "src"));
  const builders = files.filter((f) =>
    /(?<!function )\bcreateMap\(/.test(readFileSync(f, "utf8"))
  );

  it("finds the maps (the scan reaches them)", () => {
    expect(
      builders.map((f) => relative(repoRoot, f).replaceAll("\\", "/")).sort()
    ).toEqual([
      "src/components/run/RoutePlannerSheet.tsx",
      "src/components/run/RunMap.tsx",
      "src/components/settings/ZoneMap.tsx",
      "src/hooks/useFlyoverMap.ts",
      "src/lib/routeMapImage.ts",
      "src/lib/zoneThumbImage.ts",
    ]);
  });

  /* A map that found no WebGL2 throws as it is closed, past the run
     screen's own boundary (createMap.ts). */
  it("makes and closes every one through createMap.ts", () => {
    const direct = files.filter((f) => {
      const src = readFileSync(f, "utf8");
      return (
        /new\s+(?:maplibregl\.Map|MapLibreMap)\s*\(/.test(src) ||
        (builders.includes(f) && /^\s*map\??\.remove\(/m.test(src))
      );
    });
    expect(
      direct.map((f) => relative(repoRoot, f).replaceAll("\\", "/"))
    ).toEqual(["src/lib/createMap.ts"]);
  });

  /* A map drawn into an image (a run post's map, Soc15 call 5) has no
     control to hold the credit, so the credit goes into the image: the
     text its sources name, drawn on the canvas the image is encoded
     from. Every other map adds the control. */
  const IMAGE_MAPS = ["src/lib/routeMapImage.ts"];
  /* A zone's 56 px map in Settings has no room for it: the list says it in
     words, under the maps. */
  const THUMBNAILS: Record<string, string> = {
    "src/lib/zoneThumbImage.ts": "src/components/settings/PrivacySection.tsx",
  };

  it.each(
    builders.map((f) => [relative(repoRoot, f).replaceAll("\\", "/"), f])
  )("%s draws the basemap and adds its credit", (name, file) => {
    const src = readFileSync(file, "utf8");
    // The flyover draws the same data in its own style (flyoverStyle.ts).
    expect(src).toMatch(
      name === "src/hooks/useFlyoverMap.ts"
        ? /style:\s*flyoverStyle\(/
        : /style:\s*basemapStyle\(/
    );
    if (IMAGE_MAPS.includes(name)) {
      expect(src).not.toMatch(/addBasemapCredit\(/);
      expect(src).toMatch(/attributionControl:\s*false/);
      expect(src).toMatch(
        /burnBasemapCredit\(\s*ctx,\s*basemapCreditText\(map\)/
      );
      // Drawn on the canvas that becomes the image, before it is encoded.
      expect(src.indexOf("burnBasemapCredit(ctx")).toBeLessThan(
        src.indexOf("out.toBlob(")
      );
    } else if (THUMBNAILS[name]) {
      expect(readFileSync(resolve(repoRoot, THUMBNAILS[name]), "utf8")).toMatch(
        /footer=\{[^}]*BASEMAP_CREDIT/s
      );
    } else {
      expect(src).toMatch(/addBasemapCredit\(/);
    }
  });

  it("no source file still names CARTO's hosts", () => {
    const named = files.filter((f) =>
      /cartocdn/i.test(readFileSync(f, "utf8"))
    );
    expect(named).toEqual([]);
  });
});

describe("the credit's styles", () => {
  const css = readFileSync(
    resolve(repoRoot, "src/lib/basemapCredit.css"),
    "utf8"
  ).replace(/\/\*[\s\S]*?\*\//g, "");

  it("load with every map that adds the credit", () => {
    expect(
      readFileSync(resolve(repoRoot, "src/lib/basemap.ts"), "utf8")
    ).toMatch(/^import "\.\/basemapCredit\.css";$/m);
  });

  it("give the (i) a 44px tap target: 24px drawn, 10px each side", () => {
    expect(css).toMatch(
      /\.maplibregl-ctrl-attrib-button::after\s*\{[^}]*inset:\s*-10px;/
    );
  });

  it("start the live run's top corner below the status bar, on the chips' line", () => {
    expect(css).toMatch(
      /\.maplibregl-ctrl-top-right\s*>\s*\.maplibregl-ctrl-attrib\.maplibregl-compact\s*\{[^}]*margin:\s*calc\(var\(--map-overlay-top,/
    );
    // The variable the rule reads is the one the live run sets.
    expect(
      readFileSync(resolve(repoRoot, "src/pages/Run.tsx"), "utf8")
    ).toMatch(/"--map-overlay-top":/);
  });

  it("set the open credit as a caption, 16px lines", () => {
    expect(css).toMatch(
      /\.maplibregl-ctrl-attrib\.maplibregl-compact-show\s*\{[^}]*line-height:\s*16px;/
    );
  });

  it("ring the (i) for a keyboard's focus only, never a tap's", () => {
    expect(css).toMatch(
      /\.maplibregl-ctrl-attrib-button:focus:not\(:focus-visible\)\s*\{[^}]*box-shadow:\s*none;/
    );
    expect(css).toMatch(
      /\.maplibregl-ctrl-attrib-button:focus-visible\s*\{[^}]*box-shadow:/
    );
  });

  it("draw the dark credit in the fixed stage tokens, with no hex colour", () => {
    expect(css).toMatch(
      /\[data-map-theme="dark"\] \.maplibregl-ctrl-attrib\.maplibregl-compact\s*\{[^}]*hsl\(var\(--stage-raised\)/
    );
    expect(css.replace(/url\("[^"]*"\)/g, "")).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });
});

describe("addBasemapCredit", () => {
  type Listener = () => void;
  function fakeMap() {
    const on: Record<string, Listener[]> = {};
    return {
      addControl: vi.fn(),
      on: vi.fn((event: string, fn: Listener) => {
        (on[event] ??= []).push(fn);
      }),
      off: vi.fn((event: string, fn: Listener) => {
        on[event] = (on[event] ?? []).filter((f) => f !== fn);
      }),
      fire(event: string) {
        for (const fn of [...(on[event] ?? [])]) fn();
      },
      listening(event: string) {
        return (on[event] ?? []).length;
      },
    };
  }
  /** What MapLibre does once the style's source names its credit. */
  function showCredit(container: FakeElement) {
    container.classList.add("maplibregl-compact", "maplibregl-compact-show");
  }

  beforeEach(() => {
    credit.made.length = 0;
  });

  it("adds MapLibre's compact credit in the corner it is given", () => {
    const map = fakeMap();
    addBasemapCredit(map as never, "top-right");
    expect(credit.made).toHaveLength(1);
    expect(credit.made[0].options).toEqual({ compact: true });
    expect(map.addControl).toHaveBeenCalledWith(
      expect.objectContaining({ options: { compact: true } }),
      "top-right"
    );
  });

  it("folds the credit to its (i) the moment MapLibre opens it", () => {
    const map = fakeMap();
    addBasemapCredit(map as never, "bottom-left");
    const { fold, container } = credit.made[0];

    // The style arrives before its source has named a credit: nothing on
    // screen yet, so nothing to fold.
    map.fire("styledata");
    expect(fold).not.toHaveBeenCalled();

    showCredit(container);
    map.fire("sourcedata");
    expect(fold).toHaveBeenCalledOnce();

    // Once: an (i) the person opens stays open through later loads.
    map.fire("sourcedata");
    map.fire("styledata");
    expect(fold).toHaveBeenCalledOnce();
    expect(map.listening("styledata")).toBe(0);
    expect(map.listening("sourcedata")).toBe(0);
  });

  it("folds the credit on a tap on the map", () => {
    const map = fakeMap();
    addBasemapCredit(map as never, "top-right");
    const { fold } = credit.made[0];
    map.fire("click");
    expect(fold).toHaveBeenCalledOnce();
  });

  it("a map removed before its credit shows leaves no listener behind", () => {
    const map = fakeMap();
    addBasemapCredit(map as never, "bottom-left")();
    for (const event of ["styledata", "sourcedata", "click"]) {
      expect(map.listening(event)).toBe(0);
    }
  });
});

describe("the credit in a map image", () => {
  /** OpenFreeMap's TileJSON attribution, as the live control receives it. */
  const TILEJSON_ATTRIBUTION =
    '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank">&copy; OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>';

  function loadedMap(attributions: Record<string, string | undefined>) {
    return {
      getStyle: () => ({
        sources: Object.fromEntries(
          Object.keys(attributions).map((id) => [id, {}])
        ),
      }),
      getSource: (id: string) => ({ attribution: attributions[id] }),
    };
  }

  it("is the text the live control shows: the sources' attribution", () => {
    const credit = basemapCreditText(
      loadedMap({
        ne2_shaded: undefined,
        openmaptiles: TILEJSON_ATTRIBUTION,
      }) as never
    );
    expect(credit).toBe(BASEMAP_CREDIT);
    expect(credit).toBe("OpenFreeMap © OpenMapTiles Data from OpenStreetMap");
  });

  it("falls back to the basemap's credit when the sources name no OpenStreetMap", () => {
    expect(basemapCreditText(loadedMap({}) as never)).toBe(BASEMAP_CREDIT);
    expect(
      basemapCreditText(loadedMap({ openmaptiles: "Someone" }) as never)
    ).toBe(BASEMAP_CREDIT);
  });

  function fakeContext() {
    return {
      font: "",
      fillStyle: "",
      textBaseline: "",
      measureText: vi.fn((text: string) => ({ width: text.length * 10 })),
      fillText: vi.fn(),
      beginPath: vi.fn(),
      roundRect: vi.fn() as ReturnType<typeof vi.fn> | undefined,
      rect: vi.fn(),
      fill: vi.fn(),
    };
  }

  it("still draws its pill on a WebView with no roundRect (iOS 15)", () => {
    const ctx = fakeContext();
    ctx.roundRect = undefined;
    burnBasemapCredit(ctx as never, BASEMAP_CREDIT, {
      width: 720,
      height: 288,
      scale: 2,
      dark: false,
    });
    expect(ctx.rect).toHaveBeenCalledOnce();
    expect(ctx.fill).toHaveBeenCalledOnce();
    expect(ctx.fillText).toHaveBeenCalledWith(
      BASEMAP_CREDIT,
      expect.any(Number),
      expect.any(Number),
      expect.any(Number)
    );
  });

  it("is drawn whole in the image's bottom-right corner, on its own pill", () => {
    const ctx = fakeContext();
    burnBasemapCredit(ctx as never, BASEMAP_CREDIT, {
      width: 720,
      height: 288,
      scale: 2,
      dark: false,
    });
    expect(ctx.fillText).toHaveBeenCalledOnce();
    const [text, x, y, maxWidth] = ctx.fillText.mock.calls[0];
    expect(text).toBe(BASEMAP_CREDIT);
    // Room for all of it: never squeezed below its measured width.
    expect(maxWidth).toBe(BASEMAP_CREDIT.length * 10);
    const [px, py, pw, ph] = ctx.roundRect!.mock.calls[0];
    expect(px + pw).toBeLessThanOrEqual(720);
    expect(py + ph).toBeLessThanOrEqual(288);
    expect(px + pw).toBeGreaterThan(700);
    expect(py + ph).toBeGreaterThan(270);
    expect(x).toBeGreaterThan(px);
    expect(y).toBeGreaterThan(py);
    expect(y).toBeLessThan(py + ph);
  });

  it("never runs past the image's width", () => {
    const ctx = fakeContext();
    burnBasemapCredit(ctx as never, BASEMAP_CREDIT, {
      width: 300,
      height: 120,
      scale: 1,
      dark: true,
    });
    const [px, , pw] = ctx.roundRect!.mock.calls[0];
    expect(px).toBeGreaterThanOrEqual(0);
    expect(px + pw).toBeLessThanOrEqual(300);
  });
});
