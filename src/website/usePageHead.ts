import { useEffect } from "react";
import {
  canonicalUrl,
  type SitePage,
  type SitePageKey,
} from "@/website/sitePages";

/** What a page puts in the document's head while it is on screen. */
export interface PageHead {
  title: string;
  /** The page whose description it is (`pageDescriptions.ts`); left as it
   *  is when absent. */
  page?: SitePageKey;
  /** The page's canonical address, or none. */
  canonical?: string | null;
  /** Asks search engines not to keep the page. */
  noindex?: boolean;
}

/** A page of the table's head: its title, description and address. */
export function sitePageHead(page: SitePage): PageHead {
  return {
    title: page.title,
    page: page.key,
    canonical: canonicalUrl(page),
    noindex: page.noindex,
  };
}

/** The tags a page adds to the head are marked, so they go when it does. */
const MARK = "data-website-head";

/** The page the head's description is, once one has been put there. */
let describing: string | undefined;

/** Puts `page`'s description in the head, unless the HTML came with it. */
async function describe(page: SitePageKey, stale: () => boolean) {
  describing ??= document.getElementById("root")?.dataset.page;
  if (describing === page) return;
  // A page that cannot fetch it keeps the last one: nothing on screen.
  const words = await import("@/website/pageDescriptions").catch(() => null);
  if (!words || stale()) return;
  describing = page;
  let meta = document.head.querySelector<HTMLMetaElement>(
    'meta[name="description"]'
  );
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "description";
    document.head.appendChild(meta);
  }
  meta.content = words.PAGE_DESCRIPTIONS[page];
}

/**
 * The tab's title, the description, the canonical address and the robots
 * tag of the page on screen, kept as the visitor moves between pages
 * without a reload. The page's first HTML already carries them
 * (`scripts/website/prerender.ts`); this is for the moves after it. A
 * canonical link or robots tag already in the head belongs to the page
 * the HTML was written for, so it is replaced, and what a page adds goes
 * with it.
 */
export function usePageHead(head: PageHead): void {
  const { title, page, canonical = null, noindex = false } = head;
  useEffect(() => {
    document.title = title;
    let gone = false;
    if (page) void describe(page, () => gone);
    for (const el of document.head.querySelectorAll(
      'link[rel="canonical"], meta[name="robots"]'
    )) {
      el.remove();
    }
    const added: HTMLElement[] = [];
    if (canonical) {
      const link = document.createElement("link");
      link.rel = "canonical";
      link.href = canonical;
      added.push(link);
    }
    if (noindex) {
      const meta = document.createElement("meta");
      meta.name = "robots";
      meta.content = "noindex";
      added.push(meta);
    }
    for (const el of added) {
      el.setAttribute(MARK, "");
      document.head.appendChild(el);
    }
    return () => {
      gone = true;
      for (const el of added) el.remove();
    };
  }, [title, page, canonical, noindex]);
}
