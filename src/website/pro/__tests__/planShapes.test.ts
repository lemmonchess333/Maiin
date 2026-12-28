/**
 * The two plans the Pro page draws, cut down to what it draws of them
 * (`planShapes.ts`). Whole, they are 4 kB of a page's script that no
 * visitor sees.
 *
 *   PRINT_PLANS=1 npx vitest run <this file>    writes it
 *   vitest run <this file>                      fails when it would change
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { format } from "prettier";
import { expect, it } from "vitest";
import { PLAN_HALF } from "@/website/data/planHalf";
import { WEEK6 } from "@/website/data/week";

it("planShapes.ts is the planner’s", async () => {
  const half = {
    runsAWeek: PLAN_HALF.runsAWeek,
    liftsAWeek: PLAN_HALF.liftsAWeek,
    weeks: PLAN_HALF.plan.map((week) =>
      week.days.map((day) => day.sessions[0].kind).join(" ")
    ),
  };
  const told = WEEK6.days.map(({ key, sessions: [{ kind, short }] }) => ({
    key,
    kind,
    short,
  }));
  const text = await format(
    `// Written by pro/__tests__/planShapes.test.ts from data/. Do not edit.

/** The half marathon plan, a string a week: each day's kind of session,
 *  Monday first. */
export const HALF_PLAN = ${JSON.stringify(half)} as const;

/** The told week, day by day. */
export const TOLD_WEEK = ${JSON.stringify(told)} as const;
`,
    { parser: "typescript", trailingComma: "es5" }
  );
  const file = resolve(__dirname, "../planShapes.ts");
  if (process.env.PRINT_PLANS === "1") writeFileSync(file, text);
  expect(
    readFileSync(file, "utf8") === text,
    "The plan changed. Print it again (see the top of this file)."
  ).toBe(true);
  // One session a day, or the drawing would leave the second out.
  for (const week of [WEEK6, ...PLAN_HALF.plan])
    for (const day of week.days) expect(day.sessions).toHaveLength(1);
});
