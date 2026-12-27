/**
 * Typography scale & polish contracts (DESIGN_GUIDE §4).
 *
 * Pins the stylesheet and source invariants that keep the type system tight:
 *   1. Every custom `--text-*` scale token in `src/index.css` declares a paired
 *      `--text-*--line-height`, so non-heading elements (`<p>`, `<span>`) using
 *      a scale token never inherit paragraph leading.
 *   2. Display-size utilities (`text-2xl` through `text-5xl`) use additive
 *      Dynamic Type scaling (`calc(1rem + Npx)` / `--ds-text-hero` /
 *      `--ds-text-display`) so KPI figures never invert `text-h1` at 2x text.
 *   3. `tracking-tight` (-0.025em) is never applied to small Barlow UI text
 *      (`text-xs`, `text-sm`, `text-micro`, `text-small`, `text-caption`).
 *   4. `blockquote` / `q` declare progressive `hanging-punctuation`.
 *   5. Long-form legal and support pages render at `text-body` (16px) capped
 *      at `max-w-prose` (65ch).
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve, relative } from "node:path";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const srcRoot = resolve(repoRoot, "src");
const indexCss = readFileSync(resolve(srcRoot, "index.css"), "utf8");

function walkTsx(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = resolve(dir, name);
    if (statSync(full).isDirectory()) {
      if (
        name === "node_modules" ||
        name === "__tests__" ||
        name === "test" ||
        name === "dev"
      )
        continue;
      walkTsx(full, out);
    } else if (full.endsWith(".tsx")) {
      out.push(full);
    }
  }
  return out;
}

function classNameChunks(src: string): string[] {
  const chunks: string[] = [];
  for (const m of src.matchAll(/className=("([^"]*)"|'([^']*)')/g)) {
    chunks.push(m[2] ?? m[3] ?? "");
  }
  for (const m of src.matchAll(/className=\{`([\s\S]*?)`\}/g)) {
    chunks.push(m[1]);
  }
  for (const m of src.matchAll(
    /className=\{(?:cn|clsx|twMerge)\(([\s\S]*?)\)\}/g
  )) {
    let combined = "";
    for (const s of m[1].matchAll(/[`"']([^`"']*)[`"']/g))
      combined += " " + s[1];
    chunks.push(combined);
  }
  return chunks;
}

describe("typography scale contracts", () => {
  const CUSTOM_SCALE_TOKENS = [
    "display",
    "hero",
    "h1",
    "h2",
    "h3",
    "body",
    "small",
    "micro",
    "caption",
  ];

  it("pairs every custom --text-* scale token with a --text-*--line-height", () => {
    for (const step of CUSTOM_SCALE_TOKENS) {
      expect(indexCss, `missing --text-${step}`).toMatch(
        new RegExp(`--text-${step}:\\s*var\\(--ds-text-${step}\\);`)
      );
      expect(indexCss, `missing --text-${step}--line-height`).toMatch(
        new RegExp(`--text-${step}--line-height:\\s*[0-9.]+;`)
      );
    }
  });

  it("scales display-size Tailwind utilities (xl-5xl) additively for Dynamic Type", () => {
    expect(indexCss).toMatch(/--text-xl:\s*calc\(1rem \+ 4px\);/);
    expect(indexCss).toMatch(/--text-xl--line-height:\s*[0-9.]+;/);
    expect(indexCss).toMatch(/--text-2xl:\s*calc\(1rem \+ 8px\);/);
    expect(indexCss).toMatch(/--text-2xl--line-height:\s*[0-9.]+;/);
    expect(indexCss).toMatch(/--text-3xl:\s*calc\(1rem \+ 14px\);/);
    expect(indexCss).toMatch(/--text-3xl--line-height:\s*[0-9.]+;/);
    expect(indexCss).toMatch(/--text-4xl:\s*var\(--ds-text-hero\);/);
    expect(indexCss).toMatch(/--text-4xl--line-height:\s*[0-9.]+;/);
    expect(indexCss).toMatch(/--text-5xl:\s*var\(--ds-text-display\);/);
    expect(indexCss).toMatch(/--text-5xl--line-height:\s*[0-9.]+;/);
  });

  it("enables progressive hanging-punctuation for quotes", () => {
    expect(indexCss).toMatch(
      /blockquote,\s*q\s*\{\s*hanging-punctuation:\s*first allow-end last;\s*\}/
    );
  });

  it("does not apply tracking-tight to small Barlow UI text (<= 14px)", () => {
    const offenders: string[] = [];
    for (const file of walkTsx(srcRoot)) {
      const rel = relative(repoRoot, file).replaceAll("\\", "/");
      const src = readFileSync(file, "utf8");
      for (const chunk of classNameChunks(src)) {
        const tokens = chunk.split(/\s+/);
        if (!tokens.includes("tracking-tight")) continue;
        const small = tokens.find((t) =>
          /^text-(?:xs|sm|micro|small|caption)$/.test(t)
        );
        if (small) offenders.push(`${rel}  ${small} + tracking-tight`);
      }
    }
    expect(
      offenders,
      `tracking-tight (-0.025em) compresses small Barlow text. Leave <= 14px text at default tracking:\n  ` +
        offenders.join("\n  ")
    ).toEqual([]);
  });

  it("sets long-form legal and support reading copy to 16px text-body with max-w-prose", () => {
    for (const page of [
      "src/pages/TermsOfService.tsx",
      "src/pages/PrivacyPolicy.tsx",
      "src/pages/Support.tsx",
    ]) {
      const src = readFileSync(resolve(repoRoot, page), "utf8");
      expect(src, `${page} missing max-w-prose`).toContain("max-w-prose");
      expect(src, `${page} missing text-body`).toContain("text-body");
    }
  });

  it("caps UI extrabold at Barlow 700, disables faux-bold, and sets clocks and finishes in the UI face", () => {
    const barlowCss = readFileSync(
      resolve(srcRoot, "styles/barlow.css"),
      "utf8"
    );
    const componentsCss = readFileSync(
      resolve(srcRoot, "styles/components.css"),
      "utf8"
    );
    expect(indexCss).toMatch(/--font-weight-extrabold:\s*700;/);
    expect(indexCss).toMatch(/font-synthesis-weight:\s*none;/);
    expect(componentsCss).toMatch(
      /\.ds-display-figure\s*\{[^}]*font-family:\s*var\(--font-figure\)/
    );
    expect(componentsCss).not.toMatch(
      /\.ds-display-figure[^{]*\{[^}]*font-style:\s*italic/
    );
    expect(barlowCss).not.toMatch(/font-weight:\s*800;/);
    expect(barlowCss).not.toContain("barlow-latin-800-normal");
  });

  /* The slanted Archivo began on the finish screens and share cards, and by
     December 2026 it was in the rest timer, the holds, the circuit clock and
     the live run too. The owner: "it looks like we've joined 4 different
     apps all together into one screen". Every screen's words and figures are
     Barlow now; these are the places a second face still belongs. */
  it("keeps Archivo to words over a photograph, medals and share cards", () => {
    const ALLOWED = new Set([
      "components/home/SessionHero.tsx",
      "components/share/ShareCardRenderer.tsx",
      "features/challenges/MedalArt.tsx",
      "features/challenges/MedalShareCard.tsx",
      "features/streaks/medalTextures.ts",
      "styles/archivo-cover.css",
      "styles/components.css",
      // The website's name for a session, in the app's own cover face.
      "website/styles/site.css",
    ]);
    const SETS_IT =
      /["']@fontsource-variable\/archivo|["']@\/styles\/archivo-cover|["']Archivo (?:Variable|Cover)["']|--font-arena/;
    const found: string[] = [];
    const visit = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = resolve(dir, name);
        if (statSync(full).isDirectory()) {
          if (!["__tests__", "test", "dev"].includes(name)) visit(full);
        } else if (/\.(?:tsx?|css)$/.test(name)) {
          if (SETS_IT.test(readFileSync(full, "utf8")))
            found.push(relative(srcRoot, full));
        }
      }
    };
    visit(srcRoot);
    expect(found.sort()).toEqual([...ALLOWED].sort());
    // The stylesheet's one use is the title over Home's and Train's photo.
    const uses = readFileSync(
      resolve(srcRoot, "styles/components.css"),
      "utf8"
    ).match(/font-family:\s*"Archivo/g);
    expect(uses).toHaveLength(1);
  });
});
