import { test } from "@playwright/test";
const OUT = "/tmp/claude-0/s/558890104831/scratchpad/fix/out/words/shots";
for (const theme of ["light", "dark"] as const)
  for (const [width, scale] of [[393, 100], [320, 200]] as const)
    test(`privacy backups ${theme} ${width}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.setViewportSize({ width, height: 852 });
      await page.goto("privacy");
      const row = page.getByText("Backups of our database");
      await row.first().waitFor();
      await page.evaluate(
        ([s, t]) => {
          document.documentElement.style.fontSize = `${s}%`;
          document.documentElement.classList.toggle("dark", t === "dark");
        },
        [scale, theme] as const
      );
      await page.waitForTimeout(400);
      await row.first().evaluate((el) => {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const at = walker.currentNode.textContent?.indexOf("Backups of our") ?? -1;
          if (at < 0) continue;
          const range = document.createRange();
          range.setStart(walker.currentNode, at);
          range.setEnd(walker.currentNode, at + 5);
          window.scrollBy(0, range.getBoundingClientRect().top - 320);
        }
      });
      await page.waitForTimeout(200);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      console.log(theme, width, "past the screen by", over);
      await page.screenshot({ path: `${OUT}/backups-${theme}-${width}.png` });
    });
