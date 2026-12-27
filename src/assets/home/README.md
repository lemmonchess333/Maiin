# The session's photographs, on Home and Train

The photographs behind a day's session: from the top of the screen on Home,
and on a card under the week on Train (`PhotoHeroFrame`,
`src/components/home/SessionHero.tsx`). Which day gets which is decided in
`src/lib/homePhotos.ts`: a lift by what it trains and its letter in the
week, a run by its kind, an easy run and a rest day by the date.

The owner chose the set on 22 December 2026, after people called the app
"a bit boring" and "a series of dashboards". The owner turned down a first set of
muted photographs, most of them runners seen from behind.

## What may go in here

1. **A face, or real effort.** You can see who it is, or how hard it is.
2. **The person is bright and the rest is dark**, fading into the app's
   near-black. A sunny, smiling advert is another app's picture. So is a
   grey sky.
3. **No two cards in a row are alike.** Vary the person, the place, the
   distance and the light. `homePhotos.test.ts` holds two easy runs or two
   rest days in a row to different files.
4. **From behind is a rare exception** (one of the nineteen, the pull-up),
   and there is no empty landscape. A rest day shows people laughing,
   talking or getting their breath back, not a bathroom or a towel turban.
5. **Several from one shoot where you can.** The night runs, the stone
   steps and the street crew share a photographer and a light, which is
   what makes a set look like one app's.

And from the welcome's set (`src/assets/welcome/README.md`):

- **Unsplash+ only.** These are faces, and only Unsplash+ comes with model
  releases. Register the download through the Unsplash API
  (`download_asset`), never from a preview address.
- **No marks.** Look at every file at full size, brightened, on the shoes,
  straps, plates and handles. A weight on a dumbbell is a number, not a
  mark. Write down what was found, even when it was nothing.
- **Record it** in a `sources-*.json` here: the page, the photographer, the
  licence, the crop, both hashes and the mark check.

## Adding one

- 1200 × 1680 WebP, most of them under 130 KB. The face sits in the upper
  half: the lower half is under the words, and the top 60 pt under the date.
- Darken it as the others are (`grade` in the manifest): the surround down
  and the person left alone.
- Add it to `HOME_PHOTOS`. `homePhotos.test.ts` then checks the record, that
  the file is shown, and that the date, the title and the numbers are
  readable over its brightest spot. If it fails there, choose another crop
  before you darken the shades in `components.css`, which every photograph
  shares.

## Daylight partners

In the light theme Home shows a session's daylight partner, with dark words
over it (`DAYLIGHT` in `homePhotos.ts`; owner, 26 December 2026,
DESIGN_DECISIONS §14bd). Train's card keeps the dark set in both themes.

- **Bright all over**, sky or pale wall behind the words' half, and still a
  face or real effort. The same licence, mark check and record as the rest.
- **Never a dark one brightened.** A filter turns the shade grey and the
  person flat. A session with no partner keeps its dark photograph whole.
- **Keep the rotation.** Each `home-<slot>.webp` has a distinct
  `daylight/<slot>.webp`. Match the two URLs in `DAYLIGHT` after the
  session has selected its slot. Home requests only that day's image.
  If it fails, Home tries the original with its own header and text colour.
  Train, short cards and recap pages keep the original in both themes.
- **Record the cut** in [daylight/sources.json](daylight/sources.json).
  The light set uses the signed-in Unsplash+ Download control for the
  originals. Keep the source files out of the app. The app uses the
  1200 × 1680 WebP crops with the white shades already in the stylesheet.
  The checks in `homePhotos.test.ts` cover the pairing, licences, hashes,
  dimensions and text contrast of the shipped files.
- **Do not reuse the welcome's cut of the sprint** (`welcome-1-sprint.webp`)
  for intervals: tried on 27 December 2026, and the date and the streak ran
  over her face.

### The nineteen chosen on 26 December 2026

Each page is `https://unsplash.com/photos/<id>`. These are the original
preview settings. For the final crops see the manifest. The crop is the frame's
centre across, how much of the source's height is cut from the top, and how
much of the frame's height the photograph fills, as each was tried on Home.
Where it fills less than all, the rest was its own foot mirrored and
blurred, under the words' white shade.

| Partner of (`home-…`)  | Unsplash id   | Credited to     | Source      | Crop            |
| ---------------------- | ------------- | --------------- | ----------- | --------------- |
| `push-incline-press`   | `3iHJOncIs8Q` | Getty Images    | 5568 × 3712 | 0.6, 0, 0.82    |
| `push-dumbbell-press`  | `QXz4jyXij1Y` | Getty Images    | 5568 × 3712 | 0.5, 0, 0.82    |
| `pull-dumbbell-row`    | `qMeyXTW7UPg` | A. C.           | 5705 × 3651 | 0.41, 0, 0.84   |
| `pull-pull-up`         | `xmMtmtwuXl8` | Getty Images    | 5217 × 3534 | 0.5, 0, 0.86    |
| `legs-front-squat`     | `08E2G9k4Gt8` | ohlamour studio | 5002 × 7500 | 0.5, 0.04, 1    |
| `legs-back-squat`      | `QQzCTmi2X8M` | Andrej Lišakov  | 3743 × 5615 | 0.5, 0.14, 1    |
| `legs-deadlift`        | `GkhjZwHDgJo` | ohlamour studio | 5003 × 7500 | 0.5, 0.045, 1   |
| `full-body-kettlebell` | `vZbssjeGOW0` | ohlamour studio | 5003 × 7500 | 0.55, 0.03, 1   |
| `run-city-night`       | `t4AlqfaS9tY` | Natalia Blauth  | 9504 × 6336 | 0.47, 0.08, 0.8 |
| `run-street-crew`      | `wvlglDTJgXE` | Natalia Blauth  | 6653 × 4435 | 0.36, 0, 0.84   |
| `run-stone-steps`      | `fxLaT8duuyM` | Natalia Blauth  | 8192 × 5464 | 0.24, 0, 0.82   |
| `run-night-crew`       | `xzhkASVgWrs` | Fellipe Ditadi  | 5069 × 7603 | 0.55, 0.16, 1   |
| `run-tempo`            | `FO2Du81GV3g` | Johannes Kopf   | 9934 × 6622 | 0.68, 0, 0.84   |
| `run-intervals`        | `8bI_SNpyFVk` | Getty Images    | 4104 × 5500 | 0.52, 0, 0.98   |
| `run-long-forest`      | `g7kZm7u9Un0` | Fellipe Ditadi  | 7603 × 5069 | 0.42, 0, 0.84   |
| `run-race-day`         | `LNTKgdaHrQs` | Getty Images    | 5568 × 3712 | 0.54, 0, 0.84   |
| `rest-coffee`          | `kNUr21UgklM` | A. C.           | 4672 × 7008 | 0.5, 0.1, 1     |
| `rest-laugh`           | `RC-B2liBItA` | A. C.           | 6720 × 4480 | 0.4, 0, 0.8     |
| `rest-bench`           | `Cc56JaEsTLo` | Getty Images    | 5214 × 3614 | 0.38, 0, 0.82   |

**Before release**, show the two press and two pull photographs beside
plainer studio alternatives for the owner's review. They were the least
certain choices at preview size. The welcome's underpass and pull-up
photographs remain in their own folder.
