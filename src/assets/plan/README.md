# Plan card photographs

The photographs on Settings → Run plan's goal and distance cards, and
since 2026-11-30 on setup's goal and its Lifting, Running or Both and on
Lift plan's Training focus (`PhotoChoiceCards`, named in
`src/lib/planPhotos.ts`). The owner chose photograph cards over drawn ones
on 2026-11-13 for Run plan, and for setup and Lift plan on 2026-11-30. Each card is about 176 px
wide, so each photograph is cut to a 1.8:1 band and encoded as a 640 × 356
WebP. Its people sit in the upper middle, so the card's words at its foot
sit on legs or road under the scrim.

| File                 | Card                                      | Source                                       |
| -------------------- | ----------------------------------------- | -------------------------------------------- |
| `plan-no-race.webp`  | No race                                   | Getty Images (Unsplash+), 2026-11-30         |
| `plan-starter.webp`  | 30 minutes                                | Leire Cavia (Unsplash+), New to Tropos cover |
| `plan-race.webp`     | Training for a race, before one is chosen | Getty Images (Unsplash+), new                |
| `plan-5k.webp`       | 5K                                        | Getty Images (Unsplash+), Runners cover      |
| `plan-10k.webp`      | 10K                                       | A. C. (Unsplash+), welcome photograph 3      |
| `plan-half.webp`     | Half                                      | Getty Images (Unsplash+), new                |
| `plan-marathon.webp` | Marathon                                  | Getty Images (Unsplash+), new                |

Once a race is chosen, "Training for a race" shows that race's own Space
cover (`spaceEditorialImage`) rather than `plan-race.webp`.

`sources-2026-11-13.json` records each one: its page, id, photographer,
licence, crop and hashes. Four are second cuts of photographs the app
already licenses, and each names the manifest of its first use. The three
new ones were downloaded through the Unsplash API on 2026-11-13, while the
owner's Unsplash+ subscription was active. People in them are licensed
photographs, not Tropos members.

## Setup's and Lift plan's cards (2026-11-30)

| File                        | Card                                  | Source                   |
| --------------------------- | ------------------------------------- | ------------------------ |
| `lift-build-muscle.webp`    | Build muscle (setup, Lift plan)       | Getty Images (Unsplash+) |
| `lift-get-stronger.webp`    | Get stronger (setup, Lift plan)       | Getty Images (Unsplash+) |
| `lift-lose-fat.webp`        | Lose fat (setup, Lift plan)           | Getty Images (Unsplash+) |
| `lift-general-fitness.webp` | General fitness (setup, Lift plan)    | Getty Images (Unsplash+) |
| `lift-support-running.webp` | Support my running (setup, Lift plan) | Getty Images (Unsplash+) |
| `sport-lifting.webp`        | Lifting (setup)                       | Getty Images (Unsplash+) |
| `sport-running.webp`        | Running (setup)                       | Leire Cavia (Unsplash+)  |
| `sport-both.webp`           | Both (setup)                          | A. C. (Unsplash+)        |

`sources-2026-11-30.json` records these and the new `plan-no-race.webp`,
which replaced a free Unsplash photograph (free photographs carry no model
release; its first entry stays in `sources-2026-11-13.json` as history).

How these were chosen, for the next one:

- **Unsplash+ only, registered through `download_asset`.** Never a preview
  URL: previews wider than about 900 px are watermarked.
- **Look at it as a card, not as a photograph.** Cut it to the card and lay
  the scrim and the words on it at the card's size (about 176 x 104 pt):
  the lower half goes under the words. A dumbbell at the hip, a bar on the
  floor or a push-up's arms vanish there; a press overhead, a front squat,
  a kettlebell swung up or a box jump still read.
- **One or two people, large in the band**, the face or the whole body in
  it, men and women mixed across each screen.
- **No marks.** Check the shoes, plates, kit and walls at native size and at
  3x brightness, and record what was found, even when nothing was.
- **Where a card cuts the band further** (the odd fifth card is the row's
  width), set its focus in `GOAL_PHOTO_FOCUS` / `ACTIVITY_PHOTO_FOCUS`.
