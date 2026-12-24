// Written by `PRINT_RUN=1 npx vitest run src/website/home/__tests__/exampleRun.test.ts`. Do not edit.

/** A made-up run of the told week’s long run, through the app’s own splits, climb and route shades: the shades are the route’s, fastest first. Say Example beside it. */
export const EXAMPLE_RUN = {
  km: 10,
  seconds: 4140,
  paceS: 414,
  climbM: 34,
  shades: ["#A8344F", "#D4637A", "#EDA8B7"],
  splits: [
    { km: 1, paceS: 418, climb: 6, shade: "#D4637A" },
    { km: 2, paceS: 416, climb: 3, shade: "#D4637A" },
    { km: 3, paceS: 411, climb: -1, shade: "#D4637A" },
    { km: 4, paceS: 467, climb: 4, shade: "#EDA8B7" },
    { km: 5, paceS: 409, climb: -3, shade: "#D4637A" },
    { km: 6, paceS: 401, climb: -11, shade: "#D4637A" },
    { km: 7, paceS: 380, climb: 1, shade: "#A8344F" },
    { km: 8, paceS: 412, climb: -1, shade: "#D4637A" },
    { km: 9, paceS: 414, climb: 0, shade: "#D4637A" },
    { km: 10, paceS: 411, climb: -1, shade: "#D4637A" },
  ],
  start: [0.8356, 0.9029],
  end: [0.8475, 0.8179],
} as const;
