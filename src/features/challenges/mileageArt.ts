import type { MedalTier } from "./medals";

/** The 5K time medal is round too, but its goal is a time, never km or mi. */
export function isMileage(tier: string, unit?: string): tier is MedalTier {
  return (
    (unit === "km" || unit === "mi") &&
    (tier === "bronze" || tier === "silver" || tier === "gold") &&
    typeof Path2D !== "undefined" &&
    typeof CanvasRenderingContext2D !== "undefined" &&
    typeof CanvasRenderingContext2D.prototype.createConicGradient ===
      "function" &&
    typeof CanvasRenderingContext2D.prototype.roundRect === "function"
  );
}

// Both the WebGL stage and the flat artwork await the same local faces.
// Without this, the first visit can bake system type into the cached metal.
async function loadMint(font: string) {
  const [renderer] = await Promise.all([
    import("./mintMileage"),
    document.fonts?.load("italic 900 128px " + font, "0123456789"),
    document.fonts?.load("700 33px Barlow", "0123456789KM"),
  ]);
  return renderer.mintMileage;
}

let pending: ReturnType<typeof loadMint> | undefined;
export function mileageRenderer(font: string) {
  pending ??= loadMint(font).catch((error) => {
    pending = undefined;
    throw error;
  });
  return pending;
}

// A quick Share tap can arrive before the offscreen canvas has ink.
// Wait only for work already requested by the mounted card.
export async function waitForMileageArt() {
  if (!pending) return;
  await pending.catch(() => undefined);
}
