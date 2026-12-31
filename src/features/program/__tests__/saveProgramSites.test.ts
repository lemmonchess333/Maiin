/**
 * Which writers still bypass the programme command boundary, and why.
 *
 * ADR-0011 stopped the boundary migration deliberately and recorded the
 * reasoning. What it could not do is stay true on its own: the count has
 * been stated three times, in three places, and all three had drifted.
 *
 *   ADR-0011                        "the remaining 8"
 *   lifting-v8-evaluation.md §8.6   "13 saveProgram sites remain"
 *   reality on 2026-08-11           9
 *
 * The proposal's own STATUS note says three separate sessions have
 * re-derived that triage from scratch. A fourth would have found a
 * different number again, because sites migrated and nobody went back to
 * the prose. This is precisely the failure CLAUDE.md names — "a number
 * nothing checks is a claim that rots; prefer describing the shape, or
 * add a test that pins the number" — applied to the number rather than to
 * a file count.
 *
 * So this pins the SITES, not just how many. Each has to be named with a
 * reason, which means a new one cannot appear silently and a migrated one
 * cannot leave the prose stale. Same job `triggerMetadata.test.js` does
 * for the `functions/index.js` split.
 *
 * It deliberately does NOT argue that any of these should migrate.
 * ADR-0011 settled that, and its "do not finish P6 as a tidiness
 * exercise" applies here too. The value is that the list is now checked.
 *
 * ONE entry is worth calling out because ADR-0011's reasoning does not
 * reach it. Its account is "six route through advanceWeek or the run
 * scheduler" plus the deliberate `reorderDayExercises` fallback.
 * `adoptLegacyTrainingBlock` is neither: it calls only `legacyToActiveBlock`,
 * a pure mapper, so nothing blocks it — it is a one-time backfill for
 * pre-Blk2 blocks that simply never moved. Marked `unaccounted` rather
 * than folded into a category that does not describe it.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const SOURCE = resolve(process.cwd(), "src/features/program/useProgram.ts");

/**
 * Every writer that still writes the whole programme document, with the
 * reason it has not moved to the command boundary.
 *
 * `category` mirrors ADR-0011's own vocabulary so a reader can check the
 * ADR against this list rather than re-deriving it. `unaccounted` marks
 * the two the ADR's reasoning does not cover.
 */
const EXPECTED_WRITERS: ReadonlyArray<{
  owner: string;
  category: "week-engine" | "whole-plan" | "deliberate" | "unaccounted";
  why: string;
}> = [
  {
    owner: "useEffect",
    category: "deliberate",
    why: "beginner prescription migration on a live stored snapshot — prunes only future planned rows using existing scheduler spacing; preserves today/history and writes against the transaction-current document",
  },
  {
    owner: "useEffect",
    category: "whole-plan",
    why: "a return from a break that passed three weeks inside a week already built (A1): `rebuiltOnReturn` rebuilds the runs from today through the run scheduler, once, as realignRacePlan does when tapped",
  },
  {
    owner: "useEffect",
    category: "week-engine",
    why: "run-side auto week-rollover — calls advanceWeek, whose dependency closure is 12 of 16 helpers unmirrored (ADR-0011, measured)",
  },
  {
    owner: "useEffect",
    category: "week-engine",
    why: "lift-side rollover catch-up (D1) — same advanceWeek closure",
  },
  {
    owner: "useEffect",
    category: "week-engine",
    why: "the week after a race again, once its run is saved late: `weekAsRaceSaid` lays it by advanceWeek's own helpers, from the runs the phone has read",
  },
  {
    owner: "useEffect",
    category: "week-engine",
    why: "the light legs in the days before a race early in the week (batch 5): `relaidBeforeRace` lays that week's leg lifts again on the day it is opened, on each lift's own load steps (`loadSteps.ts`), which `functions/` has no copy of — the same blocker as Ease back in, and the week it lays is advanceWeek's",
  },
  {
    owner: "advanceToNextWeek",
    category: "week-engine",
    why: "the manual button for the same engine",
  },
  {
    owner: "easeBackInAfterBreak",
    category: "week-engine",
    why: "Ease back in after a break (Lift4 (11)) lowers every lift on its equipment's load steps (`loadSteps.ts`), which read exercise equipment `functions/` has no copy of — the same unmirrored-data blocker, and the return's weeks are counted down by advanceWeek",
  },
  {
    owner: "regenerateProgram",
    category: "whole-plan",
    why: "rebuilds from the generator; configurePlan-shaped, and a public command kind would put whole-plan authorship on the client surface",
  },
  {
    owner: "refreshRunSchedule",
    category: "whole-plan",
    why: "same shape as regenerateProgram, rebuilding the week from the run scheduler rather than mutating it",
  },
  {
    owner: "reorderDayExercises",
    category: "deliberate",
    why: "rejection fallback for legacy docs with no persisted instanceIds — writes directly ON PURPOSE and self-heals in one use (ADR-0011 names this one)",
  },
  {
    owner: "adoptLegacyTrainingBlock",
    category: "unaccounted",
    why: "NOT covered by ADR-0011's reasoning. Its blocker was the represcribe mirror, which §8.6 records as DONE on 2026-08-02 — so the stated obstacle no longer exists and nothing has recorded what replaced it",
  },
  {
    owner: "realignRacePlan",
    category: "whole-plan",
    why: "regenerateRacePlan (the run scheduler) — §8.6 re-triaged it here after finding it writes only programState",
  },
  {
    owner: "changeRunPause",
    category: "whole-plan",
    why: "something hurts, or ill, and better again (D2): `changedPause` lays the weeks out again through the run scheduler and the return's rules, as realignRacePlan does, from the runs the phone has read",
  },
  {
    owner: "setRaceEasy",
    category: "deliberate",
    why: "the race the person said they will run easy (D3): one field and the fell-behind prompt it answers, in one save. The server decides nothing from either, so a command would mirror a rule that is not there",
  },
  {
    owner: "repeatRunWeek",
    category: "deliberate",
    why: "do this week again (E2): one week key on the run-walk ladder, read by the rollover, which is the phone's. The server decides nothing from it",
  },
  {
    owner: "returnToStage",
    category: "whole-plan",
    why: "a few stages back or where they left off after three weeks away (E2): the week is laid again from today through the run scheduler, as changeRunPause does",
  },
];

/** Call sites, in file order, paired with the callback or effect they sit in. */
function saveProgramSites(): { line: number; owner: string }[] {
  const lines = readFileSync(SOURCE, "utf8").split("\n");
  const sites: { line: number; owner: string }[] = [];

  lines.forEach((line, i) => {
    // The call, not the declaration and not a mention in prose.
    if (!/\bsaveProgram\(/.test(line)) return;
    if (/const saveProgram|saveProgram =/.test(line)) return;
    if (/^\s*(\/\/|\*)/.test(line)) return;

    let owner = "unknown";
    for (let j = i; j >= 0 && j > i - 300; j -= 1) {
      const cb = /^\s{0,4}const (\w+) = useCallback/.exec(lines[j]);
      if (cb) {
        owner = cb[1];
        break;
      }
      if (/^\s{0,2}useEffect\(/.test(lines[j])) {
        owner = "useEffect";
        break;
      }
    }
    sites.push({ line: i + 1, owner });
  });
  return sites;
}

describe("programme document writers outside the command boundary", () => {
  it("finds the call sites at all", () => {
    /* Anti-vacuous. A scan that silently matched nothing would make every
       assertion below pass while the file could grow any number of new
       whole-document writers — the exact shape of test this repo keeps
       finding and rewriting. */
    expect(saveProgramSites().length).toBeGreaterThan(5);
  });

  it("is exactly the expected set of writers", () => {
    const actual = saveProgramSites().map((s) => s.owner);
    const expected = EXPECTED_WRITERS.map((w) => w.owner);
    expect(actual).toEqual(expected);
  });

  it("attributes no writer to an unresolved owner", () => {
    // "unknown" would mean the scan lost the thread, and a site nobody can
    // name is a site nobody reviews.
    expect(saveProgramSites().filter((s) => s.owner === "unknown")).toEqual([]);
  });

  it("matches ADR-0011's reasoning for all but one, which is marked", () => {
    /* Twelve are covered by the ADR's reasoning: the six it enumerates,
       a return's own rebuild (A1), a pause (D2) and the stage
       picked up at (E2), which are realignRacePlan's, easing
       back after a break and the light legs before a race early in the
       week, which its 2026-10-06 and 2026-12-25 updates add for
       the same reason, and a race's run saved late, whose week is
       advanceWeek's own. Four deliberate ones: two compatibility writers
       (legacy reorder and beginner prescription repair), the race to be run
       easy (D3) and the week to repeat (E2), whose rows say why they need
       no command. One genuinely outside the
       account.

       Pinning the SHAPE of that gap rather than hiding it means the next
       person to open the ADR knows before they start that it does not
       enumerate everything — the thing three previous sessions each had
       to work out for themselves. */
    const byCategory = (c: string) =>
      EXPECTED_WRITERS.filter((w) => w.category === c).length;
    expect(byCategory("week-engine") + byCategory("whole-plan")).toBe(12);
    expect(byCategory("deliberate")).toBe(4);
    expect(byCategory("unaccounted")).toBe(1);
  });

  it("gives every writer a reason", () => {
    for (const w of EXPECTED_WRITERS) {
      expect(w.why.length, `${w.owner} has no reason recorded`).toBeGreaterThan(
        30
      );
    }
  });
});
