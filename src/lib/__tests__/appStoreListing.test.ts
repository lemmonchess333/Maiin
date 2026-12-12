/**
 * The App Store listing is pasted into App Store Connect by hand, from
 * `docs/app-store/submission-pack.md` (`listing.md` until 18 November
 * 2026, which now points there). Pin what a paste would otherwise find out
 * too late, and the claims in it that the code can contradict.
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
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) =>
  readFileSync(resolve(here, rel), "utf8").replace(/\r\n/g, "\n");

const LISTING = read("../../../docs/app-store/submission-pack.md");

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
    // The paywall's own "Unlimited AI photo food logging" is the copy
    // this guards against repeating: Pro is capped per day.
    const cap = read("../dailyAiLimits.ts").match(
      /pro:\s*\{\s*text_ai:\s*(\d+),\s*image_ai:\s*(\d+)\s*\}/
    );
    expect(cap).not.toBeNull();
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
    // PRO_INCLUDES is the paywall's list of Pro gates. A gate added there
    // and missing here sells a free-looking feature that asks for money.
    // AI reading of typed meals (the `text_ai` cap, dailyAiLimits.ts) is a
    // gate the list leaves out, so it is asserted on its own. Read as
    // source: the module imports the subscription caps. A gate is a line
    // of the list: its words, or a named line the trial offer shares
    // (`PHOTO_LOGGING,`), which A6 (#3487) moved three of them to.
    const copy = read("../../components/paywall/proIncludesCopy.ts");
    const list = copy
      .split("export const PRO_INCLUDES")[1]
      .split("];")[0]
      .split("\n")
      .filter((line) => /^\s+(?:[`"]|[A-Z][A-Z0-9_]*,$)/.test(line));
    expect(list, "PRO_INCLUDES changed: name the new gate here").toHaveLength(
      7
    );
    const pro = field("description").split("\nTropos Pro\n")[1];
    expect(pro, "the description has a Tropos Pro list").toBeTruthy();
    for (const gate of [
      /meal from a photo/,
      /calorie target that adapts/,
      /shift with each day's training/,
      /paces that move with/,
      /Readiness from your sleep and heart rate/,
      /beyond 3 months, plus your score's 12-week trend and breakdown/,
      /half marathon or longer, after their first week/,
      /Typed meals read by AI/,
    ])
      expect(pro).toMatch(gate);
    expect(read("../dailyAiLimits.ts")).toMatch(/pro:\s*\{\s*text_ai:/);
    // The charts line in the paywall's own words, so the two say one thing.
    // #3750 reworded the paywall's line; the description follows it.
    expect(copy).toContain(
      "Charts beyond 3 months, plus your score’s 12-week trend and breakdown"
    );
  });

  it("gives the photo scan cap the server enforces (2.3.1)", () => {
    // DAILY_AI_LIMITS is the server's cap; a pack that says more promises
    // scans the server refuses. Read as source, as above.
    const cap = /pro:\s*\{\s*text_ai:\s*\d+,\s*image_ai:\s*(\d+)\s*\}/.exec(
      read("../dailyAiLimits.ts")
    );
    expect(cap, "DAILY_AI_LIMITS.pro.image_ai").toBeTruthy();
    expect(field("description")).toContain(
      `Log a meal from a photo, up to ${cap![1]} a day.`
    );
  });

  it("does not sell a marathon plan as free, which is Pro after week 1", () => {
    // Q85 (13 November 2026). The free Running list said "Race plans for
    // 5K, 10K, half marathon and marathon".
    const free = field("description").split("\nTropos Pro\n")[0];
    expect(free).not.toMatch(/half marathon and marathon/);
    expect(free).toMatch(
      /half marathon or longer are Pro after their first week/
    );
    expect(read("../racePlanAccess.ts")).toMatch(
      /PRO_RACE_DISTANCES = \["half", "marathon"/
    );
  });

  it("does not show steps on Home, or send the reviewer to an offer after setup", () => {
    // Steps left Home (App1 Q31) and setup goes straight to Home with no
    // Pro offer (App1 Q27); the October listing said both.
    const everything = [...FIELDS.values()].flat().join("\n");
    expect(everything).not.toMatch(/steps from Apple Health on Home/i);
    expect(everything).not.toMatch(/offer shown after setup/i);
    expect(everything).not.toMatch(/shows it on Home/i);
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
