/**
 * Home's tier-4 surface registry, read from source.
 *
 * `surfaceCoordinator.test.ts` proves the POLICY — that `pickNext` honours
 * priority and that `suppressedBy` removes a candidate. What nothing
 * proved is the CONFIG: that the priorities Home actually ships are
 * distinct and ordered the way the ADR describes, and that the two
 * welcome-back surfaces are wired so one absence can never produce both in
 * a single visit.
 *
 * A test that re-declared those registrations and fed them to `pickNext`
 * would pin its own fixture, not the app — the tautology this repo has
 * been bitten by before. So this reads Home.tsx, the way
 * `archaeologyMarkers` and `firestoreWriteGuard` read source, and asserts
 * against what is really there.
 *
 * It is deliberately narrow: presence, uniqueness, ordering and the one
 * suppression pair. It cannot tell you the surfaces behave correctly at
 * runtime — only that the arbitration they hand the coordinator is the one
 * intended.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const HOME = readFileSync(join(process.cwd(), "src/pages/Home.tsx"), "utf8");

interface Registration {
  id: string;
  priority: number;
  suppressedBy: string[];
}

/**
 * Every `useSurface({ ... })` call in Home, parsed from source.
 *
 * Brace-counting rather than a regex over the whole object: a nested
 * object or a multi-line `eligible` expression would truncate a lazy
 * match, and a truncated parse that silently found fewer registrations is
 * exactly how this test would pass while checking nothing.
 */
function registrations(): Registration[] {
  const out: Registration[] = [];
  const marker = "useSurface({";
  let from = 0;
  for (;;) {
    const start = HOME.indexOf(marker, from);
    if (start === -1) break;
    let depth = 0;
    let end = start + marker.length - 1;
    for (let i = start + marker.length - 1; i < HOME.length; i++) {
      if (HOME[i] === "{") depth++;
      else if (HOME[i] === "}") {
        depth--;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    const body = HOME.slice(start, end + 1);
    from = end + 1;

    const id = /\bid:\s*"([^"]+)"/.exec(body)?.[1];
    const priority = /\bpriority:\s*(\d+)/.exec(body)?.[1];
    if (!id || !priority) continue;
    const suppressed = /\bsuppressedBy:\s*\[([^\]]*)\]/.exec(body)?.[1] ?? "";
    out.push({
      id,
      priority: Number(priority),
      suppressedBy: [...suppressed.matchAll(/"([^"]+)"/g)].map((m) => m[1]),
    });
  }
  return out;
}

describe("Home's tier-4 surface registry", () => {
  const regs = registrations();

  it("parses a plausible number of registrations (guards a broken scan)", () => {
    // Without this, a parser change that found nothing would make every
    // assertion below vacuously true.
    expect(regs.length).toBeGreaterThanOrEqual(4);
  });

  it("registers the surfaces the coordinator arbitrates", () => {
    expect(regs.map((r) => r.id).sort()).toEqual(
      [
        "deficit-stopped",
        "fell-behind",
        "goal-reached",
        "lift-return",
        "race-check",
        "run-return",
        "steps-priming",
        "trial-expired",
      ].sort()
    );
  });

  it("gives every surface a DISTINCT priority", () => {
    // Equal priorities make `pickNext`'s sort order the arbiter, which is
    // an implementation detail rather than a decision anyone made.
    const priorities = regs.map((r) => r.priority);
    expect(new Set(priorities).size).toBe(priorities.length);
  });

  it("orders them as ADR-0004 describes", () => {
    const byId = Object.fromEntries(regs.map((r) => [r.id, r.priority]));
    expect(byId["trial-expired"]).toBeGreaterThan(byId["fell-behind"]);
    expect(byId["fell-behind"]).toBeGreaterThan(byId["lift-return"]);
    expect(byId["goal-reached"]).toBeGreaterThan(byId["steps-priming"]);
  });

  it("never lets one absence produce two welcome-backs in a visit", () => {
    // The run sheet speaks first when it has something to say about the
    // same lapse; the lift sheet stands down. This is the pairing that was
    // wired but unproven.
    const liftReturn = regs.find((r) => r.id === "lift-return")!;
    expect(liftReturn.suppressedBy).toContain("fell-behind");
  });

  it("lets the weekly check's sheet greet a runner before the run return", () => {
    // Both speak to the same absence; the server's prompt carries the
    // week's ledger and its flag, so the run return stands down.
    const runReturn = regs.find((r) => r.id === "run-return")!;
    expect(runReturn.suppressedBy).toContain("fell-behind");
  });

  it("lets the weekly check and the run return speak before the race check", () => {
    // Run24 (11): the race check reads the same runs; a week the server
    // flagged, or an absence the run return greets, is said once.
    const raceCheck = regs.find((r) => r.id === "race-check")!;
    expect(raceCheck.suppressedBy).toEqual(
      expect.arrayContaining(["fell-behind", "run-return"])
    );
    const byId = Object.fromEntries(regs.map((r) => [r.id, r.priority]));
    expect(byId["run-return"]).toBeGreaterThan(byId["race-check"]);
    expect(byId["race-check"]).toBeGreaterThan(byId["goal-reached"]);
  });

  it("asks a hybrid about the weights before the running", () => {
    // Easing back is the only way a lifter's loads come down after a
    // break; a race plan's weeks are already planned from the layoff read.
    // So when both returns are owed, the lift's goes first, and the run's
    // waits for the next visit.
    const byId = Object.fromEntries(regs.map((r) => [r.id, r.priority]));
    expect(byId["fell-behind"]).toBeGreaterThan(byId["run-return"]);
    expect(byId["lift-return"]).toBeGreaterThan(byId["run-return"]);
    expect(byId["run-return"]).toBeGreaterThan(byId["goal-reached"]);
  });

  it("says a loss was ended before anything that asks about the plan", () => {
    // The target has already moved, so it is said ahead of the returns and
    // of the goal-reached question, whose earlier answer does not cover it.
    const stopped = regs.find((r) => r.id === "deficit-stopped")!;
    const byId = Object.fromEntries(regs.map((r) => [r.id, r.priority]));
    expect(stopped.priority).toBeGreaterThan(byId["lift-return"]);
    expect(stopped.priority).toBeGreaterThan(byId["goal-reached"]);
    expect(stopped.suppressedBy).not.toContain("goal-reached");
  });

  it("opens no walk on a new account's first visit", () => {
    // FV1's first-visit walk (`first-visit-guide`, priority 45) went with
    // the older first-week journey (App1, whole-app grill Q27): every
    // account's first visit leads with today's session.
    expect(regs.map((r) => r.id)).not.toContain("first-visit-guide");
  });

  it("never opens a badge over Home on its own", () => {
    // Owner, 2026-10-02: a waiting badge is a row on Home that opens it
    // when tapped (NewBadgeRow). It used to be a surface here, opening by
    // itself; a new account met four of them over Home in four days. Its
    // old rule (no celebration in a fell-behind visit) has nothing to
    // guard once nothing opens unasked.
    expect(regs.map((r) => r.id)).not.toContain("badge");
  });
});

describe("Home's day tap — every cell opens its detail card", () => {
  /* A source pin, not a render. Home.tsx has no unit render harness (it
     is the app's most heavily-hooked page), and standing one up for a
     three-line handler would cost more than it protects. What this
     catches is the specific regression: a today branch reappearing in
     `handleDayTap`, which is how a tap on today came to scroll to the
     session cards instead of opening the card every other day opens.

     Deliberately narrow — it proves the SHAPE of the handler, not that
     the peek renders. The card's own today behaviour, including the
     diary link that this handler makes reachable at all, is a real
     render in `DayPeekCard.test.tsx`. */
  function handleDayTapBody(): string {
    const start = HOME.indexOf("const handleDayTap = useCallback(");
    expect(
      start,
      "handleDayTap is gone from Home.tsx — retarget this pin"
    ).toBeGreaterThan(-1);
    /* Ends at the declaration after it. It used to end at the handler's
       dependency array, `[dayTapSeenKey]`, which went with the one-time
       "tap a day" hint (DS3): the circles' states say a day is tappable. */
    const end = HOME.indexOf("const closePeek", start);
    expect(
      end,
      "closePeek no longer follows handleDayTap — retarget this pin"
    ).toBeGreaterThan(start);
    return HOME.slice(start, end);
  }

  it("sets the peek date — the behaviour every cell shares", () => {
    // The positive. Without it, the absence assertion below is satisfied
    // by a handler that was deleted or gutted entirely.
    expect(handleDayTapBody()).toContain("setPeekDate");
  });

  it("has no today branch short-circuiting the peek", () => {
    const body = handleDayTapBody();
    expect(
      body,
      "a today special-case is back in handleDayTap — tapping today " +
        "should open its card like every other day"
    ).not.toMatch(/localDateString\(\)|scrollIntoView/);
  });
});
