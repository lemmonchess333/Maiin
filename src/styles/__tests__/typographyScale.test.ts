/**
 * Typography scale & polish contracts (DESIGN_GUIDE §4).
 *
 * Pins the stylesheet and source invariants that keep the type system tight:
 *   1. Every custom `--text-*` scale token in `src/index.css` declares a paired
 *      `--text-*--line-height`, so non-heading elements (`<p>`, `<span>`) using
 *      a scale token never inherit paragraph leading.
 *   2. A size has one step whichever name asks for it (`text-2xl` is
 *      `text-h2`), and the titles grow by a fixed step at larger text
 *      (`calc(1rem + Npx)`), so none outgrows a 320pt screen.
 *   3. `tracking-tight` (-0.025em) is never applied to small Barlow UI text
 *      (`text-xs`, `text-sm`, `text-micro`, `text-small`, `text-caption`).
 *   4. `blockquote` / `q` declare progressive `hanging-punctuation`.
 *   5. Long-form legal and support pages render at `text-body` (17px) capped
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

  it("gives each size one step, whichever of its two names is used", () => {
    // Tailwind's own xl, 2xl and 3xl sat up to 1.25px off h3, h2 and h1,
    // so two titles on one screen did not match.
    const SAME: [string, string][] = [
      ["xs", "micro"],
      ["sm", "small"],
      ["base", "body"],
      ["xl", "h3"],
      ["2xl", "h2"],
      ["3xl", "h1"],
      ["4xl", "hero"],
      ["5xl", "display"],
    ];
    const paired = (name: string, what: string) =>
      new RegExp(`--text-${name}--${what}:\\s*([-0-9.a-z]+);`).exec(
        indexCss
      )?.[1];
    for (const [tailwind, ours] of SAME) {
      expect(indexCss, tailwind).toMatch(
        new RegExp(`--text-${tailwind}:\\s*var\\(--ds-text-${ours}\\);`)
      );
      for (const what of ["line-height", "letter-spacing"])
        expect(paired(tailwind, what), `${tailwind} ${what}`).toBe(
          paired(ours, what)
        );
    }
  });

  it("reads at 13, 15 and 17px, and titles grow by a step at large text", () => {
    const tokens = readFileSync(resolve(srcRoot, "styles/tokens.css"), "utf8");
    for (const [step, rem] of [
      ["micro", "0.8125rem"],
      ["small", "0.9375rem"],
      ["body", "1.0625rem"],
      ["caption", "0.6875rem"],
    ])
      expect(tokens).toContain(`--ds-text-${step}: ${rem};`);
    // 1rem plus px: at double text a 32px title is 48px, not 64px.
    for (const step of ["h3", "h2", "h1", "hero", "display"])
      expect(tokens).toMatch(
        new RegExp(`--ds-text-${step}:\\s*calc\\(1rem \\+ \\d+px\\);`)
      );
  });

  it("enables progressive hanging-punctuation for quotes", () => {
    expect(indexCss).toMatch(
      /blockquote,\s*q\s*\{\s*hanging-punctuation:\s*first allow-end last;\s*\}/
    );
  });

  it("does not apply tracking-tight to small Barlow UI text (<= 15px)", () => {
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
      `tracking-tight (-0.025em) compresses small Barlow text. Leave <= 15px text at default tracking:\n  ` +
        offenders.join("\n  ")
    ).toEqual([]);
  });

  it("sets long-form legal and support reading copy to text-body with max-w-prose", () => {
    for (const page of [
      "src/pages/TermsOfService.tsx",
      "src/pages/PrivacyPolicy.tsx",
      "src/pages/Support.tsx",
    ]) {
      const src = readFileSync(resolve(repoRoot, page), "utf8");
      expect(src, `${page} is not in LegalPage`).toContain("<LegalPage");
    }
    const shell = readFileSync(
      resolve(srcRoot, "components/legal/LegalPage.tsx"),
      "utf8"
    );
    expect(shell).toContain("max-w-prose");
    expect(shell).toContain("text-body");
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
      "components/home/HomeMomentRow.tsx",
      "components/home/SessionHero.tsx",
      "components/onboarding/SetupTheme.tsx",
      "components/review/ReviewOpening.tsx",
      "components/review/TrainingRecapStory.tsx",
      "components/share/ShareCardRenderer.tsx",
      "features/challenges/MedalArt.tsx",
      "features/challenges/MedalShareCard.tsx",
      "features/streaks/medalTextures.ts",
      "lib/bestPrint.ts", // The 4:5 running record share card, including its preview.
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
    // The stylesheet's one use is the title over a photograph: Home's,
    // Train's, a month's recap and a week's, with the week's name beside
    // its photograph on Home (§14be).
    const uses = readFileSync(
      resolve(srcRoot, "styles/components.css"),
      "utf8"
    ).match(/font-family:\s*"Archivo/g);
    expect(uses).toHaveLength(1);
  });
});
