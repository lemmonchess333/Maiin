# troposfit.com: the website's design

Tropos is an iPhone app for people who run, lift or do both. The website
shows how a training week fits together and how much to eat alongside it.
The homepage pairs the sprinter at the starting line with “Your runs.
Your lifts. One plan.” The same single photo opens on a phone and a computer.

It was rebuilt on 24 December 2026 in place of the dark eleven-page site of
18 November (#3422). `research.md` beside this file is the research behind
the first one. Labels: **Decision** marks a choice made in the build and not
set by a lock, a rule or the owner.

## What the site is for

1. **Show the plan.** The first action, “Try a sample week”, leads to the
   planner. A visitor can try a race and a number of gym days, then explore
   the full plan or the app’s lifting, running and food screens.
2. **Be clear about availability.** Until release, show “Not on the App
   Store yet” as plain text. Omit the badge, store links and QR code.
   After release the publishing switch enables the store links.
3. **Say only what is true of the app on `main`.** Each claim has its source
   in the table under "Where each claim comes from". Figures are printed by
   the app's own code, never typed.

## The pages

| Address                                                              | What it is for                                                                                    |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `/`                                                                  | A sample week, app screens, Circles and the free and Pro comparison                               |
| `/lifting`                                                           | Every set starts from the last one, the plates, the muscle map, short days, sore joints, circuits |
| `/running`                                                           | One time sets every pace, the whole plan, a measured run, race day, segments, hidden ends         |
| `/food`                                                              | The target, logging by typing, what fits the rest of the day, recipes, the weight trend           |
| `/social`                                                            | Circles and meet-ups, segments, Spaces for races, challenges, the league, who sees what           |
| `/pro`                                                               | What it costs, the six things that change, the free week day by day, free and Pro by line         |
| `/race-plans`                                                        | All the plans side by side, the full sample week selector and races to aim for                    |
| `/race-plans/first-5k`, `/5k`, `/10k`, `/half-marathon`, `/marathon` | One whole plan each: every week and session                                                       |
| `/hybrid`                                                            | Lifting and running on one week, and what the research says                                       |
| `/bring-your-history`                                                | Which files the app reads, from which apps, and how to take everything out                        |
| `/tools` and four calculators                                        | Paces, one-rep max, calories, plates: the app's own sums                                          |
| `/help`                                                              | Answers under seven headings; `/support` is the same page and names `/help` as its copy           |
| `/about`, `/press`                                                   | Who runs it and how it treats people; facts, screens and logos to use                             |
| `/privacy`, `/terms`                                                 | The app's own pages in the site's header and foot                                                 |
| `/pro/information`, `/pro/buy`, `/account`                           | Only with the owner's switch, below                                                               |
| anything else                                                        | One of the app's own addresses shows Home (`/upgrade` shows Pro); the rest is a real 404          |

`src/website/sitePages.ts` is the one table the routes, the build, the
sitemap and the checks all read.

## The example runner

One runner, everywhere: 65 kg, 168 cm, 34, a full gym, about an hour a day,
a last 10K of 55:00, two lifts and three runs, ten weeks to a 10K. The told
week is **week 6 of 10**. The 10K plan is free to race day. Race plan
pages show the example with two lifts. If a visitor selects a different
number on Home, the link explains which example opens.

`npm run website:plans` runs the app's own planner and season simulator and
writes `src/website/data/` (the week, four race plans, sixteen planner weeks,
every pace from 35:00 to 80:00). Without the switch the same test compares,
so a change to the engine that alters a printed week fails and asks for the
command. **Read the diff before committing it**: these are the numbers the
site promises, and sentences lean on them.

The people in the photographs are models. No line may read as if the runner
is one of them, and the runner has no name and no "she" on a page.

## The look

- **Dark purple throughout.** `website.html` sets the dark theme before
  first paint. `src/website/styles/site.css` sets the website’s palette
  for the page, raised sections, headings, controls and charts. The app
  keeps its own theme settings. Link previews use the website’s palette.
- **Two faces.** Barlow for every sentence. Archivo's wide italic names a
  thing and never a sentence: a day, a sport, a session, Pro. The big names
  are drawn outlines (`CoverWord`), so each fills its column at every width
  before any font has arrived, and a screen reader hears plain text.
- **Type** at 1440 and 393 px. The home headline is 100 and 56 px, with
  “One plan.” in lavender. Other pages use headings up to 88 and 48 px,
  body text at 17 px and small print at 14 px.
- **Sport colours.** Lifting is purple, running coral and food orange. Use
  the `-strong` step for text and white for the primary action. The header
  has a white lockup and the sport and plan links, including Social.
- **One drawing for one figure.** A plan is `PlanGrid` (or its rows alone, on
  Pro), a plan's weeks are `PlanSkyline`, a muscle's week is `MuscleBars` and
  a pace is a band on `PaceLadder`'s line, wherever they are drawn and always
  in the same colours. A plan's weeks hold its lifting as well as its runs.
- **A page ends in its own way.** `GetTheApp` has no default title: each page
  gives one, and most give it one drawn thing of the page's own.
- **Each race distance has one section nobody else has** (`TheTest.tsx`):
  the repeats beside the race for 5K and 10K, every long run for the half,
  and the hours for the marathon.
- **Photographs** are the app's own covers, re-cut from the originals at the
  sizes the site draws them (`scripts/website/sitePhotos.ts`). A photograph
  may carry its sport's tint over its empty side, and words over one are
  measured at their worst patch.
- **Sample week.** The app’s printed planner supplies the seven days, including
  both sessions on double days. Home offers four races with two, three or
  four lifts. Race Plans also offers runs alone or lifts alone. Keep the
  day addresses (`#monday` through `#sunday`) on the corresponding rows.
- **Inside the app.** The three sport choices change the question, the real
  capture and its link together. The Circles example uses a cropped meet-up
  screen. Pro prices and the trial length come from the shared price table.
- **The shared card** on Social is the app's own, drawn from the told Monday
  by `scripts/website/sharedCard.ts`; a test holds its words to the week.
- **App screens** are captures of the real app on a made-up account that is
  the example runner (`src/website/screens/README.md`), shown as screens,
  or as a window onto part of one (`AppScreen`'s `from` and `shape`).
  **No phone is drawn**: Apple allows only the device images it supplies.
- **Space:** a 1248 px column; sections 128 px apart on a computer, 96 on a
  tablet, 72 on a phone. Grounds part the sections, so no line does.
- **Touch targets** are at least 44 px for controls, including the choices
  in the planner and the mobile menu.

The site loads none of the app's `Button`, `Toggle` or `Drawer`: they bring
haptics and native code a page has no use for. Its own controls
(`.site-button`, `Segmented`, `Choice`) are native elements, and axe measures
them in a browser on every page.

## Motion

- A press or a choice answers in 150 to 240 ms.
- A live part (the set logger or a pace) plays **once**, when
  half of it is on screen, for at most 8 s, and then offers "Play again".
  One that lasts more than five seconds has a "Stop" in the same place
  while it plays (WCAG 2.2.2); `siteMotion.test.tsx` fails one without it.
  `usePlayOnce` holds the rule: the finished state is the page's HTML, so it
  reads complete with no script, with Reduce Motion and before the script
  runs, and it is reset only while it is off screen below.
- Nothing loops, no text fades in on scroll, and nothing holds the scroll.
  `siteMotion.test.tsx` and `check:site` keep this.

## Words

The house voice (CODING_STANDARDS.md): observational, sentence case, no
exclamation marks, no em dashes. `scripts/website/prerender.test.tsx` reads
every built page for the banned words. The site also never says "unlimited",
"best", "only", "sync" (imports are files a person chooses), or that a
recorded person coaches a run (the two voices are made by AI).

### Where each claim comes from

| Claim                                                                                                                                              | Source                                                                                                                           |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Every session, weight, pace and minute of the example week and the race plans                                                                      | `scripts/website/plans/printPlans.test.ts`, over `src/test/sim/liftSeason.ts` and `runScheduler.ts`                              |
| Reps go up first, then the weight; last time beside today                                                                                          | The same season, `src/website/data/week.ts`                                                                                      |
| Plates a side; warm-up sets                                                                                                                        | `src/lib/plateMath.ts`, `src/features/program/warmupRamp.ts`                                                                     |
| Two to six lifting days; over 150 drawn exercises; sore joints change the lifts                                                                    | `docs/app-store/listing.md`; `src/website/lifting/figures.ts` counts and prints them                                             |
| Each muscle against its own weekly range                                                                                                           | `volumeModel.ts`, `volumeTargets.ts` (Hist7)                                                                                     |
| A missed lift waits for the next lift day; runs keep their dates                                                                                   | ADR-0002, `src/lib/layOutWeek.ts`, `src/lib/scheduledRunCompletion.ts`; printed in `data/changes.ts`                             |
| A lift the day before the long run is the one with the least leg work                                                                              | `src/features/program/overlapModel.ts` (Lift13)                                                                                  |
| After a half marathon nothing heavy for the legs for two days, after a marathon for five                                                           | `src/features/program/afterRace.ts` (`legFreeDays`); printed in `data/facts.ts`                                                  |
| Someone who can’t do a pull-up yet starts with an easier pull                                                                                      | Setup’s own question, `PullUpsQuestion.tsx`; `programLabels.ts` (`underFivePullUps`)                                             |
| A shorter session today; an easier one today                                                                                                       | `src/features/program/expressSession.ts`, `easierToday.ts` (`EASIER_LOAD_SHARE`)                                                 |
| Circuits of 10, 20 or 30 minutes; a second gym; your own exercises; saved routines                                                                 | App Store listing, Lifting; the circuits are printed by the app's own builder                                                    |
| Lifting only, or running only                                                                                                                      | `src/pages/Onboarding.tsx`; the lifting weeks on Home are `data/planner.ts`, printed by the app's planner                        |
| The first weeks back after a break are shorter and start with an easy run                                                                          | `src/features/program/returnWeek.ts`                                                                                             |
| A marathon plan's long run is kept to about three hours, up to 32 km                                                                               | `runScheduler.ts`; printed in `data/facts.ts`                                                                                    |
| Paces and predicted times from one race time                                                                                                       | `src/lib/runPaces.ts`                                                                                                            |
| New paces are offered after a faster run, not taken                                                                                                | `src/components/run/PaceInsightCard.tsx`                                                                                         |
| Race day: splits, gels, even or a faster finish                                                                                                    | `src/lib/raceStrategy.ts`, `RaceStrategySheet.tsx`                                                                               |
| 65 races in 15 countries                                                                                                                           | `src/features/spaces/spaceDefs.ts`, counted by `sitePages.test.ts`                                                               |
| First 5K: nine stages, two of three runs to move on, back one stage after three weeks away                                                         | `src/features/program/starterPlan.ts`                                                                                            |
| Segments against the people you follow                                                                                                             | `src/lib/segments.ts` (Run26 call 3)                                                                                             |
| The first and last 200 m of a shared run are hidden                                                                                                | `DEFAULT_CLIP_METERS` in `src/lib/shareCard/polyline.ts`, `PrivacySection.tsx`                                                   |
| Slower paces for a hot day; own intervals; routes; shoes; treadmill; a calendar file                                                               | `heatAdjustment.ts`, `customIntervals.ts`, `RoutePlannerSheet.tsx`, `shoeRotation.ts`, `TreadmillMode.tsx`, `planCalendarIcs.ts` |
| The calorie target and its macros, and that it counts the plan’s lifts and runs                                                                    | `src/lib/tdee.ts`, `macroConstants.ts`, `trainingActivityLevel.ts` (G1); the runner’s own level is read from the printed plan    |
| What a typed meal comes to; each food in the example log                                                                                           | `src/lib/nlFoodParser.ts` and the app's food data, run at build                                                                  |
| Free typing is read on the phone; Pro's by Google's Gemini                                                                                         | `Food.tsx` (`handleNLParse`)                                                                                                     |
| What fits the rest of the day; one shopping list; copy a meal within 13 days                                                                       | `finishMyDay.ts`, `groceryList.ts`, `copyDays.ts`                                                                                |
| Asked before a photo is sent; the only copy kept is on the phone                                                                                   | `aiConsent.ts`, `foodPhotoStore.ts` (Food9)                                                                                      |
| 15 reads a day on Pro                                                                                                                              | `src/lib/dailyAiLimits.ts`                                                                                                       |
| The target follows eating and weight after 14 days, on Pro                                                                                         | `src/lib/adaptiveTdee.ts`, `adaptiveTarget.ts`                                                                                   |
| More carbs on the days trained hardest, on Pro                                                                                                     | `src/lib/phaseNutrition.ts` (`getAdjustedTargets`)                                                                               |
| Three months of charts free, all of them on Pro; every session logged stays readable on both                                                       | `src/lib/historyAccess.ts`                                                                                                       |
| 5K and 10K plans free to race day; the first week of a person’s first longer plan free                                                             | `src/lib/racePlanAccess.ts`                                                                                                      |
| Readiness from training; on Pro also from sleep and heart rate                                                                                     | `src/lib/readiness.ts`                                                                                                           |
| £8.99 a month, £39.99 a year, 7 days free for new subscribers; an email two days before the free days end                                          | `src/lib/proPlans.ts`; `functions/lib/trialReminder.js`                                                                          |
| Circles of up to 8; meet-ups, repeats, pace groups, a reminder the day before                                                                      | `GOAL_SPACE_MAX_MEMBERS` in `goalSpaceTypes.ts`; `functions/lib/circleMeetups.js`                                                |
| The league: about 20 in a group, the share of your own plan, starts at 10 people                                                                   | `src/features/league/leagueRules.ts`, `league.ts`                                                                                |
| Challenges and their medals                                                                                                                        | App Store listing; Soc15; `public/medals/`                                                                                       |
| You approve followers; block and report; a session’s card opens in a browser until the session is deleted (30 days is for a day’s food and a week) | Polish2; S4; Soc17 (`functions/lib/sharedCards.js`, `SESSION_TEMPLATES`)                                                         |
| A planned rest day keeps the streak                                                                                                                | `src/features/streaks/restDays.ts`                                                                                               |
| Files from Strava, Garmin, Coros, Hevy, Strong, MyFitnessPal, Cronometer, Lose It!, Happy Scale, Withings and Renpho                               | `gpxImport.ts`, `workoutCsvImport.ts`, `nutritionCsvImport.ts`, `bodyweightCsvImport.ts`                                         |
| Lifting with running: muscle, strength, running economy                                                                                            | Schumann and others 2022, doi 10.1007/s40279-021-01587-7; Blagrove and others 2018, doi 10.1007/s40279-017-0835-7                |
| One-rep max as a range, and none past 15 reps                                                                                                      | `src/lib/analytics.ts`                                                                                                           |
| No goal weight under a BMI of 18.5                                                                                                                 | `src/lib/goalWeightPlan.ts`                                                                                                      |
| No adverts, and data is not sold                                                                                                                   | Privacy Policy                                                                                                                   |
| iOS 15.4 or later; operated by Myles Kennedy                                                                                                       | `IPHONEOS_DEPLOYMENT_TARGET`; Terms, section 12                                                                                  |
| Everything on `/pro/buy`, `/pro/information` and `/account`                                                                                        | `src/lib/webPlanInformation.ts`, `functions/lib/webSubscription.js`                                                              |

There are no ratings, user counts or press quotes, because there are none.

### Claims that wait for a phone

`src/website/claims.ts` holds four features only an iPhone can prove: the 3D
flight, the ghost, the two voices and runs read from Apple Health. Each is
off, and its section shows a fallback that is true today. A flag turns on in
the pull request that ticks its rows in `docs/qa/pre-launch-backlog.md`, and
`claims.test.ts` fails on one that is ahead of them.
`VITE_SITE_SHOW_ALL=on` draws them all in a build for the owner to look at;
the workflow that publishes never sets it.

The flight is in the app (#3938, 25 December 2026) with the light of the
run's own hour, a planned camera that slows for the fastest kilometre and a
video to share. No iPhone has shown it yet, so its flag stays off and the
site does not mention it. It also needs its film in `src/website/film/`
(`home/flight.ts`): with the flag on and no film, the finished run still
stands there.

Readiness from sleep and heart rate has no flag: the app's own Pro page
sells it today, so the site says the same. No phone has proven it yet, so the
backlog's row "Sleep and heart (Pro)" passes before anything is sold here.

### Before the App Store release

The App Store address answers 404 until the app is released, so the workflow
that publishes the site builds it with `VITE_BEFORE_RELEASE=on` until the
repository variable `APP_RELEASED` is `on`. Before release the badge gives
way to "Not on the App Store yet", the "Get the app" buttons and the QR code
are gone, the notes for an invite and a Space's link say to wait, and the
build refuses to sell Pro. The HTML itself follows: the line for a browser
without scripts, Safari's app banner and Pro's structured data name no
listing (`scripts/website/beforeRelease.test.ts`). The banner that
`publicPostPage` and `sharedCardPage` add is not switched: Safari draws none
for an app it cannot find. Standalone website builds default to the
pre-release state and keep card sales off even with a token. An explicit
empty value for `VITE_BEFORE_RELEASE` simulates the released site.

## Buying Pro on the website

Built, and **off**. Two switches in `deploy-hosting.yml`, both the owner's:

- `VITE_WEB_ACCOUNT=on` makes `/account`, `/pro/information` and `/pro/buy`
  exist. Off, they are the 404, nothing links to them and the build holds
  none of their code.
- `VITE_REVENUECAT_WEB_PURCHASE_TOKEN` lets `/pro/buy` take a payment. The
  token with the first switch off fails the build.

To stop selling, remove the token and leave the first switch on, so nobody
who has paid loses the way to cancel. The steps, in order, are in
`docs/iap/revenuecat-setup.md`; the data contract is in `docs/data-model.md`.

## How it is built

- **React, drawn at build time.** After the Hosting build,
  `scripts/website/prerender.ts` writes each page into its own HTML with its
  title, description, canonical address, preview tags and structured data.
  The page's script then takes it over and moves between pages without a
  reload. A page's own CSS is linked in its own HTML, so nothing paints bare.
- **The headline comes first.** Scripts are fetched at low priority behind
  the stylesheet, the fonts and the first picture (`pageHtml.ts`).
- **Home's HTML has no canonical address (Decision).** `publicPostPage`
  fills the same HTML with a shared post and removes the preview tags but
  not a canonical link, so one there would tell search engines that every
  shared post is Home.
- **Addresses have no trailing slash** (`trailingSlash: false`), so
  `/privacy`, the App Store listing's address, answers without a redirect.
  Firebase's `**` does not match a bare `/settings`, which is why the app's
  own addresses go to Home through one regex, held to `src/App.tsx` by a test.
- **No analytics and no third-party request on any marketing page.** The two
  pages that sign a person in load Firebase's sign-in, and only those pages'
  policy allows Google and Apple.
- **Only what a page names ships** from `public/` (`WEBSITE_PUBLIC_ART`).

## What is checked

`npm run build:hosting && npm run check:site`, which CI's `website` job runs,
opens every page as Hosting would serve it from 320 to 1440 px and fails on a
console error, a page wider than the screen, words printed over words, a missing picture, a request to
another host, content that jumps, anything axe finds, movement with Reduce
Motion on, a page that is empty without a script, and any failure to operate the menu, sample week, app screen selector
or price card by keyboard.

It also holds each page to a budget, gzipped: script 114 kB on Home, 101 on
Pro, 140 on the two sign-in pages and 96 elsewhere (React and the router are
72 of each); fonts 60; first pictures 150 on a phone (210 on Home,
which shows the app's own screen under the week) and 320 on a computer.
Lower them as pages get lighter; raise one only with the reason.

Lighthouse on 24 December 2026, mobile, two runs a page on the local Hosting
build, with its slow network applied for real and no extra slowing of the
processor. The machine was sharing four cores with other builds, and the
same pages scored higher in a quieter hour, so read these as a floor:

| Page            | Performance, busy | Performance, quieter | Largest paint, quieter |
| --------------- | ----------------- | -------------------- | ---------------------- |
| Home            | 75, 80            | 88 to 95             | 2.4 to 3.4 s           |
| Pro             | 96, 97            | 98                   | 1.8 s                  |
| Running         | 84, 93            | 94 to 96             | 2.4 to 2.7 s           |
| Half marathon   | 88, 94            | 97 to 98             | 1.9 to 2.1 s           |
| Food            | 87, 87            | 90 to 92             | 3.1 to 3.2 s           |
| Pace calculator | 90, 93            | 96 to 97             | 2.1 to 2.3 s           |

Accessibility, best practices and SEO were 100 on every run, and nothing
moved. The aim was a largest paint of 1.8 s; only Pro reached it here.
Measure the live site before tuning further: Hosting serves over HTTP/2 from
near the visitor, and the backlog has the row.

The measurements above predate the dark purple site. Use the current
`check:site` report for page heights, transfer sizes and layout shifts.

To look at a page, build it and open it in a browser at 1440, 768, 393 and
320 px. No captures are kept in the repo: the last set was five weeks out of
date and 5 MB.
