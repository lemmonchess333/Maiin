/**
 * Settings draws its rows one way.
 *
 * Seven of its twelve pages had drawn their own: three radii, five left
 * edges, and grey boxes that in light read as rows switched off. A page's
 * rows are `SettingsGroup`, `SettingsRow` and `SettingsItem`; this fails on
 * a page that starts a list of its own.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const DIRS = ["src/components/settings", "src/pages/settings"];

/** A grey row (`rounded-lg bg-muted`), a ruled list, a heading set in. */
const HAND_MADE = [
  /rounded-(?:lg|xl) bg-muted(?:\/\d+)?[^"]*\bp[xy]?-/,
  /\bdivide-y\b/,
  /<SectionHeading[^>]*className="[^"]*\bpx-1\b/,
];

const files = DIRS.flatMap((dir) =>
  readdirSync(resolve(process.cwd(), dir))
    .filter((name) => name.endsWith(".tsx"))
    .map((name) => join(dir, name))
);

describe("Settings' rows come from SettingsList", () => {
  it("reads the pages it claims to", () => {
    expect(files.length).toBeGreaterThan(30);
  });

  it.each(files)("%s draws no rows of its own", (file) => {
    const src = readFileSync(resolve(process.cwd(), file), "utf8");
    for (const pattern of HAND_MADE) expect(src).not.toMatch(pattern);
  });
});
