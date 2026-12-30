/**
 * What the build writes for Settings > Credits and licences: every package
 * the app ships, with the notice and the words its licence asks to travel
 * with it. Read from the packages installed, so a dependency added tomorrow
 * is held to the same.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import {
  SWIFT_PACKAGES,
  licenceGroups,
  openSourceLicences,
  shippedPackages,
  type LicenceGroup,
} from "./open-source-licences";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dependencies = Object.keys(
  JSON.parse(readFileSync(join(root, "package.json"), "utf8")).dependencies
);
const flat = (text: string) => text.replace(/\s+/g, " ").trim();

let groups: LicenceGroup[];
let text: string;
beforeAll(() => {
  groups = licenceGroups(root);
  text = openSourceLicences(root);
});

describe("the open-source licences", () => {
  it("name every package the app ships, and what those are built on", () => {
    const lines = new Set(text.split("\n"));
    const shipped = shippedPackages(root).map((p) => p.name);
    expect(shipped.length).toBeGreaterThan(200);
    // A dependency of a dependency, so the walk goes past the first step.
    expect(shipped).toEqual(expect.arrayContaining(["scheduler", "clsx"]));
    for (const name of [...dependencies, ...shipped])
      expect(lines, name).toContain(name);
  });

  it("give every package the words of its licence", () => {
    for (const { licence, packages, text: words } of groups) {
      const who = `${licence || "no licence"}: ${packages.map((p) => p.name).join(", ")}`;
      expect(licence, who).toBeTruthy();
      expect(words.length, who).toBeGreaterThan(400);
    }
  });

  it("keep every word of each licence a package carries, and its copyright lines", () => {
    const said = flat(text).toLowerCase().replace(/\W+/g, " ");
    for (const pkg of shippedPackages(root)) {
      expect(said, pkg.name).toContain(
        flat(pkg.text).toLowerCase().replace(/\W+/g, " ").trim()
      );
      for (const notice of pkg.notices)
        expect(text, pkg.name).toContain(notice);
    }
    expect(text).toContain(
      "Copyright (c) Meta Platforms, Inc. and affiliates."
    );
  });

  it("say where the Mozilla-licensed package's source is, as that licence asks", () => {
    const mozilla = groups.filter((g) => g.licence.startsWith("MPL"));
    expect(mozilla.length).toBeGreaterThan(0);
    for (const { packages } of mozilla)
      for (const { name, notices } of packages)
        expect(notices.join(" "), name).toMatch(/Source: https:\/\/\S+/);
  });

  it("name the Swift packages the iPhone's plugins bring in", () => {
    // Each plugin's own Package.swift, less Capacitor, which npm brings too,
    // and Facebook sign-in, which Tropos builds without (its traits).
    const app = readFileSync(
      join(root, "ios/App/CapApp-SPM/Package.swift"),
      "utf8"
    );
    expect(app).toMatch(/traits: \["Google"\]/);
    const urls = dependencies.flatMap((name) => {
      const file = join(root, "node_modules", name, "Package.swift");
      if (!existsSync(file)) return [];
      return [
        ...readFileSync(file, "utf8").matchAll(
          /\.package\(url: "https:\/\/github\.com\/[^/]+\/([^"/]+?)(?:\.git)?"/g
        ),
      ].map((m) => m[1]);
    });
    expect(urls).toContain("firebase-ios-sdk");
    const listed = SWIFT_PACKAGES.map((p) => p.name);
    for (const url of new Set(urls))
      if (!["capacitor-swift-pm", "facebook-ios-sdk"].includes(url))
        expect(listed).toContain(url);
    for (const name of listed) expect(text.split("\n")).toContain(name);
  });

  it("are not kept in the repo, where they would go stale", () => {
    expect(readdirSync(join(root, "public/legal"))).not.toContain(
      "open-source.txt"
    );
  });
});
