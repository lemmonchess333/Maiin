# The website's app screens

The app as it runs, in its light theme, on troposfit.com (`AppScreen`, the
build spec's 12.4). Every one is captured by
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

| File                | Day        | Shows                                                    | Used by                         |
| ------------------- | ---------- | -------------------------------------------------------- | ------------------------------- |
| `home-today.webp`   | Mon 8 Feb  | Home on a lift day: Full Body A and the week             | Press, Help                     |
| `train-week.webp`   | Mon 8 Feb  | Train: the week's days and today's exercises             | Lift and run                    |
| `set-log.webp`      | Mon 8 Feb  | A workout in progress, two squat sets done               | Lifting, Press                  |
| `muscle-map.webp`   | Fri 12 Feb | Progress: the muscles trained each week                  | Lifting                         |
| `food-day.webp`     | Fri 12 Feb | A day with three of its four meals logged                | Food                            |
| `run-detail.webp`   | Sat 13 Feb | The long run, 10 km along the Thames                     | Running, Home behind the flight |
| `race-day.webp`     | Fri 12 Feb | The plan for race day at 55:00                           | Running                         |
| `circle.webp`       | Fri 12 Feb | A Circle and its Saturday meet-up                        | Social                          |
| `challenge.webp`    | Fri 12 Feb | The month's distance challenge                           | Social                          |
| `league.webp`       | Fri 12 Feb | The week's league, scored against each person's own plan | Social                          |
| `import-count.webp` | Sat 13 Feb | Settings after a lifting file has been brought in        | Bring your history              |

The run's map is OpenStreetMap's data drawn by OpenFreeMap; its credit is
the "i" at the map's corner, and a page that shows this screen large also
says "Map: OpenFreeMap, OpenStreetMap contributors". The route is
`scripts/website/flight/thames10k.json`, on paths and bridges throughout.

`set-log`, `train-week` and `muscle-map` were taken on 24 December 2026 from
this branch with main's #3930 merged in, so their exercise drawings are the
ones the app ships. A change to the drawings, the plan or a screen's layout
means taking them again, then `renderOgImages.ts lifting press`, whose share
pictures are cut from them.

To take them again:

```bash
SITE_ACCOUNT_OUT=/tmp/account.json npx vitest run scripts/website/exampleAccount.test.ts
TZ=UTC SITE_ACCOUNT=/tmp/account.json E2E_AUTH_EMULATOR=1 \
  npx playwright test website.capture --project=auth-emulator
npx tsx scripts/website/siteScreens.ts
```

Seven files from November (`challenge-board`, `feed`, `lift-best`,
`lift-day`, `run`, `together`, `train-run`) are the old dark look. They stay
only while a page still imports them, and go with the last import.
