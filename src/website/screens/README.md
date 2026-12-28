# The website's app screens

The app as it runs, in its light theme, on troposfit.com (`AppScreen`). Every one is captured by
`e2e/screenshots/website.capture.spec.ts` on the emulator rig
(`docs/agents/capture-rig.md`), at 393 x 852 and three times its pixels, and
saved here at 786 x 1704 by `scripts/website/siteScreens.ts`.

They are one person's app, and that person is the site's example runner
(`src/website/data/example.ts`) in the told week, 8 to 14 February 2027. The
plan, the weights, the paces and the sessions behind them come from the same
simulated season the site's words are printed from
(`scripts/website/exampleAccount.test.ts`), and the food is Friday's log
(`data/food.ts`), so a screen agrees with the sentence beside it. "Robin
Hale" and everyone else named on them are made up, and none is a real
person's data.

| File                | Day        | Shows                                                    | Used by            |
| ------------------- | ---------- | -------------------------------------------------------- | ------------------ |
| `home-today.webp`   | Mon 8 Feb  | Home on a lift day: Full Body A and the week             | Home, Press        |
| `train-week.webp`   | Mon 8 Feb  | Train: the week's days and today's exercises             | Lift and run       |
| `set-log.webp`      | Mon 8 Feb  | A workout in progress, two squat sets done               | Lifting, Press     |
| `muscle-map.webp`   | Fri 12 Feb | Progress: the muscles trained each week                  | Press              |
| `food-day.webp`     | Fri 12 Feb | A day with three of its four meals logged                | Food, Press        |
| `run-detail.webp`   | Sat 13 Feb | The long run, the site’s own 10 km loop of London        | Press              |
| `race-day.webp`     | Fri 12 Feb | The plan for race day at 55:00                           | Nowhere yet        |
| `circle.webp`       | Fri 12 Feb | A Circle and its Saturday meet-up                        | Social             |
| `challenge.webp`    | Fri 12 Feb | The month's distance challenge                           | Nowhere yet        |
| `league.webp`       | Fri 12 Feb | The week's league, scored against each person's own plan | Nowhere yet        |
| `import-count.webp` | Sat 13 Feb | Settings after a lifting file has been brought in        | Bring your history |

The run's map is OpenStreetMap's data drawn by OpenFreeMap; its credit is
the "i" at the map's corner, and a page that shows this screen large also
says "Map: OpenFreeMap, OpenStreetMap contributors". The route is the
site's own example run (`src/website/home/exampleRun.ts`), so the map, the
distance, the time and the climb are Saturday's on Home.

All eleven were taken on 25 December 2026 from this branch with the settled
design (#3937) merged in. Ten were taken again that evening, once training
batch 4 (#3944) and the speed work (#3943) were in it: only `food-day` had
changed, with the runner's new target. `run-detail` was taken last, on the
example run's own trace: until then it showed another route, 1:45 quicker.

All eleven were taken once more on 26 December 2026, with the design's last
changes in. Seven came out the same to the byte and stay as they were. Four
had changed: `home-today` has a round button beside Start workout,
`train-week` a shorter photograph with three exercises under it, `food-day`
its meals straight under the line to type into ("What fits the rest of
today" is below them, off the picture), and `race-day` a hair's breadth in
the dimmed page behind its sheet.

All eleven were taken again on 28 December 2026, from the app as it went live
the evening before (#3962). `home-today` has last week over this week,
`train-week` a heavier exercise list, `food-day` its week and macros inside
the ring's card with "Today's log" under it, `set-log` a warm-up row and the
rest between sets, `challenge` the month's own title and medal, and `circle`
and `import-count` new rows. `muscle-map`, `run-detail` and `league` came out
the same to the byte.

A change to the drawings, the plan or a screen's layout means taking them
again, then `pressScreens.ts` and
`renderOgImages.ts lifting running food social press`, whose share pictures
are cut from them: look at each one, since a sheet that opens a little lower
moves its crop (`renderOgImagesParts.ts`).

To take them again:

```bash
SITE_ACCOUNT_OUT=/tmp/account.json npx vitest run scripts/website/exampleAccount.test.ts
TZ=UTC SITE_ACCOUNT=/tmp/account.json E2E_AUTH_EMULATOR=1 \
  npx playwright test website.capture --project=auth-emulator
npx tsx scripts/website/siteScreens.ts
```
