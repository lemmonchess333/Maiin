/**
 * Identity colours may not quietly grow new uses.
 *
 * `--running` and `--lifting` are fixed sport identities — CLAUDE.md bars
 * changing them, and they are correct for icons (the 3:1 non-text bar) and
 * for the large numerals they headline (the 3:1 large-text bar). They are
 * NOT correct for small text: coral measures 3.20:1 on a card and 2.74:1
 * on a 10% tint over the page canvas, purple 3.45:1 / 2.96:1.
 * `--running-strong` and `--lifting-strong` exist for exactly that case.
 *
 * Why a test and not a review note: CLAUDE.md's design-system section says
 * the colour invariants "regress constantly and keep getting swept up
 * after the fact", and this one proved it twice. PR #1903 (18 sites) and
 * PR #1905 (11 sites) each swept and each left small-text uses behind —
 * every `SectionLabel className="text-running"` (the 11px RUNNING /
 * LIFTING headers on History and PRs), the SegmentedControl selected
 * label, the Banner accent, and the "Couldn't save your run" error title.
 * A sweep cannot prevent the next drift.
 *
 * WHY A COUNT, AND NOT SOMETHING SMARTER. The obvious guard is "no element
 * pairs a bare identity colour with a small-text size class". That was
 * written first, it passed, and it was WORTHLESS: it looked at one line,
 * and the size class almost never shares a line with the colour. In
 * `RunSummary` the size sits on the parent `<div>`; in `SegmentedControl`
 * it lives in an `OPTION_BASE` constant in another part of the file. The
 * clean "zero offenders" result meant "the two classes are rarely
 * co-located", not "the codebase is clean" — it was mutation-checking that
 * exposed it, when re-breaking both fixed sites still passed. Deciding
 * icon-vs-text properly needs a JSX+CSS resolve, which is a lot of
 * machinery to buy.
 *
 * So this pins the COUNT instead. It cannot tell an icon from a label —
 * but it cannot be fooled either: any new bare use fails, and the author
 * has to look at the site and either redirect it to the `-strong` step or
 * consciously raise the number. Forcing the look is the whole job.
 *
 * AND THE CLASS IS NOT THE ONLY WAY TO SPELL IT. The scan below matched
 * `text-<token>` and nothing else, so `style={{ color: THEME.… }}` was
 * invisible to it — and that is where the worst text contrast in the app
 * was hiding. Home's "Log food" action and the nudge note above it both
 * painted themselves `THEME.semantic.nutrition`; measured on the rendered
 * card that is 2.77:1 at 14px semibold, against a 4.5:1 bar. A guard that
 * forces the look for only one of the two spellings forces it for
 * whichever half the next author does not use, so the inline form is
 * counted too.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, globSync } from "node:fs";
import { resolve } from "node:path";

/** Identity tokens that have an AA text step to redirect to. */
const IDENTITY = [
  "running",
  "lifting",
  "nutrition",
  "destructive",
  "success",
  "warning",
  "achievement",
] as const;

/**
 * Bare identity-colour uses outside tests, per token, as of 2026-08-10 —
 * after the small-text sites were moved to the `-strong` steps.
 *
 * A count may go DOWN freely. It may only go UP with a reason: the new use
 * must be an icon (3:1 non-text bar) or text at 24px+ / 18.66px+ bold
 * (3:1 large-text bar). Anything smaller needs `text-<token>-strong`.
 *
 * The ZEROES are the valuable rows. `success` and `warning` are now used
 * exclusively through their `-strong` steps, and `destructive` too but for
 * one icon on the fixed-dark stage (its note below), so any further bare
 * use is unambiguously a regression rather than a judgement call. The remaining counts are icons and large numerals:
 * coral and purple headline stat numbers all over the app, gold stars and
 * trophies, and the four orange food icons.
 */
const EXPECTED_BARE_USES: Record<(typeof IDENTITY)[number], number> = {
  // 2026-08-10: running 54 → 53, lifting 25 → 23. Not a contrast pass —
  // four components that nothing rendered were deleted (PaceChart,
  // HybridBalanceCard, BarcodeScanner, CommentSection), and their bare
  // uses went with them. Locked in per the ratchet's own rule that a
  // count may fall freely.
  // 2026-08-11: 53 → 54. The Feather icon on AdjustWeekSheet's "this week
  // is already eased" row — an icon, which the 4.5:1 small-text bar does
  // not apply to; its label beside it is `text-foreground`.
  // 2026-09-27: 47 → 45. DS3's Train Run tab: the free-run hero became
  // the shared session card and the race-goal nudge lost its trophy
  // tile, taking two tinted-tile icons with them.
  // 2026-09-27: 45 → 44. The run finish screen's distance tile went: the
  // distance is its headline now, in the foreground colour.
  // 2026-09-27: 44 → 45. Analytics' Go deeper tiles: the Running tile's
  // footprints ICON (3:1 non-text); its words are foreground.
  // 2026-09-27: 45 → 44. The Analytics summary's three rings went
  // (PeriodOverview), and the Runs ring's footprints icon with them.
  // 2026-09-27: 44 → 43. DS3's weekly recap: its week-in-numbers card
  // marks each number with a coloured rule, not an icon, so the old
  // page's footprints icon went.
  // 43 → 42. The feed's run card draws its distance once, where it had
  // one line for a run and another for a run with a workout.
  // 42 → 41. Home's run card lost its run-type tile: a runner drawing is
  // the card's picture now, as the lift card's is its lead lift.
  // 2026-10-25: 41 → 42. The runner's welcome back (RunReturnSheet): its
  // footprints ICON (3:1 non-text), as on FellBehindSheet; its words are
  // foreground and muted text.
  // 42 → 40. The run plan page asks about a race on the coral segmented
  // control, so the two mode cards' footprints icon went; and the race
  // card's Race community row is social, so its icon is neutral.
  // 2026-11-12: 40 → 39. The friends board's card went (Trim1 call
  // 3(a)), and its distance board's footprints icon with it.
  // 2026-11-12: 39 → 38. The race picker's rows became photo cards, and
  // the selected race's tick takes the date line's `-strong` step.
  // 2026-11-23: 38 → 36. Cards1: Progress's Go deeper rows and Lifetime
  // line carry no icons, so their two footprints went.
  running: 36, // Calendar status icons now use the strong colour step.
  // 2026-09-27: 19 → 18. DS3's Home lift card lost its dumbbell tile:
  // the exercise drawing is the card's picture now.
  // 2026-09-27: 18 → 17. The same on the workout screen: the dumbbell
  // beside the exercise name gave way to its drawing.
  // 2026-09-27: 17 → 16. The finish screen's volume tile lost its
  // dumbbell: DS3 sets the three numbers plain, with no icons.
  // 2026-09-27: 16 → 17. Analytics' Go deeper tiles: the Lifting tile's
  // dumbbell ICON; its words are foreground.
  // 2026-09-27: 17 → 16. The Sessions ring's dumbbell went with the
  // summary's rings.
  // 2026-09-27: 16 → 15. The weekly recap's dumbbell icon, for the same
  // reason as its footprints: a coloured rule marks the number now.
  // 2026-09-27: 15 → 16. The brand mark before Home's date (BrandMark):
  // a solid hexagon, an ICON (3:1 non-text), in the literal brand purple.
  // 2026-10-01: 16 → 18. The Settings pass: the Programme row's icon on
  // the Settings list and the Lift plan row's on the Programme page, both
  // ICONS; their words are foreground.
  // 2026-10-04: 18 → 19. The first-visit guide's mark (GuideMark): the
  // same solid hexagon as Home's header mark, an ICON (3:1 non-text).
  // 2026-10-05: 19 → 18. The workout screen's "try X kg" chip went, and
  // its trend icon with it (Lift4).
  // 2026-10-08: 18 → 17. The Performance tab's "Lifting suggestions" card
  // went, and its dumbbell icon with it (Lift4 (3)).
  // 2026-11-11: 17 → 16. Settings → Programme went (Trim1 call 2), and
  // its Lift plan row's icon with it.
  // 2026-11-12: 16 → 15. The friends board's card went (Trim1 call
  // 3(a)), and its volume board's dumbbell icon with it.
  // 2026-11-18: 15 → 16. Home's day card's lift notes (TrainWk1 step 2):
  // a lift moved on, one skipped from the day, a rest before a race. One
  // dumbbell ICON for the three (3:1 non-text); their words are foreground
  // and muted.
  // 2026-11-21: 16 → 17. A circuit's feed post (Circ1): its rounds, a
  // text-2xl extrabold numeral where a lift's volume numeral stands, at
  // the large-text bar as that one is.
  // 17 → 16 with DS10 call 1: the lift plan's equipment icon is the
  // chrome's colour.
  // 2026-11-23: 16 → 14. Cards1: Progress's Go deeper rows and Lifetime
  // line carry no icons, so the dumbbell and the trophy went.
  // 2026-11-28: 14 → 13. A lift post leads with what was done (owner):
  // the volume numeral and a circuit's rounds numeral became one lead
  // figure, a text-4xl extrabold numeral (large text), and the volume
  // under the rows steps down to the text colour.
  lifting: 13, // Redesign consolidates onboarding option icons.
  // 2026-09-27: 4 → 5. Analytics' Go deeper tiles: the Food tile's apple
  // ICON; its words are foreground.
  // 2026-09-27: 5 → 4. The weekly recap's food icon, retired with its
  // other row icons for the coloured rule.
  // 2026-10-01: 4 → 6. The Settings pass: the Nutrition row's icon on the
  // Settings list and the Nutrition phase row's on the Programme page,
  // both ICONS; their words are foreground.
  // 6 → 2 with the light-mode pass: the orange identity is 2.6 to 2.8:1
  // on white, under the 3:1 a graphic needs, so the Settings row's and
  // the Go deeper tile's icons, and the food consistency card's two,
  // take `text-nutrition-strong`.
  // 2026-11-11: 2 → 1. Settings → Programme went (Trim1 call 2), and its
  // Nutrition phase row's icon with it.
  nutrition: 1,
  // 2026-12-07: 0 → 1. The sign-in error's mark on Save your plan's
  // photograph (AccountFormLead, `onDark`): an ICON on the stage, which
  // is near-black in both themes. Light's `destructive-strong` (#AB1C1C)
  // is about 2.7:1 there, under the 3:1 a graphic needs, and the
  // identity red clears it. The words beside it are the stage's white.
  destructive: 1,
  success: 0,
  warning: 0,
  // +7 (palette-class sweep, 2026-08-22): six Trophy/Star ICONS that were
  // raw text-amber-500/yellow-500 (PRCard, PRsTab, ExerciseHistory,
  // RunSummary pace-trend, SessionCompleteScreen, FoodSuggestionsDropdown
  // pantry star x2) — all icon fills, none text.
  // 2026-09-09: 11 → 10. The RunSummary pace-trend Trophy named just
  // above lost its `text-achievement` and now INHERITS the badge, which
  // moved to --achievement-strong when that badge was taken from 1.66:1
  // to 4.82:1. The icon was legitimate under this ratchet (3:1 non-text),
  // so this is a free gain rather than a fix — locked in per the rule
  // that a count may fall freely.
  // 2026-09-27: 10 → 11. The finish screen's New bests rows each end in
  // a gold Trophy ICON (3:1 non-text); the figure beside it, which is
  // text, takes `text-achievement-strong`.
  // 2026-11-03: 11 → 12. A post's moment of a best (Soc15) sits in a
  // gold-tinted tile whose only content is its ICON (3:1 non-text); the
  // moment's words beside it are foreground and muted text.
  achievement: 12, // Companion finish removes the decorative trophy.
};

/**
 * The inline spelling of the same thing, per expression, as of
 * 2026-09-18. `color: THEME.<identity>` in a style prop or a style
 * object — the form the class scan cannot see.
 *
 * The three DOMAIN identities and the brand. An earlier version of this
 * comment left `THEME.brand` out on the grounds that the brand purple
 * "has no AA text step at all", because `--primary-strong` is the
 * white-on-fill step (3.26:1 on the dark card). That was looking at the
 * wrong token: the brand IS the lifting purple — `index.css` defines
 * `--lifting` as "the literal brand purple", and CLAUDE.md says "purple
 * always = brand/lifting" — so brand text takes `--lifting-strong`, the
 * step Analytics already used for its purple prose. See BRAND below for
 * the class form and the measurements.
 */
const EXPECTED_INLINE_USES = {
  // 2026-09-19: 18 → 17 and 7 → 6. The weekly-layout summary's Run and
  // Lift numerals are 18px bold — under the 18.66px large-text line by
  // two thirds of a pixel — so they took the strong steps with the
  // brand-coloured Double beside them.
  // 2026-10-01: 17 → 15. The Social pass retired the feed's recap card
  // (its run figure) and the solo feed's share card.
  // 2026-10-12: 15 → 17. The live run screen took the run's coral for
  // water's teal (DESIGN_GUIDE §14): its 68px timer and the compact bar's
  // 22px bold distance, both large text, on a sheet that is dark in both
  // themes, where the coral measures about 5:1.
  // 2026-10-26: 17 → 16. The live run's 68px timer greys while the run is
  // paused, so its coral is one side of a choice and no longer counted.
  // 2026-11-10: 16 → 17. Together's race hero (Soc16) without a photo:
  // its 160px ghosted flag, an icon, as the Space hero's fallback draws.
  // 2026-11-12: 17 → 16. The "Streak ready" chip on People's rows went
  // with partner streaks (Trim1 call 3(b)), and its flame icon with it.
  // 2026-12-07: 16 → 15. SpacePostCard's Props flame unified on THEME.amberLight
  // to match ActivityCard's Props colour instead of running coral.
  "THEME.running": 15,
  // 2026-09-27: 6 → 5. The Sessions ring's stroke, retired with the
  // summary's rings (PeriodOverview).
  // 2026-10-01: 5 → 4. The same recap card's volume figure.
  // 2026-10-26: 4 → 3. The exercise picker's dumbbell fallback, which
  // moved into ExerciseThumb with the row's drawing.
  // 3 → 5 with DS10 call 1: Saved routines' bookmark and play icons are
  // a lift's, so they say THEME.lifting.
  "THEME.lifting": 5,
  // The brand, inline. Icon tints (notification glyphs, the ProModal
  // feature tiles, the Home tiles' arrows), legend and ring fills, and
  // TrajectoryCard's 3xl score. The text uses — Home's rest-day eyebrow,
  // "Connect Health" — moved to `text-lifting-strong` /
  // `hsl(var(--lifting-strong))`.
  // 41 → 40. The Performance Index chart's five-item band legend went
  // when the bands moved into the plot; its "Moderate" swatch was the
  // one brand fill among them.
  // 2026-09-23: 40 → 39. The weekly coach posts were retired, and their
  // sparkle tile with them.
  // 2026-09-27: 39 → 38. DS3's rest-day card tints its leaf with the
  // `text-lifting-strong` class instead of the inline brand colour.
  // 2026-10-01: 37 → 33. The Social pass: the feed's follow-progress
  // and empty-Following row icons, the profile's empty-state tile (now
  // the EmptyState primitive) and the solo feed's.
  // 2026-10-01: 33 → 32. The notifications sheet's empty state moved to
  // the EmptyState primitive too.
  // 32 → 33. The week pulse's streak flame, an icon, follows the streak
  // flame from amber to the brand purple.
  // 33 → 34. The notification tray's league result (Soc15 call 3): its
  // medal icon, in the brand purple Social's rewards wear.
  // 2026-11-12: 33 → 32. The friends board's card went (Trim1 call
  // 3(a)), and its sessions board's bolt icon with it.
  // 2026-11-14: 32 → 31. The steps tile left Home (App1 Q31), and its
  // arrow to the steps sheet with it.
  // 2026-11-15: 31 → 33. The notification tray's two Circle meet-up
  // glyphs (Run26 call 4), CalendarClock and CalendarX: icons, in the
  // brand purple the other Circle notices' glyphs wear. No text.
  // 2026-11-15: 33 → 34. The tray's meet-up reminder (Run27 call 10),
  // the same CalendarClock glyph in the same purple. An icon, no text.
  // 2026-11-15: 34 → 33. The training load card's Activity glyph went
  // with that chart (App1 Q16).
  // 33 → 1 with DS10: icon tints, the empty states, the invite card, Pro,
  // the notifications and the bests' empty state take THEME.chrome.text.
  // The one left is the streak's flame (WeekPulseView), its drawn colour.
  "THEME.brand": 1,
  // 2026-09-18: 21 → 19. Home's "Log food" action and the nudge note
  // above it were the two smallest-text uses and measured 2.77:1; both
  // moved to `text-nutrition-strong`. The rest are icons and fills.
  // 2026-09-20: 19 → 18. FoodProStrip (an icon tint on its camera tile)
  // was retired for the one-line FoodProHint, which paints no identity.
  // 2026-10-01: 18 → 17. The Programme page's read-only nutrition card
  // (its apple) went with the Settings pass; the phase is a row now.
  // 17 → 16 with the first-week pass: Home's welcome card (its Food tab
  // icon in the food orange) became the first-week card.
  // 16 → 15: the food search's "Log manually" (12px, 2.77:1 on the card)
  // took `text-nutrition-strong`.
  // 15 → 14: Home's first-meal eyebrow, 12px on the orange tint, took
  // `text-nutrition-strong` with the card's Log taking the fill step.
  // 14 → 11 with the light-mode pass: Analytics' food empty state and
  // day count, and Home's first-meal icon, took `text-nutrition-strong`.
  // 11 → 9 with Food11's composer: the send arrow took
  // `text-nutrition-strong` (the food orange was 2.35:1 on the light
  // field), and the pencil is no longer tinted while the field is
  // focused, since it gives its place to the text then.
  // DS10 held it at 9; 9 → 6 as ProModal retired its three tinted icon
  // boxes for TrialOffer's §14w ScanTile-beside-checks layout.
  "THEME.semantic.nutrition": 6,
} as const;

type InlineToken = keyof typeof EXPECTED_INLINE_USES;

function inlineUses(expr: string): string[] {
  const found: string[] = [];
  const pattern = new RegExp(
    `color:\\s*${expr.replace(/\./g, "\\.")}(?![\\w.])`,
    "g"
  );
  for (const file of sourceFiles()) {
    readFileSync(file, "utf8")
      .split("\n")
      .forEach((line, i) => {
        const hits = line.match(pattern);
        if (!hits) return;
        for (let n = 0; n < hits.length; n += 1) {
          found.push(
            `${file.replace(process.cwd() + "/", "")}:${i + 1}  ${line.trim()}`
          );
        }
      });
  }
  return found;
}

function sourceFiles(): string[] {
  return globSync("src/**/*.{ts,tsx}", { cwd: process.cwd() })
    .filter((f) => !f.includes("__tests__"))
    .map((f) => resolve(process.cwd(), f));
}

function bareUses(token: string): string[] {
  const found: string[] = [];
  const files = sourceFiles();
  // Guard the guard: a glob that silently matched nothing would make every
  // assertion below vacuous, which is the failure mode this file exists to
  // avoid repeating.
  expect(files.length).toBeGreaterThan(100);
  for (const file of files) {
    readFileSync(file, "utf8")
      .split("\n")
      .forEach((line, i) => {
        const hits = line.match(new RegExp(`text-${token}(?!-)\\b`, "g"));
        if (!hits) return;
        for (let n = 0; n < hits.length; n += 1) {
          found.push(
            `${file.replace(process.cwd() + "/", "")}:${i + 1}  ${line.trim()}`
          );
        }
      });
  }
  return found;
}

/**
 * The brand purple as a CLASS. `text-primary` is `--primary`, and as small
 * text it measured 3.83 / 3.62 / 3.25:1 on the light card, muted tile and
 * page, and 3.82 / 3.36 / 4.42:1 in dark — under 4.5:1 on every surface
 * in both themes. Forty-three small-text sites (links, "See more", chip
 * labels, the Login eyebrow, the day cell's number) moved to
 * `text-lifting-strong`, which clears 5.1:1 and up everywhere including a
 * 10% brand tint. What is left is icons — the Spinner's default glyph
 * among them — on the 3:1 non-text bar the identity clears
 * (`tokenContrast.test.ts` pins that), plus BadgeGrid's 30px extrabold
 * streak count, which is large text.
 *
 * `text-primary-strong` is NOT the redirect. It is the fill under white
 * text, and it measures 3.26:1 as text on the dark card.
 */
// 2026-09-27: 52 → 51. The Weekly Review entry was a card with a
// calendar icon; DS3 made it a text link on Home's "This week" heading.
// 2026-09-27: 51 → 49. Train's training-block rows lost their tinted icon
// tiles (a flag, a calendar), DS3's plain rows.
// 2026-09-27: 49 → 45. DS3's weekly recap as cards: the old page's
// weight scale, week-ahead calendar and why-you-train heart tiles went,
// and the retune sparkle takes the lifting text step.
// 2026-10-01: 45 → 44. The solo feed's share card dumbbell, retired.
// 2026-10-01: 44 → 43. The Settings pass: the exports' section icon and
// the Settings list's subscription crown went, and Account's sign-out
// section took one icon.
// 43 → 41 with the first-week pass: the welcome card's two tab icons
// (Train, Analytics) in text-primary went with it.
// 2026-10-06: 41 → 42. Home's strip for a store trial's last two days
// carries the same sparkle icon as the free-week strip beside it.
// 42 → 41: Together's Circle rows draw their icon in text-primary-strong,
// as the start-or-join card's does.
// 2026-11-03: 41 → 42. A post's streak, plan or first-session moment
// (Soc15) sits in a purple-tinted tile whose only content is its ICON;
// its words are foreground and muted text.
// 2026-11-04: 42 → 43. The signed-out invite line (Soc15) carries a
// person icon in brand purple, as the sign-in notice beside it carries its
// mail icon; its words are foreground and muted text.
// 43 → 44 with the drawn pull to refresh: PullToRefreshIndicator's
// arrow turns brand purple once a release would refresh. An ICON on the
// card chip, with no words.
// 2026-11-11: 44 → 43. Workout preferences went as a page (Trim1 call 7),
// and its timer icon with it; the Subscription card kept its crown.
const BRAND = { token: "primary", step: "lifting-strong" } as const;

describe("identity colour usage is pinned", () => {
  /* `text-primary` is the text colour, which clears AA everywhere, so it
     is not counted; primaryNeutral.test.ts keeps `--primary` neutral. */

  it.each(IDENTITY)("text-%s has the pinned number of bare uses", (token) => {
    const expected = EXPECTED_BARE_USES[token];
    const uses = bareUses(token);
    expect(
      uses.length,
      uses.length > expected
        ? `A new bare text-${token} appeared. If it is small text (under 24px, or under 18.66px bold) use text-${token}-strong instead — the identity is under 4.5:1 on a card. If it is an icon or a large numeral it is fine; raise the count.\n${uses.slice(expected).join("\n")}`
        : `Bare text-${token} dropped to ${uses.length} — lower the pinned count to lock the gain in.`
    ).toBe(expected);
  });

  it.each(Object.keys(EXPECTED_INLINE_USES) as InlineToken[])(
    "inline `color: %s` has the pinned number of uses",
    (expr) => {
      const expected = EXPECTED_INLINE_USES[expr];
      const uses = inlineUses(expr);
      expect(
        uses.length,
        uses.length > expected
          ? `A new inline \`color: ${expr}\` appeared. Same rule as the ` +
              `class form: an icon or a 24px+ numeral is fine (raise the ` +
              `count), small text needs the \`-strong\` step — as a class ` +
              `where one fits, or \`hsl(var(--<token>-strong))\` where the ` +
              `value has to stay inline.\n${uses.slice(expected).join("\n")}`
          : `Inline \`color: ${expr}\` dropped to ${uses.length} — lower ` +
              `the pinned count to lock the gain in.`
      ).toBe(expected);
    }
  );

  it("the inline scan is looking at something", () => {
    /* The class scan has `expect(files.length).toBeGreaterThan(100)` for
       this reason; the inline one needs its own, because a regex that
       matched nothing would make every count above pass at zero. */
    expect(inlineUses("THEME.running").length).toBeGreaterThan(0);
    expect(inlineUses("THEME.semantic.nutrition").length).toBeGreaterThan(0);
  });

  it("the -strong steps this redirects to actually exist", () => {
    /* A guard that points at a token nobody defined would fail people into
       a dead end, so the destination is asserted alongside the rule. */
    const css = readFileSync(resolve(process.cwd(), "src/index.css"), "utf8");
    for (const id of IDENTITY) {
      expect(css, `--${id}-strong is missing`).toMatch(
        new RegExp(`--${id}-strong:`)
      );
    }
    expect(css, `--${BRAND.step} is missing`).toMatch(
      new RegExp(`--${BRAND.step}:`)
    );
  });
});
