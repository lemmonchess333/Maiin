/**
 * Space definitions — config invariants + the config↔rules parity pin
 * (Spc1 PR1). Same D1-parity idiom as profileFieldRegistry.test.ts:
 * the firestore.rules isKnownSpaceId allowlist must stay set-equal to
 * SPACE_IDS, so adding/merging a space always touches both files.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  SPACE_DEFS,
  SPACE_IDS,
  spaceDef,
  raceSpaceDefs,
  upcomingRaceSpaceDefs,
  RACE_COUNTRIES,
  isTrainableRaceEvent,
  raceEventPlanDistance,
} from "../spaceDefs";

describe("SPACE_DEFS config invariants", () => {
  it("ships the curated sets: 8 interest + 65 races", () => {
    expect(SPACE_DEFS.filter((d) => d.kind === "interest")).toHaveLength(8);
    expect(SPACE_DEFS.filter((d) => d.kind === "race")).toHaveLength(65);
    expect(SPACE_DEFS).toHaveLength(73);
  });

  it("ids are unique, url-safe slugs", () => {
    expect(new Set(SPACE_IDS).size).toBe(SPACE_IDS.length);
    for (const id of SPACE_IDS) {
      expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    }
  });

  it("only interest and race kinds ship (location still schema-only)", () => {
    for (const d of SPACE_DEFS) {
      expect(["interest", "race"]).toContain(d.kind);
    }
  });

  it("accents stay inside the closed palette", () => {
    for (const d of SPACE_DEFS) {
      expect(["running", "lifting", "brand"]).toContain(d.accent);
    }
  });

  it("every space has a name and a tagline", () => {
    for (const d of SPACE_DEFS) {
      expect(d.name.length).toBeGreaterThan(0);
      expect(d.tagline.length).toBeGreaterThan(0);
      expect(spaceDef(d.id)).toBe(d);
    }
  });
});

describe("race event blocks (Races & Events plan, locked 2026-07-19)", () => {
  it("every race def carries an event block; interest defs never do", () => {
    for (const d of SPACE_DEFS) {
      if (d.kind === "race") expect(d.event, d.id).toBeDefined();
      else expect(d.event, d.id).toBeUndefined();
    }
  });

  it("event fields are well-formed", () => {
    for (const d of SPACE_DEFS) {
      if (!d.event) continue;
      expect(d.event.dateKey, d.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(["5k", "10k", "half", "marathon", "ultra"], d.id).toContain(
        d.event.distance
      );
      if (d.event.distance === "ultra") {
        expect(d.event.distanceKm, d.id).toBeGreaterThan(42.195);
      } else {
        expect(d.event.distanceKm, d.id).toBeUndefined();
      }
      expect(d.event.city.length, d.id).toBeGreaterThan(0);
      expect(Object.keys(RACE_COUNTRIES), d.id).toContain(d.event.countryCode);
      expect(d.event.countryFlag.length, d.id).toBeGreaterThan(0);
      expect(d.event.websiteUrl, d.id).toMatch(/^https:\/\//);
      if (d.event.elevation !== undefined) {
        expect(["flat", "rolling", "hilly"], d.id).toContain(d.event.elevation);
      }
    }
  });

  it("one city has one flag: the country's, as the Location filter draws it", () => {
    const flags = new Map<string, Set<string>>();
    for (const { id, event } of SPACE_DEFS) {
      if (!event) continue;
      const country = event.countryCode.replace(/[A-Z]/g, (letter) =>
        String.fromCodePoint(0x1f1e6 + letter.charCodeAt(0) - 65)
      );
      expect(event.countryFlag, `${id}, ${event.city}`).toBe(country);
      flags.set(
        event.city,
        (flags.get(event.city) ?? new Set()).add(event.countryFlag)
      );
    }
    expect([...flags].filter(([, seen]) => seen.size > 1)).toEqual([]);
  });

  it("a race's place is short enough for its card, which cuts a long one off", () => {
    for (const { id, event } of SPACE_DEFS)
      if (event) expect(event.city.length, id).toBeLessThanOrEqual(18);
  });

  it("race spaces are coral (running accent) — the closed-palette sport code", () => {
    for (const d of SPACE_DEFS) {
      if (d.kind === "race") expect(d.accent, d.id).toBe("running");
    }
  });

  it("raceSpaceDefs() returns all races sorted soonest first", () => {
    const races = raceSpaceDefs();
    expect(races).toHaveLength(65);
    const keys = races.map((d) => d.event!.dateKey);
    expect(keys).toEqual([...keys].sort());
  });

  it("upcomingRaceSpaceDefs hides past races, keeps race day itself (Q2)", () => {
    const first = raceSpaceDefs()[0].event!.dateKey; // the soonest edition
    // On race day it remains available in the training picker.
    expect(upcomingRaceSpaceDefs(first).map((d) => d.event!.dateKey)).toContain(
      first
    );
    // The day after, only later editions remain in the training picker.
    const next = new Date(`${first}T12:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    const dayAfter = next.toISOString().slice(0, 10);
    const after = upcomingRaceSpaceDefs(dayAfter).map((d) => d.event!.dateKey);
    expect(after).not.toContain(first);
    expect(after).toHaveLength(
      raceSpaceDefs().filter((d) => d.event!.dateKey > first).length
    );
    // Far future: everything hidden, none invented.
    expect(upcomingRaceSpaceDefs("2099-01-01")).toHaveLength(0);
  });
});

describe("config ↔ firestore.rules parity (isKnownSpaceId)", () => {
  it("the rules allowlist is set-equal to SPACE_IDS", () => {
    const rules = readFileSync(
      resolve(__dirname, "../../../../firestore.rules"),
      "utf8"
    );
    const fnMatch = rules.match(
      /function isKnownSpaceId\([^)]*\)\s*\{[\s\S]*?return[^[]*\[([\s\S]*?)\]/
    );
    expect(fnMatch, "isKnownSpaceId not found in firestore.rules").toBeTruthy();
    const ruleIds = Array.from(fnMatch![1].matchAll(/'([^']+)'/g)).map(
      (m) => m[1]
    );
    expect(new Set(ruleIds)).toEqual(new Set(SPACE_IDS));
  });
});

describe("config ↔ functions parity (lib/spaceIds.js)", () => {
  it("the deletion executor's server-side id list is set-equal to SPACE_IDS", () => {
    /* Tested-copy rule: the executor's bounded spaces sweep iterates
       functions/lib/spaceIds.js — the server-side mirror of this
       config. Drift means a new space's memberships/posts silently
       survive account deletion. */
    const js = readFileSync(
      resolve(__dirname, "../../../../functions/lib/spaceIds.js"),
      "utf8"
    );
    const arrMatch = js.match(/SPACE_IDS = Object\.freeze\(\[([\s\S]*?)\]\)/);
    expect(
      arrMatch,
      "SPACE_IDS not found in functions/lib/spaceIds.js"
    ).toBeTruthy();
    const serverIds = Array.from(arrMatch![1].matchAll(/"([^"]+)"/g)).map(
      (m) => m[1]
    );
    expect(new Set(serverIds)).toEqual(new Set(SPACE_IDS));
  });
});

/* Run26 (2): the plan a listed race trains for. A road race's own distance;
   an ultra's the plan's ultra nearest its kilometres, the bands split
   halfway between them, and none past 130 km or without kilometres. */
describe("raceEventPlanDistance", () => {
  const ultra = (distanceKm?: number) =>
    raceEventPlanDistance({ distance: "ultra", distanceKm });

  it("keeps a road race's distance", () => {
    for (const distance of ["5k", "10k", "half", "marathon"] as const)
      expect(raceEventPlanDistance({ distance })).toBe(distance);
  });

  it("takes an ultra to the plan nearest its kilometres", () => {
    expect(ultra(42.195)).toBeNull();
    expect(ultra(45)).toBe("50k");
    expect(ultra(50)).toBe("50k");
    expect(ultra(64.9)).toBe("50k");
    expect(ultra(65)).toBe("50mi");
    expect(ultra(80.5)).toBe("50mi");
    expect(ultra(89.9)).toBe("50mi");
    expect(ultra(90)).toBe("100k");
    expect(ultra(100)).toBe("100k");
    expect(ultra(129.9)).toBe("100k");
    // Nearer 100 miles, which has no plan.
    expect(ultra(130)).toBeNull();
    expect(ultra(161)).toBeNull();
    expect(ultra(undefined)).toBeNull();
  });

  it("trains the listed ultras, each by its kilometres", () => {
    const ultras = raceSpaceDefs().filter(
      (race) => race.event!.distance === "ultra"
    );
    expect(ultras.length).toBeGreaterThan(0);
    for (const race of ultras) {
      expect(race.event!.distanceKm, race.id).toBeGreaterThan(0);
      expect(isTrainableRaceEvent(race.event!), race.id).toBe(true);
    }
    expect(raceEventPlanDistance(spaceDef("chiltern-50")!.event!)).toBe("50k");
    expect(
      raceEventPlanDistance(spaceDef("race-to-the-king-100k")!.event!)
    ).toBe("100k");
  });
});
