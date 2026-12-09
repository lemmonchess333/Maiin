/**
 * The launch lab (`/dev/launch-dots`), filmed frame by frame: each frame is
 * the lab's own drawing at one moment (`window.__launchDots.seek`), at 60
 * frames a second, so the clip is smooth whatever the machine. The frames
 * land in `screenshots/launch-dots/`; `ffmpeg -framerate 60 -i
 * frame-%04d.png` makes the clip.
 */
import { test, expect } from "@playwright/test";
import { signInAsTestUser } from "../helpers/auth";
import { emulatorActive } from "../helpers/emulator";
import { settleImages } from "../helpers/settleImages";

/** The Auth emulator's own warning strip sits over the foot of the screen,
 *  where the button is. */
async function hideEmulatorBanner(page: import("@playwright/test").Page) {
  await page.addStyleTag({
    content: ".firebase-emulator-warning { display: none !important; }",
  });
}

/** What the lab hangs on the window (`LaunchDotsLab.tsx`). */
type LabWindow = Window & {
  __launchDots?: { seek: (ms: number) => void; total: number };
};

test.use({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2 });

test("launch dots, frame by frame", async ({ page }) => {
  test.skip(!emulatorActive, "emulator capture only");
  test.setTimeout(240_000);
  await signInAsTestUser(page);
  await page.goto("dev/launch-dots?still=1");
  await hideEmulatorBanner(page);
  await page.waitForFunction(() => Boolean((window as LabWindow).__launchDots));
  const total = await page.evaluate(
    () => (window as LabWindow).__launchDots!.total
  );
  const hold = 500;
  const frames = Math.ceil(((total + hold) / 1000) * 60);
  const canvas = page.locator("canvas");
  await expect(canvas).toBeVisible();
  await settleImages(page);
  for (let i = 0; i <= frames; i++) {
    await page.evaluate(
      (ms) => (window as LabWindow).__launchDots!.seek(ms),
      (i * 1000) / 60
    );
    await canvas.screenshot({
      animations: "disabled",
      path: `screenshots/launch-dots/frame-${String(i).padStart(4, "0")}.png`,
    });
  }
});
