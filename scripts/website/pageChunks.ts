/**
 * Which files of the build each page needs, so its HTML can name them: the
 * page's own stylesheet, or the page would draw unstyled until its script
 * asked for it, and its scripts, fetched beside the first one rather than
 * after it. Read from Vite's manifest and from `pageModules.ts`, which
 * says where each page lives.
 */
import type { SitePageKey } from "../../src/website/sitePages";

/** The part of Vite's `manifest.json` this reads. */
export type Manifest = Record<
  string,
  { file: string; css?: string[]; imports?: string[] }
>;

const PAGE = /^\s*(\w+): \(\) => import\("@\/([^"]+)"\),$/gm;

/** Each page's file, from the text of `pageModules.ts`:
 *  `{ lifting: "src/website/pages/Lifting.tsx" }`. */
export function pageFiles(
  source: string
): Partial<Record<SitePageKey, string>> {
  return Object.fromEntries(
    [...source.matchAll(PAGE)].map(([, key, file]) => [key, `src/${file}.tsx`])
  );
}

export interface PageChunks {
  css: string[];
  js: string[];
}

/** What `entry` and the chunks it imports need, less what `shell` (the
 *  first script, already in the HTML) brings. */
export function chunksOf(
  manifest: Manifest,
  entry: string,
  shell: string
): PageChunks {
  const walk = (start: string) => {
    const css = new Set<string>();
    const js = new Set<string>();
    const queue = [start];
    const seen = new Set<string>();
    while (queue.length > 0) {
      const key = queue.shift() as string;
      if (seen.has(key)) continue;
      seen.add(key);
      const chunk = manifest[key];
      if (!chunk) throw new Error(`no ${key} in the build's manifest`);
      js.add(chunk.file);
      for (const file of chunk.css ?? []) css.add(file);
      queue.push(...(chunk.imports ?? []));
    }
    return { css, js };
  };
  const already = walk(shell);
  const page = walk(entry);
  return {
    css: [...page.css].filter((file) => !already.css.has(file)),
    js: [...page.js].filter((file) => !already.js.has(file)),
  };
}
