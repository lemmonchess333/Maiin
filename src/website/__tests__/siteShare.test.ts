import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { sitePagesWith } from "@/website/sitePages";

const folder = resolve(__dirname, "../og");

/** A baseline or progressive JPEG's size, from its frame header. */
function jpegSize(path: string): [number, number] {
  const bytes = readFileSync(path);
  for (let at = 2; at < bytes.length; at += 2 + bytes.readUInt16BE(at + 2)) {
    const marker = bytes[at + 1];
    if (marker >= 0xc0 && marker <= 0xc2)
      return [bytes.readUInt16BE(at + 7), bytes.readUInt16BE(at + 5)];
  }
  throw new Error(`no frame in ${path}`);
}

describe("the pictures a pasted link shows", () => {
  const wanted = new Set(
    sitePagesWith(true)
      .filter((page) => page.image !== "/og/home.jpg" || page.key === "home")
      .map((page) => basename(page.image))
  );

  it("has no picture without a page", () => {
    for (const file of readdirSync(folder)) expect(wanted).toContain(file);
  });

  it.each(readdirSync(folder))(
    "%s is 1200 by 630 and 90 kB or less",
    (file) => {
      const path = join(folder, file);
      expect(jpegSize(path)).toEqual([1200, 630]);
      expect(statSync(path).size).toBeLessThanOrEqual(90_000);
    }
  );

  it("has one for every page in the sitemap that names its own", () => {
    const files = readdirSync(folder);
    const missing = sitePagesWith(true)
      .filter((page) => page.inSitemap)
      .map((page) => basename(page.image))
      .filter((name) => !files.includes(name));
    expect(missing).toEqual([]);
  });
});
