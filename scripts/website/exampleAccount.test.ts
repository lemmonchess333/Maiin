/**
 * The site's example runner as an account, for the pictures of the app on
 * troposfit.com (`e2e/screenshots/website.capture.spec.ts`): the plan as the
 * app holds it each morning of the told week, and every session done before.
 * So a screen on the site shows the runner, the week and the weights the
 * words beside it do.
 *
 *   SITE_ACCOUNT_OUT=<file> vitest run scripts/website/exampleAccount.test.ts
 *
 * A Vitest file because the season simulator imports `vi`, as
 * `plans/printPlans.test.ts` is. That one holds the figures to the engine in
 * `unit`; this one writes, and only when it is asked.
 */
import { writeFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import type * as OnboardingPlan from "@/lib/onboardingPlan";
import { vdotFromRace } from "@/lib/runPaces";
import { WEEK6 } from "@/website/data/week";
import { seasonOf } from "./plans/files";
import { TEN_K_S } from "./plans/runner";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: { currentUser: null },
}));

/* As printPlans.test.ts: setup is handed the race the person typed. */
vi.mock("@/lib/onboardingPlan", async (original) => {
  const actual = await original<typeof OnboardingPlan>();
  const build: typeof actual.buildOnboardingPlan = (
    draft,
    nutrition,
    start,
    options
  ) =>
    actual.buildOnboardingPlan(draft, nutrition, start, {
      ...(draft.raceDistance
        ? {
            runFitness: {
              benchmark: { distanceM: 10_000, timeS: TEN_K_S },
              vdot: vdotFromRace(10_000, TEN_K_S),
            },
          }
        : {}),
      ...options,
    });
  return { ...actual, buildOnboardingPlan: build };
});

const OUT = process.env.SITE_ACCOUNT_OUT;

it.skipIf(!OUT)(
  "writes the example runner's account",
  () => {
    const season = seasonOf("10k");
    const last = [...season.mornings.keys()].sort().at(-1);
    const end = season.mornings.get(last!)!;
    const mornings = Object.fromEntries(
      [...WEEK6.days.map((d) => d.date), last!].map((date) => {
        const { state, profile } = season.mornings.get(date)!;
        return [date, { state, profile }];
      })
    );
    const minutes = new Map(season.sessions.map((s) => [s.date, s.minutes]));
    const account = {
      mornings,
      // The simulator hands over each saved session whole.
      workouts: end.workouts.map((w) => ({
        ...w,
        durationMinutes: minutes.get(w.date) ?? 0,
      })),
      runs: end.runs.map((r) => ({
        ...r,
        completedAt: r.completedAt.toISOString(),
        startedAt: r.startedAt?.toISOString(),
      })),
    };
    expect(account.workouts.length).toBeGreaterThan(10);
    expect(account.runs.length).toBeGreaterThan(15);
    writeFileSync(OUT!, JSON.stringify(account));
  },
  120_000
);
