import type { Plugin } from "vite";

/**
 * Asks search engines to leave out the GitHub Pages preview: it is the whole
 * app, with sign-up into the real database, and would stand beside
 * troposfit.com in a search. `enabled` is that build alone; the website keeps
 * being indexed, and the iPhone app's page is never on the web.
 */
export function previewNoindexPlugin(enabled: boolean): Plugin {
  return {
    name: "tropos-preview-noindex",
    apply: "build",
    transformIndexHtml() {
      if (!enabled) return [];
      return [
        {
          tag: "meta",
          attrs: { name: "robots", content: "noindex" },
          injectTo: "head",
        },
      ];
    },
  };
}
