/**
 * The website's colours read on the grounds it puts them on: text at 4.5:1,
 * a day's name and a control's mark at 3:1 (WCAG 2.2 AA), on the light
 * page, the white and lavender chapters and the dark ones.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const SHEETS = [
  "src/styles/tokens.css",
  "src/styles/components.css",
  "src/index.css",
  "src/website/styles/palette.css",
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

const light = declared(":root");
const lavender = { ...light, ...declared(".site-lavender") };
const dark = { ...light, ...declared(".dark") };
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
  it.each([
    ["the page", light, "--background", [...TEXT, ...SPORTS]],
    ["the white chapter", light, "--card", [...TEXT, ...SPORTS]],
    ["Monday's lavender", lavender, "--site-lift-stage", [...TEXT, SPORTS[0]]],
    ["the dark chapter", dark, "--background", [...TEXT, ...SPORTS]],
    ["a card in the dark", dark, "--card", [...TEXT, ...SPORTS]],
  ] as const)("reads on %s", (_, theme, ground, texts) => {
    for (const text of texts)
      expect(contrast(theme, text, ground), text).toBeGreaterThanOrEqual(4.5);
  });

  it("has a day's name at 3:1 on every ground it stands on", () => {
    for (const word of WORDS) {
      for (const ground of ["--background", "--card"])
        expect(
          contrast(light, word, ground),
          `${word} on ${ground}`
        ).toBeGreaterThanOrEqual(3);
      expect(contrast(dark, word, "--background"), word).toBeGreaterThanOrEqual(
        3
      );
    }
    expect(
      contrast(light, "--site-word-lift", "--site-lift-stage")
    ).toBeGreaterThanOrEqual(3);
  });

  it("draws a control's edge at 3:1", () => {
    expect(contrast(light, "--control-edge", "--card")).toBeGreaterThanOrEqual(
      3
    );
    expect(
      contrast(dark, "--muted-foreground", "--card")
    ).toBeGreaterThanOrEqual(3);
  });
});

describe("a dark chapter on the light page", () => {
  it("works out every colour the utility classes read again", () => {
    // `--color-foreground: hsl(var(--foreground))` was settled at the
    // page's root, in light. The names the app's own nested dark sets
    // (`.dark.on-photo`) are the ones a chapter has to.
    const chapter = Object.keys(declared(".dark"));
    const app = Object.keys(declared(".dark.on-photo")).filter((name) =>
      name.startsWith("--color-")
    );
    expect(app.length).toBeGreaterThan(30);
    expect(app.filter((name) => !chapter.includes(name))).toEqual([]);
  });
});
