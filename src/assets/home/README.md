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
- **Have one:** the easy run and the pull day, both from the welcome's set.
- **Still to find:** push, legs, full body, intervals, tempo, the long run,
  a race and rest.
- **Four of those are already licensed** and need only a new 5:7 cut from
  the full-size original, downloaded again through the Unsplash API: the
  grey-studio sprint for intervals (`QtngT7qLmvA`), the track stride for
  tempo (`d5tY1I9pKMY`), the two on the mountain path for the long run
  (`BGaF_WiyoKI`), and the six laughing under a blue sky for rest
  (`xhly9sl7XV8`). Never the files here: they are cut too tight or too
  small. The welcome's own cut of the sprint was tried on Home on 27
  December 2026, and the date and the streak ran over her face; cut the
  original at its full width, which sets her further back.
