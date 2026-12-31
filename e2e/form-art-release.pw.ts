import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";
import { getFormBeats } from "../src/lib/formGuides";
import { FORM_MOTION } from "../src/lib/formMotion.data";

for (const { id, dimensions, cardWidth } of [
  { id: "pistol-squat", dimensions: [1024, 1536], cardWidth: 465 },
  { id: "calf-raise", dimensions: [718, 928], cardWidth: 371 },
  { id: "standing-calf-raise", dimensions: [718, 928], cardWidth: 371 },
  { id: "donkey-calf-raise", dimensions: [861, 654], cardWidth: 480 },
  { id: "leg-raise", dimensions: [1024, 1536], cardWidth: 422 },
  { id: "plank", dimensions: [1536, 1024], cardWidth: 480 },
  { id: "crunches", dimensions: [1536, 1024], cardWidth: 480 },
  { id: "shrugs", dimensions: [1024, 1536], cardWidth: 200 },
]) {
  const beats = getFormBeats(id);
  if (!beats || beats.length !== 6)
    throw new Error(`Missing released guide: ${id}`);

  for (const theme of ["dark", "light"] as const) {
    test(`released ${id}: delivery frames, cues and card in ${theme}`, async ({
      page,
    }, info) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.route("**/*", (route) => {
        const host = new URL(route.request().url()).hostname;
        return ["127.0.0.1", "localhost", "[::1]"].includes(host)
          ? route.continue()
          : route.abort("blockedbyclient");
      });
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.goto("/e2e/fixtures/form-art.html");
      await page.evaluate(() => document.fonts.ready);
      await page.getByRole("combobox", { name: "Exercise" }).selectOption(id);
      const guide = page.getByRole("region", {
        name: `${id} form guide`,
        exact: true,
      });
      const clip = guide.getByTestId("form-clip");
      // A pause holds a lift's clip where it is, and only one that comes before
      // the clip has loaded leaves the first drawing up. So let it start, then
      // go back to the first position, which shows its drawing.
      if (FORM_MOTION[id])
        await expect(clip).toHaveAttribute("aria-hidden", "false");
      await guide.getByRole("button", { name: "Pause", exact: true }).click();
      await guide
        .getByRole("slider", { name: `${id} rep position`, exact: true })
        .press("Home");
      if (theme === "light")
        await page
          .getByRole("button", { name: "Light theme", exact: true })
          .click();
      await expect(page.locator("html")).toHaveClass(
        theme === "dark" ? /\bdark\b/ : /^(?!.*\bdark\b)/
      );
      const image = guide.locator('img[aria-hidden="false"]');
      // Capture the clipped artwork stage. A framed image can be transformed
      // beyond that clip, and Chromium's element screenshot may then include
      // unrelated page pixels (such as the theme button) in its bounding box.
      const stage = guide.locator(".aspect-square");
      let firstPixels: Buffer | undefined;
      for (const [index, beat] of beats.entries()) {
        await expect(image).toHaveAttribute("src", `/${beat.image}`);
        await expect
          .poll(() =>
            image.evaluate((node) => {
              const img = node as HTMLImageElement;
              return img.complete ? [img.naturalWidth, img.naturalHeight] : [];
            })
          )
          .toEqual(dimensions);
        await expect(guide.locator("p[aria-live]")).toContainText(
          `Step ${index + 1} of 6`
        );
        await expect(page.locator('button[aria-current="step"]')).toContainText(
          beat.cue
        );
        if (id === "plank" && (index === 3 || index === 4)) {
          // Alignment and breathing teach the same sustained position.
          expect(
            readFileSync(`public/${beat.image}`).equals(
              readFileSync(`public/${beats[2].image}`)
            )
          ).toBe(true);
          if (index === 4) expect(beat.cue).toContain("Hold for time");
        }
        // The player uses decoding="async": load completion alone does not
        // guarantee that the browser has decoded the pixels for its next paint.
        await image.evaluate((node) => (node as HTMLImageElement).decode());
        const displayed = await stage.screenshot({
          path: info.outputPath(`${theme}-pixels-${index + 1}.png`),
        });
        if (index === 0) firstPixels = displayed;
        if (index === 5) {
          expect(
            readFileSync(`public/${beats[0].image}`).equals(
              readFileSync(`public/${beat.image}`)
            )
          ).toBe(true);
          const first = PNG.sync.read(firstPixels!);
          const last = PNG.sync.read(displayed);
          expect([last.width, last.height]).toEqual([
            first.width,
            first.height,
          ]);
          // The blend compositor varied 57 RGB channels by <=4/255 between
          // byte-identical endpoint WebPs. Require zero perceptual differences,
          // allowing only that small rounding error, including at antialiased edges.
          expect(
            pixelmatch(
              first.data,
              last.data,
              undefined,
              first.width,
              first.height,
              { threshold: 0.02, includeAA: true }
            )
          ).toBe(0);
        }
        await guide.screenshot({
          path: info.outputPath(`${theme}-${index + 1}.png`),
        });
        if (index < 5)
          await guide
            .getByRole("button", { name: "Next frame", exact: true })
            .click();
      }
      const motion = FORM_MOTION[id];
      // A hold is got into once, so past it there is only starting again.
      const held = motion?.video?.breath !== undefined;
      await guide
        .getByRole("button", { name: held ? "Replay" : "Play", exact: true })
        .click();
      if (motion) {
        // A lift with a clip plays the clip in place of its drawings.
        const video = clip.locator("video");
        const time = () =>
          video.evaluate((node) => (node as HTMLVideoElement).currentTime);
        await expect(clip).toHaveAttribute("aria-hidden", "false");
        await expect(image).toHaveCount(0);
        const from = await time();
        // From the first step: the way down comes before it in the video.
        if (held)
          expect(from).toBeGreaterThanOrEqual(
            motion.beats[0] / motion.video!.fps
          );
        await expect.poll(time).not.toBe(from);
        await guide.getByRole("button", { name: "Pause", exact: true }).click();
        await expect
          .poll(() =>
            video.evaluate((node) => (node as HTMLVideoElement).paused)
          )
          .toBe(true);
      } else {
        await expect(image).toHaveAttribute("src", `/${beats[0].image}`, {
          timeout: 5000,
        });
        await guide.getByRole("button", { name: "Pause", exact: true }).click();
      }
      const card = page.getByTestId("card-artwork");
      const thumbnail = card.getByRole("img", { name: `${id} card artwork` });
      await expect(thumbnail).toHaveAttribute("src", `/form-art/${id}.webp`);
      await expect
        .poll(() =>
          thumbnail.evaluate((node) => (node as HTMLImageElement).naturalWidth)
        )
        .toBe(cardWidth);
      await card.screenshot({ path: info.outputPath(`${theme}-card.png`) });
      await page.screenshot({
        path: info.outputPath(`${theme}-page.png`),
        fullPage: true,
      });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth
        )
      ).toBe(false);
      expect(errors).toEqual([]);
    });
  }

  test(`released ${id}: reduced motion keeps delivered frames still`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.clock.install();
    await page.goto("/e2e/fixtures/form-art.html");
    await page.getByRole("combobox", { name: "Exercise" }).selectOption(id);
    const guide = page.getByRole("region", {
      name: `${id} form guide`,
      exact: true,
    });
    await expect(guide).toHaveAttribute("data-demo-still", "placard");
    const image = guide.locator('img[aria-hidden="false"]');
    await expect(image).toHaveAttribute("src", `/form-frames/${id}/1.webp`);
    await page.clock.fastForward(8000);
    await expect(image).toHaveAttribute("src", `/form-frames/${id}/1.webp`);
    await expect(
      guide.getByRole("button", { name: "Play", exact: true })
    ).toHaveCount(0);
    await guide
      .getByRole("button", { name: "Next frame", exact: true })
      .click();
    await expect(image).toHaveAttribute("src", `/form-frames/${id}/2.webp`);
  });
}
