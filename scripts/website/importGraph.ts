/**
 * Every file of the repo a module brings with it: a walk of its imports,
 * read from the source, with no build. Two things use it: the Hosting
 * build's stylesheet is made from the website's own files rather than the
 * whole app's (`websiteStylesPlugin`), and a test can hold a page to not
 * reaching a library (`importGraph.test.ts`).
 *
 * It follows `import`, `export … from` and `import("…")`, relative and
 * `@/`, and lists the packages it meets. An `import type` is not followed:
 * nothing of it ships.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const IMPORT =
  /(?:^|[\s;}])(?:import|export)\s+(?!type\s)(?:[^"'`;]*?\sfrom\s*)?["']([^"']+)["']|import\(\s*(?:\/\*[\s\S]*?\*\/\s*)?["']([^"']+)["']\s*\)/g;
const DYNAMIC_ONLY = /^import\(/;
const ENDINGS = ["", ".ts", ".tsx", ".js", ".jsx", "/index.ts", "/index.tsx"];

export interface ImportGraph {
  /** Absolute paths, the entries first. */
  files: string[];
  /** Package names: "react-dom", "@capacitor/core". */
  packages: string[];
}

function resolveImport(root: string, from: string, spec: string) {
  const clean = spec.split("?")[0];
  const base = clean.startsWith("@/")
    ? join(root, "src", clean.slice(2))
    : resolve(dirname(from), clean);
  return ENDINGS.map((end) => base + end).find(
    (file) => existsSync(file) && statSync(file).isFile()
  );
}

/** Every file and package `entries` bring, with what is fetched later
 *  (`import("…")`) unless `lazy` is false. */
export function importGraph(
  root: string,
  entries: readonly string[],
  { lazy = true }: { lazy?: boolean } = {}
): ImportGraph {
  const files = new Set<string>();
  const packages = new Set<string>();
  const queue = entries.map((entry) => resolve(root, entry));
  while (queue.length > 0) {
    const file = queue.shift() as string;
    if (files.has(file)) continue;
    files.add(file);
    if (!/\.[jt]sx?$/.test(file)) continue;
    const source = readFileSync(file, "utf8").replace(
      /^\s*(?:\/\*[\s\S]*?\*\/|\/\/.*$|\*.*$)/gm,
      ""
    );
    for (const match of source.matchAll(IMPORT)) {
      if (!lazy && DYNAMIC_ONLY.test(match[0].trim())) continue;
      const spec = match[1] ?? match[2];
      if (spec.startsWith(".") || spec.startsWith("@/")) {
        const found = resolveImport(root, file, spec);
        if (found) queue.push(found);
      } else {
        packages.add(
          spec
            .split("/")
            .slice(0, spec.startsWith("@") ? 2 : 1)
            .join("/")
        );
      }
    }
  }
  return { files: [...files], packages: [...packages].sort() };
}
