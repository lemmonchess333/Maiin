/**
 * troposfit.com's page table (`sitePages.ts`): each page's head is fit to
 * be read, its preview picture exists, and every address the app's routes
 * handed out lands on Home rather than the 404.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  APP_ADDRESS_PREFIXES,
  SITE_PAGES,
  canonicalUrl,
  pageAliasesWith,
  prerenderedKeyFor,
  sitePage,
  sitePagesWith,
  takesOverHtml,
  websiteRoute,
  withoutIndexFile,
} from "@/website/sitePages";

import { raceSpaceDefs } from "@/features/spaces/spaceDefs";
import { footColumns } from "@/website/chrome/footPages";
import { HEADER_PAGES } from "@/website/headerPages";
import { described } from "@/website/pageDescriptions";
import { PLAN_FACTS } from "@/website/data/planFacts";
import { RACES } from "@/website/data/races";
import type { PlanKey } from "@/website/data/types";
import { PLAN_WEEKS, RACE_COUNT } from "@/website/siteFigures";

const root = process.cwd();

/** Every page, with the owner's switch on. */
const ALL = sitePagesWith(true).map(described);

describe("the page table", () => {
  it("gives each page its own address, title and description", () => {
    for (const field of ["key", "path", "title", "description"] as const) {
      const values = ALL.map((p) => p[field]);
      expect(new Set(values).size, field).toBe(values.length);
    }
    for (const page of ALL) {
      expect(page.path).toMatch(/^\/([a-z0-9-]+(\/[a-z0-9-]+)?)?$/);
      // A search result shows about 160 characters of a description, and
      // about 60 of a title.
      expect(page.description.length, page.path).toBeLessThanOrEqual(160);
      expect(page.description.length, page.path).toBeGreaterThan(50);
      expect(
        page.title.replace(/ · Tropos$/, "").length,
        page.path
      ).toBeLessThanOrEqual(60);
      expect(page.title).toContain("Tropos");
    }
  });

  it("names a preview picture for each page after its address", () => {
    for (const page of ALL) {
      expect(page.image).toMatch(/^\/og\/[a-z0-9-]+\.jpg$/);
      expect(existsSync(join(root, "src/website", page.image)), page.path).toBe(
        true
      );
      // What the picture shows, and not the title over again.
      const { imageAlt } = page;
      expect(imageAlt, page.path).toMatch(/^[A-Z].+\.$/);
      expect(imageAlt).not.toContain(page.title.replace(/ · Tropos$/, ""));
    }
    const own = ALL.filter((p) => p.inSitemap && p.image !== "/og/home.jpg");
    expect(new Set(own.map((p) => p.image)).size).toBe(own.length);
  });

  it("has the pages that take payment only with the owner's switch", () => {
    const off = sitePagesWith(false).map((p) => p.key);
    const paid = ALL.filter((p) => !off.includes(p.key));
    expect(paid.map((p) => p.path)).toEqual([
      "/pro/information",
      "/pro/buy",
      "/account",
    ]);
    // Off is what a build with no variable set is.
    expect(SITE_PAGES.map((p) => p.key)).toEqual(off);
    expect(websiteRoute("/pro/buy")).toEqual({ kind: "notFound" });
    expect(websiteRoute("/account")).toEqual({ kind: "notFound" });
    expect(websiteRoute("/settings/account")).toEqual({ kind: "appAddress" });
    expect(pageAliasesWith(true)["/settings/account"]).toBe("account");
    expect(pageAliasesWith(false)["/settings/account"]).toBeUndefined();
  });

  it("keeps the pages with a person's own account out of search", () => {
    const hidden = ALL.filter((p) => p.noindex);
    expect(hidden.map((p) => p.key)).toEqual(["proBuy", "account"]);
    for (const page of ALL.filter((p) => p.noindex || p.copyOf))
      expect(page.inSitemap, page.path).toBe(false);
    expect(ALL.filter((p) => p.signsIn)).toEqual(hidden);
  });

  it("names Help as the page Support is a copy of", () => {
    expect(canonicalUrl(sitePage("support"))).toBe(
      "https://troposfit.com/help"
    );
  });

  it("gives no address to a prefix of the app's, which Hosting sends to Home", () => {
    // Food and Social are the app's tabs too: a page's own file is served
    // ahead of the rewrite. A page two steps deep has no such file above it.
    for (const { path } of ALL.filter((p) => p.path.lastIndexOf("/") > 0))
      expect(
        APP_ADDRESS_PREFIXES.some((prefix) => path.startsWith(`${prefix}/`)),
        path
      ).toBe(false);
  });

  it("has a header link for every section a page can be in", () => {
    const sections = new Set(ALL.flatMap((p) => p.section ?? []));
    expect([...sections].sort()).toEqual(
      HEADER_PAGES.map((p) => p.section).sort()
    );
  });

  it("is reached whole from the foot", () => {
    const linked = new Set(
      footColumns(true).flatMap((c) => c.links.map((l) => l.to))
    );
    const elsewhere = ["/", "/support", "/pro/buy"];
    for (const { path } of ALL) {
      if (elsewhere.includes(path)) continue;
      // A plan and a calculator are reached from their own first page.
      const top = `/${path.split("/")[1]}`;
      expect(linked.has(path) || linked.has(top), path).toBe(true);
    }
    for (const to of footColumns(false).flatMap((c) => c.links))
      expect(websiteRoute(to.to).kind, to.to).toBe("page");
  });

  it("counts the races there are", () => {
    expect(RACE_COUNT).toBe(raceSpaceDefs().length);
    expect(RACES.count).toBe(RACE_COUNT);
  });

  it("describes each race plan as the planner prints it", () => {
    const words = ["no", "one", "two", "three", "four", "five", "six"];
    const pages = {
      "5k": "plan5k",
      "10k": "plan10k",
      half: "planHalf",
      marathon: "planMarathon",
    } as const satisfies Record<PlanKey, string>;
    for (const key of Object.keys(pages) as PlanKey[]) {
      const { weeks, runsAWeek, liftsAWeek, free } = PLAN_FACTS[key];
      const { title, description } = described(sitePage(pages[key]));
      expect(PLAN_WEEKS[key], key).toBe(weeks);
      expect(title).toContain(`${String(weeks)} weeks`);
      expect(description).toContain(`${String(weeks)}-week`);
      expect(description).toContain(
        `${words[runsAWeek]} runs and ${words[liftsAWeek]} lifts a week`
      );
      expect(description).toContain(
        free === "whole"
          ? "Free in the app, from the first week to race day."
          : "The first week is free."
      );
    }
  });
});

describe("websiteRoute", () => {
  it("answers each page at its address, with or without a trailing slash", () => {
    for (const page of SITE_PAGES) {
      expect(websiteRoute(page.path)).toEqual({ kind: "page", key: page.key });
      expect(websiteRoute(`${page.path}/`)).toEqual({
        kind: "page",
        key: page.key,
      });
    }
  });

  it("sends a shared post to its page and anything unknown to the 404", () => {
    expect(websiteRoute("/activity/run1")).toEqual({ kind: "post" });
    expect(websiteRoute("/blog")).toEqual({ kind: "notFound" });
    expect(websiteRoute("/liftingx")).toEqual({ kind: "notFound" });
    expect(prerenderedKeyFor("/blog")).toBeNull();
    expect(prerenderedKeyFor("/activity/run1")).toBeNull();
  });

  it("lands every route of the app's on Home, whose HTML Hosting sends for it", () => {
    const app = readFileSync(join(root, "src/App.tsx"), "utf8");
    const routes = [...app.matchAll(/path="([^"]+)"/g)]
      .map((m) => m[1])
      .filter((path) => path !== "*");
    expect(routes.length).toBeGreaterThan(20);
    for (const route of routes) {
      const address = route.replace(/:[A-Za-z]+/g, "x");
      const answer = websiteRoute(address);
      expect(answer.kind, `${route} is one of the app's addresses`).not.toBe(
        "notFound"
      );
      if (answer.kind === "appAddress") {
        expect(prerenderedKeyFor(address)).toBe("home");
      }
    }
    // Each prefix is one the app has, so the list does not keep an
    // address the app never had.
    for (const prefix of APP_ADDRESS_PREFIXES.filter(
      (p) => p !== "/onboarding"
    )) {
      expect(
        routes.some((r) => r === prefix || r.startsWith(`${prefix}/`)),
        prefix
      ).toBe(true);
    }
  });
});

describe("takesOverHtml", () => {
  it("takes over the HTML written for the page the address draws", () => {
    expect(takesOverHtml("/", "home")).toBe(true);
    expect(takesOverHtml("/lifting", "lifting")).toBe(true);
    expect(takesOverHtml("/lifting/", "lifting")).toBe(true);
    expect(takesOverHtml("/space/brighton", "home")).toBe(true);
    expect(takesOverHtml("/no-such-page", "notFound")).toBe(true);
  });

  it("draws afresh over HTML written for another page", () => {
    // A shared post arrives as Home's HTML with the post's data.
    expect(takesOverHtml("/activity/run1", "home")).toBe(false);
    expect(takesOverHtml("/lifting", "home")).toBe(false);
    expect(takesOverHtml("/no-such-page", "home")).toBe(false);
    expect(takesOverHtml("/", "notFound")).toBe(false);
    expect(takesOverHtml("/", undefined)).toBe(false);
  });

  it("opens Pro at the app's Pro address, the page Hosting sends there", () => {
    expect(websiteRoute("/upgrade")).toEqual({ kind: "page", key: "pro" });
    expect(websiteRoute("/upgrade/")).toEqual({ kind: "page", key: "pro" });
    expect(prerenderedKeyFor("/upgrade")).toBe("pro");
    expect(takesOverHtml("/upgrade", "pro")).toBe(true);
    expect(takesOverHtml("/upgrade", "home")).toBe(false);
    // Anything under it is still one of the app's addresses, on Home.
    expect(websiteRoute("/upgrade/x")).toEqual({ kind: "appAddress" });
  });

  it("calls a bare /activity a 404, as Hosting does", () => {
    expect(websiteRoute("/activity")).toEqual({ kind: "notFound" });
  });

  it("takes a page over at its file's own name, which Hosting serves as it is", () => {
    // /lifting/index.html is Lifting's file: the browser writes /lifting in
    // its place (main.tsx) rather than draw the 404 on the page.
    for (const page of SITE_PAGES) {
      const file =
        page.path === "/" ? "/index.html" : `${page.path}/index.html`;
      expect(withoutIndexFile(file), file).toBe(page.path);
      expect(takesOverHtml(withoutIndexFile(file), page.key), file).toBe(true);
    }
    expect(withoutIndexFile("/lifting")).toBe("/lifting");
    expect(withoutIndexFile("/404.html")).toBe("/404.html");
    expect(withoutIndexFile("/settings/index.html")).toBe("/settings");
  });
});
