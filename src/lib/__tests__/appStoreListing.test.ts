/**
 * The App Store listing is pasted into App Store Connect by hand, from
 * `docs/app-store/submission-pack.md`, in the order `docs/qa/launch-list.md`
 * gives. Pin what a paste would otherwise find out too late, and the claims
 * in both that the code can contradict.
 *
 *  - Each pasteable field fits Apple's limit. App Store Connect refuses
 *    an over-long field at save time, which is the wrong moment to be
 *    rewording a description.
 *  - The description carries the Terms and Privacy links that
 *    auto-renewable subscriptions need (Guideline 3.1.2).
 *  - Numbers quoted to Apple and to buyers match the code: the trial
 *    length, the 2.5 kg step, how long meal photos stay on the phone,
 *    the product IDs and the minimum age.
 *  - Nothing says "unlimited" while Pro has a daily cap, and nothing
 *    claims a feature the app doesn't have.
 *
 * Read as source, the way `legalCopyClaims.test.ts` reads the legal
 * pages: the claim is about the text, and importing the modules behind
 * the numbers would pull in Capacitor plugins to read a constant.
 */
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { EXERCISES } from "@/lib/exercises";
import { DEFAULT_CONFIG } from "@/components/run/runConfigDefaults";
import { getFormArtCutout } from "@/lib/formArtCutouts";
import type { UserProfile } from "@/lib/auth";
import { PRO_PLANS } from "@/lib/proPlans";
import { pathAfterSetup, TRIAL_OFFER_PATH } from "@/lib/trialOffer";
import { SPACE_DEFS } from "@/features/spaces/spaceDefs";

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) =>
  readFileSync(resolve(here, rel), "utf8").replace(/\r\n/g, "\n");

const LISTING = read("../../../docs/app-store/submission-pack.md");
const LAUNCH_LIST = read("../../../docs/qa/launch-list.md");

/** Apple's limits (App Store Connect Help → Reference). Characters unless
 *  the unit says bytes; the keywords and the review notes are counted in
 *  bytes, so a pound sign or a bullet costs more there than it looks. */
const LIMITS: Record<
  string,
  { max: number; unit: "characters" | "bytes"; min?: number }
> = {
  name: { min: 2, max: 30, unit: "characters" },
  subtitle: { max: 30, unit: "characters" },
  "promotional-text": { max: 170, unit: "characters" },
  description: { max: 4000, unit: "characters" },
  keywords: { max: 100, unit: "bytes" },
  "whats-new": { max: 4000, unit: "characters" },
  "review-notes": { max: 4000, unit: "bytes" },
  "iap-monthly-name": { min: 2, max: 30, unit: "characters" },
  "iap-monthly-description": { max: 45, unit: "characters" },
  "iap-yearly-name": { min: 2, max: 30, unit: "characters" },
  "iap-yearly-description": { max: 45, unit: "characters" },
};

/** Every `<!-- field: key -->` marker and the text box straight after it. */
function readFields(): Map<string, string[]> {
  const found = new Map<string, string[]>();
  const box = /<!-- field: ([a-z-]+) -->\s*```text\n([\s\S]*?)\n```/g;
  for (const [, key, text] of LISTING.matchAll(box)) {
    found.set(key, [...(found.get(key) ?? []), text]);
  }
  return found;
}

const FIELDS = readFields();
const field = (key: string): string => {
  const values = FIELDS.get(key);
  if (!values || values.length !== 1) {
    throw new Error(`expected one "${key}" field in the listing`);
  }
  return values[0];
};

const measure = (text: string, unit: "characters" | "bytes") =>
  unit === "bytes" ? new TextEncoder().encode(text).length : [...text].length;

describe("App Store listing: the pasteable fields", () => {
  it("has each field exactly once, and only fields with a known limit", () => {
    for (const key of Object.keys(LIMITS)) {
      expect(FIELDS.get(key)?.length ?? 0, key).toBe(1);
    }
    for (const key of FIELDS.keys()) {
      expect(Object.keys(LIMITS), `unknown field "${key}"`).toContain(key);
    }
  });

  it("puts a text box straight after every marker", () => {
    // A marker whose box went missing in an edit would otherwise drop
    // out of every check below without failing any of them.
    const markers = LISTING.match(/<!-- field: /g) ?? [];
    const boxes = [...FIELDS.values()].flat();
    expect(boxes.length).toBe(markers.length);
  });

  it.each(Object.entries(LIMITS))(
    "%s fits Apple's limit",
    (key, { min = 1, max, unit }) => {
      const size = measure(field(key), unit);
      expect(size, `${key}: ${size} ${unit}`).toBeLessThanOrEqual(max);
      expect(size, `${key}: ${size} ${unit}`).toBeGreaterThanOrEqual(min);
    }
  );

  it("separates keywords with bare commas and spends no bytes twice", () => {
    const keywords = field("keywords").split(",");
    for (const keyword of keywords) {
      expect(keyword, "a space or an empty keyword").toMatch(/^\S+$/);
    }
    expect(new Set(keywords).size).toBe(keywords.length);
    // Apple indexes the name and subtitle already, so a keyword that
    // repeats one of their words buys nothing.
    const indexed = `${field("name")} ${field("subtitle")}`
      .toLowerCase()
      .split(/[^a-z0-9]+/);
    for (const keyword of keywords) {
      expect(
        indexed,
        `"${keyword}" is already in the name or subtitle`
      ).not.toContain(keyword.toLowerCase());
    }
  });

  it("links the Terms and the Privacy Policy from the description", () => {
    // Guideline 3.1.2: an app selling auto-renewable subscriptions needs
    // a working Terms of Use link in the description (or a custom EULA)
    // as well as the Privacy Policy URL field.
    const description = field("description");
    expect(description).toMatch(/^Terms of Use: https:\/\/\S+\/terms$/m);
    expect(description).toMatch(/^Privacy Policy: https:\/\/\S+\/privacy$/m);
    // Apple's own licence is the one that covers the app (the field is left
    // on it), so it is linked beside Tropos's Terms.
    expect(description).toMatch(
      /^Apple's standard licence: https:\/\/www\.apple\.com\/legal\/internet-services\/itunes\/dev\/stdeula\/$/m
    );
  });
});

describe("App Store listing: claims the code can contradict", () => {
  const everything = [...FIELDS.values()].flat().join("\n");

  it("does not offer a streak with a training partner, which went", () => {
    // Trim1 call 3(b) (November 2026) removed partner streaks: two people
    // who train together use a Circle, which keeps no streak. The
    // description had "keep a shared streak with a training partner".
    expect(everything).not.toMatch(/shared streak|training partner/i);
  });

  it("quotes the trial length the paywall offers", () => {
    const paywall = read("../proPlans.ts").match(
      /export const TRIAL_DAYS = (\d+);/
    );
    expect(paywall).not.toBeNull();
    const quoted = [...everything.matchAll(/(\d+)-day free trial/g)].map(
      (m) => m[1]
    );
    expect(quoted.length).toBeGreaterThan(0);
    for (const days of quoted) expect(days).toBe(paywall![1]);
  });

  it("quotes how long the phone keeps meal photos", () => {
    const days = read("../foodPhotoStore.ts").match(/MAX_AGE_DAYS\s*=\s*(\d+)/);
    expect(days).not.toBeNull();
    expect(field("review-notes")).toContain(
      `on the phone for ${days![1]} days`
    );
  });

  it("names the product IDs the app asks Apple for", () => {
    const ids = [
      ...read("../purchaseProvider.ts").matchAll(
        /(?:monthly|yearly): "(com\.tropos\.app\.pro\.[a-z]+)"/g
      ),
    ].map((m) => m[1]);
    expect(ids).toHaveLength(2);
    for (const id of ids) expect(LISTING).toContain(`\`${id}\``);
  });

  it("does not offer a leaderboard with the people you follow, which went", () => {
    // Trim1 call 3(a) (November 2026) removed the friends board. The
    // description had "a weekly leaderboard with the people you follow".
    expect(everything).not.toMatch(/leaderboard with the people you follow/i);
  });

  it("rates the app at the minimum age setup enforces", () => {
    // Setup's age gate is the year of birth's too-young line (App1 Q57),
    // worded from bodyMetrics' AGE_YEARS.min.
    expect(read("../../pages/Onboarding.tsx")).toContain("BIRTH_YEAR_MESSAGES");
    expect(read("../age.ts")).toContain(
      "You need to be at least ${AGE_YEARS.min} to use Tropos."
    );
    const minimum = read("../bodyMetrics.ts").match(
      /export const AGE_YEARS = \{ min: (\d+),/
    );
    expect(minimum).not.toBeNull();
    expect(LISTING).toContain(`raise the rating to **${minimum![1]}+**`);
  });

  it("does not offer Copy yesterday, which the Food page no longer has", () => {
    // Trim1 call 4 (November 2026) took Copy yesterday off the Food page:
    // a usual meal is one tap. The description had "or copy yesterday's
    // meals" and would have gone on promising it.
    expect(everything).not.toMatch(/copy yesterday/i);
  });

  it("never says unlimited while Pro has a daily cap", () => {
    // The paywall once said "Unlimited AI photo food logging", the copy
    // this guards against repeating: Pro is capped per day.
    expect(read("../dailyAiLimits.ts")).toMatch(/pro:\s*\d+/);
    expect(everything).not.toMatch(/unlimited/i);
  });

  it("claims no feature a phone hasn't proved", () => {
    // Live heart rate (from the Watch, behind its release gate, or a
    // Bluetooth strap), the Live Activities and widgets (#3373) and push
    // for social activity are in the binary, but each waits for its device
    // rows in docs/qa/pre-launch-backlog.md before the listing sells it:
    // a feature that fails in a reviewer's hands is a 2.1 rejection. The
    // review notes describe them, as 2.3.1(a) asks. Readiness from heart
    // rate in Apple Health is a different thing, and is sold (Pro).
    const forSale = [
      field("name"),
      field("subtitle"),
      field("promotional-text"),
      field("description"),
      field("keywords"),
    ].join("\n");
    expect(forSale).not.toMatch(
      /apple watch|heart[- ]rate (strap|sensor|monitor|zones?)|live heart|live activit|dynamic island|widget|push notification|notification/i
    );
  });

  it("names every Pro gate in the description's Pro list (Guideline 2.3.2)", () => {
    // PRO_JOB_LINES holds the paywall's line for each Pro gate
    // (PRO_INCLUDES is the same lines as a list). A gate added there and
    // missing here sells a free-looking feature that asks for money. Read
    // as source: the module imports the subscription caps.
    const copy = read("../../components/paywall/proIncludesCopy.ts");
    const list = copy
      .split("export const PRO_JOB_LINES")[1]
      .split("};")[0]
      .split("\n")
      .filter((line) => /^\s+[a-z_]+:/.test(line));
    expect(list, "PRO_JOB_LINES changed: name the new gate here").toHaveLength(
      8
    );
    const pro = field("description").split("\nTropos Pro\n")[1];
    expect(pro, "the description has a Tropos Pro list").toBeTruthy();
    for (const gate of [
      /Meals read from a photo, a label or your own words/,
      /calorie target that adapts/,
      /shift with each day's training/,
      /Predicted times for a 10K, half marathon and marathon/,
      /Racing your best live when you repeat a route or race/,
      /Readiness from your sleep and heart rate/,
      /beyond 3 months, plus your score's 12-week trend and breakdown/,
      /half marathon or longer\. The first week of your first one is free\./,
    ])
      expect(pro).toMatch(gate);
    // The charts line in the paywall's own words, so the two say one thing.
    // #3750 reworded the paywall's line; the description follows it.
    expect(copy).toContain(
      "Charts beyond 3 months, plus your score’s 12-week trend and breakdown"
    );
  });

  it("gives the daily allowance the server enforces (2.3.1)", () => {
    // DAILY_AI_LIMITS is the server's cap; a pack that says more promises
    // reads the server refuses. Read as source, as above.
    const cap = /pro:\s*(\d+)/.exec(read("../dailyAiLimits.ts"));
    expect(cap, "DAILY_AI_LIMITS.pro").toBeTruthy();
    expect(field("description")).toContain(
      `Meals read from a photo, a label or your own words, up to ${cap![1]} a day.`
    );
  });

  it("does not sell a marathon plan as free, which is Pro after week 1", () => {
    // Q85 (13 November 2026). The free Running list said "Race plans for
    // 5K, 10K, half marathon and marathon".
    const free = field("description").split("\nTropos Pro\n")[0];
    expect(free).not.toMatch(/half marathon and marathon/);
    expect(free).toMatch(
      /The first week of your first longer plan is free too, and the rest is Pro\./
    );
    expect(read("../racePlanAccess.ts")).toMatch(
      /PRO_RACE_DISTANCES = \["half", "marathon"/
    );
  });

  it("says the free week is an account's first, not every plan's (2.3.1)", () => {
    // The week is used up on the profile, so a second race's plan has none.
    expect(read("../racePlanAccess.ts")).toMatch(
      /The free week is once per account/
    );
    const site = read("../../website/pages/Running.tsx").replace(/\s+/g, " ");
    expect(site).toMatch(
      /The first week of your first longer plan is free too, and the rest is part of Pro\./
    );
    expect(field("review-notes")).toMatch(/one free week per account/);
    for (const words of [LISTING, site])
      expect(words).not.toMatch(/after (?:their|its) first week/i);
  });

  it("counts the exercises that have a drawing, and does not say all have one (2.3.1)", () => {
    const drawn = EXERCISES.filter((e) => getFormArtCutout(e.id)).length;
    expect(drawn).toBeGreaterThan(150);
    expect(field("description")).toContain("Over 150 drawn exercises.");
    const site = [
      read("../../website/pages/Lifting.tsx"),
      read("../../website/sitePages.ts"),
    ];
    for (const words of site)
      expect(words).toMatch(/over 150 drawn exercises/i);
    // True again the day every exercise is drawn.
    expect(drawn).toBeLessThan(EXERCISES.length);
    for (const words of [LISTING, ...site])
      expect(words).not.toMatch(
        /150 exercises, each|(?:form guide|drawing) for every exercise/i
      );
  });

  it("does not show steps on Home, which went (App1 Q31)", () => {
    expect(everything).not.toMatch(/steps from Apple Health on Home/i);
    expect(everything).not.toMatch(/shows it on Home/i);
  });

  it("tells the reviewer what a new account sees when setup ends", () => {
    // Setup ends on the trial offer for an account that can take one (Biz1
    // call 3), and the notes went on saying it opened Home.
    const fresh = {} as UserProfile;
    const offered = pathAfterSetup(fresh) === TRIAL_OFFER_PATH;
    const opening = field("review-notes").split("\n")[0];
    expect(offered).toBe(true);
    expect(opening).toContain(
      "then offers a new account a free trial of Pro before Home."
    );
    // The demo account has setup behind it, and goes to Home.
    expect(pathAfterSetup({ subscriptionTier: "pro" } as UserProfile)).toBe(
      "/"
    );
  });

  it("explains every background mode the app asks for (2.5.4)", () => {
    // A mode in Info.plist and not in the notes is a question from App
    // Review at best. Audio was missing from both the notes and the check.
    const modes =
      /<key>UIBackgroundModes<\/key>\s*<array>([\s\S]*?)<\/array>/.exec(
        read("../../../ios/App/App/Info.plist")
      )?.[1] ?? "";
    const asked = [...modes.matchAll(/<string>([^<]+)<\/string>/g)].map(
      (match) => match[1]
    );
    const says: Record<string, { notes: RegExp; list: RegExp }> = {
      location: {
        notes: /Location: a GPS run .* keeps recording/,
        list: /location/,
      },
      "bluetooth-central": {
        notes: /Bluetooth: .* heart-rate strap/,
        list: /Bluetooth heart rate/,
      },
      audio: {
        notes:
          /Audio: spoken cues .*\(run setup > Run controls > Voice cues, on by default\)/,
        list: /spoken run cues/,
      },
    };
    expect(asked.length).toBeGreaterThan(0);
    const background = field("review-notes")
      .split("\nBackground modes\n")[1]
      .split("\n\n")[0];
    const check = LAUNCH_LIST.split("**13. The App Review notes.**")[1]
      .split("- [ ]")[0]
      .replace(/\s+/g, " ");
    for (const mode of asked) {
      expect(says[mode], `no words for "${mode}"`).toBeDefined();
      expect(background, mode).toMatch(says[mode].notes);
      expect(check, mode).toMatch(says[mode].list);
    }
    // The menu names and the default are the run setup's own.
    const setup = read("../../components/run/RunSetupModal.tsx");
    expect(setup).toContain('label: "Voice cues"');
    expect(setup).toMatch(/>\s*Run controls\s*</);
    expect(DEFAULT_CONFIG.audioCues).toBe(true);
  });

  it("says Health runs are stored once someone adds them (5.1.3)", () => {
    // Run31 reads running workouts and saves them as runs. The notes said
    // nothing read from Health is ever stored.
    expect(read("../healthRunCopy.ts")).toContain(
      'settingsLabel: "Add runs from Apple Health"'
    );
    const health = field("review-notes")
      .split("\nApple Health\n")[1]
      .split("\n\n")[0];
    expect(health).toMatch(
      /running workouts are also read and added to their account as runs, stored like any other run\./
    );
    expect(health).toMatch(
      /Steps, and with Pro sleep, resting heart rate and HRV, .* never stored on our servers\./
    );
    const notCollected = LISTING.split("### Data not collected")[1].split(
      "\n## "
    )[0];
    expect(notCollected.replace(/\s+/g, " ")).toContain(
      'someone who turns on "Add runs from Apple Health" has them saved to their account as runs'
    );
  });

  it("answers Contests as Apple defines them, while there is a league", () => {
    // Apple: "Events that allow users to compete with one another for
    // rankings, rewards, or the achievement of personal goals", fitness
    // contests named. The pack said None because nothing has a prize.
    expect(read("../../features/league/leagueRules.ts")).toContain("GROUP_MIN");
    const row = LISTING.split("\n").find((line) =>
      line.startsWith("| Contests ")
    );
    expect(row?.split("|")[2].trim()).toBe("Frequent");
    expect(LAUNCH_LIST.replace(/\s+/g, " ")).toContain(
      "Contests **Frequent**, because the league runs every week"
    );
  });

  it("says when the league starts, at the code's number", () => {
    // Spaces and challenges show from the first day and say "Filling up"
    // while small (App1 Q6, 18 November); the league alone waits, for
    // GROUP_MIN people to join (lockedLine, features/league/league.ts), so
    // the listing and the notes say when (Guideline 2.3.1).
    const groupMin = read("../../features/league/leagueRules.ts").match(
      /export const GROUP_MIN = (\d+);/
    );
    expect(groupMin).not.toBeNull();
    expect(read("../../features/league/league.ts")).toContain(
      "The league starts once ${needed} people have joined."
    );
    for (const text of [field("review-notes"), field("description")])
      expect(text).toContain(`starts once ${groupMin![1]} people have joined`);
    expect(field("review-notes")).toContain('"Filling up"');
    expect(read("../fillingUp.ts")).toContain(
      'export const FILLING_UP = "Filling up";'
    );
  });

  it("names the report and block controls as the app does", () => {
    // The notes said "Blocked people", which no row is called.
    const line = field("review-notes")
      .split("\n")
      .find((l) => l.startsWith("- Report and block:"))!;
    const drawnAs: Record<string, [string, RegExp]> = {
      "More options": [
        "../../components/social/ActivityCard.tsx",
        /"More options"/,
      ],
      "Post options": [
        "../../features/spaces/SpacePostCard.tsx",
        /Post options/,
      ],
      "Blocked users": [
        "../../components/settings/PrivacySection.tsx",
        /label="Blocked users"/,
      ],
      "Settings > Social & privacy": [
        "../../components/settings/PrivacySection.tsx",
        /title="Social & privacy"/,
      ],
    };
    for (const [name, [file, drawn]] of Object.entries(drawnAs)) {
      expect(line, name).toContain(name);
      expect(read(file), name).toMatch(drawn);
    }
  });

  it("says reports email us, not that each one does, while alerts are capped", () => {
    // reportAlert.js sends at most a few alerts per reporter a day and a
    // set number a day overall; past either the report is stored and
    // queued with no email (fact-check of #3418).
    const ALERT = read("../../../functions/lib/reportAlert.js");
    expect(ALERT).toMatch(/const REPORTER_ALERTS_PER_DAY = \d+;/);
    expect(ALERT).toMatch(/const ALERTS_PER_DAY = \d+;/);
    expect(field("review-notes")).toContain(
      "Reports email us and join a review queue"
    );
    expect(field("review-notes")).not.toMatch(/each report emails/i);
  });

  it("names the strap's heart rate a saved run keeps in the Health row", () => {
    // A run paired with a Bluetooth strap saves its heart rate summary
    // (average, maximum, time in zones) with the run (runCompletion.ts,
    // hrZones.ts), so the Health row says so, in the policy's words.
    expect(read("../runCompletion.ts")).toMatch(
      /\.\.\.\(run\.heartRate \? \{ heartRate: run\.heartRate \} : \{\}\)/
    );
    const HR = read("../hrZones.ts");
    expect(HR).toMatch(
      /export type HeartRateSourceKind = "apple-watch" \| "bluetooth";/
    );
    expect(HR).toMatch(
      /averageBpm: number;[\s\S]*maxBpm: number;[\s\S]*zoneSeconds:/
    );
    const health = LISTING.split("\n").find((line) =>
      line.startsWith("| Health & fitness | Health ")
    );
    expect(health).toMatch(
      /the heart rate saved with a run from a paired strap \(average and maximum heart rate and time in heart rate zones\)/
    );
  });

  it("does not offer guided runs, which the run chooser no longer lists", () => {
    // Trim1 call 8 (November 2026) took the three fixed guided runs out
    // of the chooser: structured sessions come from the plan. The
    // description had "long runs and guided runs".
    expect(everything).not.toMatch(/guided run/i);
  });
});

describe("the launch list and the papers beside it say what is true today", () => {
  it("checks the prices the app was built around", () => {
    // The two UK prices changed in December 2026, and no check would have
    // noticed the old ones still in App Store Connect.
    const prices = PRO_PLANS.map((plan) => plan.price);
    expect(prices).toHaveLength(2);
    const pages = LAUNCH_LIST.split("**A4. The two subscriptions.**")[1].split(
      "- [ ]"
    )[0];
    for (const price of prices) {
      expect(pages).toContain(`**${price}**`);
      expect(LISTING).toContain(price);
    }
    // No other price in pounds stands in either, but the budget.
    for (const text of [LAUNCH_LIST, LISTING])
      for (const [quoted] of text.matchAll(/£\d+(?:\.\d{2})?/g))
        expect([...prices, "£50"]).toContain(quoted);
  });

  it("names the version in package.json, not a number that ages", () => {
    const version = (
      JSON.parse(read("../../../package.json")) as { version: string }
    ).version;
    for (const text of [LAUNCH_LIST, LISTING]) {
      const said = [
        ...text
          .replace(/\s+/g, " ")
          .matchAll(/`package\.json` \((\d+\.\d+\.\d+) today\)/g),
      ].map((match) => match[1]);
      expect(said.length).toBeGreaterThan(0);
      for (const number of said) expect(number).toBe(version);
    }
  });

  it("sends nobody to the listing file that was emptied", () => {
    // `listing.md` became a pointer on 18 November 2026, and the launch
    // list went on sending the owner there for the submission steps.
    expect(
      existsSync(resolve(here, "../../../docs/app-store/listing.md"))
    ).toBe(false);
    for (const path of [
      "docs/qa/launch-list.md",
      "docs/qa/pre-launch-backlog.md",
      "docs/qa/testflight-script.md",
      "docs/app-store/submission-pack.md",
      "docs/website/design.md",
      "docs/launch/owner-steps-2026-10-14.md",
      "docs/launch/release-gate-2026-10-31.md",
      "docs/business/next-steps-2026-11.md",
      "functions/lib/publicPost.js",
      "src/lib/publicLinks.ts",
    ])
      expect(read(`../../../${path}`), path).not.toMatch(
        /(?<![\w-])listing\.md/
      );
  });

  it("points at headings and files that are there", () => {
    expect(LISTING).toContain('"The App Store pages, in order"');
    expect(LAUNCH_LIST).toContain("\n## The App Store pages, in order\n");
    expect(LAUNCH_LIST).toContain('"The first week on TestFlight"');
    expect(read("../../../docs/ios-release.md")).toContain(
      "\n#### The first week on TestFlight\n"
    );
    for (const [, target] of LAUNCH_LIST.matchAll(/\]\((\.\.\/[^)#]+)\)/g))
      expect(
        existsSync(resolve(here, "../../../docs/qa", target)),
        target
      ).toBe(true);
  });

  it("counts its own checks", () => {
    const rows = (from: string, to: string) =>
      (
        LAUNCH_LIST.split(`\n## ${from}`)[1]
          .split(`\n## ${to}`)[0]
          .match(/^- \[[ x]\] \*\*[A\d]/gm) ?? []
      ).length;
    const count = LAUNCH_LIST.split("**The count.**")[1].replace(/\s+/g, " ");
    const phone = rows("On the phone", "Release day");
    const consoles = rows("Consoles", "The App Store pages");
    const pages = rows("The App Store pages", "On the phone");
    const agent = rows("Proven by an agent", "Owner calls");
    expect(count).toContain(
      `It now has ${phone} checks on the phone, ${consoles} in consoles, ${pages} for the App Store pages and ${agent} for an agent.`
    );
  });

  it("gives every console check and App Store page one step", () => {
    const steps = LAUNCH_LIST.split("\n## In order\n")[1]
      .split("\n## ")[0]
      .replace(/\s+/g, " ");
    /** The numbers a phrase such as "1 to 7, 11 and 14 to 23" names. */
    const numbers = (phrase: string) =>
      [...phrase.matchAll(/(\d+)(?: to (\d+))?/g)].flatMap(([, from, to]) => {
        const first = Number(from);
        const last = Number(to ?? from);
        return Array.from({ length: last - first + 1 }, (_, i) => first + i);
      });
    const early = /need no build:\*\* checks ([^(]+)\(/.exec(steps)?.[1] ?? "";
    const late =
      /needs the build:\*\* console checks (.+?), and/.exec(steps)?.[1] ?? "";
    const all = [
      ...LAUNCH_LIST.split("\n## Consoles\n")[1]
        .split("\n## ")[0]
        .matchAll(/^- \[[ x]\] \*\*(\d+)\./gm),
    ].map((match) => Number(match[1]));
    expect(all.length).toBeGreaterThan(20);
    expect([...numbers(early), ...numbers(late)].sort((a, b) => a - b)).toEqual(
      all
    );
    expect(steps).toContain("App Store pages A1 to A5");
    expect(steps).toContain("A6 and A7");
  });

  it("fills and pins the Spaces the way the app reads them", () => {
    const check = LAUNCH_LIST.split("**19. The Spaces have something")[1]
      .split("- [ ]")[0]
      .replace(/\s+/g, " ");
    // The app has no pin button, so the two fields are typed by hand: a
    // name the app does not read would leave the post where it was.
    expect(check).toContain("`pinned` and `official`, both boolean");
    expect(read("../../pages/Space.tsx")).toContain("(p) => p.pinned");
    const card = read("../../features/spaces/SpacePostCard.tsx");
    expect(card).toContain("post.official && (");
    expect(card).toContain("Tropos Team");
    expect(check).toContain('marked "Tropos Team"');
    // `officialUids` only lets the rules accept a pin no screen makes.
    expect(check).not.toContain("officialUids");

    const topics = SPACE_DEFS.filter((space) => space.kind === "interest");
    expect(topics).toHaveLength(8);
    expect(check).toContain("the eight Spaces that are not races");
    const races = SPACE_DEFS.filter(
      (space) => space.event?.countryCode === "GB"
    ).map((space) => space.name);
    for (const race of [
      "London Marathon",
      "Manchester Marathon",
      "Brighton Marathon",
      "Edinburgh Marathon",
      "Great North Run",
    ]) {
      expect(races).toContain(race);
      expect(check).toContain(race.replace(" Marathon", ""));
    }
  });

  it("turns the website over by the switch the release reads", () => {
    const release = LAUNCH_LIST.split("\n## Release day\n")[1].replace(
      /\s+/g,
      " "
    );
    expect(read("../../../.github/workflows/deploy-hosting.yml")).toContain(
      "vars.APP_RELEASED != 'on'"
    );
    expect(release).toContain("`APP_RELEASED` = `on`");
    // Hosting is workflow_call only: it cannot be run on its own.
    expect(read("../../../.github/workflows/deploy-hosting.yml")).not.toContain(
      "workflow_dispatch"
    );
    expect(release).toMatch(/\*\*Deploy production\*\*, Run workflow/);
  });

  it("checks the analytics fields the app sends", () => {
    const events = read("../launchEvents.ts");
    for (const name of ["kind", "purchasePlatform", "daysSinceSetup"]) {
      expect(LAUNCH_LIST).toContain(`\`${name}\``);
      expect(events, name).toContain(name);
    }
  });
});

describe("App Store listing: house voice", () => {
  const prose = [...FIELDS.values()].flat().join("\n");

  it("uses no exclamation marks", () => {
    expect(prose).not.toContain("!");
  });

  it("avoids the words the house voice bans", () => {
    expect(prose).not.toMatch(/\b(unlock|elevate|seamless|journey)/i);
  });

  it("spaces its units", () => {
    expect(prose).not.toMatch(/\d(kg|km)\b/);
  });
});

describe("App Store listing: the privacy label and the privacy manifest agree", () => {
  // The label is typed into App Store Connect from the table in the
  // listing; the manifest ships inside the app. Apple compares the two,
  // and so does anyone reading the Privacy Report, so they must name the
  // same data for the same purposes.
  const APPLE_KEY: Record<string, string> = {
    Name: "Name",
    "Email address": "EmailAddress",
    Health: "Health",
    Fitness: "Fitness",
    "Precise location": "PreciseLocation",
    "Coarse location": "CoarseLocation",
    "Photos or videos": "PhotosorVideos",
    "Other user content": "OtherUserContent",
    "User ID": "UserID",
    "Device ID": "DeviceID",
    "Purchase history": "PurchaseHistory",
    "Product interaction": "ProductInteraction",
    "Other usage data": "OtherUsageData",
    "Crash data": "CrashData",
    "Performance data": "PerformanceData",
    "Other diagnostic data": "OtherDiagnosticData",
  };
  const PURPOSE_KEY: Record<string, string> = {
    "app functionality": "AppFunctionality",
    analytics: "Analytics",
    // Apple's "Developer's Advertising or Marketing": the emails a person
    // can choose (App1 Q55).
    "developer's advertising or marketing": "DeveloperAdvertising",
  };

  /** The listing's "Data linked to you" rows as manifest keys. */
  function labelRows(): Map<string, string[]> {
    const section = LISTING.split("### Data linked to you")[1].split("\n\n")[1];
    const rows = new Map<string, string[]>();
    for (const line of section.split("\n").slice(2)) {
      const [, , type, purposes] = line.split("|").map((c) => c.trim());
      const key = APPLE_KEY[type];
      if (!key) throw new Error(`no Apple key for "${type}"`);
      rows.set(
        key,
        purposes
          .split(",")
          .map((p) => PURPOSE_KEY[p.trim().toLowerCase()])
          .sort()
      );
    }
    return rows;
  }

  /** The manifest's NSPrivacyCollectedDataTypes entries. */
  function manifestRows() {
    const manifest = read("../../../ios/App/App/PrivacyInfo.xcprivacy");
    const entries = manifest
      .split("<key>NSPrivacyCollectedDataTypes</key>")[1]
      // The next top-level key ends the array; the required-reason API
      // entries after it are dicts too.
      .split("<key>NSPrivacyAccessedAPITypes</key>")[0]
      .split(/<dict>/)
      .slice(1);
    return entries.map((entry) => ({
      key: entry.match(
        /<key>NSPrivacyCollectedDataType<\/key>\s*<string>NSPrivacyCollectedDataType(\w+)<\/string>/
      )?.[1],
      linked: /<key>NSPrivacyCollectedDataTypeLinked<\/key>\s*<true\/>/.test(
        entry
      ),
      tracking:
        /<key>NSPrivacyCollectedDataTypeTracking<\/key>\s*<true\/>/.test(entry),
      purposes: [
        ...entry.matchAll(
          /<string>NSPrivacyCollectedDataTypePurpose(\w+)<\/string>/g
        ),
      ]
        .map((m) => m[1])
        .sort(),
    }));
  }

  it("declares exactly the label's data types, for the label's purposes", () => {
    const label = labelRows();
    const manifest = manifestRows();
    expect(manifest.map((m) => m.key).sort()).toEqual([...label.keys()].sort());
    for (const entry of manifest) {
      expect(entry.purposes, entry.key).toEqual(label.get(entry.key!));
    }
  });

  it("links every type to the account and tracks with none of them", () => {
    // The listing says so in prose ("All the data below is linked to the
    // person's account, and none of it is used for tracking").
    for (const entry of manifestRows()) {
      expect(entry.linked, entry.key).toBe(true);
      expect(entry.tracking, entry.key).toBe(false);
    }
    expect(read("../../../ios/App/App/PrivacyInfo.xcprivacy")).toMatch(
      /<key>NSPrivacyTracking<\/key>\s*<false\/>/
    );
  });
});
