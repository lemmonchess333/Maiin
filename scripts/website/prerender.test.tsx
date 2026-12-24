/**
 * Each of troposfit.com's pages, drawn as the build draws it
 * (`src/website/prerender.tsx`, run by scripts/website/prerender.ts):
 * every page comes out whole, with its own headline, Apple's badge once,
 * and words in the house voice.
 */
import { describe, expect, it } from "vitest";
import { renderPage } from "@/website/prerender";
import { SITE_PAGES } from "@/website/sitePages";
import { APP_STORE_URL } from "@/lib/publicLinks";
import { websitePublicFiles } from "./websiteEntry";

/** What the Hosting build ships of public/. */
const SHIPPED = new Set(websitePublicFiles(`${process.cwd()}/public`));

/** The words a person reads: the markup's text, tags and attributes out. */
function textOf(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const HEADINGS: Record<string, string> = {
  home: "Lifting, running and food, planned as one week",
  lifting: "A lifting plan that remembers your last set",
  running: "From your first 5K to your next marathon",
  food: "Eat for the plan you’re on",
  social: "Train with the people you know",
  pro: "Your plan is free. Pro fits it closer to you.",
  racePlans: "See the whole plan before you start",
  first5k: "From a one-minute run to 30 minutes",
  plan5k: "An 8-week 5K plan, free from start to finish",
  plan10k: "A 10-week 10K plan with two lifts a week",
  planHalf: "A 12-week half marathon plan that keeps your lifting",
  planMarathon: "A 16-week marathon plan with two lifts a week",
  hybrid: "Lift and run on the same week",
  history: "Bring what you’ve already logged",
  tools: "The sums Tropos does, free to use",
  toolPace: "Your paces from one race",
  toolMax: "Your one-rep max, as a range",
  toolCalories: "What to eat, before you count anything",
  toolPlates: "What goes on the bar",
  help: "What do you need help with?",
  about: "Why lifting, running and food share one plan",
  press: "Writing about Tropos",
  support: "What do you need help with?",
  privacy: "Privacy Policy",
  terms: "Terms of Service",
};

/** Pages people come to for an answer rather than the app: Apple's badge
 *  is not on them, and the header's button still leads there. */
const NO_BADGE = new Set(["help", "support", "privacy", "terms"]);

describe("each page drawn at build time", () => {
  it.each(SITE_PAGES)("$path", async (page) => {
    const html = await renderPage(page.path);
    // The page itself, not the routes' blank fallback.
    const h1 = [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/g)];
    expect(h1).toHaveLength(1);
    expect(textOf(h1[0][1])).toBe(HEADINGS[page.key]);
    // The header, the footer and Apple's credit for its badge.
    expect(html).toContain('aria-label="Main"');
    expect(html).toContain("App Store is a service mark of Apple Inc.");
    // Every website page leads to the App Store, with Apple's badge once
    // (its rules: one badge per layout), but for the pages of answers.
    const badges = html.match(/alt="Download on the App Store"/g) ?? [];
    expect(badges).toHaveLength(NO_BADGE.has(page.key) ? 0 : 1);
    expect(html).toContain(`href="${APP_STORE_URL}"`);
    // Nothing waits for a script to be shown: React writes a late part of a
    // page into a hidden box and moves it into place in the browser.
    expect(html).not.toContain("<template");
    // Every picture it names from public/ ships with the website, which
    // carries only the files it uses (`WEBSITE_PUBLIC_ART`).
    for (const [, path] of html.matchAll(
      /(?:src|srcSet|srcset)="\/([^"/][^"]*)"/g
    )) {
      // Bundled pictures: hashed under assets/ in a build, src/ in a test.
      if (/^(assets|src)\//.test(path)) continue;
      expect(SHIPPED.has(path), `${page.path} draws /${path}`).toBe(true);
    }
  });

  it("Home tells one week in order, every session and figure in its HTML", async () => {
    const html = await renderPage("/");
    expect(
      [...html.matchAll(/<section id="([a-z]+day)"/g)].map(([, day]) => day)
    ).toEqual([
      "monday",
      "tuesday",
      "wednesday",
      "thursday",
      "friday",
      "saturday",
      "sunday",
    ]);
    // Seven cards under the headline, one to each of those days.
    const [hero] = html.split('<section id="monday"');
    expect(hero.match(/<a href="#[a-z]+day">/g)).toHaveLength(7);
    // The live parts as they stand when they are done.
    const text = textOf(html);
    for (const words of [
      "All three done.",
      "On pace from",
      "Next week is ready",
    ])
      expect(text).toContain(words);
  });

  it("prints a race plan whole, and Running without what no phone has proven", async () => {
    const plan = await renderPage("/race-plans/marathon");
    // Every week a fold, the first of them open, and every day a cell.
    expect(plan.match(/<details/g)?.length).toBeGreaterThanOrEqual(16);
    expect(textOf(plan)).toContain("Why is the longest run 24 km?");
    expect(textOf(plan)).toContain("Long 24 km with marathon pace");
    const running = await renderPage("/running");
    expect(textOf(running)).toContain("Every run, measured");
    expect(textOf(running)).toContain("2:01:21");
    expect(running).not.toContain('id="ghost"');
  });

  it("the pages about people and help say the whole of it without a script", async () => {
    // Social's working parts stand on a finished state: who is in, whose
    // board it is, the medals won and who sees the run.
    const social = textOf(await renderPage("/social"));
    for (const words of [
      "A Circle of up to 8",
      "You, Maya and Jordan are going",
      "People you follow",
      "12 half marathons",
      "Silver is yours. 6 more days to gold.",
      "Top 5 move up a tier",
      "Share to followers",
    ])
      expect(social).toContain(words);

    // Every answer is in Help's HTML, each at an address of its own.
    const help = await renderPage("/help");
    expect(help.match(/<details id="/g)).toHaveLength(20);
    expect(help).toContain('<details id="cancel"');
    // Support is Help with the way to reach us above the answers.
    const support = await renderPage("/support");
    const contact = '<section id="contact"';
    expect(support.indexOf(contact)).toBeGreaterThan(-1);
    expect(support.indexOf(contact)).toBeLessThan(
      support.indexOf('<details id="')
    );
    expect(help.indexOf(contact)).toBeGreaterThan(
      help.lastIndexOf('<details id="')
    );

    // Runs from Apple Health wait for the iPhone that proves them.
    const history = textOf(await renderPage("/bring-your-history"));
    expect(history).toContain("Import nutrition CSV");
    expect(history).not.toContain("Apple Health");
  });

  it("draws the 404 for an address that is not a page", async () => {
    const html = await renderPage("/404");
    expect(textOf(html)).toContain("That page isn’t here");
    expect(html).toContain(`href="${APP_STORE_URL}"`);
    expect(html.match(/<h1[^>]*>/g)).toHaveLength(1);
  });

  it.each(SITE_PAGES.filter((p) => !["privacy", "terms"].includes(p.key)))(
    "$path speaks in the house voice",
    async (page) => {
      // A product's name keeps its mark: "Lose It!".
      const text = textOf(await renderPage(page.path)).replaceAll(
        "Lose It!",
        "Lose It"
      );
      // No exclamation marks in everyday text, no em dash rhythm, the
      // app's apostrophe (CODING_STANDARDS, house voice).
      expect(text).not.toMatch(/!/);
      expect(text).not.toMatch(/—/);
      expect(text).not.toMatch(/[A-Za-z]'[A-Za-z]/);
      // None of the words the house voice rules out.
      expect(text).not.toMatch(/\b(unlock|elevate|seamless|journey)\b/i);
      // Nor what the site never says (its design, "Never on the site"): the
      // weeks before a race, voices as if a person had recorded them, the
      // example runner as a woman or a man, and three claims the app does
      // not make. "As the paces ease" is the race day card's own line.
      const said = text.replaceAll("the paces ease", "");
      expect(said).not.toMatch(/\btaper|\beas(e|es|ing)\b (off|down|back)/i);
      expect(said).not.toMatch(/recorded coach|recorded voices/i);
      expect(said).not.toMatch(/\b(she|her|hers|he|him|his)\b/i);
      expect(said).not.toMatch(/\b(sync|syncs|synced|unlimited)\b/i);
      expect(said).not.toMatch(/couch to 5k|prevents? injur/i);
    }
  );
});
