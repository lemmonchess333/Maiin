/**
 * The website's colours read on the grounds it puts them on: text at 4.5:1,
 * a cover word and a control's mark at 3:1 (WCAG 2.2 AA).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const SHEETS = [
  "src/styles/tokens.css",
  "src/styles/components.css",
  "src/index.css",
  "src/website/styles/site.css",
].map((file) =>
  readFileSync(resolve(process.cwd(), file), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    ""
  )
);

/** Every custom property a rule with exactly this selector sets. */
function declared(selector: string): Record<string, string> {
  const out: Record<string, string> = {};
  const head = new RegExp(
    `^${selector.replace(/[.:]/g, "\\$&")}\\s*\\{([^}]*)\\}`,
    "gm"
  );
  for (const css of SHEETS)
    for (const [, body] of css.matchAll(head))
      for (const [, name, value] of body.matchAll(/(--[\w-]+)\s*:([^;]+);/g))
        out[name] = value.trim().replace(/\s+/g, " ");
  return out;
}

const dark = { ...declared(":root"), ...declared(".dark") };
type Theme = Record<string, string>;

/** A token's red, green and blue, 0 to 1, through `var()`. */
function rgb(theme: Theme, name: string): number[] {
  let value = theme[name];
  for (let i = 0; i < 6 && /^var\(/.test(value); i++)
    value = theme[/^var\((--[\w-]+)/.exec(value)?.[1] ?? ""];
  const [h, s, l] = (value.match(/[\d.]+/g) ?? []).map(Number);
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  return [0, 8, 4].map((n) => {
    const k = (n + h / 30) % 12;
    return l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  });
}

function luminance(colour: number[]): number {
  const [r, g, b] = colour.map((c) =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(theme: Theme, one: string, two: string): number {
  const [a, b] = [one, two]
    .map((name) => luminance(rgb(theme, name)))
    .sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
}

const TEXT = ["--foreground", "--muted-foreground"];
const SPORTS = ["--lifting-strong", "--running-strong", "--nutrition-strong"];
const WORDS = [
  "--site-word-lift",
  "--site-word-run",
  "--site-word-food",
  "--site-word-rest",
];

describe("the website's text", () => {
  it("starts in the dark theme with a matching browser colour", () => {
    const template = readFileSync(
      resolve(process.cwd(), "website.html"),
      "utf8"
    );
    expect(template).toMatch(/<html [^>]*class="dark"/);
    const colour = rgb(dark, "--background")
      .map((value) =>
        Math.round(value * 255)
          .toString(16)
          .padStart(2, "0")
      )
      .join("");
    expect(template).toContain(`<meta name="theme-color" content="#${colour}"`);
  });

  it.each([
    "--background",
    "--card",
    "--site-lift-stage",
    "--muted",
    "--track-fill",
  ])("reads on %s", (ground) => {
    for (const text of [...TEXT, ...SPORTS])
      expect(contrast(dark, text, ground), text).toBeGreaterThanOrEqual(4.5);
    for (const word of WORDS)
      expect(contrast(dark, word, ground), word).toBeGreaterThanOrEqual(3);
    for (const edge of ["--control-edge", "--muted-foreground"])
      expect(contrast(dark, edge, ground), edge).toBeGreaterThanOrEqual(3);
  });

  it("keeps the chosen label legible on a segmented control", () => {
    expect(
      contrast(dark, "--segment-thumb-foreground", "--segment-thumb")
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrast(dark, "--segment-thumb", "--track-fill")
    ).toBeGreaterThanOrEqual(3);
  });
});

describe("nested dark sections", () => {
  it("defines all the colour utilities used on a dark surface in the app", () => {
    const chapter = Object.keys(declared(".dark"));
    const app = Object.keys(declared(".dark.on-photo")).filter((name) =>
      name.startsWith("--color-")
    );
    expect(app.length).toBeGreaterThan(30);
    expect(app.filter((name) => !chapter.includes(name))).toEqual([]);
  });
});
