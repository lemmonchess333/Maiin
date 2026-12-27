/**
 * Draws the shared card on Social (`src/website/social/art/shared-card.webp`)
 * from the app's own card and the example week's Monday
 * (`src/website/social/__tests__/exampleCard.tsx`), and keeps its words
 * beside the test that holds the picture to them.
 *
 *   PW_CHROMIUM=<chrome> npx tsx scripts/website/sharedCard.ts
 *
 * Look at the picture before committing it.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";
import { createServer } from "vite";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const social = join(root, "src/website/social");

const data = (file: string, type: string) =>
  `data:${type};base64,${readFileSync(join(root, file)).toString("base64")}`;
const face = (family: string, file: string, rest: string) =>
  `@font-face { font-family: "${family}"; src: url(${data(`node_modules/${file}.woff2`, "font/woff2")}) format("woff2"); ${rest} }`;
const archivo = "@fontsource-variable/archivo/files/archivo-latin";
const barlow = "@fontsource/barlow/files/barlow-latin";

const vite = await createServer({
  root,
  base: "/",
  appType: "custom",
  logLevel: "error",
  server: { middlewareMode: true, hmr: false, ws: false },
  optimizeDeps: { noDiscovery: true },
});
let html: string;
let words: string[];
try {
  const card = (await vite.ssrLoadModule(
    "/src/website/social/__tests__/exampleCard.tsx"
  )) as { exampleCard: ReactElement; wordsOf: (html: string) => string[] };
  html = renderToStaticMarkup(card.exampleCard);
  words = card.wordsOf(html);
} finally {
  await vite.close();
}

const browser = await chromium.launch({
  executablePath: process.env.PW_CHROMIUM,
});
try {
  const page = await browser.newPage({
    viewport: { width: 1080, height: 1080 },
  });
  await page.setContent(`<!doctype html><style>
${face("Archivo Variable", `${archivo}-wdth-italic`, "font-weight: 100 900; font-stretch: 62% 125%; font-style: italic;")}
${face("Archivo Variable", `${archivo}-wght-normal`, "font-weight: 100 900;")}
${[500, 600, 700].map((w) => face("Barlow", `${barlow}-${w}-normal`, `font-weight: ${w}; size-adjust: 106%;`)).join("\n")}
* { box-sizing: border-box; } body { margin: 0; }
</style>${html.replace(/src="\/([^"]+\.webp)"/g, (_, file: string) => `src="${data(`public/${file}`, "image/webp")}"`)}`);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((image) => image.decode()));
  });
  await sharp(await page.screenshot())
    .resize(960, 960)
    .webp({ quality: 88, effort: 6, smartSubsample: true })
    .toFile(join(social, "art/shared-card.webp"));
} finally {
  await browser.close();
}
writeFileSync(
  join(social, "__tests__/sharedCard.words.json"),
  `${JSON.stringify(words, null, 2)}\n`
);
