/**
 * A route the phone cut, held to the rules the server cuts it by.
 *
 * The phone cuts a shared run by its author's privacy settings and says how
 * (`runPostRoute`, `spacePostSnapshot`). The server cuts it again, by the
 * settings as they are when it is published (`functions/lib/sharedRoute.js`),
 * and takes the map image off a post it had to change. So with the same
 * settings it must find nothing to change, or posts near a zone lose their
 * maps for nothing; and with stricter ones it must leave nothing the phone,
 * given those, would have taken out.
 */
import { describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import fc from "fast-check";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));

import { runPostRoute } from "../runCompletion";
import { applyPrivacyZones, type PrivacyZone } from "../privacyZones";
import { haversine, type GPSPoint } from "../gps";
import { spacePostSnapshot } from "@/features/spaces/spacePostSnapshot";
import type { RecentSession } from "@/features/spaces/useRecentSessions";
import type { RouteCoordinate } from "../routeSegments";
import { assertProperty } from "@/test/property";

type Ends = "hidden" | "shown";
interface RoutePrivacy {
  zones: { lat: number; lon: number; radiusMeters: number }[];
  hideEnds: boolean;
}
const { recutRoute, lineMayBeShown } = createRequire(import.meta.url)(
  "../../../functions/lib/sharedRoute.js"
) as {
  recutRoute: (
    route: readonly RouteCoordinate[],
    ends: Ends | undefined,
    privacy: RoutePrivacy
  ) => null | { route: RouteCoordinate[]; ends: Ends };
  lineMayBeShown: (
    line: readonly RouteCoordinate[],
    ends: Ends | undefined,
    privacy: RoutePrivacy
  ) => boolean;
};

/** A run that wanders, a fix every 5 to 40 m: 60 m to about 50 km. */
const runs = fc
  .record({
    steps: fc.array(
      fc.record({
        turn: fc.double({ min: -0.6, max: 0.6, noNaN: true }),
        metres: fc.double({ min: 5, max: 40, noNaN: true }),
      }),
      { minLength: 3, maxLength: 1200 }
    ),
    heading: fc.double({ min: 0, max: 6.28, noNaN: true }),
  })
  .map(({ steps, heading }) => {
    let lat = 51.5;
    let lon = -0.12;
    let direction = heading;
    return steps.map(({ turn, metres }, i) => {
      direction += turn;
      lat += (metres * Math.cos(direction)) / 111_195;
      lon += (metres * Math.sin(direction)) / (111_195 * Math.cos(0.9));
      return { lat, lon, timestamp: i * 4000 } as GPSPoint;
    });
  });

/** Zones on or beside the run, of the sizes the app offers and between. */
const zonesNear = (trace: GPSPoint[]) =>
  fc.array(
    fc
      .record({
        at: fc.nat({ max: trace.length - 1 }),
        north: fc.double({ min: -0.004, max: 0.004, noNaN: true }),
        east: fc.double({ min: -0.004, max: 0.004, noNaN: true }),
        radiusMeters: fc.integer({ min: 100, max: 1000 }),
      })
      .map(({ at, north, east, radiusMeters }): PrivacyZone => ({
        id: "z",
        name: "Zone",
        lat: trace[at].lat + north,
        lon: trace[at].lon + east,
        radiusMeters,
      })),
    { maxLength: 3 }
  );

const cases = runs.chain((trace) =>
  fc.record({
    trace: fc.constant(trace),
    zones: zonesNear(trace),
    later: zonesNear(trace),
    showEnds: fc.boolean(),
  })
);

const endsOf = (hidden: number | "all"): Ends =>
  hidden === 0 ? "shown" : "hidden";
const insideAny = (zones: PrivacyZone[]) => (p: RouteCoordinate) =>
  zones.some((z) => haversine(p.lat, p.lon, z.lat, z.lon) <= z.radiusMeters);

describe("the phone's cut and the server's", () => {
  it("a feed post cut by the settings as they are goes out as it was sent, map and all", () => {
    assertProperty(
      fc.property(cases, ({ trace, zones, showEnds }) => {
        const route = runPostRoute(applyPrivacyZones(trace, zones), {
          withheld: false,
          showEnds,
          zones,
        });
        const privacy = { zones, hideEnds: !showEnds };
        const ends = endsOf(route.hidden);
        expect(recutRoute(route.routePreview, ends, privacy)).toBeNull();
        // Fewer than two points draw no map, so none is sent.
        if (route.mapLine.length > 1)
          expect(lineMayBeShown(route.mapLine, ends, privacy)).toBe(true);
      })
    );
  });

  it("a Space post's too", () => {
    assertProperty(
      fc.property(cases, ({ trace, zones, showEnds }) => {
        const session = {
          kind: "run",
          run: { distance: 5000, routePreview: trace.slice(0, 200) },
        } as unknown as RecentSession;
        const { routePreview, routeEnds } = spacePostSnapshot(session, {
          keepRouteEnds: showEnds,
          zones,
        });
        if (!routePreview) return;
        expect(
          recutRoute(routePreview, routeEnds, { zones, hideEnds: !showEnds })
        ).toBeNull();
      })
    );
  });

  it("zones added since leave no point inside them, and settle in one cut", () => {
    assertProperty(
      fc.property(cases, ({ trace, zones, later, showEnds }) => {
        const route = runPostRoute(applyPrivacyZones(trace, zones), {
          withheld: false,
          showEnds,
          zones,
        });
        const now = { zones: [...zones, ...later], hideEnds: true };
        const cut = recutRoute(
          route.routePreview,
          endsOf(route.hidden),
          now
        ) ?? { route: route.routePreview, ends: endsOf(route.hidden) };
        expect(cut.route.some(insideAny(now.zones))).toBe(false);
        // Nothing the phone did not send, and nothing more to take.
        const sent = new Set(
          route.routePreview.map((p) => `${p.lat},${p.lon}`)
        );
        for (const p of cut.route)
          expect(sent.has(`${p.lat},${p.lon}`)).toBe(true);
        expect(recutRoute(cut.route, cut.ends, now)).toBeNull();
        // The picture is refused if any of the line it shows is in one.
        if (route.mapLine.some(insideAny(now.zones)))
          expect(lineMayBeShown(route.mapLine, "hidden", now)).toBe(false);
      })
    );
  });
});
