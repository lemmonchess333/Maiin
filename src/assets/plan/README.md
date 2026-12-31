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

## Setup's kit and running level, two run goals, and the covers (2026-12-03)

Round 3's picks (owner, "Go", 3 December 2026): each card that had borrowed
another card's photograph now has its own, and every photograph a cover
draws at the screen's full width has a sharper cut.

| File                        | Card                                      | Source                        |
| --------------------------- | ----------------------------------------- | ----------------------------- |
| `kit-full-gym.webp`         | Full gym (setup's Equipment access)       | Getty Images (Unsplash+)      |
| `kit-home-gym.webp`         | Home gym (setup's Equipment access)       | Stephanie Berbec (Unsplash+)  |
| `kit-minimal.webp`          | Minimal (setup's Equipment access)        | Frank Flores (Unsplash+)      |
| `kit-no-equipment.webp`     | No equipment (setup's Equipment access)   | Getty Images (Unsplash+)      |
| `run-level-new.webp`        | New to running (setup's Running level)    | Getty Images (Unsplash+)      |
| `run-level-occasional.webp` | Occasional runner (setup's Running level) | Curated Lifestyle (Unsplash+) |
| `run-level-regular.webp`    | Regular runner (setup's Running level)    | Getty Images (Unsplash+)      |
| `goal-keep-fit.webp`        | Keep fit (Run plan's goal)                | Getty Images (Unsplash+)      |
| `goal-faster-5k.webp`       | Get faster at 5K (Run plan's goal)        | Getty Images (Unsplash+)      |

Regular runner is the odd third card, a band the row wide (about 2.6:1),
so its focus in `RUN_LEVEL_PHOTO_FOCUS` draws it from the band's middle.

**Covers.** A card is about 176 pt wide; a cover is the screen's full
width, about 1,100 device pixels on a phone, where a 640 px cut looks soft.
So each photograph a cover draws has a second cut, `*-cover.webp`, 1200 x
667 from the same 1.8:1 band, and the focus in `planPhotos.ts` holds for
both. The cover resolvers (`resolveLiftCoverPhoto`, `resolveRunCoverPhoto`,
`resolveRaceDistancePhoto`, `resolvePlanRevealCover`) return these; the
choice cards keep the 640 px cuts.

| Cover                                                   | Where it shows                                                     |
| ------------------------------------------------------- | ------------------------------------------------------------------ |
| `lift-*-cover.webp` (the five goals)                    | Home's lift hero, Train's lift card and block band, setup's reveal |
| `plan-starter-cover.webp`                               | Home's and Train's runs and band while the starter goal runs       |
| `plan-no-race-cover.webp`                               | A free run's card on Train, and a run with no plan goal            |
| `plan-race-cover.webp`                                  | A race plan before its race is chosen, and an ultra                |
| `plan-5k-cover.webp`, `plan-10k-cover.webp`             | A 5K or 10K race plan, and Build to 5K or Build to 10K             |
| `plan-half-cover.webp`, `plan-marathon-cover.webp`      | A half or marathon race plan                                       |
| `goal-keep-fit-cover.webp`, `goal-faster-5k-cover.webp` | A Keep fit or Faster 5K plan's runs and band                       |

A race bound to a Space shows the Space's own cover instead, as before.
Covers are kept under about 120 KB; the 5K's park foliage stays large at
any quality, so it is cut at quality 55 (183 KB).

`sources-2026-12-03.json` records each new card and each cover. A cover of
a photograph already in the app names its first manifest in `firstUsedIn`
and was downloaded again at full size through the API to cut it; Unsplash
re-encodes the file it delivers, so its source hash differs from the first
download's while the photograph and its size are the same.

How the new ones were checked, beyond the rules above: at native size and
at 3x brightness, every shoe, shirt, bottle, machine and wall. Nothing
carries a brand's logo. Faster 5K's trainers have a recognisable sports
shoe's shape but no logo on either side, and the track wall behind her
carries a painted distance marker, "210". Each finding is in its entry.

## Retired onboarding & lifting-choice stock photos (2026-12-14)

Onboarding's sport, goal, equipment, and running-experience choice cards
and Settings → Lift plan's Training focus moved back to Tropos's drawn
`ChoiceArt` tiles (`ChoiceRadioGroup` / `OptionCard`), and lifting Plan
Reveal uses the single dark-lit barbell cover (`lift-get-stronger-cover.webp`).
The retired choice-card and mismatched lifting-cover `.webp` files were
removed; their historical entries remain in `sources-2026-11-30.json` and
`sources-2026-12-03.json`.

## Welcome back after a break from running

`return-mottolone.webp` shows the path at Pianoro del Mottolone in Arquà
Petrarca, Italy. [Edoardo Bortoli](https://unsplash.com/photos/a-winding-path-leads-to-misty-mountains-at-sunrise-QmfwLDVgcps)
describes the winter fog at sunset. The sheet loads the bundled photograph.
`sources-2026-12-31.json` records the location, [Unsplash License](https://unsplash.com/license)
and download details.
