/**
 * Design-system invariants as tests, not vigilance (D15).
 *
 * CLAUDE.md names three invariants that "regress constantly and keep getting
 * swept up after the fact": (1) numeric displays use font-mono or font-figure + tabular-nums,
 * (2) every colour is a THEME/token (no hex), (3) interactive elements clear
 * 44px via the Button/IconButton/Toggle primitives.
 *
 * #2 (hex) is already LINT-enforced (eslint.config.js no-restricted-syntax).
 * #1 and #3 are NOT — they're caught only by per-PR eyeballing, which is exactly
 * how the week-strip mono bug slipped in. This test converts that vigilance into
 * a CI nudge.
 *
 * These are HEURISTICS, shipped as RATCHETS (the backlog's "warnings, not
 * errors, and tune" guidance): the current violation count is pinned as a
 * BASELINE, and the test fails only when a change pushes the count ABOVE it.
 * Existing violations are grandfathered (burn them down in D16's primitive
 * sweep); new ones are blocked. When you fix some and the count drops, lower the
 * baseline to lock in the win — the test prints the new floor when it notices
 * slack.
 *
 * Deliberately imperfect: a ratchet trades precision for zero false FAILURES on
 * existing code while still stopping regressions. Don't chase 100% precision.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve, relative } from "node:path";
import ts from "typescript";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../..");
const srcRoot = resolve(repoRoot, "src");

/** Every .tsx under src (components + pages + features), tests excluded.
 *  `pages/dev/*` is excluded too — those are internal dev-only tools (e.g. the
 *  font bake-off), not shipped product surface subject to the DS invariants. */
function tsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = resolve(dir, name);
    if (statSync(full).isDirectory()) {
      if (
        name === "node_modules" ||
        name === "__tests__" ||
        name === "test" ||
        name === "dev"
      )
        continue;
      out.push(...tsxFiles(full));
      continue;
    }
    if (name.endsWith(".tsx")) out.push(full);
  }
  return out;
}

const FILES = tsxFiles(srcRoot);

/** Collect every className UNIT in a file — each unit is the resolved class
 *  string for one element. Handles `className="…"`, `className='…'`, multi-line
 *  `className={`…`}`, AND `className={cn(…)}` / clsx / twMerge (the dominant
 *  pattern here — a per-element check would miss it, which is how the
 *  StreakFlame/RestTimer mono gaps hid). For a cn() call, all string-literal
 *  segments are concatenated into one unit so `font-mono` in one arg covers
 *  `tabular-nums` in another (no false positive). Inline `style` objects
 *  (`fontVariantNumeric: "tabular-nums"`) are deliberately NOT scanned — that's
 *  a different font mechanism where `font-mono` doesn't apply. */
function classNameChunks(src: string): string[] {
  const chunks: string[] = [];
  // className="..." and className='...'
  for (const m of src.matchAll(/className=("([^"]*)"|'([^']*)')/g)) {
    chunks.push(m[2] ?? m[3] ?? "");
  }
  // className={`...`} (template literal — capture the whole literal body)
  for (const m of src.matchAll(/className=\{`([\s\S]*?)`\}/g)) {
    chunks.push(m[1]);
  }
  // className={cn(...)} / clsx(...) / twMerge(...) — concat every string-literal
  // segment in the call body into one unit (non-greedy to the first `)}`).
  for (const m of src.matchAll(
    /className=\{(?:cn|clsx|twMerge)\(([\s\S]*?)\)\}/g
  )) {
    let combined = "";
    for (const s of m[1].matchAll(/[`"']([^`"']*)[`"']/g))
      combined += " " + s[1];
    chunks.push(combined);
  }
  return chunks;
}

/** Count occurrences of a per-file predicate across the whole tree, returning
 *  the total and the offending files (for an actionable message). */
function scan(predicate: (src: string, rel: string) => number): {
  total: number;
  byFile: Map<string, number>;
} {
  const byFile = new Map<string, number>();
  let total = 0;
  for (const file of FILES) {
    const rel = relative(repoRoot, file).replaceAll("\\", "/");
    const n = predicate(readFileSync(file, "utf8"), rel);
    if (n > 0) {
      byFile.set(rel, n);
      total += n;
    }
  }
  return { total, byFile };
}

/** Ratchet assertion: total must not exceed baseline; if it's safely BELOW,
 *  surface the new floor so the next PR can tighten it. */
function expectRatchet(
  label: string,
  total: number,
  baseline: number,
  byFile: Map<string, number>
) {
  const offenders = [...byFile.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([f, n]) => `${f} (${n})`)
    .join("\n  ");
  expect(
    total,
    `${label}: ${total} violations, baseline ${baseline}. A change ADDED ` +
      `violations. Route the new control/number through the primitive / add ` +
      `the missing class, or justify and bump the baseline.\n  ${offenders}`
  ).toBeLessThanOrEqual(baseline);
  if (total < baseline) {
    // Not a failure — a nudge. The win is real; lock it in.
    console.info(
      `[DS ratchet] ${label}: ${total} < baseline ${baseline} — lower the ` +
        `baseline to ${total} to lock in the fix.`
    );
  }
}

describe("D15 · DS invariant — touch-target primitive (44px floor)", () => {
  // Invariant #3 proxy: a `role="switch"` element IS a toggle and must be the
  // Toggle primitive (which supplies the 44px floor + focus ring + haptic). A
  // hand-rolled <button role="switch"> bypasses all three. The Toggle primitive
  // itself legitimately carries the role, so it's excluded.
  const SWITCH_BASELINE = 0; // fully burned down — every toggle is now the Toggle primitive. Floor is 0: any hand-rolled role=switch fails.
  it("hand-rolled role=switch toggles do not increase (use the Toggle primitive)", () => {
    const { total, byFile } = scan((src, rel) => {
      if (rel.endsWith("components/ui/Toggle.tsx")) return 0;
      return (src.match(/role=("switch"|'switch')/g) || []).length;
    });
    expectRatchet("hand-rolled role=switch", total, SWITCH_BASELINE, byFile);
  });

  it("the Toggle primitive itself clears the 44px floor (positive pin)", () => {
    const toggle = readFileSync(
      resolve(srcRoot, "components/ui/Toggle.tsx"),
      "utf8"
    );
    // The primitive must guarantee the touch target — a 44px affordance
    // somewhere in its markup (`size-11` / `size-[44px]` = 44px square, or a
    // min/fixed height; it is px since controls keep their size at larger
    // text).
    // This is what makes routing through it the fix for the ratchet above.
    expect(
      /size-11|size-\[44px\]|\bh-\[44px\]|min-h-\[44|h-11|h-12|h-14|min-h-11|min-h-12/.test(
        toggle
      )
    ).toBe(true);
  });

  it("the Button primitive's DEFAULT (md) size keeps the 44px floor", () => {
    // The shared Button is how the "every CTA clears 44px" invariant is actually
    // satisfied across the app. A regression that shrank the md default would
    // silently break every default CTA's touch target — pin it. (sm is
    // intentionally 36px for inline filters; not pinned here.)
    // The SIZE_CLASSES map was extracted from Button.tsx into buttonClasses.ts
    // (so non-button controls — e.g. nav <Link> CTAs — can share the canonical
    // look via buttonClasses()); the md floor now lives there.
    const buttonSource = readFileSync(
      resolve(srcRoot, "components/ui/buttonClasses.ts"),
      "utf8"
    );
    expect(buttonSource, "Button md size must keep min-h-[44px]").toMatch(
      /md:\s*"min-h-\[44px\]/
    );
  });

  it("the IconButton primitive's DEFAULT (md) size keeps the 44px floor", () => {
    // size-[44px] = 44px square (px, like Button and Toggle, so header chrome
    // and close buttons stay 44pt at larger text sizes). (sm is 36px.)
    const iconButton = readFileSync(
      resolve(srcRoot, "components/ui/IconButton.tsx"),
      "utf8"
    );
    expect(
      iconButton,
      "IconButton md size must keep size-[44px] (44px)"
    ).toMatch(/md:\s*"size-\[44px\]"/);
  });
});

describe("D15 · DS invariant — numbers take one of the two number tiers", () => {
  /* Two tiers (DESIGN_GUIDE §0 rule 3, §4). A number inside a line of
     text is `font-mono`: the text face, Barlow, at the weight of the words
     beside it. A figure that stands on its own at display size is
     `font-figure`: the same face since the everyday figures left Archivo,
     and the clocks and finishes after them.

     Neither class makes the digits equal widths (DESIGN_GUIDE §4). They
     both did, through one rule in `index.css`, and a number at rest had a
     gap either side of every 1. A number that moves or stands in a column
     asks for it with `tabular-nums`.

     A `tabular-nums` with neither class is still a number that has not
     said which tier it is, the week-strip bug's exact shape. */

  const css = readFileSync(resolve(repoRoot, "src/index.css"), "utf8");

  it("no stylesheet rule sets every number in equal widths", () => {
    for (const file of ["src/index.css", "src/styles/components.css"]) {
      const code = readFileSync(resolve(repoRoot, file), "utf8").replace(
        /\/\*[\s\S]*?\*\//g,
        ""
      );
      expect(code, file).not.toMatch(
        /\.font-(?:mono|figure)[^{}]*\{[^}]*(?:tabular-nums|tnum)/
      );
    }
  });

  /** The first family a `@theme` font token names. */
  function firstFamily(token: string): string {
    const m = new RegExp(`--font-${token}:\\s*"([^"]+)"`).exec(css);
    return m?.[1] ?? "";
  }

  it("words, inline numbers and figures share one face, Barlow", () => {
    expect(firstFamily("display")).toBe("Barlow");
    // `font-mono` means "an inline number", not a monospace face.
    expect(firstFamily("mono")).toBe(firstFamily("display"));
    // Everyday standalone KPI figures share Barlow for zero grotesque drift.
    expect(firstFamily("figure")).toBe(firstFamily("display"));
    // A unit or word inside a figure stays in Barlow via `font-sans`.
    expect(firstFamily("sans")).toBe(firstFamily("display"));
  });

  /* Sizes, by tier. A figure stands on its own at display size, so
     `font-figure` below text-lg is a ring's or a donut's centre, where
     the ring is the block; each one is named here. And `font-mono` at
     text-xl or larger is a figure left in the inline tier. */
  const SMALL = /^text-(?:xs|sm|base|caption|micro|small|body)$/;
  const LARGE = /^text-(?:xl|[2-9]xl|h1|h2|h3|display)$/;
  const SMALL_FIGURES = new Map([
    // The average day's calories inside Analytics' macro donut.
    ["src/components/analytics/MacroDistribution.tsx", 1],
  ]);
  // Empty: the last one, the run start card's dose, takes its heading's face.
  const LARGE_INLINE = new Map<string, number>();

  function tierOutliers(cls: "font-mono" | "font-figure", size: RegExp) {
    const found = new Map<string, number>();
    for (const file of FILES) {
      const rel = relative(repoRoot, file).replaceAll("\\", "/");
      for (const chunk of classNameChunks(readFileSync(file, "utf8"))) {
        const tokens = chunk.split(/\s+/);
        if (!tokens.includes(cls)) continue;
        // A chunk can carry a size per branch (`compact ? "text-xl" :
        // "text-2xl"`); it is an outlier only when every size it can
        // take is.
        const sizes = tokens.filter((t) =>
          /^text-(?:xs|sm|base|lg|xl|[2-9]xl|h1|h2|h3|display|caption|micro|small|body)$/.test(
            t
          )
        );
        if (sizes.length > 0 && sizes.every((t) => size.test(t)))
          found.set(rel, (found.get(rel) ?? 0) + 1);
      }
    }
    return found;
  }

  it("a figure below text-lg is one of the named ring centres", () => {
    expect(Object.fromEntries(tierOutliers("font-figure", SMALL))).toEqual(
      Object.fromEntries(SMALL_FIGURES)
    );
  });

  it("an inline number at text-xl or larger is one of the named heading lines", () => {
    expect(Object.fromEntries(tierOutliers("font-mono", LARGE))).toEqual(
      Object.fromEntries(LARGE_INLINE)
    );
  });

  // Invariant #1 proxy: `tabular-nums` is a NUMERIC-display utility — if a
  // className opts into tabular figures, it's rendering numbers, so it must
  // also say which tier it is.
  const MONO_BASELINE = 0; // Floor is 0: any tabular-nums without font-mono or font-figure fails.
  it("tabular-nums classes also carry font-mono or font-figure", () => {
    const { total, byFile } = scan((src) => {
      let n = 0;
      for (const cls of classNameChunks(src)) {
        if (
          cls.includes("tabular-nums") &&
          !/\bfont-(?:mono|figure)\b/.test(cls)
        )
          n += 1;
      }
      return n;
    });
    expectRatchet(
      "tabular-nums without font-mono or font-figure",
      total,
      MONO_BASELINE,
      byFile
    );
  });

  /* A unit inside a stand-alone figure is a word, so it steps back to the
     text face: `font-sans`, smaller, medium — the weight tile's "kg" and
     the water tile's "ml" (§4 Units). Without it the unit inherits
     Archivo from the figure ("0 m", "1.61 km" set whole in the figure
     face). Read per element whose className carries `font-figure`: inside
     it, a unit (a `*UnitLabel(…)` call, a `{unit}`/`{unitLabel}`/`{label}`
     expression, or a unit typed as text) has to sit in an element that
     carries `font-sans`. Screen-reader-only text is skipped. The share
     card is rasterised and keeps its own register. */
  it("a unit inside a font-figure figure is the text face (font-sans)", () => {
    const UNIT_EXPR =
      /\{\s*(?:unit|unitLabel|label)\s*\}|\b\w*[uU]nitLabel\(|`[^`]*\$\{[^}]*\}\s?(?:kg|lb|km|mi|kcal|ml|m|ft)\b/;
    const UNIT_TEXT = /(?<![\w$])(?:kg|lbs?|km|mi|kcal|ml|bpm|ft)(?![\w])/;
    const offenders: string[] = [];
    for (const file of FILES) {
      const rel = relative(repoRoot, file).replaceAll("\\", "/");
      if (rel === "src/components/share/ShareCardRenderer.tsx") continue;
      const src = readFileSync(file, "utf8");
      const open = /<(\w+)\b((?:[^>{]|\{[^}]*\})*)>/g;
      for (const m of src.matchAll(open)) {
        if (!/className=(?:"[^"]*|\{[^}]*)\bfont-figure\b/.test(m[2])) continue;
        if (m[2].trimEnd().endsWith("/")) continue;
        // The element's body, to its own closing tag.
        const tag = new RegExp(
          `<(/?)${m[1]}\\b((?:[^>{]|\\{[^}]*\\})*?)(/?)>`,
          "g"
        );
        tag.lastIndex = m.index + m[0].length;
        let depth = 1;
        let end = -1;
        for (let t = tag.exec(src); t; t = tag.exec(src)) {
          if (t[1]) depth--;
          else if (!t[3]) depth++;
          if (depth === 0) {
            end = t.index;
            break;
          }
        }
        if (end < 0) continue;
        let body = src.slice(m.index + m[0].length, end);
        // Drop what is already the text face, comments and reader-only text.
        body = body.replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
        for (let i = 0; i < 4; i++)
          body = body.replace(
            /<(\w+)\b[^>]*(?:font-sans|sr-only)[^>]*>[\s\S]*?<\/\1>/g,
            ""
          );
        const text = body.replace(/\{[^{}]*\}/g, "").replace(/<[^>]*>/g, "");
        if (UNIT_EXPR.test(body) || UNIT_TEXT.test(text)) {
          const line = src.slice(0, m.index).split("\n").length;
          offenders.push(`${rel}:${line}`);
        }
      }
    }
    expect(
      offenders,
      `A unit set in the figure face. Wrap it in ` +
        `<span className="font-sans text-sm font-medium">:\n  ` +
        offenders.join("\n  ")
    ).toEqual([]);
  });
});

/**
 * Surface-level drift ratchets (2026-09-05). Each of these is a convention
 * CLAUDE.md states and nothing enforced; each regressed silently in the
 * survey that produced the app-improvement prompt. Ratchets, not bans:
 * every one has legitimate instances (a pressable card IS a `<button>`, a
 * pill label IS `font-medium`, the wordmark h1 is deliberately not the page
 * title scale), so the assertion is only that a change does not ADD to the
 * count. Lower a baseline when you burn some down; raise one only with the
 * reason written beside the number.
 */
describe("DS ratchets — surface-level drift", () => {
  // Raw <button> elements. CTAs belong on the Button / IconButton
  // primitives (44px floor, focus ring, press feedback come with them);
  // pressable cards, rows, chips and day-cells are legitimately bare.
  // 291 → 292: the "Ended circles" fold under the Circles list (Soc16), a
  // full-width row that opens the list's ended rows.
  // 292 → 294: Food's meal chip and the rows of its menu (Food11 call 3).
  // 294 → 292: the chip and its menu went again (11 November 2026): the
  // field asks for no meal.
  // 292 → 293: Report segment, the one row of the segment page's ⋯ menu
  // (App Review 1.2, owner 18 Nov), a menu row like the profile's.
  // 293 → 292: locked in after prior Button-primitive migration freed one slot.
  // 292 → 293: Turn off at the end of the health-details agreement's
  // analytics line (owner, 23 November 2026), a link inside a sentence,
  // whose 44 px target is padding the line takes back (AnalyticsNotice).
  // 293 → 285: locked in after PRsTab, WorkoutDetail, ExerciseHistory and
  // prior Button/IconButton migrations removed eight hand-rolled <button>s.
  // 285 → 287: the workout screen with one set in hand (§14u, 5 December
  // 2026). Its set chips (3), its exercise segments (1), the rest ring's
  // time (1) and the 3-2-1's whole-screen tap (1) are chips and surfaces,
  // which stay bare; the set table's two ticks, the old rest timer's time
  // and one of the screen's own went, so the screen is two up.
  // 287 → 284: Upgrade's header Back/Close and Manage subscription moved
  // onto IconButton and Button.
  // 284 → 285: the programme editor's option cards (SettingsOptionCard)
  // were framer buttons that staggered in each time the editor opened; the
  // stagger went (7 December 2026) and they are the bare pressable cards
  // they were drawn as, counted here now instead of as motion buttons.
  // 285 → 281: locked in after PR #3833 migrated four remaining hand-rolled
  // controls onto primitives / cleaned up workout dock markup.
  // 281 → 273: migrated ExercisePicker close, Program header Done/overflow,
  // ProgrammeRunSection dismiss X (×3) and Edit run plan onto Button/IconButton.
  // 273 → 271: migrated PerformanceSection info trigger and remaining controls.
  // 271 → 254: migrated RunBottomSheet stop dialog (×6), FoodCameraModal
  // camera/blocked/failure controls (×8), RunSetupModal Back, LiftSessionView
  // Add exercise, and DayPeekCard Manage day onto Button/IconButton primitives.
  // 254 → 243: migrated RunDetail Back/Replay (×3), WorkoutSession plate
  // calculator and Remove set (×2), FoodDateBar prev/next (×2),
  // NutritionSection goal weight stepper (×2), and ShoesManager default/retire
  // actions (×2) onto Button/IconButton primitives.
  // 232 → 221: migrated RunSummary Done, Routine Back (×2), SettingsAvatar
  // Remove photo, and earlier session/progress/social controls onto Button.
  // 216 → 217: Food's "What fits the rest of today" row (18 December
  // 2026). The whole row is the control, a pressable card with a chevron
  // as Home's badge and recap rows are, and those stay bare.
  // 217 → 218: Home's "Runs from Apple Health" row (Run31, 18 December
  // 2026), the same pressable row with a chevron between the badge row
  // and the recap row; its ✕ is an IconButton.
  // 219: the workout's exercise drawing, a picture that opens how to do it
  // (December 2026); it took the place of an IconButton, so the count rose.
  // 218: the lowered run panel's Pause is a RunControlButton (December 2026).
  // 219: a question's answer is a row of icon, title and what it does
  // (`AnswerRows`, §14bc), which no Button holds.
  // 219 → 221: Home's line for the person, the whole row the control as the
  // badge and recap rows are, and "Go easier today", an underlined link in
  // the hero (§14be, 26 December 2026).
  // Adjust this week adds two controls: Adjust this week's two pickers (December 2026): how many runs fit,
  // whose row wraps, and what hurts, a two-line option card, the shape
  // `SegmentedControl` says it is not for.
  // 223 → 222: a Circle sheet's four plain rows are one `CircleSheetRow`.
  const RAW_BUTTON_BASELINE = 222;
  it("raw <button> elements do not increase (CTAs use the Button primitive)", () => {
    const { total, byFile } = scan(
      (src) => (src.match(/<button\b/g) ?? []).length
    );
    expectRatchet("raw <button>", total, RAW_BUTTON_BASELINE, byFile);
  });

  /* font-medium (500) is the small-text emphasis weight, and this pins the
     boundary rather than a count.

     It used to be a count ratchet on the theory that 500 was off-scale
     drift — a "slightly bold" reflex against a documented 800/700/600.
     Counting where it actually lands settled that: of 269 uses carrying a
     size, 113 are text-sm and 105 are text-xs, and ZERO are text-lg or
     above. A convention that consistent across ~96 components is the
     scale, not drift, so DESIGN_GUIDE §Typography now documents 500 and
     the count is no longer interesting.

     What IS interesting is the boundary the codebase has never crossed:
     500 at heading scale would be a real regression, because that is
     where 600/700/800 carry the hierarchy. It sits at zero, which makes
     it the rare invariant that can be asserted outright. */
  it("font-medium never appears at heading scale (text-lg and above)", () => {
    const offenders: string[] = [];
    /* Per className CHUNK, not per line: the dominant pattern here is
       `className={cn(...)}` spanning several lines, where the weight and
       the size sit in different arguments. A line-wise check would miss
       exactly those. */
    scan((src, rel) => {
      for (const chunk of classNameChunks(src)) {
        if (!/\bfont-medium\b/.test(chunk)) continue;
        const size = chunk.match(/\btext-(lg|xl|2xl|3xl|4xl|5xl)\b/);
        if (size) offenders.push(`${rel}  font-medium + text-${size[1]}`);
      }
      return 0;
    });
    expect(
      offenders,
      `font-medium at heading scale. 500 is the small-text emphasis ` +
        `weight (text-sm / text-xs); hierarchy at text-lg and above is ` +
        `carried by 600 / 700 / 800. See DESIGN_GUIDE.md §Typography.\n` +
        offenders.join("\n")
    ).toEqual([]);
  });

  // Ambient animation must respect prefers-reduced-motion: `motion-safe:`
  // is the Tailwind spelling of that promise. `animate-none` is a reset,
  // not an animation, and is excluded. Comments are stripped so JSDoc
  // history notes don't count as live classes.
  // Floor is 0: every animate-* class in code is now motion-safe:-guarded.
  const UNGUARDED_ANIMATION_BASELINE = 0;
  it("animate-* classes without a motion-safe: prefix do not increase", () => {
    const { total, byFile } = scan((src) => {
      const code = src
        .replace(/\/\*[\s\S]*?\*\//g, " ")
        .replace(/\/\/[^\n]*/g, " ");
      let n = 0;
      for (const m of code.matchAll(/(motion-safe:)?\banimate-([a-z0-9-]+)/g)) {
        if (!m[1] && m[2] !== "none") n++;
      }
      return n;
    });
    expectRatchet(
      "animate-* without motion-safe:",
      total,
      UNGUARDED_ANIMATION_BASELINE,
      byFile
    );
  });

  // The page-title scale is the H1 TOKEN (`text-h1`, 32px), not `text-xl`.
  //
  // This block previously defined on-scale as `text-xl font-extrabold` — i.e.
  // it pinned 20px, the H3 *card-title* tier, as the page-title standard, and
  // noted that moving page titles onto the real H1 was out of scope. That is
  // the definition under which a card title outranked the page title on the
  // same screen. The five route pages now render their h1 through
  // `PageShell` at `text-h1`; the remaining `text-xl` h1s (settings and
  // detail sub-pages) are grandfathered here and burn down as they adopt
  // the shell.
  //
  // One sanctioned exception to `text-h1`, pinned below rather than
  // counted here: the `PageShell` primitive itself, whose h1 takes its
  // class from a variable the regex cannot read. There used to be a
  // second, Home's brand WORDMARK (tracked uppercase); DS3 retired it for
  // a plain "Today" title with the date above it, so the primitive now
  // has no way off the token at all.
  // 20 since a shared post's and card's pages draw their one heading
  // through `SharedLanding` (owner's layout, 22 Nov 2026).
  // 20 → 8: migrated all 12 grandfathered text-lg / text-xl / text-2xl page
  // headings (Terms, Privacy, Support, Diagnostics, Moderation, ExerciseHistory,
  // MinVersionGate, AppErrorBoundary, RunTilePicker, RunLaunchCard) onto text-h1;
  // only bespoke display/hero/sr-only headings remain.
  const OFF_SCALE_H1_BASELINE = 8;
  const H1_PRIMITIVE = "src/components/ui/PageShell.tsx";
  // The website's own headline (troposfit.com, App1 Q52): a hero at the
  // website's scale, 36 px on a phone and 56 px at 1440, where the app's
  // 32 px page title reads as small print. Every website page draws its h1
  // through it, so it is one sanctioned file, as PageShell is.
  const WEBSITE_H1 = "src/website/blocks/SiteHeadline.tsx";
  it("<h1> elements off the H1 token do not increase", () => {
    const { total, byFile } = scan((src, rel) => {
      if (rel === H1_PRIMITIVE || rel === WEBSITE_H1) return 0;
      let n = 0;
      for (const m of src.matchAll(/<h1\b([^>]*)>/g)) {
        const attrs = m[1];
        const c =
          /className=(?:"([^"]*)"|\{`([^`]*)`\}|\{(?:cn|clsx|twMerge)\(([\s\S]*?)\)\})/.exec(
            attrs
          );
        const cls = c ? (c[1] ?? c[2] ?? c[3] ?? "") : "";
        if (!/\btext-h1\b/.test(cls)) n++;
      }
      return n;
    });
    expectRatchet("off-scale <h1>", total, OFF_SCALE_H1_BASELINE, byFile);
  });

  it("the PageShell primitive sizes its title at the H1 token (positive pin)", () => {
    // The exemption above is only safe because this holds.
    const shell = readFileSync(resolve(repoRoot, H1_PRIMITIVE), "utf8");
    expect(shell).toMatch(/text-h1 font-extrabold/);
    // And nothing takes the title off it: the tracked-uppercase brand
    // variant, the one way off the token, is gone (DS3). Checked on the
    // code alone, because the header comment still tells its history.
    const code = shell
      .replace(/\/\*[\s\S]*?\*\//g, " ")
      .replace(/\/\/[^\n]*/g, " ");
    expect(code).not.toMatch(/uppercase/);
    expect(code).not.toMatch(/\bbrand\b/);
  });

  it("every route page renders its title through PageShell, not a local <h1>", () => {
    for (const page of ["Home", "Program", "Food", "Social", "History"]) {
      const src = readFileSync(
        resolve(repoRoot, `src/pages/${page}.tsx`),
        "utf8"
      );
      expect(src, `${page}.tsx should import PageShell`).toMatch(
        /from "@\/components\/ui\/PageShell"/
      );
      expect(src, `${page}.tsx should not declare its own <h1>`).not.toMatch(
        /<h1\b/
      );
    }
  });

  /* Cards. The measurements behind the `Card` primitive: 96 surfaces on
     `rounded-2xl p-4`, 64 on `rounded-xl p-3`, and 37 `bg-card` surfaces on
     some other radius/padding pairing — `p-3.5`, `rounded-lg p-4`,
     `rounded-2xl p-3`, `p-5`, `p-6`. A card on its own pairing is the
     "thrown together" the owner could feel and not name. The primitive
     decides the pairing; this counts the hand-rolled `bg-card` surfaces
     that carry BOTH a radius and a padding and are on neither pairing.
     Surfaces the primitive renders carry no `bg-card` literal, so
     migrating one lowers the count. (The 37 was a plain-string grep; this
     scanner also reads cn() and template chunks and found 45, of which the
     first migration batch — the Home CTA trio, the macro and lifetime
     tiles, the usual-meal card, the two flat programme cards — took 13.)
     Grandfathered: the settings option rows, the run-setup rows, the
     modals and the empty states — they adopt the primitive as they are
     touched. */
  const CARD_PAIRINGS = new Set(["rounded-2xl p-4", "rounded-xl p-3"]);
  const OFF_PAIRING_CARD_BASELINE = 0;
  const CARD_PRIMITIVE = "src/components/ui/cardClasses.ts";
  it("hand-rolled bg-card surfaces off the two card pairings do not increase", () => {
    const { total, byFile } = scan((src) => {
      let n = 0;
      for (const chunk of classNameChunks(src)) {
        if (!/\bbg-card\b/.test(chunk)) continue;
        const radius = /\brounded-(?:md|lg|xl|2xl|3xl)\b/.exec(chunk)?.[0];
        const padding = /\bp-\d+(?:\.\d+)?\b/.exec(chunk)?.[0];
        if (!radius || !padding) continue;
        if (!CARD_PAIRINGS.has(`${radius} ${padding}`)) n++;
      }
      return n;
    });
    expectRatchet(
      "bg-card off the two pairings",
      total,
      OFF_PAIRING_CARD_BASELINE,
      byFile
    );
  });

  it("the Card primitive carries exactly the two pairings (positive pin)", () => {
    // The ratchet above only means something if the thing surfaces migrate
    // TO is on the pairings. `cardClasses.ts` is a .ts file, outside the
    // .tsx scan, so it is read directly.
    const src = readFileSync(resolve(repoRoot, CARD_PRIMITIVE), "utf8");
    expect(src).toMatch(/hero: \{ radius: "rounded-2xl", padding: "p-4" \}/);
    expect(src).toMatch(/compact: \{ radius: "rounded-xl", padding: "p-3" \}/);
    expect(src).toMatch(/card: "bg-card card-shadow"/);
  });

  /* A screen's hero and its other cards (DESIGN_GUIDE §14s). From 24 to
     29 November 2026 every card but a screen's one hero was a flat plane.
     The owner then called the flattening a mistake ("I think they looked
     better before they got flattened"), so every card is raised again,
     the hero and the rest alike: the secondary token, `--ds-shadow-flat`,
     is `var(--ds-shadow-card)` (litEdges.test.ts holds that). The split
     stays in the code as a seam, so how the cards that are not a hero
     look stays one line in tokens.css if the call moves again: a hero
     asks for `card-shadow` (the `card` tone), and every other card asks
     for the secondary token, `tone="flat"` on `Card`, `tone: "flat"` in
     `cardClasses()`, or `surface-flat` on a card drawn by hand. This
     counts what asks for `card-shadow` outside the surfaces named below,
     each a screen's hero or a dock that floats over the page:

     - a `Card` with no `tone` or the `card` tone;
     - a `cardClasses()` call with no `tone` or the `card` tone;
     - a hand-written class string with `card-shadow` and no variant in
       front of it. `dark:card-shadow` is a card whose light look is its
       own, and a `rounded-full` control (a round Back button) is a
       button, not a card: neither counts.

     A tone held in a variable is not followed: the count trades that for
     reading every file the same way. The website (`src/website`) is
     outside the app and keeps its own design doc
     (`docs/website/design.md`), so it is not scanned.

     At the start of the flat sweep (28 November 2026) the app had 130
     cards asking for `card-shadow`, 120 of them outside the heroes; the
     sweep's two PRs moved those onto the secondary token, and the floor
     is 0. A new hero is a screen's one primary card, named below with
     the screen it leads. */
  const RAISED_CARDS: Record<string, { uses: number; why: string }> = {
    "src/components/analytics/PerformanceSection.tsx": {
      uses: 2,
      why: "Progress: the Performance card (§14r), and its slot before a first score",
    },
    "src/components/LoadingSkeleton.tsx": {
      uses: 1,
      why: "Progress: the Performance card's own skeleton",
    },
    "src/pages/League.tsx": {
      uses: 1,
      why: "League: your standing; before you have one the badges stand on the flat page (§14ar)",
    },
    "src/features/spaces/RaceHero.tsx": {
      uses: 1,
      why: "Together: your race's hero",
    },
    "src/pages/PublicPost.tsx": {
      uses: 1,
      why: "A shared post's page: the session's route",
    },
    "src/components/share/SharedLanding.tsx": {
      uses: 1,
      why: "A shared card's page: the card",
    },
    "src/components/share/ShareCardSheet.tsx": {
      uses: 1,
      why: "Share: the card being shared",
    },
    "src/components/program/SessionCommandCard.tsx": {
      uses: 1,
      why: "Train's Lift and Run tabs and the Plan page: the next session",
    },
    "src/components/WorkoutSession.tsx": {
      uses: 1,
      why: "A workout: the current exercise's set table. The rest is a row of the screen's foot, not a card (§14ab)",
    },
    "src/components/workout/NewBestMoment.tsx": {
      uses: 1,
      why: "A workout: the new best's dock, glass floating over the page (§14o)",
    },
    "src/pages/Segment.tsx": {
      uses: 1,
      why: "A segment: your best time, the page's one large figure",
    },
  };
  const RAISED_CARD_BASELINE = 0;
  const CARD_PRIMITIVE_TSX = "src/components/ui/Card.tsx";

  function raisedCardUses(src: string, rel: string): number {
    // The primitive itself passes its caller's tone on.
    if (rel.startsWith("src/website/") || rel === CARD_PRIMITIVE_TSX) return 0;
    // Everything counted below names one of these. Parsing the hundreds of
    // files that name none took the scan past its time limit on a busy
    // machine.
    if (!/card-shadow|cardClasses|\/ui\/Card"/.test(src)) return 0;
    const file = ts.createSourceFile(
      rel,
      src,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX
    );
    const importsCard = /from "[^"]*\/ui\/Card"/.test(src);
    /** No tone is the default, `card`; an expression is raised when it
     *  can give "card". */
    const raisedTone = (tone: ts.Node | undefined): boolean => {
      if (!tone) return true;
      let raised = false;
      const look = (node: ts.Node) => {
        if (
          (ts.isStringLiteral(node) ||
            ts.isNoSubstitutionTemplateLiteral(node)) &&
          node.text === "card"
        )
          raised = true;
        ts.forEachChild(node, look);
      };
      look(tone);
      return raised;
    };
    let n = 0;
    const visit = (node: ts.Node) => {
      if (
        importsCard &&
        (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
        node.tagName.getText(file) === "Card"
      ) {
        const tone = node.attributes.properties.find(
          (p): p is ts.JsxAttribute =>
            ts.isJsxAttribute(p) && p.name.getText(file) === "tone"
        );
        if (!tone || raisedTone(tone.initializer)) n++;
      } else if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === "cardClasses"
      ) {
        const options = node.arguments[0];
        const tone =
          options && ts.isObjectLiteralExpression(options)
            ? options.properties.find(
                (p) =>
                  (ts.isPropertyAssignment(p) ||
                    ts.isShorthandPropertyAssignment(p)) &&
                  p.name.getText(file) === "tone"
              )
            : undefined;
        // `{ tone }` passes a variable on, which is not followed.
        if (
          !tone ||
          (ts.isPropertyAssignment(tone) && raisedTone(tone.initializer))
        )
          n++;
      } else if (
        ts.isStringLiteral(node) ||
        ts.isNoSubstitutionTemplateLiteral(node) ||
        ts.isTemplateHead(node) ||
        ts.isTemplateMiddle(node) ||
        ts.isTemplateTail(node)
      ) {
        const tokens = node.text.split(/\s+/);
        if (tokens.includes("card-shadow") && !tokens.includes("rounded-full"))
          n++;
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
    return n;
  }

  it("cards outside the named heroes ask for the secondary token, not card-shadow", () => {
    const { total, byFile } = scan((src, rel) =>
      Math.max(0, raisedCardUses(src, rel) - (RAISED_CARDS[rel]?.uses ?? 0))
    );
    expectRatchet(
      "card-shadow outside the heroes",
      total,
      RAISED_CARD_BASELINE,
      byFile
    );
  });

  it("each named hero still asks for card-shadow, once per state named (positive pin)", () => {
    // A hero that moved or took the secondary token leaves a stale entry
    // that would let another card in that file ask for card-shadow
    // unseen: the list is kept exact.
    for (const [rel, { uses }] of Object.entries(RAISED_CARDS)) {
      const src = readFileSync(resolve(repoRoot, rel), "utf8");
      expect(raisedCardUses(src, rel), rel).toBe(uses);
    }
  });

  it("counts the three ways a card asks for card-shadow (positive pin)", () => {
    const sample = [
      'import { Card } from "@/components/ui/Card";',
      'const a = <Card className="p-4" />;',
      'const b = <Card tone="card" />;',
      'const c = <Card tone="flat" />;',
      'const d = cardClasses({ size: "compact" });',
      'const e = cardClasses({ tone: "flat" });',
      'const f = <div className="rounded-2xl bg-card card-shadow" />;',
      'const g = <div className="rounded-2xl bg-card dark:card-shadow" />;',
      'const h = <button className="rounded-full bg-card card-shadow" />;',
      'const i = <div className="rounded-xl bg-card surface-flat" />;',
    ].join("\n");
    expect(raisedCardUses(sample, "src/sample.tsx")).toBe(4);
    expect(raisedCardUses(sample, "src/website/sample.tsx")).toBe(0);
  });

  /* `shadow-card` is a trap, documented in index.css: Tailwind parses it
     as shadow-COLOUR=card with no size, so it renders nothing. Three cards
     that meant to float were flat because of it. The utility is
     `card-shadow`. Floor is 0: any new `shadow-card` in a class string
     fails. (`--ds-shadow-card` in a style object is the token, not the
     trap, and is not matched.) */
  const SHADOW_TRAP_BASELINE = 0;
  it("the shadow-card trap class does not appear (use card-shadow)", () => {
    const { total, byFile } = scan((src) => {
      let n = 0;
      for (const chunk of classNameChunks(src))
        n += (chunk.match(/\bshadow-card\b/g) ?? []).length;
      return n;
    });
    expectRatchet("shadow-card trap", total, SHADOW_TRAP_BASELINE, byFile);
  });

  // `ring-ring` is undefined in Tropos's theme tokens — paired with
  // `focus-visible:outline-none`, it silently removes keyboard focus
  // indicators. Use `ring-primary` instead.
  const UNDEFINED_RING_BASELINE = 0;
  it("the undefined ring-ring class does not appear (use ring-primary)", () => {
    const { total, byFile } = scan((src) => {
      let n = 0;
      for (const chunk of classNameChunks(src))
        n += (chunk.match(/\bring-ring\b/g) ?? []).length;
      return n;
    });
    expectRatchet(
      "undefined ring-ring",
      total,
      UNDEFINED_RING_BASELINE,
      byFile
    );
  });

  /* The light design pass's bans (24 December 2026, DESIGN_DECISIONS §14ao).
     Each was swept to nothing before it was turned on, so the floor is 0
     and the message says what to use. The marketing site draws its own
     page, so it is outside them. */
  const APP_FILES = FILES.filter(
    (file) => !relative(srcRoot, file).startsWith("website")
  );
  const offenders = (find: (src: string) => string[]) =>
    APP_FILES.flatMap((file) =>
      find(readFileSync(file, "utf8")).map(
        (hit) => `${relative(repoRoot, file)}: ${hit}`
      )
    );

  it("a run is RunIcon, a share is Share and the way back is BackButton", () => {
    /* Footprints meant a run, a walk and a shoe; Share2 is Android's
       share; an arrow and a chevron both went back. */
    const BANNED = ["Footprints", "Share2", "ArrowLeft"];
    expect(
      offenders((src) => {
        const lucide = [
          ...src.matchAll(/import\s*\{([^}]*)\}\s*from\s*"lucide-react"/g),
        ]
          .map((m) => m[1])
          .join(",");
        const names = lucide
          .split(",")
          .map((n) => n.trim().split(/\s+as\s+/)[0]);
        return BANNED.filter((name) => names.includes(name));
      })
    ).toEqual([]);
  });

  it("the flame is the streak's, and props are a raised hand", () => {
    /* The flame meant both, so a post with props looked like a streak
       (owner, 24 December 2026). `StreakIcon` and `StreakFlame` draw it;
       no component draws lucide's (the streak badges
       name it in `badges.ts`). */
    expect(
      offenders((src) =>
        [
          ...src.matchAll(/import\s*\{([^}]*)\}\s*from\s*"lucide-react"/g),
        ].flatMap((m) =>
          m[1]
            .split(",")
            .map((n) => n.trim().split(/\s+as\s+/)[0])
            .filter((n) => n === "Flame")
        )
      )
    ).toEqual([]);
  });

  it("text-lg does not appear (17 is text-base, 20 is text-h3) but in a workout's two set fields and Nutrition's two burn figures", () => {
    /* Weight and reps, and the calculator's BMR and TDEE, keep the 18 px
       they had: the owner chose both screens' earlier layout and sizes on
       25 December 2026 (DESIGN_DECISIONS §14au, §14av). */
    expect(
      offenders((src) =>
        classNameChunks(src)
          .filter((chunk) => /(^|[\s:])text-lg\b/.test(chunk))
          .map(() => "text-lg")
      ).sort()
    ).toEqual([
      ...Array<string>(2).fill("src/components/WorkoutSession.tsx: text-lg"),
      ...Array<string>(2).fill(
        "src/components/settings/NutritionSection.tsx: text-lg"
      ),
    ]);
  });

  it("the earlier text sizes are on the four screens the owner kept, and on no other", () => {
    /* `compact-type` (index.css): a fifth screen at its sizes would be a
       second type scale (DESIGN_GUIDE §5, 25 December 2026). */
    expect(
      offenders((src) => (/\bcompact-type\b/.test(src) ? ["compact-type"] : []))
        .map((line) => line.split(": ")[0])
        .sort()
    ).toEqual([
      "src/components/ProModal.tsx",
      "src/components/WorkoutSession.tsx",
      "src/components/settings/SettingsSection.tsx",
      "src/components/social/views/CommunityView.tsx",
      "src/pages/TrialOffer.tsx",
      "src/pages/Upgrade.tsx",
    ]);
    /* `SettingsSection`'s own switch for them is Nutrition's alone. */
    expect(
      offenders((src) =>
        /<SettingsSection\b[^>]*?\bcompact\b/.test(src) ? ["compact"] : []
      )
    ).toEqual(["src/pages/settings/SettingsNutrition.tsx: compact"]);
  });

  it("text-lg is in one shared class string: the weekly challenge's name", () => {
    /* The owner wanted Together's card back at its earlier size and layout
       (25 December 2026, DESIGN_DECISIONS §14as). Class strings kept in a
       `.ts` file are outside the scan above. */
    const shared = readdirSync(srcRoot, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".ts") && !file.includes("__tests__"))
      .filter((file) =>
        /["'`\s]text-lg["'`\s]/.test(
          readFileSync(resolve(srcRoot, file), "utf8")
        )
      );
    expect(shared).toEqual(["features/challenges/challengeBoxes.ts"]);
  });

  it("a heading size carries its own tracking and line height", () => {
    /* `--text-*--letter-spacing` and `--line-height` in index.css. A
       tighter one beside the name made two headings of one size. */
    expect(
      offenders((src) =>
        classNameChunks(src).filter((chunk) => {
          const tokens = chunk.split(/\s+/);
          return (
            tokens.some((t) =>
              /^text-(h1|h2|h3|hero|display|xl|2xl|3xl|4xl|5xl)$/.test(t)
            ) &&
            tokens.some((t) => t === "tracking-tight" || t === "leading-tight")
          );
        })
      )
    ).toEqual([]);
  });

  it("a picked option is optionTile, never a primary wash with a primary edge", () => {
    /* A leaderboard's own row (`border-primary/25`) is a highlight, not a
       choice, and stays. */
    expect(
      offenders((src) =>
        classNameChunks(src).filter((chunk) => {
          const tokens = chunk.split(/\s+/);
          return (
            tokens.includes("bg-primary/10") &&
            tokens.includes("border-primary")
          );
        })
      )
    ).toEqual([]);
  });

  /* The selected grey is the same in both themes, so its words are too. In
     the page's own ink a race route and a run's presets read 4.2:1 in light
     mode, under the 4.5 floor (31 December 2026). Each string is read by
     itself: a `cn()` call holds the unselected state's ink as well. */
  it("words on the selected grey take its own ink, never the page's", () => {
    expect(
      offenders((src) =>
        [...src.matchAll(/"([^"\n]*\bbg-segment-selected\b[^"\n]*)"/g)]
          .map((m) => m[1])
          .filter((words) => words.split(/\s+/).includes("text-foreground"))
      )
    ).toEqual([]);
  });

  /* No screen sets capitals with letter-spacing. A table's column headers
     were the one place (the workout's "SET  PREVIOUS  KG  REPS"), until the
     owner read that table as another app's (DESIGN_DECISIONS §14af). The
     brand name is title case beside the mark (DS8). Every heading, label,
     caption, eyebrow, pill and control caption is in sentence case.
     An exact list, not a ratchet: a new site is a design decision, and it
     goes into the guide and this list together. Counted: any string
     literal carrying `uppercase` and a wide `tracking-*` utility (so a
     class constant outside `className=` is seen too), and any inline
     `textTransform: "uppercase"`. The share card is rasterised and keeps
     its own register; `pages/dev/*` is outside the scan as usual. */
  const LABEL_PRIMITIVE = "src/components/ui/SectionLabel.tsx";
  const CAPS_REGISTER: Record<string, number> = {};
  const CAPS_EXEMPT = new Set(["src/components/share/ShareCardRenderer.tsx"]);
  it("no screen sets capitals with letter-spacing", () => {
    const caps = (lit: string) =>
      /\buppercase\b/.test(lit) &&
      /\btracking-(?:wide|wider|widest|\[[^\]]+\])/.test(lit);
    const { byFile } = scan((raw, rel) => {
      if (CAPS_EXEMPT.has(rel)) return 0;
      // Comments name the register too; only code counts.
      const src = raw.replace(/\/\*[\s\S]*?\*\//g, (c) =>
        c.replace(/[^\n]/g, " ")
      );
      let n = 0;
      for (const line of src.split("\n")) {
        for (const m of line.matchAll(/(["'`])([^"'`]*)\1/g))
          if (caps(m[2])) n++;
      }
      // A className template that spans lines, which the line scan misses.
      for (const m of src.matchAll(/className=\{`([^`]*\n[^`]*)`\}/g))
        if (caps(m[1])) n++;
      n += (src.match(/textTransform:\s*["']uppercase["']/g) ?? []).length;
      return n;
    });
    expect(Object.fromEntries(byFile)).toEqual(CAPS_REGISTER);
  });

  it("SectionLabel's caption tier is sentence case, and the section tier stays 12px (positive pin)", () => {
    // DS3 (2026-09-27) kept capitals for table column headers, and since
    // the workout's table went to sentence case nothing has them. A caption
    // inside a card is written the way it is said, so the tier carries no
    // `uppercase` and no letter-spacing. The section tier is the Food
    // page's small group label (pinned below to the two Food surfaces that
    // use it), sentence case since the Food pass; both stay on the 12px
    // micro step.
    const src = readFileSync(resolve(repoRoot, LABEL_PRIMITIVE), "utf8");
    expect(src).toMatch(/caption: "text-xs font-medium text-muted-foreground"/);
    expect(src).toMatch(/section: "text-xs font-semibold text-foreground"/);
    expect(src).not.toMatch(/text-caption/);
  });

  /* The capital-letter group label is retired (DS3). A group of cards or
     rows opens with a `SectionHeading` — a real heading, 20px on a page,
     16px in a sheet, card or form. `tier="section"`, sentence case since
     the Food pass, stays on two Food surfaces: the Food page keeps its
     current look (DS3's Food carve-out, which the owner reaffirmed on
     2026-09-28). Nothing else may pick it up. */
  const SECTION_TIER_ALLOWED = new Set([
    "src/components/food/HeroDrillDownSheet.tsx",
    "src/components/food/FoodSuggestionsDropdown.tsx",
  ]);
  it("the section-tier label appears only on the two Food surfaces", () => {
    const { byFile } = scan(
      (src) => (src.match(/tier="section"/g) ?? []).length
    );
    const outside = [...byFile.keys()].filter(
      (f) => !SECTION_TIER_ALLOWED.has(f)
    );
    expect(
      outside,
      `tier="section" outside the Food carve-out — head the group with ` +
        `<SectionHeading> (size "compact" in a sheet, card or form):\n  ` +
        outside.join("\n  ")
    ).toEqual([]);
  });

  /* Inline banners. `Banner` and `SustainedOfflineBanner` each carried
     their own geometry (rounded-xl p-3 gap-3 with a 16px icon beside
     rounded-lg px-3 py-2 gap-2 with a 14px icon and a self-margin), and
     the offline one kept an always-rendered live-region wrapper that sat
     in the page rhythm as an empty first child. One primitive now: the
     offline notice renders through Banner's neutral variant, and Banner's
     base geometry is the compact-card pairing. */
  const BANNER_PRIMITIVE = "src/components/ui/Banner.tsx";
  const OFFLINE_BANNER = "src/components/ui/SustainedOfflineBanner.tsx";
  it("the offline notice renders through the Banner primitive, with no permanent wrapper (positive pin)", () => {
    const src = readFileSync(resolve(repoRoot, OFFLINE_BANNER), "utf8");
    expect(src).toMatch(/<Banner\b/);
    // The attribute, not the word — the header comment names what went.
    expect(src).not.toMatch(/aria-live=/);
    for (const chunk of classNameChunks(src))
      expect(chunk).not.toMatch(/\b(?:rounded-lg|py-2|mt-2)\b/);
  });

  it("Banner's base geometry is the compact-card pairing (positive pin)", () => {
    const src = readFileSync(resolve(repoRoot, BANNER_PRIMITIVE), "utf8");
    // A grid since the large-text pass: the action can take the whole
    // banner when the icon gives way. Same gap, padding and radius.
    expect(src).toMatch(
      /"@container relative grid gap-x-3 rounded-xl p-3 text-xs"/
    );
  });

  /* Stack rhythm. Three steps: space-y-2 within a group, space-y-3 for a
     break inside a card, space-y-4 between page sections (PageShell's).
     Measured before this pin, Home grouped its cards at space-y-2.5 while
     Analytics separated its sections at space-y-8 — the same role at 10px
     and 32px — and 60 half-step stacks (0.5 / 1.5 / 2.5) sat across the
     tree. The five route pages and the shell are pinned to the scale
     outright; the rest of the tree is ratcheted. */
  // 56 → 33 → 12 → 0: fully burned down — every vertical stack is now on
  // whole-step spacing. Floor is 0: any half-step space-y-* fails.
  const HALF_STEP_STACK_BASELINE = 0;
  it("half-step vertical stacks (space-y-0.5 / 1.5 / 2.5) do not increase", () => {
    const { total, byFile } = scan((src) => {
      let n = 0;
      for (const chunk of classNameChunks(src))
        n += (chunk.match(/\bspace-y-(?:0\.5|1\.5|2\.5)\b/g) ?? []).length;
      return n;
    });
    expectRatchet("half-step space-y", total, HALF_STEP_STACK_BASELINE, byFile);
  });

  it("the route pages and PageShell stack only on space-y-1 / 2 / 3 / 4 (positive pin)", () => {
    // 1 is the text rhythm inside a single card (a caption under its
    // figure); 2 / 3 / 4 are the three layout steps. Nothing else.
    const ON_SCALE = new Set(["1", "2", "3", "4"]);
    for (const rel of [
      "src/pages/Home.tsx",
      "src/pages/Program.tsx",
      "src/pages/Food.tsx",
      "src/pages/Social.tsx",
      "src/pages/History.tsx",
      "src/components/ui/PageShell.tsx",
    ]) {
      const src = readFileSync(resolve(repoRoot, rel), "utf8");
      const off: string[] = [];
      for (const chunk of classNameChunks(src))
        for (const m of chunk.matchAll(/\bspace-y-([0-9.]+)\b/g))
          if (!ON_SCALE.has(m[1])) off.push(m[0]);
      expect(off, `${rel} stacks off the scale: ${off.join(", ")}`).toEqual([]);
    }
  });

  /* A section heading carries no margin of its own — its group's stack
     places it. A heading that brings `mt-6 mb-2` to a container that
     already spaces its children is how one page ends up with 56px between
     sections while another gets 16. Fully burned down — every section
     heading now takes placement from its parent stack. Floor is 0.
     Counted across `SectionHeading` and the legacy section-tier
     label, so neither picks the habit up. Multi-line openers included. */
  const SECTION_LABEL_MARGIN_BASELINE = 0;
  it("section headings with their own vertical margin do not increase", () => {
    const { total, byFile } = scan((src) => {
      let n = 0;
      for (const m of src.matchAll(
        /<(SectionHeading|SectionLabel)\b([^>]*)>/g
      )) {
        const attrs = m[2];
        if (m[1] === "SectionLabel" && !/tier="section"/.test(attrs)) continue;
        const c = /className="([^"]*)"/.exec(attrs);
        if (c && /\bm[tb]-[0-9.]+\b/.test(c[1])) n++;
      }
      return n;
    });
    expectRatchet(
      "section heading self-margin",
      total,
      SECTION_LABEL_MARGIN_BASELINE,
      byFile
    );
  });

  // Arbitrary pixel sizes (`text-[10px]`, `text-[15px]`) sit off the
  // documented scale — 11px is text-caption (tracked labels only), then
  // 12 / 14 / 16 and up. The cohesion pass (batch 3, 2026-09-05) burned the
  // product surfaces to zero; a new one has to be argued for here.
  const OFF_SCALE_TEXT_BASELINE = 0;
  it("arbitrary text-[Npx] sizes do not increase (use the documented scale)", () => {
    const { total, byFile } = scan(
      (src) => (src.match(/\btext-\[\d+(?:\.\d+)?px\]/g) ?? []).length
    );
    expectRatchet("text-[Npx]", total, OFF_SCALE_TEXT_BASELINE, byFile);
  });

  // Elevation shadows come from tokens (`card-shadow`, `surface-flat`,
  // `chip-edge`, `track-cut`, or `shadow-[var(--ds-shadow-*)]`). Arbitrary
  // shadow-[...] is reserved strictly for non-elevation geometry (camera
  // viewfinder cutout masks, map/pace dot halos, and tab underline indicators).
  const ARB_SHADOW_EXEMPT_FILES = new Set([
    "components/FoodCameraModal.tsx", // viewfinder cutout mask (0_0_0_9999px)
    "components/paywall/ScanDemo.tsx", // demo viewfinder cutout mask
    "components/run/PaceZoneBar.tsx", // pace marker dot ring halo
    "components/ui/SegmentedControl.tsx", // inset tab underline indicator
  ]);
  it("arbitrary shadow-[...] values stay on --ds-shadow-* tokens", () => {
    const offenders: string[] = [];
    for (const file of FILES) {
      const rel = relative(srcRoot, file);
      if (ARB_SHADOW_EXEMPT_FILES.has(rel)) continue;
      const src = readFileSync(file, "utf8");
      for (const m of src.matchAll(/\bshadow-\[([^\]]+)\]/g)) {
        if (/^var\(--ds-shadow-/.test(m[1])) continue;
        const line = src.slice(0, m.index).split("\n").length;
        offenders.push(`${rel}:${line} (${m[0]})`);
      }
    }
    expect(offenders).toEqual([]);
  });

  // The stylesheets under src/styles are outside Tailwind's layers, so a
  // `position` in one beats an element's own `fixed` or `absolute` whatever
  // the order. `.liquid-glass-pill` said `relative`, and the pull-to-refresh
  // chip that wears it stood in the page's flow: 56px of nothing under the
  // header of all five tabs, from #3860 to 21 December 2026.
  it("no shared class overrides the position of an element that floats", () => {
    const css = ["components.css", "animations.css", "tokens.css"]
      .map((f) => readFileSync(resolve(srcRoot, "styles", f), "utf8"))
      .join("\n")
      .replace(/\/\*[\s\S]*?\*\//g, "");
    const positioned = new Map<string, string>();
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const position = /(?:^|;)\s*position:\s*(\w+)/.exec(m[2])?.[1];
      if (!position) continue;
      for (const selector of m[1].split(",")) {
        const only = /^\s*\.([\w-]+)\s*$/.exec(selector)?.[1];
        if (only) positioned.set(only, position);
      }
    }
    const offenders: string[] = [];
    for (const file of FILES) {
      const src = readFileSync(file, "utf8");
      for (const m of src.matchAll(/"([^"\n]*)"/g)) {
        const classes = m[1].split(/\s+/);
        const own = classes.find((c) => /^(?:fixed|absolute|sticky)$/.test(c));
        if (!own) continue;
        for (const c of classes) {
          const from = positioned.get(c);
          if (from && from !== own)
            offenders.push(
              `${relative(srcRoot, file)}: ${own} loses to .${c} (${from})`
            );
        }
      }
    }
    expect(positioned.size).toBeGreaterThan(0);
    expect(offenders).toEqual([]);
  });

  // Corner radii stay on the Tailwind scale (rounded-2xl cards/sheets,
  // rounded-xl controls/tiles, rounded-lg dense insets, rounded-full pills).
  // Arbitrary rounded-[...] is limited to documented geometric exceptions.
  const ARB_ROUNDED_EXEMPT_FILES = new Set([
    "components/paywall/ScanDemo.tsx", // iPhone hardware bezel mockup (60–72px)
    "components/ui/SegmentedControl.tsx", // concentric with the 16px track: 14px inside 2px, 12px inside 4px
    "components/analytics/ProgressDayOne.tsx", // concentric mini-card tile (10px)
  ]);
  it("arbitrary rounded-[...] values stay on the Tailwind radius scale", () => {
    const offenders: string[] = [];
    for (const file of FILES) {
      const rel = relative(srcRoot, file);
      if (rel.startsWith("website/") || ARB_ROUNDED_EXEMPT_FILES.has(rel))
        continue;
      const src = readFileSync(file, "utf8");
      for (const m of src.matchAll(/\brounded-\[([^\]]+)\]/g)) {
        const val = m[1];
        // Tiny chart/calendar bar tips (2–3px) and inherit.
        if (/^(?:2|2\.5|3)px$|^inherit$/.test(val)) continue;
        const line = src.slice(0, m.index).split("\n").length;
        offenders.push(`${rel}:${line} (${m[0]})`);
      }
    }
    expect(offenders).toEqual([]);
  });

  // Inline `style={{ borderRadius / boxShadow }}` must not become a backdoor
  // around the Tailwind radius and shadow scale guards above. Token values
  // (`var(--ds-shadow-*)`), `"none"`, Framer Motion transforms, and the
  // documented non-elevation geometry sites below are permitted; any new
  // off-scale inline radius or shadow fails here.
  const INLINE_RADIUS_SHADOW_EXEMPT_FILES = new Set([
    "components/Avatar.tsx", // ring border halo around circular avatar
    "components/FoodCameraModal.tsx", // live scan laser glow
    "components/SortableExerciseRow.tsx", // drag-ghost elevation & grip dots
    "components/food/FoodComposerCard.tsx", // focus ring halo on multi-control box
    "components/food/MacroColumn.tsx", // inset bar shadow
    "components/food/ScanGrow.tsx", // animated Framer Motion borderRadius transform
    "components/paywall/ScanDemo.tsx", // demo scan laser glow
    "components/program/ProgrammeWeekSelector.tsx", // sport glow transition
    "components/run/PlaceDisc.tsx", // podium rank inset ring
    "components/run/RunBottomSheet.tsx", // dark map stage sheet elevation & bar tips
    "components/share/ShareCardRenderer.tsx", // rasterised share-card canvas layout
    "components/social/LeaderboardRow.tsx", // podium rank inset ring
    "components/workout/AnniversaryReveal.tsx", // medal aura glow
    "features/challenges/ChallengeCard.tsx", // challenge tier inset ring
    "features/challenges/ChallengeFinaleCard.tsx", // challenge tier inset ring
    "pages/Run.tsx", // pace zone micro bar tip (3px)
  ]);
  it("inline style borderRadius and boxShadow values stay on tokens or documented geometry exceptions", () => {
    const offenders: string[] = [];
    for (const file of FILES) {
      const rel = relative(srcRoot, file);
      if (
        rel.startsWith("website/") ||
        INLINE_RADIUS_SHADOW_EXEMPT_FILES.has(rel)
      )
        continue;
      const raw = readFileSync(file, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
        .replace(
          /(^|[^:\\])\/\/[^\n]*/g,
          (m, lead: string) => lead + " ".repeat(m.length - lead.length)
        );
      for (const m of raw.matchAll(
        /\b(borderRadius|boxShadow)\s*:\s*([^,}\n]+)/g
      )) {
        const val = m[2].trim();
        if (/^["']none["']$/.test(val) || /var\(--ds-shadow-/.test(val))
          continue;
        const line = raw.slice(0, m.index).split("\n").length;
        offenders.push(`${rel}:${line} (${m[1]}: ${val})`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe("type tiers", () => {
  /* Line breaks (§4): headings balance, running text avoids a lone last
     word. One base rule rather than a class at each of several hundred
     sites; a `text-wrap` utility on an element still overrides it. */
  it("headings balance and running text wraps pretty (positive pin)", () => {
    const css = readFileSync(resolve(srcRoot, "index.css"), "utf8");
    expect(css).toMatch(
      /@layer base\s*\{\s*h1,\s*h2,\s*h3,\s*h4\s*\{\s*text-wrap:\s*balance;\s*\}\s*p,\s*li,[^{]*\{\s*text-wrap:\s*pretty;/
    );
  });

  /* `text-caption` (11px) is the floor for dense numerals and units
     (DESIGN_GUIDE §10). A unit with none of `font-mono`, `font-figure` or `tabular-nums`
     is counted as words; words belong on `text-micro` (12px) or above.
     The count holds the remaining word uses and may only fall. */
  const CAPTION_WORDS_BASELINE = 0;
  it("text-caption on words does not increase (words sit on text-micro)", () => {
    const { total, byFile } = scan((src) => {
      let n = 0;
      for (const chunk of classNameChunks(src)) {
        if (
          /\btext-caption\b/.test(chunk) &&
          !/\b(?:font-mono|font-figure|tabular-nums)\b/.test(chunk)
        )
          n++;
      }
      return n;
    });
    expectRatchet(
      "text-caption on words",
      total,
      CAPTION_WORDS_BASELINE,
      byFile
    );
  });

  /* "Never mix 700 and 800 in the same visual tier" (§4 weight rules). A
     tier is a size step plus its register: numerals (`font-mono`, `font-figure` or
     `tabular-nums`) are hero figures and words are headings, so the two
     registers are separate tiers. Every tier listed here carries one
     weight; a tier joins the list once it is aligned. */
  const SINGLE_WEIGHT_TIERS = [
    "text-display num",
    "text-3xl num",
    "text-hero word",
    "text-h1 word",
    "text-h2 word",
    "text-h2 num",
    "text-h3 word",
    "text-lg word",
  ];
  it("a pinned type tier uses one weight, never 700 beside 800", () => {
    const seen = new Map<string, Map<string, string[]>>();
    for (const file of FILES) {
      const rel = relative(repoRoot, file).replaceAll("\\", "/");
      for (const chunk of classNameChunks(readFileSync(file, "utf8"))) {
        const tokens = chunk.split(/\s+/);
        const weights = tokens.filter(
          (t) => t === "font-bold" || t === "font-extrabold"
        );
        if (weights.length !== 1) continue;
        const size = tokens.find((t) =>
          /^text-(?:lg|xl|2xl|3xl|h1|h2|h3|hero|display)$/.test(t)
        );
        if (!size) continue;
        const register = tokens.some(
          (t) =>
            t === "font-mono" || t === "font-figure" || t === "tabular-nums"
        )
          ? "num"
          : "word";
        const tier = `${size} ${register}`;
        const byWeight = seen.get(tier) ?? new Map<string, string[]>();
        byWeight.set(weights[0], [...(byWeight.get(weights[0]) ?? []), rel]);
        seen.set(tier, byWeight);
      }
    }
    const mixed = SINGLE_WEIGHT_TIERS.filter(
      (tier) => (seen.get(tier)?.size ?? 0) > 1
    ).map(
      (tier) =>
        `${tier}: ` +
        [...seen.get(tier)!.entries()]
          .map(([w, files]) => `${w} ×${files.length} (${files.join(", ")})`)
          .join(" | ")
    );
    expect(mixed, mixed.join("\n")).toEqual([]);
  });
});

/* Form controls on one field. A text input, a select and a textarea are
   the same kind of box to the person filling them in, and `.ds-input`
   (src/styles/components.css) is that box: radius, its resting edge and
   fill (tokens.css), the inset and a floor above 44px. Selects render through the
   `Select` primitive, which puts a native <select> on that field (so iOS
   keeps its picker) and owns the tapped-select focus fix. The floor is 0
   for selects. A textarea is on the field, or is the text inside a field
   that holds other controls too and draws the primitive's box as a layer
   (a named list); typed inputs off the field are a named list as well.
   Each entry has its reason, and the lists only shrink. */
describe("form controls share the field primitive", () => {
  const SELECT_PRIMITIVE = "src/components/ui/Select.tsx";

  /** Source with comments blanked, so prose that names `<select>` or
   *  `<input type=file>` is not counted. A `//` after a colon or a quote
   *  is a URL in a string, not a comment. */
  const code = (src: string) =>
    src
      .replace(/\/\*[\s\S]*?\*\//g, " ")
      .replace(/(^|[^:"'`\\])\/\/[^\n]*/gm, "$1");

  /** A JSX opening tag from `<` to its `>`, skipping a `>` inside braces
   *  (an arrow function in an onChange) or inside a string. */
  function openingTag(src: string, start: number): string {
    let depth = 0;
    let quote: string | null = null;
    for (let i = start; i < src.length; i++) {
      const c = src[i];
      if (quote) {
        if (c === quote) quote = null;
        continue;
      }
      if (c === '"' || c === "'" || c === "`") quote = c;
      else if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) return src.slice(start, i + 1);
    }
    return src.slice(start);
  }

  /** Whether a tag's class carries `.ds-input`: a literal, a cn() call,
   *  or a module constant (`className={INPUT_CLASS}`) read from the file. */
  function onField(tag: string, src: string): boolean {
    if (/\bds-input\b/.test(tag)) return true;
    const ident = /className=\{([A-Z_a-z]\w*)\}/.exec(tag)?.[1];
    if (!ident) return false;
    const decl = new RegExp(`const ${ident}\\s*=\\s*["'\`]([^"'\`]*)`).exec(
      src
    );
    return !!decl && /\bds-input\b/.test(decl[1]);
  }

  const lineOf = (src: string, index: number) =>
    src.slice(0, index).split("\n").length;

  it("a <select> renders only inside the Select primitive", () => {
    const offenders: string[] = [];
    scan((src, rel) => {
      if (rel === SELECT_PRIMITIVE) return 0;
      const body = code(src);
      for (const m of body.matchAll(/<select\b/g))
        offenders.push(`${rel}:${lineOf(body, m.index!)}`);
      return 0;
    });
    expect(
      offenders,
      `Raw <select> outside the primitive. Render it through <Select> ` +
        `(src/components/ui/Select.tsx): the field, the chevron and the ` +
        `tapped-select focus fix come with it.\n  ` +
        offenders.join("\n  ")
    ).toEqual([]);
  });

  /* The text boxes that share the field with other controls. Such a box
     draws no edge or fill of its own: the field is `.ds-input-box`, the
     primitive's box as a layer under everything the field holds
     (src/styles/components.css keeps its values with `.ds-input`'s). The
     counts are exact and each has its reason, as for the typed inputs
     below, and a file is only excused while it draws that layer. */
  const TEXTAREAS_IN_A_FIELD_BOX: Record<
    string,
    { count: number; why: string }
  > = {
    "src/components/food/FoodComposerCard.tsx": {
      count: 1,
      why: "Food's composer: one field holding the pencil, the text and the camera (Food11 call 3)",
    },
  };

  it("every <textarea> is on .ds-input, or inside the field's box where a field holds more than text", () => {
    const offenders: string[] = [];
    const inABox = new Map<string, number>();
    scan((src, rel) => {
      const body = code(src);
      for (const m of body.matchAll(/<textarea\b/g)) {
        const tag = openingTag(body, m.index!);
        if (onField(tag, body)) continue;
        if (rel in TEXTAREAS_IN_A_FIELD_BOX && /\bds-input-box\b/.test(body))
          inABox.set(rel, (inABox.get(rel) ?? 0) + 1);
        else offenders.push(`${rel}:${lineOf(body, m.index!)}`);
      }
      return 0;
    });
    expect(
      offenders,
      `A <textarea> off the field primitive. Give it \`ds-input\` and ` +
        `keep only its own type size, rows and resize.\n  ` +
        offenders.join("\n  ")
    ).toEqual([]);
    expect(
      Object.fromEntries(inABox),
      `Text boxes inside a \`.ds-input-box\` field, by file. When one ` +
        `moves onto \`ds-input\`, take it off TEXTAREAS_IN_A_FIELD_BOX.`
    ).toEqual(
      Object.fromEntries(
        Object.entries(TEXTAREAS_IN_A_FIELD_BOX).map(([f, e]) => [f, e.count])
      )
    );
  });

  it("the field's box is the field primitive's (positive pin)", () => {
    // The exception above is only safe while `.ds-input-box` is the same
    // box as `.ds-input`: its radius, edge, fill and shadow.
    const css = readFileSync(
      resolve(repoRoot, "src/styles/components.css"),
      "utf8"
    );
    const rule = (selector: RegExp) => {
      const at = css.search(selector);
      expect(at, `no rule for ${selector}`).toBeGreaterThan(-1);
      return css.slice(at, css.indexOf("}", at));
    };
    const field = rule(
      /^input\.ds-input,\ntextarea\.ds-input,\nselect\.ds-input \{/m
    );
    const box = rule(/^\.ds-input-box \{/m);
    for (const property of [
      "border-radius",
      "border",
      "background",
      "box-shadow",
    ]) {
      const value = (block: string) =>
        new RegExp(`^\\s*${property}:\\s*([^;]+);`, "m").exec(block)?.[1];
      expect(value(box), `.ds-input-box has no ${property}`).toBeDefined();
      expect(value(box), property).toBe(value(field));
    }
  });

  /* The typed inputs that are deliberately their own control. The counts
     are exact, so an exception that moves onto the field comes off the
     list rather than lingering with a stale reason, and nothing new goes
     on without its reason written beside it. */
  const INPUTS_OFF_FIELD: Record<string, { count: number; why: string }> = {
    "src/components/WorkoutSession.tsx": {
      count: 1,
      why: "the set row's reps: a compact 44px cell on FIELD_EDGE",
    },
    "src/components/food/BarcodeNumberEntry.tsx": {
      count: 1,
      why: "the camera's dark stage, as the run screen's: white on translucent black",
    },
    "src/components/food/EditServingsSheet.tsx": {
      count: 1,
      why: "the entry's name, drawn as the sheet's heading until it is tapped",
    },
    "src/components/food/FoodDateBar.tsx": {
      count: 1,
      why: "an sr-only date input that the visible day button opens",
    },
    "src/components/program/ExercisePicker.tsx": {
      count: 1,
      why: "a search bar: filled, borderless, with its magnifier",
    },
    "src/components/run/TreadmillMode.tsx": {
      count: 1,
      why: "the run screen's dark stage, white on translucent white",
    },
    "src/components/workout/SetWeightInput.tsx": {
      count: 1,
      why: "the set row's weight, the same compact cell as its reps",
    },
  };
  const NOT_TYPED = /\btype="(checkbox|radio|range|hidden|file|color)"/;

  it("typed inputs off .ds-input are only the named exceptions", () => {
    const { byFile } = scan((src) => {
      const body = code(src);
      let n = 0;
      for (const m of body.matchAll(/<input\b/g)) {
        const tag = openingTag(body, m.index!);
        if (NOT_TYPED.test(tag)) continue;
        if (!onField(tag, body)) n++;
      }
      return n;
    });
    const sorted = (entries: [string, number][]) =>
      Object.fromEntries(entries.sort(([a], [b]) => a.localeCompare(b)));
    expect(
      sorted([...byFile.entries()]),
      `Typed inputs off the field primitive, by file. Put a new field on ` +
        `\`ds-input\`; when an exception moves onto it, take it off ` +
        `INPUTS_OFF_FIELD.`
    ).toEqual(
      sorted(Object.entries(INPUTS_OFF_FIELD).map(([f, e]) => [f, e.count]))
    );
  });

  it("the Select primitive is a native select on the field, with its chevron (positive pin)", () => {
    // The guards above are only a fix if what they send people to is the
    // field and keeps the platform's picker.
    const body = code(
      readFileSync(resolve(repoRoot, SELECT_PRIMITIVE), "utf8")
    );
    // The field, and the plate a filter wears beside a search (SelectPlate).
    expect(body.match(/<select\b/g)?.length).toBe(2);
    expect(body).toMatch(/"peer ds-input appearance-none/);
    expect(body).toMatch(/<ChevronDown\b/);
    expect(body).toMatch(/pointerFocus && "ds-input-pointer-focus"/);
  });

  it(".ds-input clears the 44px floor and hides the number spinners (positive pin)", () => {
    const css = readFileSync(
      resolve(repoRoot, "src/styles/components.css"),
      "utf8"
    ).replace(/\/\*[\s\S]*?\*\//g, "");
    const box = /select\.ds-input\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    // 3rem is 48px at the default root size, and grows with the text.
    expect(box).toMatch(/min-height:\s*3rem/);
    expect(css).toMatch(
      /input\.ds-input\[type="number"\]\s*\{[^}]*appearance:\s*textfield/
    );
    expect(css).toMatch(
      /input\.ds-input\[type="number"\]::-webkit-inner-spin-button/
    );
  });
});

/* An action takes its domain's colour wherever it appears (DESIGN_GUIDE
   §14i). The colour says what the button does, not which page it sits on:
   logging food is the food orange on Home, Analytics and the run summary as
   much as on Food; starting a run is coral; starting a lift is purple.

   It is a scan of the source, not a render, because the drift it stops is
   a call site written with the default variant on a page whose own colour
   is something else. Food10 made every Log on Food orange while the
   manual logger, the search result's serving sheet and the portion sheet
   kept logging in purple, and the run summary's "Log recovery food" was a
   bare grey button. The control is found by its label: a literal label
   that logs food (or a bare "Log" in a food file), starts a run or starts
   a lift. A label built at run time is not seen, which is why the test
   also names the controls it must find. */
describe("an action takes its domain's colour wherever it appears", () => {
  type Hue = "food" | "running" | "lifting" | "neutral" | "other";
  interface Control {
    file: string;
    line: number;
    label: string;
    hue: Hue;
    /** The control spans its row (`w-full` or `fullWidth`). */
    fullWidth: boolean;
  }

  /* DS4 (owner, 7 November 2026; DESIGN_GUIDE §14i): a screen's one
     full-width filled button is neutral, white on dark and ink on light,
     whatever its domain. Filled in a domain colour it was the largest
     patch of colour on Home, where the largest colour is the person's
     data. Named, so a neutral domain action anywhere else still fails;
     the domain keeps its colour on these screens' smaller controls (the
     compact card's Start, "Log food"). "Log a meal" is the hero's one
     button for a new person whose first day is a rest day, on the same
     photograph as Start (§14ac). */
  const NEUTRAL_MAIN_ACTIONS = new Set([
    "src/components/home/LiftCTACard.tsx Start workout",
    "src/components/home/RunCTACard.tsx Start run",
    "src/components/home/FirstMealCard.tsx Log a meal",
  ]);
  function neutralMain(c: Control): boolean {
    return (
      c.hue === "neutral" &&
      c.fullWidth &&
      NEUTRAL_MAIN_ACTIONS.has(`${c.file} ${c.label}`)
    );
  }

  /** Comments blanked to spaces, so offsets and line numbers still hold
   *  and an apostrophe in a comment cannot open a string. `://` is kept,
   *  so a URL in copy is not cut short. */
  function blankComments(src: string): string {
    const blank = (m: string) => m.replace(/[^\n]/g, " ");
    return src
      .replace(/\/\*[\s\S]*?\*\//g, blank)
      .replace(
        /(^|[^:\\])\/\/[^\n]*/g,
        (m, lead: string) => lead + blank(m.slice(lead.length))
      );
  }

  /** Where an opening tag ends: the first `>` outside braces and strings. */
  function openTagEnd(src: string, from: number): number {
    let depth = 0;
    let quote: string | null = null;
    for (let i = from; i < src.length; i++) {
      const c = src[i];
      if (quote) {
        if (c === quote && src[i - 1] !== "\\") quote = null;
        continue;
      }
      if (c === '"' || c === "'" || c === "`") quote = c;
      else if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) return i;
    }
    return -1;
  }

  /** The `{…}` expressions of a run of JSX children, outermost only. */
  function expressions(text: string): string[] {
    const out: string[] = [];
    let depth = 0;
    let start = -1;
    for (let i = 0; i < text.length; i++) {
      if (text[i] === "{") {
        if (depth === 0) start = i + 1;
        depth++;
      } else if (text[i] === "}" && depth > 0) {
        depth--;
        if (depth === 0) out.push(text.slice(start, i));
      }
    }
    return out;
  }

  /** What the control says: its aria-label or ctaLabel, its plain text,
   *  and the string literals its children choose between. */
  function labelsOf(open: string, body: string): string[] {
    const out: string[] = [];
    for (const m of open.matchAll(
      /\b(?:aria-label|ctaLabel)=(?:"([^"]*)"|\{`([^`$]*))/g
    ))
      out.push(m[1] ?? m[2] ?? "");
    const children = body.replace(/<[^>]*>/g, " ");
    const exprs = expressions(children);
    let plain = children;
    for (const e of exprs) plain = plain.replace(`{${e}}`, " ");
    out.push(plain);
    for (const e of exprs)
      for (const m of e.matchAll(/"([^"]+)"|'([^']+)'|`([^`$]+)/g))
        out.push(m[1] ?? m[2] ?? m[3] ?? "");
    return out.map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);
  }

  /** The hue the control paints: its variant, else a fill class, else the
   *  primitive's default (`primary`). */
  function hueOf(tag: string, open: string): Hue {
    const variant = /\bvariant(?:=\{?\s*|:\s*)["']([a-z-]+)["']/.exec(
      open
    )?.[1];
    if (variant)
      return variant.startsWith("nutrition")
        ? "food"
        : variant.startsWith("sport")
          ? "running"
          : variant === "primary" || variant === "lifting-tinted"
            ? "lifting"
            : variant === "neutral"
              ? "neutral"
              : "other";
    if (
      /\b(bg|text)-nutrition(-fill|-strong|\/)|THEME\.semantic\.nutrition/.test(
        open
      )
    )
      return "food";
    if (/\b(bg|text)-running(-fill|-strong|\/)|THEME\.running\b/.test(open))
      return "running";
    if (/\bbg-(lifting-fill|primary-strong)\b/.test(open)) return "lifting";
    if (tag === "Button" || /\bbuttonClasses\(/.test(open)) return "lifting";
    return "other";
  }

  const FOOD_FILE =
    /^src\/(components\/(food|nutrition)\/|pages\/Food\.tsx$|components\/(FoodAnalyzer|ManualFoodLogger|FoodCameraModal)\.tsx$)/;

  /** The domain an action label belongs to, if it names one. A Pro
   *  offer is the brand's, whatever it promises to log. A bare "Log" is
   *  read only on the Button primitive in a food file: on a raw button it
   *  is the hint inside a pressable row, which keeps the row's look. */
  function domainOf(label: string, file: string, tag: string): Hue | null {
    if (/\bPro\b/.test(label)) return null;
    if (/^Log\b.*\b(food|meals?|portion)\b|^Log to\b/i.test(label))
      return "food";
    if (label === "Log" && tag === "Button" && FOOD_FILE.test(file))
      return "food";
    if (/^Start (a )?run$/i.test(label)) return "running";
    if (/^Start (lift|workout)$/i.test(label)) return "lifting";
    return null;
  }

  function domainControls(): (Control & { domain: Hue })[] {
    const found: (Control & { domain: Hue })[] = [];
    for (const full of FILES) {
      const file = relative(repoRoot, full).replaceAll("\\", "/");
      const src = blankComments(readFileSync(full, "utf8"));
      for (const m of src.matchAll(
        /<(Button|button|Link|SectionEmptyCTA)(?=[\s>/])/g
      )) {
        const tag = m[1];
        const end = openTagEnd(src, m.index + 1);
        if (end < 0) continue;
        const open = src.slice(m.index, end + 1);
        const close = src.indexOf(`</${tag}>`, end);
        const body =
          src[end - 1] === "/" || close < 0 ? "" : src.slice(end + 1, close);
        const line = src.slice(0, m.index).split("\n").length;
        for (const label of labelsOf(open, body)) {
          const domain = domainOf(label, file, tag);
          if (!domain) continue;
          found.push({
            file,
            line,
            label,
            hue: hueOf(tag, open),
            fullWidth: /\bw-full\b|\bfullWidth\b/.test(open),
            domain,
          });
          break;
        }
      }
    }
    return found;
  }

  it("finds the food logs it knows of (positive pin)", () => {
    const food = domainControls()
      .filter((c) => c.domain === "food")
      .map((c) => `${c.file} ${c.label}`);
    for (const known of [
      "src/pages/History.tsx Log meal",
      "src/components/home/TodayEnergy.tsx Log food",
      "src/components/nutrition/ServingSizeDrawer.tsx Log food",
      "src/components/ManualFoodLogger.tsx Log meal",
      "src/components/food/QuickMealPortionSheet.tsx Log this portion",
      "src/components/FoodAnalyzer.tsx Log to",
      "src/components/workout/RecoveryFoodButton.tsx Log recovery food",
      "src/pages/Food.tsx Log",
    ])
      expect(food, `the scan no longer finds ${known}`).toContain(known);
  });

  it("finds the run and lift starts it knows of (positive pin)", () => {
    const starts = domainControls()
      .filter((c) => c.domain !== "food")
      .map((c) => `${c.file} ${c.label}`);
    for (const known of [
      "src/pages/History.tsx Start run",
      "src/pages/History.tsx Start lift",
      "src/components/home/RunCTACard.tsx Start run",
      "src/components/home/LiftCTACard.tsx Start workout",
    ])
      expect(starts, `the scan no longer finds ${known}`).toContain(known);
  });

  it("every one of them wears its domain's colour", () => {
    const wrong = domainControls()
      .filter((c) => c.hue !== c.domain && !neutralMain(c))
      .map(
        (c) =>
          `${c.file}:${c.line} "${c.label}" is ${c.hue}, should be ${c.domain}`
      );
    expect(
      wrong,
      `An action takes its domain's colour on every page (DESIGN_GUIDE ` +
        `§14i): logging food is \`nutrition\` / \`nutrition-tinted\`, a ` +
        `run is \`sport\` / \`sport-tinted\`, a lift is \`primary\`, and ` +
        `a screen's one full-width filled button is \`neutral\` only ` +
        `where NEUTRAL_MAIN_ACTIONS names it.\n` +
        wrong.join("\n")
    ).toEqual([]);
  });

  it("Home's hero starts its session on the neutral full-width button (positive pin)", () => {
    const controls = domainControls();
    for (const known of NEUTRAL_MAIN_ACTIONS) {
      expect(
        controls.some(
          (c) => `${c.file} ${c.label}` === known && neutralMain(c)
        ),
        `${known} is no longer the neutral full-width button`
      ).toBe(true);
    }
  });

  it("logging food keeps its colour beside a neutral main action (positive pin)", () => {
    // The rule moved the screen's one full-width button off the domain
    // colours, not the domain's other actions: Home's "Log food" is orange.
    const log = domainControls().filter(
      (c) =>
        c.file === "src/components/home/TodayEnergy.tsx" &&
        c.label === "Log food"
    );
    expect(log.length).toBeGreaterThan(0);
    for (const c of log) expect(c.hue).toBe("food");
  });
});
