// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  readShoeRoles,
  recommendedShoeForActivity,
  resetShoeRolesCache,
  setShoeRole,
} from "../shoeRotation";

const SHOES = [
  { id: "peg", name: "Pegasus 41", isDefault: true, retired: false },
  { id: "speed", name: "Endorphin Speed 4", isDefault: false, retired: false },
  { id: "vapor", name: "Vaporfly 3", isDefault: false, retired: false },
  { id: "old-race", name: "Old Racer", isDefault: false, retired: true },
];

describe("shoeRotation", () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetShoeRolesCache();
  });

  afterEach(() => {
    window.localStorage.clear();
    resetShoeRolesCache();
  });

  it("persists and uid-isolates shoe roles", () => {
    setShoeRole("u1", "peg", "daily");
    setShoeRole("u1", "speed", "tempo");
    expect(readShoeRoles("u1")).toEqual({ peg: "daily", speed: "tempo" });
    expect(readShoeRoles("u2")).toEqual({});

    setShoeRole("u1", "speed", null);
    expect(readShoeRoles("u1")).toEqual({ peg: "daily" });
  });

  it("recommends the role-matched active shoe by run type and ignores retired pairs", () => {
    const roles = {
      peg: "daily" as const,
      speed: "tempo" as const,
      vapor: "race" as const,
      "old-race": "race" as const,
    };

    expect(
      recommendedShoeForActivity(SHOES, SHOES[0], roles, "race")
    ).toEqual({ shoeId: "vapor", matchedRole: "race" });

    expect(
      recommendedShoeForActivity(SHOES, SHOES[0], roles, "intervals")
    ).toEqual({ shoeId: "speed", matchedRole: "tempo" });

    expect(
      recommendedShoeForActivity(SHOES, SHOES[0], roles, "easy")
    ).toEqual({ shoeId: "peg", matchedRole: "daily" });

    // Falls back cleanly to default when no roles are tagged
    expect(
      recommendedShoeForActivity(SHOES, SHOES[0], {}, "tempo")
    ).toEqual({ shoeId: "peg", matchedRole: null });
  });
});
