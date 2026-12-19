/**
 * Writes the fingerprints of the screens the Pro offer's demo copies by
 * hand (`demoLooks.ts`). Run it once the demo has been checked against
 * them: `npm run pin:pro-demo`.
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { DEMO_LOOKS_MANIFEST, DEPICTED, currentLooks } from "./demoLooks";

const looks = currentLooks();
const manifest = {
  about:
    "How each screen the Pro offer's demo (src/components/paywall/ScanDemo.tsx) copies by hand looked when the demo was last checked against it. Written by npm run pin:pro-demo; see scripts/paywall/demoLooks.ts.",
  screens: Object.fromEntries(
    Object.entries(looks).map(([path, look]) => [
      path,
      { draws: DEPICTED[path], look },
    ])
  ),
};
writeFileSync(
  resolve(process.cwd(), DEMO_LOOKS_MANIFEST),
  `${JSON.stringify(manifest, null, 2)}\n`
);
console.log(
  `Wrote ${DEMO_LOOKS_MANIFEST} (${Object.keys(looks).length} screens).`
);
