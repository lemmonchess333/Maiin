/**
 * Pins the accessibility audit fixes that live in markup and stylesheets
 * rather than a rendered component: the skip link's colours, plain-input
 * keyboard focus, and Reduce Transparency on iPhone (the attribute, since
 * WebKit never matches the media query).
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (rel: string) => readFileSync(resolve(repoRoot, rel), "utf8");

describe("skip link contrast", () => {
  it("uses the colour that reads on primary in both themes", () => {
    const html = read("index.html");
    expect(html).toContain("focus:bg-primary");
    expect(html).toContain("focus:text-primary-foreground");
    expect(html).not.toContain("focus:text-white");
  });
});

describe("plain input keyboard focus", () => {
  it("draws one 2px ring on a focused field that is not .ds-input", () => {
    const css = read("src/index.css").replace(/\/\*[\s\S]*?\*\//g, "");
    const focusBlock = css.match(
      /input:not\(\.ds-input\)[\s\S]*?:focus,\s*textarea:not\(\.ds-input\):focus,\s*select:not\(\.ds-input\):focus \{([^}]*)\}/
    );
    expect(focusBlock?.[1] ?? "").not.toMatch(/outline:\s*none/);
    const visible = css.match(
      /input:not\(\.ds-input\)[\s\S]*?:focus-visible,\s*textarea:not\(\.ds-input\):focus-visible,\s*select:not\(\.ds-input\):focus-visible \{([^}]*)\}/
    );
    expect(visible?.[1] ?? "").toMatch(
      /outline:\s*2px solid hsl\(var\(--primary\)\)/
    );
    expect(visible?.[1] ?? "").toMatch(/outline-offset:\s*2px/);
    // The 12% glow must not sit inside the ring (one ring, §14ab).
    expect(visible?.[1] ?? "").toMatch(/box-shadow:\s*none/);
  });
});

describe("Reduce Transparency on iPhone", () => {
  it.each([
    "src/components/home/breathing.css",
    "src/components/workout/restDial.css",
    "src/components/review/weekCoverFan.css",
  ])("%s selects the attribute beside the media query", (file) => {
    const css = read(file);
    expect(css).toMatch(/@media \(prefers-reduced-transparency: reduce\)/);
    expect(css).toMatch(/:root\[data-reduced-transparency\]/);
  });

  it("sets the attribute from the phone's setting at start", () => {
    expect(read("src/main.tsx")).toContain("startReducedTransparencySync");
    expect(read("src/lib/reducedTransparency.ts")).toContain(
      "data-reduced-transparency"
    );
  });
});
