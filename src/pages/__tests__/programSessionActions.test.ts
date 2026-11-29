import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

/**
 * The day's one action lives in the card, whatever the day is.
 *
 * This file used to pin "Make this next" as the FIRST control in the row
 * beneath the card, ahead of Skip session, because on a day you cannot
 * start, moving the cursor IS the action and ghost weight put it level
 * with a skip. That reasoning held; its conclusion moved. The card now
 * carries the day's single action in its own slot — Start on the
 * startable day, Make this next on an upcoming one, nothing on a
 * terminal one — so ordering it against Skip is no longer the question.
 *
 * What survives unchanged is the defect underneath. All three of these
 * controls were once hand-rolled `<button>`s in `text-muted-foreground`
 * with no focus styling: they read as disabled, and a keyboard user got
 * no focus indicator at all. That is pinned below and is the reason this
 * file exists after the layout changed.
 *
 * Pinned at the source, for the reason the header of
 * `programExerciseList.test.ts` gives: Program.tsx mounts charts, sheets
 * and several Firestore hooks, and nothing in the repo renders it in
 * jsdom. A source pin cannot prove what a user sees, so these stay
 * narrow.
 */
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
/** Comments name the old markup to explain the fix; matching raw source
 *  would flag that prose and push someone to delete the explanation. */
const strip = (path: string) =>
  readFileSync(resolve(repoRoot, path), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\/\/[^\n]*/g, " ");
/** The day's session: Train's Lift tab draws it, and so does a lift's own
 *  page (`LiftSessionView`, TrainWk1 step 3). */
const code = strip("src/components/program/LiftSessionView.tsx");
/** Starting a session, and the workout it opens, on either screen. */
const launch = strip("src/features/program/useLiftSession.ts");
const overlays = strip("src/components/program/LiftSessionOverlays.tsx");

describe("the card carries the day's action", () => {
  it("offers Make this next in the card's slot, not a row beneath it", () => {
    const at = code.indexOf('"Make this next"');
    expect(at).toBeGreaterThan(-1);
    expect(code.slice(Math.max(0, at - 400), at)).toContain(
      "primaryActionLabel="
    );
  });

  it("offers it only on a day that cannot be started", () => {
    const at = code.indexOf('"Make this next"');
    const before = code.slice(Math.max(0, at - 300), at);
    expect(before).toMatch(/status === "upcoming"/);
  });

  it("never offers it on a history week", () => {
    /* History weeks are records, not prescriptions — the same gate the
       row applied. Without it, viewing a past week would offer to move
       the cursor onto a day that has already been and gone. */
    const at = code.indexOf('"Make this next"');
    expect(code.slice(Math.max(0, at - 300), at)).toContain(
      "!isViewingHistory"
    );
  });

  it("does not dress a cursor move as a session start", () => {
    /* Start is a filled Play CTA. Moving the cursor is neither, so the
       slot takes its own icon and the `secondary` weight the row gave
       it — the card's default would make the two look identical. */
    expect(code).toMatch(/primaryActionIcon=\{[\s\S]{0,120}ArrowUp/);
    expect(code).toMatch(/primaryActionVariant=\{[\s\S]{0,120}"secondary"/);
  });

  it("leaves Run's card on the defaults", () => {
    /* Both overrides are optional and Run passes neither, so its Start
       takes the neutral fill Home's Start uses (DS4) and the Play icon. */
    const run = readFileSync(
      resolve(repoRoot, "src/components/program/SessionCommandCard.tsx"),
      "utf8"
    );
    expect(run).toContain('primaryActionVariant ?? "neutral"');
    expect(run).toMatch(/primaryActionIcon \?\?/);
  });
});

describe("the defect the Button primitive fixed", () => {
  it("routes the surviving cursor control through the primitive", () => {
    const at = code.indexOf("Follow programme order");
    expect(at).toBeGreaterThan(-1);
    const before = code.slice(Math.max(0, at - 400), at);
    const lastOpen = before.lastIndexOf("<");
    expect(before.slice(lastOpen, lastOpen + 8)).toContain("<Button");
  });

  it("no longer hand-rolls a muted-foreground control anywhere", () => {
    // The shape the Button primitive replaced, in all three call sites.
    expect(code).not.toMatch(
      /className="min-h-\[44px\] px-4 inline-flex items-center justify-center text-sm font-medium text-muted-foreground/
    );
  });
});

describe("a past week's open day reads as missed", () => {
  it("asks the day's state with whether its week is past", () => {
    /* `liftDayStatus` holds the rule and its own tests. This holds that
       Train passes the history flag, which is what turns "Upcoming" into
       "Not done" on a day that can no longer come up. */
    expect(code).toMatch(
      /liftDayStatus\(selectedWorkout, \{\s*pastWeek: isViewingHistory,/
    );
    expect(code).toContain("LIFT_DAY_STATUS_LABEL[status]");
  });

  it("gives a missed day no time estimate and no Add exercise", () => {
    // Anchored: the estimate and the button are still on the page.
    expect(code).toMatch(/aboutMinutes\(estimatedMinutes\)/);
    expect(code).toContain("Add exercise");
    expect(code).toMatch(/status === "completed" \|\| missed\s*\?\s*\[\]/);
    expect(code).toMatch(
      /\(status === "today" \|\| status === "upcoming"\) && \(\s*<button[\s\S]{0,600}Add exercise/
    );
  });
});

describe("the week waits while a session is open", () => {
  it("marks the session open for as long as one is on screen", () => {
    /* `useProgram`'s rollover waits on the marker (pinned through the hook in
       `useProgramWriters.test.ts`); this holds that Train sets it from the
       state that puts the session on screen, and closes it through the
       effect's cleanup. */
    expect(launch).toMatch(/const sessionOpen = sessionDayIndex !== null;/);
    expect(launch).toMatch(
      /useEffect\(\(\) => \(sessionOpen \? openLiftSession\(\) : undefined\), \[sessionOpen\]\);/
    );
    expect(overlays).toMatch(/\{sessionDayIndex !== null &&/);
  });
});

describe("the session's sheets and menu speak as the card does", () => {
  it("names a skipped session as the card does, not by its stored name", () => {
    /* "Skip Full Body — Squat Focus?" under a card titled "Full Body A":
       the stored name, which nothing else on Train shows. */
    const at = code.indexOf("<SkipConfirmSheet");
    expect(at).toBeGreaterThan(-1);
    const props = code.slice(at, code.indexOf("onConfirm=", at));
    expect(props).toMatch(
      /liftDayNameIn\(\s*displayWorkouts\.map\(\(w\) => w\.dayName\),\s*skipTargetDay,/
    );
  });

  it("offers Replace exercise in sentence case, beside Remove exercise", () => {
    const text = code.replace(/\s+/g, " ");
    expect(text).toContain("Replace exercise");
    expect(text).not.toContain("Replace Exercise");
    expect(text).toContain("Remove exercise");
  });
});
