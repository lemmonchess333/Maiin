/**
 * Draws the pictures a pasted link to troposfit.com shows
 * (`src/website/og/*.jpg`, 1200 x 630, named by `SitePage.image`): the
 * lockup, the page's title and the page's own part, on the site's dark
 * page. A development tool, run again when a title or a figure changes; the
 * build copies the files it made.
 *
 *   PW_CHROMIUM=<chrome> npx tsx --tsconfig tsconfig.app.json \
 *     scripts/website/renderOgImages.ts [page key ...]
 */
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { stat } from "node:fs/promises";
import { basename, join } from "node:path";
import { MARK_BAR, MARK_STEM, MARK_VIEWBOX } from "../../src/lib/brandMark";
import { sitePagesWith, type SitePage } from "../../src/website/sitePages";
import { dataUrl, PARTS, root } from "./renderOgImagesParts";

/** What a picture may weigh: a chat app fetches it on a phone's signal. */
const MOST_BYTES = 90_000;

/** Use the same dark grounds and bright sport colours as the website. */
const css = readFileSync(join(root, "src/website/styles/site.css"), "utf8");
const token = (name: string) => {
  const value = css.match(
    new RegExp(`^  --${name}:\\s*([\\d.]+ [\\d.]+% [\\d.]+%)`, "m")
  );
  if (!value) throw new Error(`no --${name} in src/website/styles/site.css`);
  return value[1];
};
const names = [
  "background",
  "card",
  "foreground",
  "muted-foreground",
  "border",
  "track-fill",
  "lifting-strong",
  "running-strong",
  "nutrition-strong",
];

const face = (family: string, file: string, rest: string) =>
  `@font-face { font-family: "${family}"; src: url(${dataUrl(`src/assets/fonts/${file}.woff2`)}) format("woff2"); ${rest} }`;
const style = `
${[400, 600, 700].map((w) => face("Barlow", `barlow-latin-${w}-normal`, `font-weight: ${w};`)).join("\n")}
:root { ${names.map((n) => `--${n}: hsl(${token(n)});`).join(" ")} --run-soft: color-mix(in srgb, var(--running-strong) 52%, var(--card)); }
* { margin: 0; box-sizing: border-box; }
body { width: 1200px; height: 630px; overflow: hidden; position: relative; background: var(--background); color: var(--foreground); font: 400 26px/1.2 Barlow; font-variant-numeric: tabular-nums; }
em, i { font-style: normal; }
.words { position: absolute; inset: 56px auto 52px 64px; width: 470px; display: flex; flex-direction: column; justify-content: space-between; }
.lockup { display: flex; align-items: center; gap: 12px; font-weight: 700; font-size: 32px; letter-spacing: -0.035em; }
.lockup svg { width: 32px; height: 32px; }
h1 { font-weight: 700; letter-spacing: -0.039em; line-height: 1.01; text-wrap: balance; }
.site { font-weight: 600; font-size: 24px; color: var(--muted-foreground); }
.part { position: absolute; inset: 0 0 0 580px; display: flex; align-items: center; justify-content: flex-start; }
.card { background: var(--card); border-radius: 32px; padding: 32px; width: 556px; box-shadow: 0 0 0 1px var(--border); }
.card h2 { font-weight: 600; font-size: 27px; color: var(--muted-foreground); }
/* Keep the athlete clear of the words, even in a small link preview. */
.home .words { z-index: 1; width: 510px; }
.home h1 { line-height: 0.96; }
.home h1 span { color: var(--lifting-strong); }
.home .part { left: 23%; }
.home .part::after {
  content: "";
  position: absolute;
  inset: 0;
  --ground: ${token("background")};
  background:
    linear-gradient(to right, var(--background), hsl(var(--ground) / 0.92) 13%, hsl(var(--ground) / 0.77) 26%, hsl(var(--ground) / 0.42) 39%, transparent 60%),
    linear-gradient(hsl(var(--ground) / 0.7), transparent 24%, transparent 57%, hsl(var(--ground) / 0.25) 76%, var(--background));
}
.photo { width: 100%; height: 100%; object-fit: cover; display: block; }
.crew { position: absolute; inset: 0; } .about .words { width: 400px; } .about .part { left: 500px; }
.pair { position: absolute; inset: 0; }
.screen { position: absolute; width: 276px; height: 640px; overflow: hidden; border-radius: 36px; background: var(--background); box-shadow: 0 0 0 1px var(--border), 0 30px 60px -20px rgb(0 0 0 / 0.35); }
.screen img { display: block; width: 100%; }
.week { display: grid; gap: 15px; }
.week p { display: flex; align-items: center; height: 46px; } .week b { width: 72px; font-weight: 600; }
.bar.lift, .bar.run { height: 38px; border-radius: 12px; margin-right: 16px; } .bar.lift { background: var(--lifting-strong); } .bar.run { background: var(--running-strong); }
.week em { color: var(--muted-foreground); }
.sky { display: block; } .sky .soft { fill: var(--run-soft); } .sky .run { fill: var(--running-strong); } .sky .ink { fill: var(--foreground); }
.plan .top { display: flex; justify-content: space-between; margin-bottom: 26px; color: var(--muted-foreground); }
.plan .top b { color: var(--foreground); font-size: 46px; font-weight: 700; letter-spacing: -0.02em; }
.axis { display: flex; justify-content: space-between; margin-top: 12px; font-size: 22px; color: var(--muted-foreground); }
.key { display: flex; align-items: center; gap: 10px; margin-top: 16px; font-weight: 600; font-size: 24px; }
.key i { width: 20px; height: 20px; border-radius: 6px; } .key i.run { background: var(--running-strong); } .key i.walk { background: var(--run-soft); margin-left: 18px; }
.four { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; width: 556px; }
.four .card { width: auto; border-radius: 28px; padding: 24px; }
.mini p { font-size: 22px; color: var(--muted-foreground); margin-bottom: 18px; } .mini b { display: block; font-size: 28px; font-weight: 700; color: var(--foreground); }
.tool { height: 200px; display: flex; flex-direction: column; } .tool p { font-size: 24px; color: var(--muted-foreground); flex: 1; } .tool b { font-size: 46px; font-weight: 700; letter-spacing: -0.02em; line-height: 1.05; white-space: nowrap; } .tool em { font-size: 24px; color: var(--muted-foreground); }
.stages { display: grid; gap: 13px; } .stages p { display: flex; align-items: center; } .stages p b { width: 40px; font-weight: 600; } .stages span { flex: 1; display: flex; gap: 2px; height: 30px; } .stages span i { border-radius: 6px; background: var(--run-soft); } .stages span i.run { background: var(--running-strong); }
.stages p.key { margin-top: 6px; padding-left: 40px; }
.table h2 { margin-bottom: 14px; } .table p { display: flex; align-items: baseline; padding: 19px 0; box-shadow: inset 0 1px var(--border); } .table span { flex: 1; } .table b { font-size: 34px; font-weight: 700; } .table em { margin-left: 8px; color: var(--muted-foreground); }
.max .big { font-size: 80px; font-weight: 700; letter-spacing: -0.03em; line-height: 1; margin: 14px 0 40px; white-space: nowrap; } .max .big em { font-size: 34px; font-weight: 600; letter-spacing: 0; color: var(--muted-foreground); }
.scale { height: 34px; border-radius: 12px; background: var(--track-fill); position: relative; } .scale i { position: absolute; inset-block: 0; border-radius: 12px; background: var(--lifting-strong); }
.split { display: flex; gap: 4px; height: 34px; } .split i { background: var(--nutrition-strong); border-radius: 12px; } .split i:nth-child(1) { opacity: 1; } .split i:nth-child(2) { opacity: 0.62; } .split i:nth-child(3) { opacity: 0.34; }
.macros { display: flex; justify-content: space-between; margin-top: 26px; color: var(--muted-foreground); } .macros b { display: block; font-size: 38px; color: var(--foreground); font-weight: 700; }
svg.bar { display: block; width: calc(100% + 32px); height: 270px; } .note { margin-top: 8px; color: var(--muted-foreground); }
.carbs > div { display: flex; gap: 12px; align-items: flex-end; height: 330px; margin-top: 26px; } .carbs p { flex: 1; text-align: center; } .carbs p b { font-size: 21px; font-weight: 600; } .carbs p i { display: block; margin: 8px 0 10px; border-radius: 12px; background: var(--nutrition-strong); } .carbs p span { font-size: 21px; color: var(--muted-foreground); }
.list p { padding: 19px 0; font-size: 30px; font-weight: 600; box-shadow: inset 0 1px var(--border); } .list h2 { margin-bottom: 18px; }
`;

function html(page: SitePage, part: string): string {
  // A number stays beside its unit: "16 weeks", "30 min".
  const home = page.key === "home";
  const title = home
    ? "Your runs.<br>Your lifts.<br><span>One plan.</span>"
    : page.title
        .replace(/ · Tropos$/, "")
        .replace(/(\d) (?=weeks|min)/g, "$1&nbsp;");
  const size = home
    ? 100
    : title.length < 14
      ? 104
      : title.length < 34
        ? 72
        : title.length < 48
          ? 62
          : 56;
  return `<!DOCTYPE html><html lang="en-GB"><head><meta charset="utf-8"><style>${style}</style></head><body class="${page.key}">
<div class="words"><div class="lockup"><svg viewBox="${MARK_VIEWBOX}"><path d="${MARK_BAR}" fill="currentColor"/><path d="${MARK_STEM}" fill="currentColor"/></svg><span>Tropos</span></div>
<h1 style="font-size:${size}px">${title}</h1><p class="site">troposfit.com</p></div>
<div class="part">${part}</div></body></html>`;
}

const only = process.argv.slice(2);
const browser = await chromium.launch(
  process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}
);
const tab = await browser.newPage({ viewport: { width: 1200, height: 630 } });
let made = 0;
for (const page of sitePagesWith(true)) {
  const part = PARTS[page.key];
  if (!part || (only.length && !only.includes(page.key))) continue;
  await tab.setContent(html(page, part));
  await tab.evaluate(() => document.fonts.ready);
  const spill = await tab.evaluate(
    () => document.querySelector(".words")!.scrollHeight
  );
  if (spill > 540) throw new Error(`${page.key}: the title runs over`);
  const path = join(root, "src/website/og", basename(page.image));
  let bytes = Infinity;
  for (let quality = 88; bytes > MOST_BYTES; quality -= 4) {
    if (quality < 60)
      throw new Error(`${page.key} is over ${MOST_BYTES} bytes`);
    await tab.screenshot({ path, type: "jpeg", quality });
    bytes = (await stat(path)).size;
  }
  console.log(`${basename(page.image)}: ${Math.round(bytes / 1000)} kB`);
  made += 1;
}
await browser.close();
console.log(`og: ${made} pictures in src/website/og/`);
