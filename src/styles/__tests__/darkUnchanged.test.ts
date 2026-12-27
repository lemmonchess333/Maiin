/**
 * Dark mode as it stood before light mode was redrawn (23 December 2026).
 *
 * The light theme's page, greys, sport colours and shadows all moved in one
 * pass, and most of them are set in `:root`, which dark inherits wherever
 * `.dark` says nothing. So a light value changed there can move dark with
 * no line in a diff naming it. This resolves every custom property the dark
 * theme ends up with, `var()` included, and compares it with the values
 * written down before the first one moved.
 *
 * A name in the JSON is a promise. When dark is meant to change, change the
 * number here in the same commit, as the decision it is.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import pinned from "./darkUnchanged.json";

const read = (file: string) =>
  readFileSync(resolve(process.cwd(), file), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    ""
  );

/** Every custom property a top-level rule with exactly this selector sets. */
function declared(css: string, selector: string): Record<string, string> {
  const out: Record<string, string> = {};
  const head = new RegExp(
    `^${selector.replace(/[.:]/g, "\\$&")}\\s*\\{([^}]*)\\}`,
    "gm"
  );
  for (const [, body] of css.matchAll(head))
    for (const [, name, value] of body.matchAll(/(--[\w-]+)\s*:([^;]+);/g))
      out[name] = value.trim().replace(/\s+/g, " ");
  return out;
}

/** The browser's own order: tokens and components are imported first. */
const SHEETS = [
  "src/styles/tokens.css",
  "src/styles/components.css",
  "src/index.css",
].map(read);
const all = (selector: string) =>
  Object.assign({}, ...SHEETS.map((css) => declared(css, selector))) as Record<
    string,
    string
  >;

function resolveVars(props: Record<string, string>) {
  const value = (raw: string, depth = 0): string =>
    depth > 12
      ? raw
      : raw.replace(/var\((--[\w-]+)(?:,[^()]*)?\)/g, (whole, name) =>
          name in props ? value(props[name], depth + 1) : whole
        );
  return Object.fromEntries(
    Object.entries(props).map(([name, raw]) => [name, value(raw)])
  );
}

/* What is not colour or depth is shared by the themes and moves with both:
   the type ladder and the room the bars take. */
const SHARED = /^--(ds-text|text|tab-bar|page|safe|keyboard|mini-bar)-/;

const dark = { ...all("@theme"), ...all(":root"), ...all(".dark") };
const onPhoto = { ...dark, ...all(".dark.on-photo") };

const now = {
  dark: resolveVars(dark),
  onPhoto: Object.fromEntries(
    Object.entries(resolveVars(onPhoto)).filter(
      ([name]) => name in all(".dark.on-photo")
    )
  ),
};

describe("dark mode has not moved", () => {
  it.each(Object.entries(pinned.dark))("%s", (name, value) => {
    expect(now.dark[name]).toBe(value);
  });

  it.each(Object.entries(pinned.onPhoto))(
    "on a photograph, %s",
    (name, value) => {
      expect(now.onPhoto[name]).toBe(value);
    }
  );

  it("holds every colour and shadow the dark theme has", () => {
    const missing = Object.keys(now.dark).filter(
      (name) => !SHARED.test(name) && !(name in pinned.dark)
    );
    expect(missing, "write its dark value into darkUnchanged.json").toEqual([]);
  });

  it("gives words on a photograph every colour name the page has", () => {
    /* Tailwind works a `--color-*` name out at the root, in the page's
       theme, so a name missing here is the light page's on the photo. */
    const names = Object.keys(all("@theme")).filter(
      (name) =>
        name.startsWith("--color-") && /hsl\(var/.test(all("@theme")[name])
    );
    expect(names.length).toBeGreaterThan(30);
    expect(
      names
        .filter((name) => !(name in all(".dark.on-photo")))
        .filter((name) => !name.startsWith("--color-stage"))
    ).toEqual([]);
  });
});
