import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  WEBSITE_FIRST_PAINT_FONTS,
  firstPaintFontPreloads,
} from "./first-paint-fonts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const EMITTED = [
  "assets/index-Ab12Cd34.js",
  "assets/barlow-latin-ext-400-normal-lLTsRRxN.woff2",
  "assets/barlow-latin-400-normal-eXO_dkmS.woff2",
  "assets/barlow-latin-500-normal-B4kP2xQa.woff2",
  "assets/barlow-latin-600-normal-Cq1mT9zR.woff2",
  "assets/barlow-latin-700-normal-D7wE3nYu.woff2",
  "assets/barlow-vietnamese-700-normal-qRpaaN48.woff2",
  "assets/archivo-cover-latin-900-italic-Kf3nT8wB.woff2",
  "assets/archivo-latin-ext-wght-normal-C4zznr8T.woff2",
  "assets/archivo-latin-wght-normal-E0tuGl4L.woff2",
  "assets/archivo-vietnamese-wght-normal-XAtsl5Q_.woff2",
];

describe("first-paint font preloads", () => {
  it("preloads the four Latin Barlow UI weights and Home's title face, and nothing else (Archivo Variable loads lazily)", () => {
    const tags = firstPaintFontPreloads(EMITTED, "/Maiin/");
    expect(tags.map((t) => t.attrs?.href)).toEqual([
      "/Maiin/assets/barlow-latin-400-normal-eXO_dkmS.woff2",
      "/Maiin/assets/barlow-latin-500-normal-B4kP2xQa.woff2",
      "/Maiin/assets/barlow-latin-600-normal-Cq1mT9zR.woff2",
      "/Maiin/assets/barlow-latin-700-normal-D7wE3nYu.woff2",
      "/Maiin/assets/archivo-cover-latin-900-italic-Kf3nT8wB.woff2",
    ]);
  });

  it("asks for a font, in CORS mode, so the browser uses the preload", () => {
    for (const tag of firstPaintFontPreloads(EMITTED, "/")) {
      expect(tag.tag).toBe("link");
      expect(tag.attrs).toMatchObject({
        rel: "preload",
        as: "font",
        type: "font/woff2",
        crossorigin: "",
      });
      expect(String(tag.attrs?.href)).toMatch(/^\/assets\//);
    }
  });

  it("fails the build when a face is missing rather than dropping its preload", () => {
    expect(() =>
      firstPaintFontPreloads(
        EMITTED.filter((f) => !f.includes("barlow-latin-700")),
        "/"
      )
    ).toThrow(/barlow-latin-700-normal/);
  });

  it("matches the files the app ships, and the faces main.tsx loads", () => {
    /* Hold the patterns to the files, so a rename in
       scripts/fonts/build-barlow.py fails here first. */
    const files = readdirSync(resolve(root, "src/assets/fonts")).map(
      (name) => `assets/${name.replace(/\.woff2$/, "-HASHHASH.woff2")}`
    );
    expect(firstPaintFontPreloads(files, "/")).toHaveLength(5);

    const main = readFileSync(resolve(root, "src/main.tsx"), "utf8");
    expect(main).toContain('import "./styles/barlow.css";');
    expect(main).not.toContain(
      'import "@fontsource-variable/archivo/wght.css";'
    );
  });

  it("preloads the files the two stylesheets declare, at the weights they declare", () => {
    const css = ["barlow.css", "archivo-cover.css"]
      .map((file) => readFileSync(resolve(root, "src/styles", file), "utf8"))
      .join("\n");
    const latin = [
      ...css.matchAll(
        /assets\/fonts\/((?:barlow|archivo-cover)-latin-\d+-(?:normal|italic))\.woff2/g
      ),
    ].map(([, name]) => `assets/${name}-HASHHASH.woff2`);
    expect(latin).toHaveLength(5);
    const preloaded = firstPaintFontPreloads(latin, "/").map((t) =>
      String(t.attrs?.href).replace(/^\//, "")
    );
    expect(preloaded).toEqual(latin);
  });

  it("asks the website only for faces the website loads", () => {
    /* The Hosting build holds the faces of the stylesheets its entry
       imports, and a preload for any other fails it. Home's title face did,
       and no pull request check builds the website. */
    const main = readFileSync(resolve(root, "src/website/main.tsx"), "utf8");
    const emitted = [...main.matchAll(/import "@\/styles\/([\w-]+\.css)";/g)]
      .flatMap(([, file]) => [
        ...readFileSync(resolve(root, "src/styles", file), "utf8").matchAll(
          /assets\/fonts\/([\w-]+)\.woff2/g
        ),
      ])
      .map(([, name]) => `assets/${name}-HASHHASH.woff2`);
    expect(
      firstPaintFontPreloads(emitted, "/", WEBSITE_FIRST_PAINT_FONTS).map(
        (t) => t.attrs?.href
      )
    ).toEqual(
      [400, 500, 600, 700].map(
        (weight) =>
          `/assets/barlow-latin-${String(weight)}-normal-HASHHASH.woff2`
      )
    );
  });

  it("ships our own build in every face, and asks for no size adjustment", () => {
    /* The 106% is in the files' units per em. Asked for here as well, it
       would be applied twice; a face still on the published file beside
       ours would set an accented name in two weights. */
    const css = readFileSync(resolve(root, "src/styles/barlow.css"), "utf8");
    const declarations = css.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(declarations).not.toContain("size-adjust");
    expect(declarations).not.toContain("@fontsource");
    const files = [
      ...declarations.matchAll(/url\("\.\.\/assets\/fonts\/([^"]+)"\)/g),
    ].map(([, name]) => name);
    expect(files).toHaveLength(12);
    const shipped = readdirSync(resolve(root, "src/assets/fonts"));
    expect(shipped).toEqual(expect.arrayContaining(files));
  });

  it("ships Barlow's licence with the files, as the OFL asks", () => {
    /* public/legal goes into the app's build and the website's
       (WEBSITE_PUBLIC_DIRS). The package's first line runs every file's
       copyright together; the copy keeps one, then the licence as is. */
    const shipped = readFileSync(
      resolve(root, "public/legal/fonts/Barlow-OFL.txt"),
      "utf8"
    ).split("\n");
    const packaged = readFileSync(
      resolve(root, "node_modules/@fontsource/barlow/LICENSE"),
      "utf8"
    ).split("\n");
    expect(shipped[0]).toBe(
      "Copyright 2017 The Barlow Project Authors (https://github.com/jpt/barlow)"
    );
    expect(shipped.slice(1)).toEqual(packaged.slice(1));
    expect(shipped.join("\n")).toContain("SIL OPEN FONT LICENSE Version 1.1");
  });

  it("is wired into the build", () => {
    const config = readFileSync(resolve(root, "vite.config.ts"), "utf8");
    expect(config).toMatch(/firstPaintFontsPlugin\(\)/);
  });
});
