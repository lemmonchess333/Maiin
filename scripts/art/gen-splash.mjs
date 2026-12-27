/**
 * Render the iOS launch image from the canonical brand mark.
 *
 * The launch image is the mark's bar alone, without its stem: the app's
 * launch animation (src/components/LaunchSplash.tsx) starts from this
 * exact frame and raises the stem into the bar, so the native image hands
 * over to the web layer without a jump.
 *
 * Two things are DERIVED here rather than re-typed, because both had
 * already drifted once:
 *
 *   1. The bar is read out of `src/assets/brand/app-icon.svg` by its id
 *      (`scripts/art/brand-mark.mjs`), the file every icon is rendered
 *      from.
 *   2. The two grounds and the mark's two purples are read out of the
 *      `--launch-*` tokens in `src/index.css`, which are the light and the
 *      dark page's. The launch image's whole job is to hand over to the
 *      app's first real frame with nothing to flash through, so each has to
 *      be the SAME colour the app paints, not a hardcoded approximation.
 *
 * There are two images, one per appearance, and iOS shows the one the
 * phone is set to: a new account follows its phone, so the launch does.
 *
 * `coldStartChrome.test.ts` reads each image's corner pixel back and pins
 * it against the token, so a drift between the two converters here and
 * there is a test failure rather than an invisible mismatch.
 *
 * MARK_SHARE is set against the DEVICE CROP, not the square. The
 * storyboard image view is `scaleAspectFill`, so a 2732 square on a
 * 1179x2556 phone is scaled 0.9356 and centre-cropped to the middle
 * ~46% of its width; the mark is 51.2% of its own box. At 0.22 that
 * lands the mark at ~24% of phone screen width — the usual launch-mark
 * register. The app is iPhone-only (TARGETED_DEVICE_FAMILY = 1), so an
 * iPad shows it in an iPhone-sized window, not across its own screen.
 * LAUNCH_MARK_SHARE in src/lib/brandMark.ts is the same arithmetic for the
 * web layer.
 *
 *   node scripts/art/gen-splash.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { readMark } from "./brand-mark.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SIZE = 2732;
const MARK_SHARE = 0.22;

/** `240 4% 7%` -> `#111113`. Same arithmetic as coldStartChrome.test.ts. */
function hslTokenToHex(token) {
  const [h, s, l] = token
    .trim()
    .split(/\s+/)
    .map((p) => parseFloat(p));
  const sat = s / 100;
  const lig = l / 100;
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = lig - c / 2;
  const seg = Math.floor(h / 60) % 6;
  const [r, g, b] = [
    [c, x, 0],
    [x, c, 0],
    [0, c, x],
    [0, x, c],
    [x, 0, c],
    [c, 0, x],
  ][seg];
  return (
    "#" +
    [r, g, b]
      .map((v) =>
        Math.round((v + m) * 255)
          .toString(16)
          .padStart(2, "0")
      )
      .join("")
  );
}

const css = readFileSync(resolve(root, "src/index.css"), "utf8");
const token = (name) => {
  const value = new RegExp(`--${name}:\\s*([^;]+);`).exec(css)?.[1];
  if (!value) throw new Error(`src/index.css: could not read --${name}`);
  return hslTokenToHex(value);
};

const { bar } = readMark(root);

const mark = Math.round(SIZE * MARK_SHARE);
/* The bar alone, where the icon draws it in the mark's 1024 box. */
const draw = (theme) => {
  const ground = token(`launch-${theme}`);
  const purple = token(`launch-${theme}-mark`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">
  <rect width="${SIZE}" height="${SIZE}" fill="${ground}"/>
  <g transform="translate(${(SIZE - mark) / 2}, ${(SIZE - mark) / 2}) scale(${mark / 1024})">
    <path d="${bar}" fill="${purple}"/>
  </g>
</svg>`;
};

// The asset is already larger than any device needs, so one file per
// appearance serves every scale.
for (const theme of ["light", "dark"]) {
  const out = await sharp(Buffer.from(draw(theme)))
    .png({ compressionLevel: 9 })
    .toBuffer();
  writeFileSync(
    resolve(
      root,
      "ios/App/App/Assets.xcassets/Splash.imageset",
      `splash-${theme}.png`
    ),
    out
  );
  console.log(
    `wrote the ${theme} launch image, ${SIZE}px on ${token(`launch-${theme}`)}, ${(out.length / 1024) | 0} KB`
  );
}
