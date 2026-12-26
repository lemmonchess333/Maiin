// Written by `PRINT_RUN=1 npx vitest run src/website/home/__tests__/exampleRun.test.ts`. Do not edit.

/** A made-up run of the told week’s long run, through the app’s own splits, climb and pace steps. The shades are the steps’ on a dark ground, fastest first. Say Example beside it. */
export const EXAMPLE_RUN = {
  km: 10,
  seconds: 4140,
  paceS: 414,
  climbM: 34,
  shades: ["#FF8FA6", "#E0607C", "#9A5C6C"],
  splits: [
    { km: 1, paceS: 418, climb: 6, shade: "#E0607C" },
    { km: 2, paceS: 416, climb: 3, shade: "#E0607C" },
    { km: 3, paceS: 411, climb: -1, shade: "#E0607C" },
    { km: 4, paceS: 467, climb: 4, shade: "#9A5C6C" },
    { km: 5, paceS: 409, climb: -3, shade: "#E0607C" },
    { km: 6, paceS: 401, climb: -11, shade: "#E0607C" },
    { km: 7, paceS: 380, climb: 1, shade: "#FF8FA6" },
    { km: 8, paceS: 412, climb: -1, shade: "#E0607C" },
    { km: 9, paceS: 414, climb: 0, shade: "#E0607C" },
    { km: 10, paceS: 411, climb: -1, shade: "#E0607C" },
  ],
  start: [0.8356, 0.9029],
  end: [0.8475, 0.8179],
} as const;
