/**
 * The website's photographs: every row of the manifest has its files and
 * its sizes, no file is there without a row, and the foot credits everyone
 * who took one.
 */
import { describe, expect, it } from "vitest";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import manifest from "@/website/photos/manifest.json";
import sizes from "@/website/photos/sizes.json";
import { PHOTO_CREDITS } from "@/website/photos/credits";
import { sitePhoto, type SitePhotoName } from "@/website/photos";

const names = Object.keys(manifest.photos) as SitePhotoName[];

describe("the website's photographs", () => {
  it("has the files the manifest and sizes.json name, and no others", () => {
    expect(Object.keys(sizes).sort()).toEqual([...names].sort());
    const wanted = names.flatMap((name) =>
      sizes[name].widths.map((w) => `${name}-${String(w)}.webp`)
    );
    const there = readdirSync(join(process.cwd(), "src/website/photos")).filter(
      (f) => f.endsWith(".webp")
    );
    expect(there.sort()).toEqual(wanted.sort());
  });

  it("says what is in each picture, never who it stands for", () => {
    for (const photo of Object.values(manifest.photos)) {
      expect(photo.alt).toMatch(/^[A-Z].+\.$/);
      expect(photo.alt).not.toMatch(/\b(member|user|runner Tropos|our)\b/i);
      expect(photo.sourceUrl).toMatch(/^https:\/\/unsplash\.com\/photos\//);
    }
  });

  it("credits everyone in the foot, by name", () => {
    const people = Object.values(manifest.photos).map((p) => p.photographer);
    expect([...PHOTO_CREDITS]).toEqual([...new Set(people)].sort());
  });

  it("offers each width once in the srcset", () => {
    for (const name of names) {
      const photo = sitePhoto(name);
      expect(photo.src).toBeTruthy();
      expect(photo.srcSet).not.toContain("undefined");
      expect(photo.srcSet.split(", ")).toHaveLength(sizes[name].widths.length);
    }
  });
});
