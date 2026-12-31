# Changelog

All notable user-facing changes to Tropos are documented here. The format is
based on [Keep a Changelog](https://keepachangelog.com/), and the project
follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- **What you add comes with you to a new phone.** Exercises you made, interval
  workouts you saved, rides and swims you logged and what each pair of shoes is
  for are kept in your account. What a phone already holds goes up by itself.
- **Report something without an account.** Support has a form by email, with a
  promise to act on intimate images within 48 hours. Settings has a Credits and
  licences page.
- **Reporting says what happens next.** You are told we got it and will look
  within 24 hours, with UK helplines when the reason calls for them.
- **You are told what was decided.** If something you shared is taken down, or
  put back, a notice says so and how to ask for another look. If you reported
  something, a notice says when we have looked at it.
- **Setup asks for kilometres or miles**, starting with the one your region
  uses, and keeps to it in your plan.
- **A retired pair of shoes can be used again.**
- **A rest clock you can open.** Tap the rest bar for the time left, large,
  with Skip and Undo.
- **A medal for your first saved lift**, and exercise drawings in your history.
- **Chest, waist and hip measurements** on Progress, seen only by you, and an eye
  button that hides your weight figures.
- **Take a minute** on a rest day: one minute of guided breathing.

- **Lifting and running share a plan.** Tropos looks for room between a heavy
  leg session and a demanding run. Train offers a lighter option when space is
  tight. You can keep the full workout.
- **Recovery counts.** Planned rest days count towards your streak. A day on
  illness hold protects it, and logging a meal that day still adds one day.
  The reason for a pause stays private.
- **An easier return to running.** Your first sessions back take account of
  time away and recent races. You can review a gentler stage before you start.

- **Saved workouts remain accessible.** History opens saved records, and changing
  accounts or workout routes clears the previous record and sharing state.

- **Choose lifting, running or both during setup.** Running-only plans skip
  lifting setup. Inspect the actual generated sessions before creating the plan.
- **Copy selected meals from yesterday.** Choose meals and adjust each portion
  within the existing sheet; totals update before logging and Undo affects only
  the meals just created. Food quick-add and meal-slot pills retain their styling.
- **Milestones link back to the session.** Earlier strength bests, recorded races
  and completed training blocks remain discoverable in the existing chronology.

- **Coming back to lifting is acknowledged.** After a week or more away,
  Home offers a short welcome back: pick up where you left off, or head to
  your programme and start with an easier session. It states how long it
  has been and nothing else — no missed-session count, no streak language —
  and it asks once per absence.
- **About once a month, the weekly check-in asks two questions about the
  app** — whether the plan made sense, and whether logging was easy. Both
  optional, on the check-in you already answer, and absent the other three
  weeks.
- **Notes you write during a session are kept.** A note typed against an
  exercise ("Level 8, 6.0 incline") now saves with the workout and shows on
  that session in History. Previously it survived closing and reopening a
  session but was discarded the moment you finished one.
- **History remembers what happened.** The Badges tab is now Milestones: your
  first workout, your first run, your best lift on each exercise and every
  badge you have earned, in one list newest first and grouped by month. The
  badge collection stays beneath it, so what is still in progress is still
  visible.

### Changed

- **A free run counts on Home.** Home shows it as done, with its distance and
  time, and opens it. On race day the button says "Start race", and afterwards
  Train tells you to rest.
- **A shorter session only when it helps.** "Time today" offers one when it
  saves a useful amount of time.
- **Progress and Lifting agree.** One count of the lifts that went up, and all
  14 muscles listed.
- **Distances follow your unit** in race choices, and UK races share one flag.
- **Typed meals ask when they had to guess.** Everyday UK foods get sensible
  calories, and nothing is saved until you say it's right.
- **Searching for a food online finds products again**, and a scanned product with
  no nutrition figures asks you to type them.
- **Calorie targets have a floor.** A learned target is never under 1,200 kcal, and
  a weigh-in in the underweight range ends a weight-loss plan.
- **One weight trend.** Home, Progress and your goal agree, and Progress says when
  you have reached it.
- **Restoring a backup adds only what is missing.** It is now called a Tropos
  backup, and says what it holds.
- **The Terms cover your 14 days to cancel**, and the Privacy Policy says how
  long a database backup can hold what you deleted.

- **Sessions share automatically once you say so.** The first time you finish
  a run or workout, the finish screen asks once: share with followers, share
  publicly, or don't share. After that each session posts with no sheet, and
  the finish screen says where it went, with Undo. Settings → Privacy changes
  the answer any time. The Settings choice had said "Shared automatically"
  since 6 September without anything being shared; it works again. The
  "Default visibility" setting, which nothing read, is gone.
- **Spaces show their members.** The weekly "Tropos Coach" question is
  gone. A space now opens on its name, its size and how many posts went up
  this week, with a small Join button beside them (Joined, once you're in;
  leaving asks first). A pinned Tropos Team note sits above the members'
  posts, and an empty space offers to share your last session with it
  already attached.

- **Shared routes keep privacy gaps.** Maps, share images, GPX exports and saved
  routes preserve disconnected sections. Sharing waits for confirmed privacy
  settings, and the post composer shows the route that will be included.

- **Run audio repeats less.** Cue phrasing varies between runs; pace alerts are
  capped per off-pace stretch and acknowledge a sustained return to the band.

- **Home keeps macro rings visible.** Protein, Carbs and Fat remain readable
  without opening Details. Existing training cards and water/weight readings
  use clearer alignment and wrapping within the same design system.
- **Workout finishes show the session first.** Duration, volume and sets sit
  beneath the title. Dated previous exercise notes can be explicitly reused.
- **Saved on this phone and synced are distinct states.** Completed workouts
  queue durable records and recover across programme changes without replacing
  the current plan. Pending changes remain visible after reconnect, with Retry
  for workouts that need attention.

- **The bottom navigation floats above the page.** A compact frosted capsule
  keeps all five labels visible, with a clear purple selected tab. Solid
  fallbacks support reduced transparency and browsers without backdrop blur.

- **Logging water no longer pops a confirmation.** The card already shows
  it: the number and the fill both move as you tap. The toast covered the
  screen below for five seconds and offered an Undo that the minus button
  next to the plus already does in one tap.

- **Clearer wording across the app.** Errors now say what failed and what to
  do in two short sentences instead of joining them with a dash ("Couldn't
  save. Check your connection and try again."), and paired facts use the
  same middot the rest of the app uses.

- **The app opens faster, especially on a phone.** Signing in used to
  download the whole app before the login screen appeared — the workout
  programme engine, the exercise database, the run scheduler, and the
  entire offline database engine — none of which it needs to show you a
  login form. On a mid-tier phone on 4G that is about 1.3 seconds off the
  first screen, and half as much to download before anything shows.

- **Buttons, labels and titles now read consistently.** Capitalisation was
  a coin-flip across the app — "Delete Account" beside "Block user",
  "Height Unit" beside "Body weight unit" — sometimes on the same screen.
  Everything is sentence case now, except names: Performance Index,
  Progress Vault, Weekly Review, and real-world names like Privacy Policy
  and Apple Health.

- **Home no longer shows a zero while it is still loading.** Today's
  calories and macros wait for your meals to arrive instead of briefly
  reading "0 eaten", which was indistinguishable from having eaten nothing.

- **Security audit (2026-09-07):** re-check the active account before every offline queue replay; keep callable and food-analysis requests within the configured emulator/project boundary; constrain server-written comment avatars to supported origins; escape formula-like content in CSV exports. Added HTTP authentication/authorisation regression tests and a deployed-source verification step for comment functions.
- Updated compatible Functions dependencies to clear high/critical advisories, made that audit a blocking CI check, and installed releases from the tested lockfile.
- Security follow-up: release builds reject App Check debug tokens; the web CSP permits only the required reCAPTCHA paths. Unused PWA build packages are removed, artwork tooling uses patched Sharp directly, and CI checks development dependencies for high/critical advisories.
- Security release checks now compare active Firestore and Storage Rules source with the tested checkout. A mismatch or missing access fails verification; the Storage approval gate remains in place.

- Setup has five named chapters, an early interactive draft week, a spinning weight scale with direct typing, and an editable plan review. Goals and limitations require explicit choices; free running stays unscheduled, and nutrition clearly starts at maintenance.
- Home puts today’s training and logging first, then the weekly performance ring. Food brings the composer and usual meal into view sooner, below the calorie ring and macro breakdown, with the full detail still in Details.
- The meal slot you are adding to is a filled orange pill again, on Food and when editing servings.
- Today's session says why it exists in one short line instead of a wrapped sentence.

- Weigh-ins use a spinning scale dial with a fixed pointer, precise tenths, direct typing and keyboard adjustment.

- Water offers the last three sizes used on this account. Weigh-ins support kg, lb and stone, retain conversion precision and offer dates within the last 30 days.
- Food shows your usual meal without focusing the composer, remembers portions and meal slots, previews copies, and queues offline entries with a five-second Undo. Examples prefill the composer without logging.
- **One workout finish.** Saving keeps the completion screen open with programme progress, the next session and explicit share/reminder actions. Strength recognition compares estimated bests; a first rep range is labelled separately. Set PR toasts, the circular rest timer and the plateau prompt are removed, and pending badge reveals survive a reload per account.
- Reminders skip meals and sessions already logged today. Local streak reminders
  yield to push consent, respect quiet hours, and expire after one day. Reminder
  wording is neutral; Settings lists the activity tray types without controls.
- Planned lift and run cards explain today’s session from programme state. Home,
  the lift week row, and the training block share one week-and-focus label.
  Nutrition phase no longer appears in the lift week row.

- **Readability pass across the whole app.** Secondary text is slightly
  darker in light mode and slightly brighter in dark mode, tuned so every
  caption clears accessibility contrast on the surface it actually sits
  on. The dozens of small labels that previously rendered too faint —
  badge progress, challenge milestones, analytics verdicts, deload
  advisories, chart deltas — are now legible in both themes.
- **Warnings look like warnings.** Cautionary messages (deload
  suggestions, injury flags, form cues, off-route alerts) now use a
  distinct amber, separate from the orange that marks food and calories —
  previously the two were the same colour.
- **The live run screen is easier to read on the move.** Stat labels and
  run controls moved up from 8–9px to a consistent legible size with
  proper contrast, and the stats panel now has two positions — compact
  bar or expanded — instead of three, removing a middle stop that showed
  nothing extra.
- **One date and one unit style everywhere.** Dates render day-first
  ("22 Aug", "Saturday 23 August") regardless of the phone's region —
  previously several screens (and shared workout images) showed the
  American order on US-region devices. Units are consistently spaced
  ("60 kg", "5.2 km", "400 m").
- **Small layout fixes.** Horizontal carousels (Spaces, Races) no longer
  pin their first card flush to the screen edge; the duplicate
  "Performance" label on Home is gone; PR trophies use one consistent
  gold; badge and challenge tier colours stay on the artwork instead of
  making text unreadable.

### Important — sync before updating

- **Offline changes queued by an older version are discarded when you update.**
  Offline logging is now scoped to the signed-in account, so on a shared
  device one person's pending changes can no longer be uploaded under
  someone else's account. The trade-off is one-time: anything still
  waiting to sync from a **pre-update** version can't be safely attributed
  to an account, so the updated app discards it rather than guess. If
  you've logged food or sessions while offline, open the app online once
  (so the queue flushes) before installing an update. Changes queued by
  the updated app survive future updates normally.

### Fixed

- VoiceOver goes into a sheet as it opens and back to the button you pressed
  as it closes. A new page starts at its heading, going back returns you to
  the row you left by, and the feed can be read a post at a time.
- Changing your running days keeps a long run or faster session you have
  already done, a race always shows on its own day, and the week you join counts
  a workout done on a rest day.
- Pro that renewed while the app was closed comes back by itself. Pro bought on
  another Tropos account says so, and no longer says the purchase failed.
- Photos and names a moderator takes down go from old posts and comments too.
- A new name is saved when you go straight back.
- A run cut short by a crash or a flat battery waits up to 7 days for you to
  save it, and a very long run saves.
- Trimming a run takes off only what you trim, also when it passes a place you
  keep private, and splits in miles are right.
- Weights, distances and food figures take a comma or a point, whatever the
  phone's language.
- With Precise Location off, a run says which phone setting to change.
- A workout finished long after its last set offers to end at that set.
- VoiceOver reads the figures on a live run, says GPS lost and found once each,
  and no longer reaches the page under a finished workout.
- Run messages stay above the buttons, and the labels at the top of the map no
  longer cover each other.
- Text boxes and the run's captions grow with the phone's text size, and the
  coral buttons are easier to read.
- Resetting your programme keeps your calorie goal as it is, and correcting a
  saved workout moves your next weights after a change of goal too.
- Home and Train give the same weight in pounds, and a badge you opened on the
  finish screen does not come back.
- Props you have given stay given: the finish screen's prompt no longer takes
  them back, and nor does trying again on a Space post after a lost connection.

- **Typed food portions log the right amount.** 36 built-in foods held
  per-100 g figures under a smaller serving, so a typed portion scaled
  against the wrong weight: "150g chicken breast" logged 291 kcal instead
  of 248, and spinach and courgettes came out far too low. Most meat and
  fish, tofu, cottage cheese, peas, ice cream and hummus now name 100 g;
  counted servings keep their count with figures for that weight; crisps
  no longer claim 274 kcal for a 28 g bag.

## [1.2.0] — 2026-06-11

Two feature arcs: **Partner Streaks** (train consistently with a friend) and a
**solo-first Social tab** that's designed for day one, with social features
that switch on as your network grows.

### Added

- **Partner Streaks.** Pair up with a friend you both follow and build a shared
  streak that grows every calendar day you _both_ log a workout or run.
  - Start (or end) a streak from any mutual-follower's profile — no requests or
    approvals.
  - One automatic **freeze per partner, per week** bridges a single missed day
    so an off day doesn't wipe a long streak.
  - Keep separate streaks with up to **5 partners** at once.
- **Solo-first Social home.** New members with no partners or crew now land on a
  curated stack instead of an empty feed: a partner-streak invite, the monthly
  global challenge, a share-your-training card, and a crew invite.
- **Monthly global challenge — "Hybrid Hero".** A challenge you can win solo,
  against a target number rather than friends. Kilometres run **and** kilograms
  lifted both count toward one monthly goal; one-tap join; progress comes from
  the sessions you already log. Once a challenge has **50+ athletes**, you'll
  see your percentile ("top 40% this month").

### Changed

- **Social features now activate with your network**, so nothing reads as
  half-empty:
  - Your **Following feed** appears once you follow **3+** people.
  - **Crew leaderboards** unlock at **3+** crew members (an invite prompt shows
    until then).
  - **Athlete leaderboards** appear at **20+** active athletes and always show
    your _neighbourhood_ (the athletes just above and below you) with your
    percentile — never a giant global ranking.

### Fixed

- The **Autumn Push** seasonal challenge now accrues progress correctly (it
  previously declared a hybrid score but never advanced).

[1.2.0]: https://github.com/lemmonchess333/Maiin/releases/tag/v1.2.0
