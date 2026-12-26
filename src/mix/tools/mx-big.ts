// tsx mx-big.ts Name ... : each drawing at 135% and 200% text, 393 and 320 wide, held to the app's own large-text check.
import { chromium } from "playwright";
import { brokenWords, layoutBreaks } from "/home/user/wt-mix/e2e/helpers/layoutBreaks";
const O = "/tmp/claude-0/s/300354795813/scratchpad/mix/m/";
(async () => {
  const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
  await Promise.all(process.argv.slice(2).flatMap((n) => [[393, 1.35], [393, 2], [320, 1.35], [320, 2]].map(async ([w, z]) => {
    const p = await (await b.newContext({ viewport: { width: w, height: 852 }, deviceScaleFactor: 1.5, reducedMotion: "reduce" })).newPage();
    await p.goto(`http://127.0.0.1:4310/Maiin/mix.html?s=${n}&t=dark&w=${w}&z=${z}&tall=1`);
    await p.locator("#phone > *").first().waitFor();
    await p.addStyleTag({ content: ".firebase-emulator-warning{display:none!important}" });
    await p.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode().catch(() => 0))]));
    await p.waitForTimeout(200);
    const bad = [...(await layoutBreaks(p, "#phone *", "#phone", "svg, .bottom-nav-frost")), ...(await brokenWords(p, "svg, .bottom-nav-frost"))];
    await p.locator("#phone").screenshot({ path: `${O}${n}-big-${w}-${z}.png` });
    console.log(n, w, z, bad.length ? bad.slice(0, 6) : "fine");
  })));
  await b.close();
})();
