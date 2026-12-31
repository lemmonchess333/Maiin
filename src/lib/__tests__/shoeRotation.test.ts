import { describe, expect, it } from "vitest";
import { recommendedShoeForActivity, type ShoeRole } from "../shoeRotation";

const pair = (
  id: string,
  role: ShoeRole | null,
  over: { isDefault?: boolean; retired?: boolean } = {}
) => ({ id, name: id, isDefault: false, retired: false, role, ...over });

const SHOES = [
  pair("peg", "daily", { isDefault: true }),
  pair("speed", "tempo"),
  pair("vapor", "race"),
  pair("old-race", "race", { retired: true }),
];

describe("shoeRotation", () => {
  it("recommends the role-matched active shoe by run type and ignores retired pairs", () => {
    expect(recommendedShoeForActivity(SHOES, SHOES[0], "race")).toEqual({
      shoeId: "vapor",
      matchedRole: "race",
    });
    expect(recommendedShoeForActivity(SHOES, SHOES[0], "intervals")).toEqual({
      shoeId: "speed",
      matchedRole: "tempo",
    });
    expect(recommendedShoeForActivity(SHOES, SHOES[0], "easy")).toEqual({
      shoeId: "peg",
      matchedRole: "daily",
    });
  });

  it("falls back to the default when no pair has a role", () => {
    const none = SHOES.map((shoe) => ({ ...shoe, role: null }));
    expect(recommendedShoeForActivity(none, none[0], "tempo")).toEqual({
      shoeId: "peg",
      matchedRole: null,
    });
  });
});
