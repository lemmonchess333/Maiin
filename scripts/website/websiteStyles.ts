import { readFileSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";
import { importGraph } from "./importGraph.ts";
import { WEBSITE_ENTRY } from "./websiteEntry.ts";

/** Where Tailwind is told to look, in `src/index.css`: the whole app. */
export const APP_SOURCES =
  '@import "tailwindcss" source(".");\n@source "../index.html";';

/** The site's own colours and sizes, over the app's. */
const PALETTE = "src/website/styles/palette.css";

/** `src/index.css` with Tailwind reading `files` alone, then `palette`. */
export function scopedTo(
  css: string,
  files: readonly string[],
  palette = ""
): string {
  if (!css.includes(APP_SOURCES))
    throw new Error(
      "src/index.css no longer names its sources as websiteStyles.ts expects: update APP_SOURCES"
    );
  const scoped = css.replace(
    APP_SOURCES,
    [
      '@import "tailwindcss" source(none);',
      ...files.map((file) => `@source ${JSON.stringify(file)};`),
    ].join("\n")
  );
  return palette ? `${scoped}\n${palette}` : scoped;
}

/**
 * The Hosting build's stylesheet holds the classes the website uses, not
 * the app's: Tailwind reads the files the website imports
 * (`importGraph`), where the app's build reads all of `src/`. It was
 * 249 kB of CSS on every page, most of it for screens the site has not
 * got. The site's own colours and sizes (`palette.css`) join it there, so
 * the utility classes they name exist on the site and in no other build.
 */
export function websiteStylesPlugin(root: string, enabled: boolean): Plugin {
  const styles = path.resolve(root, "src/index.css");
  return {
    name: "tropos-website-styles",
    apply: "build",
    // Before Tailwind's own plugin, which reads the file's directives.
    enforce: "pre",
    transform: {
      order: "pre",
      handler(css, id) {
        if (!enabled || path.resolve(id.split("?")[0]) !== styles) return;
        const { files } = importGraph(root, [WEBSITE_ENTRY]);
        return {
          code: scopedTo(
            css,
            files.filter((file) => /\.tsx?$/.test(file)),
            readFileSync(path.resolve(root, PALETTE), "utf8")
          ),
          map: null,
        };
      },
    },
  };
}
