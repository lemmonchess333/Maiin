// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/* Leaving the page for another of the app's own addresses can leave the
   iPhone's copy of the account locked (restartApp.ts). The addresses that are
   not the app's own are named here. */
const LEAVES_THE_APP: Record<string, string> = {
  "src/lib/purchaseProvider.ts": "the web checkout and the billing portal",
  "src/lib/accountRestriction.ts": "an email to support",
};
const JUMP =
  /\blocation\.(?:assign|replace)\(|\blocation\.href =(?!=)|\bwindow\.location =(?!=)/;

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory())
      return name === "__tests__" || path === join("src", "website")
        ? []
        : sources(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("starting the app again", () => {
  it("is always done by reloading in place", () => {
    const jumps = sources("src").filter((path) =>
      readFileSync(path, "utf8")
        .split("\n")
        .some((line) => JUMP.test(line) && !/^\s*(?:\*|\/\/|\/\*)/.test(line))
    );
    expect(jumps.sort()).toEqual(Object.keys(LEAVES_THE_APP).sort());
  });
});
