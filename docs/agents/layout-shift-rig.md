# The layout-shift rig

Read before measuring whether a screen moves while it loads, or running the
`fix-layout-shift` skill on this app. `scripts/layout-shift/` opens every
page of the built app on a slow connection with nothing cached, records each
time something on screen moves without a tap, with what moved and from where
to where, and films it with the moving parts outlined in red. Made on
7 December 2026 for the first pass, whose numbers are at the foot.

## What it runs on

The emulator rig of `docs/agents/capture-rig.md`: the app built for the
emulator, the Auth and Firestore emulators, the full seed chain, and
`npm run preview` on port 4173.

```bash
# 1. Build for the emulator (the env block is emulator-tests.yml's).
VITE_USE_EMULATORS=true VITE_FIREBASE_API_KEY=emulator-dummy-key \
VITE_FIREBASE_AUTH_DOMAIN=demo-tropos.firebaseapp.com VITE_FIREBASE_PROJECT_ID=demo-tropos \
VITE_FIREBASE_STORAGE_BUCKET=demo-tropos.appspot.com VITE_FIREBASE_MESSAGING_SENDER_ID=000000000000 \
VITE_FIREBASE_APP_ID=1:000000000000:web:0000000000000000000000 npm run build:e2e

# 2. Emulators, left running, then the seed chain and the preview.
npx -y firebase-tools@15.34.0 emulators:start --only auth,firestore --project demo-tropos &
export E2E_AUTH_EMULATOR=1 FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 \
  FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 GCLOUD_PROJECT=demo-tropos
npm run seed:e2e && npm run seed:rich && npm run seed:circles && npm run seed:experience \
  && npm run seed:fellbehind && npm run seed:liftreturn && npm run seed:season
npm run preview &

# 3. Sign the fixture account in, then record a first visit.
export CHROME_PATH=/opt/pw-browsers/chromium
node scripts/layout-shift/login.cjs
HALF=1 node scripts/layout-shift/shifts.cjs run scripts/layout-shift/pages.config.cjs before-1 &
HALF=2 node scripts/layout-shift/shifts.cjs run scripts/layout-shift/pages.config.cjs before-2
node scripts/layout-shift/report.cjs before-1

# 4. A second visit: open every page once, then record with what the app kept.
node scripts/layout-shift/warm.cjs
SESSION=warm HALF=1 node scripts/layout-shift/shifts.cjs run scripts/layout-shift/pages.config.cjs warm-1
```

`npm run build` writes to `dist/`, which is what the preview serves. Copy
the emulator build somewhere else and serve that
(`npx vite preview --outDir <copy>`) before running `npm run verify`
beside a recording.

Results go to `out/layout-shift/<label>/` (ignored by git): `report.md`,
`report.json` and a video per page. A page takes about half a minute on
Slow 4G, so the 50 signed-in pages take about 15 minutes in two halves. Two
browsers at once is the most a 4-core machine records without the videos
dropping frames.

## The configs

| File               | What it measures                                                                                                                                                                                                                                                                                        |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pages.config.cjs` | Each page's cold load. `PAGES=signed-in`, `signed-out` or `main`; `WIDTH=mobile` or `desktop`; `HALF=1` or `2`; `ONLY=` a few routes                                                                                                                                                                    |
| `flows.config.cjs` | What moves after a tap: the tab bar and back to Home, Train's Lift and Run, Social's tabs, Progress's range, the saved sessions' filter, Food's switch, a Settings switch, a set logged in a workout. `FLOWS=signed-out` runs the sign-in form with a wrong password twice. `ONLY=name,name` runs a few |
| `routes.cjs`       | The addresses. A new route in `src/App.tsx` gets a line here                                                                                                                                                                                                                                            |
| `common.cjs`       | Slow 4G, the wait for a page to be loaded, `PORT`, `DAYS_AHEAD`                                                                                                                                                                                                                                         |
| `warm.cjs`         | Saves the session of a second visit (see below)                                                                                                                                                                                                                                                         |
| `report.cjs`       | Prints a run: every page's total, one page shift by shift, or `--flow` for what moved during a flow's steps                                                                                                                                                                                             |

`DAYS_AHEAD=1` moves the page's clock a day on. Home's session card is a
different height on a rest day and a session day, so measure Home on both.

To compare two builds, serve the other one on another port (a
`git worktree` of main with `node_modules` linked, built the same way,
`npx vite preview --port 4174 --strictPort`), run `PORT=4174 node
scripts/layout-shift/login.cjs`, and record with `PORT=4174`. Then
`node scripts/layout-shift/shifts.cjs compare before-1 after-1` writes a
side-by-side video of each page to `out/layout-shift/compare/` (needs
ffmpeg).

## What to know before reading a result

- **A rect is clipped to the screen.** A card near the bottom edge that
  seems to change height has only been pushed past the edge. The first pass
  read Home's Water and Weight tiles as changing height three times; they
  never did.
- **The score is the browser's (CLS).** It counts how much of the screen
  moved and how far. Above 0.1 a person sees the page jump; 0.25 is most of
  a screen. Under about 0.005 is usually a number counting up, which is
  drawn on purpose.
- **Movement after a tap can be the page answering.** A day opening under
  the week strip is asked for. What counts is movement when a read lands a
  second after the tap, or with no tap at all.
- **A flow's steps can miss.** `out/layout-shift/flow-steps-<PORT>.log`
  says which were done; a step that found no button measured nothing, and
  the report has to say so.
- **A page that never finished loading is not a 0.** The recorder waits
  up to 90 seconds for the placeholders to go; a page still on one when
  the wait runs out is printed with `!` and "did not finish loading", and
  has to be recorded again. It happens when the machine is busy: with the
  unit suite running beside the recorder, seven Settings pages and
  Together ended on their placeholders and read as 0 shifts. Record with
  nothing else running, and run `npm run verify` before or after.
- **The session is cold.** `login.cjs` keeps the sign-in and drops
  Firestore's copy of the data, so every page reads from the server. A
  phone that has opened the app before has that copy and settles sooner;
  the rig measures the worse case.
- **A first visit and a second are different measurements.** Some blocks
  hold their place from what the phone kept the last time they were drawn
  (`useRememberedHeight`, Train's lighter-week offer). `login.cjs`'s
  session has none of that, so it measures the first visit ever, where
  such a block moves once. `warm.cjs` opens every page and saves the
  session again, still without Firestore's copy: `SESSION=warm` measures
  every later visit. Home remembers by the day of the week, so run
  `warm.cjs` again with the `DAYS_AHEAD` you measure with. Each
  `DAYS_AHEAD` has its own saved session, started from today's: with one
  shared, the pass on tomorrow's clock undid what today's had kept
  (Progress's Food page forgot that today's range had no day to judge),
  and today's page was measured as a first visit. A flow that comes back
  to a screen measures the second visit by itself.
- **The phone hides the first Home.** On the iPhone the launch animation
  covers Home until its meals and plan are read (`data-page-ready`), so
  the cold load of Home in a browser overstates what a person sees there.
  Every return to Home from another tab is not hidden, and is the number
  that matters for Home.
- **Not measured:** a new account's Home (the first-week card, the verify
  banner and the other cards that arrive on their own reads), the running
  screen under way, a workout under way, sheets and dialogs, and anything
  only a phone does (the keyboard, safe areas, the launch animation).

## Where shifts came from in this app

The causes the first pass found, for the next reader of a red outline:

1. A placeholder that is not the size of what replaces it (a 420 px block
   for a card that is 236 px on a rest day).
2. A block that is drawn only once its read lands, above content already on
   screen (a banner, a count, a second card).
3. A line of words that appears beside or under a figure when the figure is
   known.
4. A control drawn only when the data is in.
5. An animated height on something that arrives late: the same jump, slower.

DESIGN_GUIDE §10a has the rule and the four ways to hold a place.

## `shifts.cjs`

A copy of the skill's own script (`.claude/skills/fix-layout-shift/scripts/shifts.cjs`,
emilkowalski/skills at `f2a50de`), which the skill says to copy beside the
project. Three additions, each marked `Tropos` in the file: a config's
`contextOptions` (the built app's CSP refuses the emulator, so the rig sets
`bypassCSP` as `playwright.config.ts` does), its `initScript` (the page's
clock) and its `ready` (Firestore keeps a stream open, so the network is
never idle and the script's own wait would run to its timeout on every
page), with a `ready` that runs out of time reported as the page's error.
To update it, copy the skill's script over it and put the three back. `.prettierignore` keeps the formatter off it so that copy is a plain
diff.

The skill's `login` command opens a browser for a person to sign in
themselves, which a cloud session cannot show. `login.cjs` signs in the
emulator's fixture account instead (`TEST_USER` in `e2e/helpers/auth.ts`,
read from that file), and refuses any address but localhost. Never point
the rig at a real project or type a real sign-in into it.

## The first pass (7 December 2026)

Recorded on main at `b81bfcc`, 390 × 844, Slow 4G, the seeded fixture
account: 21 of the 50 signed-in pages moved while loading and 29 held
still; the six signed-out pages held still.

Recorded a second time the same day, after the emulator was seeded
again, 19 moved: Progress's Food page moved 0.105 the first time and not
at all the second, and an exercise's page 0.001 and then not. Which read
lands first changes from run to run, so one recording at 0 does not show
a page holds still. Record a page you are fixing more than once, and
compare a before and an after taken against the same seeded data.

After the fixes, the same 50 pages: 15 moved on a first visit, none by
more than 0.07 (0.48 before), and 9 on a later visit, none by more than
0.024. What is left on a later visit is the two pages not fixed
(Account's AI row and the review's story, 0.024 and 0.013), a routine's
page (0.006) and figures counting up.

The same day, on the owner's call: Account's AI row is drawn at once with
its two counts held, the review keeps its bars' row with one card, and
the sign-in form's first message takes the place of the line under the
heading on sign-in and on Save your plan.
