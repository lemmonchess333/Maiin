import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * A Mac's disk treats `Research.tsx` and `research.ts` as one module, and
 * `Tools.css` and `tools.css` as one file. The iPhone app is built on a Mac,
 * so a pair that differs only in capitals passes here and breaks there.
 */
function clashes(paths: string[]): string[] {
  const seen = new Map<string, string>();
  const found: string[] = [];
  for (const path of paths) {
    const name = path.replace(/\.(tsx?|jsx?)$/, "");
    const first = seen.get(name.toLowerCase());
    if (first === undefined) seen.set(name.toLowerCase(), name);
    else if (first !== name) found.push(`${first} and ${name}`);
  }
  return found;
}

const filesIn = (root: string) =>
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));

describe("file names that a Mac cannot tell apart", () => {
  it("finds a pair that differs only in capitals", () => {
    expect(clashes(["a/Research.tsx", "a/research.ts"])).toHaveLength(1);
    expect(clashes(["a/Tools.css", "a/tools.css"])).toHaveLength(1);
    expect(clashes(["a/run.test.ts", "a/run.test.tsx"])).toEqual([]);
  });

  it.each(["src", "scripts", "functions/lib"])("has none in %s", (root) => {
    expect(clashes(filesIn(root))).toEqual([]);
  });
});
