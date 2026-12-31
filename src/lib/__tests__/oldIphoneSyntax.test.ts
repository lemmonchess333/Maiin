/**
 * The app runs from iOS 15.4 (`IPHONEOS_DEPLOYMENT_TARGET`), and Safari
 * reads a lookbehind only from 16.4. An older iPhone refuses the whole
 * file that holds one, so the screen that loads it never opens. The build
 * passes patterns through as written, so nothing else catches it.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const SRC = join(process.cwd(), "src");
const LOOKBEHIND = /\(\?<[=!]/;

it("writes no pattern an iPhone on iOS 15 cannot read", () => {
  const found = readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file) && !/__tests__|^test\//.test(file))
    .filter((file) => LOOKBEHIND.test(readFileSync(join(SRC, file), "utf8")));
  expect(found).toEqual([]);
});
