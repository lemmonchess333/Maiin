# Pre-launch QA backlog

**The launch gate is `docs/qa/launch-list.md`.** It holds the checks that
must pass before the App Store submission, 48 of them cut from this file on
29 November 2026, each naming the headings here it came from, and the ones
added on 30 December 2026. Every other open row is
after-launch work: tick it when a run proves it, as before. Rows that triage
found obsolete are ticked with what replaced them. `docs/qa/testflight-script.md`
(17 October) is the older ordering, superseded by the launch list.

Moved here from CLAUDE.md, which points at this file. Sections it names
without a file ("the Cloud Functions deploy gotchas", "the Food9 lock",
"the plan-file lock rule") are in CLAUDE.md.

Manual checks deferred from work that already shipped to a feature branch. Burn down before launch — automated tests + tsc + lint cover the basics, but these need eyes on a real device or production-like environment.

## The iPhone's own tab bar (DESIGN_DECISIONS §14z, 19 December 2026)

On iPhone the five tabs are UIKit's `UITabBar` (`TroposTabBarPlugin.swift`),
driven by the page (`NativeTabBar`). Unit tests pin what the page sends and
what a tap does, and the iOS Simulator run on the pull request showed the
bar; what only a phone shows is how it feels in the hand.

- [ ] **It is the system's bar.** On iOS 26 or later, Passing: the bar is
      the system's glass with the selection capsule; on iOS 18 the
      system's frosted bar. Our five icons, outline when closed and filled
      when open, in the label colour; no tab lit on Settings or `/upgrade`.
- [ ] **Taps.** Passing: a tab opens at once; tapping the open tab
      scrolls its page to the top, and on Social refreshes the feed; from
      a page under a tab (Train's plan) its tab goes back to Train.
- [ ] **It steps aside.** Passing: it goes on a pushed page (Settings, a
      workout, a run's page), while the keyboard is up, on the run screen
      and on Pro, and while any sheet, dialog, the camera or the guide's
      card is open; it comes back when they close, with no gap or overlap
      at the foot of the page and the mini bar of a live session just
      above it.
- [ ] **Social's dot.** With something unread in the tray, Passing: a
      small dot in the label colour on Social, and VoiceOver reads
      "Social, new activity, tab, 4 of 5".
- [ ] **Theme and text size.** Passing: switching Light and Dark in
      Units & appearance turns the bar with the page; at the largest
      accessibility text size a long press on a tab shows its name large.

## What fits the rest of today (18 December 2026)

Food offers up to three of the person's own foods at portions that fit
what today has left (`src/lib/finishMyDay.ts`; GLOSSARY "What fits").
Unit tests pin the rules and the page, and the emulator rig showed the
row and the list in both themes and at 320 px with double-size text. What
only a real diary shows is whether the foods offered are ones a person
would want.

- [ ] **A real week's suggestions make sense.** On an account with seven
      or more days of food logged, open Food late in a day with 150 kcal
      or more left. Passing: "What fits today?" is under the meal
      box, and never on the page with "Your usual", its list holds foods you
      really eat at portions you would really have, none already logged
      today, and Log adds the food at that portion with an Undo toast.
- [ ] **It stays out of the way.** Passing: no row on a morning with
      most of the day still to eat, none once under 150 kcal is left or
      the day is over its target, and no notification at any point.

## Barcode on iPhone: Apple's scanner only, never the old screen under it (17 December 2026)

On an iPhone with Apple's scanner (VisionKit), Barcode is Apple's full-screen
scanner alone. `FoodCameraModal` used to draw its own barcode screen under it
(frame, "Point at a barcode", the moving line, library and flip buttons, and a
free account's locked Meal and Label tabs), which the owner met on build 32
whenever Apple's closed. Now the sheet under it is the plain dark stage, one
native scan is asked for at a time and its answer is never dropped, and a camera
that cannot be had closes with "Couldn’t open the camera" rather than falling
back to that screen. Unit tests pin the web side; the native plugin's changes
(the next sheet waits for the last one to go, a refused sheet is answered, the
camera restarts after leaving the app) only a phone shows.

- [ ] **Close goes back to Food.** On a free account, tap Food's scan button:
      Apple's scanner opens. Tap its close button. Passing: you are back on
      Food, with no "Point at a barcode" screen at any point, opening or
      closing.
- [ ] **A product scans and logs.** Scan a packet's barcode. Passing: the
      product's sheet opens over Food with no scanner screen left behind.
- [ ] **Leaving the app mid-scan.** Open the scanner, swipe to the app
      switcher (or open Control Centre), and come back. Passing: Apple's
      scanner is still there and scanning; close returns to Food.
- [ ] **Pro: back to the mode you left.** On a Pro account, open the scanner
      on Meal, switch to Label, then Barcode, and close Apple's scanner.
      Passing: the scanner is on Label with its live camera.

### Apple's scanner screen: the box, Type the number, the mode switch (17 December 2026)

Apple's screen now has what the reference food apps draw around their
scanners (MyFitnessPal, Yazio, Lifesum, MacroFactor, Cal AI): a box with "Line
up the barcode in the box" under it, read only there; Type the number at the
foot, with the same check as `src/lib/barcodeNumber.ts`; and, for Pro, the
camera's Meal / Barcode / Label switch above it. The Swift has no simulator
path (VisionKit needs a real camera), so only a phone shows any of it.

- [ ] **The box.** Open the scanner. Passing: a rounded box with dimming
      around it and "Line up the barcode in the box" under it; a barcode held
      in the box scans, and one held at the screen's edge, outside it, does
      not.
- [ ] **Type the number.** Tap Type the number and type the digits under a
      packet's barcode. Passing: the product opens as from a scan. Type one
      digit wrong first: the box stays, saying "That number doesn’t match a
      barcode. Check the digits." Cancel goes back to scanning.
- [ ] **Pro: the switch.** On a Pro account, open the scanner on Meal and tap
      Barcode. Passing: Apple's screen shows Meal / Barcode / Label with
      Barcode chosen; tapping Label goes to the Label camera. On a free
      account the switch is not there.
- [ ] **Large text.** With the largest text size in Settings, open the
      scanner. Passing: the hint, the switch and Type the number all fit, none
      under the box.
- [ ] **Closing goes straight back to Food.** Open the scanner from Food's
      camera and tap its X. Passing: Apple's screen slides away onto Food, with
      no black screen and second X on the way (build 33 showed both for a
      moment). Scan a packet: Food says "Fetching nutrition…" and the product
      opens.

### Train's scrolled header stays on Train (18 December 2026)

Since #3874 keeps the five tabs mounted, a scrolled Train left its "Train"
pill, Start and the fade under them over Home, Food, Social and Progress,
cutting off their tops (TestFlight build 33). The bar is portalled out of the
tab, and React hides a kept tab without reaching it; `PageShell` now hides it
with its tab. The rig and `PageShell.test.tsx` show it; a phone confirms.

- [ ] **Tops stay whole.** On Train, scroll down until the "Train" pill shows,
      then tap Home, Food, Social and Progress. Passing: each page's own top
      (Home's date, Food's Today, Social's Together / Feed, Progress's title)
      shows, with no "Train" or Start pill over it.

## Food text box on iPhone: no mic button, keyboard dictation works (#3842, 13 December 2026)

The iPhone app has no microphone permission declared (`NSMicrophoneUsageDescription`),
so `useVoiceFoodInput.ts` hides the custom mic button on native iOS and leaves
voice entry to iOS's built-in keyboard dictation key. Unit tests pin the native
flag; only an iPhone shows the keyboard bar and dictation landing in the field.
Needs a TestFlight build from `#3842` onwards.

- [ ] **No mic button, keyboard dictation logs a meal.** On an iPhone, open
      Food and focus the meal text box. Passing: no microphone button appears
      inside the Food composer; tapping the iOS keyboard's dictation key types
      the spoken meal into the box, logging closes the keyboard, and the meal
      saves cleanly.

## The recorded coaches (23 December 2026)

Two recorded voices call runs and circuits, cut out of one sound file each in
the app by `TroposRunAudioPlugin.playClips`, in one queue with the phone's own
voice. Unit tests cover the choice, the queue and the hand-over on the web
side; only an iPhone plays them. Needs a TestFlight build from this change
onwards.

- [ ] **The first run asks who is coaching, and each voice can be heard.** On
      an account that has never chosen, tap Start on a run. Passing: "Who's
      coaching you?" opens, each play button plays that voice through the
      speaker or earphones with the ring switch on silent, and Start run goes
      into the 3-2-1 with the voice chosen.
- [ ] **The coach speaks with the screen locked and music playing.** Start
      music, start a run, lock the phone and cover a kilometre. Passing: "Go."
      and the split are the coach's voice, "1K. Pace 5:44." runs as one
      sentence after another with no gap that sounds like a fault, music
      lowers under it and comes back.
- [ ] **A line nobody recorded is said by the phone, in its turn.** Make a
      circuit with a move you named yourself and start it. Passing: that
      move's lines are the phone's voice, the rest the coach's, never both at
      once.
- [ ] **A phone call during a line does not stop the coach for good.** Call
      the phone as a split is read, hang up, and cover another kilometre.
      Passing: the next split is spoken.

## Guided runs (23 December 2026)

The coach talks a whole run through, off the run's clock, from small files of
their own (`bright-runs.mp3`, `warm-runs.mp3`). Unit tests cover the timing,
the giving way and the choice, and the rig plays them on the web; only an
iPhone plays them locked. Needs a TestFlight build from this change onwards.

- [ ] **Locked, over music, for the whole run.** Start music, pick Easy half
      hour on Start a run, start it, lock the phone and run it. Passing: a
      line within 20 seconds of the start and one every two or three minutes
      after, in the coach's voice, at the level of the splits; music lowers
      under each and comes back; no line is on top of a split.
- [ ] **It waits with the run.** Pause for two minutes between lines, then
      stand still until auto-pause stops the clock. Passing: nothing is said
      while the clock is stopped, and the next line comes when the clock
      reaches it.
- [ ] **No signal.** Flight mode on, Wi-Fi off, start the same run. Passing:
      the lines are the coach's voice, not the phone's.
- [ ] **The other two.** Gentle start, and Steady with a push, each to the
      end. Passing: the coach's voice throughout, and the push called at 16
      minutes and over at 20.
- [ ] **On a treadmill.** Start it on the treadmill and leave the screen on.
      Passing: the lines come as outdoors. With the screen locked, note
      whether they stop: a treadmill run has no GPS to keep the app awake.

## iPhone background run audio, keyboard inset, and left-edge swipe-back (16 December 2026)

`TroposRunAudioPlugin.swift` speaks run cues via `AVSpeechSynthesizer` with
`UIBackgroundModes` `audio` + `.playback`/`.voicePrompt`/`.duckOthers` so music
ducks and restores cleanly even with the screen locked. `TroposBridgeViewController.swift`
forwards UIKit keyboard overlap into `--keyboard-inset` + `tropos:keyboardinset`
for sheets, dialogs, and pinned composers, and `useEdgeSwipeBack` handles
left-edge swipe-back on pushed routes. Unit and wiring tests cover the bridges;
confirm all three on a physical iPhone TestFlight build.

- [ ] **Run voice cues speak with screen locked and duck music cleanly.** Start
      Spotify or Apple Music, start an outdoor run with audio cues on, lock the
      phone, and cover a split marker (or 500 m cue). Passing: the cue speaks
      clearly while locked, music lowers smoothly under the cue, and music
      returns to full volume once the cue finishes (never permanently paused).
- [ ] **Native keyboard lifts sheets, dialogs, and comment composers.** Open a
      BottomSheet with inputs (custom food, recipe builder), a Dialog, and an
      activity post's comment bar (`/activity/:id`) on an iPhone and focus an
      input. Passing: the focused field and Save/Send button stay visible above
      the keyboard and return cleanly on dismiss.
- [ ] **Left-edge swipe-back works on pushed screens and stays off live runs.**
      Open Settings → Profile, Exercise history, and a Run detail screen, then
      swipe right from the left edge. Passing: each pops back with a light
      haptic; left-edge swipes during a live run or active workout do not leave
      the session.

## A haptic for each moment (5 December 2026)

Every haptic used to reach the iPhone as Capacitor's `vibrate`, which
starts a new haptic engine each time and buzzes at full strength for the
length asked: a 10 ms tick was a hard buzz, and the rest timer's two
pulses one long one. `TroposHapticsPlugin.swift` now plays each moment's
own shape on one Core Haptics engine (`src/lib/hapticPatterns.ts`), presses
through UIKit's prepared generators, and plays one haptic for calls made in
the same moment. The unit tests pin what is asked for; only a phone shows
how it feels. Needs a TestFlight build from this change onwards, with
System Haptics on (Settings → Sounds & Haptics).

- [ ] **Each moment feels different.** In a workout: log a set (a dull
      clunk and its rebound), get a new best (three rising taps and a
      shimmer), let a rest run out with the phone in a pocket (two firm
      pulses), finish and save (a heavy landing that rolls off). On a run:
      the 3, 2, 1 (crisp clicks), Go (a knock and a short rumble), a hard
      interval (three hard knocks) and a recovery (a soft swell), then hold
      End (a buzz that swells under the finger until the run ends).
      Passing: each is felt, none is the old long buzz, and no moment
      plays twice.
- [ ] **Presses are light.** Switch a Settings toggle, change a segmented
      control (Progress's range), pick an exercise's chip and an RPE in a
      workout. Passing: a small click each, never a buzz.
- [ ] **Still felt after the app sleeps.** Leave the app in the background
      for five minutes, come back and log a set. Passing: the clunk is
      felt on the first tap (the engine restarts itself).
- [ ] **Silent where it should be.** System Haptics off. Passing: nothing
      is felt, and nothing else changes.

## The workout, one set in hand (DESIGN_GUIDE §14u, 5 December 2026)

A lift shows one exercise at a time: its drawing, its sets as chips, the
set in hand's weight and reps between minus and plus, and one Log set
button at the foot. A session opened from Start counts 3, 2, 1 over the
first set; the rest timer takes the drawing's place. Unit tests and the
emulator journeys log whole sessions through it; only a phone shows the
sizes under a thumb, the count-in's haptic and the keyboard over the
steppers. Needs a TestFlight build from this change onwards.

- [ ] **Start counts in, once.** From Train, Start a lift. Passing: 3, 2,
      1 over the screen, a knock on Go, then the first set in hand; a tap
      on the count goes at once. Close the app mid-session and open it
      again: the draft resumes with no count. Open a saved routine: it
      counts in too.
- [ ] **A whole lift with one thumb.** Log every set of a programme day,
      changing the weight with plus and minus on one set and typing it on
      another. Passing: the button reads the set and its load ("Log set 2
      · 60 kg × 8"), the keyboard never covers the figure being typed,
      each logged chip pops its check, the rest ring replaces the drawing
      and Next exercise and Finish workout follow in turn.
- [ ] **Out of order and corrected.** Tap set 3's chip and log it before
      set 2; tap a done chip, change its reps and its type (Change set
      type). Passing: each lands on the set chosen, and Undo takes back
      the last one logged.
- [ ] **Large text.** Settings → Accessibility → Larger Text at the
      largest standard size. Passing: the name, the steppers and the Log
      button fit at 320 pt wide (an iPhone SE) without clipping.

## The design pass: how things move (DESIGN_GUIDE §8 and §14v, 6 December 2026)

Everything that moves takes one of three curves and two springs
(`src/lib/motion.ts`), a session's line on Home and Train carries its
mark as a glyph in the words, and the recap's figures take their job's
colour. Unit tests hold the curves and the markup, and the emulator
frames show the still screens; only a phone shows how a press, a sheet
and a reward feel in the hand. Needs a TestFlight build from this change
onwards.

- [ ] **A press answers at once.** Tap Start workout, a tab, a day on
      Home's week and a row in Settings. Passing: each dips the moment
      the finger lands and comes back without a wobble; nothing feels
      like it waits before it moves.
- [ ] **Sheets and selections.** Open and drag down a sheet (a day's
      sheet on Train, Food's serving sheet), tap between days on Train's
      unified week strip, and toggle a switch in Settings → Notifications. Passing:
      the sheet rises quickly and settles with no bounce, a sheet let go
      halfway settles from where it was, and the selected pill and the
      switch's thumb glide across.
- [ ] **Only rewards bounce.** Finish a lift with a new best, and open a
      waiting badge from Home. Passing: the badge and the new best land
      with one small bounce; no button, card or sheet on the way there
      bounces.
- [ ] **The session's line.** Home and Train on a lift day and a run
      day, in both themes, on an iPhone SE and a large phone. Passing:
      the small drawing stands on the card with no box behind it, the
      line under the lift's name starts with a small arrow or equals
      sign, and the name and load fit one line at the default text size.
- [ ] **The review's colours.** Open the Weekly review after a week with
      lifts, runs and food. Passing: kg lifted reads in lifting's
      purple, the distance in running's coral, the food days in food's
      orange, the session count in the text colour, each easy to read in
      both themes outdoors.
- [ ] **The welcome in light mode.** Set the phone to light, sign out
      and open the app. Passing: Get started is a light pill with dark
      words on every photograph as they change, never a dark pill that
      is lost on one.
- [ ] **Save your plan with the keyboard up.** Go through setup signed
      out on an iPhone SE and a large phone. Passing: Save your plan
      opens under the review's photograph with its title on it; tapping
      Email and then Password brings each field above the keyboard, and
      Create account can be reached without closing the keyboard first.
- [ ] **The chosen plan on the trial offer.** Reach the trial offer at
      the end of setup in light mode, and tap each plan. Passing: the
      chosen plan has a dark outline on a white card and the other a
      faint one; neither looks greyed out.

## The first run and the selected tab, as called (DESIGN_GUIDE §14w, 6 December 2026)

Seven calls the owner made from the first-run frames: the selected tab is
grey, sign-in holds one filled button, setup says where you are on its
bar alone, the health agreement's Not now is at the foot, Train's switch
leads its header, Progress before the first session draws the person's
own week, and the trial offer shows a meal photo being read. Unit tests
hold each and the emulator frames show them at 393 and 320 px in both
themes, in Chromium. A phone shows WebKit, daylight and the loop moving.
Needs a TestFlight build from this change onwards.

- [ ] **The selected tab outdoors.** Progress (Overview and Bests, and the
      range), Social (Together and Feed) and the exercise picker's chips, in
      both themes, in daylight. Passing: the chosen one is plainly the chosen
      one at a glance, and on Train Start workout is the only white or black
      pill.
- [ ] **Sign-in and Save your plan lead with Apple.** Signed out, open
      Sign in, then go through setup to Save your plan. Passing: Continue
      with Apple is the one filled button on each, Google's and the email
      form's own are outlined, and each still reads as a button to press.
- [ ] **Setup's bar.** Go through setup as a lifter and as a runner.
      Passing: the bar's segment for the chapter in hand grows with each
      Continue and shrinks with each Back, the header shows the chapter's
      name alone, and with VoiceOver on the bar reads "About you, step 2
      of 3".
- [ ] **Not now on the health agreement.** Reach the agreement in setup
      on an iPhone SE and a large phone, at the default and the largest
      text size. Passing: Not now is the last thing on the screen, under
      Back and I agree, in reach of a thumb, and tapping it shows what
      declining means, as before.
- [x] **Train's Run tab for a free runner.** Superseded by #3863 (15 Dec
      2026): Train's Lift/Run segmented switch was replaced by the unified
      hybrid week strip (`UnifiedTrainWeekStrip`) and `+` quick-start sheet.
- [ ] **Progress on day one, early and late in the week.** Make an
      account on a Monday or Tuesday and open Progress; make another on
      a Saturday or Sunday (or move the phone's date) and open it.
      Passing: the first shows this week with today's letter marked and a
      bar on each day Home's week shows a session; the second says "Next
      week" over the days from Monday, with no letter marked; the bars
      and the count match Home's week card each time, and the bars rise
      once, from Monday on (still under Reduce Motion).
- [ ] **The trial offer's meal photo.** Reach the trial offer at the end
      of setup on an iPhone SE, a standard and a large phone. Passing: a
      line passes down the photograph and "720 kcal" shows, about every
      seven seconds, without a stutter while the page scrolls; under
      Reduce Motion the photograph and its figures stand still; at the
      largest text size the photograph gives way and the list takes the
      width; and Start free trial, its price line and Not now are on
      screen without scrolling on each phone.

## Screens that hold still while they load (DESIGN_GUIDE §10a, 7 December 2026)

What arrives late no longer moves what is already drawn on Home, Train,
Progress and Social. It was measured in a desktop browser at phone size
on a slow connection (`docs/agents/layout-shift-rig.md`). A phone has the
launch animation over the first Home, its own text sizes, the keyboard
and its own copy of the data, none of which the rig has. Needs a
TestFlight build from this change onwards. Do these on mobile data,
somewhere the signal is weak if you can: on Wi-Fi the reads land before
the eye can see them.

- [ ] **Back to Home.** On a session day and on a rest day: open the
      app, go to Food and back to Home, then Train and back. Passing:
      the food card, Water and Weight are where they were each time, and
      nothing under the session card moves as it appears.
- [ ] **The day's first open.** Force-quit, then open the app on a
      session day and on a rest day. Passing: when the launch animation
      lifts, Home is in place. If the food card moves once, note how far.
- [ ] **Home at a larger text size.** Text size two steps up, then the
      first check again. Passing: the macro tiles' placeholders are the
      height of the tiles that replace them, and "Food logged" in the
      week card does not add a line when it fills in.
- [ ] **Progress.** Open Progress, then Running and Food from it.
      Passing: the range card and its pills stay where they first
      appear, the Performance card's placeholder is replaced without the
      page under it moving, and the food-days card is there from the
      start with its two target rows filling in. On an account with no
      target saved for its food days, the second open holds no rows.
- [ ] **Progress on a new account.** Finish setup on a new account and
      open Progress before saving anything. Passing: the first-week
      picture is what loads; the page does not show a full page's
      placeholder first.
- [ ] **Saved sessions.** Open Progress → All sessions on a good
      connection, then in aeroplane mode. Passing: online, no notice
      flashes above the list; offline, "Showing available sessions on
      this device" is there and stays.
- [ ] **Train.** Open Train, tap between lift and run days on the unified
      week strip, then open Your plan. Passing: Start workout is on the
      plan's card from the start (dimmed for a moment), the week's rows do
      not move as saved sessions arrive, and on a run day "Edit run plan"
      stays put.
- [ ] **A lighter week offered.** In a week when Train offers a lighter
      week, open Train twice. Passing: the second time the offer is
      there as the page appears, and the exercise list does not slide
      down under it.
- [ ] **Social.** Open Social, go to Feed and back to Together.
      Passing: the week's challenge, the league's row and the list under
      them do not move as they fill in, the first time or on the way
      back. Following one or two people, open Feed a second time:
      "You follow 2 people" is in place before the posts, and they do
      not move down under it.
- [ ] **A Space and a profile.** Open a Space you are in, then your own
      profile. Passing: the Space's name stays where it first appears
      while its week fills in, "From members" and what is under it
      arrive together, and the profile's badges come after its twelve
      weeks, so they do not move down.
- [ ] **A wrong password twice.** Sign out, type a wrong password and
      tap Sign in, then tap Sign in again. Passing: the message stays in
      place and dims while the second try is checked, and no field or
      button moves on the second try.
- [ ] **The first wrong password.** Sign out, type a wrong password and
      tap Sign in. Passing: the message takes the place of "Track food,
      lifting, running, and progress in one place." under Welcome back,
      in red, and Apple, Google and the two fields do not move. Then the
      same at the end of setup, on Save your plan: the message is white
      on the photograph, in place of the line under the heading.
- [ ] **Account and the review.** As a Pro or trial account, open
      Settings → Account, then Home's Weekly review. Passing: on Account
      the AI usage row is its full height from the start, its two counts
      filling in; on the review the dates and the close button stay where
      they first appear when the cards arrive.
- [ ] **Challenges offline.** In aeroplane mode, on a phone that has not
      opened Social since the app was installed, open Social. Passing:
      the week's card says "Challenges show when you’re back online", not
      "No active challenges". Back online, pull to refresh or reopen:
      the week's challenge appears.
- [ ] **Menus grow from what opened them, and the sign-in message
      crosses in.** On an iPhone (iOS 17.5 or later, where
      `@starting-style` runs), tap ⋯ on a post in the Feed: the menu
      grows from the ⋯ over its right edge, quickly, and closes at once.
      Long-press an exercise on Train near the screen's left edge: the
      menu stays on screen and grows from your finger. On sign-in, a
      wrong password twice: the message fades in where the line under
      the heading was, and again on the second try. On iOS before 17.5
      the post menu and the message simply appear; nothing else may
      differ. With Reduce Motion on, all three simply appear.
- [ ] **Gestures follow the finger, and motion keeps its curve.** On an
      iPhone: scroll Social's feed down, then drag back up past the top
      in one movement: the refresh circle comes in from nothing rather
      than jumping out ready. During a run, flick the panel and grab it
      while it is still moving: it stops under your finger; drag it past
      its top or bottom stop and it gives a little, then springs back.
      Press and hold Finish, slide your finger off the button: the ring
      runs back out and the run carries on. Open a post's photo and flick
      it down hard: it leaves at the speed of the flick. Tap between
      Week, Month and Year on Progress: the grey pill slides across.
      Food's macro bars and a challenge's bar sit at their values when
      the card opens and slide when a figure changes. Loading Home, the
      skeleton's sweep runs smoothly while the page fills in. On the
      Watch, a run's time, distance and pace read as before. With Reduce
      Motion on, none of these slide.

## A run that ends auto-paused with the screen locked (audit H1, 2026-12-01)

Auto-pause stops the run's clock on a GPS point, which the background
watcher delivers with the screen locked while the page's one-second
interval is held back. The pause banked the right time but drew the last
second ticked, and on the way back the redraw did nothing while paused, so
the finish saved that second, and a stale figure under 30 s made the End
dialog's Discard lose the run on one tap. The pause now draws what it
banked, the redraw works paused, and the finish, laps, cues, steps, the
Watch's end and the too-short check read the clock (`useRunTimer`,
`Run.tsx` `clockSeconds`). Hook and page tests pin it; only a phone shows
a locked screen. Check 2 of `docs/run-live-activity.md`'s device list
("Stats keep updating with screen locked") is the same run: tick both.

- [ ] **A run that ends auto-paused with the screen locked saves the right
      time.** On the TestFlight build, auto-pause on, start an outdoor run
      and lock the phone. Run at least ten minutes, then stand still until
      auto-pause would have stopped the clock, with the phone still
      locked. Unlock and, without moving, tap End. Passing: the clock on
      screen shows the ten minutes and more, not the time when the phone
      was locked; the End dialog offers Save (Discard asks "Discard this
      run?" first); the finish screen and the saved run show the same
      time.

## One last time for a lift, and no best from a GPS catch-up (2026-11-23)

Home's hero and Train's session card set today's lift against the saved
session Train's row lists (`lastSetsBySlot`, `lastTimeOf`); a loaded lift's
sets saved with no weight read as reps; and a run whose kept trace has a
step faster than any runner keeps none of the efforts it saved before the
2 Nov detector fix (`keptBestEfforts`). The unit tests pin each; only the
owner's own account holds the 1 Nov run and the Pull A that showed them.

- [ ] **Home and Train name one last time.** On the owner's account, Home's
      Pull A hero and Train's Pull A card. Passing: both lines say the same
      thing against last time, and it is the row's "Last:" weight (with
      "Last: 60 kg × 10, 10" under Barbell Row, the line reads "25 kg less
      than last time", not 7.5).
- [ ] **No dash for a missing weight.** Train's Pull A, Rope Tricep
      Pushdown. Passing: "Last: 10, 10 reps".
- [ ] **The 1 Nov 1K is gone.** Progress → Bests. Passing: no "Fastest 1K
      4:29" on either card; Fastest 1K is 6:50 · 16 Aug, or a later run's;
      the 1 Nov run's page shows no 4:29 under Best efforts (a 1K at its
      own pace if it kept its whole trace, none if the trace was thinned).
      If the 4:29 is still there, the run's kept trace had no step past
      12 m/s: note its point count, and the catch-up needs another reading.

## Enter this race opens the organiser's page (Reg1, 2026-11-23)

A race's page has "Enter this race", a link to the organiser's own entry
page while the race is ahead (`entryUrl` in `spaceDefs.ts`,
`raceEntry.ts`). It is an `<a target="_blank">`, which the iPhone app's
web view hands to Safari (Capacitor's `createWebViewWith`), as "Visit
official website" always has. The unit tests and the web harness draw it;
only a phone shows where it opens.

- [ ] **It opens in Safari, not inside Tropos.** On the TestFlight build,
      open Social → a race Space (London Marathon) and tap Enter this race.
      Passing: Safari opens on the London Marathon ballot page; switching
      back returns to the race page where it was. VoiceOver reads the
      button as "Enter this race on the organiser’s website, outside
      Tropos, link".
- [x] **The first monthly link check ran.** After the 3rd of the month,
      Actions → Check race entry links has a green run, or a run that
      opened the "Race entry links are broken" issue with the races it
      lists. Run it once by hand after merging (Run workflow).
      Verified 2026-12-14: Check race entry links run `47283670676` (4 Dec,
      `8803aaa`) and `45213692903` (23 Nov, `a106a7a`) both completed green.

## Sign-up at the end of setup, then a trial offer (A6, 2026-11-22)

Get started opens setup before any account; its answers wait on the phone,
Save your plan makes the account (Apple, Google, email), the plan is built
and the trial offer follows for an account that can take a trial
(`Onboarding.tsx`, `SaveYourPlan.tsx`, `setupSave.ts`, `TrialOffer.tsx`).
The unit tests and the web harness draw every screen; only a phone shows
the native sign-in sheets at the end of setup, the answers outliving a
real kill, and a sandbox purchase from the offer.

- [ ] **Sign in with Apple at the end of setup.** On the TestFlight build,
      signed out, tap Get started, answer setup, tap Continue, then
      Continue with Apple with an Apple ID that has never used Tropos.
      Passing: Apple's sheet opens over Save your plan; after it, "Creating
      your plan…" shows on the review, then the trial offer, with no
      second setup; the account's `users/{uid}` carries the answers given
      signed out, `healthDataConsent` dated now, and `onboardingComplete`.
      Then the same with Google. A launch blocker: App Review signs up.
- [ ] **An Apple ID that already has a plan keeps it.** Signed out on a
      second phone (or after Sign out), answer setup differently and Save
      your plan with an Apple ID whose account has a plan. Passing: Home
      opens with "You already have a plan, so we kept it.", the plan and
      its history are as they were, and `programState/current` in the
      console has the old `updatedAt`.
- [ ] **The answers outlive a kill.** Signed out, answer setup to About you,
      swipe the app away from the app switcher, open it again and tap Get
      started. Passing: setup opens on "Your health details" (asked again on
      answers picked up cold), and I agree goes on with every answer kept.
      Then reach the review, kill the app again, and reopen: Get started
      asks the agreement again, I agree opens the review, and its email
      switch is off (asked afresh). Signing in from the welcome instead, or
      leaving the answers two days, leaves none of them for the next setup.
- [ ] **The agreement lapses with the app left open.** Signed out, answer
      setup to the review, tap I agree, then press the Home button (do not
      kill the app) and lock the phone for over two hours. Unlock and go
      back to Tropos. Passing: setup shows "Your health details" again in
      place of the review, and I agree returns to the review with every
      answer kept. This rests on iOS telling the web view it went to the
      background (`visibilitychange` in `setupSave.ts`); under ten minutes
      away, the review is still there.
- [ ] **The trial from the offer, in sandbox.** With a sandbox Apple ID,
      finish setup to the trial offer. Passing: the yearly plan and its App
      Store price show, with "7 days free, then …" under Start free trial;
      the sheet's trial matches; buying lands on Home with Pro on; Not now
      and closing the sheet each land on Home with nothing bought; Restore
      on a second new account with the same sandbox Apple ID lands on Home
      with Pro on. GA4 DebugView shows `trial_offer_viewed` once, and
      `trial_started` once the server has the trial.
- [ ] **The first-run events.** On a phone that has never had Tropos, with
      Share usage analytics on, go from the welcome to Home. Passing: GA4
      DebugView shows `account_created` (with its method),
      `onboarding_completed` and `trial_offer_viewed`, each once, and none
      of them with Share usage analytics off. The welcome and setup's start
      are not GA events since 2026-11-23: they are the server's setup counts
      (the row "Google Analytics from the agreement on").

## Your top three on a run (Run29, 2026-11-22)

A run's 1K, 5K and 10K placed 1st to 3rd among your own times show on the
run finish (in "Results" since Run30 call 1), on the run's page and under Bests' Fastest
rows (`runPlacings.ts`). Runs are ordered by when they started. The run's
page shows the place the run holds among the runs that started before it,
as those runs are now: a run deleted since, or one saved since that
started earlier, moves it, so it need not be what the finish showed.
Bests shows today's top three, so the page and Bests can differ: a run its
page calls "Your 2nd best" can sit 4th on Bests once two faster runs
follow it, by design. The unit tests and the capture rig drive the web
build.

- [ ] **The finish on a phone.** Finish an outdoor run that places 2nd or
      3rd at 1K, 5K or 10K. Passing: under the hero, "Results" with
      "Ran 5K in 25:41, your 2nd fastest." and a row per distance placed,
      each disc's number readable in both themes at the phone's text size;
      a treadmill run shows no card.
- [ ] **The page and Bests agree on the day, and may part later.** Open
      that run from History: its best efforts carry the same discs and
      "Your 2nd best". Progress → Bests lists it under the Fastest row. After
      two faster runs at that distance, the run's page still says "Your 2nd
      best" and Bests no longer lists it.

## Segment places on the run finish (Run30 call 1, 2026-11-23)

The run finish's Results block lists the run's segments that placed 1st
to 3rd among your own efforts there, under the distances, at most three
with the rest on the run's page (`segmentPlacings` in `segments.ts`,
`RunResultsCard`). The server times a run on its segments after the run
reaches it (`onRunCreated`), so the finish listens for its efforts for
15 seconds from when the save is on the server and the phone is online
(`FINISH_SEGMENT_WAIT_MS`), and shows nothing until they come; a run saved
offline is listened for once it syncs while the screen is open. The unit
tests drive the wait on the Firestore fake and the capture rig seeds the
efforts; only production shows how long the real trigger takes.

- [ ] **The places arrive inside the wait.** On a phone, run a segment you
      have run at least once before, so the run is its 2nd or 3rd, and save
      on a connection. Passing: within a few seconds of Save, Results gains
      the segment's row (disc, name, length, time, "best m:ss"), and it
      opens the segment's page. If it never comes, read `onRunCreated`'s
      duration in the Functions logs for that run against the 15 seconds.
- [ ] **A first time and offline show nothing.** Run a segment for the
      first time: no row for it. Save a run in airplane mode and stay on the
      finish: no segment rows until it syncs, then they come as on a
      connection.

## The run finish's moments (owner, 29 November 2026; #3661, #3664, #3668)

The run finish draws its route in over a second, shaded within coral by
pace (`RunMap` `drawIn`, `routeDrawIn.ts`: an SVG over the map uncovered
by one stroke-dashoffset animation, then the map's own line); names a
planned day's session and says "You finished week 3 of 10." when a run
finishes its race plan's week (`runPlanFacts`); and opens as the plan's
reward, with confetti, the weeks filled and the starter goal's next
goals, on the run that reaches the starter goal or the goal race
(`runPlanFinished`). The unit tests drive each on jsdom and the captures
were WebKitGTK; only a phone shows the animation's cost and its seam.

- [ ] **The route draws in smoothly, and hands over without a seam.** On an
      iPhone, finish an outdoor run of a few kilometres. Passing: the line
      runs from the start dot to the finish in about a second at an even
      speed, each kilometre's marker pops as the line reaches it, nothing
      drops frames, and at the end the line does not flicker, thicken or
      move as the map's own line replaces it. Pan the map while it draws:
      the whole route and every marker show at once. With Reduce Motion
      on, the route is simply there.
- [ ] **A planned run's week.** On a race plan, run the week's last planned
      run (any session type) and save on a connection. Passing: the
      headline names the planned session, "You finished week N of M." sits
      under the distance with its figure in coral, and the run's post on
      the feed carries "Week N of M done".
- [ ] **The plan's reward.** Reach the starter goal with a run (or run the
      goal race). Passing: after Save, confetti, the drawn runner, "You
      finished the last week of your plan.", every stage (or week) filled,
      and, for the starter goal, What's next with the three goals, the 5K
      with "About m:ss today." when a benchmark is set. Tap Done: Home
      still shows the Done card; tap a goal instead: Run plan opens with it
      chosen and the card is gone from Home and Train.

## The lift finish's week and the recap's seven days (owner, 29 November 2026; #3665, #3666)

The lift's saved finish draws Home's seven week segments under its
figure and line, the session's own segment filling in once from the left
(`WeekSegment`'s `arriving`, `ds-segment-fill`; no glow, DS11 call 3),
with Home's counts and "Next: …" as their caption (`FinishWeek`, read once
after the save by `useSessionWeek`). The weekly review's bars, which rose once
the same way, went on 26 December 2026: its first page is a photograph
with the week's figures and sessions (§14be). The unit tests drive both on jsdom and the
captures were WebKitGTK; only a phone shows the motion's cost.

- [ ] **The segment fills at 60 Hz.** On an iPhone, save a lift. Passing:
      the finish's segment for today fills from its left edge in about half
      a second, without dropping a frame or jumping at its end, and nothing
      else on the screen moves with it.
- [ ] **Still under Reduce Motion.** Turn on Settings › Accessibility
      › Motion › Reduce Motion and repeat. Passing: today's segment is
      drawn filled from the first frame and never shows empty first, and
      nothing on the finish glows.
- [ ] **The week after each kind of lift.** Save a lift from Train's plan,
      a saved routine and an empty workout. Passing: each finish shows the
      week holding today's lift with its segment filled, the same days
      filled as Home's week card shows afterwards, "Lifts N of M" (and
      "Runs N" for a runner) under the segments, and "Next: …" beside them
      for the plan's lift only; the routine and the empty workout show the
      counts alone, and no screen says what comes next twice.

## A cropped run, and only runs imported (training audit fixes, 2026-11-28)

Cropping a run on its page recomputes everything read from its track: its
distance, time, splits and laps on the phone, its shoe's kilometres in the
same transaction (`runCropSave.ts`, which needs the server, so a crop made
offline fails and says so), and on the server its challenge progress,
community-goal credit, lifetime distance, segment efforts and post figures
(`onRunUpdated`, `functions/lib/runCorrections.js`). Its heart-rate summary
is removed, as its readings never left the phone. The GPX and TCX import
refuses another sport and a track past 12 m/s for a minute
(`gpxImport.ts`). The unit and trigger tests drive all of it on the fakes;
only a phone shows the Files picker and the deployed trigger.

- [ ] **A crop on a phone.** Crop the last kilometre off a shared run with a
      shoe and a heart rate, on a connection. Passing: the run's page shows
      the new distance, its laps recomputed and no heart-rate card; the
      shoe's kilometres drop by the same amount in Settings → Shoes; within
      a minute the run's post in the feed shows the new distance, and a km
      challenge you are in shows the lower total. In airplane mode the crop
      says it couldn't be saved.
- [ ] **A ride from the Files picker.** In Settings → Account → Import, pick
      a Strava or Garmin GPX ride. Passing: "This file is a bike ride. Only
      runs can be imported." and no run saved; a GPX run imports as before.

## The health-details agreement, in setup and once before the app (Priv1 call 1, 2026-11-21)

Setup asks for the agreement to store health details on its own screen
before the first body question, and an account set up before the question
meets the same screen once, before the app, on its next open
(`Onboarding.tsx` step 8, `HealthConsentRoutes`, `HealthConsentGate`).
The unit tests and the capture rig drive the web build; only a phone shows
the gate on an account that really was set up before, the keyboard-free
layout at the phone's own text size, and the agreement landing with the
server's date.

- [ ] **An existing account sees the gate once.** Install a TestFlight
      build with this change over one without it, on an account set up
      before it. Passing: the first open shows "Your health details" before
      Home, with I agree and Not now and no scrolling at the default text
      size; I agree opens Home; closing and reopening the app (and opening
      it on a second device signed in to the same account) goes straight to
      Home; Settings › Social & privacy shows "Health details" with
      "Agreed on" today's date, and its row opens Account at Delete
      account. In the Firebase console the account's `healthDataConsent`
      is `{ at: <today>, version: 2 }`.
- [ ] **Someone who agreed before illness was named is asked once more.**
      Install the first TestFlight build with "I'm ill" over an older one,
      on an account whose `healthDataConsent.version` is 1. Passing: the
      first open shows "Your health details" with the sentence about being
      ill, all of it readable with I agree in reach; I agree opens Home,
      the version reads 2 and the next open goes straight to Home.
- [ ] **A new account sees the step.** Make a new account on the same
      build. Passing: setup shows "Your health details" after the kit (a
      lifter) or after the run (a runner), before any body question; Not
      now says why and offers Go back, Delete my account and Sign out, and
      Go back returns to I agree; Privacy Policy opens the policy and its
      Back returns to the question; finishing setup opens Home with no gate,
      and the account carries `healthDataConsent` dated when Start my plan
      was tapped.
- [ ] **An older build is told to update.** On a TestFlight build from
      before this change, start a new account's setup after the functions
      deploy. Passing: Start my plan is refused with "Agree to Tropos
      storing your health details to finish setting up. If you already
      agreed, or setup didn’t ask you, update Tropos and try again." and nothing is saved.

## Share usage analytics turns Google Analytics off (Priv1 call 2, 2026-11-21)

Settings → Social & privacy → Share usage analytics, on by default, is the
way to object that PECR's analytics exemption asks for. Off drops every
event in the app at once, switches the native SDK's collection off
(`setEnabled`, which it keeps across launches), and on the web never loads
analytics on a device whose last answer was off (`analyticsProvider.ts`,
`usageAnalytics.ts`). The unit tests mock the plugin and the web SDK; only
DebugView shows what reaches Google, including the native SDK's own
automatic events (sessions, screen views), which no unit test can see.

- [ ] **Off on a TestFlight build, nothing in DebugView.** On a debug
      device (the app launched with `-FIRAnalyticsDebugEnabled`), open
      GA4 DebugView and use the app until events arrive. Turn Share usage
      analytics off, then use the app for a few minutes, force-quit it and
      open it again, signed in and signed out. Passing: DebugView shows
      nothing more from that device, not even `session_start` or
      `screen_view` after the relaunch.
- [ ] **On again, events return.** On the same device, turn it back on and
      use the app. Passing: events arrive in DebugView again within a
      minute or two (after a relaunch at the latest: the plugin's notes say
      the native setting may apply only from the next run).
- [ ] **It follows the account.** Turn it off on the phone, then sign in
      to the same account on the web preview with GA configured. Passing:
      the browser's network panel shows no request to
      `google-analytics.com` or `googletagmanager.com` once the profile has
      loaded, and a reload makes none at all.

## Deleted meals go for good after 30 days (F5c, STATUS 2026-11-21)

`purgeSoftDeletedMeals` runs each hour at 45 minutes past (UTC). It deletes
every meal whose `deletedAt` is 30 days or more ago and whose last write
reached the server 30 days or more ago, through a collection-group query on
`meals.deletedAt` (`functions/lib/mealPurge.js`, the index in
`firestore.indexes.json`). It skips an account being deleted. Recently
deleted meals says each meal is removed for good 30 days after it was
deleted and shows the days each one has left. The unit suites run the job
on the in-memory Firestore, which does not enforce indexes, so only
production shows the index serving and the job running.

The page counts from `deletedAt` alone; the job counts from the later of
`deletedAt` and the server's last write to the meal (so a phone clock
running behind cannot cut the 30 days short). A meal written after it was
deleted therefore sits at "goes soon" on the page for up to 30 days before
the job removes it. The one writer that does this at scale is #3465's
`functions/scripts/purgeLegacyFoodPhotos.js`, which takes `photoUrl` and
`photoPath` off every meal, soft-deleted ones included: run its `apply`
after this job's first run (the row below), so the meals already past
their 30 days go first and the others do not get their 30 days again.

- [x] **The index is built before the job runs.** Passing: the Deploy
      production run's Firestore readiness gate
      (`scripts/verify-firestore-readiness.py`) is green, and Firestore
      console → Indexes → Single field lists `meals` / `deletedAt` with a
      collection-group ascending index, Enabled.
      Verified 2026-11-29 (launch-list.md, agent check 1): Deploy production
      run 46192983325 (28 Nov, 5f634f30) passed
      `verify-firestore-readiness.py` with "all configured indexes READY and
      retention TTL policies ACTIVE"; `firestore.indexes.json` holds the
      `meals` / `deletedAt` collection-group index.
- [ ] **The job ran.** Passing: an hour after the release, Cloud Logging
      for `purgeSoftDeletedMeals` shows `purgeSoftDeletedMeals.done` with
      its counts and no `FAILED_PRECONDITION` (a missing index), and
      Firestore console → `jobRuns/purgeSoftDeletedMeals` has
      `lastOutcome: "ok"`, `running: false` and a `lastSummary` with
      `failed: 0`. A run in which any transaction failed is recorded as
      `lastOutcome: "failed"`, with its counts in `lastError` ("N of M
      meals failed; purged …"). `more: true` or `stoppedAtTimeLimit: true`
      on a run after the first means the job is falling behind, not that it
      failed.
- [ ] **A meal deleted 31 days ago is gone.** Before the release, open
      Settings → Account → Recently deleted meals on an account that has a
      meal deleted more than 30 days ago (nothing purged before this, so an
      account used since the summer has some), and note one. After the
      release its row says "goes soon". Passing: after the first run at 45
      minutes past, that meal's document is gone from `users/{uid}/meals`
      in Firestore console and the page no longer lists it, while a meal
      deleted today is still listed with "30 days left". Setting a newer
      meal's `deletedAt` back in the console does not test this: the job
      also counts the 30 days from the server's last write to the meal, and
      that edit is a write. For the same reason, a meal still at "goes
      soon" an hour after a run was written after it was deleted (the
      photo-field purge, an edit); it goes 30 days after that write.
- [x] **The photo-field purge runs after this job's first run.** Passing:
      `jobRuns/purgeSoftDeletedMeals` shows a finished run before the
      `apply` run of "Purge legacy meal photos" (#3465's rows under "Legacy
      meal photos in Storage"), if both are still to do.
      Moot (2026-12-19): the purge's dry run `44951557005` (21 Nov) found 0
      of 87 meals holding a photo field, so no `apply` ran, and the script
      was removed with Compat1.

## A purchase the store has, before Pro is on (2026-11-10)

A purchase that Apple's sheet finished without RevenueCat granting Pro, and
a payment Apple is holding for approval, no longer read "Purchase failed.
Try again.": the paywall shows a note and no error (`rcPurchase`'s
`pending`, `useProCheckout`'s `notice`). The unit tests feed the plugin's
answers by hand; only the sandbox shows what the plugin really sends.

- [ ] **Ask to Buy.** On a TestFlight build, signed in to a sandbox Apple
      account that has Ask to Buy on (a child in a Family Sharing group),
      start Pro. Passing: after Apple's "Ask permission" sheet the paywall
      reads "Your purchase is waiting for approval. Pro switches on once
      it's approved.", with no red error and no toast. Approve it from the
      organiser's device: Pro switches on without another tap.
- [ ] **The pending code.** In that run, Xcode's console shows the
      rejection's code. Passing: it is "20". If it is anything else, the
      paywall said "Purchase failed. Try again." above: change
      `PAYMENT_PENDING_CODE` in `src/lib/revenuecat.ts` to match.

## Setup asks for the public name (2026-11-01)

Setup no longer makes the public name from the email address: an email
account's name field on the review starts empty, and Start my plan with no
name scrolls to the field, focuses it and says "Enter a name first."
(`onboardingName.ts`, `Onboarding.tsx`). jsdom draws no layout and opens
no keyboard; only a phone shows where the field lands.

- [ ] **The field comes up above the keyboard.** On a TestFlight build,
      sign up with an email address and answer setup. On the review, tap
      Start my plan without scrolling. Passing: the page moves to the name
      field, the keyboard opens, and the field and "Enter a name first."
      are both visible above it. Type a name and tap Start my plan: Home
      opens, and from a second account Social's Search finds it by that
      name, not by the address.
- [ ] **A Google or Apple name still arrives.** Make an account with Sign
      in with Apple (sharing the name) and one with Google. Passing: the
      review's name field holds that name, and Start my plan goes straight
      on.

## A distance goal: a race entered, or on your own (Run9 STATUS 2026-11-01)

Setup and Settings → Run plan ask "A race I've entered / On my own" of a
distance goal, nothing chosen, and store it as `raceGoal.entry`; a goal
run on your own calls its last day "Your 10K", not "Race day". The answer
reaches the profile only through `configurePlan` and `completeOnboarding`,
whose sanitizer keeps it from this release's Functions deploy; the rules
gate (`raceGoalValid`) takes it from the Firestore deploy.

- [ ] **It survives the server.** After Deploy production has run the
      Functions and Firestore steps, on a TestFlight build set a 10K goal
      On my own in Settings → Run plan and save. Passing: reopening Run
      plan shows On my own still chosen (a sanitizer that dropped it would
      read back as A race I've entered), and on the goal's date the run
      tab says "Your 10K" and "Start your 10K".

## The one ask for notifications (owner, Q66, 13 November 2026)

The section below is the first-week offer this widened. Since 13 November
every account is asked, once, on the finish screen of its first saved
session with no answer on file (`ReminderOffer`), and one Remind me turns
on the training-day reminder AND the server's pushes (streak nudge, weekly
recap, badge): one iPhone permission covers both, and push had been asked
for only from a switch in Settings. Setup's reminder row and the finish
screen's evening-reminder switch are gone.

- [ ] **One prompt, both channels.** On a TestFlight build, a new account,
      save a first workout and answer the share question. Passing: Remind
      me shows the iOS permission prompt once; after Allow, Settings →
      Notifications shows training-day reminders on and Push on, and
      Diagnostics shows this device's push token registered.
- [ ] **An older account is asked too.** On an account set up before
      this build that never answered the offer, save a session. Passing:
      the offer shows once, and not again after either answer.

## A v2 account's one first-week reminder ask (XB1 call 8, 2026-10-31)

After a v2 account's first saved session in its first week, and once the
share question is answered, the finish screen offers the training-day
reminder by naming the next session ("Remind you before Pull B?", with
when it would first go off) and Not now (`FirstWeekReturnOffer`, now `ReminderOffer`). Remind
me asks the phone for notification permission and turns on the reminder
at setup's 07:30; a refusal says where to allow it. It asks nothing when
setup's reminder row already turned it on, and a v2 account is no longer
offered the streak-style evening nudge or push. The unit suite fakes the
permission; only a phone shows the system prompt and the reminder.

- [ ] **Allowed.** On a TestFlight build, make a new account (skip setup's
      reminder row), save a first workout and answer the share question.
      Passing: the offer names the next workout; Remind me shows the iOS
      permission prompt once; after Allow, Settings → Notifications has
      training-day reminders on at 07:30, the next training morning's
      notification names that workout, and the offer does not come back.
- [ ] **Denied.** As above, but tap Don't Allow. Passing: the card says
      notifications are off and where to allow them, and reminders stay
      off.
- [x] **Asked in setup.** Make a new account with setup's reminder row on,
      then save a first workout. Passing: no reminder offer on the finish
      screen, and no steps question on Home until the app is next opened.
      Retired: setup's reminder row went with Q66 (13 November 2026). The one
      ask is now on the first finish screen, checked by "One prompt, both
      channels". (Triage for launch-list.md, 2026-11-29.)

## Standard and pilot iOS builds (XB1 calls 4 and 5, 2026-10-31)

Affects: `ios/App/App.xcodeproj/project.pbxproj` (the Watch app is embedded
only when `WATCH_RUN_RELEASE_ENABLED` is `YES`; the Health usage text follows
the same setting), `ios/App/App/Info.plist`, `scripts/verify_ios_watch.py`,
`ios-native-compile.yml`, `deploy-ios.yml` and Settings → Apple Health.
The unit suites resolve both kinds of build from the project file and the
verifier is tested offline; only a Mac, App Store Connect and a phone show
the builds themselves.

- [x] **The pull request compile builds both kinds.** On the first pull
      request after this, `iOS native compile` passes its two checks:
      "Check the standard build carries no Watch app" and "Check the pilot
      build embeds the Watch app". If the standard check finds
      `App.app/Watch`, Xcode did not apply `EXCLUDED_SOURCE_FILE_NAMES` to
      the embed phase; say so on the XB1 row before trying another way.
      Verified 2026-11-29 (launch-list.md, agent check 3): iOS native compile
      run 46190824058 (28 Nov) passed "Check the standard build carries no
      Watch app" and "Check the pilot build embeds the Watch app".
- [ ] **A standard TestFlight build has no Watch app.** Run Deploy iOS to
      TestFlight with the pilot box unchecked. Passing: the archive check
      finds `App.app` alone, the verifier reports a standard build, and on
      an iPhone paired with a Watch the Watch app's list offers no Tropos.
      Settings → Apple Health shows Steps only, and the first steps prompt
      reads "Tropos reads your step count from Health to show today's steps
      on Home."
- [ ] **A pilot build embeds it.** The same with the pilot box checked.
      Passing: the Watch app installs from the iPhone's Watch app, Settings
      → Apple Health shows Apple Watch runs and Save workouts, and the
      Health prompts name Watch heart rate and workout export.
- [ ] **The pilot's group, set once.** In App Store Connect → TestFlight,
      make an internal group for the pilot testers and set its id as the
      repository variable `TESTFLIGHT_PILOT_GROUP_ID` (docs/ios-release.md,
      "Pilot builds on TestFlight"). Turn off automatic distribution on the
      other internal groups, and set `TESTFLIGHT_STANDARD_GROUP_ID` if
      standard builds should reach a group on their own. Passing: a pilot
      run's "Check the TestFlight tester group" step names the pilot group.
- [ ] **A pilot is marked and reaches its group alone.** After a pilot run,
      the build's "What to Test" in App Store Connect and in the TestFlight
      app starts "Connected training pilot. Not for App Store release.",
      followed by the dispatch's note, and the build is listed under the
      pilot group and under no other group.
- [ ] **A standard build's note.** A standard run with a What to Test note
      shows that note in TestFlight, and with `TESTFLIGHT_STANDARD_GROUP_ID`
      set the build appears in that group.
- [ ] **Signing follows the project's targets.** On the first run, "List
      the targets to sign" names `com.tropos.app` and
      `com.tropos.app.watchkitapp`, the API key makes `Tropos CI <serial>`
      and `Tropos CI <serial> watchkitapp`, and the export's map names only
      the bundles the archive holds (no Watch profile in a standard build).
      After the Live Activity widget is added (`docs/run-live-activity.md`),
      the next run also signs `com.tropos.app.LiveActivities` with
      `Tropos CI <serial> LiveActivities` and archives without a workflow
      change, and the widget links `LiveActivitiesKit` through Swift
      Package Manager.

## Before Watch runs and Health export reach anyone (review, 2026-11-10)

A review of #3002 and #3003 found four gaps in the connected-training path.
It is closed to everyone (`CONNECTED_TRAINING_RELEASED`), so no one meets
them yet; each needs native code that only a Mac, an iPhone and a Watch can
confirm. Fix them before the first pilot build, and tick a row when a
paired-device run proves it.

- [ ] **A failed Health save can block that run's export for good.** The
      export reserves its server receipt (`attempted`) before native checks
      write access (`healthWorkoutExport.ts` around `reserveHealthWorkoutExport`,
      `HealthWorkoutStore.swift`'s `permissionRequired`). With write access
      off, or the app killed or the phone locked between the two, every
      later try finds the workout "absent" with a receipt that isn't fresh
      and throws: Settings shows a pending update forever. Fix: check
      `getWorkoutWriteAuthorization()` before reserving, and let native
      report an empty lookup with write access as verified absent, which
      may retry an `attempted` receipt. Passing: turn write access off,
      save a run, turn it on, Try again: the workout appears in Health.
      Code (2026-11-14): both halves are in; with write access native
      reports an empty lookup as a verified absence and the export writes
      once. Kit row K18 proves it.
- [ ] **Deleting a run whose workout was removed in Health gets stuck.**
      Native delete with write access and an empty lookup fails with
      `permissionRequired` while its local map still names the run
      (`HealthWorkoutStore.swift`, `delete`), so the run stays
      `pending-delete` on every foreground. Fix: with write access and no
      workout found, forget the run and report it deleted. Passing: export
      a run, delete the workout in Health, delete the run in Tropos: no
      pending update is left. Code (2026-11-14): in, as a verified absence
      the reconciler accepts. Kit row K19 proves it.
- [ ] **After sign-out and sign-in, the Watch is off for runs until
      Settings is opened.** Signing out clears the native session, which
      sets the native switch off; only Settings → Apple Health
      (`HealthSection.tsx`) turns it back on, while the Run page goes by
      the account's choice alone (`Run.tsx`, `watchEligible`), so every
      snapshot is refused natively. Fix: apply the account's choice to the
      native switch where the account is bound, not only on that page.
      Passing: sign out and in, start a run without opening Settings: the
      Watch shows it.
- [ ] **The Watch app may need the workout-processing background mode.**
      `TroposWatch/Info.plist` has no `WKBackgroundModes`, and the live
      heart rate comes from an `HKWorkoutSession` with an anchored query
      (`WatchRunModel.swift`). Apple's workout-session guide asks for the
      Workout Processing mode to keep the app running with the wrist down.
      Passing: run with the wrist down for a minute: the phone's heart rate
      keeps updating. If it stops, add `workout-processing` and check it in
      `scripts/verify_ios_watch.py`.

## A lift's rest outside the app (Mob2 call 1, 2026-10-28)

While a rest runs, the page's title counts it down ("1:23 rest", then
"Rest over") on its own clock, so a browser tab and the app switcher show
it, and the title goes back when the rest ends (`src/lib/restOutside.ts`).
A rest that ended while the app was away no longer chimes again on the way
back. On the phone the rest has a Live Activity of its own
(`src/lib/restLiveActivity.ts`): a card with the system's own countdown to
the rest's end and the next exercise, and the Dynamic Island's dumbbell
and countdown. Its native half is the widget extension the run's card
uses (`docs/run-live-activity.md`), in the project since 2026-11-10 and
built without a Mac. On iOS before 16.2 `startActivity` rejects and the
app shows nothing there; the rest-end notification is separate and works
already. The unit suites pin the title, the plugin calls and a rest made
longer replacing itself; only a phone shows the card.

STATUS 2026-11-15: the rest's own card is gone. A rest is now a phase of
the lift's whole-workout card (Wid2 call 2, `src/lib/liftLiveActivity.ts`);
its device check is "A lift's card across sets and rests" under the
widgets' section below, and the "The lock screen" row here reads for that
card.

- [ ] **The tab's title.** In the web app, tick a working set and switch
      to another tab. Passing: the tab reads "1:29 rest" and counts down
      while you are away, reads "Rest over" when it ends, and goes back to
      "Tropos" after End rest or the next set.
- [ ] **No second chime.** On an iPhone, tick a set, lock the phone and
      wait past the rest. Passing: the rest-end notification arrives, and
      unlocking back into the workout shows the finished ring without a
      chime or a buzz.
- [ ] **The lock screen.** On a TestFlight build with the widget
      extension (2026-11-10 or later), on iOS 16.2 or later, tick a set and
      lock the phone. Passing: the card shows "Rest" and a countdown that
      reaches 0:00 on time with the app asleep and stays there (it doesn't
      count back up), "Next:" and the exercise under it; +15 s in the app
      moves the countdown on; End rest or the next set takes the card away
      at once. After the lift, no ended rest cards are left on the Lock
      Screen.
- [ ] **The new drawings, on a phone.** On a build with the 24 December 2026
      drawings, start a lift session and lock the phone, then open a few
      form guides (Leg Press, Elliptical, Front Squat, Trap Bar Deadlift).
      Passing: the card's figure has the same deep and pale purple as the
      guide's, no guide shows an older drawing for a moment first, and each
      step's words match the drawing over them.
- [ ] **A run on the lock screen.** On a build with the runner's drawing
      (Wid2, 2026-11-12 or later), start an outdoor run and lock the phone.
      Passing: a dark card with the runner drawn on the left in a coral
      light, the session's name in capitals ("EASY 30" for a planned easy
      run, "FREE RUN" for one with no plan), the distance large and the
      pace and time under it, updating while locked; the runner changes pose about every four
      seconds; Pause reads "PAUSED" and the runner dims and holds still;
      Finish or Discard takes the card away at once, leaving no blank card;
      on an iPhone with a Dynamic Island, the run's distance shows there,
      and a long press shows the runner with the distance and pace. Failing
      in a way to report: a grey photo icon where the runner should be (the
      image did not load), no card at all (ActivityKit refused the image's
      size), or a dark box with a lighter band round it. The rest of
      `docs/run-live-activity.md`'s device checklist goes with it.
- [ ] **A card a closed app left.** On the same build, swipe the app
      away during a rest, open it again and tick the next set. Passing:
      one rest card, the new one; the one left from before is gone. The
      same for a run: swipe it away while recording, open the app and
      resume the run, and one run card shows.

## The island's live figure (Run26 call 1, 2026-11-14)

The Dynamic Island's small views show the live figure, never a mark: a
rest's smallest view is its countdown (it was the dumbbell), and the
figure in the compact and minimal views is 12 pt on a run and in a rest
(the compact side was 14). When music shares the island, most iPhones show
each app's minimal view and the iPhone 18 Pro shows each compact view at a
reduced width, where Apple asks each side to fit a 28 pt circle; "12.4" and
"1:24" are estimated at about 26 pt at 12 pt and 30 at 14, which is why 14
was cut to "1…". The plugin draws every view from the layout the app sends
(`src/lib/runLiveActivity.ts`, `src/lib/restLiveActivity.ts`), so no Swift
changed and CI's simulator build proves nothing here; the unit suite
(`liveActivityIsland.test.ts`) pins the layout. Only a phone shows the
result.

- [ ] **A rest's countdown in the smallest view.** On an iPhone with a
      Dynamic Island from before the 18 Pro, start a timer in Clock, tick
      a working set and go to the Home Screen. Passing: Tropos's round
      side of the island shows the time left ("1:24") in white, centred,
      and counting down, not the dumbbell; it stops at 0:00.
- [ ] **A run beside music.** With music playing, record an outdoor run.
      Passing: Tropos's side of the island shows the distance in coral,
      not cut to "1…", and still does past 10 km ("12.4"). On an iPhone 18
      Pro the side shows the runner and the distance; on earlier iPhones
      the distance alone.
- [ ] **A rest beside music.** With music playing, tick a set. Passing:
      Tropos's side shows the countdown, not "1…" (with the dumbbell beside
      it on an iPhone 18 Pro). If the iPhone 18 Pro still cuts the figure,
      the fix is the plugin reading Apple's limited-width flag and showing
      the minimal view there, a patch to `capacitor-live-activities`.
- [ ] **The compact figure at 12 pt.** With nothing else in the island,
      record a run and tick a set. Passing: the distance and the countdown
      beside the camera read clearly at a glance, snug to the camera, and
      the island is no wider than with the 14 pt figure.
- [ ] **The iPhone 13's card unchanged.** On an iPhone without an island
      (the owner's iPhone 13), record a run and tick a set with the phone
      locked. Passing: the Lock Screen cards look as the rows above say
      (the runner in the coral light, the distance large; "Rest", the
      large countdown and "Next:"), unchanged from before this round.

## The widgets and the lift's whole-workout card (Wid1, Wid2, 2026-11-15)

Wid1's three widgets (Today, Streak, Today's food) and Wid2's design C
(the picture leads) are built, in PR "Widgets (Wid1) and the Live
Activities in design C (Wid2)". The widgets live in the Live Activity
extension (`ios/App/LiveActivities/`) and read a snapshot the app writes
to `group.com.tropos.app` (`HomeWidgetsPlugin.swift`,
`src/lib/homeWidgetSnapshot.ts`); the food widget's "+ Glass" queues a
drink there that the app saves once on its next open
(`src/lib/widgetDrinks.ts`). A lift's Live Activity is now one card from
the first set to the finish (`src/lib/liftLiveActivity.ts`), started again
at each change between a set and a rest. Settings → Notifications → Lock
Screen → Live Activities turns every card off. CI's simulator build
compiles the Swift; nothing here has been seen on a phone. No new App ID,
capability or Apple developer site step: the extension and the App Group
are the ones TestFlight already signs.

- [ ] **Each widget in the gallery.** Long-press the Home Screen, add
      Tropos's widgets. Passing: Today small and medium, Streak small and
      Today's food small and medium are offered, each with a sample that
      looks like the app; nothing reads "Open Tropos" in the gallery.
- [ ] **Today, small and medium.** On a lifting day, open Tropos, then
      go to the Home Screen. Passing: the session's name and minutes match
      Home's hero, its lead lift is drawn at the right in a soft purple
      light (the runner in coral on a run day), the medium widget adds the
      week's seven segments and "2 of 5 sessions this week" as Home says
      it; a rest day has no drawing; done today reads "Done today" in
      green with tomorrow's session under it. Check by day and by night.
- [ ] **Streak.** Passing: the purple flame with the count on it and
      "day streak" under it, matching Home's flame; with no streak, a grey
      flame, "0" and "No streak yet"; never words about losing it.
- [ ] **Today's food, and "+ Glass" saved once.** Passing: the ring
      shows the calories left as Food's wheel does ("kcal over" past the
      target); the medium widget shows protein and water. Tap "+ Glass"
      twice with the app closed: the water figure rises by two glasses at
      once. Open Tropos: Home's water card shows exactly those two drinks,
      once each, at the times they were tapped; reopening the app does not
      add them again. On iOS 16 the button opens Home instead.
- [ ] **The Lock Screen widgets.** Add Today (rectangle and the line
      over the clock), Streak (circle) and Today's food (gauge). Passing:
      one tone, no drawings; the line reads like "Tomorrow · Long 18K", a
      race goal's countdown shows on a rest day; each tap opens the page
      it names (the session in Train, Food, Home).
- [ ] **StandBy.** Charge the phone on its side, locked. Passing: the
      Streak and Today small widgets read across a room; their cards'
      backgrounds are taken away by iOS without the words going with them.
- [ ] **Midnight and a day old.** Leave the phone overnight without
      opening Tropos. Passing: after midnight Today names the day the app
      wrote for tomorrow; after 24 hours without the app the widgets dim to
      60% with a refresh mark, and opening the app brings them back.
- [ ] **A lift's card across sets and rests.** On iOS 16.2 or later,
      start a workout and lock the phone. Passing: the card shows the
      session's lead lift drawn mid-rep, "SET 1 OF 3", the set's weight and
      reps large ("100 kg × 5") and the exercise under it, the day's name
      in the top corner; tick a set (with auto rest on): the card turns to
      the lift standing, "REST", the system's countdown and "Next:" with
      the set; the countdown stops at 0:00 with the app asleep; back in the
      app past the rest's end it reads "REST OVER" with the next set and
      the lift set up; End rest or the next set brings back "SET 2 OF 3".
      +15 s moves the countdown on. Failing in a way to report: a card
      that flickers or vanishes for good between a set and a rest (the
      restart was refused), a grey photo icon in place of the drawing, or
      no card at all (ActivityKit refused the layout).
- [ ] **The finish takes the card away.** Finish the workout. Passing:
      the card goes the moment the finish screen shows, with no ended card
      left on the Lock Screen; the same when the workout is left without
      finishing.
- [ ] **The island's sizes.** On an iPhone with a Dynamic Island, during
      a lift: compact shows the dumbbell and "1/3" on a set, the countdown
      in a rest, "Go" once it is over; the smallest size (start a Clock
      timer too) shows the same figure alone, never the dumbbell; a long
      press shows the drawing with the figure and the line. A lead lift
      drawn lying down (glute bridge, hip thrust) is drawn shorter, not
      wider than the card allows.
- [ ] **The switch off.** Settings → Notifications → Live Activities
      off, mid-lift. Passing: the card goes at once; a new run or workout
      shows none; on again mid-lift, the card comes back on the set the
      workout is on. iOS's own switch for Tropos in the Settings app still
      works beside it.

## A photo and a few words (Mob2 call 3, 2026-10-28)

A photo's result has "Add a detail": a line of up to 200 characters sent
with the same photo to `analyzeFood` for a second read. The server takes
it as `detail` (`functions/lib/foodPhotoDetail.js`): tidied, refused past
200 characters or when it is not text, and passed to the model as its own
part after the image, with a fixed instruction saying it is data. A
request without one is the request it was. The unit suites drive the
handler's refusal and the request's shape; only the deployed function and
a real scan show the model using it.

- [ ] **Functions deployed.** The deployed `analyzeFood` source contains
      `foodPhotoDetail.readFoodDetail` and `withFoodDetail`, read back from
      the Deploy production run that ships it.
- [ ] **A detail changes the estimate.** On a Pro account, scan a plate,
      open Add a detail, type "cooked in two tablespoons of butter" and
      tap Try again with this. Passing: the result comes back with more
      fat and calories than the first, the photo still shows, Log saves
      the new figures, and the scan counter in Settings went up by one
      for the second read. With the network off, the first result stays
      and the toast says so.

## The Monday review notification (Mob2 call 10, 2026-10-28)

A local notification at 09:00 on Monday, "Your week, reviewed", scheduled
only when a review will be waiting and has not been read, and opening
`/review` when tapped. Its switch is Settings → Notifications → Weekly
review, on unless turned off; it reaches only someone who has allowed
notifications. When the web's push and its Weekly recap switch are both
on, the server's Monday recap push says it instead. The unit suites run
the rules, the schedule and the switch against fakes; only a phone shows
the notification and its tap.

- [ ] **It comes on Monday and opens the review.** On an iPhone with
      notifications allowed and a session logged last week, open the app
      on Sunday evening and leave it. Passing: at 09:00 on Monday the
      notification reads "Your week, reviewed"; tapping it with the app
      closed opens the app on the review, not Home.
- [ ] **A read review is not announced.** Open the review on Monday
      before 09:00, then close the app. Passing: no notification at 09:00.
- [ ] **The test opens the review too.** Settings → Notifications →
      Weekly review → Send test. Passing: the test notification arrives in
      a few seconds, and tapping it opens the review.

## The GPS warms on the run setup screen (Mob2, 2026-10-28)

While the run setup screen (the tile picker or a planned run's launch
card) is open, the app asks for a one-shot fix at once and every 15
seconds, and shows the signal in the header: "Finding GPS", then "GPS
ready" or "Weak GPS". It never asks for location: on the web it waits for
location to be allowed already, and in the app the one-shot asks the
plugin with permission requests off. The unit suites drive the timing and
the gates against fakes; only a phone shows the fix time and the battery.

- [ ] **Start finds a fix waiting.** On an iPhone outdoors, open Run, wait
      for "GPS ready", then tap a tile. Passing: the acquiring rings show
      for under a couple of seconds, or not at all, before the countdown.
- [ ] **Setup asks nothing.** On a new install with location not yet
      decided, open Run. Passing: no location prompt and no signal shown
      until a tile is tapped; the prompt comes with the tap.
- [ ] **Battery and the background.** Leave the setup screen open for ten
      minutes, then lock the phone for ten. Passing: battery use in
      Settings → Battery is in line with a screen left on, and no location
      arrow shows while the phone is locked on the setup screen.

## A run asks for location, and says when it is off (2026-11-10)

On the TestFlight build a run sat on "Finding GPS" and never asked for
location. The location plugin was handed back through a promise, which a
Capacitor plugin never settles, so no watcher was added: iOS never asked,
and no refusal came back to show "Location is off for Tropos". The plugin is
now taken directly; the unit suite fakes it as the bridge makes it, and only
a phone shows the prompt.

- [ ] **The first run asks.** On a new install, open Run and tap a tile.
      Passing: iOS asks to use your location; once allowed, the rings find
      a fix and the countdown starts.
- [ ] **Location off says so.** In Settings → Tropos → Location choose
      Never, then open Run and tap a tile. Passing: "Location is off for
      Tropos" with Open settings, which opens Tropos's page in Settings, and
      a run can still be tracked without GPS.
- [ ] **Location Services off for the phone.** Turn off Settings → Privacy
      & Security → Location Services, then tap a tile. Passing: the same
      words show, not "Acquiring GPS..." with no end.
- [ ] **Location goes off when you leave without a fix.** Somewhere a fix
      is slow (deep indoors), open Run, tap a tile, and back out before
      the rings find one. Passing: the location arrow in the status bar
      goes within about 10 seconds. The one-off fixes the run screen polls
      for while acquiring now give up at their timeout, as the web's do;
      before, each waited for a fix, one more every 3 seconds.

## A pause while the run is already paused (2026-11-10)

The run timer refuses a second pause and a resume while running
(`useRunTimer`): a Pause tapped during an auto-pause added that stretch to
the duration twice, and four of the pause sites had no guard of their own.
The unit suite drives the timer; only a run shows auto-pause and the
buttons together.

- [ ] **Pause during an auto-pause.** On an iPhone, start a run and stop
      at a crossing until auto-pause shows. Tap Pause, wait ten seconds,
      tap Resume and run on. Passing: the duration does not jump, and the
      saved run's time is the moving time, with the stop counted once.

## A flat run counts no climb from its first fixes (2026-11-10)

On a phone an altitude iOS has not measured comes through as 0 with a
negative vertical accuracy, and the run keeps fixes up to 150 m, so a run
that began on Wi-Fi fixes counted the climb from 0 to the street. The
native source now reads it as no altitude, as the web's Geolocation does
(`nativeLocationSource.ts`). The unit suite feeds the plugin's shape; only
a phone gives a Wi-Fi fix. Needs a build with the location fix (#3163).

- [ ] **A run started indoors.** On an iPhone, start a run inside, walk
      out and run a flat kilometre. Passing: the summary's elevation is a
      few metres at most, not the street's height above sea level.

## The streak's days, from the flame (Mob1 call 4, 2026-10-27)

Home's flame opens a sheet: the month's logged days filled in purple,
covered days ringed, "Yesterday's rest day is covered" after one, and See
your badges. Each day carries words for a screen reader ("Monday 26
October, covered"). The unit suites read those words and the large-text
spec measures the sheet at 2× on 320 px; only a phone shows VoiceOver
reading it.

- [ ] **VoiceOver reads the month.** On an iPhone with VoiceOver on, tap
      the flame and swipe through the days. Passing: each day is read once
      as its date and logged, covered or nothing logged, today says
      today, and a day still to come is its date alone.

## The streak against your longest and the next tier (DS5 rule 46, 2026-11-18)

The streak's sheet gains one row under its first line: the next streak
badge with its art, how many days to it and a bar ("Two Week Wonder in 2
days", "12 of 14 days"), then the longest ("Longest 21 days, 10 days to
pass it", or "This is your longest"). A badge already held from a longer
streak is drawn earned and points at the length instead ("2 days to a
7-day streak", then "Week Warrior already earned" on its own line). The
unit suites read the words and the large-text spec measures the sheet; a
phone shows the badge art at its small size and VoiceOver's reading.

- [ ] **The row reads.** On a TestFlight build, tap the flame. Passing:
      the row shows with the art beside the words at the standard text
      size and above them at the largest text sizes on a small phone, the
      art is sharp and greyed with a purple ring round it until the badge
      is earned, and the bar is the same purple.
- [ ] **VoiceOver.** Swipe to the row. Passing: it is one stop, "Two Week
      Wonder in 2 days. 12 of 14 days. Longest 21 days, 10 days to pass
      it.", and the art and the bar are skipped. With a badge held from a
      longer streak it reads "2 days to a 7-day streak. 5 of 7 days. Week
      Warrior already earned. Longest 40 days, 36 days to pass it."

## A reminder asked in setup, naming the next lift (Mob1 call 3, 2026-10-27)

Setup's review has an optional "Remind me on training days" row, 07:30 by
default, previewing the first reminder ("Upper A tomorrow at 07:30"). It
asks for notification permission only when turned on, and writes
`settings/workoutReminders` only then. A lift day's reminder now names the
programme's next workout ("Upper A today"); a run day says "Time to run".
The unit suites run the permission and the schedule against fakes; only a
phone shows the system prompt and the notification itself. On the web the
reminder is a timer in the open page, and the row says so.

- [x] **Turn it on in setup on an iPhone.** A new account, at the review:
      the row is off and nothing has been asked. Turning it on brings up
      the iOS notification prompt; Allow leaves it on with a time field.
      Passing: after Start my plan, Settings → Notifications shows
      Workouts on at the chosen time, and its Next line counts down to the
      first training day.
      Retired: setup's reminder row went with Q66 (13 November 2026). "One
      prompt, both channels" checks the ask that replaced it. (Triage for
      launch-list.md, 2026-11-29.)
- [ ] **The reminder names the session.** With reminders on and the time
      a minute or two ahead on a lift day, lock the phone. Passing: the
      notification reads the next workout as Home's card names it
      ("Upper A today"); after logging that workout and reopening the app,
      the next lift day's reminder names the one after it.
- [x] **Refusing in setup leaves it off.** Don't Allow at the prompt.
      Passing: the switch stays off with the note on where to allow
      notifications, and Settings → Notifications shows Workouts off.
      Retired: setup's reminder row went with Q66 (13 November 2026). "One
      prompt, both channels" checks the ask that replaced it. (Triage for
      launch-list.md, 2026-11-29.)

## Space post notices open the post (2026-10-25)

Props and a comment on someone's Space post now open that post at
`/space/{spaceId}/post/{postId}`, with the comments showing for a comment,
instead of the Space's list. The page reads the one post, draws it with the
Space page's own card and comment sheet, and opens the Space when the post
is gone, refused, or someone else's across a block. Client only: the
callables already store both ids on the notification. The unit suites drive
the tray and the page against the Firestore fake; only two real accounts
show the round trip.

- [ ] **Open a props and a comment notice on a Space post.** On two phones
      (or a phone and the web build), A posts in a Space; B gives the post
      props and comments on it. Passing, on A: the props row opens the post,
      with the Space's name above it opening the Space and A's hand
      as A left it; the comment row opens it with the comments showing and
      B's comment in the list, and a reply from A there raises the card's
      count. A deletes the post from its menu and lands on the Space; the
      comment row then opens the Space too.

## A Space's members' sessions, its week, sharing and search (Run27 call 11, 2026-11-15)

A Space's page has Posts and Sessions: Sessions lists the sessions its
members shared with everyone, from server-written rows
(`spaces/{id}/sessions`, `onActivitySpaceRows`, `onSpaceMemberWritten`,
`onRestrictionWritten`), each post read on its own under the activities
rules. The hero says the week ("38 members trained this week: 127
sessions, 412 km") once at least 5 members trained, counted by the server
from each member's credit (`users/{uid}/spaceWeeks`) through a count and
two sums that need three new collection-group indexes. Share hands the
Space's link to the share sheet or copies it; the directory has a search
field. The unit suites, the functions suites and the rules suite (CI's
emulator) cover each part; only a deploy, real accounts and a phone can
confirm the triggers, the indexes and the share sheet.

- [x] **Deploy, then backfill once.** After Deploy production has shipped
      (the Firestore step waits for the `sessions.activityId`,
      `sessions.authorId` and `spaceWeeks.spaceWeek` indexes and the two
      `spaceWeeks` composites to be READY), run
      `node functions/scripts/backfill-space-sessions.js adaptive-fitness-af8bb`
      with a service account. Passing: it prints totals with `rowsAdded`
      above 0, and a second run prints `rowsAdded: 0`. Then open the
      Functions logs for `onSpaceMemberWritten` and the session triggers:
      no `FAILED_PRECONDITION` (a missing index) after the first session
      saved.
      Done 15 Nov 2026: Backfill Space sessions run `43729535746`, green.
      Both passes read 73 Spaces and 7 members, recounted 7 weeks (so the
      week's count and sum queries were served) and printed `rowsAdded: 0`:
      no member had a public session of the last four weeks to bring in.
      Its log step read "No missing-index errors in the last two days." The
      script and workflow were removed with Compat1 (19 Dec 2026).
- [ ] **A public session reaches the Space; a narrower one does not.**
      Accounts A and B are both in Runners. A finishes a run shared with
      everyone. Passing: on B, Runners → Sessions shows A's run within a
      minute, with its map cut at A's privacy zones as in Explore. A makes
      it followers only from the post's menu. Passing: B's Sessions no
      longer shows it once B reopens the Space. A followers-only and a
      private run never show.
- [ ] **Blocks and restrictions.** B blocks A. Passing: neither sees the
      other's sessions in any Space's Sessions. A moderator restricts A
      (Admin moderation → Restrict user). Passing: A's sessions leave every
      Space's Sessions for everyone, and Lift brings A's recent public ones
      back.
- [ ] **The week.** In a Space where at least 5 accounts saved a session
      this week. Passing: the hero's second line reads "N members trained
      this week: N sessions, N km" (N mi for a miles account) and names no
      one; with 4 or fewer it shows no line.
- [ ] **Share on an iPhone.** On a TestFlight build, open a Space and tap
      Share (top right of the photo). Passing: the iOS share sheet opens
      with "Join me in … on Tropos" and the `https://troposfit.com/space/…`
      link; Copy and paste it into Notes to see the link. On the web build
      in a desktop browser, Share says "Link copied." Once
      `IOS_APP_ID_PREFIX` is set ("troposfit.com links open the app", below), tapping
      the link in Messages on a phone with Tropos opens that Space in the
      app; without the app it opens troposfit.com's App Store page (App1
      Q52; the web app's sign-in until then).
- [ ] **Search.** Together → Spaces, type "brighton". Passing: Brighton
      Marathon and Brighton Half Marathon are listed, whatever the country
      chip says; tapping one opens its Space; Clear search brings the rows
      back. At 2× text the field and rows fit the screen.

## A routine's workout under way (2026-10-25)

A saved routine's workout left with a set done is offered on Home (its
hero: "In progress", the routine, the next set, Resume) and on Train's
strip, and Resume opens the routine's page carrying on without asking. It is offered only while
the routine still builds the same session, which the app learns by
following that routine's document. The unit suite covers the rules and
the page; these need a phone and a second device.

- [ ] **Resume from Home, on an iPhone.** Start a routine from Train,
      tick a set, close it. Passing: Home's hero shows the routine's name,
      the set to go back to, the sets done and the time; Resume opens the
      routine with the set ticked and no question first; Train's lift tab
      shows its strip at the top.
- [ ] **Deleted on another device.** With a routine's workout kept on
      phone A, delete the routine on device B. Passing: within a few
      seconds, A's Home and Train stop offering it, without reopening
      the app.
- [ ] **Offline in the gym.** In airplane mode, close a routine's workout
      with a set done and open Home. Passing: the hero offers it (the
      routine was read on this phone when it was started), and Resume
      opens the workout.

## Leaving a workout says it was kept (2026-10-25)

Every way out of a workout with a set done says "Workout kept" once, as
the workout screen goes: Close, the browser's Back, Android's back button
and leaving a routine's page. The unit suite drives each of those
(`WorkoutSessionDraftRecovery.test.tsx`); the gestures only a phone has
are below.

- [ ] **The edge swipe in the iPhone app.** Capacitor's web view leaves
      back and forward swipes off, and the app does not turn them on, so
      swiping in from the left edge during a workout with a set done
      should do nothing. Passing: nothing happens; or, if the swipe does
      go back, "Workout kept" shows once and Home's hero offers the
      workout.
- [ ] **The edge swipe in Safari on an iPhone.** In the web build, on
      Train with a set done, swipe back from the left edge. Passing: the
      workout closes to Train, "Workout kept · Resume it from Home or
      Train." shows once, and the day's card offers Resume. Tap Close on
      another workout instead: one toast, not two.
- [ ] **Android's back button**, once the Android app exists. Passing:
      Back during a workout with a set done closes it to Train with one
      "Workout kept", and Back on a routine's workout leaves the page with
      one too.

## A runner's welcome back (survey item 49, 2026-10-25)

Home greets a runner coming back: a free runner two weeks or more since
their last run is offered an easy run (`RunReturnSheet`), and a race plan
three weeks or more since opens the fell-behind sheet in its welcome-back
register (`run-return`, ADR-0004's amendment). The rule, the read and both
sheets are covered by unit suites against the Firestore fake; only a phone
can confirm the run starts with its voice, and only a real account with
real history can confirm the timing.

- [ ] **Free runner, on the phone.** An account whose athlete type is
      Runner or Hybrid, free running, whose last saved run is 15 or more
      days old (the emulator's seed, or a real account left alone).
      Passing: Home opens "Welcome back · It's been about 2 weeks since
      your last run" once, alone, after the launch animation. Start with
      an easy run lands on the Run page and starts Easy 20 with the GPS
      search and its voice cue, with no second Start. Back on Home, the
      sheet does not open again, then or after the app is closed and
      reopened.
- [ ] **Race plan, three weeks out.** A race-prep account, race still
      ahead, whose last run and last workout are both more than 30 days
      old: the weekly check sweeps only accounts active in the last 30
      days, so no weekly prompt is pending. Passing: Home
      opens "Welcome back · It's been a while between runs" with Rebuild
      my plan, My race moved and Not now, and no runs-of-target line;
      Rebuild re-plans with easy running first and toasts the plan's
      length; the sheet does not come back.
- [ ] **Offline.** With the phone in airplane mode, the same accounts
      open Home and see no welcome back (the absence is measured only from
      a server-confirmed read).

## A new name reaches the notifications already sent (2026-10-25)

`onPublicProfileIdentityChanged` now carries a new public name to the
notifications the person sent in the last 90 days: `fromName`, and the
sentence the tray shows, which starts with it. It reads them through a new
`items` (fromUserId, createdAt newest first) collection-group index, which
the emulator does not enforce. Notifications store no photo. A rename from
before the deploy is not carried back; those notifications expire within
90 days. The unit and emulator suites cover it; only a deploy confirms the
index and the trigger in production.

- [ ] **Rename, then read the other tray.** After Deploy production has
      shipped (the Firestore step waits for the new index to be READY), on
      account A give B props and comment on B's session, then change A's
      name in Settings → Profile. Passing, on B within a minute: the rows
      read "{new name} gave you props" and "{new name} commented on your
      activity". The log line `onPublicProfileIdentityChanged.resynced`
      counts `notification` and names no one, and Cloud Logging has no
      "requires an index" error from the function.

## Partner streaks, retired (Trim1 call 3(b), 2026-11-12)

Partner streaks are gone: the card on a mutual follow's profile, the
"Streak ready" chip on People's rows, the `startPartnerStreak` callable,
the two session triggers' streak step and the bond's rule. Two people who
train together use a Circle, which keeps no streak. The rows this file
held for partner streaks went with them. These need the release and the
Firebase console.

- [ ] **The release removes the callable and the rule.** Passing: the
      Deploy production run's Firestore and Functions stages are green,
      Firebase console → Functions no longer lists `startPartnerStreak`,
      and the deployed rules have no `partnerBonds` match.
- [ ] **Stored bonds are cleared.** After that release, from the repo
      root with operator credentials:
      `DRY_RUN=true node functions/scripts/purgePartnerBondDocs.js`, read
      the count, then run it without `DRY_RUN`. Passing: a second dry run
      reports 0 bonds, and Firestore console shows no `partnerBonds`
      collection. Once this is ticked, account deletion's own delete of a
      member's bonds (step 3b) and its inventory entry
      (`partnerBondsMember`) can go.
- [ ] **The profile and People.** On two TestFlight accounts that follow
      each other. Passing: the other's profile has no streak card, People
      has no "Streak ready" chip, and a session saved by each on the same
      day writes nothing under `partnerBonds`.
- [ ] **An older build.** A TestFlight build from before this change, on
      two accounts that follow each other. Passing: the other's profile
      shows no streak card (its read of the bond is refused), and nothing
      else on it changes.
- [ ] **Deleting a session.** Open a saved workout or run and tap
      Delete. Passing: the confirmation's second sentence reads "Badges
      you’ve already earned stay." and says nothing about a streak. It
      named streaks while partner streaks existed; your own streak can
      get shorter when a day's only log is deleted.

## Circle invite codes expire (2026-10-25)

A Circle's invite code works for seven days after it is made, and
`joinGoalSpace` refuses it after that; the owner makes a new one from the
Circle's sheet (`renewGoalSpaceInviteCode`), which stops the old one at
once. A code made before this deploy is as old as its Circle, so a Circle
more than a week old needs a new code before anyone else can join; nobody
already in one is affected. The unit suites hold the rule on both sides;
only a deploy can confirm the callables run it.

- [ ] **A new code, a replaced code, an old Circle's code.** After Deploy
      production has shipped (`joinGoalSpace` and
      `renewGoalSpaceInviteCode` are on the deployed-source list), on
      account A start a Circle. Passing: the invite sheet shows the code
      and "Works until HH:MM on Ddd D Mmm", seven days on. In the Circle's
      sheet tap New code, then on account B join with the first code:
      "That invite code has expired. Ask whoever invited you for a new
      one." Join with the new code: B is in. A Circle A made more than a
      week before the deploy shows "This code has expired." and Make a new
      code, and everyone already in it still opens it.

## Meet-ups in a Circle (Run26 call 4, 2026-11-14)

A Circle member plans a run or a lift with a day, a time and a place; the
others say they're in, and the organiser or the owner calls it off. The
`circleMeetup` callable writes every meet-up, the rules let only members
read them, and two collection-group indexes (`meetups.organiserUid`,
`meetups.going`) serve the account-deletion sweep. The unit suites hold
both sides and the rules test runs on CI's emulator; only a deploy and two
real accounts can confirm the callable, the notices and the indexes in
production.

- [ ] **Plan, answer, call off.** After Deploy production has shipped (the
      Firestore step waits for the two `meetups` indexes to be READY), on
      account A open a Circle with account B in it and tap Plan a meet-up.
      Passing: the sheet takes Run or Lift, a name, a day, a time and a
      place; after Plan it the Circle's row on Together reads the meet-up's
      name and "Sat 21 Nov · 08:00" style time, and B's tray has "A planned
      a group run", which opens Together. On B, I'm in turns the line into
      "You and A are going". On A, Call it off asks first, then B's tray
      has "A called off a group run".
- [ ] **Two time zones.** With B's phone set to another time zone
      (Settings → General → Date & Time), open the same Circle on B.
      Passing: B sees the start in B's own time (a London 08:00 reads as
      03:00 in New York), and A still sees 08:00.
- [ ] **Leaving takes your part.** B leaves the Circle. Passing: A's sheet
      no longer names B as going, and a meet-up B planned is gone.

## A Circle shows its week (1 January 2027)

A Circle's sheet shows which days each member ran or lifted this week and
everyone's sessions against everyone's plans, its row on Together says who
trained today, and the finish screens say what the session did for it. The
server counts each week when a session is saved (`onWorkoutCreated`,
`onRunCreated` through `functions/lib/circleWeeks.js`), and the
`circleWeek` callable brings weeks up to date, sends cheers and holds a
member's own switch. The unit suites hold both counts to each other and the
rules tests keep a client from writing either; two real accounts are needed
for the rest.

- [ ] **A session reaches the others.** After Deploy production has shipped
      and both phones have a build with this in it, put accounts A and B in
      one Circle. B saves a run. Passing: B's finish screen has the Circle's
      card with the run in its count; within a minute, reopening the Circle
      on A shows a run mark under today on B's row, "Ran today", and one more
      done. Delete the run on B: the mark goes on A.
- [ ] **A cheer.** On A, tap the hand on B's row. Passing: it fills with a
      tick, B's tray has "A cheered you on" once, which opens Together, and
      Recent on both says so. A second tap does nothing.
- [ ] **Want a push.** On B, tap Want a push. Passing: A's tray says B wants
      a push this week, and A's row for the Circle does too. Tap it again on
      B: it goes from both.
- [ ] **Days switched off.** On B, switch "Show my training days" off in the
      Circle. Passing: A sees "Days not shown" on B's row with no marks, the
      count drops B's sessions, and a session B then saves does not bring
      them back.
- [ ] **No signal.** In aeroplane mode, save a lift and open the Circle.
      Passing: your own row has today's mark.

## Meet-up reminders, weekly meet-ups, pace groups and renaming a Circle (Run27 calls 10 and 11, 2026-11-15)

`hourlyMeetupSweep` (half past each hour) sends each meet-up's reminder
about 24 hours before it starts and plans a weekly one's next once it is
over; `renameGoalSpace` lets a Circle's owner rename it. The unit suites
drive both on the in-memory Firestore with the real notification writer,
and the rules spec runs on CI's emulator; only a deploy, the two new
`meetups` indexes and real phones can confirm the sweep, the push and the
rename in production.

- [ ] **The indexes are READY.** After Deploy production, the Firestore
      step's readiness gate passes for `meetups/fields/remindAt` and
      `meetups/fields/repeatAt` (collection group, ascending). Passing: the
      first `hourlyMeetupSweep` run after it records success in its job
      run, with no `FAILED_PRECONDITION` in its log.
- [ ] **The reminder, once, as a push.** On account A plan a run in a
      Circle with B in it, starting between 30 and 31 hours from now; on B
      tap I'm in. Leave both phones with notifications allowed. Passing:
      about 24 hours before the start (within the hour after), A and B each
      get one push titled "Coming up", "Group run on <day> at <time>. You
      and 1 other are in.", in each phone's own time zone; tapping it opens
      Together; the tray has one such row each, and no second one comes an
      hour later.
- [ ] **Circles switched off.** Repeat with B's Settings → Notifications →
      Circles off. Passing: A gets the reminder and B gets neither the push
      nor the row.
- [ ] **Called off.** Plan another, B in, then call it off on A before the
      24-hour mark. Passing: B gets "A called off a group run" and no
      reminder at the 24-hour mark.
- [ ] **Every week.** Plan a run with Every week on, starting within the
      next day. Passing: the card says "Every week"; within an hour of three
      hours after its start, the Circle's row on Together reads the same
      name a week on at the same time, with only A going, and no notice
      reached B.
- [ ] **Pace groups.** Plan a run with pace groups "5:30 and 6:15 /km".
      Passing: the card shows "Pace groups: 5:30 and 6:15 /km"; with Lift
      chosen the field is gone and the card shows none.
- [ ] **Rename.** On A (the owner) open the Circle, tap Rename circle, type
      a new name and Save name. Passing: the sheet's title and the row on
      Together show it at once, and on B the Circle shows the new name after
      pulling to refresh. On B, the sheet offers no Rename circle.

## Names that follow you, and notices that open the post (survey items 57 and 58, 2026-10-24)

A new public name or photo is carried to the person's recent posts,
comments, memberships and challenge places by
`onPublicProfileIdentityChanged`, which reads activity comments through a
new `items` (authorId, text) collection-group index. Accepting a follow
request tells the person who asked; a props or comment notice opens the
post. The unit and emulator suites cover each; only a deploy and real
accounts can confirm them in production.

- [ ] **Rename, then look from another account.** After Deploy production
      has shipped (the Firestore step waits for the new index to be READY;
      `onPublicProfileIdentityChanged` is on the deployed-source list), on
      account A change the name and the photo in Settings → Profile.
      Passing, from account B within a minute: A's recent post in the feed,
      A's comment on B's post, A's Space post and comment, A in a shared
      Circle and on a challenge leaderboard all show the new name and
      photo. The function's log line `onPublicProfileIdentityChanged.resynced`
      shows the counts and no name. A post older than 90 days keeps the old
      name, by design.
- [ ] **Accept a request on one phone, read it on the other.** B asks to
      follow A (A approves followers); A accepts from the tray. Passing: B's
      tray shows "A accepted your follow request" and the row opens A's
      profile, which now shows A's followers-only sessions.
- [ ] **Open a props and a comment notice.** B gives props on and comments
      on A's session. Passing, on A: the props row opens the session, the
      comment row opens it with the comments showing. Delete the session
      and tap the comment row again: it opens B's profile.

## Cold start: what loads before the first paint (step 8, 2026-10-24)

Login paints without framer, Home without its closed sheets, the composers
without the word lists; a returning device starts Firestore and the
signed-in shell with the app's own code; `dist/index.html` preloads the two
first-paint fonts; and the diary row reads a 160 px thumbnail of a meal
photo instead of the 1280 px photo. The dist checks and unit tests cover
what ships; these need a browser's Network panel or an iPhone.

- [ ] **The meal photo thumbnail, on an iPhone.** Scan a meal: the diary
      row shows its photo, sharp at 52 pt. Delete the meal and both files
      go (`food-photos/{uid}/{mealId}.jpg` and `.thumb.jpg`). A photo scanned
      before this build still shows in its row, read from the photo itself.
- [ ] **The fonts, on a first web visit.** In a private window, open the
      app: the Network panel shows both Latin woff2 files requested from
      the HTML (initiator: preload), the text never swaps face, and the
      console has no "preloaded but not used" warning on Home.
      STATUS 2026-10-25: on the live Hosting build in Chromium, both files
      were requested from the HTML at the entry's moment and once each (so
      `crossorigin` matches). The Welcome screen draws no Archivo, so that
      preload waits there for the first figure; headless Chromium logged
      no warning for it within 7 s. Home still needs an account.
      STATUS 2026-10-25 (emulator): Home's half, on the e2e build against
      the Auth and Firestore emulators, served by `vite preview` on
      localhost, NOT on production. Signed in as the seeded account,
      Home reloaded eight times in headless Chromium (five with the cache,
      three with it disabled) with CDP's Network and Log domains on: both
      woff2 files were requested from the HTML (initiator: parser) at the
      entry's moment, once each, and no "preloaded but not used" warning
      reached `Log.entryAdded` or the console within 7 s of any reload.
      The face swap was not checked. Production with an account remains.
- [ ] **A returning launch.** Signed in, reload with the Network panel
      open: the firebase-db, Home and Layout chunks start alongside the
      entry, not after Auth's requests; signed out with the device never
      signed in, none of them load on Login.
      STATUS 2026-10-25: checked on the live Hosting build in Chromium. A
      first visit's Welcome screen preloaded both fonts from the HTML, each
      fetched once, and loaded no Home, Layout or motion code, but it did
      load firebase-db: `MinVersionGate` imported Firestore before seeing
      that nobody was signed in. It now waits for Auth first
      (`MinVersionGate.test.tsx`), so recheck after that deploys. With the
      signed-in-before mark set, firebase-db, Home, Layout and the motion
      root started about 270 ms after the entry, ahead of Login and every
      Google request. The signed-in reload and Home's fonts still need an
      account.
      STATUS 2026-10-25 (later): with the gate's fix live, a first visit
      still loaded firebase-db. The share sheet and the one-time
      maintenance were mounted at the root for everyone, and both import
      Firestore; they now mount only for a signed-in person
      (`signedInRootOverlays.test.tsx`). Recheck after that deploys.
      STATUS 2026-10-25 (emulator): the signed-in reload, on the e2e build
      against the Auth and Firestore emulators, served by `vite preview`
      on localhost, NOT on production, so no network latency is in these
      figures. Signed in as the seeded account, Home reloaded eight times
      in headless Chromium (five with the cache, three with it disabled),
      timed from CDP `Network.requestWillBeSent`. The entry started 29 to
      37 ms after the document; firebase-db 26 to 61 ms after the entry,
      Layout 33 to 77 ms and Home 35 to 81 ms after it. Auth's first
      request (the emulator's `accounts:lookup`) came 170 to 308 ms after
      the document, so firebase-db started 104 to 215 ms before it, Layout
      93 to 199 ms and Home 88 to 195 ms before it. The three chunks start
      alongside the entry, not after Auth. Production with an account
      remains.
- [ ] **Analytics' config read, on the web.** Every web visit logs a 403
      from `firebase.googleapis.com/.../webConfig`: Google answers
      `API_KEY_SERVICE_BLOCKED`, because the web API key's API restrictions
      leave out the Firebase Management API, which Analytics calls for its
      config. Analytics falls back to the measurement ID in the app's
      config, so events still arrive; the cost is an error in every
      visit's console. In Google Cloud → APIs & Services → Credentials, add
      Firebase Management API to the browser key's allowed APIs. Passing:
      a private window shows no 403 and no "Failed to fetch this Firebase
      app's measurement ID" warning.

## Blocking both ways (Polish3 call 1, 2026-10-24)

A block now hides each person from the other. `onBlockWritten` writes the
person blocked's copy of each block (`blockedBy/{them}/users/{blocker}`),
`useBlockedUsers` merges it into the set the feed, Explore, Spaces,
comments, props, boards, search and the tray filter on, a blocker's profile
reads as not available, and the rules refuse a single read of the
blocker's public profile or of either's post. The unit, rules and emulator
suites cover each half; only a deploy and two real accounts can confirm the
trigger runs in production and the two apps agree.

- [x] **Backfill the blocks made before the deploy.** Once Deploy
      production has shipped `onBlockWritten` (check its deployed source),
      run the backfill with credentials that can write Firestore:
      `node functions/scripts/backfill-block-mirror.js adaptive-fitness-af8bb`,
      or let the Backfill block mirror workflow run it with the deploy's
      credentials: it runs by itself when the workflow, the backfill or
      `functions/lib/blockMirror.js` changes on main, and from the Actions
      tab on demand.
      Passing: it prints its totals, and a second run prints `mirrored: 0`
      and `removed: 0` (the workflow runs it twice and checks this).
      STATUS 2026-10-25: done by the workflow's first run, on the merge
      that made it run by itself. Both passes printed `checked: 0`,
      `mirrored: 0`, `removed: 0`: production had no blocks yet, so the
      trigger alone keeps the mirror from here.
      STATUS 2026-12-19: every run since printed the same, the last
      `48421611806` on 9 Dec. The script and workflow were removed with
      Compat1.
- [ ] **Block from one account, look from the other.** On two phones (or
      a phone and the web build), account A follows B and both have shared
      a public session; A blocks B from B's profile. Passing, on B, without
      reopening the app: A's posts leave the feed, Explore and any Space;
      A's comments and props leave B's posts; A is gone from the friends
      board and challenge leaderboards; searching A's name finds nothing;
      opening a link to A's profile says "This profile isn't available"
      with no name or photo, the same words as a deleted account. On A:
      B's profile shows B's name, Unblock and nothing B shared. In the
      Firebase console, `blockedBy/{B}/users/{A}` exists. Unblock on A, and
      both ways come back (follows do not: blocking ended them).

## Lift boards: the heaviest set of who you follow (Run30 call 3, 2026-11-23)

Every saved workout's heaviest set of each barbell lift is recorded
(`onWorkoutCreated`, `functions/lib/liftBoards.js`), and a barbell lift's
page has a Leaderboard of the people you follow, from workouts they shared,
across no block and never a restricted account's. The unit, rules and
emulator suites cover the board's privacy and the deletion sweep; only a
deploy and two real accounts can confirm the rest.

- [ ] **The functions and index deployed.** After Deploy production runs
      for this change, `getLiftBoard` and `onLiftPostWritten` are in the
      Firebase console's function list and the release's source read-back
      passed for them and the three workout triggers. In Firestore →
      Indexes → Single field, the exemption for `lifters.uid` (collection
      group) reads Enabled: without it an account's deletion fails on its
      sweep.
- [x] **The workouts saved before it, backfilled once.** After the row
      above passes (the functions deployed and `lifters.uid` Enabled), run
      the Backfill lift boards workflow (Actions, or a dated line in
      `.github/backfill-lift-boards.request` on main), which runs
      `functions/scripts/backfill-lift-boards.js` as a dry run, printing
      the accounts, workouts and lifters it read, then with `apply`.
      Passing: it ends with `"dryRun": false` and an
      `entriesWritten` count, and a second `apply` run changes nothing
      (it is safe beside the live triggers). Put the date here:
      28 Nov 2026, Backfill lift boards run `46140458954`. The dry run read
      8 accounts, 39 workouts, 33 with a barbell lift and 0 lifters with
      one in a shared post; the apply ended `"dryRun": false`,
      `entriesWritten: 0`. With no shared lifter there was no entry to
      place, so no second run was made. The script and workflow were
      removed with Compat1 (19 Dec 2026).
- [ ] **A board seen from two accounts.** Account B follows A (accepted).
      A logs Bench Press and shares the workout with followers. Passing, on
      B's Bench Press page, Leaderboard: A's row with A's heaviest set, in
      B's unit, and B's own row placed by weight. Then on A: make the post
      private (B's board drops A), block B (B sees nothing of A). An
      account that does not follow A never sees A's row; with nobody on it,
      B's tab shows B's best, the line and Invite a friend, which opens
      People.

## Segments: timing runs, and who sees a board (Run26 call 3, 2026-11-14)

Every saved GPS run is timed on the segments it ran (`onRunCreated`,
`functions/lib/segments.js`), and a segment's board shows only the people
you follow, from runs they shared, outside their privacy zones, across no
block and never a restricted account's. The unit, rules and emulator suites
cover the matcher, the board's privacy and the deletion sweeps; only a
deploy, two real accounts and a real run outdoors can confirm the rest.

- [ ] **The functions and indexes deployed.** After Deploy production runs
      for this change, `createSegment`, `deleteSegment`, `getSegmentBoard`
      and `onPrivacyZoneWritten` are in the Firebase console's function
      list and the release's source read-back passed for them and
      `onRunCreated`. In Firestore → Indexes → Single field, the
      exemptions for `segmentEfforts.segmentId` and `board.uid` (collection
      group) read Enabled: without them a segment's deletion, and an
      account's, fail on their sweep.
- [ ] **A run timed outdoors, beside Strava.** Make a segment from a run
      along a stretch that also has a Strava segment, then run it again
      with both apps recording. Passing: within a minute of saving, the
      run's page lists the effort, and its time is within a few seconds of
      Strava's for the same stretch (Strava times between its own nearest
      points, so a second or two either way is expected).
- [ ] **A board seen from two accounts.** Account B follows A (accepted).
      A runs the segment and shares the run with followers. Passing, on
      B's segment page: A's row with A's time. Then on A: take the share
      back (B's board drops A), draw a privacy zone over the segment's
      start (B's board drops A at once), block B (B sees nothing of A).
      An account that does not follow A never sees A's row.
- [ ] **Deleting an account takes its segments.** Delete a test account
      that made a segment another account has run. Passing: the segment is
      gone from the other account's run page and its efforts on it are
      gone in the console (`users/{other}/segmentEfforts`).
- [ ] **Making one on the phone.** On a saved outdoor run's page, tap
      Make a segment. Passing: the page scrolls to the map, the stretch is
      drawn over the route, a tap on the map moves the nearer end, both
      sliders move with a thumb at 2× text, the length reads "Length …",
      a stretch under 400 m says so and keeps Save off, and Save opens the
      new segment's page with "Segment saved". The map's credit stays
      visible throughout.
- [ ] **A run's efforts after saving.** Run along the segment, save, and
      open the run from the finish screen. Passing: within a few seconds a
      Segments card appears with the time and "Your 2nd best" (or the
      place it earned), and the row opens the segment's page with you on
      its board.

## Apple's name, and the second account made visible (survey item 22, Polish2 call 3, 2026-10-21)

Native Apple sign-in now keeps the name Apple shares on the first
sign-in, setup never names a person from a Hide My Email address, Login
marks the way in this phone last used "Last used", and setup's first
screen says how the new account was made with a way to sign in another
way. The unit suite covers each with the plugin and Firebase faked; only
a phone and a real Apple ID can confirm what Apple sends.

- [ ] **The name Apple shares.** On a TestFlight build, delete the app's
      entry under Settings → Apple ID → Sign in with Apple, then sign in
      with Apple choosing Hide My Email. Passing: setup's name field and
      the public profile show the Apple ID's name, not a random string.
- [ ] **Last used.** Sign out and open Sign in. Passing: Continue with
      Apple reads "Last used", and nothing else does.
- [ ] **Sign in another way.** Sign in with Google on the same phone.
      Passing: setup's first screen says "Setting up a new account with
      Google (your address)", and "Used Tropos before? Sign in another
      way" returns to Sign in.

## A paywall with no store, portrait only (survey items 39 and 40, 2026-10-21)

An iPhone build without RevenueCat's key (the state `deploy-ios.yml` builds
until its activation order is done) can only refuse a purchase, so the
Upgrade page and ProModal now show no price, no checkout and no Restore
there, and say Pro isn't on sale in this version yet. The app turns with the
phone only to portrait. HealthKit, the run's location watcher and the
native reminders' permission and cancel paths are now unit-tested with
their plugins faked. These need a device.

- [ ] **The paywall in a build with no store.** On a TestFlight build made
      without `VITE_REVENUECAT_IOS_KEY`, open Pro from Home and from a
      Pro-gated feature. Passing: both say "Pro isn't on sale in this
      version of the app yet", with no price, no Continue, no Restore, and
      the sheet and page close.
- [ ] **Portrait only.** Turn the phone sideways on Home, a run and a
      workout. Passing: the app stays upright.

## Failed reads, loading and tap targets (survey items 52 to 57, 2026-10-21)

A read that fails now says so with Try again instead of an empty state
(an exercise's history, the Circle share sheet, the weekly review, who you
follow); Settings → Health and Home's steps tile wait for the first read;
eight controls under 44 px are full size; a weight changed in Settings is
today's weigh-in; a photo saves for an account with no public profile;
taking a drink back just after midnight takes it from the day it was drunk.
The unit and rules suites cover the logic; these need a device.

- [ ] **Settings → Health opens without a guess.** On a TestFlight build
      connected to Apple Health, open Settings → Health. Passing: a
      placeholder, then today's steps; never a 0 or "No steps yet" first.
- [ ] **A weight changed in Settings reaches Home.** Change the weight in
      Settings → Profile, then open Home. Passing: the weight tile shows the
      new weight dated today, and the weight chart has today's point.

## App cost rows (survey items 41, 42, 45 and 46, 2026-10-20)

Home reads this week's meals and 60 weigh-ins, the daily logs read covers
this month and week, the challenges listener reaches back eight days and
its reads follow the challenges' ids, the Spaces directory reads each Space
once for every copy open, the training-load curve reads only on the
Performance page (since Trim1 call 5, 2026-11-11: only while the score's
details are open on the Analytics overview), and a return to the app re-claims an unchanged push token
twice a day rather than every time. The unit suites cover the logic; these
need a device.

_Note 2026-11-15 (App1 Q16): the training-load curve is gone, so it reads
nothing anywhere; the rows below stand for the other reads._

- [ ] **Push survives a day of returns, and sign-out still works.** On a
      TestFlight build with push on: leave and return to the app thirty or
      more times over a day, then sign out. Passing: sign-out completes, and
      a test push sent after signing back in arrives.
- [ ] **A new account's first-meal prompt and first-week card.** On a new
      account, log one meal, then open Home the next day. Passing: the
      first-meal prompt is gone. On a legacy account the first-week card
      shows the meal done; a v2 account's card has no meal row, only its
      first workout and first run (`firstWeek.ts`, `trainingOnly`).

## Server cost rows (survey items 43 to 46, 2026-10-20)

A post reaches its followers a page of 100 at a time, with five minutes
to do it; the scheduled sweeps reach the most recently active first and
stop before their time runs out; the hourly nudge reads nothing more for a
user outside their send hours; the fastest-effort scan reads only open
challenges; feed copies and notifications expire. The unit and emulator
suites cover the logic. Feed copies and notifications written before this
release carry no `expiresAt` and are kept: at today's size that is too
little to be worth a backfill script.

- [ ] **The release carries the TTL policy and the trigger's timeout.**
      Passing: Firestore console → TTL policies lists `items.expiresAt`
      as active (the Firestore stage's readiness check waits for it), and
      Functions → `onActivityCreated` → Details shows a 300 s timeout.
- [ ] **A sweep's run record says when it was cut short.** Passing: the
      latest `weeklyPerformanceRollup` and `hourlyStreakNudge` run records
      in `jobRuns/{name}` carry `lastSummary.stoppedAtTimeLimit: false`.
      A `true` is the sign the sweep needs splitting, not a failure.

## Restriction and identity rows (survey items 18 and 20, 2026-10-20)

A restriction now outlives deleting the account (S4e, STATUS 2026-10-20),
a public name the filter refuses is taken back on the server, and a
member's Circle events are held to twenty an hour. The unit, rules and
emulator suites cover the logic; these need the release and real sign-ins.

- [ ] **The release carries the two triggers and the bound secret.**
      Passing: the Deploy production run's Functions stage is green, and
      Firebase console → Functions lists `onAuthUserCreated` and
      `onPublicProfileWritten`, each with `BILLING_HMAC_SECRET` bound where
      the trigger metadata test says (`onAuthUserCreated`, `liftRestriction`),
      and Firestore console → TTL policies lists
      `restrictedIdentities.expiresAt`.
- [ ] **A restriction follows the same Google account.** On a TestFlight
      account signed in with Google: restrict it from the moderation page,
      delete it from Settings → Account, then sign in again with the same
      Google account. Passing: Firestore console shows
      `globalRestrictedUids/{new uid}` with `carriedFromDeletedAccount:
true`, the app shows the restricted notice before a post, and
      `restrictedIdentities` holds two documents with only `reason`,
      `createdAt` and `expiresAt`.
- [ ] **Lift clears it for good.** Lift that account's restriction, delete
      it again and sign in with the same Google account. Passing: no
      `globalRestrictedUids` document for the newest uid.
- [ ] **A name past the filter comes back to none.** Passing: a name the
      filter refuses, written to `users/{uid}/public/profile` from the
      Firestore console, reads null within a minute and the profile shows
      the person unnamed.

## Friends board, retired (Trim1 call 3(a), 2026-11-12)

The friends board is gone: its card on the feed, its full list, the Show
my week switch, the `setBoardSharing` callable and the tally the server
kept (`friendsBoard/{uid}`). The league is the one weekly ranking. The
five device rows this section held went with it. These need the release
and the Firebase console.

- [ ] **The release removes the callable and the rule.** Passing: the
      Deploy production run's Firestore and Functions stages are green,
      Firebase console → Functions no longer lists `setBoardSharing`, and
      the deployed rules have no `friendsBoard` match.
- [ ] **Stored weeks are cleared.** After that release, from the repo
      root with operator credentials:
      `DRY_RUN=true node functions/scripts/purgeFriendsBoardDocs.js`,
      read the two counts, then run it without `DRY_RUN`. Passing: a
      second dry run reports 0 weeks and 0 answers, and Firestore console
      shows no `friendsBoard` collection. Once this is ticked, account
      deletion's own delete of `friendsBoard/{uid}` and its inventory
      entry (`friendsBoardOwn`) can go.
- [ ] **The feed's week card.** On a TestFlight account following two or
      more people, with a session this week. Passing: Following shows
      "Your trajectory" under the third post where the board was, and no
      board.
- [ ] **The weekly challenge's leaders.** Joined, with one lift this
      week. Passing: the card on Together lists up to three people under
      "Leading this week", with "You" picked out if you are one of them;
      before joining, and with no session yet, it lists nobody.
- [ ] **An older build.** A TestFlight build from before this change,
      on an account following two or more people. Passing: its feed's
      board reads "Nothing to compare yet" (its reads are refused), and
      its Show my week switch answers "Couldn’t change who sees your
      week. Try again." Nothing else on it changes.

## Follow approval (Polish2, 2026-10-20)

An account approves each follower unless it turns that off (Settings →
Social & privacy → Approve followers). The rules suite
(`firestore.followRequests.rules.test.ts`) and the emulator trigger tests
cover the logic; these need two real accounts.

- [ ] **The release carries the rules and the trigger.** Passing: the
      Deploy production run's Firestore and Functions stages are green, and
      Firebase console → Functions lists `onFollowRequestCreated`.
- [ ] **A follow to someone who never chose is a request.** On two
      TestFlight accounts, A (never touched the switch) and B: B taps Follow
      on A's profile and it reads Requested; A's bell shows "B asked to
      follow you" and People lists B under Follow requests. Passing: Accept
      makes B's button read Following on B's next look, and a followers-only
      session A shares then shows on A's profile for B.
- [ ] **Declining, cancelling and the switch.** Passing: a declined request
      leaves B's button at Follow; B tapping Requested cancels it and A's
      list no longer shows it; with A's switch off, B's Follow is immediate
      and reads Following at once.

## Follow counts kept by the server (2026-11-10)

A profile reads someone else's follower and following numbers from
`followCounts/{uid}`, which two new triggers recount from the follow lists
(`functions/lib/followCounts.js`). It is step 1 of closing the follow
lists: until now any signed-in account could list anyone's followers and
following, because the counts were read from those lists. Only production
shows the triggers deployed and the counts landing.

- [ ] **The triggers deployed.** After Deploy production runs for this
      change, `onFollowerEdgeWritten` and `onFollowingEdgeWritten` are in
      the Firebase console's function list, and the release's source
      read-back passed for both.
- [ ] **A follow lands in the count.** From a second account, follow the
      first. Passing: within a few seconds `followCounts/{first uid}` has
      `followers` one higher and `followCounts/{second uid}` has
      `following` one higher, and the first account's profile, opened from
      the second, shows the new number. Unfollow: both go back.
- [x] **Every account counted.** Run the "Backfill follow counts" workflow
      (Actions → Run workflow, or a dated line in
      `.github/backfill-follow-counts.request` on main) only after the
      row above passes. Passing: the first pass prints the accounts it
      counted and the second pass ends with `changed: 0`.
      Done 10 Nov 2026: Backfill follow counts run `42910000101`. The first
      pass counted 7 accounts and stored 14 numbers (`changed: 14`); the
      second ended `changed: 0`. The script and workflow were removed with
      Compat1 (19 Dec 2026).
- [ ] **Then close the lists.** Merge the rules change that lets only the
      two people on a follow read it, and only the owner list their own
      (its pull request names this row). Not before the backfill: an
      account nobody has counted reads as 0 once the lists are closed.
      And not before every installed iPhone build reads the server's
      count: a build from before it counts other people's lists itself,
      and once the rules refuse that its profiles say the counts could
      not be loaded. Upload a TestFlight build first.
- [ ] **The lists are closed.** After Deploy production runs for the
      rules change, from a second account open the first account's
      profile. Passing: its two numbers still show, and your own
      Followers and Following pages still list. In the browser console
      on the web build, `getDocs` on `followers/{first uid}/users` from
      the second account is refused with permission-denied.

## What a deletion used to leave behind (2026-10-20)

Four records outlived the account they named, and the password-reset
limiter kept every address anyone typed. The executor and
`firestore.indexes.json` now handle them, and
`accountDeletionCollections.test.ts` fails on the next unlisted collection.
Two steps happen only in production.

- [ ] **The address-keyed reset records are gone.** Once the functions
      deploy carrying the hashed key is live, run
      `DRY_RUN=true node functions/scripts/purgeLegacyResetLimiterDocs.js`
      from the repo root, then again without `DRY_RUN`. Passing: the second
      run's report shows `deleted` equal to the dry run's `legacy`, and a
      third dry run shows `legacy: 0`. It prints counts only, never an id.
- [ ] **Rate-limit records expire.** Passing: the Deploy production run's
      Firestore readiness gate (`scripts/verify-firestore-readiness.py`,
      which fails while any TTL policy in `firestore.indexes.json` is not
      active) is green, and Firestore console → Time-to-live lists
      `rateLimits` / `expiresAt` as Serving.

## What says a server job failed (2026-10-20)

- [ ] **Every scheduled job leaves its last run.** Passing: a day after the
      release, Firestore console → `jobRuns` holds a document for each of
      the nine scheduled jobs, each with `lastOutcome: "ok"`, a
      `lastFinishedAt` after its `lastStartedAt`, and the sweeps'
      `lastSummary` counts. A `running: true` older than nine minutes is a
      run that was killed (`functions/lib/jobRuns.js`).

## Crash reports from the phone (Crashlytics, 2026-10-20)

The owner chose Crashlytics for the iPhone app; the web keeps its Firestore
reports (`src/lib/crashReporting.ts` says why). The tests mock the plugin, and
no build has compiled it yet, so this needs the first TestFlight run.

- [ ] **The release run uploads the symbol files.** Passing: the "Upload
      Crashlytics symbol files" step in Deploy iOS is green (it runs after
      the TestFlight upload, so it cannot hold the build back).
- [ ] **A crash arrives, readable, under the account.** Passing: on the
      TestFlight build, `/diagnostics` shows Crashlytics `active`; tap "Send a
      test crash", open the app again, and Firebase console → Crashlytics
      shows the crash with its frames named (no "missing dSYM" banner) and a
      user ID equal to the UID row on `/diagnostics`.
- [ ] **A JavaScript error arrives as a non-fatal.** Passing: an error the app
      catches (for one, a card that fails to load) shows in Crashlytics as a
      non-fatal event titled `[component in …]`, under the same user ID.
- [ ] **The App Store label says it.** When filing the privacy label (the row
      under "Privacy and consent for App Review"), Crash Data is collected,
      linked to the user, for app functionality, and not used for tracking
      (`docs/app-store/submission-pack.md`).

## Triggers that retry, and saves that will not land (2026-10-20)

Group 5 of the 20 October list. The emulator tests drive the run trigger
and the follower trigger through a failure and its retry; only the console
shows what the deploy set.

- [ ] **The seven triggers that never retried now do.** After the release
      that carries this, Cloud console → Functions shows "Retry on failure"
      on onActivityCreated, onActivityDeleted, onCommentCreated,
      onSpacePostWritten, onGoalSpaceEventCreated, onFollowerCreated and
      onChallengeParticipantDeleted (`functions/__tests__/triggerMetadata.test.js`
      pins every Firestore trigger as retried). Passing: all seven read
      enabled, and onRunCreated's deployed source contains `triggerSteps`.
- [ ] **A retry storm would show in the logs.** A step that fails every time
      is retried for a day, then dropped with a `retry window closed` line
      (`functions/lib/triggerRetry.js`). Passing: a week after the release,
      Logs Explorer shows no `will be retried` line repeating for one event,
      and no `retry window closed` line.
- [ ] **A deleted session's reversal retries too (2026-10-25).** The delete
      triggers caught their reversal's failure, so a contended transaction
      left the deleted session's challenge credit and lifetime total standing
      for good; they now fail the event and are retried for a day
      (`functions/__tests__/sessionDeleteRetry.test.js`). Passing: after the
      release, the deployed source of onWorkoutDeleted and onRunDeleted
      contains `triggerSteps`, and of `lib/activityReversal.js` contains
      `not reversed for` (Deploy production reads both back).

## Reminders, sign-in and posting on the phone (2026-10-20)

Fixed with tests that mock the plugins (lemmonchess333/Maiin#2900, group 1);
only a phone shows the OS doing its part.

- [ ] **A repeating reminder fires at its time, once a day.** Repeating
      reminders are now calendar triggers (`nativeSchedule` in
      `src/lib/notifications.ts`); they were `{ at, every, repeats }`, which
      the iOS plugin armed as an interval from the moment of scheduling.
      Passing: a breakfast reminder at 08:00, set at 05:00, fires at 08:00
      and next at 08:00 the following day (not at 11:00); a workout reminder
      fires on its weekday only; Settings → Notifications shows each next
      reminder's time (it read none on iOS: the plugin returns `at` as a
      string).
- [ ] **Signing out stops the account's reminders.** Passing: with meal
      reminders on, sign out; no reminder arrives at the next set time.
- [ ] **Signing out clears the lock screen.** Get a push that names someone
      (a comment or a follow) and leave it in Notification Centre with the
      phone locked, then sign out. Passing: it is gone from Notification
      Centre, and signing in as someone else on the phone does not bring it
      back. Unit-tested against a mocked plugin
      (`notificationOwnership.test.ts`); only a phone shows iOS removing it.
- [ ] **Off offline is off.** In airplane mode turn Streak and Weekly
      review off in Settings → Notifications with push not set up, then
      close and open the app still offline. Passing: both switches stay
      off, Settings shows no next reminder for them, and none arrives; back
      online they are off on a second phone too.
- [ ] **Closing the Google or Apple sheet says nothing.** Passing: tap
      Continue with Google, close the sheet: no red line on Login; the same
      for Continue with Apple. A sign-in that fails for a reason (airplane
      mode) still shows its line.
- [ ] **The evening reminder comes the evening after a rest day.** The
      streak shows 0 that morning (the today/yesterday rule), and both the
      push and the on-device reminder read the streak a log today keeps
      (`savableStreak`), not the 0. Passing: with a streak of 3 or more, log
      nothing for a day; the next evening the reminder arrives, and logging
      then shows the streak with the rest day counted. A day later still with
      nothing logged, no reminder comes.
- [ ] **Verifying with the app closed lets you post at once.** Passing: sign
      up with email, close the app, tap the link in Mail, open the app and
      share a session to the feed straight away: it posts, rather than being
      refused for up to an hour.

## What `docs/LAUNCH_TODO.md` still held (2026-10-19)

`docs/LAUNCH_TODO.md` is retired: it now only says where each of its
sections went. These are its checks that no other list carried. The
TestFlight script names each one.

- [ ] **Sign in with Apple and with Google on the phone.** On the
      TestFlight build, sign out, then sign in with Apple, then with Google,
      each with an account that has never signed in. Passing: each reaches
      setup with no error, and GA4 DebugView shows `account_created` (it was
      `signup_completed`) for each. The native flow (`src/lib/nativeAuth.ts`) has only run against
      mocks, and the Google button needs the `REVERSED_CLIENT_ID` URL scheme
      that only CI's build adds (`deploy-ios.yml`). A launch blocker: App
      Review tries every sign-in button. (Script step 9.)
- [ ] **Push reaches the iPhone.** First the one-time setup in
      `docs/ios-push-notifications.md` (Push Notifications on the
      `com.tropos.app` App ID, the APNs key in Firebase); the iOS build stops
      without the first. Then that doc's "Device acceptance check". Passing:
      its five steps. (Script steps 6 and the "Push on the iPhone" section.)
- [ ] **Haptics on a real iPhone.** Tick a set in a workout, then follow
      someone. Passing: a tap is felt each time. `src/lib/haptic.ts`
      calls `@capacitor/haptics` on native, which no test can feel.
      Since 5 December 2026 it goes through Tropos's own plugin first:
      the checks under "A haptic for each moment" cover this row too.
- [ ] **Change the password and the email.** Settings → Account → Sign-in &
      security, on an email account. Change the password, sign out and sign
      in with the new one. Then change the email and tap the link sent to the
      new address. Passing: only the new password works; the sign-in email
      changes only once the link is tapped, and Settings → Account then
      shows the new address. (The profile document keeps no copy of the
      address since App1 Q24; Auth's is the only one.)
- [ ] **The minimum-version gate.** Firestore console → `config/client` →
      string field `minSupportedVersion` = `"99.0.0"`. Open the app, then
      delete the field and reopen. Passing: an update screen first (the
      iPhone app names the App Store, the web offers Reload), then the app
      as normal. This blocks every installed app while it is set, so delete
      it straight away.
- [ ] **The scheduled sweeps finish well inside their 540 s.** After
      launch, once there are real users. Cloud Logging, one run each of
      `weeklyPerformanceRollup`, `dailyPerformanceRefresh`,
      `dailyRaceReconciliationSweep`, `hourlyStreakNudge` and
      `hourlyChallengeAnnouncements`. Passing: each run's first and last
      lines are well under 540 s apart. A sweep that runs out of time says so
      in its run record (`stoppedAtTimeLimit`) and leaves the rest of its
      users as they were. `hourlyStreakNudge` goes through accounts by id and
      the others by `lastActiveAt`: let a cut-short run carry on where it
      stopped before raising its memory.
- [ ] **A lawyer reads the Privacy Policy and the Terms.** Not a check:
      every claim in them was verified against the code, and that is not a
      legal review.
- [x] **The run's lock-screen card needs its widget extension.** Not a
      check: the app's half and the plugin are in
      (`src/lib/runLiveActivity.ts`), but the Xcode target in
      `docs/run-live-activity.md` was never added, so `startActivity`
      rejects and nothing shows on the lock screen. That doc's device table
      is the test once it exists. After 1.0.
      Superseded: the LiveActivities target is in the Xcode project (#3353,
      Wid1 and Wid2 in #3373), and build 1.2.0 (21) signed and archived it.
      Its device checks are under "A lift's rest outside the app" and "The
      island's live figure". (Triage for launch-list.md, 2026-11-29.)

## The Firebase key lets the iPhone app and troposfit.com sign in (2026-10-17)

The web API key (`AIzaSyB-…`, in every build) is restricted to listed web
addresses. On 2026-10-17 it allowed `adaptive-fitness-af8bb.web.app`,
`adaptive-fitness-af8bb.firebaseapp.com`, `lemmonchess333.github.io/Maiin/`
and `localhost`. Sign-in requests (identitytoolkit) from `capacitor://localhost`,
the address the iOS app's web view sends, and from `troposfit.com` came back
403 "Requests from referer … are blocked".

- [ ] **Add the app's and the site's addresses** (Google Cloud console →
      APIs & Services → Credentials → the `AIzaSyB-` key → Website
      restrictions): `capacitor://localhost/*`, `https://troposfit.com/*`,
      `https://www.troposfit.com/*`. Passing: a sign-in request sent with each
      of those referrers no longer returns "Requests from referer … are
      blocked", and the TestFlight build signs in (script step 9). A launch
      blocker.

## The food scan's model (Ship1, 2026-10-13)

Affects: `analyzeFood` (a meal photo) and `analyzeFoodText` (a Pro typed
meal), which now share `functions/lib/foodModel.js`. Both called
`gemini-2.0-flash` by name, and Vertex AI retired it on 2026-06-01 (Google's
model versions page lists it under retired models, replacement
`gemini-3.1-flash-lite`), so both have likely answered "AI service error"
since then. They now call `gemini-3.8-flash` in us-central1, with the
settings a thinking model needs: thinking at LOW, the temperature at its
default, a JSON answer and a cap with room for the thinking. Nothing here
could call Vertex, so the first real request is the test.

- [ ] **One photo scan and one typed meal, after the deploy.** On a Pro
      account, scan a plate and type a meal: each comes back with foods and
      macros in a few seconds. "AI service error" means Vertex refused the
      request: the function's log has the status (`Vertex AI error:`); a
      404 means the model isn't served in us-central1, a 400 names the
      setting it refused.
- [ ] **The usage log.** `analyzeFood.usage` in the functions log shows
      the prompt and output tokens per scan; check one against the price
      of 3.8 Flash before launch.

**2026-11-09: us-central1 was the wrong place to ask.** The first TestFlight
scans (build 13) reached the server and each came back "Couldn't analyse
this. Try again." without "didn't use a scan", so the model had answered a
4xx other than 429. Google's page for 3.8 Flash lists the global endpoint
and the `us` and `eu` multi-regions only. Both analyses now call
`aiplatform.us.rep.googleapis.com`, location `us`; a 401, 403 or 404 from
the model gives the scan back; and the server sends the model's status as
`modelStatus`, which the scan's Details shows as "Scan: the AI model
answered N". The two checks above stand, now against the `us` endpoint:

- [ ] **After the deploy, one scan on the iPhone.** It comes back with
      foods. If it fails, Details names the model's status: a 404 means
      3.8 Flash is not served in `us` either (try `global`), a 403 that
      the functions' account lacks Vertex AI User, a 400 the setting it
      refused (the log's `Vertex AI error:` line has `errorStatus`).

## The plan moves on with the day while the app stays open (2026-10-10)

Affects: `useProgram` (`src/features/program/useProgram.ts`) and Home's
`useHomeProgram`. The lift and run weeks' rollover, the runner's
recent-running read and the race's rest days now re-run when the day
changes (`useLocalDateKey`: a check every 30 seconds, and on focus and
`visibilitychange`), not only on a reload. Home loads that engine only when
its plan needs it, and now asks again on each new day. On a phone the app
is resumed far more often than it is started, so before this a plan stayed
on last week until the app was killed and reopened.

The hook tests (`useProgramResume.test.ts`, `useHomeProgram.test.tsx`) fire
the resume in jsdom. WKWebView's own resume events need a device.

- [ ] **Monday, from the background.** On Sunday evening open Train, then
      leave the app in the background (don't close it). Open it again on
      Monday morning: within a few seconds Train shows the new week, its
      sessions not done and the week number one on, and Home's week strip
      and today's card agree with it. No relaunch, no pull to refresh.
- [ ] **Monday, from the background, on Home.** The same with a
      running-only race plan, left on Home rather than Train: on Monday's
      return Home's run card and week strip show the new week's runs
      without a visit to Train.
- [ ] **Race week's rest days.** On a race-prep account with the race on a
      Saturday and a lift session not done that week, leave the app in
      the background from Wednesday to Thursday. On Thursday's return the
      session shows as skipped, under the "Race week" banner ("No lifting
      in the two days before your race…").

## Progress on day one, drawn from its own cards (owner, 2026-11-29)

Affects: Progress before the first session (`ProgressDayOne`, the
`dayone-*` rules in `animations.css`). Three of the page's own cards,
empty and tilted back, land one after another on the plain page and
then fill, rise and draw. The unit tests pin the words, the button,
the drawing and the Reduce Motion gate; the captures were WebKitGTK on a
desktop at 390 and 320 px and at double text. The 3D tilt and the frame
rate in WKWebView are for a phone.

- [ ] **The picture.** Sign up a new account on a TestFlight build and
      open Progress. Passing: the three cards stand tilted back with their
      lit edges in dark and their shadows in light, the words and Start a
      workout under them as before, nothing past the screen's edge.
- [ ] **The entrance.** Passing: each card lands about 0.4 s after the
      last, then its bars fill, its weeks rise or its line draws; no
      stutter.
- [ ] **Reduce Motion.** With Reduce Motion on, open Progress on the same
      account. Passing: the picture is there whole from the first frame.

## The polish round on a phone (Pol1, 2026-10-11)

Affects: the workout screen's rest timer and set ticks
(`WorkoutSession.tsx`, `CompactRestTimer.tsx`, `SetCheck.tsx`), the
finish screen (`SessionCompleteScreen.tsx`, `SessionBadge.tsx`), the Food
diary's rows (`FoodRow.tsx`, `FoodTimeline.tsx`), the Pro scan demo's
diary (`ScanDemo.tsx`) and Analytics while it loads (`HistorySkeleton`,
`PerformanceCardSkeleton`, `PeriodSummarySkeleton`). The unit tests and
the emulator captures cover order, placement and the fallbacks; these
need an iPhone.

- [ ] **The rest card by the thumb.** Tick a working set: nothing above
      the set table moves, the rest card rises above Complete set and the
      home indicator, and its ring sweeps rather than stepping. A set
      that is also a new best shows the gold card above the rest card.
- [ ] **The tick.** A tick pops its box and draws its check once; going
      back to an earlier exercise does not replay it. With Reduce Motion
      on, neither moves.
- [ ] **Done in thumb reach.** Save a workout whose finish screen
      scrolls (a new best, a badge, the sharing question): Done stays
      pinned above the home indicator while the page scrolls under it,
      and comes last at the end. With VoiceOver, saving lands focus on
      Done.
- [ ] **Meal photos as thumbnails.** On a day with a scanned meal, its
      photo is a 52 px thumbnail read from the device, the other rows
      carry their slot's tile, and swiping a photo row to delete folds it
      away. A photo past the 90-day sweep falls back to the tile.
- [ ] **Analytics on a cold open.** Open Analytics first after a fresh
      launch on a slow connection: the placeholder is the page's shape,
      and nothing moves as the score and the range card arrive, at the
      default text size and at a larger one.

## Progress's charts come in, once per visit (owner, 2026-11-29)

Affects: every chart on Progress and its pages (`useChartEntrance`,
`src/lib/chartEntrance.ts`): the Performance card's bars, the range
card's weeks, the Trends lines, Fitness and form, the Lifting and Running
weeks, the weight trend, calorie balance, the macro donut, an exercise's
progress line and a run's elevation. The unit tests pin the timing, the
once-per-visit rule and Reduce Motion; the captures were WebKitGTK on a
desktop. The frame rate and the iPhone's own Reduce Motion are for a
phone.

- [ ] **They come in, once.** Open Progress on a TestFlight build.
      Passing: the Performance bars fill and the usual-week marks land,
      the range card's weeks rise one after another; scrolling down,
      Fitness and form's days rise and its lines draw as it comes into
      view. Change the range, open Lifting and come back to Overview:
      nothing comes in again. Leave for Home and come back: it does.
- [ ] **Frames.** Watch Fitness and form come in (six weeks of days,
      about 110 bars). Passing: no stutter. SVG transforms are painted,
      not composited, in WebKit; if it stutters, the cap on the bars'
      spread (`BAR_SPREAD_MS`) or the day bars' entrance is what to cut.
- [ ] **Reduce Motion.** Turn on Settings, Accessibility, Motion, Reduce
      Motion and open Progress. Passing: every chart is drawn as it
      stands from the first frame, with nothing hidden and nothing moving.

## The workout's rest row and foot (DS6 step 5, 2026-11-18; one row, 2026-12-22)

Affects: the workout screen's foot (`WorkoutSession.tsx`: the rest,
`CompactRestTimer.tsx`, and the Log bar). The rest is one solid row joined
to the top of the Log bar (DESIGN_DECISIONS §14ab); it was a frosted card
floating over the list. The set list still runs on under it and keeps its
height as room at its end and as scroll padding. The unit tests pin the
structure and `homeStart.auth.spec.ts` measures that the workout covers the
screen; `scrollIntoView` with scroll padding in WebKit is for a phone.

- [ ] **Nothing shows under the workout.** Start a lift from Train, then
      finish and save it. Passing: on the workout, the review and the
      finish, the screen is the workout's down to its last pixel, with no
      strip of Train's list under the Log button or Done. Build 38 showed
      16 pt of it.
- [ ] **The current set is never under the rest.** On a TestFlight build,
      start a lift with five or more sets on the first exercise and tick
      sets one by one. Passing: after each tick the next set's row is in
      view above the rest, never behind it, and nothing above the set
      table moves when the rest arrives.
- [ ] **The last row scrolls clear.** With a rest running, scroll the list
      to its end. Passing: Add exercise and the last row can be scrolled
      above the rest and tapped.
- [ ] **Nothing jumps when the rest leaves.** Scroll the list to its end
      with a rest running, then let the rest end. Passing: the rows stay
      where they are until you scroll; the room under them goes once you
      do.
- [ ] **Large text on a small phone.** At the largest standard text size
      on a 320 pt phone (or Display Zoom), tick a set. Passing: the rest
      shows whole, its buttons on a second line if they need one, and the
      exercise strip at the top stays uncovered.

## Race plans the rollover dropped end on the server (2026-10-10)

Affects: `dailyRaceReconciliationSweep`, the orphaned race goal in
`_decideReconciliationActions` (`functions/index.js`). A profile left in
`race_prep` on a finished race after the rollover dropped its plan (before
the plan was kept until its race ends) returns to free running once the
race is past both exits the sweep would have taken: day 15, 21, 28 or 35
after a 5K, 10K, half or marathon.

The decision tests and the emulator case cover the rule and its
profile-only write; these need the deployed function.

- [x] **The deployed source.** The deploy's read-back prints
      `Verified deployed source: dailyRaceReconciliationSweep`. Deploy
      production run 253 (2026-10-10, #2667) printed it, version 183.
- [ ] **The first sweep.** The 04:00 UTC log line after the deploy ends
      `orphanedGoalCleared=N`. Every stuck active account goes in that one
      sweep, so N may be more than one; most days after, 0. Open one
      profile it counted: `runMode` is `freeform`, `raceGoal` is gone, and
      Train shows free running, not "Race day has passed".
- [ ] **A race ahead stays.** A race-prep account whose race is still
      ahead, or whose plan is still there, is not counted and keeps its
      race.

## The run screen in the training-engine pass (2026-10-08)

Affects: the Run screen's pace bar and pace alerts on a tempo or an interval
session, which now judge only the work segments
(lemmonchess333/Maiin#2633), a planned easy run's time target, countdown and
finish cue (lemmonchess333/Maiin#2639), a tempo or intervals with no pace
to give (lemmonchess333/Maiin#2643), and a new runner's run-walk sessions
(lemmonchess333/Maiin#2655). The unit tests cover which segment is judged
and what each run is set for; these need a phone's speaker and screen.

- [ ] **A tempo's alerts.** On an iPhone with audio cues on, start a planned
      tempo: no pace alert in the warm-up; the pace bar appears with the
      first tempo block and goes in the float and the cool-down; alerts speak
      only in a block.
- [ ] **An interval session.** The same for reps and recoveries: the bar and
      the alerts in the reps only.
- [ ] **A planned easy run.** Start a planned Easy 40: the screen counts down
      from 40 minutes, says "Easy running for 40 minutes. Keep it
      conversational." as it starts, and marks the 40 minutes without saving
      the run by itself.
- [ ] **A tempo with no pace yet.** On an account with no benchmark, open a
      planned tempo: the launch card says "Comfortably hard" where a pace
      would be, and the run shows no pace bar and speaks no pace alert.
- [ ] **A run-walk.** On a new runner's account with a race, start the
      week's planned run-walk and lock the screen: each walk and run is
      announced as it starts ("Run 1 of 8. 1 minute, easy enough to talk."),
      on time, for the whole 29 minutes, with no pace bar or pace alert; the
      summary says nothing about pace.

## After race day, the race's own ending (F6, 2026-10-08)

Affects: the client's rollover after race day, which now leaves the run plan
and race week's days for the race's own ending, and `weeklyFellBehindCheck`'s
skip of a week that began after the race (`functions/lib/fellBehindWeek.js`),
both in lemmonchess333/Maiin#2646. The unit tests cover the rollover and the
skip; these need the deployed functions and a test account a week past its
race.

- [ ] **No "fell behind" after the race.** After the deploy, a test account
      whose race was the week before gets no fell-behind flag from the next
      Monday's `weeklyFellBehindCheck`, and no recap push saying so.
- [ ] **A no-show ends race prep.** A test account that skips its race: the
      Run tab shows the no-show banner from the fourth day, without "All
      runs done this week", and `dailyRaceReconciliationSweep` returns it to
      free running after the fourteenth.
- [ ] **A first week begun on a Thursday** (F16b,
      lemmonchess333/Maiin#2651). A test account made on a Thursday with
      runs on Tuesday, Thursday and Saturday, one of them done: no
      fell-behind flag on its first Monday.

## Setup's recent race (R11, 2026-10-08)

Affects: setup's optional recent 5K or 10K, typed as minutes and seconds,
and the typed-time reader it shares with Settings → Your running fitness
(lemmonchess333/Maiin#2653). The unit tests cover the reading and the save;
these need a phone's keyboard.

- [ ] **The number pad.** On an iPhone, setup's minutes and seconds boxes
      bring up the number pad, and a time typed there is on the review.
- [ ] **A colon on the number pad.** On an iPhone, Settings → Your running
      fitness's finish time and the run plan editor's goal time are one box
      each that asks for the number pad. Check whether "22:30" can be typed
      in either; if not, they need setup's minutes-and-seconds boxes.

## A restriction stops what reaches other people (S4e, 2026-10-06)

Affects: `firestore.rules` (`isRestricted()` on feed and Space posts,
follows, Space and challenge joins and Circle events), the props, comment, like, reaction and Circle callables
(`functions/lib/restriction.js`), the app's gates (`RestrictedNotice`,
`showRestrictedToast`), Settings → Social & privacy's explanation, and
the moderation page's Restricted accounts with Lift (`listRestrictedUsers`,
`liftRestriction`).

The rules suite (`firestore.restriction.rules.test.ts`) and the unit tests
cover each refusal and what stays open; these need a device or the
console.

- [ ] **One restriction, end to end.** With two test accounts, report the
      second from the first, then Restrict user on the moderation page.
      On the second account (no sign-out): the feed and Space composers,
      comments, props, likes, reactions, Follow (a profile's too), Space,
      challenge and Circle joins and a cheer in a Circle each say "Your
      account is restricted" and nothing goes out; taking
      back props, unfollowing and leaving still work; Social & privacy
      explains it, and Contact support opens Mail.
- [ ] **Lift.** Lift the second account from Restricted accounts: within
      a minute, without signing out, every one of those works again, and
      the report in the console shows `restrictionLiftedBy`.
- [ ] **App Review notes.** If the notes are already in App Store Connect,
      paste the moderation sentence from
      `docs/app-store/submission-pack.md` ("…restricting the account so it can't post, comment or follow
      anyone"). This replaces the trial reminder section's notes row.

## The trial reminder (Sub1, 2026-10-06)

Affects: the RevenueCat sync (`subscriptionTrial`, `lib/trialReminder.js`),
`trialReminderSweep` and its email (`lib/trialReminderEmail.js`), the
phone reminder (`useTrialReminder`), the Upgrade page's trial lines and
"Remind me before the trial ends", Home's strip for a trial's last two
days, Settings → Account. The email goes at 10:00 local, two days
before the last moment to cancel (a day before the trial ends).

Unit tests cover the timing in every zone, the record and the email's
words; these need the operator, a device, or a real trial.

- [x] **The sender.** troposfit.com verified in Resend and `RESEND_FROM`
      set (owner steps 2.1, `docs/launch/owner-steps-2026-10-14.md`; until
      then every email reaches only the Resend account's owner).
      STATUS 2026-11-07: done. Every Resend record Verified, `RESEND_FROM`
      deployed, and a Forgot password email arrived in a Gmail inbox (not
      spam) from Tropos <no-reply@troposfit.com>.
- [ ] **Apple's relay.** troposfit.com and Resend's `send.troposfit.com`
      registered under Certificates, Identifiers & Profiles → Services →
      Sign in with Apple for Email Communication. Then, from the sign-in
      screen, ask for a password reset for an account that signed in with
      Apple and Hide My Email: the email must arrive in that iCloud inbox.
      Same sender as the reminder; a bounce there is a bounce here.
      Passing this was to unlock the paywall's reminder step. The step is
      there since 31 December 2026, in the key facts, because UK law wants
      the reminder's day named before someone pays, so this now also
      proves a promise the paywall makes.
      STATUS 2026-11-07: half done. troposfit.com, send.troposfit.com and
      no-reply@troposfit.com registered, each passing Apple's SPF check.
      The Hide My Email reset itself is not yet tried.
- [ ] **The subscriptions' review screenshot shows today's paywall.**
      App Store Connect → Tropos → Subscriptions → Tropos Pro → each of
      Tropos Pro Yearly and Tropos Pro Monthly → Review Information →
      Screenshot. Apple's reviewer compares it with the paywall in the
      build, so replace it whenever the Upgrade sheet changes, and before
      the build that first submits the subscriptions. As of 2026-11-07 it
      is an older Food-tab paywall ("Unlock AI food logging", Monthly
      £3.99, Yearly £34.99, "Start your 7-day free trial"), on both
      subscriptions. It still says "Unlimited AI food photo logging",
      which the app no longer claims (Pro caps scans at 100 a day,
      `DAILY_AI_LIMITS`), so a reviewer could read it as a mismatch. A capture of
      the current sheet comes from the capture rig
      (`docs/agents/capture-rig.md`).
- [ ] **The Upgrade page on the iOS app.** After a sandbox trial purchase
      (TestFlight, a uid on `REVENUECAT_SANDBOX_UIDS`), the Pro card shows
      "Free trial until …", the price line with the last moment to cancel,
      and "Remind me before the trial ends"; tapping it brings the system
      prompt once, and Diagnostics lists the pending reminder (id 3003).
      Sandbox trials last minutes, so check the screens, not the date.
      STATUS 2026-11-08: the card, the trial line, the price line and the
      Remind me button all showed on build 12 after the owner's sandbox
      purchase. The tap, the system prompt and Diagnostics' id 3003 are
      still to check.
- [ ] **The first real reminder.** The first App Store trial after launch:
      the email arrives at 10:00 local on day 4 with the price, the dates
      and the cancel link right, and the console shows
      `subscriptionTrial.reminderEmailedAt` on that profile. The
      `trialReminderSweep` log line counts it as `emailed`.
- [ ] **Who the "trader" is.** Before the UK rules start in January 2027,
      someone qualified confirms whether Tropos counts as the trader for
      App Store subscriptions sold through Apple as commissionaire. The
      build assumes it does.

### The key facts, the 14-day email and the cancellation email (31 December 2026)

Affects: `src/lib/proKeyFacts.ts`, `KeyFacts.tsx` and `useFactsFirst.ts` on
the three screens with a Pro button, the Terms' section 4, `subscriptionNotices` on the
profile (`functions/lib/subscriptionNotices.js`), its emails
(`functions/lib/subscriptionNoticeEmails.js`) and `trialReminderSweep`,
which sends them.

- [ ] **The key facts on a phone.** On the Pro page, the Pro sheet and the
      offer after setup, with and without a trial, at the largest text
      size: all of it can be read without a tap inside it, and "Details in
      the Terms" opens the Terms at section 4 with Back returning to the
      offer. On the sheet and the offer the button first reads "Continue"
      and scrolls to them (`useFactsFirst`); Apple's payment sheet never
      opens from that tap, and VoiceOver lands on "Key facts".
- [ ] **The first real cancellation.** Turn renewal off in the iPhone's
      Subscriptions: within about an hour one email arrives, "Cancellation
      confirmed: Tropos Pro ends on …", with the date Apple shows, and the
      profile has `subscriptionNotices.cancellation.emailedAt`. Turn it on
      and off again: one more. A sandbox account on
      `REVENUECAT_SANDBOX_UIDS` can prove this before launch.
- [ ] **The first real trial that becomes paid, for a UK buyer.** One email
      within about an hour of the payment, naming 14 days whose first and
      last day match the payment's date, and
      `subscriptionNotices.renewal.emailedAt` on the profile. Someone who
      pays in another currency gets none.
- [ ] **Withdraw Transaction.** On a UK Apple Account within 14 days of a
      payment, the path the email names (App Store, photo or initials, Apps
      & Purchase History, Purchase History, Tropos) ends at Withdraw
      Transaction. The words are Apple's, read on 31 December 2026.
- [ ] **The currency in RevenueCat's answer.** The first real purchase's
      `revenueCat.currencyCode`: when it is null the account's time zone
      decides who is a UK buyer.
- [x] _(No longer applies, 2026-10-17: Line 205 replaces it ('This replaces the trial reminder section's notes row'). docs/app-store/submission-pack.md now reads 'restricting the account…', not '…disabling the account'.)_ **App Review notes.** If the notes are already in App Store Connect,
      paste the corrected moderation sentence from
      `docs/app-store/submission-pack.md` ("…removing the content and, where
      needed, disabling the account").

## The emails a person chose (App1 Q55, 2026-11-18)

Affects: setup's last step (the opt-in), Settings → Notifications → Email,
Settings → Account → Export (email choices), `completeOnboarding`,
`setEmailConsent`, `hourlyEmailSweep` and its two emails
(`lib/weeklyReviewEmail.js`, `lib/winBackEmail.js`), `emailUnsubscribe` on
troposfit.com/email/unsubscribe, the universal-links file, the Privacy
Policy and the privacy manifest. The weekly review goes on Monday at 08:00
local; the emails after a break 14 and 30 days after the last session or
meal, at 08:00 local.

Unit tests cover the record, the sweep's decisions and refusals, the words
and the unsubscribe link with a fake Resend; these need the operator, a
device, or a real inbox.

- [ ] **Resend's tracking is off.** Resend → Domains → troposfit.com (and
      send.troposfit.com): open tracking and click tracking both off. A
      tracking pixel needs consent of its own (PECR regulation 6), and a
      rewritten link stops the buttons opening the app. The Privacy Policy
      does not yet say these emails carry no tracking; add it once this is
      checked.
- [ ] **How many a day.** Resend's free plan sends 100 emails a day and
      3,000 a month across every email, and the password reset and the
      verification email must still go on a Monday. The sweep sends at most
      60 of these a UTC day (`DEFAULT_DAILY_BUDGET`) and stops for the day
      past it; the people left get that week's review only if a later hour
      of their morning is in the next UTC day. Once more than about 50
      people have said yes, an owner call: a paid Resend plan (Pro is
      $20 a month for 50,000 with no daily limit, resend.com/pricing, 18
      November 2026), then `system/config.emailUpdatesPerDay`
      (a whole number, in the Firestore console) raised to match. No deploy
      is needed for the second step.
- [ ] **Apple's relay.** The trial reminder section's Hide My Email check
      covers these emails too: same sender, same relay registration.
- [ ] **The App Store privacy label.** App Store Connect → App Privacy:
      add "Developer's Advertising or Marketing" to Email Address and Other
      Usage Data, as `docs/app-store/submission-pack.md` and
      `ios/App/App/PrivacyInfo.xcprivacy` now say. The emails are
      marketing in the ICO's reading, and Apple's purpose names "sending
      marketing communications directly to your users"; the emails after a
      break are timed by when the person last logged. The weekly review's
      figures are the person's own, sent to them at their request, so
      Health and Fitness stay app functionality only (no figure from them
      reaches Google Analytics since #3452). App Review
      Guideline 5.1.3 lets fitness data be used, with permission, to help
      someone manage their health and nothing else: a reviewer may ask, and
      the answer is the opt-in.
- [ ] **The sender's details.** PECR regulation 23 asks each email to say
      who sent it and give an address that answers; each says "Sent by
      Tropos" with support@troposfit.com. The US (CAN-SPAM) also asks a
      commercial email for a postal address: set it as
      `system/config.emailPostalAddress` (a string, in the Firestore
      console) and the next hour's emails carry it in the footer ("Sent by
      Tropos, …"); no deploy is needed. If Tropos is a company, its
      registered name and number belong there too (UK Companies Act).
- [ ] **The first weekly review.** On the first Monday after this ships,
      with the opt-in turned on for a test account that logged something
      the week before: the email arrives at 08:00 local from
      `RESEND_FROM`, the figures match the review page, "Open your review"
      opens the review in the iPhone app through the universal link, and
      `users/{uid}/settings/emailState.weeklyReview.state` reads `sent`.
      Opened anywhere else (a computer, or a phone without Tropos), the
      button lands on troposfit.com's Home, which links to the App Store
      and says that on an iPhone the link goes straight to the app:
      troposfit.com has served no app since #3436.
      The `hourlyEmailSweep` run in `jobRuns` counts it as
      `weeklyReview:sent`.
- [ ] **The unsubscribe link.** From that email, open the link: the page
      asks with one button and nothing has changed; tap Unsubscribe: both
      switches in Settings → Notifications → Email read off, and the export
      shows the withdrawal "Unsubscribe link". Then Gmail's own Unsubscribe
      beside the sender's name does the same in one tap (RFC 8058).
- [ ] **The universal links.** After the Hosting deploy carries the new
      association file, `/review?from=email` and `/?from=email` open the
      app on an iPhone that has it (Apple's CDN can take a day to read the
      new file).

## The lifting system, Lift4 (2026-10-06, #2593)

Affects: progression, the plan generator, lighter weeks and races
(`raceRest.ts`, `weekPrescription.ts`), Swap for today and Skip
(`WorkoutSession`), Welcome back, the rules sheet, and the schema 5
migrations (`migrations.ts`). Deploy production release 242 shipped it,
with the functions' source read back.

Unit, emulator and large-text checks cover the rules and the layout in
Chromium; these need the iOS app or a production account.

- [ ] **The screens in the iOS app.** In the native shell, at the phone's
      own text size and at its largest: the rules sheet from the ⓘ beside
      Train's week label and from "Why this session"; an exercise's menu,
      Swap for today (one pick, its bar reads "Swap for today"), Skip, and
      Finish's question about keeping a swap; Welcome back's "Ease back
      in" after two weeks away; setup's "What do you have?" and the
      session length beside the days.
- [ ] **The schema 5 migration on a real plan.** After the first open
      on the new build, the console shows `programSchemaVersion: 5`;
      every weight sits on its equipment's steps (no 101 kg, no 9.25 kg);
      miss counts are 0; a bodyweight lift that a swap had handed a load
      shows none.
- [x] _(Proven 2026-10-17: functions/lib/programStateSanitizer.js:99 and :103 have 'easingBack' and 'raceWeek' in PROGRAM_STATE_KEYS, so the sanitiser does not drop them and the command is not refused. functions/**tests**/programStateKeyParity.test.js and programStateSanitizer.test.js both passed (13 tests, run today). programCommands.test.js 'rejects one in the first week back after a break (Lift4 (11))' accepts a lighter week with easingBack {weeksLeft:1}. The deployed source was read back in Deploy production run 39063239262 (Oct 17): 'Verified deployed source: applyProgramCommand, version 153'.)_ **A plan carrying the new fields takes a command.** With
      `easingBack` (after "Ease back in") or `raceWeek` (a race plan in its
      last two weeks) on the plan, "Take a lighter week" and Skip are
      accepted by the deployed allow-list, not refused.
- [ ] **The race's rest days on a real race plan.** Two days before the
      race date, race week's session, if not done, shows as skipped, and
      Train's banner reads "No lifting in the two days before your race,
      or on the day, so your legs are fresh for it."

## No equipment and "A pull-up bar" (Lift4 STATUS 2026-11-09)

Affects: setup's equipment step and Settings → Lift plan (`Onboarding.tsx`,
`ProgrammeSettings.tsx`), the plan builder's No equipment path
(`noEquipment.ts`, `matchTemplate.ts`), the `pullUpBar` profile field
(`firestore.rules`, `functions/profileSanitizer.js`), the server's role
table (`functions/lib/roleTable.js`, `represcribe.js`), and a bodyweight
session's first-set hint (`firstGuide.ts`). Waits on the owner's answer to
`docs/training-deep-dive-2026-11/no-equipment-print.md` (Pgm9).

Unit tests, the journeys (`e2e/journeys/no-equipment.auth.spec.ts`) and the
emulator cover the rules and the saves; these need the iOS app or a
production account.

- [ ] **Setup on a phone.** In the native shell, at the phone's own text
      size and at its largest: the four equipment cards fit (Full gym,
      Home gym, Minimal, No equipment); "A pull-up bar" shows on the last
      three, off for Minimal and No equipment and on for Home gym; with No
      equipment and the bar off, the note under the switch reads "No
      pulling without something to pull on…"; Small plates is not offered
      with No equipment.
- [ ] **The answer is stored in production.** After setup with No
      equipment and the bar on, the console shows
      `equipment: "no_equipment"` and `pullUpBar: true` on `users/{uid}`;
      turning the bar off in Settings → Lift plan saves without a refusal
      and the plan loses its pull-ups.
- [ ] **A No equipment session.** The first session's hint has no word
      about weights; finishing every set of push-ups at the target moves
      the next session's target up one rep, on past the top of its range,
      and no "add load" note appears; a superman hold logged at its target
      moves up 5 seconds.

## TestFlight from the API key, function settings on GitHub, the status bar (2026-10-04)

Affects: `deploy-ios.yml` and `scripts/ios/asc-signing.mjs`,
`deploy-functions.yml` and `scripts/write-functions-env.mjs`, and the
full-screen layers (`WorkoutSession`, `SessionCompleteScreen`, Social's
people search, `FoodCameraModal`).

Unit tests pin the API client, the settings file and the padding; these
need Apple, the Cloud console or a phone.

- [x] **The first TestFlight run signs from the API key.** With only the
      five secrets `docs/ios-release.md` asks for, Deploy iOS to
      TestFlight makes a certificate and a profile named
      `Tropos CI <serial>`, passes the import step's checks, archives and
      uploads. A second run deletes the first run's profile and revokes
      its certificate (Apple Developer → Certificates shows one Apple
      Distribution certificate from these runs), and the first build
      stays installable in TestFlight.
      STATUS 2026-11-08: proven. Runs 7–12 each signed from the API key,
      archived and uploaded; each revoked the previous run's certificate
      (Apple emailed "certificate revoked" per run) and every earlier
      build stayed installable. Run 12's only failure was the Crashlytics
      symbol upload crashing (segmentation fault), after the upload.
- [ ] **Function settings from GitHub.** After setting `ADMIN_UIDS` and
      the rest as repository variables and running Deploy production,
      the "Write functions/.env from repository variables" step names
      them, and the Cloud console shows them on `listPendingReports`,
      `createReport` and the two RevenueCat functions. `/admin/moderation`
      opens for that uid on the web build with no `VITE_ADMIN_UIDS`
      secret.
- [ ] **The status bar on a phone.** On the first TestFlight build, the
      workout session, its finish screen, Social's people search, the
      food camera, the run screen (setup, countdown and the live map's
      controls), the run summary and the Privacy Policy, Terms and
      Support pages keep their first row clear of the clock and the
      Dynamic Island, with no doubled gap above it. Pages and these
      screens pad by the same `--safe-top`, so a gap on one is a gap on
      all. A recording of the TestFlight build on 10 Nov 2026 showed the
      doubled gap on every page: the shell set
      `ios.contentInset: "automatic"` while the page padded as well. The
      shell sets `"never"` now; check this row on the first build that has
      it, with the section below.

## One inset for the notch and the home bar (2026-11-10)

Affects: `capacitor.config.ts` (`ios.contentInset`, pinned by
`src/lib/__tests__/iosContentInset.test.ts`) and so the top and bottom of
every screen on a phone. Needs a TestFlight build made after the change;
the web build never showed any of it. Measured on an iPhone with a notch,
where the bars were 47 pt and 34 pt.

- [ ] **No black bar above a page.** Open each tab and stay at its top:
      the clock sits on the page's own background, and the title is in
      the same place before a scroll and after one.
- [ ] **No black bar under the tab bar.** Scroll each tab to its end and
      keep pulling: the tab bar stays where it is.
- [ ] **A screen that does not scroll fills the phone.** The run's setup,
      "Acquiring GPS", its Customise page and the Weekly Review have no
      bar above or below.
- [ ] **The first row still clears the clock** on the screens the row
      above lists, and a sheet's handle is never under it.
- [ ] **The keyboard.** In Food's search and in a set's weight field, the
      field stays in view above the keyboard.
- [ ] **The launch mark holds still** as the web layer takes over from
      the launch image ("The handover from the launch image" names this
      setting as a cause of a jump).

## The iPhone Duo (Duo track, 2026-11-18)

Affects: the native project's life cycle (#3422), the side insets on every
screen and Home's two panes (#3830; the workout's, the run's, Food's and
Progress's to follow once designed), and every screen on Apple's
foldable. `docs/ios/iphone-duo.md` has the sources.
The `xcode-27` image's Xcode 27.1 has an iPhone Duo simulator, and with
`claude/duo-sdk-27-1` each pull request's build is launched on it and both
displays shot (`ios-native-compile.yml`). The simulator starts folded, so
that run sees the app on the outer display only; it cannot unfold it, sign
in or open a sheet. The capture rig checks the layouts at the Duo's sizes
in Chromium. The rest needs an iPhone Duo, or Xcode 27.1's Duo simulator on
a Mac for the rows marked (sim).

Today's builds (iOS 26 SDK), in compatibility mode:

- [ ] **The outer display**: the app as an iPhone mini's shape with a bar
      where the side column is, and nothing cut off; the tab bar, a sheet
      and the keyboard as on any iPhone. (sim)
- [ ] **Unfolded**: the same shape centred on the inner display. Fold and
      unfold mid-workout and mid-run: nothing restarts, the run keeps
      recording, the set table keeps what was typed.

Once `claude/duo-uiscene` is merged, on any iPhone (a TestFlight build):

- [ ] **It launches** to Home, signed in, with no black screen, on a cold
      start and after being killed.
- [ ] **Leaving and coming back** fires pause and resume: the rest timer
      and a run's clock are right after a minute away, and Home's day moves
      on after midnight.
- [ ] **Sign in with Google and with Apple** from a signed-out start, and
      once more with the app killed while the sign-in sheet is open: the
      return lands on the app signed in or back on sign-in, never on a
      blank page or a wrong screen (a URL that wakes the app now arrives
      through the scene, and every one reaches the app's link listeners,
      which ignore any they do not know).
- [ ] **Links open the app where they point**, cold and warm: an invite
      link, a shared post, a widget's tap, a Live Activity's tap, and the
      return from the website's checkout.
- [ ] **Push**: a comment's push arrives and opens its post; a reminder
      from the phone fires at its time.

Once the app is built with the iOS 27.1 SDK (owner decision A in
`docs/ios/iphone-duo.md`, approved 18 November 2026):

- [ ] **The first TestFlight build from Xcode 27.1**: `deploy-ios.yml`'s
      log names Xcode 27.1 and iOS SDK 27.1 or later, App Store Connect
      accepts the upload, and it installs and opens on any iPhone with no
      change from the last iOS 26 SDK build.
- [ ] **The Duo launch fills the display**: in a green
      `ios-native-compile.yml` run, the `ios-simulator-duo` screenshot of
      the display the job summary names shows the app edge to edge, with no
      bars of a letterboxed iPhone mini's shape (the check only asks that
      the middle of the display is drawn).

On an iPhone Duo:

- [ ] **The outer display fills the screen** beside the side column: no
      content under the status bar or the camera, no empty band at the top
      where the status bar no longer is, and the tab bar clear of both.
      (sim)
- [x] **The side insets are reported** to the page: `--safe-left` or
      `--safe-right` is not 0 on the outer display (Safari's Web Inspector,
      or a pixel gap beside the side column). If both read 0, the shell's
      side padding and the 44 pt top rule in `index.css` need another way
      to find the column. (sim)
      21 December 2026, iOS native compile run 50876762677 on #3830
      (`feec04e`), the Duo simulator's outer display (1398 × 2034, 466 pt
      wide): the welcome's Get started spans 16 to 365.7 pt, so the page
      is given 84 pt on the right (100 pt = 16 + 84) and 0 on the left,
      and the status bar's column starts at 405 pt. Signed out, so the tab
      bar was not on screen.
- [ ] **Open on its side**: Home in two columns with the gap on the fold
      and no control on the crease; the workout, a run, Food and Progress
      in one column, centred, clear of the side column. Partly folded
      (like a book), each pane is readable on its own half. (Each screen
      given two panes later adds itself here.)
- [ ] **The tab bar on the inner display**: open on its side and partly
      folded, no tab sits on the crease, and on the outer display the
      capsule clears the side column. If either fails, a side rail
      (Tropos decision 6 in `docs/ios/iphone-duo.md`) is the thing to
      reconsider.
- [ ] **UIKit's tab bar on the Duo** (since #3884, DESIGN_DECISIONS §14z):
      on the outer display and on the inner one open on its side, the bar
      stays at the foot across the width with its five tabs clear of the
      side column, a tab's tap opens its page, and the page above leaves
      the bar's height and no more (`sizeChange`). A sheet still steps the
      bar aside. If the system moves the bar to the side by itself, note
      it here: the page would then leave room at the foot for nothing.
      (sim)
- [ ] **Standing up** (the inner display turned upright): one column, and a
      sheet a phone's width, centred.
- [ ] **Fold mid-set and mid-rest**: the set in hand's figures, the logged
      sets and the rest's ring are as they were; the keyboard comes back to
      the same field. Fold mid-run: the clock, the distance and the route
      keep going, and the panel keeps its place.
- [ ] **Split View** with another app on the inner display: Tropos is the
      phone layout in its half, with its side controls clear of content.
- [ ] **The Live Activities** (a run, a lift) in the vertical Dynamic Island
      on both displays: compact, minimal and expanded each read, and the
      Lock Screen card on the inner display.
- [ ] **The widgets** on the inner Home Screen and in StandBy on each
      display (not in the simulator, which has no StandBy).
- [ ] **No Face ID anywhere**: the purchase sheet and Sign in with Apple ask
      for Touch ID or the passcode, and no Tropos screen names Face ID.
- [ ] **App Store screenshots** at 1398 × 2034 (outer) and 2007 × 2853
      (inner) before April 2027, when Apple starts asking for them, from
      `app-store.capture.spec.ts` once it has Duo frames.

## Privacy and consent for App Review (2026-10-04)

Affects: the AI permission (`src/lib/aiConsent.ts`, `useAiConsent`,
`AiConsentSheet`, `FoodAnalyzer`, `FoodCameraModal`, the Settings switch,
`functions/lib/aiConsent.js` in `analyzeFood` / `analyzeFoodText`), the
run save's privacy zones (`RunSummary`, `usePrivacyZones`), the Privacy
Policy, `ios/App/App/PrivacyInfo.xcprivacy`, the `Info.plist` purpose
strings, the SPM traits in `capacitor.config.ts`, and the patched
`@capacitor-firebase/authentication` (`patches/`).

Unit tests pin the rules, the copy and the committed files; these need a
phone, Xcode or a console.

- [x] _(Proven 2026-10-17: Deploy production run 39063239262 (head 0b6e7b98, 2026-10-17), job 117489508070: analyzeFood and analyzeFoodText 'Successful update operation' from main, where functions/index.js:1309 and :1535 call aiConsent.refuseUnlessAiAllowed. In the same run, the verify step read back index.js from that one shared upload ('Verified deployed source' x21). The behaviour is pinned by functions/**tests**/aiConsent.test.js, 'refuses an account that has turned AI analysis off, before anything is counted': it runs the real handler for both functions, expects a 400 with reason ai-analysis-disabled and no rate-limit or scan writes.)_ **Functions deployed.** The deployed `analyzeFood` and
      `analyzeFoodText` contain `refuseUnlessAiAllowed`. An account with
      `aiAnalysisEnabled: false` gets 400 with reason
      `ai-analysis-disabled` and no scan counted.
- [ ] **The question over the scanner** (iPhone, Pro or trial account,
      never asked): the first Meal photo opens "Send food to Google for
      analysis?" above the scanner, not under it, with the camera still
      running. Allow analyses the photo just taken. Not now leaves the
      photo tabs saying "AI analysis is off", and Turn on asks again.
- [x] _(Proven 2026-10-17: src/pages/**tests**/Food.aiConsent.test.tsx (isPro mocked true) covers 'asks before anything is sent; Allow stores the yes and sends the meal to Gemini' and 'Not now stores the no, sends nothing, and logs the meal read on the phone'. It is a web-layer sheet with no native API involved.)_ **A typed meal** on a fresh Pro or trial account asks first; Not
      now logs it from the on-device parser.
- [x] _(Proven 2026-10-17: src/components/settings/**tests**/PrivacySection.aiSwitch.test.tsx, 'an account not asked yet shows aria-checked false': the switch is checked only when aiAnalysisEnabled === true (PrivacySection.tsx). It renders in SettingsPrivacy, which is the 'Social & privacy' row in SettingsIndex.tsx:127.)_ **Settings → Social & privacy → AI food analysis** shows off for an
      account that hasn't been asked.
- [ ] **A run that ends offline.** If the finish screen loaded while
      online, Save works offline. If it never reached the server, the
      Retry banner says the privacy zones couldn't be checked, and Retry
      saves once online, with the zone cut from the route.
- [x] **Archive** (Xcode 16.3 or later): the Swift tools 6.1 traits
      resolve, the Facebook SDK is not fetched, GoogleSignIn is.
      Verified 2026-11-29 (launch-list.md, agent check 3): Deploy iOS run
      45095398546 (23 Nov) archived with Xcode 27.1; its resolved packages
      include GoogleSignIn 9.2.0 and no Facebook SDK, and the analytics plugin
      is built with the `AnalyticsWithoutAdIdSupport` trait
      (`ios/App/CapApp-SPM/Package.swift`).
- [ ] **No tracking framework in the binary:** `otool -L` on the built app
      lists neither AppTrackingTransparency.framework nor
      AdSupport.framework.
- [ ] **Upload to App Store Connect:** no ITMS-91053 (missing
      required-reason API) warning and no request for
      `NSUserTrackingUsageDescription`. Xcode Organizer → Generate Privacy
      Report lists the 16 data types.
- [ ] **File the App Store privacy label** from the manifest's list: each
      type linked to the user, none used for tracking, purposes as listed.
- [ ] **Permission prompts** show the new words: the camera (the
      scanner), adding to Photos (Save Image from a share card's share
      sheet), location (the first run).

## Credits, weather, push and exports for the App Store (2026-10-04)

Affects: `src/lib/basemap.ts` (RunMap, RoutePlannerSheet), the new
`getCurrentWeather` callable (`functions/currentWeather.js`,
`functions/lib/metWeather.js`) and `src/lib/weather.ts`, the Open Food
Facts credit (FoodAnalyzer, FoodSuggestionsDropdown, ServingSizeDrawer),
`NotificationsSection`, and `src/lib/shareFile.ts` (the CSV exports,
both Export GPX buttons, the share cards).

Unit tests pin the rules; the tiles, MET's answer and the share sheet
need a phone and a deploy.

- [ ] **Maps on the phone.** A live run, a saved run (RunDetail), the
      finish screen and the route planner draw OpenFreeMap's basemap in
      both themes. The credit starts folded to its (i) on each map; the
      (i) opens it, a tap on the map folds it again, and its links open
      outside the app. On the live run it sits top-right, clear of the
      GPS pill and the sheet; on RunDetail bottom-left, clear of Replay.
- [ ] **Weather after the deploy.** `getCurrentWeather` is a new function
      with no secret. Open run setup with location allowed: the strip
      shows the weather and "Weather data from MET Norway". The function
      logs show no `weather.failed` with status 403 (MET refusing the
      User-Agent) and no `weather.met_deprecated`.
- [x] _(Proven 2026-10-17: src/components/settings/**tests**/NotificationsSection.push.test.tsx, 'keeps the reminders on the native app and offers no push there' (and the web case). src/pages/**tests**/settingsNotificationsRow.test.tsx, 'does not name push on the native app' (expects 'Reminders, activity'). Both branches are pinned against the native-platform flag.)_ **No push on the iPhone app.** Settings > Notifications shows the
      meal, workout and streak reminders and no push switch; the Settings
      list says "Reminders, activity". The web build still has the switch.
- [ ] **Exports on the iPhone app.** Settings > Account > Export
      workouts opens the share sheet; Save to Files saves a .csv that
      opens in Numbers, then "Workouts exported" shows. Closing the sheet
      says nothing. On a slow connection a "Workouts export ready" toast
      may come instead: its Share opens the sheet. Export GPX on the
      finish screen and on a saved run opens the sheet with a .gpx.
- [x] _(Proven 2026-10-18, after a fix: `e2e/offCreditSmallPhone.auth.spec.ts` at 375x667 found ServingSizeDrawer capped at half the screen with no scroll, so the credit ran off the bottom and, for a per-100 g food, Log food sat out of reach. The cap is gone (the sheet takes BottomSheet's default 85vh) and the spec passes for both kinds of food.)_ **Open Food Facts credit** under a barcode result, the search
      results and the portion sheet, which still fits on an SE.

## Photos other people see are screened for nudity (Ship1, 2026-10-13)

Affects: a Space post's photo and a profile photo. Right after the upload
the app calls `screenPhoto`, which runs Google Cloud Vision's SafeSearch;
a photo rated LIKELY or VERY_LIKELY "adult" is refused and its file
deleted, and "racy" passes (the owner's call: shirtless and sports-bra gym
photos are fine). The `screenUploadedPhoto` Storage trigger checks every
such upload again, for a client that skips the callable
(`functions/lib/photoScreen.js`).

- [ ] **Turn on the Cloud Vision API** (Google Cloud console → APIs &
      Services → Enable APIs → "Cloud Vision API", project
      `adaptive-fitness-af8bb`). Until it is on, every photo post and
      profile photo is refused as "couldn't check" — the safe way round,
      but photo posts stop. About $1.50 per 1,000 photos after the first
      1,000 each month.
- [ ] **Before launch, the owner confirms Cloud Vision is on in
      production.** Turned on once is not proof it still is: APIs &
      Services → Enabled APIs for `adaptive-fitness-af8bb` lists "Cloud
      Vision API", and the functions log for the last day has no
      `screenPhoto.failed` or `screenUploadedPhoto.failed` naming
      `SERVICE_DISABLED` or a 403. While it is off, no photo post or
      profile photo goes through, and an upload from a client that skips
      the app's check is kept unscreened after a day of retries (the
      budget section below), so this is a launch gate, not a tidy-up.
- [ ] **A gym photo goes through.** Post a Space photo of yourself in gym
      kit, and set a profile photo: both appear.
- [ ] **The log shows the checks.** In the functions log,
      `screenPhoto` runs once per photo with no `screenPhoto.failed`, and
      `screenUploadedPhoto` runs for the same file.
- [ ] **The privacy label.** App Store Connect's privacy answers already
      list photos; confirm Google Cloud Vision needs no change there (it
      processes them for the app, not for tracking).

## A day's budget of photo screens (security audit, 2026-11-18)

Affects: `screenUploadedPhoto` and `screenPhoto` (`functions/index.js`,
`functions/lib/photoScreen.js`). Each account's uploads to the screened
folders are screened at most 100 a day by the trigger and 100 a day by the
callable. The trigger deletes an upload past that (unless the callable
passed that very file) and an image Vision cannot read, at once. A photo is
never deleted because Vision is down or switched off: the trigger is
retried for a day, then keeps the file and marks it unscreened. Only
production shows the retries and the logs.

- [ ] **The trigger is retried.** After Deploy production runs for this
      change, the Firebase console shows `screenUploadedPhoto` with
      "Retry on failure" on.
- [ ] **A real photo is kept.** Post a Space photo and a shared
      session's photo. Passing: both show, and the functions log has no
      `screenUploadedPhoto.deletedUnscreened` line for them.
- [ ] **Until Cloud Vision is on** (the section above), expect
      `screenUploadedPhoto.failed` on each upload and, a day later,
      `screenUploadedPhoto.keptUnscreened`, never `deletedUnscreened`.
      Each such file carries the custom metadata `screen: unscreened`.
      The app posts no such photo either way.
- [ ] **Unscreened files are looked at once Vision is back.** If any
      `screenUploadedPhoto.keptUnscreened` lines were logged, list their
      paths (each also carries the custom metadata `screen: unscreened`)
      and delete any that should not be shown. Nothing screens them again
      by itself yet.

## User content moderation for App Review 1.2 (2026-10-04)

Affects: `src/pages/Login.tsx` (the Terms line), `src/pages/TermsOfService.tsx`,
`src/components/social/CommentSheet.tsx`, `CommentPanels.tsx`, `ReportForm.tsx`,
`src/features/spaces/SpaceCommentSheet.tsx`, `src/pages/AdminModeration.tsx`;
`functions/index.js` (`createReport`, `listPendingReports`, `resolveReport`,
the two comment callables, `completeOnboarding`, `configurePlan`, the new
`onSpacePostWritten` trigger), `functions/lib/reportTargets.js`,
`reportAlert.js`, `objectionableText.js`, `spacePostModeration.js`.
Operator setup (ADMIN_UIDS, MODERATION_ALERT_EMAIL, RESEND_FROM, the
VITE_ADMIN_UIDS secret): `docs/launch/owner-steps-2026-10-14.md` Part 1.

The callables, the trigger and the email are tested against an in-memory
Firestore with Resend mocked at `fetch`; whether an email actually lands, and
how the sheets feel on a phone, need the real thing.

- [ ] **Report alert reaches the inbox.** After the first Deploy production
      run carrying this work, and with the moderation variables set on
      GitHub and deployed as §19 says: sign in as a second account,
      report someone's comment with a note. Within a minute an email titled
      "New report: …" arrives at `MODERATION_ALERT_EMAIL`
      (`support@troposfit.com` when unset), carrying the reason, what was
      reported, the note, and an "Open the moderation queue" link that opens
      `/admin/moderation` with the report on it. If nothing arrives, Cloud
      Logging for `createReport` has a `createReport.alert_failed` line with
      Resend's answer; with no `RESEND_FROM` the sender is
      `onboarding@resend.dev`, which Resend only delivers to its own
      account owner's address.
- [x] _(Proven 2026-10-17: Deploy production run 39063239262 (head 0b6e7b98, 2026-10-17), job 117489508070 logs 'Verified deployed source: createReport, version 153', 'onSpacePostWritten, version 33', 'addCommentCallable' and 'addSpacePostCommentCallable'. Lines 62-66 of scripts/verify-deployed-functions-source.py include lib/objectionableText.js for both comment callables.)_ **Deployed source.** `scripts/verify-deployed-functions-source.py`
      now reads back `createReport` and `onSpacePostWritten` (and the
      word filter's module on both comment callables) after every
      functions deploy. Confirm the first Deploy production run after this
      work logs "Verified deployed source" for each.
- [x] _(Proven 2026-10-18: `functions/__tests__/integration/reportHide.test.js`, on the Auth and Firestore emulators. resolveReport's real handler hides each kind, from a report seeded as createReport commits it. A third signed-in account then reads over the emulator's REST API with the rules on (an unauthenticated read gets 403). The Space comment, the activity comment, and the Space post with its likes and comments are gone, and commentCount on the post and on the activity each went from 2 to 1.)_ **Hide content on each kind.** From the queue, hide a reported Space
      comment, an activity comment and a Space post. Each is gone for a
      third account, and the comment counts on the post or activity drop by
      one.
- [ ] **Report and Block user from a comment, on a phone.** The ⋯ on
      someone else's comment opens its options inside the sheet; the report
      form fits and scrolls on a small phone (SE) with Submit reachable;
      Block user removes their comments from the list. Delete on your own
      comment now confirms in the sheet and deletes on the first tap of
      Delete (the old confirm dialog closed the sheet on the first tap).
- [ ] **A Space post that trips the filter is removed.** A clean post edited
      to objectionable text with a direct SDK write is gone from the space
      within seconds (the app itself refuses the text first).
- [x] _(Proven 2026-10-18: e2e/legal-pages.spec.ts, "Login's agreement line on a small phone" (4 tests, signed out at 320x568 on the chromium project that CI's signed-out job runs): on sign-in and on sign-up the line, its text and both links sit inside the screen with no sideways scroll, and Terms and Privacy Policy each open their page (h1 Terms of Service / Privacy Policy) with no login form. A no-wrap style on the line fails the wrap tests. Also e2e/screenshots/largeText.capture.spec.ts 'sign-up, setup and Pro' at 393 and 320 px, 1.35x and 2x text, 2 passed with no findings on sign-in or sign-up; scripts/legal-pages.test.ts 6/6, so terms.html still matches TermsOfService.tsx.)_ **The Terms line on sign-in and sign-up** wraps cleanly on a small
      phone, and its two links open the Terms and the Privacy Policy while
      signed out. `public/legal/terms.html` carries the same October 2026
      Terms as `TermsOfService.tsx`.

## iOS 15.4 is the minimum (2026-10-06)

Affects: `ios/App/App.xcodeproj/project.pbxproj` (every
`IPHONEOS_DEPLOYMENT_TARGET`), pinned by `iosDeploymentTarget.test.ts`,
whose header has the reason: Safari before 15.4 drops the stylesheet's
`@layer` blocks and the app opens unstyled.

- [ ] **App Store Connect shows iOS 15.4.** After the next TestFlight
      upload, the build's minimum OS version reads 15.4, and the App
      Store listing's compatibility line says "Requires iOS 15.4 or
      later".
- [ ] **An iOS 15 phone, if one is to hand** (iPhone 6s, 7 or first SE
      on 15.8): the app installs and opens styled. Container queries
      start at iOS 16, so it shows each screen's designed layout at every
      text size, which is expected.

## Phone platform layer: taps, field zoom, status bar (2026-10-05)

Affects: `src/index.css` (tap flash, control touch rules, the 16px
field floor), `src/lib/systemChrome.ts` (status bar and browser bar
follow the theme), `src/main.tsx`.

`mobileNative.test.ts` and `systemChrome.test.ts` pin the rules, and the
built CSS was measured in Chromium with a touch screen emulated (14px
fields compute 16px, 18px fields keep 18px, FoodRow keeps `pan-y`).
Emulation reproduces none of the behaviours themselves, so these need
the iPhone app.

- [ ] **No zoom into a field.** Tap Train → add exercise → the search
      field, a Settings → Profile field, and a comment box. The page
      stays at its size; nothing drifts after the keyboard closes.
- [ ] **No grey flash on tap** on a food row, a Home card and a
      settings row.
- [ ] **Long-press a tab** in the tab bar: no link preview and no
      selected label. Long-press a post's text: it still selects.
- [ ] **Status bar in light theme.** Settings → Units & appearance →
      light: the clock and battery turn dark and stay readable. Back to
      dark: they turn light. Force-quit and reopen in light, with the
      phone in light too: the launch is light with dark text from the
      first frame.
- [ ] **Swipe a food row** to delete: still horizontal, the page does
      not scroll with it.

## Text follows the phone's text size on iPhone (2026-10-05)

Affects: `src/lib/systemTextSize.ts` (reads `@capacitor/text-zoom`'s
`getPreferred()` and scales the root font size, held between 1× and
2×), `src/main.tsx`, `ios/App/CapApp-SPM/Package.swift` (the plugin,
added by `npx cap update ios`).

`systemTextSize.test.ts` pins the scaling and the limits, and the feed
and food diary capture specs measure both at double text. Nothing in a
browser reads Dynamic Type, so the reading itself needs the iPhone app.

- [ ] **Larger text reaches the app.** Settings → Display & Brightness
      → Text Size, drag to the largest standard size, return to Tropos:
      the text is about a third larger, and Home, the feed and Food
      still read with nothing cut off or overlapping.
- [ ] **An accessibility size stops at double.** Settings →
      Accessibility → Display & Text Size → Larger Text, turn it on and
      drag to the largest: the app grows to twice its size and no
      further.
- [ ] **Back to the default** restores the designed size, and a smaller
      setting does not shrink the app below it.
- [ ] **The main screens at large text.** Home, Train, History, Food
      and Settings were measured in a browser at 1.35× and 2× text
      (393, 375 and 320 px wide) and fixed to wrap, stack or drop a
      decorative icon rather than overlap. On the phone, at the largest
      standard size and at the largest accessibility size, scroll each
      and note anything cut off or overlapping. Known and accepted: the
      day names under Train's week, and segmented-control labels at 2× on
      a 320px screen (Display Zoom on an SE or mini), end in "…".
- [ ] **A workout and a run at large text** (2026-10-06). The lift
      screen, the run screen before and during a run, Train's exercise
      menu and Food's manual entry were measured the same way. At the
      largest accessibility size, log a set and run for a minute. The set
      table drops its "Previous" column under the set's figures ("Last
      80 × 8"); the done tick, set badge and run controls stay their
      designed size; a missing map says "Map unavailable" at the top
      right. Known and accepted: at 2× on a 320px screen the "kg" and
      "Reps" column headers run a little past their columns.
- [ ] **Sign-up, setup and Pro at large text** (2026-10-06). The welcome
      screen, sign-in, sign-up, every setup step and the Pro offer and
      plans were measured the same way, down to 320px at 2×. With Larger
      Text at its largest, make a new account: the answer cards drop their
      pictures rather than cutting a word, Continue goes above Back when
      the two don't fit side by side, and each plan's price stays whole.
      Headings now grow by as much as body text rather than in proportion,
      so check that page titles still read as titles at every size.

## The first-visit guide (2026-10-04)

Affects: `src/components/guide/GuideWalk.tsx`, `GuideHint.tsx`,
`src/pages/Home.tsx`, `src/pages/Onboarding.tsx` (Continue now lands on
Home), the hints on Train, the workout screen, Food and the run screen.

The walk's stops, the hints' rules and the row actions are pinned by unit
tests; jsdom draws no layout, so where the card sits and how the mark
moves need a phone.

- [x] _(Retired 2026-11-13: Home's walk went with App1, whole-app grill Q27. See "One first-week journey for every account".)_ **The walk on a new account.** Sign up, finish setup, Continue with
      Free: Home opens and dims around the first card, and the mark lifts
      out of the header into the card. Next: the card disappears, the
      light moves, and the card fades in beside the next stop, never
      mid-scroll. The third stop scrolls the Food card into view (it is
      below the fold on every phone); Done scrolls back up and the mark
      goes back into the header.
- [ ] **A small phone (SE).** No card hides under the tab bar or the
      Dynamic Island's status bar, and the Food hint turns above the
      composer rather than lie across the tab bar.
- [x] _(Retired 2026-11-13: Home's walk went with App1, whole-app grill Q27. See "One first-week journey for every account".)_ **VoiceOver** reads each stop's title and words as the walk moves
      on, and focus starts on Next and stays there.
- [x] _(Retired 2026-11-13: Home's walk went with App1, whole-app grill Q27. See "One first-week journey for every account".)_ **Reduce Motion:** no flight, the cards fade.
- [x] _(Proven 2026-10-18: e2e/screenshots/guide.capture.spec.ts 'a new account meets the guide: the walk, a first-week row and the hints' now goes on to /run on the same new account: "Your first run" shows over the run tiles; tapping a tile closes it and starts the run ("Acquiring GPS..."); the seen mark is stored; and it does not come back after Cancel or on a fresh visit to /run. 1 passed on the emulator rig, and a build that ignores the seen mark fails it on the revisit. The Food, Train and first-set hints were already asserted there, and GuideHint.test.tsx pins 'shows once' and the tap-through.)_ **The hints**, each once: Train's lift tab, the first set of the
      first workout (it sits above the workout screen), Food's composer,
      the run screen before a first run. Tapping the thing a hint points
      at closes it and still does what it does.
- [x] _(Proven 2026-10-17: src/pages/**tests**/Home.firstVisitGuide.test.tsx 'the Health steps prompt waits until the walk is over' (prompt stays closed while the walk dialog is up, opens after Skip). The ordering is Home's own gate; native only decides whether the prompt is eligible.)_ **Health steps prompt** (native only): on a new account it opens
      after the walk, not over it.
- [ ] **The Health steps prompt doesn't flash** (native only, FV2): an
      account that already answered it, either way, sees no "Count your
      steps" open and close as Home loads, on a cold start and on coming
      back to Home from another tab.
- [x] _(Proven 2026-10-17: src/pages/**tests**/Food.guideHold.test.tsx 'holds the Pro line while the hint is up, and shows it once the hint is closed'; e2e/screenshots/guide.capture.spec.ts asserts 'Photo logging is part of Pro' has count 0 under the hint and is visible after Got it, run in the blocking capture-specs job (emulator-tests run 39071633129, success, main 3912a8c3).)_ **Food's first visit on a free account** (FV2): the guide's
      "Logging food" hint shows on its own; "Photo logging is part of Pro"
      appears under the food box once it is closed.

## Run recording: pauses, each fix's own time, smoothed climb (2026-10-04)

Affects: `src/lib/gps.ts` (`pausedMs`, `movingClockMs`, `segmentMetres`,
`fixTimestamp`, `readingVerdict`, `climbBySegment`), `src/hooks/useGPS.ts`
(`pause` / `resume`), `src/pages/Run.tsx`.

Splits, best efforts, the live pace and the ghost now count moving time:
nothing is recorded while the run's clock is stopped. A point is stamped
with when its fix was taken, not when it arrived. Unit and property tests
cover the rules; these need a phone outside.

- [ ] **A backgrounded run on iOS.** Lock the phone for a kilometre or
      two. Back in the app, the route should have no straight-line jump
      and the split for that stretch a believable pace. iOS hands fixes
      over in a batch; before, the batch after its first fix was thrown
      away as a teleport.
- [ ] **Auto-pause at a crossing.** Stand for a minute with auto-pause on:
      the run's time stops, the distance does not creep, and the split
      that contains the stop reads at running pace. Then the same with
      Pause pressed while auto-paused, which used to count the time since
      the last resume twice.
- [ ] **Standing with auto-pause off.** Twenty seconds still should leave
      the route quality "good" on the finish screen, not "poor".
- [ ] **Climb on a known hill.** A run with a known climb should read
      close to it; a flat run should read a few metres, not hundreds.
- [ ] **Route colours after a run** (2026-10-10). On a steady run the
      route on the finish screen should be mostly amber, not speckled
      green and coral. A surge, a hill or a walk should show as one green
      or coral stretch where it happened. The colours are now measured
      over 200 m of route (`routePaceRatios` in
      `src/components/run/routePace.ts`); measured between each pair of
      fixes, GPS wobble alone changed them.

## The new logo, icon and launch animation (2026-10-01)

Affects: `src/assets/brand/app-icon.svg`, the iOS AppIcon set (default,
dark, tinted), the launch image, `public/icons/*`, `index.html`
(`#boot-splash`), `public/init.js`, `src/components/LaunchSplash.tsx`,
`src/pages/Login.tsx`.

The geometry and the four copies of the launch frame are pinned by tests;
what they cannot see is a phone.

- [ ] **The icon on the home screen**, in default, dark and tinted modes
      (long-press the home screen → Edit → Customize). The dark and tinted
      versions are new entries in `AppIcon.appiconset/Contents.json`.
- [ ] **The handover from the launch image.** Cold-start the app: the
      purple hexagon should not move or resize when the web layer takes
      over, then the chevron rises into it. A jump means the web view's
      `100vh` is not the launch image's screen height (the overlay sizes
      by `max(100vw, 100vh)`), which `contentInset: "automatic"` could do.
- [ ] **The landing.** On Home, the mark shrinks onto the small mark
      before the date and the page shows; there should be one mark at
      the end, never two.
- [ ] **Reduce Motion on the phone:** the whole mark, then a fade.
      (Since 2026-10-10: the chevron fades in where it stays, then the
      fade; nothing breathes and nothing moves.)
- [ ] **The launch in each theme** (since 24 December 2026). With Settings →
      Units & appearance → System, cold-start with the phone in light, then
      in dark. Passing: the launch image, the logo's page and Home are one
      theme from the first frame, and the clock reads on all of them. Then
      pick Dark with the phone in light and cold-start. Passing: the light
      launch image fades to dark once, with no cut and no second change.

### The launch animation's second pass (2026-10-10)

Affects: `src/components/LaunchSplash.tsx`, `src/lib/launchSplash.ts`,
`src/lib/nativeLaunchImage.ts`, `src/pages/Home.tsx` (`data-page-ready`),
`capacitor.config.ts` (comment only). Filmed frame by frame in Chromium
with the emulator rig, normal and at 4× CPU throttling; what the films
cannot show is WKWebView and the native launch image.

- [ ] **The rise is seen from its start.** Cold-start on a quick phone:
      the native launch image now goes as soon as the web layer has drawn
      the same frame, so the chevron should climb from low in the hexagon
      in full view, never appear half-risen through the native image's
      fade, and the hexagon's rounded rim should stay whole as it comes
      up (the chevron is cut out only inside a CSS clip-path while it
      moves). A visible change at the moment the native image goes means
      the two frames differ (see the handover row above).
- [ ] **No stutter while the app starts.** The rise, the breath and the
      flight are compositor animations now (Web Animations API, transform
      and opacity); none should hitch while the app loads underneath.
      The framer version visibly stalled mid-flight in Chromium.
- [ ] **A slow start breathes.** With a slow network (Developer →
      Network Link Conditioner, or poor signal), the mark should breathe
      gently while it waits, and still land on the header without a jump.
- [ ] **The landing shows a loaded Home.** Signed in, the mark should
      land on today's session card and the food ring, not their grey
      placeholders. On a slow network it waits at most a second for them,
      then lands on what Home has drawn.

## The Privacy Policy's claim about Google's retention (F3d pin 2)

`PrivacyPolicy.tsx` section 7 tells users two things about the food-scan
photo once it reaches Google: that it is _"temporarily processed and not
permanently retained by Google"_, and that _"we do not use your food
photos for AI model training"_. Both are statements about someone else's
system. Nothing in this repo enforces or verifies either, and F3d pin 2
— "configure Vertex AI to disable retention, document in
`docs/privacy.md`, verify on every release" — was never ticked.
`docs/privacy.md` does not exist.

**Checked 2026-08-19, and the picture is better than that history
suggests.** The endpoint is the one thing that decides most of this, and
it was worth reading before assuming the worst:

```
functions/index.js:1236, :1444
  https://us-central1-aiplatform.googleapis.com/v1/projects/…
    /locations/us-central1/publishers/google/models/gemini-2.0-flash:generateContent
```

That is **Vertex AI** (`aiplatform.googleapis.com`), the GCP enterprise
endpoint — NOT the consumer Gemini Developer API
(`generativelanguage.googleapis.com`). The distinction is the whole
ballgame for the training half of the claim: the Developer API's free
tier may use submitted data to improve Google's products, whereas Vertex
AI customer data is contractually excluded from training Google's
foundation models under the Cloud terms. So _"we do not use your food
photos for AI model training"_ rests on a contract rather than on a
setting somebody forgot to flip.

Nothing in `functions/` enables request logging either — grepped for
prompt/response-logging configuration and there is none, which is the
default and the one we want.

What is genuinely left, and it is narrower than the row implied:

- [x] **Confirm the abuse-monitoring retention window — DONE 2026-08-22,
      with one caveat recorded in the doc.** Every Google-side route is
      temporary and bounded (≤24h serving cache by default; conditional
      abuse-flagged prompt logging for a bounded window, with invoiced
      accounts exempt by default), so the policy sentence stands as
      written — no rewording needed. Caveat: the sandbox egress proxy
      blocks the canonical doc host, so the facts were triangulated from
      two independent search syntheses (which disagreed 30-vs-90 days on
      the flagged-prompt window — immaterial to the sentence, but settle
      it from a browser). Full detail in `docs/privacy.md`.
- [ ] **Confirm no prompt logging is enabled at the project level**
      (Cloud console). Absent from the code is necessary, not
      sufficient — it can be switched on outside the repo.
- [x] **Write `docs/privacy.md` — DONE 2026-08-22.** It records what
      holds each policy sentence up (the Vertex endpoint as the
      load-bearing fact, Google's retention posture with dated caveats,
      the repo's own Food9 guarantees), the residual operator-only
      checks, and a per-release re-verification procedure with a dated
      pass ledger — so "verify on every release" finally has something
      to diff against.

Do this before an App Store reviewer or a data-subject request reads
section 7. The claim is probably true; "probably" is the problem.

## The Privacy Policy's promise to tell people about a change (2026-11-21)

Section 10 of `src/pages/PrivacyPolicy.tsx` says "We will notify you of
significant changes through the app." Nothing in the app tells anyone
about a change to the policy. The Terms make the same promise in their
section 11, with a row of their own ("The Terms' first material change
after launch"); one notice can serve both.

- [ ] **The policy's first significant change after launch.** Before it is
      published, decide how the app tells people (a Home card or a push)
      and build it. Passing: an account that opens the app after the
      change is told once, in the app, what changed and where to read it.

## Meal photos moved to the device (Food9, 2026-08-18)

Affects: `src/lib/foodPhotoStore.ts` (new), `src/lib/foodPhotoUpload.ts`
(deleted), `src/hooks/useFoodPhotoUrls.ts` (new), `FoodAnalyzer.tsx`,
`FoodTimeline.tsx`, `FoodRow.tsx`, `useMeals.ts`, `AccountSection.tsx`,
`PrivacyPolicy.tsx`.

The retention policy is pure and fully pinned (`planEviction`, 29 tests,
three mutations checked). What follows is the half no suite in this repo
can reach — the same device-only residue the Storage implementation had,
plus two new ones the platform change introduces.

- [x] _(Proven 2026-10-18: a one-off Playwright script, `node a6-downscale.mjs http://localhost:5199`, imported the real `toStorableJpeg` from src/lib/foodPhotoStore.ts through the Vite dev server into Chromium 141 and decoded what it returned: 4000x3000 in → 1280x960 out, 3000x4000 → 960x1280, 800x600 and 1280x960 unchanged, each bare base64 (exit 0). Not a committed spec: CI's projects run the built bundle, which exposes no module to import. `saveFoodPhoto` writes exactly that output (foodPhotoStore.ts:154), and WKWebView runs the same `<img>` + canvas APIs.)_ **The ≤1280px downscale.** `toStorableJpeg` needs `<img>` + canvas;
      jsdom has neither. Scan a meal on a device and confirm the stored
      file is ≤1280px on its longest edge. (Inherited unchanged from the
      Storage implementation — it was never covered there either.)
- [ ] **`Directory.LibraryNoCloud` behaves as its docstring claims.**
      Two separate checks, both iOS: the photo must NOT appear in the
      Files app or in Photos, and it must NOT ride the device's iCloud
      backup. The Swift package that implements it (`IONFilesystemLib`)
      is fetched by SPM at build time and is not vendored, so nothing
      about this is confirmable off-device.
- [ ] **A photo survives an app restart** (native and web PWA). This is
      the whole point of choosing a filesystem over memory; on web it
      additionally proves the plugin's IndexedDB backend persists.
- [x] _(Proven 2026-10-17: Pinned by src/components/food/**tests**/FoodRow.test.tsx: 'keeps a row without a photo compact on a day without photos', 'gives a row without a photo its slot's tile on a day with photos', 'falls back to the slot's tile when the photo cannot be read'. A second device has no local file, so readFoodPhotoSrc returns null and the row renders exactly like a typed log.)_ **Multi-device is now a TEXT ROW, by design.** Scan on the phone,
      open the same day on the web build: macros present, no photo. Not
      a bug — confirm it reads as an ordinary log rather than as
      breakage, which is what `FoodRow`'s degrade is for.
- [ ] **Account deletion.** Delete a test account on device and confirm
      `food-photos/<uid>/` is gone from app storage. Known and accepted
      narrowing: a second device the user never reopens keeps its copies,
      because no server process can reach a device.

**Follow-up, NOT done in this change — legacy Storage blobs.** New
writes stopped; the blobs already under `food-photos/{uid}/` were left
in place so pre-Food9 diary rows keep rendering, and the `storage.rules`
block stays (changing it was blocked behind `STORAGE_XSERVICE_APPROVED`
until 2026-09-15; a change now deploys with the next release). Sweeping
them is a separate piece of work. Until it happens, "Tropos stores no
meal photos" is true of everything written from 2026-08-18 onward and
NOT of what came before — do not read the Food9 lock as meaning the
bucket is empty.

STATUS 2026-10-25 — `storage.rules` now refuses every upload under
`food-photos/` (`allow write: if false`), so even a client that tried could
not add to the legacy set; read and delete stay for the owner. The sweep of
what is already there is still not done.

STATUS 2026-11-21: the owner chose to delete every one ("Delete them
all"). The app stops reading `photoUrl`, `storage.rules` closes the prefix
to every client, and `functions/scripts/purgeLegacyFoodPhotos.js` deletes
the objects and the meal fields. The rows that run it are under "Legacy
meal photos in Storage (uploaded before Food9)" below.

STATUS 2026-12-19: the purge's dry run on 21 November (run `44951557005`)
found no object under `food-photos/` and no meal holding a photo field, so
no `apply` ran. The script, its workflow and the account-deletion sweep of
the prefix were removed with Compat1.

- [ ] **Public photos can be fetched, not listed (2026-10-25).** Space-post
      and profile photos grant `get`, not `read`, so nobody can list a
      person's folder; a deleted Space post's photo is now deleted with it
      (`functions/lib/spacePostPhoto.js`, run by onSpacePostWritten). Passing:
      after the release, post a Space photo from a test account, delete the
      post, and the file is gone from Storage within a minute; a post photo
      and an avatar still load in the feed and on a profile, on web and on
      the phone. Photos from posts deleted before the release stay until
      their account is deleted.

## Scan failure beat + no-food prompt contract (2026-08-18, PR #2066)

Affects: `functions/index.js` (analyzeFood prompt), `src/components/FoodCameraModal.tsx`, `src/components/FoodAnalyzer.tsx`.

The analyzeFood prompt now instructs the model: no food visible → return
foodName "No food detected" with empty items. That exact name is a CONTRACT
with the client's `GENERIC_AI_NAMES` filter — pinned cross-repo by
`aiFoodIdentification.test.ts` (promptContract), so reword both ends together.
Client-side, every scan failure now resolves IN the modal (no-food / error /
offline beats with Retake + Type-it-instead) instead of silently closing;
pre-fix the parent's catch/toast was dead code because the hook returns null
rather than throwing.

- [x] **Deployed-source spot-check — CLOSED from the deploy log, 2026-08-18.**
      No console visit needed: run 32141732273 (merge commit `e41f4d9`) shows
      the whole chain rather than just a green tick — the build-marker step
      injected `// CI build: e41f4d96…` (so the bundle hash was unique and
      the dedup could not skip the upload), then `functions: functions source
uploaded successfully`, then explicitly
      `✔ functions[analyzeFood(us-central1)] Successful update operation.`
      That is what the standing gotcha asks the console to prove, proven
      upstream of it — same shape as the `askGeminiText` row, which was also
      closed from a deploy log rather than a console visit. Reach for the
      console only when a deploy log LACKS the per-function update line.
- [ ] **Real non-food photo on device.** Scan a bookshelf / a person: the
      modal must resolve to "No food detected" with Retake + Type it instead
      — no silent close, no result card with hallucinated macros.
- [ ] **A nutrition LABEL still scans.** The packaging exemption is the
      other half of the no-food sentence (the server never sees the tab, so
      without it a label photo — which contains no literal food — could
      answer "No food detected"). Scan a packet on the Food label tab and
      confirm macros come back.
- [ ] **A big photo from the library scans.** Pick the largest photo on
      the phone (the main camera's 24 or 48 megapixels, HEIC) on the Meal
      tab, on the iPhone app and on the web: the frame shows the photo and
      the analysis answers. Sent as the file itself it was over the
      server's image limit, and past the request limit in front of it the
      refusal had no CORS headers, so the app read "Couldn't reach the
      server"; `FoodCameraModal` now draws a library photo down to 1280 px
      first (`FoodCameraModal.libraryPhoto.test.tsx`), and the live frame
      is drawn down the same way. jsdom has no canvas, so that WKWebView
      decodes the HEIC and draws it is a device fact; a web view that
      cannot (a HEIC picked in Chrome) says "Couldn't read that photo".
      Barcode's upload is unchanged and reads the file as taken.
- [ ] **Airplane mode.** Shutter → instant "You're offline" (no burned wait),
      with Type it instead as the PRIMARY action — and typing must work
      end-to-end offline (local NL parse + queued write). Same for the
      Barcode tab: honest copy, never a raw "Failed to fetch".
- [x] _(Proven 2026-10-18: e2e/slowScanEscape.auth.spec.ts 'the X closes the scanner mid-sweep, and a late failure is not kept for the next scan' (emulator rig, Chromium's fake camera, a Pro account, the analyzeFood request held unanswered): with the sweep up, Playwright's click reaches the X within 1 s and the scanner is gone within 1 s; the held request then fails with a 500, the page shows no "Couldn't identify food." card, and the next Scan opens on the live viewfinder (frames playing, Capture enabled) with no failure beat. The top bar put back at z-10 fails the click ("subtree intercepts pointer events"), and removing FoodAnalyzer's closed-scanner guard fails the page check.)_ **Slow-scan escape.** Start a scan on weak signal and tap the X during
      the sweep — it must close immediately (pre-fix the X sat under the
      overlay and iOS users were trapped until the request resolved), and
      the abandoned scan must NOT park a failure the next session opens onto.
- [x] _(Proven 2026-10-17: Whole chain pinned: src/hooks/**tests**/useFoodAnalysis.test.ts 'the server's own reason travels to the caller, verbatim' (429 body → errorMessage) and the bare-429 fallback ('wait a moment'); FoodAnalyzer.scanFailure.test.tsx 'request failure → failure beat error' asserts dataset.detail equals the server text; FoodCameraModal.loading.test.tsx 'an error failure shows the SPECIFIC reason, not a generic connection line'. Server returns 429 {error:'Rate limit reached. Please wait before analyzing more food.'} (functions/index.js ~1338).)_ **Rate-limit copy.** Burn the 10-per-10-min limiter with repeated
      retakes: the beat must read the server's own "wait a moment", not the
      generic connection line (the copy existed but rendered nowhere).
- [ ] **A busy multi-item plate.** The output cap went 1024 → 2048 because a
      crowded plate could truncate mid-JSON and 500 while still charging
      quota. Scan something with 6+ components and confirm a full item list.
- [ ] **VoiceOver over the whole journey.** Shutter → "Analyzing food"
      announced (pre-fix the wait was SILENT), failure verdict announced,
      and the camera chrome under the overlay unreachable by swipe (it was
      focusable, and Enter on the invisible shutter fired a blind capture).

## Nutrition/TDEE sweep 2026-08-12 — one finding left, and the shape of the rest

Five defects shipped from one sweep of the calorie/macro path (#1994-#1998).
Four shared a single shape, worth naming because it is not the mirror-parity
rule and keeps being mistaken for it: **a number computed in one place and
DISPLAYED from another**. Not two copies of a formula drifting — one correct
value, and a reader pointed at a different, staler field.

Home's protein nudge quoted `profile.targetProtein` beneath rings
showing `useEffectiveTargets().protein` — 16-32 g
apart, on the same card.
History's target line quoted an onboarding-day snapshot nothing had
updated since.
Settings' "Adapting" printed the formula figure under a line saying the
number was adapted.
The PI scorer was handed `profile.goal`, a field nothing writes.

In every case the codebase had ALREADY solved it for the neighbouring field
and the fix was pointing the stray reader at the existing source.
HOME-TARGET-01 ("one target everywhere") did exactly this for calories and
missed protein; `calorieTargetResolution.js` did it server-side for the
scoring target. When you find one of these, check the siblings — the fix is
usually a one-line repoint, and the miss is usually a field that was added
after the sweep that fixed its neighbours.

**RESOLVED — `goalCalorieOffset` trusted the sign of `weeklyRateKg`.**
`useAdaptiveTdee` read the field raw; its sibling `goalReachedOffer` has
cross-checked the sign against `program.goal` since NUTR-M2, because
pre-NUTR-M2 profiles stored the rate UNSIGNED. A legacy cutter therefore got
a +550 kcal SURPLUS where -550 was intended, walked up 150/week by
`applyWeeklyCap` — slow enough to look like the engine working.

Shipped as `attestedWeeklyRateKg`, called by both consumers. The open
question ("do unsigned-rate profiles exist in production?") was NOT the
blocker it looked like: the check is a no-op for every correctly-signed
profile, so the cost of being wrong about their existence is zero one way
and a silent surplus the other. When a defence is free for the healthy case,
the prevalence question is not worth answering first.

**The stored/displayed protein split stays — and holds by ONE DECIMAL PLACE.**
Stored `targetProtein` splits by GOAL; the displayed daily target splits by
lift PHASE. Consolidating them needs either a server-side phase mirror or an
obligation to rewrite the profile on every phase change, both larger than
the gap they close. Declined.

That is only safe because the PI protein factor is `ratio >= 0.9 ? 100 :
ratio * 111` — so over-eating is never penalised — and across every
reachable (goal, phase) pair the shown/stored ratio bottoms out at EXACTLY
0.90. Zero margin. `PHASE_PROTEIN.race_prep` is 1.6 and would give 0.8, i.e.
88.8 points for eating exactly what the app asked; it is unreachable only
because `LiftPhase` has no such member.

Nothing was holding that. It is now pinned by
`proteinTargetDivergence.test.ts`, with the multiplier tables asserted as
literals. Before changing ANY protein multiplier, or adding a phase to
`LiftPhase`, read that file — the invariant is not local to either table.

**Deploy verification owed for the three `functions/` changes** (#1991 delete
triggers, #1993 cold-start badges, #1994 PI goal wiring). CI-green is
necessary-not-sufficient per the standing dedup gotcha; all three are `.js`
changes so dedup should not bite, but the Console spot-check is the only
proof. Neither #1993 nor #1994 repairs history: badges already dropped stay
dropped (the trigger is `onCreate`), and stored PIs are rewritten only for
the current week by the next rollup.

## Unwired seams — half-built features that read as shipped (2026-08-12)

Found while adjudicating the orphaned hook-return properties behind PRs
#1980/#1981. Recording them because both are the shape that stays invisible:
the code exists, so a reader assumes the feature does. Neither is dead code —
deleting either would destroy the half that IS built.

**A user cannot delete a mis-logged workout or run.** RESOLVED
2026-08-12 — built end to end, server first, per ADR-0012 and its two
amendments.

Server: `onWorkoutDeleted` / `onRunDeleted` reverse challenge progress and
lifetime totals. Client: `lib/sessionDelete` + `DeleteSessionAction`, wired
into `/workout/:id` and `/run/:runId`. `useWorkouts.deleteWorkout` is gone —
it was the unwired duplicate of a now-wired path, and keeping both is what
`hookSurfaceReachability` exists to catch.

Three things the original framing above got wrong, all of them the kind that
only surfaces once you write the code — the amendments carry the detail:

- The challenge marker DOES record its `incrementBy`. The plan to "re-derive
  from the deleted snapshot" was built on the premise that neither marker
  carries a delta; only the lifetime one doesn't.
- Re-derivation is not always correct even when it is available. Session ids
  are deterministic, so a resumed programme Finish re-`set`s the same workout
  doc — an overwrite that accrues nothing, leaving the counter and the
  document disagreeing. The lifetime marker now stamps `appliedValue`.
- `fastest_effort` cannot be reversed at all (MIN semantics, and its marker
  records the run's time rather than the best it displaced). It joins partner
  streaks — and milestone badges, which the ADR never mentioned — on the
  "history, not an accumulator" side.

- [ ] **Deploy verification.** Confirm `onWorkoutDeleted` / `onRunDeleted`
      appear in the Console function list and that `onWorkoutCreated`'s
      deployed source contains `appliedValue`. Then delete a real session on
      device and watch a joined challenge's `currentValue` drop by that
      session's contribution.
- [x] _(Proven 2026-10-17: Fixed by f8d045a7 'A shared run's post can now be deleted with the run (#2055)': src/lib/sessionDelete.ts recordSharedActivity writes sharedActivityId onto runs as well as workouts (shareComposer queue carries source), RunDetail.tsx passes run.sharedActivityId to DeleteSessionAction, deleteLoggedSession deletes activities/{id}. Pinned in src/lib/**tests**/sessionDelete.test.ts (recordSharedActivity with {kind:'run'}).)_ **A shared run's feed post is unreachable from the run.** Workouts carry
      `sharedActivityId`, so deleting one removes its post; the run share path
      (`ShareComposerSheet` → `postActivity`) writes no marker back, so a
      shared run's post survives the run. The confirmation copy says so rather
      than pretending otherwise — closing it means writing the marker on the
      run side first. Related: nothing in the app deletes a feed post on its
      own, for any post.

**The food-favourite graduation coachmark was never built.** RESOLVED
2026-08-12 — `graduationToken` deleted. It was speculative state, not a
deliberate seam: no coachmark was ever specced (no design, no reserved key,
nothing in the plan file), and the rest of graduation ships and works without
it — the `food_pantry_graduated` event, the funnel splits by entry path, the
useCount>=2 filtering in `Food.tsx` all remain. The detection block that fed
it stays; only the state and its return entry went, so the analytics are
untouched. Deleted rather than annotated, per `mirrorCrossTestGate`'s rule
about code nobody calls and nobody intends to call.

**Gate gap that hid all of the above.** `mirrorCrossTestGate` sees a dead MODULE;
`symbolReachability` sees a dead EXPORT inside a live module. Neither sees a dead
PROPERTY on a live hook's return object. A scan of the 134 such properties across
70 hook files found the set; after #1980/#1981 five remain, and the three above are
judgement calls rather than deletions. Extending the gate is tractable and matches
the house pattern of each orphan instance producing a new gate — but it needs those
five classified first, and `useWorkouts.saveWorkout` is already a documented pinned
orphan, so the list is genuinely mixed.

- [x] RESOLVED 2026-08-12. The gate shipped as
      `src/lib/__tests__/hookSurfaceReachability.test.ts`, and the five
      classified out: `graduationToken` deleted as speculative state,
      `deleteWorkout` deleted once its real path landed, `saveWorkout` stays a
      documented pinned orphan, and `baseTarget` / `isRunDay` stay pinned as
      documented fields of an exported interface three components take as a
      prop type.

## The exercise pictures in the build (Ship1, 2026-10-13)

Affects: every production build (`vite.config.ts`'s
`shrinkFormFramesPlugin`, `scripts/art/shrink-form-frames.ts`). The 756
reviewed frames in `public/form-frames` are mostly lossless WebP, 335 MB in
all, and the iPhone app copies the build whole: the measured build was
336 MB. A build now re-saves each lossless frame in its output as lossy
WebP at quality 85 on the same canvas (32 MB; the build 51 MB). The
reviewed files in `public/` are untouched, so their review records still
match, and new art keeps arriving through the same review. The owner
compared three frames before and after at 2× zoom on 2026-10-13.

- [ ] **The App Store size.** After the first TestFlight upload, App Store
      Connect's build size for an iPhone is in the tens of MB, not the
      hundreds. Hundreds means the pictures went in as they are: check
      that the iOS build ran `vite build`, whose log says
      `form frames: N of M re-saved`.
- [ ] **The pictures on a phone.** Play three exercises' form demos on
      the phone: no blur, banding or blocky edges against the dark stage.

## Supplied form-card frames — origin ANSWERED, two things still open

Affects: `public/form-frames/dips/*.webp`, `scripts/extract-form-frames.mjs`,
the `FORM_BEATS` placard for `dips`.

The dips form demo animates six frames cut from a form card. **Origin,
owner-stated 2026-09-03: generated by the owner with ChatGPT.** Not
lifted from another app, which was the risk worth asking about — it is
the one that would have forced removal.

What that settles and what it does not:

- **Use is permitted.** OpenAI's terms assign the user the rights in
  output and allow commercial use. Re-read them at submission time
  rather than trusting this line; terms change and this one is dated.
- **It is probably not OURS to defend.** Work without human authorship
  is generally not copyrightable in the US, so Tropos can ship these and
  most likely cannot stop anyone else from copying them. That is a
  business fact to know, not a blocker.
- **Removing the art needs no code change.** Delete the files and the
  rig figure takes over — every beat keeps the `t` it falls back to.

Still open:

- [ ] **The six panels are not one scene.** Each was generated
      separately, so the dip station is drawn at a different position,
      size and angle in all six; animated, the equipment drifts under
      the lifter. Measured, not eyeballed: mean station overlap between
      frames is ~9%, and a translation-registration pass made it
      slightly WORSE (9.3% → 8.7%) because aligning the bar pulls the
      posts apart. The fix is upstream — generate one image and EDIT the
      pose for the other five, rather than generating six — not in the
      extraction script. Judge it on the animated preview before
      deciding whether it matters.
- [ ] **Sanity-check the depicted form against a coach's eye.** A
      generated figure can be confidently wrong about anatomy, and this
      is a fitness app: the demo teaches. The 03t captions already
      caught the rig claiming a locked arm at 152 degrees; nothing has
      checked the pictures to the same standard.
- [x] _(No longer applies, 2026-10-17: Overtaken: the cards were cut — public/form-frames now holds 152 exercise folders (912 frames per the build log), and Ship1 (2026-10-13) settled the size question with the build-time lossy re-save (vite.config.ts shrinkFormFramesPlugin, 389.6 MB → 38.2 MB in run 39063239262) rather than Storage-on-demand.)_ **Decide the scale question before cutting more cards.** Corrected
      2026-09-04 — the earlier figures here ("~72 KB per exercise",
      "~18 MB of precached assets") were both wrong, and the second one
      wrong in the way that mattered: **nothing precaches these.**
      `public/sw.js`'s `STATIC_ASSETS` is the three-entry app shell, and
      `.webp` falls into the stale-while-revalidate IMAGE branch — so a
      user downloads a set only when they open that exercise's Form tab,
      and it is runtime-cached after that. No user ever pays for the
      whole library.
      The real numbers, measured: ~500 KB per exercise at current
      quality (424 / 468 / 632 KB for bench-press / dips /
      rope-tricep-pushdown), so 1.5 MB for three and ~76 MB if all 152
      were cut. That cost lands on the REPO and on every deploy
      artifact, not on the client — which is a different and easier
      conversation than a bundle-size one, and points at moving the
      frames to Storage and fetching on demand rather than at cutting
      fewer of them.
      The other half is unchanged: generating 151 more cards is the
      larger cost, and it is human-in-the-loop.

## Cost & margin operator setup (unit economics)

Modelled 2026-07-05. Apple's cut dwarfs all infra: at £3.99/mo, Apple takes £0.60 (15% — Small Business Program, accepted 2026-08-18; it was £1.20 at the standard 30%); combined Gemini + Firebase + storage + ORS run ~15–20p/Pro user/mo (Gemini Flash food scan ≈ ½p; only Pro users hit the AI gate). ORS routing is ~free at ~5k users (occasional route-plans, ~2–5 calls each, under the 2,500/day free tier); on quota-exceed it degrades to the existing straight-line planner (no lockout), and true scale = self-host ORS on a ~£25/mo VM (fixed, not per-request). `maxInstances` caps are already in every Cloud Function (runaway-cost guard).

- [x] **Apple Small Business Program — ACCEPTED 2026-08-18.** Apple's
      commission on Tropos is now **15%**, not 30%, for as long as the
      under-$1M/yr condition holds. Net per £3.99 subscription goes
      £2.79 → £3.39. Treat 15% as the live number in any margin
      arithmetic from here; the 30% figure above is historical. Worth
      ~£0.60/user/mo — still more than the entire infra bill (~15-20p),
      which is why this was the highest-leverage item on the list.
      Re-check enrolment annually: Apple requires it and drops you back
      to 30% if the renewal lapses or revenue crosses the threshold.
- [ ] **Set a Google Cloud budget alert** (now launch list, console check 15; GCP Console → Billing → Budgets & alerts): email at, e.g., >£50/mo. Single smoke-detector across Gemini/Vertex, Firebase, and the future ORS proxy. Optionally set a hard Vertex/Gemini quota ceiling.
- [x] _(No longer applies, 2026-10-17: ORS was never built: route planning shipped on Mapbox Directions instead (80e1dd6c, #1657, planRunningRoute in functions/index.js ~7521). It is Pro-gated, has per-user limits (isRateLimited 15 aligns / 4 loops per 10 min) and logs provider failures with their HTTP status (routePlanning.failed), which covers the row's intent.)_ _(Retired 2026-11-01: road routing is removed entirely. The owner decided it will not come back on Mapbox; planRunningRoute, functions/lib/routePlanning.js, the MAPBOX_DIRECTIONS_TOKEN binding and the client road actions were deleted, so there is no provider quota left to guard.)_ When Run11 (ORS) ships: wire per-user quota in the proxy (one user can't drain the daily 2,500), log quota-exceeded, and confirm the straight-line fallback fires on 429.
- [ ] **Confirm the AI food calls log their token counts** (shipped in
      #2558, 2026-10-02). After a Pro photo scan or a Pro typed meal,
      open Google Cloud console → Logging → Logs Explorer for
      `adaptive-fitness-af8bb` and search
      `"analyzeFood.usage" OR "analyzeFoodText.usage"`. Each entry should
      carry `promptTokens`, `outputTokens` and `totalTokens` as numbers.
      `null` in all three means Vertex replied without its usage block,
      and the counts have to come from somewhere else. The entries hold
      no prompt, image or reply (`vertexUsage` in
      `functions/lib/vertexLogRedaction.js` reads only the counts). They
      are what a prompt or model change gets measured against.

## App Store listing — public Terms/Privacy URLs (launch gate)

The app's real domain is **`troposfit.com`** (owned + Cloudflare-managed;
`tropos.app` is NOT owned — do not use it anywhere). The App Store listing
(Description footer + the Support URL field) must point at
`https://troposfit.com/terms`, `https://troposfit.com/privacy`, and
`https://troposfit.com/support`. Apple's reviewer clicks these from the public
web _outside_ the app, so in-app routes alone don't satisfy the check, and a
dead legal/Support URL is a common first-submission rejection.

**CORRECTED 2026-08-18 — this row was substantially wrong, and being wrong
made the remaining work look bigger than it is.** Three fixes:

1. **The pages all exist and are already deployed.** `PrivacyPolicy.tsx`,
   `TermsOfService.tsx` and `Support.tsx` are real routes, declared in ALL
   THREE of App.tsx's route sets including the signed-out one, so they open
   with no login. `Support.tsx` carries `support@troposfit.com`. This row
   claimed the Support page still needed building; it did not.
2. **`deploy-hosting.yml` already publishes them at a root path.** It builds
   with `HOSTING_TARGET=firebase` → `base: "/"` and deploys to the live
   Firebase Hosting channel on every push to main (last run: `99413966`,
   2026-08-18, success). So `/privacy`, `/terms` and `/support` resolve at
   the Hosting origin **today**.
3. **The suggested "point GitHub Pages at troposfit.com via CNAME" does not
   work** and would have produced exactly the dead links this row warns
   about. The Pages build uses `base: "/Maiin/"` (`vite.config.ts:57`), so a
   CNAME alone serves the app at `troposfit.com/Maiin/privacy` —
   `troposfit.com/privacy` would 404. **Use Firebase Hosting**, which is
   already root-based, already wired, and same-origin with the auth handler.

What is genuinely left is operator-only — there is no code change pending:

- [x] _(Proven 2026-10-17: Checked 2026-10-17: https://troposfit.com/ answers HTTP/2 200 with the firebase.json security headers (frame-ancestors 'none' CSP, HSTS, X-Frame-Options DENY, Permissions-Policy), x-served-by Fastly cache (Firebase Hosting's CDN), last-modified matching today's Hosting deploy.)_ **Add `troposfit.com` as a custom domain** in Firebase Console →
      Hosting → Add custom domain, for the `adaptive-fitness-af8bb` project.
- [x] _(Proven 2026-10-17: Same check: the domain resolves to Firebase Hosting over valid TLS, and responses carry no cf-ray/server: cloudflare header, so the records are DNS-only and the certificate was issued.)_ **Add the DNS records Firebase issues, in Cloudflare.** Set those
      records to **DNS-only (grey cloud), not proxied** — Cloudflare's proxy
      intercepts the ACME challenge and Firebase's certificate provisioning
      stalls. You can re-enable proxying after the cert is issued if wanted.
- [x] _(Proven 2026-10-18: curl: https://troposfit.com/privacy, /terms and /support each 200 text/html, and the same on adaptive-fitness-af8bb.web.app and adaptive-fitness-af8bb.firebaseapp.com. Rendered in Chromium 141 by Playwright, each URL in a fresh context with no sign-in: all nine show their own h1 (Privacy Policy, Terms of Service, Support, the last with support@troposfit.com), stay on their path, and show no welcome or sign-in screen; the same check finds "Get started" on the signed-out root.)_ **Confirm all three URLs load signed-out in a private window** before
      touching App Store Connect. `src/lib/__tests__/publicLegalRoutes.test.ts`
      pins that the ROUTES exist in the signed-out set; it cannot pin DNS.
- [ ] **Then update App Store Connect** to the real URLs: the two links in
      the **Description** footer and the **Support URL** field. Do NOT submit
      with placeholder links.

## troposfit.com is the App Store page, not the app (App1 Q52, 2026-11-15)

The owner said yes on 15 November to Q52 after the audit found troposfit.com serving the whole app, sign-up included. The Firebase Hosting build is now `website.html` (`src/website/`): the page that points to the App Store, written out as `index.html` (`scripts/website/websiteEntry.ts`). The browser app stays on the GitHub Pages preview. Every address already handed out keeps answering; `src/website/__tests__/websiteAddresses.test.tsx` follows each through firebase.json and then draws the page. Only the live site and a phone can confirm the rest.

- [ ] **The page.** After Deploy production, open `https://troposfit.com` in a private window on a phone and on a computer. Passing: the photographs, the lockup, "Your training and food, planned together", Apple's black "Download on the App Store" badge opening Tropos's App Store listing, Privacy Policy, Terms of Service and Support under it, Apple's trademark line (naming iPhone too), and no Get started or Sign in anywhere. View Source loads `/assets/website-….js`, not the app's `index-….js`.
- [ ] **The legal and support pages.** `https://troposfit.com/privacy`, `/terms` and `/support`, signed out: each shows its own heading (the App Store listing's addresses, "App Store listing — public Terms/Privacy URLs" above), and Back on a page opened straight from its address leads to the front page.
- [ ] **A shared post.** `https://troposfit.com/activity/<a public post's id>` shows the post's card, its author and Get Tropos, as "A shared post's public page (App1 Q51)" describes; a followers-only post's address shows "This post isn’t available".
- [ ] **An invite.** `https://troposfit.com/?invite=<your code>` in Safari on a phone without Tropos. Passing: "<your first name> invited you to Tropos", the code as ABCD-2345, and Copy invite code copies it.
- [ ] **A Space.** `https://troposfit.com/space/<a Space's id>` on a phone without Tropos: the App Store page with "Get Tropos on your iPhone to open this Space.", and the same for a Space post's address (`/space/<id>/post/<id>`)
- [ ] **The checkout's return.** `https://troposfit.com/upgrade?checkout=success` shows "If you just paid, Pro is on for your account in the Tropos app." The parameter is unsigned, so the line claims no payment; no purchase can reach it yet ("The website sells through RevenueCat Billing on Stripe", below).
- [ ] **The association file.** `https://troposfit.com/apple-app-site-association` and `/.well-known/apple-app-site-association` each answer 200 `application/json` naming `/activity/*` and `/space/*`, never the website's HTML. A Hosting build without `IOS_APP_ID_PREFIX` now fails rather than ship without the file.
- [ ] **Universal links on a phone with Tropos.** Tap an invite link, a shared post's link and a Space's link from Messages. Passing: each opens the app, as before.
- [ ] **A browser that used the web app here.** On a computer that opened troposfit.com's web app before, open `https://troposfit.com`. Passing: the App Store page, not the app, and after one more reload DevTools, Application, Service workers lists none for troposfit.com and Cache storage is empty: the old worker found the retiring one (`scripts/website/retired-sw.js`) at its address, which cleared the caches and unregistered, ending its push subscription.
- [ ] **A password reset.** After the deploy, Forgot password in the app, then open the real email's link. Passing: it reaches Firebase's own handler (`/__/auth/action`), which sets the password, as before, and never the website's page.
- [ ] **The badge is Apple's file (owner).** Download the App Store badges from Apple's Marketing Resources (developer.apple.com/app-store/marketing/guidelines) and compare the black US-UK SVG's SHA-256 with `src/assets/app-store/download-on-the-app-store-black.svg`'s, `a26fc5b38380272c92e9019a2eb8b45542a66814b3e2b203772db8904b9fb99f` (git blob `072b425a`). Apple's hosts could not be reached from the agent's sandbox, so the file came from public repositories that carry the same bytes.

## troposfit.com's pages (the website, 2026-11-18)

The marketing site on top of Q52's page (`docs/website/design.md`): Home, Lifting, Running, Food, Social, Pro, About, Press kit and a 404, each written into its own HTML after the Hosting build (`scripts/website/prerender.ts`). Checked in Chromium against the Hosting build served with firebase.json's rules and on the Hosting emulator; only the live site, a phone and the owner's consoles can confirm the rest.

- [ ] **Every page on a phone and a computer.** After Deploy production, open `https://troposfit.com`, `/lifting`, `/running`, `/food`, `/social`, `/pro`, `/about` and `/press` in Safari on an iPhone and in a desktop browser. Passing: each opens with its words already drawn (no blank page first), the header's pages move between them without a reload, Apple's badge opens the App Store listing, and on a computer the foot's QR code opens the listing on a phone.
- [ ] **No trailing slash.** `https://troposfit.com/lifting/` and `/privacy/` redirect (301) to `/lifting` and `/privacy`; `/privacy`, the App Store listing's address, answers 200 with no redirect.
- [ ] **A real 404.** `https://troposfit.com/no-such-page` answers 404 (DevTools, Network) with "There’s no page at this address"; `/settings/account` and `/space/<id>` still answer 200 with Home, and `/upgrade` with the Pro page.
- [ ] **`/upgrade` and the search engines.** `https://troposfit.com/upgrade?checkout=success` opens the Pro page with "If you just paid, Pro is on for your account in the Tropos app." above its headline; DevTools, Network shows `X-Robots-Tag: noindex` on `/upgrade` and `/settings/account`, and none on `/pro` or `/`.
- [ ] **The Smart App Banner.** In Safari on an iPhone, `https://troposfit.com/lifting` shows Tropos's banner above the page (Install, or Open with the app on the phone) and `https://troposfit.com` shows none; a shared post's link shows one that opens the post.
- [ ] **Link previews.** Paste `https://troposfit.com`, `/lifting` and `/pro` into Messages and Slack. Passing: each shows its own title and its own picture (`/og/<page>.jpg`). A shared post's link still shows the post (`publicPostPage`, unchanged).
- [ ] **Lighthouse on the live site.** Chrome DevTools, Lighthouse, mobile, on Home and Social. Passing: performance 90 or more, accessibility, best practices and SEO 100 (93 to 98 and 100 locally, with Hosting's compression emulated).
- [ ] **Search Console (owner).** Add troposfit.com as a property, verify it through the domain's DNS, and submit `https://troposfit.com/sitemap.xml`.
- [ ] **App Store Connect (owner).** Set the listing's Marketing URL to `https://troposfit.com` (it was left empty until the site had a home page).
- [ ] **The app screens are current.** The site's screens are the newest rig captures on main from 11 to 13 November (`src/website/screens/README.md`); the rig could not run where the site was built. Once it can, capture Home, a lift day, Train's next run, Food and a weekly challenge again on the season athlete's account, add a run with its map for the Running page, and replace the files under the same names.

## App Review submission checks (launch audit, 2026-11-18)

What `docs/app-store/review-risk-audit.md` found that only the owner, a
console or a phone can settle before the first submission. The paste-in
answers are in `docs/app-store/submission-pack.md`.

- [ ] **A reviewer's test purchase turns Pro on** (2.1(b)). Decided by the
      owner on 14 December: an App Store sandbox purchase counts on every
      account (`OPEN_SANDBOX_STORES` in
      `functions/lib/revenueCatEntitlement.js`). Passing: on a TestFlight
      build signed in as the demo account, buy Monthly, and the Food
      camera's photo scan opens without a Pro offer (launch list, console
      check 8).
- [ ] **Apple accounts can delete themselves** (5.1.1(v)). Firebase console
      → Authentication → Sign-in method → Apple: the OAuth code flow is
      filled in (Services ID, Apple Team ID, Key ID, private key). Then on a
      TestFlight build, sign up with a disposable Apple ID, Settings →
      Account → Delete account → Confirm with Apple. Passing: the account is
      deleted, and Settings → Apple ID → Sign-In & Security → Sign in with
      Apple no longer lists Tropos.
- [ ] **The app on an iPad** (2.1, 4.0). Install the TestFlight build on an
      iPad, where it runs as an iPhone app. Passing: Home, a bottom sheet,
      the Pro page and its purchase sheet, and a run's setup screen draw
      inside the window with nothing cut off.
- [ ] **A video for the background modes** (2.5.4). Record a phone pairing a
      heart-rate strap in Settings → Run plan, then a run with the screen
      locked until a split is spoken aloud, ending on the summary's route and
      heart rate. Keep it to attach if App Review asks why the app declares
      `location`, `bluetooth-central` and `audio` (launch list, phone check
      13).
- [ ] **The demo account** (2.1(a)). Setup finished, email verified, a few
      weeks of workouts, runs, meals and weigh-ins, following someone, and a
      member of one Space. Its uid is on `DISCOVERY_HIDDEN_UIDS`, then a
      Deploy production run.
- [ ] **App Store Connect's new questions.** App Compliance → Regulated
      Medical Devices: No. Age rating: the social media questions, Contests
      (Frequent) and the Shared Location descriptor, as the pack answers them.
- [ ] **The version matches the build.** The version in `package.json` is
      the one `deploy-ios.yml` stamps; the App Store Connect version must be
      the same.
- [ ] **The public pages after PR #3375.** Once troposfit.com shows the App
      Store page, `/privacy`, `/terms` and `/support` still open signed out
      on the phone's browser.
- [ ] **Texas SB 2420.** Before Tropos is sold in the US: a legal call on
      whether an app rated 18+ must read Apple's Declared Age Range API for
      accounts in Texas (and Utah and Louisiana as their laws start).

## Credits, report emails, release alerts and the undo page (2026-12-30)

Affects: Settings → Support & legal → Credits and licences, Support's
report buttons, the last job of `deploy-production.yml`, `dailyJobWatch`
(new, `functions/jobWatch.js`), `docs/ops/undo-a-release.md`. Unit tests
cover the words, the alert's script and which jobs are judged late; these
need a phone or a real release.

- [ ] **Credits in the app and on the site.** Settings → Support & legal →
      Credits on the phone. Passing: the list scrolls, every name reads in
      light, dark and larger text, and a link opens outside the app.
- [ ] **The report email buttons.** Support → Report by email on the phone,
      signed out. Passing: Mail opens to support@troposfit.com with a subject
      and the questions in the body; with no mail app set up, the address is
      still there to copy.
- [ ] **A failed release tells you.** The next time a Deploy production run
      fails on main, one issue called "Production release failing on main"
      opens, names the part, and closes itself after a release that works.
- [ ] **Undo a release, once, for practice.** Follow
      `docs/ops/undo-a-release.md` for a small website change: revert it,
      release, and time it. Passing: the times on that page are right, or are
      corrected.
- [ ] **The morning job email.** The day after `dailyJobWatch` is deployed,
      Firestore console, `jobRuns/dailyJobWatch`. Passing: `lastOutcome` is
      "ok" and `lastSummary.checked` is 17, and no email came unless
      `lastSummary.problems` names a job.

- [ ] **Take down an image, once.** With a second account of your own, follow
      `docs/ops/take-down-an-image.md`, check the file is gone from Storage,
      and write the time on that page.
- [ ] **The licence list, out loud.** VoiceOver on, aeroplane mode, Settings,
      Credits and licences, Open-source licences, then Try again with the
      connection back. Passing: your place stays on "Open-source licences",
      "Loading…" is read out, and the list then reads a paragraph at a time.
- [ ] **From the Terms to Support.** Settings, Terms, tap "Support page" in
      section 7. Passing: Support opens at its top, and Back returns to
      section 7.

Left over from the same pass, none of it needed for launch:

- [ ] **Mapbox in the Privacy Policy.** The "earlier builds" paragraph stays
      until the saved-route audit in `docs/road-aware-route-planning.md` is
      done, then it goes.
- [x] **The UK's 14 days beside the price.** In the key facts beside every
      Pro button since 31 December 2026 (`src/lib/proKeyFacts.ts`).
- [ ] **Five exercises have no drawing:** wall push-up, incline push-up, knee
      push-up, band-assisted pull-up and pull-up negative.
- [ ] **Link buttons at very large text.** A label that wraps sits to the
      left across the app; only the three on Support are centred. The shared
      fix is in `src/components/ui/buttonClasses.ts`.

## Stripe stays DORMANT — web storefront steer at launch (Sub4, locked 2026-07-05)

Distribution decision: Tropos ships **App Store now + Google Play later; no web billing is sold**. The working Stripe backend (checkout → webhook → tier, hardened in #822) is **kept dormant, NOT torn out** — Apple takes 15–30% vs Stripe's ~3%, so web billing is the single biggest future margin lever and pre-launch is the wrong moment to foreclose it. Do NOT build `createStripeBillingPortal` (the web Manage button's never-defined callable — it never fires on iOS, where the native branch redirects to Apple's subscriptions page) and do NOT start the ~46-file teardown; revisit removal only if still App-Store-only well after real revenue. Two known costs of dormancy, accepted: functions deploys require `STRIPE_SECRET_KEY`/`STRIPE_WEBHOOK_SECRET` to stay provisioned (closing the Stripe account needs a code change first), and billing-adjacent PRs keep threading Stripe branches.

- [x] ~~**Launch gate:** add the web App-Store steer~~ Not built, by the owner's call (17 October): the web build is not a sales surface, and web Pro comes later through a Stripe website (#2866). Was: — signed-in web visitors on `/upgrade` (and the ProModal paywall) see "Get the iOS app" instead of Stripe checkout tiles. One component change, NOT a backend migration. Deliberately not built pre-launch: the web build is the active dev/preview surface and the operator still exercises the checkout/trial flows there.
- [x] When #2866 builds the website, confirm no web surface but its checkout reaches Stripe (`useProCheckout` call sites).
      Superseded: the website shipped as the App Store page with no checkout
      (App1 Q52), and it will sell through RevenueCat Billing, not Stripe
      Checkout (owner, 13 November 2026). No client code reaches Stripe
      (`src/lib/purchaseProvider.ts`). (Triage for launch-list.md,
      2026-11-29.)

### The website sells through RevenueCat Billing on Stripe (owner, 13 November 2026)

The whole-app grill (Q77) moved web sales to RevenueCat Billing, on Tropos's own Stripe account, replacing this section's dormant Stripe Checkout. Until then no web checkout could have started: the app sent no sign-in token to `createCheckoutSession`, which requires one. The web now opens RevenueCat's hosted Web Purchase Link as the signed-in account, Manage subscription opens RevenueCat's management link (`getSubscriptionManagementUrl`), and a web trial (`rc_billing`) gets the reminder email naming Tropos and Account. The setup is `docs/iap/revenuecat-setup.md`, Part W.

- [ ] RevenueCat: the Web Billing app on the Stripe account, the two products with the App Store's identifiers, the offering's `$rc_monthly` and `$rc_annual` packages, a Purchase Link redirecting to `https://troposfit.com/upgrade?checkout=success`, and the repository variable `REVENUECAT_WEB_PURCHASE_TOKEN` (production token). Then re-run Deploy production.
- [ ] **Before the Purchase Link goes live (App1 Q52, 15 November 2026):** troposfit.com no longer serves the app, so nothing on it can start this checkout. The return also needs a signed parameter: `?checkout=success` is unsigned, so anyone can type it, and until the return carries something the website can verify, the page can only say what is true if they paid. The website first needs either a signed-in Pro corner (an existing account signs in, then the checkout as that account, its `?checkout=success` return and Manage subscription) or an anonymous purchase the iPhone app redeems into the account (RevenueCat's redemption links, native work). The owner is choosing; either is its own PR. Until then `/upgrade` shows the website's Pro page and `/settings/account` the App Store page, and the web trial email's "sign in to Tropos on the web" steps (`functions/lib/trialReminderEmail.js`) and iOS Upgrade's "Manage your subscription at troposfit.com" point at nothing that manages a subscription.
- [ ] **Before `REVENUECAT_WEB_PURCHASE_TOKEN` is set (2026-11-21):** the Terms' section 4 says Pro is bought through Apple's In-App Purchase and charged to the Apple ID. Checked on Deploy production run 44919815737 (main at `79f567d`): the variable is empty in the Hosting build, so the website sells nothing today. Before it is set, the Terms' section 4 and the Privacy Policy's payment lines (RevenueCat, Stripe) must cover a website buyer: who charges them, how to cancel, and how to get a refund. Since 31 December 2026 the key facts beside the web's button link to that section for the 14 days, and the web is where Tropos itself owes the renewal reminders (every six months, and twice before a yearly renewal) that Apple sends for the App Store: nothing sends those for a web subscription yet.
- [ ] With the sandbox link, signed in as a uid on `REVENUECAT_SANDBOX_UIDS`, a Stripe test card: back on Upgrade, "Payment received" and Pro on; Settings, Account, Manage subscription opens the portal; cancelling there turns the trial reminder off.
- [ ] Whether RevenueCat fills `management_url` for a web purchase: if Manage subscription says there is nothing to manage for a web subscriber, the portal link has to come another way.
- [ ] Once the above has worked: retire `createCheckoutSession`, `stripeWebhook` and the Stripe secrets they bind (Sub4's note lists what the removal touches).
- [ ] Selling to the EU and the US (owner, 13 November): either Paddle as the engine (it handles VAT and sales tax; approve the domain, give its API key Customer portal sessions (Write)), or on Stripe: register for EU VAT (non-Union OSS) before the first EU sale, turn on Stripe Tax, and watch US state thresholds. Prices in GBP, EUR and USD in whichever engine is chosen.

## Legacy meal photos in Storage (uploaded before Food9)

Affects: `storage.rules` (`food-photos/{uid}/` block), `functions/accountDeletion.js` (prefix sweep). New meal photos stay on the device ("Meal photos moved to the device (Food9)" above); these checks cover the photos uploaded before that. The agent sandbox runs the Storage emulator (`npm run test:rules:storage`).

- [x] Signed-out and cross-uid reads of a food-photos path are denied — covered by `storage.rules.test.ts` against the emulator. Note the rules block itself IS deployed: the ungated `a990d4bb` run (2026-07-12) shipped it. The later account-deletion write freeze (`779ca7ba`) was held back by the packet-11 gate until 2026-09-15; that row has the permission it still needs confirmed.
- [x] _(Proven 2026-10-17: functions/accountDeletion.js STORAGE_PREFIX_TEMPLATES includes food-photos/**UID**/; functions/**tests**/accountDeletion.test.js 'continues to next storage prefix when one prefix throws' asserts the 4 prefixes incl. food-photos in order and 'returns the scoped prefixes for the uid'. A failed sweep throws storage-cleanup-incomplete before the Auth delete, so a completed deletion proves it ran. Deployed source verified: run 39063239262 'Verified deployed source: deleteMyAccount, version 250' (accountDeletion.js byte-compared). Note: the executor logs only FAILED prefixes, so the row's 'logs the sweep' line will never appear.)_ Account deletion (test account): confirm the executor logs the `food-photos/<uid>/` prefix sweep alongside progress/profile photos.

### Every one deleted (owner, 2026-11-21: "Delete them all")

Affects: `functions/scripts/purgeLegacyFoodPhotos.js` (new, operator-run,
from the Actions tab through `.github/workflows/purge-legacy-food-photos.yml`),
`storage.rules` (the `food-photos/` block is now read and write false, for
the owner too), `useMeals.ts` (`parseMealDoc` no longer reads `photoUrl`),
`FoodTimeline.tsx` and `FoodRow.tsx` (the device photo is the only one
drawn). From 4 July to 18 August 2026 the app uploaded each scanned meal's
photo to `food-photos/{uid}/{timestamp}.jpg` and wrote `photoUrl` and
`photoPath` on the meal. The script deletes every object under
`food-photos/` and takes both fields off every meal, soft-deleted ones
included. Unit-tested against fakes (`purgeLegacyFoodPhotos.test.js`); it
has not run on the real project. The storage rules tests need the Storage
emulator, which CI's `emulator-tests` job runs.

In this order:

- [x] **The release closes the prefix.** Merge, and let Deploy production
      finish. Passing: its Storage stage is green, and Firebase console →
      Storage → Rules shows the `food-photos` block as
      `allow read, write: if false`.
      Verified 2026-11-29 (launch-list.md, agent check 1): Deploy production
      run 46192983325 (28 Nov) deployed Storage and passed "Verify active
      Storage Rules source"; `storage.rules` on that commit closes
      `food-photos/` with `allow read, write: if false`.
- [x] **Dry run.** Actions tab → "Purge legacy meal photos" → Run
      workflow, on main, mode `dry-run` (the default), bucket left empty
      (it uses the app's own, `VITE_FIREBASE_STORAGE_BUCKET`). Passing:
      the run is green, deletes and writes nothing, and its "Count, or
      delete" step prints how many objects (and bytes) are under
      `food-photos/` and how many meals hold `photoUrl` and `photoPath`,
      and its last line how many of their photo URLs name this bucket,
      which should be every meal holding `photoUrl`. Read those counts
      before going on. The run stops, writing nothing, if any meal's photo
      URL names another bucket (it says which: run again with that one) or
      cannot be read at all (it says how many). If it fails on a Storage
      permission (`storage.objects.list`), the service account behind
      `FIREBASE_SERVICE_ACCOUNT` needs Storage Object Admin on that bucket
      (Google Cloud console → Cloud Storage → the bucket → Permissions);
      no new secret. If it says the bucket does not exist, run it again
      with the bucket Firebase console → Storage shows, without `gs://`.
      Verified 2026-12-14: Purge legacy meal photos run `44951557005` (21 Nov,
      `4a4a859`, `dry-run`) completed green with `0 object(s) under
food-photos/ and 0 of 87 meal(s) hold a photo field; 0 of their photo
URLs name this bucket`.
- [x] **Soft delete, before applying.** Google Cloud console → Cloud
      Storage → the bucket → Protection → Soft delete policy. Cloud
      Storage's default policy keeps a deleted object restorable for 7
      days, and an object deleted while the policy is on cannot be
      removed for good before that time is up, even by turning the policy
      off afterwards. The policy is the whole bucket's, not a prefix's. If
      it is on, either let it stand (the photos are truly gone on the apply
      date plus the retention shown, and that later date is the one to
      write into CLAUDE.md below), or, if the owner wants them gone at
      once, turn it off before applying, knowing that profile, Space and
      post photos in the same bucket lose their window while it is off,
      and turn it back on after. Passing: the setting and the date the
      photos are truly gone are written in this row.
      Moot (verified 2026-12-14): dry run `44951557005` found 0 objects under
      `food-photos/`.
- [x] **Apply.** Run it again with mode `apply`. It deletes the objects,
      then takes the fields off the meals, then counts again in the same
      run and fails unless both counts are 0. This cannot be undone. If a
      run stops part-way, run `apply` again: what is already gone is not
      listed or written again.
      Moot (verified 2026-12-14): dry run `44951557005` already confirmed 0
      objects and 0 meal photo fields.
- [x] **Dry run again.** Mode `dry-run` once more. Passing: it prints
      `DRY RUN: 0 object(s) under food-photos/ and 0 of N meal(s) hold a
photo field`; Firebase console → Storage has no `food-photos`
      folder; and in Firestore console a meal scanned before 18 August
      2026 has neither `photoUrl` nor `photoPath`. Then write into
      CLAUDE.md's "Meal photos are device-local" section, where it says
      "Run in production on: not yet", the apply date and, if soft delete
      was on, the date the photos are truly gone (the row above). (The
      same script runs from a terminal with Admin credentials; its header
      has the command.)
      Verified 2026-12-14: dry run `44951557005` printed `DRY RUN: 0
object(s) under food-photos/ and 0 of 87 meal(s) hold a photo field`.
- [x] **An older build.** After the purge, a TestFlight build from before
      this change, on an account with a meal scanned before 18 August 2026. Passing: that meal's row shows our drawing of the food, not a
      broken picture (the row falls back when its photo fails to load).
      Moot (2026-12-19): no meal held a photo URL (dry run `44951557005`,
      21 Nov: 0 of 87), and Compat1 serves no older build.
- [x] **Then the account-deletion sweep can go.** Once the purge has run,
      `food-photos/__UID__/` in `STORAGE_PREFIX_TEMPLATES`
      (`functions/accountDeletion.js`) lists an empty prefix on every
      deletion. Taking it out is optional and needs its test
      (`accountDeletion.test.js` counts the prefixes) changed with it.
      Done 2026-12-19 (Compat1): the dry run found the prefix empty, so the
      sweep and its test entries were removed with the purge script.

## Tooltip + Coachmark primitive (`claude/tooltip-primitive`)

Affects: `src/components/ui/Tooltip.tsx`, `src/components/ui/Coachmark.tsx`, plus the LIVE wire-ups — as of 2026-08-08 these are: Performance Index tooltip in `PerformanceSection.tsx` (beside the Performance heading on the Analytics overview since Trim1 call 5, 2026-11-11; it was in `PerformanceTab.tsx`), Trajectory delta chip in `social/TrajectoryCard.tsx`, and the `social-find-invite` Coachmark in `social/views/PeopleView.tsx`.

**STATUS 2026-10-04 (FV2):** `Coachmark` and its one live wire-up (`social-find-invite`) are removed, and `e2e/coachmark.auth.spec.ts` with them. The rig showed the bubble had never been seen: it portalled at z-40 under the People overlay's z-50 and saved itself as seen after six seconds, while that spec's `toBeVisible()` passed throughout, because visibility does not check what is painted on top. The Tooltip rows below still apply; the Coachmark row is moot.

Wire-up history (rows below referenced surfaces that no longer exist): the Nutrition HealthScore wire-up was removed by PI2; the Programme running-icon coachmark's successor (`extras-pill-v1` in `HybridWeekRail`) was orphaned by the `2b4e07b8` navigation unification and deleted in #1882.

PR #606 added automated coverage for the earliest [x] items; #1882's `e2e/coachmark.auth.spec.ts` and the tooltip capture spec closed most of the rest against the real emulator rig.

- [x] Light + dark mode visibility — filmed for the Performance Index wire-up (`tooltip.screens.capture.spec.ts`, both themes, body + arrow registering). The TrajectoryCard delta chip stays a manual check — it needs trajectory data the shared seeds don't stage.
- [x] 375px viewport — body wraps at `max-w-[280px]`, never overflows the screen — PR #606 pins the class
- [x] Vaul-drawer occlusion (z-50 > z-40) — closed by architecture, not by test: tooltips dismiss on any outside interaction and no LIVE surface auto-opens a drawer while a tooltip/coachmark can be showing (the last pairing died with the extras coachmark, #1882). The #606 z-class pin remains the guard; revisit only if a new wire-up lands on a surface with auto-opening sheets.
- [x] VoiceOver: body content is announced when the anchor receives focus (via `aria-describedby`) — PR #606 pins the wiring (screen-reader announcement itself stays manual)
- [x] Keyboard flow: Tab to anchor → Enter opens → Escape closes → focus returns to anchor — PR #606
- [ ] iOS Safari + Capacitor build: rubber-band scroll doesn't drift the portal
- [x] `prefers-reduced-motion: reduce` set at OS level — the slide animation is suppressed; fade still plays — PR #606
- [x] First-use Coachmark dismissal matrix + reload persistence — automated end-to-end on the live wire-up by `e2e/coachmark.auth.spec.ts` (#1882): outside tap + reload persistence, Escape, 6s auto-timer, each asserting the persisted key, driven as a brand-new signup-form account. Anchor-tap stays manual (it triggers the share flow, which headless CI lacks).

## Bottom-sheet keyboard lift (#2040, #2044) — the one genuinely device-level claim

Affects: `src/components/ui/BottomSheet.tsx`, `src/hooks/useKeyboardInset.ts`.

A soft keyboard covered the sheet's CTA (surfaced from a device screenshot:
the Start-a-circle sheet's button stranded off-screen). The fix anchors the
sheet with `bottom: keyboardInset` rather than growing `paddingBottom`,
which on a `bottom-0` element pushed content upward — the wrong lever.

**Do not add a Chromium e2e test for this**, and don't re-derive why: the
reasoning is recorded at the tail of `useKeyboardInset.test.ts`, measured
rather than argued. Headless Chromium has no soft keyboard, so focusing an
input does not shrink the visual viewport under ANY device emulation — the
condition the hook responds to cannot be produced there at all. Such a test
could only synthesise the divergence itself, which is what the unit tests
already do, while reading as browser-verified.

What that probe DID earn is pinned: real Chromium reports a SUB-PIXEL gap
between `innerHeight` and `visualViewport.height` with no keyboard open
(0.487px on iPhone 13 emulation, 0.125px on Pixel 5). `Math.round` absorbs
it; `Math.ceil` would hand every Chrome-based device a permanent 1px inset.
Both mutations now fail.

- [ ] iOS Safari (and the Capacitor build): open the Start-a-circle sheet,
      focus the name field, confirm the CTA sits directly above the keyboard
      rather than off the top or behind it. Dismiss the keyboard and confirm
      the sheet settles back with no leftover gap. This is the half no
      automated suite in this repo can reach.
- [ ] Same flow on a real Android device — the resize-model side of the
      arithmetic, where a double-lift would show as the sheet jumping a
      keyboard height too far.

## PR-L server-side reconciliation Cloud Functions

Affects: `functions/index.js` — three new/extended functions shipped in #807-#811.

Needs a 24h + 1-week observation cycle in production to see each trigger fire at least once with real user data. Until that happens, the deploy is "code in place" but the behaviour is unverified.

- [ ] `dailyRaceReconciliationSweep` (Pub/Sub, 04:00 UTC daily) — confirm first natural firing in Cloud Functions logs: should log `starting` → `evaluating N users` → `done — noShow=X, recoveryCleared=Y`. No `fatal error:` lines. Spot-check one race-prep user whose race date passed >3 days ago with no logged race: their `runDay.status` should flip to `race_no_show` within 24h.
- [x] _(Proven 2026-10-17: e2e/journeys/marathon-with-lifting.auth.spec.ts saves the race run on race day with a document built as the app builds it (journeyRunDoc.ts, held field for field to runDocument by src/lib/**tests**/journeyRunDoc.test.ts). It then runs onRunCreated's real step (\_maybeWriteRecoveryEntryForRun, via e2e/helpers/serverSteps.ts) and asserts the next week is recovery. The journeys job passed on main 4fdf5a12 (Firebase Emulator Tests run 39073527575). Gate cases are in functions/**tests**/recoveryEntry.test.js. The trigger's deployed source is byte-verified in run 39063239262.)_ `onRunCreated` recovery-entry extension — log a real race-templated saved run matching the user's `raceGoal.targetDate` at ≥95% planned distance. Confirm `onRunCreated` logs include `recovery-entry written for {uid}` and the user's `programState.runPlan.phase` flips to `"recovery"` with `completedRaces[]` containing the race-day runDay id.
- [ ] `weeklyFellBehindCheck` (Pub/Sub, every UTC hour of Sunday and Monday; it grades each person at 05:00 on their own Monday, K4 of the engine audit, 1 December 2026) — confirm the first natural Sunday and Monday after deploy. Each run logs `starting` → `done — graded=G, set=X, clear=Y`, with graded above 0 at Monday 05:00 UTC (UK time in winter) and, for an account on Los Angeles time, at Monday 13:00 UTC, not before. Spot-check a user who ran <50% of their weekly target the prior week — their `programState.pendingFellBehindPrompt` should be present, with the `weekKey` of their own last Monday.
- [x] _(Proven 2026-10-17: The flow was redesigned: the buttons are now Realign / My race moved / Not now, not shift/compress/skip. On the emulator, e2e/screenshots/fellbehind-detrained.screens.capture.spec.ts (seeded by seed:fellbehind and run by the capture-specs job, green in run 39073527575) signs in a user who has pendingFellBehindPrompt set and asserts the sheet opens on Home by itself. src/components/program/**tests**/FellBehindSheet.test.tsx pins the 'real runs / target / percent' summary and each button's writer ('tapping Realign calls realignRacePlan', 'tapping Not now calls dismissFellBehindPrompt', and so on).)_ L4 client UI — once any user has `pendingFellBehindPrompt` set, log in as them, confirm the `FellBehindSheet` auto-opens on Home with the correct copy ("X of N runs (Y%)") and that all three buttons (shift / compress / skip) write the expected programState change.

## Run9 3b — server recovery-exit materialization (PR #901)

Affects: `functions/index.js` (`dailyRaceReconciliationSweep` L3) + new `functions/lib/runModeResolution.js`. Merged + deployed 2026-05-29. Mirrors, server-side, the client's `resolveRecoveryExit` materialization invariant. Deploy was merged from a web session that **cannot** verify the deployed source — these checks are the conclusive proof CI-green can't give (the dedup/bundle-hash gotcha means a green workflow does not prove the new bundle actually uploaded).

- [x] _(Proven 2026-10-17: Deploy production run 39063239262 (0b6e7b98, 2026-10-17), functions/deploy job 117489508070: scripts/verify-deployed-functions-source.py byte-compares the deployed zip with the uploaded source and logged 'Verified deployed source: dailyRaceReconciliationSweep, version 202' and 'onRunCreated, version 262'. The sweep's comparison list covers index.js (which defines \_recoveryEndDateForRace at line 3475), lib/raceReconciliation.js (whose line 17 requires ./runModeResolution, moved there from index.js) and lib/runModeResolution.js. The check runs on every functions deploy and fails the release on any mismatch.)_ **Deployed-source spot-check (do this first).** In the Console (`console.cloud.google.com/functions/details/us-central1/dailyRaceReconciliationSweep/source`), confirm the deployed bundle contains `_recoveryEndDateForRace` and the `require("./lib/runModeResolution")`. If absent, the dedup logic skipped the upload — re-run Deploy production (`deploy-production.yml`) via `workflow_dispatch`.
- [x] _(Proven 2026-10-17: On the emulator, functions/**tests**/integration/dailyRaceReconciliation.test.js 'L3 recovery-exit: materializes runMode=freeform + raceGoal=null on BOTH docs' runs the real \_runDailyRaceReconciliationForUser and asserts profile.runMode freeform, a null raceGoal, and runPlan.phase, recoveryEndDate and raceGoal all null. The deployed source is byte-verified (run 39063239262). The production log-read part of this row is covered by line 1207.)_ **First natural firing materializes.** At the next 04:00 UTC sweep, spot-check a race-prep user whose recovery ended >7 days ago (`runPlan.phase === "recovery"`, `today >= recoveryEndDate + 7d`) with **no** successor race: their profile should flip to `runMode: "freeform"` + `raceGoal: null`, and `programState.runPlan` should have `phase: null`, `recoveryEndDate: null`, `raceGoal: null`. Logs show `done — noShow=X, recoveryCleared=Y` with no `fatal error:`.
- [x] _(Proven 2026-10-17: functions/**tests**/integration/dailyRaceReconciliation.test.js 'recovery-exit with a NEWER future race: writes runPlan but NOT the profile clear' asserts runMode race_prep and the new raceGoal kept, with phase null. Unit tests in functions/**tests**/dailyRaceReconciliationSweep.test.js also cover it, including the stale runPlan.raceGoal regression (line 493).)_ **Newer-race case preserved.** A user who set a new FUTURE race during recovery (anchor mismatch) must stay `runMode: "race_prep"` with that raceGoal intact after the sweep — only `phase`/`recoveryEndDate` cleared. Confirm the sweep does NOT delete the successor race.

## `askGeminiText` retirement — DONE 2026-07-26, confirmed from the deploy log

**RESOLVED 2026-08-02.** The endpoint is gone from production. The deploy that
shipped the retirement (`da7c1ce`, run 30213576939) pruned it in the same run:

```
17:58:05  i functions: deleting Node.js 20 (1st Gen) function askGeminiText(us-central1)...
17:58:09  ✔ functions[askGeminiText(us-central1)] Successful delete operation.
```

**The risk this row warned about did not exist, and the reason is worth
keeping.** It said "Firebase usually prunes removed exports on deploy, but it
prompts for confirmation, and a non-interactive CI deploy can skip the prune."
`deploy-functions.yml` passes **`--force`**, which suppresses that prompt and
lets the prune run unattended. So a removed export IS reliably deleted by this
pipeline — no manual `functions:delete` is needed after retiring one.

Same shape as the `STORAGE_XSERVICE_APPROVED` correction below: a plausible
hazard written into the runbook, never checked against the pipeline that would
have to exhibit it, and left steering people wrong for a week. When a row
predicts a tool will misbehave, read the flags the workflow actually passes.

- [x] Deleted from the Cloud Functions list — proven by the delete lines above,
      and corroborated by later deploys (through `127ac38`) listing neither an
      update nor a delete for it.
- [x] No client change needed — there were zero call sites. `rateLimits/{uid}_askGemini`
      docs stop being written; existing ones are swept by the account-deletion
      range filter covered in `accountDeletionRateLimitsRange.test.ts`.

## Node runtime — bumped to 22 (2026-08-02); watch the first deploy

The `127ac38` deploy log warned that Node 20 "will be decommissioned on
2026-10-30, after which you will not be able to deploy without upgrading" —
a hard blocker on **every** future deploy, including an emergency fix.
Confirmed against firebase-tools' own runtime metadata rather than the warning
text alone: `nodejs20.decommissionDate = "2026-10-30"`.

**Bumped to `nodejs22`.** THREE places pin the runtime and they must agree —
missing one leaves the deploy resolving a version you did not choose:

| File                          | Field                                               |
| ----------------------------- | --------------------------------------------------- |
| `firebase.json`               | `functions.runtime` — the authoritative declaration |
| `functions/package.json`      | `engines.node`                                      |
| `functions/package-lock.json` | mirrors `engines` (regenerate, don't hand-edit)     |

`deploy-functions.yml`'s `node-version` was also moved 20 → 22. That one is the
CI RUNNER's node, not the functions runtime — unrelated to this deadline (its
own deprecation notice is about Actions) — but it should not trail the runtime
it deploys.

**Why 22 and not 24, given both are GA:** they share a decommission date
(2028-10-31), so 24 buys no extra deploy runway — only a later deprecation
_warning_ (2028-04-30 vs 2027-04-30). 22 is what the CI runners and the agent
sandbox actually run, so the test evidence is against the real target rather
than a version nothing here exercises.

Evidence before merge: full functions suite green on Node v22.22.2 with the
Firestore emulator up — 1156 tests, 76 files, none skipped.

- [x] _(Proven 2026-10-17: #1838 (a2467845) merged 2026-08-02. Every functions deploy since runs on Node 22: the log of run 39063239262 shows 65 'updating Node.js 22 (1st Gen) function' lines and 65 'Successful update operation' lines, with no failure. Its only Node 20 warning is GitHub Actions' notice about the runner, not the functions runtime.)_ **Watch the first deploy after this merges.** The runtime switch
      redeploys every function at once, so a runtime-level incompatibility
      shows up everywhere simultaneously rather than in one endpoint. Expect
      the Node 20 deprecation warning to disappear from the log.
- [x] _(Proven 2026-10-17: Automated on every deploy. In run 39063239262, verify-deployed-functions-source.py read back the deployed zip of 21 functions, among them callables (completeOnboarding, configurePlan, addCommentCallable) and Firestore triggers (onRunCreated, onWorkoutCreated). It byte-compared index.js, which carries the injected '// CI build: 0b6e7b98…' marker, and checked each function's status is ACTIVE.)_ Spot-check one callable and one Firestore trigger in the Console
      afterwards (the `// CI build: <sha>` marker at the top of the deployed
      source confirms which commit is live).
- [x] _(Proven 2026-10-17: The functions have run on Node 22 in production for about 2.5 months. revenueCatWebhook, deployed on Node 22, answered RevenueCat's test event with 200 on 2026-09-30 (backlog line ~1655, run 36695765626), and the latest deploy reports every function updated and the 21 read-back functions ACTIVE. This row is a risk note, not a separate check.)_ Native/transitive deps are the residual risk the test run cannot cover —
      the suite exercises the code, not the deployed container image.

## `functions/` dependency advisories — the bump was TRIED and declined

**STATUS 2026-10-03 — the last moderates are cleared by a `uuid` override,
not by v14.** After the 2026-09-07 pass, `npm audit` still reported 8 moderate
advisories in `functions/` and 10 at the root. Eight in each were one
advisory, GHSA-w5hq-g745-h8pq (`uuid` below 11.1.1: no bounds check when v3,
v5 or v6 write into a buffer the caller passes), reaching firebase-admin
through `gaxios`, `google-gax` and `teeny-request`. The root's other two were
vitest's `@vitest/mocker` (GHSA-82fw-gwwq-j7x9, fixed in 4.1.11). Measured
before choosing:

- firebase-admin 14.5.0, the newest, clears 6 of the 8 and leaves 2: the
  storage client it bundles still depends on `gaxios` 6, which asks for
  `uuid` ^9. The migration this section describes would not reach zero.
- Each of the three consumers calls `uuid.v4()` with no buffer, so the code
  the advisory names never ran here, and `uuid` 11 keeps `v4()` and its
  CommonJS build.

Both `package.json` files now carry `"overrides": { "uuid": "^11.1.1" }`, and
the root's vitest floor is ^4.1.11. Both audits report 0. Checked on the
change: the functions suite against the emulators (1,586 tests, none
skipped), the full root suite, and the whole capture seed chain against the
emulators, which drives the root's firebase-admin. Remove the override once
`npm ls uuid` in `functions/` shows firebase-admin's own tree asking for
11.1.1 or later.

npm 10.9.7 crashes resolving vitest 4.1.11's optional peers in the root tree
("Cannot read properties of null (reading 'edgesOut')"). The root lockfile was
regenerated with npm 11 (`npx npm@11 install --package-lock-only`), changing
only the vitest family and `uuid`, and npm 10's `npm ci` installs it cleanly.
A later bump that hits the same crash can take the same route.

**STATUS 2026-09-07 — high/critical hold superseded by a fresh measurement.**
Compatible transitive updates (including grpc-js, protobufjs, websocket-driver,
form-data and fast-xml-builder) now clear the high and critical advisories
without changing firebase-admin's major version or its namespaced API. The
security audit updates the lockfile and makes the Functions CI audit fail on
high/critical advisories. The old counts and "no in-range fix" conclusion below
are historical, not permission to skip a fresh audit. The Admin SDK v14 migration
warning still applies. See `docs/agents/security-audit-2026-09-07.md` for this
pass's measured dependency state and residual limits.

`npm audit --omit=dev` in `functions/` reports 18 (1 low, 12 moderate, 4 high,
1 critical). The obvious move — bump `firebase-admin`, the only DIRECT
dependency implicated — was attempted on 2026-08-02, measured, and reverted.
Recorded here so nobody re-runs the investigation to reach the same answer.

**There is no in-range fix.** `13.10.0` is already the newest 13.x, so `^13`
cannot be updated into a clean tree. The only path is the 14.x major.

**14.2.0 helps, but not with the one that matters.** Measured, not assumed:

|          | before | after 14.2.0     |
| -------- | ------ | ---------------- |
| total    | 18     | 14               |
| critical | 1      | **1 — survives** |

It clears `firebase-admin` itself plus `@google-cloud/firestore`,
`@grpc/grpc-js` and `google-gax`. The four survivors are all transitive under
`firebase-admin@14.2.0`, the newest that exists, so they are upstream's to fix
and no bump here reaches them.

**The cost is a migration, not a version bump.** v14 removes the ENTIRE
namespaced API: `admin.firestore`, `admin.auth`, `admin.messaging`,
`admin.storage`, `admin.credential` and `admin.apps` are all `undefined`.
`index.js` + `lib/` use `admin.firestore` **115 times**, and 13 test files use
`admin.apps`. Shipped naively it throws at `index.js:27` — module load, every
function, backend down. The functions suite caught it on the first run.

**The critical advisory is not reachable.** `websocket-driver` hangs off
`@firebase/database` (Realtime Database) via `faye-websocket`. Nothing in
`functions/` uses RTDB — checked, no `admin.database()` / `getDatabase` call
sites. It is present in the dependency tree and absent from every execution
path.

**v14 requires `node >= 22`** (13.x wanted `>= 18`), so this only became
possible at all with the runtime bump above. Worth knowing if the order ever
matters again.

- [ ] Revisit when upstream clears the transitives, or if the
      namespaced → modular migration becomes wanted for its own reasons
      (`getFirestore()`, `Timestamp`, `FieldValue`, `getAuth()`,
      `getMessaging()`). It is largely mechanical and the 1156-test functions
      suite is a real safety net — but it is a single-purpose PR, not an
      advisory fix, and ~130 sites of churn to clear 4 of 18 is a bad trade on
      its own.

## Client `firebase` stays on 12.14 — the minor costs 62 kB gzip

Measured 2026-09-14 against dependabot #2085, which proposes
`firebase` ^12.14.0 -> ^12.19.0. **Do not merge it, and do not run
`check-dist-size.mjs --update` to make the gate green** — the gate is
right.

The growth is a step, not a drift, and it lands entirely on one release:

| `firebase` | `firebase-db` raw | gzip         |
| ---------- | ----------------- | ------------ |
| 12.14.0    | 392.6 kB          | **120.9 kB** |
| 12.15.0    | 610.3 kB          | **182.9 kB** |
| 12.17.0    | 583.6 kB          | 172.8 kB     |
| 12.19.0    | 584.7 kB          | 173.1 kB     |

That is **+62 kB gzip on the chunk every signed-in user downloads**, and
it is new code rather than chunk redistribution: the whole-`dist` total
moves by the same ~205 kB raw (5658.0 -> 5862.7 kB), so the manual-chunk
boundary is not the cause. The tell for WHAT arrived is the symbol count
— `Pipeline` goes from 2 occurrences to 26 across 12.14 -> 12.15, i.e.
Firestore's Pipelines API entering the `firebase/firestore` entry and
not tree-shaking out. Tropos uses none of it.

`npm audit --omit=dev` reports **0 vulnerabilities** on 12.14, so nothing
is being traded for the saving.

Revisit when either a later release tree-shakes Pipelines back out (re-run
the bisect above — it is four installs and four builds), or a Firestore
fix we actually need lands in 12.15+. Deliberately NOT pinned to
`~12.14`: that would refuse the minors carrying real fixes too.

**The size gate DOES block a Dependabot minor — this paragraph said it
did not, and everything it concluded followed from that.** Corrected
2026-09-18. `unit` is a required status check on main. Measured from the
API rather than the settings page: a squash-merge attempted while the
checks were still running was refused with `405 Repository rule
violations found / Required status check "unit" is queued.`

`check-dist-size` is the last step of `unit`, so a bundle regression
fails the required check and the merge is refused. GitHub's auto-merge
waits on every required check, not only the ones
`dependabot-auto-merge.yml` names in its own gating — so a `firebase`
minor carrying the +62 kB cannot land silently. Nothing needs excluding
from auto-merge, and no one needs to re-check `firebase` in
`package.json` after a Dependabot merge.

The shape of the error is worth keeping. Every claim was reasonable from
inside the repo — `ci.yml`'s header said `unit` "does not block
auto-merge", and two operator checklists in `docs/agents/` carried "mark
CI / unit a required status check" as outstanding. All four agreed,
which reads as corroboration and was only repetition: three of them cite
the fourth. None could see the setting, and nothing records when it was
turned on, so it may well have been in force the whole time. A repo
cannot observe its own branch protection. Treat every claim of that
shape as dated hearsay and re-verify it the same way — attempt a merge
on a PR whose checks have not finished, and read the refusal.

What IS observable is which steps sit inside the required job, and
`src/lib/__tests__/requiredCheckComposition.test.ts` pins that — move
the ratchet, the suite or lint out of `unit` and the gate is gone with
nothing else to say so. It deliberately does not pin the ruleset, which
no test here can read.

## The client SDK's `@grpc/grpc-js` is overridden to 1.14.5

Root `package.json` carries one `overrides` entry. `@firebase/firestore`
pins `@grpc/grpc-js` to `~1.9.0`, and no 1.9.x release fixes
GHSA-m9gg-hp2v-232j or GHSA-f596-whhp-79r4 (both fixed in 1.14.5). When
they were published, the `audit` job went red on every branch. grpc-js
runs only in the SDK's Node build, which here means the rules tests; the
web bundle talks to Firestore over WebChannel and ships none of it. The
override passed both rules suites and the functions suite.

- [ ] Remove the override once `@firebase/firestore` depends on a fixed
      grpc-js. Without it, `npm ls @grpc/grpc-js` shows what the SDK
      resolves.

## Race-day completion predicate (PR #1775)

Affects: `functions/lib/raceDayCompletion.js`, new `functions/lib/raceTemplateIds.js` — both reached from `dailyRaceReconciliationSweep` and `onRunCreated`. Merged 2026-07-26 from a web session that cannot view the deployed source.

**This is the highest-value deploy check in the backlog**, because the bug it fixes was silent and total: `isStrictRaceRun` compared `savedRun.actualTemplateId` against the literal `"race"`, which no document ever carries (RunSummary writes the template id, and the race ids are `5k_race` … `marathon_race`). The predicate was therefore **always false** — every completed race read as a no-show, and the post-race recovery entry never fired for anyone. Its own golden fixtures hid it by using `"race"` on the accept path and real ids on the rejects, so the rejections were honest and the acceptance was fiction. Fixing the predicate broke 14 tests, all on the accept path — the proof the whole server race path had been verified against a value production never writes.

- [x] _(Proven 2026-10-17: Deploy production run 39063239262 (0b6e7b98, 2026-10-17), functions/deploy job 117489508070: scripts/verify-deployed-functions-source.py byte-compares the deployed zip with the uploaded source and logged 'Verified deployed source: dailyRaceReconciliationSweep, version 202' and 'onRunCreated, version 262'. onRunCreated's comparison includes lib/raceDayCompletion.js, which requires ./raceTemplateIds at line 43, and lib/raceTemplateIds.js lists marathon_race. Caveat: in the script's targets dict, the key dailyRaceReconciliationSweep appears twice, so its second entry (index.js, raceReconciliation.js, runModeResolution.js, dateUtils.js) replaces the first, which listed raceDayCompletion.js. raceTemplateIds.js is not compared for any function. One deploy uploads one source archive, so this is not a real risk, but it is worth a one-line fix (merge the two entries).)_ **Deployed-source spot-check (do this first).** In the Console (`console.cloud.google.com/functions/details/us-central1/dailyRaceReconciliationSweep/source`, then `…/onRunCreated/source`), confirm the bundle contains `require("./raceTemplateIds")` and the string `marathon_race`. This is a `.js` change so the bundle-hash dedup should not bite, but green CI is still not proof — re-run Deploy production (`deploy-production.yml`) via `workflow_dispatch` if absent.
- [x] _(Proven 2026-10-17: Same evidence as line 1208. The marathon-with-lifting journey saves an app-shaped templated race run on race day, runs onRunCreated's real recovery-entry step and asserts recovery follows. The journeys job is green on main (run 39073527575).)_ **A completed race now clears the no-show.** Log a race-templated run on a race-prep user's race date at ≥95% of planned distance. `onRunCreated` logs should include `recovery-entry written for {uid}`, and `programState.runPlan.phase` should flip to `"recovery"` with the race-day runDay id appended to `completedRaces[]`. Pre-fix this never happened for any user.
- [x] **Past races are not retroactively repaired — and there is a 14-day point of no return.** Verified mechanism, not a guess: `_needsRaceNoShowEvaluation` bails on `raceDayRunDay.status !== "planned"`, so once a slot is `race_no_show` the sweep never re-evaluates it. The predicate fix therefore does NOT self-heal past races. Two windows:
  - **Within 14 days of the race** the state is recoverable by the user: PR-D locked `race_no_show` as a soft-terminal status (`LEGAL_TRANSITIONS.race_no_show: ["planned"]`), surfaced as the **Restore** action on the locked day in `DayActionSheet`. Nothing automatic clears it — the lock deliberately made recovery a user action.
  - **Past 14 days** the sweep's L4 auto-exit (`NO_SHOW_EXIT_GRACE_DAYS = 14`) returns the user to `runMode: "freeform"` and nulls `raceGoal` on both the profile and the runPlan. Restoring the runDay after that does NOT bring the race goal back — the user has to re-declare the race. So any user whose race passed >14 days before the fix deployed has silently lost their race goal.

  Decide whether to backfill. With one pre-launch user this is likely a manual repair rather than a migration, but it is a real user-visible residue of the original bug, not a deploy failure — don't read a clean sweep log as "nobody was affected".

  Closed 2026-12-19, no backfill (Compat1, owner 19 December 2026: until the first App Store release the code keeps nothing for old accounts or for data saved before a change). About three people use Tropos; anyone whose race goal was dropped declares the race again.

## Race started outside the plan — the second half of the same bug

Affects: `functions/lib/raceDayCompletion.js` (`isStrictRaceRun`), reached from `dailyRaceReconciliationSweep` and `onRunCreated`. Client counterpart shipped separately in `src/lib/scheduledRunCompletion.ts`.

PR #1775 (above) fixed `isStrictRaceRun` comparing `actualTemplateId` to the literal `"race"`. It did not fix the conjunct that comparison sat in: the predicate still required the tag AND the ≥95% distance. But `actualTemplateId` is only written when the run was launched from the scheduled slot — `freeformPlanMetadata` writes `null` — so **a user who taps Start Run on the start line saves their race untemplated**, which is ordinary race-morning behaviour rather than an edge case.

For those users the post-#1775 behaviour was the pre-#1775 behaviour: no recovery entry, a `race_no_show` written by the sweep, and at `NO_SHOW_EXIT_GRACE_DAYS = 14` the L4 auto-exit strips `raceGoal` entirely. The tag and the distance are two forms of the same evidence; requiring both meant requiring the one that is absent exactly when it matters. Distance now stands alone, and the tag still carries the zero-planned branch where there is nothing to measure.

- [x] _(Proven 2026-10-17: Deploy production run 39063239262 (0b6e7b98, 2026-10-17), functions/deploy job 117489508070: scripts/verify-deployed-functions-source.py byte-compares the deployed zip with the uploaded source and logged 'Verified deployed source: dailyRaceReconciliationSweep, version 202' and 'onRunCreated, version 262'. Current functions/lib/raceDayCompletion.js has `typeof savedRun.distance !== "number"` at line 137, ahead of the isRaceTemplateId call at line 145 inside the `plannedDistanceMeters <= 0` branch (line 138), and onRunCreated's byte comparison includes that file. The sweep reaches it through lib/raceReconciliation.js, which is byte-verified (same caveat as line 1461).)_ **Deployed-source spot-check (do this first).** Console → `dailyRaceReconciliationSweep/source` and `onRunCreated/source`: `isStrictRaceRun` should read `typeof savedRun.distance !== "number"` BEFORE any `isRaceTemplateId` call, and the `isRaceTemplateId` call should sit inside the `plannedDistanceMeters <= 0` branch. `.js` change so the bundle-hash dedup shouldn't bite — verify anyway.
- [x] _(Proven 2026-10-17: Pinned in functions/**tests**/recoveryEntry.test.js 'DOES write for a full-distance race started outside the plan' and in raceDayCompletion.test.js 'accepts an UNTEMPLATED run that went the distance' (actualTemplateId: null). The sweep side is in dailyRaceReconciliationSweep.test.js '\_hasStrictRaceMatch returns TRUE for a full-distance run whatever template it carries'. The deployed source matches (run 39063239262).)_ **An untemplated race clears the no-show.** On a race-prep test account, log a run on the race date at ≥95% of the planned distance WITHOUT starting it from the scheduled slot. `onRunCreated` logs should include `recovery-entry written for {uid}`; `programState.runPlan.phase` flips to `"recovery"`. Pre-fix this never happened for a freeform start.
- [x] _(Proven 2026-10-17: Pinned in functions/**tests**/recoveryEntry.test.js 'does not write when the saved run is short of the ≥95% bar', raceDayCompletion.test.js 'still refuses an untemplated run that did NOT go the distance' and 'rejects below 95%' (9000/10000), and dailyRaceReconciliationSweep.test.js 'returns false for an untemplated run that is short of the bar'.)_ **The distance bar is still live.** Same account, a run at ~90% of planned on race date must NOT enter recovery and must still read as a no-show — the fix removed the tag gate, not the ≥95% one.
- [x] **Same backfill question as #1775, now wider.** That row's 14-day point of no return applies to this population too, and it is the larger one: pre-fix, only races launched from the slot were ever recognised. Any user whose race passed >14 days before this deploys has silently lost their race goal and must re-declare it. A clean sweep log is not evidence nobody was affected. Closed 2026-12-19, no backfill, as the row above (Compat1).

## PR-L bugfix verification (PR #815)

Affects: `functions/index.js`, `src/pages/RunSummary.tsx`. Eight verified bugs in the PR-L arc fixed; the production-impact ones below need post-deploy spot-checks because the bugs were silently-broken-not-loud.

- [x] _(Proven 2026-10-17: src/lib/runCompletion.ts runDocument writes `date: localDateString(startedAt)` (line 93). It is pinned by src/lib/**tests**/runCompletion.test.ts 'files the run under the day it started, not the day it was saved' and 'dates a run with no trace by when it was saved'. All three server run queries (index.js lines 3150, 3505, 7026) read `date`.)_ Real race-templated saved run on race date has the new top-level `date: "YYYY-MM-DD"` field — confirm via Firestore console
- [x] _(Proven 2026-10-18: `functions/__tests__/integration/dailyRaceReconciliation.test.js` 'L1 leaves a race the runner finished: the app's saved run on race day clears it', on the Firestore emulator. A race_prep user is 10 days past a 10K, with a run carrying `runDocument`'s fields: date = race date, 9,960 m, actualTemplateId null. The sweep's own `date == raceDate` query finds it, so noShowWritten is false and the race-day runDay stays 'planned'. Querying `createdAt` instead turns the test red.)_ `dailyRaceReconciliationSweep` logs no longer report false `race_no_show` for users who completed their race
- [x] _(Proven 2026-10-18: `functions/__tests__/integration/weeklyFellBehindCheck.test.js`, on the Firestore emulator. A race_prep user with weeklyRunDaysTarget 3 and three runs carrying `runDocument`'s fields in the prior Mon..Sun gets no pendingFellBehindPrompt ('finds the week's three saved runs and sets no prompt'). With no runs, the prompt is set at 0 of 3. Runs on the Sunday before and the Monday after are not counted. Pointing the query at a field saved runs lack turns the first and third tests red.)_ `weeklyFellBehindCheck` Monday log line shows realistic `set=N` count (pre-fix it would have been every-active-user every Monday because the runs query returned 0 docs)
- [x] _(Proven 2026-10-17: Same evidence as line 1208: the marathon-with-lifting journey (green in run 39073527575) runs the real recovery-entry step on an app-shaped race-day run and sees runPlan.phase 'recovery'. functions/**tests**/recoveryEntry.test.js 'writes recovery + completedRaces when all gates pass (10K)' pins it too.)_ Recovery-entry path writes `phase: 'recovery'` on the first race-templated save after race date — check `programState/current` doc for the affected user
- [x] _(Proven 2026-10-17: On the emulator, functions/**tests**/integration/dailyRaceReconciliation.test.js 'L3 recovery-exit: materializes…' reads the persisted programState and asserts runPlan.phase and recoveryEndDate toBeNull, which fails if the fields are omitted. The unit tests in dailyRaceReconciliationSweep.test.js (lines 401-402) pin the payload too.)_ L3 clear writes `phase: null` and `recoveryEndDate: null` (not omitted) — the user actually exits recovery
- [ ] On a BST day, `weeklyPerformanceRollup` and `dailyPerformanceRefresh` log timestamps confirm the timezone fix landed (23:15 UTC and 02:10 UTC respectively — was 22:15 / 01:10 pre-fix due to Europe/London)
- [x] _(Proven 2026-10-17: functions/index.js uses `participantSnap.exists` as a property (lines 3995, 4172). On the emulator, functions/**tests**/integration/challengeActivityWindow.integration.test.js 'credits the challenge whose window contains the workout's date' runs onWorkoutCreated.run and asserts the participant's value goes to 1. onWorkoutCreated's deployed source is byte-verified (run 39063239262).)_ On a real workout save, `onWorkoutCreated` logs include challenge-progress increments (pre-fix this silently TypeErrored on `participantSnap.exists()` and was swallowed)

## Public profile uid binding (PR #818) — AUTOMATED 2026-08-02

Affects: `firestore.rules` (the `users/{uid}/public/{doc}` block).

This was listed as a manual "from the client SDK, attempt…" check. It is a
rules test, and the Firestore emulator runs in the agent sandbox — so it is
now eight of them in `firestore.profile.rules.test.ts`, run by
`npm run test:rules`.

The gap was real, not theoretical: the rule carries a detailed comment about
the impersonation it prevents, and **nothing executed it**. The only tests
touching `public/profile` asserted that a badgeSummary write SUCCEEDS. A
security rule no test exercises is a comment.

Mutation-checked — deleting the uid identity gate from `firestore.rules`
fails the new test.

- [x] Body `uid` naming another user is refused; owner's own uid and
      field-absent both accepted (the paired positives keep the rejection
      from passing for the wrong reason).
- [x] Another user writing your public profile is refused outright.
- [x] The other two value gates on the same document, previously untested:
      `trainingForSpaceId` closed vocabulary, and `hasOnly` so the
      cross-user-readable projection cannot silently grow a field.

## Subscription expiresAt client-side guard (PR #818) — CLOSED 2026-08-02

The row asked for a real client roundtrip "because `Date.parse` of the stored
string is locale-sensitive". **It is not, for the only format ever written.**
`Date.parse` is implementation-defined for arbitrary strings, but ECMA-262
mandates deterministic parsing of ISO 8601 — and the sole writer of this field
is `functions/applePurchase.js`, which stores `expiresAt.toISOString()`. A
UTC-designated ISO string denotes one absolute instant regardless of the
reader's zone.

Two tests in `subscription.test.ts` now pin the contract instead: the format
the server writes, and the verdict's independence from the reader's timezone
(checked across a full day of offset either side of UTC). If a future writer
stores something non-ISO, the format test fails and the concern becomes real
again.

Third instance this session of a runbook hazard that did not survive contact
with the code — see the `askGeminiText` prune and the
`STORAGE_XSERVICE_APPROVED` dispatch note. The pattern is worth naming: a
plausible-sounding risk gets written into the backlog, nobody checks it
against the thing that would have to exhibit it, and it keeps work manual for
months.

## Offline + share queue uid scoping (PR #820)

Affects: `src/lib/offlineQueue.ts`, `src/lib/shareComposer.ts`.

- [x] Two-account device test — automated end-to-end by
      `e2e/offlineQueueIsolation.auth.spec.ts` against the real emulator rig:
      A logs while offline (queue entry tagged `uid: <A>`), signs out while
      still offline via the app's own Sign Out (queue survives), B signs in
      on the same context, B's flush pass leaves A's entry queued and
      `users/A/logs` empty, then A returns and the flush lands the exact
      queued docId with `_offlineCreatedAt` (flush-only provenance) and
      empties the queue. Two findings recorded in the spec header: (1) no
      WORKOUT surface routes through the offline queue — programme completion
      is a `writeBatch` (offline it rides the Firestore SDK's own
      pending-mutation queue + session draft) and `useWorkouts.saveWorkout`
      is a pinned orphan — so the vehicle is the Food page's daily-log write
      (`saveLog` → `safeMerge`), the one queue-routed UI journey; the
      uid-isolation contract is collection-agnostic. (2) "Offline" is driven
      by overriding `navigator.onLine` — the app's own gate on both enqueue
      and flush — because Playwright's `context.setOffline` permanently
      wedges the Firestore SDK's WebChannel WRITE stream in the emulator rig
      (Listen recovers, Write never re-establishes). Real airplane-mode
      remains a device check, but the queue contract itself is pinned here.
- [x] Same flow for the share composer queue (`tropos.share.queue`) —
      drain-side automated in the same spec: pending shares seeded for BOTH
      accounts (the exact `PendingShare` shape `enqueueShare` writes), B's
      drain posts B's share while keeping A's queued with zero A-authored
      `activities` docs, A's return posts A's share and empties the queue.
      The ENQUEUE half is driven for real too, via the run-save journey
      (RunSummary hydrates from router state — no GPS rig needed): still
      offline, A saves a synthetic run, answers the finish screen's
      one-time share question, and the pre-gated offline branch queues
      the post, with the finish screen's "Will share … when you're back
      online" line asserted. That path only became reachable with the #1887 fix (same
      PR): every `enqueueShare` site used to sit behind an awaited
      Firestore write that parks offline (never rejects) — the saves are
      now pre-gated on `navigator.onLine` and proceed on the durable
      IndexedDB commit, which also un-hangs offline run/workout saving
      itself. Residue: a real-device airplane-mode pass of the run-save
      journey, plus one behavior the spec deliberately tolerates — each
      offline remount of /food re-queues the same date-keyed daily-log
      merge write (duplicates converge on one doc; queue counts inflate
      until flush).
- [x] Legacy pre-deploy items dropped on first read — covered by
      `offlineQueue.test.ts` ("drops legacy items missing a uid field"), which
      seeds one untagged and one tagged entry and asserts the untagged one is
      filtered out of both the global and per-uid counts. This was never a
      device check; the migration is a pure filter in `getQueue`.
- [x] Release-note line — PAID. `CHANGELOG.md` `[Unreleased]` now carries
      "Offline changes queued by an older version are discarded when you
      update" with the sync-before-updating guidance; fold it into the next
      versioned entry (and the App Store "What's New") at release time. The
      behaviour itself is intended and pinned by `offlineQueue.test.ts`
      ("drops legacy items missing a uid field").

## RevenueCat server side — webhook and sync-on-purchase (IAP slice 3 backend)

Affects: `functions/revenueCat.js` (`revenueCatWebhook`,
`syncRevenueCatEntitlement`), `functions/lib/revenueCatEntitlement.js`. The
client half shipped in #1454 and called a webhook and a callable that did
not exist. It stays a no-op until the RevenueCat key is set, so nobody was
charged against the missing server.

**Merge only after both secrets exist.** A deploy that binds an
unprovisioned secret fails, and it fails the whole functions deploy, not
just these two:

```bash
firebase functions:secrets:set REVENUECAT_WEBHOOK_AUTH
firebase functions:secrets:set REVENUECAT_REST_KEY
```

How it decides: every webhook event and every sync re-reads the subscriber
from RevenueCat's REST API (`GET /v1/subscribers/{uid}`) and writes what it
says; the event body grants nothing. An older snapshot never overwrites a
newer one (`revenueCat.syncedAtMs`). A lapsed entitlement takes away only
Pro that RevenueCat granted: Pro from Stripe, the legacy Apple path, a
lifetime purchase or a hand grant is left alone. Billing grace keeps Pro
until the grace period ends.

**Sandbox purchases grant Pro only to the uids in `REVENUECAT_SANDBOX_UIDS`**
(the owner's account and App Review's demo login). A sandbox purchase
(TestFlight, StoreKit testing) costs nothing, and anyone with a test build
can attach one to any App User ID, so the legacy Apple path refuses them in
production and this one lists who may use them. For anyone else a sandbox
purchase counts as no entitlement: it grants nothing, it takes away only Pro
that RevenueCat granted (as a lapse does), and the function logs
`revenueCat.sandbox_refused` with the uid. An unset or empty list grants
sandbox Pro to nobody. Production purchases are unaffected.

- [x] **Secrets provisioned, then merge.** Both stored and #2496 merged,
      2026-09-29.
- [x] **The functions can read both secrets.** The first deploy failed on
      the accessor grant (see the Cloud Functions deploy gotchas). Tick this
      when a Deploy production run on or after #2496 logs a successful
      create operation for both `revenueCatWebhook` and
      `syncRevenueCatEntitlement`. Done 2026-09-30, once the owner granted
      the role on `REVENUECAT_WEBHOOK_AUTH`: run 36695765626 (the #2539
      merge) created both.
- [x] **Webhook answers.** RevenueCat → Integrations → the webhook → Send
      test event returns 200. It did on 2026-09-30.
- [ ] **`REVENUECAT_SANDBOX_UIDS` set on both functions**: your uid and App
      Review's demo account uid, comma-separated. It is a plain setting,
      set the way `ADMIN_UIDS` is: a repository variable on GitHub, which
      the functions deploy writes into `functions/.env`, then a Deploy
      production run. **App Review's demo uid must be on it before
      submission**, or the reviewer's test purchase will not unlock Pro.
      Confirm it in the Cloud console. Steps:
      `docs/iap/revenuecat-setup.md` Part C.
- [x] **Webhook configured** in RevenueCat → Integrations → Webhooks: URL
      `https://us-central1-adaptive-fitness-af8bb.cloudfunctions.net/revenueCatWebhook`,
      Authorization header = the secret, bare or as `Bearer <secret>`. The
      dashboard's test event gets a 200. Configured for both production
      and sandbox, all apps and all events; 200 on 2026-09-30.
- [x] **Deploy verification.** The functions deploy log reports a
      successful create operation for both functions. Run 36695765626.
- [ ] **Sandbox purchase on a listed account.** `users/{uid}` shows
      `subscriptionTier: "pro"`, `subscriptionSource: "ios_iap"`, a future
      `subscriptionExpiresAt` and a `revenueCat` map, and an AI scan works
      as soon as the purchase sheet closes.
- [ ] **Sandbox purchase on an account not on the list.** The purchase
      sheet completes but the user stays free: `revenueCat.entitlementActive`
      is `false`, and the function log has `revenueCat.sandbox_refused` with
      that uid.
- [ ] **Sandbox expiry.** On the listed account, let the sandbox
      subscription lapse (a sandbox month is a few minutes): the user reads
      as free again.
- [ ] **Not built, decide later.** Account deletion leaves the RevenueCat
      subscriber record (purchase history keyed by the uid) in place, and a
      RevenueCat promotional grant does not grant Pro. Comps are written in
      Firestore directly.

## A website subscription's warning before deletion (security audit, 2026-11-18)

Affects: Settings → Account → Delete account (`AccountSection.tsx`). An
account with a Pro subscription bought on the website now sees "Cancel
your website subscription first" before the deletion, because deleting
the account does not cancel it. Only a real website purchase shows it.

- [ ] **The warning shows.** On an account that bought Pro on the website
      (a sandbox purchase on an allow-listed uid will do), tap Delete
      account. Passing: the warning shows, not the deletion's own dialog.
- [ ] **Manage subscription opens the right page,** on the web and on the iPhone:
      RevenueCat's billing page for that subscription, where it can be
      cancelled. Then Delete anyway leads to the usual deletion. A website
      subscription already cancelled, or a lifetime purchase, shows no warning.
- [ ] **The deletion still cancels nothing on the website.** Until the
      server cancels a website subscription itself (audit O3: it needs a
      RevenueCat secret key for its API v2), check after a test deletion
      that RevenueCat shows the subscription as the person left it.

## Purchases on iPad, iPhone-only, the paywall's prices (2026-10-04)

Affects: `src/lib/purchaseProvider.ts` (`isNativeIOS` reads the native
shell, not the user agent), `ios/App/App.xcodeproj/project.pbxproj`
(`TARGETED_DEVICE_FAMILY = 1`), `ios/App/App/Info.plist` (no iPad
orientation list), `src/lib/proPlans.ts`, `src/hooks/useProPlanPrices.ts`,
`src/pages/Upgrade.tsx`, `src/components/ProModal.tsx`,
`src/lib/proKeyFacts.ts`, `src/components/paywall/`.

Unit tests pin the routing with an iPad's desktop user agent, every price
line, and the currency arithmetic against a simulated storefront. What no
test reaches is a real iPad, a real storefront and App Store Connect.

- [ ] **An iPad running the TestFlight build.** It opens as an iPhone app.
      The paywall shows "Already purchased? Restore" and "Manage or cancel
      in your Apple Account subscriptions"; Start opens Apple's purchase
      sheet, never Stripe; once subscribed, Manage subscription (Settings →
      Subscription) opens Apple's subscriptions page.
- [ ] **A storefront not in pounds** (a US sandbox account). The offer's
      lead line, the plan cards, what the year comes to a month, the "Save
      N%" on the yearly card, the CTA, the line under it and every figure
      in the key facts are in dollars, and nothing on either beat or in
      ProModal shows £ or speaks of the UK's 14 days. The monthly figure has the same symbol as Apple's price
      ("$3.33" under "$39.99", not "US$3.33": the owner's phone, 31 December
      2026). The prices match Apple's purchase sheet. TestFlight can show
      dollars to a UK account too, which RevenueCat calls a known quirk of
      Apple's test environments, so read the pounds with a UK sandbox
      account (launch list, 17).
- [ ] **The trial copy against Apple's sheet.** Apple grants the
      introductory offer per Apple Account, so the paywall now also asks
      RevenueCat's intro-eligibility check (`useStoreTrialEligibility`,
      2026-10-17) and drops the trial copy when Apple says no; when
      RevenueCat can't tell, the account's `hasUsedTrial` decides. On a
      sandbox account that has already used the intro offer, the Pro page,
      the Pro sheet and Home's strip show the price, not "7 days free";
      on a fresh one they show the trial. Both agree with Apple's sheet.
- [ ] **App Store Connect after the first iPhone-only upload**: the build
      lists iPhone only, and the version page asks for iPhone screenshots
      only. Nothing has been released with iPad support, which is the only
      time dropping it is allowed.

## Apple subscription uniqueness binding (PR #822)

Affects: `functions/applePurchase.js`, new `appleSubscriptions/{originalTransactionId}` collection.

STATUS 2026-11-01: `applePurchase.js`, `appleIAP.js` and the three
functions they served (`restoreApplePurchases`, `verifyApplePurchase`,
`appleIAPWebhook`) are deleted; purchases go through RevenueCat. The rows
below are history. The checks that replace them are under "Security review
fixes" at the end of this file.

- [x] _(No longer applies, 2026-10-17: #2434 (0130e705, 2026-09-19) removed the client's direct StoreKit path (purchaseWithAppleIAP, cordova-plugin-purchase), and iOS purchases now go through RevenueCat. Nothing in src/ calls verifyApplePurchase or restoreApplePurchases, so a real purchase no longer creates appleSubscriptions docs. The server binding is still pinned by functions/**tests**/applePurchase.test.js 'claims the lookup doc on a brand-new transaction id'. ADR-0006 retires these functions at slice 8.)_ First real iOS purchase post-deploy — confirm a new `appleSubscriptions/<originalTransactionId>` doc is created with `uid` matching the purchaser, plus `productId` and `expiresAt`.
- [x] _(No longer applies, 2026-10-17: Restore now calls RevenueCat (purchaseProvider.ts restorePurchases → rcRestore), not restoreApplePurchases (removed from the client in #2434 / 0130e705). Same-uid renewal on the legacy callable is pinned by applePurchase.test.js 'accepts when the transaction id is already bound to the SAME uid (legit renewal)'.)_ Restore-purchase flow on the same Apple ID under the same Tropos account — confirm the lookup doc updates in-place (timestamp changes, uid stays).
- [x] _(Proven 2026-10-17: functions/**tests**/applePurchase.test.js 'rejects when the transaction id is already bound to a different uid' asserts the call rejects with /different account/ (line 656). The callable is still deployed (restoreApplePurchases updated in run 39063239262) but has no client caller.)_ Negative test: attempt to call `restoreApplePurchases` from a second test account using the first user's `originalTransactionId` (intercept via debug). Expect the function to throw `"different account"` and no user-doc write to land.

## Stripe webhook transactional dedup (PR #822)

Affects: `functions/index.js` `stripeWebhook` handler, `stripeEvents/{event.id}` doc shape.

- [x] _(Proven 2026-10-18: `functions/__tests__/stripeWebhookDedup.test.js` 'claims the event, processes it, and records both claimedAt and processedAt' and 'skips a second delivery of the same event id, writing nothing'. They drive the real handler with a payload signed by the Stripe SDK's test helper, on the in-memory Firestore. No real delivery will come while Stripe is dormant (#2866).)_ Post-deploy, on the next real Stripe webhook delivery, confirm the `stripeEvents/<event.id>` doc has a `claimedAt` field (new) AND a `processedAt` field (existing). Pre-fix only `processedAt` was set.
- [x] _(Proven 2026-10-18: `functions/__tests__/stripeWebhookDedup.test.js` 'releases the claim when processing fails, so Stripe's retry is processed'. The user read fails after the claim and the handler answers 500. `stripeEvents/{id}` is set, then deleted, and the same id redelivered is processed.)_ If a webhook handler crashes mid-process (force via stripe-cli test event), confirm the `stripeEvents/<event.id>` doc is DELETED so Stripe's retry can re-attempt. Pre-fix the partial claim would persist and the retry would silently skip.
- [x] **The endpoint sends `invoice.paid`.** The activation report's first
      paid period from Stripe is read from `invoice.paid` (and a paid
      Checkout session), and a Stripe endpoint receives only the events it
      is subscribed to. When Stripe is woken (#2866), in the Stripe
      dashboard → Developers → Webhooks → the production endpoint, confirm
      `invoice.paid` is among its events alongside
      `checkout.session.completed` and the `customer.subscription.*`
      events. Passing: a live renewal's event shows on the endpoint's log
      with a 200, and that account's `activationBillingFirsts.paid` is set.
      A measurement that fails to save is logged
      (`activationBilling.record_failed`) and never answers Stripe 500.
      Superseded: Stripe Checkout will not be woken. The website sells through
      RevenueCat Billing (owner, 13 November 2026), and `stripeWebhook` is
      retired once that works (the rows under "The website sells through
      RevenueCat Billing on Stripe"). (Triage for launch-list.md, 2026-11-29.)

## Blocking is now server-enforced (kudos + comments)

Affects: `functions/index.js` (`toggleKudosCallable`, `addCommentCallable`),
new `functions/lib/blockGuard.js`. Deploys via `deploy-functions.yml`.

Blocking was CLIENT-side suppression only — `blocks/{blocker}/users/{target}`
was written and read by the client and nothing in `functions/` or
`firestore.rules` consulted it. A blocked user could still kudos and comment;
the callable wrote the counter, sub-doc AND notification, and the recipient's
app then hid the feed row while the tray row and push had already landed. The
guard refuses in BOTH directions and fails CLOSED on a read error.

- [x] _(Proven 2026-10-17: Deploy production run 39063239262 (2026-10-17, commit 0b6e7b98): 'Verify deployed function source' step logged 'Verified deployed source: toggleKudosCallable' and 'addCommentCallable'. That means deployed index.js is byte-identical to main's, and main's index.js:48 has require("./lib/blockGuard"). No functions/ diff from 0b6e7b98 to HEAD.)_ **Deployed-source spot-check (do first).** Console →
      `toggleKudosCallable` and `addCommentCallable` source contains
      `require("./lib/blockGuard")`.
- [x] _(Proven 2026-10-17: functions/**tests**/blockGuard.test.js: 'refuses when the OWNER blocked the actor', 'refuses when the ACTOR blocked the owner', 'kudos checks the block before any write', 'comments check the block before any write', 'is permission-denied, and does not confirm the block'. The deployed source matches main (run 39063239262).)_ **A blocked user is refused.** With two test accounts: A blocks B, then
      B kudos A's activity. Expect `permission-denied` client-side, NO kudos
      counter change, and NO tray row for A. Repeat for a comment.
- [ ] **Ordinary interaction is unaffected.** Two accounts with no block
      between them: kudos and comment still work. This is the regression to
      watch — a guard that refused everything would look identical in the logs
      to one that works.
- [x] _(Proven 2026-10-17: functions/lib/socialFanout.js createNotification calls blockGuard.isBlockedBetween before any write. functions/**tests**/socialFanout.test.js 'createNotification — block backstop': 'skips a notification to someone who blocked the sender', 'skips when the SENDER blocked the recipient', 'still delivers when there is no block'. toggleSpacePostLikeCallable notifies through socialFanout.createNotification (index.js ~6448). Deployed in run 39063239262.)_ **Every other surface is covered by a backstop inside
      `createNotification`** — space post likes/comments, follows and circle
      events all pass through it, so a blocked notification is skipped
      wherever it originates. The underlying write (the like itself) still
      lands for those surfaces; only the notification is suppressed. Spot-check
      one: with A blocking B, have B like A's space post — the like counts, A
      gets NO tray row and NO push.

## Deload offered on discipline-specific load (single-discipline weeks)

Affects: `functions/lib/perfScoring.js`, `functions/performanceEngine.js`,
`src/lib/performanceEngine.ts`. Deploys via `deploy-functions.yml`. New
persisted field `performance/{date}.deloadIndex`.

A week with only ONE discipline capped the composite PI at 68 (recomp) / 58
(lean bulk), and every deload trigger gates at 80+ — so a marathon peak-block
athlete could never be offered a deload, by construction. The deload question
is now asked against `deloadIndex`, which takes the load half from the
discipline actually trained when exactly one was. The DISPLAYED PI is
deliberately unchanged.

- [x] _(Proven 2026-10-17: Run 39063239262 uploaded one source archive (commit 0b6e7b98). Its log shows 'functions[weeklyPerformanceRollup] Successful update operation'. In that commit, deloadLoadScore is in functions/lib/perfScoring.js and priorDeloadIndex is in functions/performanceEngine.js. The verify script does not byte-check this one function, but every function deployed from the same upload.)_ **Deployed-source spot-check (do first).** Console →
      `weeklyPerformanceRollup` source contains `deloadLoadScore` and
      `priorDeloadIndex`.
- [x] _(Proven 2026-10-17: src/lib/**tests**/singleDisciplineWeek.test.ts 'changes nothing for a week that trained both, or neither' runs on the server perfScoring.js and the client copy. functions/**tests**/performanceEngine.test.js 'persists deloadIndex so next week can compare like with like' pins deloadIndex in perfDoc. Deployed (run 39063239262).)_ **New docs carry the field.** After the next rollup, a perf doc has
      `deloadIndex`. For a both-disciplines week it must EQUAL
      `performanceIndex`; only a single-discipline week may differ.
- [x] _(Proven 2026-10-18: src/lib/**tests**/deloadNagLoop.test.ts, 'deload trigger — a run-only athlete is told on the transition', on both engines: 26 run-only weeks at 3, 5 and 8% growth, each week's deloadIndex carried forward as the priors the way priorDeloadIndex reads them, are offered a deload once (week 5), while the deload index sits at 88-94 every week and the displayed PI at 62-65. A history of legacy docs is offered once, after the first new doc; a second block after an easy fortnight is offered once more; priors read in mixed units would offer it 25 weeks of 26. Removing the server's transition guard, or asking the client's question against the PI, fails it.)_ **No new nag.** The sustained trigger compares against the prior two
      weeks' `deloadIndex`, falling back to `performanceIndex` on legacy docs.
      Watch a single-discipline user for 2-3 weeks: a deload should be offered
      on the transition, NOT every week. (The #1955 nag-loop defect, on the
      other trigger, is the failure mode to watch for.)

## Adherence scored against the learned calorie target

Affects: `functions/performanceEngine.js`, new
`functions/lib/calorieTargetResolution.js`. Deploys via
`deploy-functions.yml`.

The adherence factor scored `profile.targetCalories`, which for a Pro user on
an engaged adaptive-TDEE target is not the number the app shows — the learned
value lives in `adaptiveCapState.lastApplied` and `targetCalories`
deliberately never moves (the estimator reads it as its own anchor). The step
cap is 150 kcal per 7-day window with no cumulative bound, so the two drift
apart indefinitely; a compliant Pro cutter four windows in scored 45.5 on the
calorie factor instead of 100. The server now resolves the target through the
same precedence the client uses.

- [x] _(Proven 2026-10-17: In commit 0b6e7b98, functions/performanceEngine.js has require("./lib/calorieTargetResolution"), pinned by performanceEngine.test.js 'resolves the scoring target from the profile and its effective tier'. Run 39063239262 logged a successful update for weeklyPerformanceRollup and dailyPerformanceRefresh from that one upload.)_ **Deployed-source spot-check (do first).** Console →
      `weeklyPerformanceRollup` and `dailyPerformanceRefresh` source contains
      `require("./lib/calorieTargetResolution")`. A `.js` change, so the
      bundle-hash dedup should not bite — verify anyway (CI-green is
      necessary-not-sufficient).
- [x] _(Proven 2026-10-17: src/lib/**tests**/adaptiveTargetMirror.cross.test.ts: 'a Pro user on the learned target is scored against it', 'rejects the epoch seed anchor, which means never applied', 'a compliant Pro cutter scored 64 against the stale target, 100 against the shown one'. The wiring is pinned in performanceEngine.test.js. Deployed.)_ **A Pro user on a learned target scores against it.** Spot-check a user
      whose `adaptiveCapState.lastAppliedAt` is real (not the epoch anchor)
      and whose `lastApplied` differs from `targetCalories` by >10%: after the
      next rollup their `adherenceScore` should reflect intake measured
      against `lastApplied`. Pre-fix, eating the displayed target read as a
      miss.
- [x] _(Proven 2026-10-17: adaptiveTargetMirror.cross.test.ts: 'a free user is scored against the formula target' (covers a lapsed Pro with a surviving capState), 'a manual override outranks a learned value', 'nothing changes for the users who were never on a learned target'.)_ **Free and manual-override users are unchanged.** The overwhelming
      majority. A free user (or one with `customCalorieTarget` set) must still
      score against `targetCalories` even when a stale `adaptiveCapState`
      survives on their profile from a lapsed Pro period.
- [ ] **Residue, not yet fixed:** `targetProtein` is still the stored
      bodyweight figure. It agrees with the adaptive split except when the
      learned target moves DOWN far enough to trigger the protein cap — a
      narrower case than the calorie gap, and left rather than half-mirroring
      the macro splitter into `functions/`.

## Partner-streak server persist (SOCIAL S3 Soc7, PR5a)

Affects: `functions/index.js` (`onWorkoutCreated` / `onRunCreated` now call `applyPartnerActivity`), new `functions/lib/partnerStreakEngine.js` + `functions/lib/partnerStreakPersist.js`. Deploys via `deploy-functions.yml`. The server is now the SOLE writer of `partnerBonds` streak state.

- [x] _(Proven 2026-10-17: Run 39063239262 logged 'Verified deployed source: onWorkoutCreated' and 'onRunCreated' (index.js byte-identical). main's index.js:57-59 requires ./lib/partnerStreakPersist, and lines 4574 and 4699 call applyPartnerActivity.)_ **Deployed-source spot-check (do first).** In the Console (`console.cloud.google.com/functions/details/us-central1/onWorkoutCreated/source` and `…/onRunCreated/source`), confirm the deployed bundle contains `applyPartnerActivity` and the `require("./lib/partnerStreakPersist")`. CI-green is necessary-not-sufficient (the dedup/bundle-hash gotcha) — though this is a `.js` change so dedup shouldn't bite, verify anyway.
- [x] _(Retired 2026-11-12: partner streaks went with Trim1 call 3(b), so there is no shared day to count. See "Partner streaks, retired".)_ **First real shared day counts.**
- [x] _(Proven 2026-10-17: functions/**tests**/partnerStreakPersist.test.js 'is idempotent on a same-day re-log (no second write)'. Deployed source verified (run 39063239262).)_ **Same-day re-log is a no-op write.** Log a SECOND workout as A on the same day; confirm the bond doc's `updateTime` does NOT change (the engine's MAX-idempotency + the changed-guard skip the write).
- [x] _(Proven 2026-10-18: `functions/__tests__/partnerStreakPersist.test.js` 'onRunCreated — an ineligible run does not count'. index.js's onRunCreated decides with `isVolumeEligibleRun(data)` and calls applyPartnerActivity once, inside the `if (isCountable)` block. Moving the call above the gate, or into its else branch, turns the test red.)_ **Ineligible run doesn't count.** Save an `isInvalid` / `savedAnyway` / sub-threshold run; confirm the bond's `lastActive` does NOT update (gated on the same eligibility predicate as challenges).
- [x] **Freeze ledger uses Monday weeks** — covered, by composition rather
      than by one test, which is why it did not look covered. Three links,
      each pinned: `engineMirror.test.ts` asserts Monday-anchoring against a
      LITERAL (`weekKey("2026-06-14") === "2026-06-08"`, Sunday → prior
      Monday), so a Sunday regression is loud; `streakEngine.test.ts` asserts
      the consumed freeze stores `weekKey`'s output; and
      `partnerStreakPersist.js` never references a week function at all — it
      passes `next.freezeWeek` straight through, so there is no site at which
      the Sunday `getWeekKey` could substitute itself.
      Worth noting the near-miss: `streakEngine.test.ts` computes its expected
      value by calling `weekKey`, so on its own it pins nothing about Monday.
      The literal pin in the mirror test is what makes the chain real.

## Social context arc — coach prompts + space engagement (2026-07-26, PRs #1776-#1793)

Affects: `functions/lib/coachPrompts.js` + `weeklyCoachPrompts` (scheduled Mon 06:00 UTC), `functions/lib/spacePostEngagement.js` + three callables (`toggleSpacePostLikeCallable`, `addSpacePostCommentCallable`, `deleteSpacePostCommentCallable`), firestore.rules (space likes/comments read blocks, public-profile `trainingForSpaceId` value gate). Eighteen PRs shipped in one day from a design-panel roadmap (Runna's context-over-graph model); client behaviour is test-pinned, but the server half needs the standard deploy proofs.

**STATUS 2026-09-27 — the weekly coach posts are retired (owner call: a
question every Monday read as low-effort engagement; a space carries its
members' posts). `weeklyCoachPrompts` and `lib/coachPrompts.js` are
deleted, and the deploy's `--force` prunes the function. The posts it
already wrote stay in Firestore; clients hide them (`isMemberFacing`), and
the like and comment callables still never notify their author. The two
coach rows below are superseded — replace them with:**

- [x] **The prune landed.** The first functions deploy after the
      retirement logs `Successful delete operation` for
      `weeklyCoachPrompts`, and no coach post dated after it exists.
      Confirmed from the deploy log: run 36310769458 deleted it at
      10:00 UTC on 2026-09-27. It was the only writer of coach posts, so
      none can be dated after that.
- [x] _(Proven 2026-10-18: My communities: `src/features/spaces/__tests__/useCommunitiesFeed.test.ts` "leaves out the old coach posts and keeps the members' posts" seeds a joined space with a tropos-coach post and a member's post on the Firestore fake, and only the member's post comes back. The Space page: `src/pages/__tests__/Space.test.tsx` "hides the retired coach posts and puts the pinned team note above the members". No Coach badge: `src/features/spaces/__tests__/SpacePostCard.test.tsx` "shows a member's post with no badge and no reply prompt" and "retired coach posts". All passed today.)_ **Old coach posts are gone from new builds.** Open a space that had
      them, and Feed → My communities: no "Tropos Coach" post, no Coach
      badge. An older build still shows them until it updates.
- [ ] **The reworked Space page on a device.** Join and Joined read on
      every cover photo and on a space without one; Leave asks first; an
      empty space's "Share your last session" opens the composer with that
      session attached.
- [x] _(Proven 2026-10-17: The coach half is obsolete (weeklyCoachPrompts deleted). For the spacePostEngagement half, run 39063239262 logged 'Verified deployed source: addSpacePostCommentCallable', which byte-checks lib/spacePostEngagement.js and index.js, and 'functions[toggleSpacePostLikeCallable] Successful update operation' from the same upload.)_ ~~**Deployed-source spot-check (do first).** Console → `weeklyCoachPrompts` source contains `require("./lib/coachPrompts")`; `toggleSpacePostLikeCallable` source contains `spacePostEngagement`.~~ Superseded; the `spacePostEngagement` half still applies.
- [x] _(No longer applies, 2026-10-17: weeklyCoachPrompts no longer exists on main (no match in functions/). The prune was confirmed in deploy run 36310769458 (2026-09-27), and the backlog's own [x] row records it.)_ ~~**First Monday firing (04:00-07:00 UTC window).**~~ Superseded: the job no longer exists.
- [ ] **Like round-trip on device.** Tap the hand on a space post → fills in the text colour + count bumps instantly; kill the app, reopen → state persisted (server txn landed). Re-tap → count returns. A second account liking YOUR post lands a `space_post_like` tray row with the same hand that deep-links to the space.
- [ ] **Comment round-trip on device.** Comment on another account's post → author gets the `space_post_comment` tray row → tapping it opens the space. Delete your own comment → count decrements. (A comment on a retired COACH post, reachable only from an older build, must still produce NO notification.)
- [x] _(Proven 2026-10-18: `src/pages/__tests__/Space.test.tsx`, "race identity (SOC-P2f)", with a goal whose eventSpaceId is london-marathon: "offers the switch on your race's space and on no other race" (none on Manchester) and "switching it on puts the race on your public profile, and off takes it away" (users/{uid}/public/profile.trainingForSpaceId set to london-marathon by a merge, then null). `src/pages/__tests__/UserProfile.test.tsx` "shows the race they chose to show on their profile, and none otherwise" hands that field to TrainingForChip, whose coral "Training for {race} · N wks", link to the space and self-heal after race day are pinned in `src/features/spaces/__tests__/TrainingForChip.test.tsx`. The rules' value gate is in `firestore.profile.rules.test.ts`, green on the emulator today.)_ **Race identity opt-in.** With a race goal set, the bound race space shows the "Show on your profile" toggle (and ONLY there — other race spaces must not). Toggle on → your profile shows "Training for {race} · N wks" in coral, linking to the space. Toggle off → chip gone. After race day passes, the chip must disappear ON ITS OWN (display gate) even if the toggle was left on.
- [x] _(Proven 2026-10-18: `src/features/spaces/__tests__/useCommunitiesFeed.test.ts`: "puts two spaces' posts in one stream, newest first", "with spaces joined and nothing posted, settles on an empty stream" and "refresh reads the stream again and shows what was posted since". `src/components/social/views/__tests__/FeedView.test.tsx`: "renders joined-space posts" (the space-name eyebrow links to the space), "with no space joined, the empty stream asks you to join one", "empty stream shows the honest join prompt, never a blank column" (the quiet line once spaces are joined) and "pull-to-refresh refreshes My communities while it is the source shown". `src/pages/__tests__/Social.feed.test.tsx` "pulling the page down reads the joined spaces' posts again" runs the real shell, FeedView and hook on the Firestore fake.)_ **Communities feed source.** Feed → source sheet → "My communities": joined-space posts newest-first under space-name eyebrows; empty states are the join prompt (no spaces) or the quiet-week line (spaces joined, nothing posted) — never a blank column. Pull-to-refresh refetches this stream while active.
- [x] _(Proven 2026-10-17: Run 39063239262 'firestore / deploy' passed 'Verify active Firestore Rules source' (scripts/verify_deployed_rules.py compares the live ruleset to firestore.rules). main's firestore.rules has match /likes/{likeUid} (l.1316), match /comments/{commentId} (l.1326) and the trainingForSpaceId value gate (l.590-599). No rules diff since.)_ **Rules deploys landed.** Firebase Console → Firestore Rules contains `match /likes/{likeUid}`, `match /comments/{commentId}` (both read-only), and the `trainingForSpaceId` value gate on the public profile. Three rules deploys shipped today — verify the LAST one is live.

## A removed post leaves every feed (`onActivityDeleted`, 2026-09-28)

Affects: `functions/index.js` (`onActivityDeleted`, new, and
`onActivityCreated`'s re-read after its fan-out),
`functions/lib/socialFanout.js` (`removeActivityFromFeeds`),
`firestore.indexes.json` (a collection-group index on `items.activityId`),
`src/lib/socialApi.ts` and `src/hooks/useSocialFeed.ts`.

Undo on the finish screen (Soc11) and deleting a shared session removed
only `activities/{id}`. The copies in `feeds/{uid}/items` stayed, and since
the activities read rule refuses a post that is gone, one such copy failed
the whole Following page for the author and every follower. The trigger
now deletes the copies; the client leaves out a copy whose post it cannot
read, so the feed loads, and draws nothing for it.

- [x] **Deployed-source spot-check (do first).** `onActivityDeleted` is in
      the Console's function list, and `onActivityCreated`'s deployed
      source contains `removeActivityFromFeeds`. Closed from the deploy
      log of run 36610165567 (#2515's merge, 2026-09-29): the bundle
      carried the `// CI build: 04300f9a…` marker, and the log shows a
      successful create operation for `onActivityDeleted` and a successful
      update operation for `onActivityCreated`.
- [x] **The index is built.** Firestore → Indexes → Single field:
      `items` · `activityId`, collection group, ascending, Enabled. Until
      it is, the trigger's query fails, it logs `onActivityDeleted.error`,
      and the copies stay (the client still hides them). Closed from the
      same run: the readiness step waited on the `items/fields/activityId`
      indexes, the collection-group one included, then logged
      `Verified: all configured indexes READY`.
- [ ] **Undo on a device, with a follower.** Share a session from one
      account and tap Undo on the finish screen. On a second account that
      follows it, Following loads and the post is not there, and the
      `feeds/<follower>/items/<activityId>` document is gone.
- [ ] **Copies from before this deploy stay.** Posts undone or deleted
      before the trigger existed left their copies. Nothing draws them,
      and the unread badge counts one only if it is newer than the last
      time Social was opened. Delete them by hand if they matter.

## The share answer lives on the account (Soc11, 2026-09-28)

Affects: `src/lib/shareDefaults.ts` (new), `src/lib/auth.tsx`
(`updateShareDefaults`, and the move of a device's own answers),
`SessionShareRow`, `ShareDefaultsRow`, `ShareComposerSheet`,
`firestore.rules` (`shareDefaultsValid`), `functions/profileSanitizer.js`.

The answer to "Share sessions automatically?" was kept in each device's
local storage, so Never set on the web left a phone that had answered
Share publicly posting publicly. It is now `shareDefaults` on
`users/{uid}`, and a device's own answers move to the account once at
sign-in, the more private answer winning.

- [x] **Rules first.** A build that writes `shareDefaults` needs the rules
      that allow it. Deploy production releases rules before Hosting, but a
      TestFlight build made from a branch before the merge sees its saves
      refused (put back, with a toast) and keeps its answers on the device.
      Released by run 36610165567 (2026-09-29); the live ruleset matched
      `firestore.rules` by SHA-256.
- [x] _(Proven 2026-10-17: src/lib/**tests**/shareDefaultsAccount.test.tsx: 'Settings saves it on users/{uid}, one field per type, and a device that had 'public' saved no longer auto-posts', and 'a finish screen acts on a change another device made while this one kept the app open'. The rules allowing it are live (row 1921 [x], and the run 39063239262 rules verify).)_ **One answer on every device.** Set Runs to Never in Settings on the
      web, then finish a run on a phone that had the app open since before:
      nothing is posted, and the finish screen offers its one-off share
      button instead.
- [x] _(Proven 2026-10-17: shareDefaultsAccount.test.tsx 'moving a device's own answers to the account': 'moves an answer the account does not have, then forgets it', 'keeps the account's answer when the device's is less private', 'moves the device's answer when it is more private', 'offline, applies the device's answer without moving it, and moves it once online'.)_ **A phone's old answer moves.** On a phone that answered on an older
      build, open the app online after updating: Settings on the web shows
      that answer, or the account's own where it was more private.

## Global hybrid challenge + hybrid_score sync (SOCIAL S4 Soc8, PR2)

Affects: `functions/lib/challengeDefs.js` (new `global-monthly-*` hybrid definition), `functions/index.js` (`onWorkoutCreated` / `onRunCreated` now sync `hybrid_score`). Deploys via `deploy-functions.yml`. The daily `rolloverChallenges` cron materialises the new challenge doc; the trigger sync feeds it.

- [x] _(Proven 2026-10-17: The literal check is outdated: hybrid_score moved into functions/lib/challengeBackfill.js runChallengeIncrements/workoutChallengeIncrements, which index.js loops over (pinned by challengeBackfill.test.js 'onWorkoutCreated and onRunCreated iterate the increments helpers'). Run 39063239262 verified the deployed onRunCreated/onWorkoutCreated index.js byte-identical.)_ **Deployed-source spot-check (do first).** In the Console (`…/onRunCreated/source`), confirm the bundle contains `"hybrid_score"` in a `syncChallengeProgress` call. Per the dedup gotcha — `.js` change, dedup shouldn't bite, but verify.
- [ ] **Rollover materialises it.** After the next 00:05 UTC `rolloverChallenges`, confirm `challenges/global-monthly-<YYYY-MM-01>` exists with `metric: "hybrid_score"`, `participantCount: 0`.
- [ ] **Hybrid accrues from BOTH disciplines.** Join the global challenge, log a run (≥threshold) and a workout with volume; confirm the participant `currentValue` increases by ≈`km×100` (run) + `kg×0.1` (workout). Two separate sessions → two increments (different `applied/<sourceId>` markers).
- [ ] **Autumn Push revival (Sep–Nov only).** The seasonal `hybrid_score` challenge that previously never progressed should now accrue identically — spot-check during its window.

## Solo-first Social feed (SOCIAL S4 Soc8, PR3)

**STATUS 2026-10-01 — retired by the owner (the Social pass below).**
`SoloFirstFeed` and `PartnerStreakHero` are deleted: a new person sees
Explore's posts. `solo-feed.screens.capture.spec.ts` became
`new-user-feed.screens.capture.spec.ts`. The rows below are history.

Affects: `src/pages/Social.tsx` (renders `SoloFirstFeed` for cold-start users), new `src/components/social/SoloFirstFeed.tsx` + `src/features/partnerStreak/PartnerStreakHero.tsx`. The state 100% of launch users see — must look DESIGNED, not gated.

- [x] **Light + dark capture of the solo state.** Re-read 2026-08-08 against the current surface and filmed (`solo-feed.screens.capture.spec.ts`, fresh signup-form account = 0 follows): the CURRENT stack is PartnerStreak hero → challenge slot → Spaces-for-you rail → Share-your-training → spaces empty-state hexagon (the original row's "Crews unlock…" row died with crews, #1700). Asserted before shooting: no "Your feed is empty" copy, and the cold-start Share card shows NO create button. Both frames eyeballed.
- [x] **Challenge slot before rollover.** Covered by the same capture, structurally: the rig's emulator has no challenge docs at all (no rollover cron runs there), and the slot collapses cleanly — no broken/empty card between the hero and the share card, both frames.
- [x] **Sub-tab default interaction.** Automated in the same spec's second test: switching the feed source to Following keeps the solo stack leading (the 0-follow gate outranks the source selection) and never shows "Your feed is empty".
- [x] **Share cold-start vs preloaded.** Both halves automated: the cold-start assertion above, and the preloaded half via a REST-seeded workout — after reload the card offers "Create a share card" and the composer opens preloaded (filmed: 3×8×60 kg renders as 1.4t total volume). The stat labels are invariant uppercase by design ("1 EXERCISES" is the stat-label convention, not a plural bug).

## The Social pass (owner, 2026-10-01)

Affects: `FeedView.tsx`, `Social.tsx`, `UserProfile.tsx`,
`useUserProfileData`, `useFollowState`, `FollowButton`, `InlineFollow`,
`PeopleToFollowRow`, `SpacesDirectory` + `RaceFilterChips`,
`CirclesSection`, `WeeklyReview.tsx`, `useSpacesDirectory`,
`useSuggestedPeople`, `CommentSheet`, `NotificationsSheet`.

The feed opens on posts (the recap card, Spaces row and points card left
the top: "Share your week" is on the weekly recap's first card, Spaces
lead Together, the points card sits under the third post). Someone who
follows nobody sees Explore's posts under one line, not the solo-first
stack. Posts from people you don't follow carry Follow, and a People to
follow row sits after the second post while you follow fewer than three.
Profiles show this week's shared sessions, badge art and the feed's own
cards. Together filters races with chips, and Circles is one short card
whose goal choices open from Start a circle. Two bugs went with it:
"Suggested people" re-read the database in a loop for as long as People
was open (since #2311, 2026-09-14), and a profile with no document spun
forever. A third surfaced on the way: the profile asked for public and
followers-only posts in one query, which the rules refuse for a
non-follower, so every profile opened from Explore said it had nothing
shared (pinned by the "profile:" cases in `firestore.rules.test.ts`).

- [ ] **People on a phone:** open it and watch "Suggested people" finish
      loading. It never did in production after 14 September.
- [x] _(Proven 2026-10-18: `firestore.rules.test.ts` "profile: a stranger sees the public post, follows, and on reopening sees the followers-only one too", run against the Firestore emulator (all eight rules suites, 367 passed). As a non-follower, the profile's public query lists the public post and its followers-only query is refused; the follow is written as followUser writes it; then both queries list their post. `src/hooks/__tests__/useUserProfileData.test.ts` "lists the public posts when the rules refuse a non-follower the followers-only query" shows the refusal is quiet and the public post still lists. The emulator does not check indexes; authorId + visibility + createdAt is in `firestore.indexes.json`.)_ **A profile you don't follow** shows its public sessions; follow
      them and reopen it: followers-only sessions appear too.
- [x] _(Proven 2026-10-18: a person following nobody opens on Explore by default, and the first follow used to switch the screen to Following, which fills only with posts made after a follow, so the posts vanished under the tap. A visit now stays on the source it opened on: `src/pages/__tests__/Social.followUpdates.test.tsx` 'stays on Explore when the first follow arrives during the visit' (red before the fix). The card side is `src/pages/__tests__/Social.feed.test.tsx` 'the link says Following, Bea's other post loses its link, and the line counts the follow' (#2882).)_ **Follow from a post** on Explore: the link turns to "Following",
      the line over the feed counts the follow, and the person's other
      posts lose their Follow link at the same moment.
- [x] _(Proven 2026-10-17: src/features/spaces/**tests**/SpacesDirectory.test.tsx "keeps filters visible through no matches and recovers across countries" on main. It opens the Country sheet, picks Germany, checks the sheet closes, picks the Half distance chip, reaches "No matching races" and then "Clear filters" restores both races.)_ **Race chips:** the country sheet, the distance chips, and "Clear
      filters" from no matches.
- [ ] **Share your week** from the recap's first card exports a card with
      last week's numbers.
- [x] _(Proven 2026-10-18: on the real Firestore SDK with the backend unreachable, getComments resolved an empty page from the cache instead of failing, so the sheet said "No comments yet". It now treats an empty answer from the cache as a failed read: `src/lib/__tests__/socialApi.test.ts` 'fails when there is no connection and nothing cached, rather than reading as empty' (red before the fix), and CommentSheet.test.tsx 'says a failed read failed, and Try again reads again' shows the rejection as "Couldn't load comments". A thread read before still shows its cached comments.)_ **Comments with no signal:** open a post's comments in airplane
      mode. It says "Couldn't load comments" with Try again, never "No
      comments yet" (which it also used to show while comments loaded).

## The Together copy pass (owner, 2026-10-26)

Affects: `ChallengeList`, `ChallengeCard`, the new `ChallengeRow`,
`challengeEditions.ts`, `challengeFormat.ts` (`challengeGoal`),
`CollectivePulse`, `SpacesDirectory`, and the descriptions in
`functions/lib/challengeDefs.js` (deploys with the functions; the daily
`rolloverChallenges` rewrites a running challenge's description).

The intro paragraph went; joining confirms the edition and when the next
one opens. Time left is said once for the month. Cards say their goal
from the target in the reader's units, the "See N more" list is compact
rows, no founding or "New space" line stands in for a count, the
collective card shows "0 of 1,000 km", and an unjoined Weekly Warrior in
its last day offers no Join.

- [ ] **The new words reach the running challenges.** After the functions
      deploy and the next 00:05 UTC `rolloverChallenges`, read
      `challenges/strength-monthly-<YYYY-MM-01>`: its description is
      "Everything you lift this month adds up.", and
      `global-monthly-<YYYY-MM-01>`'s is "Running and lifting both count,
      toward one score." (The cards show the goal either way.)
- [ ] **On a phone:** join a monthly challenge from the "See N more" rows
      and read the toast ("You're in for … opens on 1 …"); on a Sunday,
      with Weekly Warrior not joined, the card says "Ends tonight. The
      next one starts Monday." and offers no Join.

## The Settings pass (owner, 2026-10-01)

Affects: `SettingsIndex.tsx`, `settings/SettingsList.tsx` (new),
`settings/SettingsData.tsx` (new, `/settings/data`),
`UnitsAppearanceSection`, `AccountSection`, `SecuritySection`,
`DataExportSection`, `ShareDefaultsRow`, `SettingsProfile` +
`ProfileInfoSection`, `ProgrammeSettings` (`variant="overview"`),
`ActivityNotificationsGroup` (new), `functions/lib/notificationPreferences.js`
(new), `createNotification`, `onFollowerCreated` (new), `firestore.rules`
(`notificationPreferencesValid`).

The list is three groups under your photo. Programme is a short page (the
setup, where each part is set, the reset), and Lift plan and Run plan left
the list: Programme and Train open them. Exports and recently deleted meals
moved to Your data, and Delete account is red text at the foot of Account,
as Set1 locked it. Notifications gained the switch per kind S3 locked in
June: props, comments, circles and spaces on, new followers off. The server
reads them, so a kind that is off is never written. New followers had no
sender at all ("follow" was an allowed type nothing wrote), so
`onFollowerCreated` is new, and it writes only for someone who turned the
switch on. Profile shows weight and height in the chosen units; it showed
kg and cm whatever was chosen.

- [x] **Rules before the client.** The switches write
      `notificationPreferences`, which the rules must allow. Deploy
      production releases rules before Hosting, but a TestFlight build made
      from the branch before the merge is refused on every switch ("Couldn't
      save your settings"). Released by run 36916879108 (2026-10-01): the
      live ruleset matched `firestore.rules` by SHA-256 at 19:49 UTC, nine
      minutes before Hosting deployed.
- [x] **Deploy verification.** The functions deploy log shows a successful
      create operation for `onFollowerCreated`. The gate itself lives in
      `lib/socialFanout.js`, so the callables and triggers that send
      notifications show update operations in the same run. Closed from the
      deploy log of run 36916879108 (#2550's merge): the bundle carried the
      `// CI build: af48ad95…` marker, the log shows a successful create
      operation for `onFollowerCreated`, and successful update operations for
      the senders (`toggleKudosCallable`, `addCommentCallable`, the two
      space-post callables, `onGoalSpaceEventCreated`).
- [x] _(Proven 2026-10-17: Proven link by link. (1) Client write: ActivityNotificationsGroup.test.tsx plus notificationPreferences.cross.test.ts pin the client keys to the server's. (2) Rules: ticked row above, run 36916879108. (3) Server gate: functions/**tests**/socialFanout.test.js "skips each kind whose switch is off, and only that kind" (kudos->kudos, with a matching delivery for each case). toggleKudosCallable sends type "kudos" through socialFanout.createNotification (functions/index.js ~6328). (4) Deployed: ticked deploy row, run 36916879108, update op for toggleKudosCallable.)_ **A switch stops its kind.** With two accounts: A turns Props off and
      B gives one of A's posts props; nothing new under A's bell. A turns it
      back on and B gives props on another post; it arrives.
- [x] _(Proven 2026-10-17: functions/**tests**/integration/followerNotification.test.js runs the real onFollowerCreated trigger against the emulator. All 3 cases passed in emulator-tests run 39073527575 (2026-10-17): off by default, off when the switch is off, and one row (id follow_<uid>) however often the trigger runs. The trigger path followers/{uid}/users/{followerUid} matches the client write in socialApi.ts. NotificationsSheet.test.tsx renders "Robin started following you". The create op was deployed in run 36916879108.)\_ **New followers.** A turns New followers on and B follows A: "B
      started following you" under A's bell, in one row however often B
      unfollows and follows again. With the switch off (the default),
      nothing.
- [x] _(Proven 2026-10-17: src/components/settings/**tests**/ProfileInfoSection.test.tsx, "weight and height in the chosen units" block: "shows pounds, and saves what is typed in pounds as kg" (weightKg 72.57), "shows feet and inches, and saves them as cm" (heightCm 182.9), plus no-rounding and range cases. A lb/ft edit writes the same weightKg/heightCm through the same updateProfile call as a kg edit, so the calorie target follows the same path.)_ **Pounds and feet on Profile.** With lb and ft chosen, Profile shows
      the weight in pounds and the height in feet and inches. Change both
      and check the calorie target moves as it does for a kg edit.

## The onboarding pass (owner, 2026-10-01)

Affects: `Login.tsx` (a welcome screen on a first visit), `Onboarding.tsx`
(the plan in the open, an optional goal weight, the start weight kept),
`BodyInputs`, `bodyMetrics.ts`, `Home.tsx` with `StackedCTACards` (the first
workout on a rest day, a run for a free runner), `VerifyEmailBanner` (new),
`App.tsx` (no verify wall), `auth.tsx` (the link sent at sign-up), `Upgrade.tsx`
("Your plan is ready" after onboarding), `SettingsAccount`,
`lifecycleAnalytics` (`auth_screen_viewed`, `email_verified`,
`onboarding_abandoned`), and on the server `completeOnboarding` (no verified-
email check) and `profileSanitizer.js` (keeps "unspecified").

Five bugs went with it. Google and Apple photos were erased from the public
profile by onboarding's last write. Heights of 100-119 and 231-250 cm passed
on the phone and failed the save as "Check your connection". "Prefer not to
say" was dropped by the server. The review showed cm to a feet-and-inches
user. The plan's start weight was overwritten.

- [x] _(Proven 2026-10-17: Deploy production run 36984078331 (#2553 merge a81a37db, 2026-10-02). functions/deploy logged "completeOnboarding Successful update operation" at 08:34:02Z and "Verified deployed source: completeOnboarding" at 08:35:40Z. Hosting started at 08:35:47Z, after both. The check is gone on main (functions/index.js ~712, comment in its place). `gh run list -w deploy-ios.yml` returns no runs, so CI never made a TestFlight build from the branch.)_ **Functions before the client.** `completeOnboarding` must drop its
      verified-email check before a build without the verify screen reaches
      anyone, or an unverified email account cannot finish setup. Deploy
      production releases Functions before Hosting; a TestFlight build made
      from the branch before the merge is the case to avoid.
- [x] _(Proven 2026-10-17: Run 36984078331, job 110766224059 (functions / deploy): "✔ functions[completeOnboarding(us-central1)] Successful update operation." at 2026-10-02T08:34:02Z. The bundle marker is "// CI build: a81a37db…" and the source read-back passed.)_ **Deploy verification.** The functions deploy log shows a successful
      update operation for `completeOnboarding`.
- [ ] **An email sign-up on a phone:** no wall before the questions, the
      link arrives during onboarding, and after tapping it in Mail and
      coming back, Home's "Verify your email" notice has gone.
- [x] _(Superseded 2026-11-15 by the DS9 STATUS: after signing out, the
      same phone opens on the welcome too. Check it in "The welcome opens
      whenever no one is signed in" below.)_ **The first screen:** a fresh
      install opens on the welcome screen; after signing out, the same
      phone opens on Sign in.
      Superseded: by the DS9 STATUS (2026-11-15), as the row says. "Signed
      out, the photographs" checks the first screen. (Triage for
      launch-list.md, 2026-11-29.)
- [ ] **A Google sign-up's photo** is still on their profile, seen from a
      second account, after onboarding.
- [x] _(Proven 2026-10-18: e2e/loseFatGoalWeight.auth.spec.ts 'the plan's target is under maintenance, and Nutrition shows the goal and pace' (emulator rig, Start my plan answered by the real completeOnboarding handler): sign up, Lose fat, 80 kg with a goal of 70 kg at 0.25 kg a week. The review shows 2,470 kcal; the saved profile has goalWeightKg 70 and weeklyRateKg -0.25; Settings → Nutrition shows 70.0 kg, Relaxed, "Losing → Cut", Base TDEE 2,740 and Daily target 2,470 cal (the review's figure), with the Cut offset the difference.)_ **Lose fat with a goal weight:** the plan's target is below
      maintenance, and Settings → Nutrition shows the goal and pace.
- [ ] **The funnel in GA4 DebugView:** `auth_screen_viewed` for the welcome
      screen and each form, `email_verified` after tapping the link, and
      `onboarding_abandoned` after signing out of an unfinished setup.

## Backlog audit 2026-08-02 — what a skeptical pass found

Ran the remaining rows against the code rather than re-reading them, on the
theory that produced three corrections earlier the same day (the
`askGeminiText` prune, the `STORAGE_XSERVICE_APPROVED` dispatch note, and
`Date.parse` locale sensitivity). Four outcomes worth recording, because two
of them are "the row was right" and that is the part a re-audit would
otherwise redo.

**Two rows were already satisfied and are now ticked** — the offline-queue
legacy drop and the partner-streak Monday freeze ledger, both above. Neither
was ever a device check. The Monday one is the more interesting: it is held by
a COMPOSITION of three tests, none of which says "Monday freeze ledger", so it
reads as uncovered until you follow the chain. A grep for the item's own words
finds nothing.

**One row survived the scepticism, which is worth stating explicitly.** The
storage deletion write-freeze (below) asks for verification on a non-production
project. `storage.rules.test.ts` DOES contain the whole matrix — active
statuses × four prefixes, tombstone, and the negative case — but those 12 tests
**self-skip in the agent sandbox**, because cross-service Firestore reads are
not available to the Storage emulator here. The suite reports "17 passed | 12
skipped" and exits 0, with a `console.warn` naming the reason. So the row is
correct as written, the coverage exists for the day the environment supports
it, and the skip is honest rather than silent. Do not "close" it by pointing at
the test file.

**A near-miss worth internalising.** `streakEngine.test.ts` asserts
`freezeWeek.alice === weekKey(...)` — computing the expectation with the same
function under test, so on its own it pins nothing about Monday. It is saved by
a separate literal pin in the mirror test. That is the same shape as the
`moveRunDay` refusal tests (which asserted only "no document write" after the
writer stopped writing documents) and PR #1775's accept-path fixture: an
assertion that looks like a check and is actually a tautology. When a test's
expected value is computed by the code path it is testing, it is pinning
consistency, not behaviour.

## Storage deletion write-freeze — cross-service approval + first deploy (packet 11, operator-in-loop)

**STATUS 2026-09-27 — the freeze is live, and nothing shows the permission
it depends on was ever granted.** The gate opened on 2026-09-15: the
re-run of Deploy production run 34976838538 was the first release of the
freeze (`uploading rules storage.rules`, 14:22 UTC), and every backend
release since reads the live ruleset back and matches it to
`storage.rules` by SHA-256. That release came from CI, not from an owner's machine as step 1
says, and firebase-tools checks and grants the cross-service role only in
an interactive session (`checkStorageRulesIamPermissions` in its
`rulesDeploy.js` returns early otherwise). So it granted nothing, and no
earlier `storage.rules` read Firestore, so no earlier deploy did either.
If the role is missing, every photo upload and delete is refused —
progress photos, the profile photo, Space post photos — while reads still
work. Step 1 cannot fix it now: with the rules already live, `firebase
deploy --only storage` skips the upload, and the permission check only
runs on the upload path.

**STATUS 2026-09-28 — the role is in place; no grant is needed.** Deploy
production run 36443298145 (the #2495 merge) ran the new check, `Confirm
Storage rules can read Firestore`, before it released the rules, and the
check passed. It reads the live IAM policy, and it passes only when the
Storage service agent holds `roles/firebaserules.firestoreServiceAgent`
unconditionally, so photo uploads and deletes work. Nothing records when
or how the role was granted. Every backend release repeats the check.

- [x] **Confirm the role, or grant it.** Confirmed 2026-09-28 by the
      release check (STATUS above). The steps stay for the day a release
      stops at that check again. Quickest check: change the
      profile photo in the production app — the toast "Upload not
      permitted…" means the role is missing. Or, in GCP Console → IAM
      with "Include Google-provided role grants" ticked, look for
      `service-<project-number>@gcp-sa-firebasestorage.iam.gserviceaccount.com`
      holding **Firebase Rules Firestore Service Agent**. To grant it:

      ```bash
      gcloud projects add-iam-policy-binding adaptive-fitness-af8bb \
        --member="serviceAccount:service-$(gcloud projects describe adaptive-fitness-af8bb --format='value(projectNumber)')@gcp-sa-firebasestorage.iam.gserviceaccount.com" \
        --role="roles/firebaserules.firestoreServiceAgent"
      ```

- [x] **A release now stops instead of shipping this again.** The Storage
      deploy runs `scripts/verify_storage_rules_iam.py` before it releases
      rules that read Firestore, and fails the release if the Storage
      service agent lacks the role, or if the deploy identity cannot read
      the project's IAM policy. Unconfirmed counts as a failure, as it
      does for the source read-back. When the policy can't be read, the
      job summary says why and what to do, and names a role only when
      Google answered 403: read access to IAM policies for the deploy
      service account (for example `roles/iam.securityReviewer`). It gives
      the command that enables the Cloud Resource Manager API when that is
      off, says to re-run after a network failure or a busy or failing
      Google API, and points at the deploy credentials when the token is
      missing or rejected. Until the role is in place, every backend release
      stops at this step, and Hosting and Pages wait with it. To confirm
      a grant without waiting for a release, run Actions → Verify Active
      Production Rules, which runs the same check. Where it runs is
      pinned by `storageDeployIamCheck.test.ts`; what it decides by
      `scripts/test_verify_storage_rules_iam.py`.

Affects: `storage.rules` (the account-deletion write freeze), `.github/workflows/deploy-storage.yml`. Code is landed and tested; **it is deliberately NOT deployed yet** — the deploy job is gated so nothing reaches production until the operator does the two steps below.

Why gated: `storage.rules` now reads Firestore (`accountDeletionRequests` / `deletedAccounts`) to freeze photo uploads/deletes during and after an account deletion — the same freeze Firestore already enforces. That **cross-service** read requires a one-time interactive approval in the Firebase Console. If the rule deploys **before** that approval exists, the predicate errors → denies → **all photo uploads are blocked app-wide**. The `deploy-storage.yml` `deploy` job therefore stays skipped until the operator opts in.

Rollout sequence (operator, not agent) — do these in order, ideally after packet 10's Functions deploy:

- [x] _(No longer applies, 2026-10-17: Struck through in the row itself and superseded by the STATUS 2026-09-27/28 notes. CI released the rules first (run 34976838538), and Deploy production run 36443298145's "Confirm Storage rules can read Firestore" check found the role in place. Every backend release re-runs scripts/verify_storage_rules_iam.py.)_ ~~**Grant cross-service access.** Run `firebase deploy --only storage --project adaptive-fitness-af8bb` **from a project-owner machine** and approve the Firebase prompt that lets Storage Rules read Firestore. (This first deploy is intentionally a human action — do not try to route the approval through the CI service account.)~~ Superseded by the STATUS above: CI released the rules first, so this command no longer prompts.
- [x] _(Proven 2026-10-17: These 12 cases no longer skip. Firebase Emulator Tests run 39073527575 (main 4fdf5a12, 2026-10-17) ran storage.rules.test.ts with REQUIRE_STORAGE_EMULATOR=1 and REQUIRE_FIRESTORE_EMULATOR=1 on demo-tropos: "account-deletion write freeze (12)" passed, 29/29, none skipped. The 12 are 4 prefixes × (active deletion denies write/delete but read works; tombstone freezes; requested/cancelled/no-tombstone keep write access). The 2026-08-02 audit's objection was that they self-skipped, which no longer happens in CI.)_ **Verify the freeze on a NON-production project first:** seed an `accountDeletionRequests/<uid>` doc with `status: "running"` (or a `deletedAccounts/<uid>` tombstone) and confirm an owner upload/delete to `progress-photos/<uid>/…` is denied, while reads still succeed and a user with no deletion record can still upload.
- [x] **(Optional) re-enable CI auto-deploy** — set 2026-09-15, between the first attempt of run 34976838538 (deploy skipped) and its re-run (deployed). For future storage.rules changes: set the repo variable `STORAGE_XSERVICE_APPROVED=true` (GitHub → Settings → Secrets and variables → Actions → Variables). Until then the ONLY way to ship a storage-rules change is the manual `firebase deploy` above — **re-running Deploy production (`workflow_dispatch`) does not work as an escape hatch here**, unlike for functions. The `deploy` job's `if: vars.STORAGE_XSERVICE_APPROVED == 'true'` is evaluated for dispatch runs too, so a manual re-run skips the deploy and still reports green. (This doc line claimed the opposite until 2026-07-26; an operator following it in an incident would have believed the rules shipped when nothing had.) The `report-not-deployed` job now fails on any gated run so the skip is legible instead of silent.
- [x] Spot-check the deployed rule in the Firebase Console (Storage → Rules) contains `isDeletionWriteFrozen`. Automated: each backend release's `Verify active Storage Rules source` step matches the live ruleset to `storage.rules`, which carries it.

## Console checks a fix depends on (2026-10-25)

- [ ] **Email Enumeration Protection is on.** Firebase console →
      Authentication → Settings → User actions. A failed password sign-in
      asks `fetchSignInMethods` for the address and, for a Google- or
      Apple-only account, says which button to use (`src/pages/Login.tsx`,
      `authErrors.ts`). With protection on, that call answers nothing for
      any address, so Login cannot be used to learn whether an account
      exists. With it off, typing any email reveals that, and the provider.
      Passing: the switch reads enabled, and a wrong password for a
      Google-only test account shows "Invalid email or password", not the
      Google hint.

## App Check enforcement rollout — operator-in-loop

Affects: every callable in `functions/`. NOT a code change — a Firebase Console + monitoring exercise.

Client-side App Check is already initialised via `src/lib/appCheck.ts` (reCAPTCHA v3 on web, no-op on native until the Capacitor plugin lands). Server-side enforcement is OFF. Flipping enforcement without first verifying token flow would lock out web users whose reCAPTCHA fetch fails and break all native traffic.

Rollout sequence (operator, not agent):

- [ ] Verify `VITE_RECAPTCHA_V3_SITE_KEY` is set in the Vite prod env AND the matching site key is registered in **Firebase Console → App Check → Apps**. Without this the web client never initialises App Check and the APIs tab shows 0% verified.
- [ ] Wait 24–48h post-deploy for telemetry to populate.
- [ ] Open **Firebase Console → App Check → APIs tab → Cloud Functions for Firebase**. Look for "Verified requests %". Target: ≥99% sustained for ≥7 days before any per-callable flip.
- [ ] If verified % is low and the cause isn't obvious, query Cloud Logging: `resource.type="cloud_function" jsonPayload.appCheck.status=("MISSING" OR "INVALID")` to see exactly which callables would reject and which uids are missing tokens. Usual culprits: ad-blockers killing reCAPTCHA (rare, swallowed) or native iOS (all `MISSING` until the Capacitor App Check plugin is wired).
- [ ] Flip enforcement per-callable in `functions/index.js` by adding `.runWith({ enforceAppCheck: true })`. Start with low-risk endpoints that the client **actually calls** — `sendTestPush`, `backfillMyActivityCategories`. (This line named `askGeminiText` until 2026-07-26; it had no client caller, so flipping it would have produced no telemetry and no rejection signal. It has since been retired. `docs/app-check-rollout.md` carries the full tier table and the traffic check.) Keep destructive ones (`deleteMyAccount`, `verifyApplePurchase`) until last. Don't bulk-flip.

## Follow edges, photo URLs and profile fields, held by the rules (2026-10-25)

Rules-tested on the emulator; only the deployed rules and real profiles
show whether anything already stored falls outside them.

- [ ] **Every stored photo URL is in this project's bucket.** The photo
      gate (`isAllowedPhotoUrl`, and `functions/lib/publicPhotoUrl.js` on the
      server) now takes a Storage URL only from
      `adaptive-fitness-af8bb.firebasestorage.app` or `.appspot.com`. A
      profile whose stored `photoURL` names another bucket could not save
      any profile change until its photo is replaced. Before the release,
      in the Firestore console query `users/*/public/profile` (a collection
      group on `public`) for `photoURL` values starting
      `https://firebasestorage.googleapis.com/` and check each names this
      project's bucket. Passing: none names another.
- [ ] **Following still works after the release.** Follow an account that
      accepts followers, and accept a request on one that approves them.
      Passing: both land, and the accepted follower is told.

## Signing out clears the device's copy; sign-in avatars draw (2026-10-25)

Unit-tested with the Firestore fake and jsdom, which have no IndexedDB, no
reload and no CSP; only a browser and the phone show them doing their part.

- [ ] **A sign-out clears Firestore's copy on the web.** Sign in on the web
      build, open a few screens, sign out while online. Passing: the page
      reloads to Login, and DevTools → Application → IndexedDB has no
      `firestore/[DEFAULT]/…` database holding the account's documents (or
      it is empty). Sign out with the network off instead: no reload, the
      copy stays, and the account's offline changes go up on its next sign-in.
- [ ] **The same on the phone.** Sign out on the iOS build while online.
      Passing: the app reloads straight to Login, with no second Login flash
      and no error screen, and signing back in works.
- [ ] **Google and Apple avatars draw.** Sign in with Google on the web
      build and on the phone, with no photo uploaded. Passing: the feed,
      the profile and a comment show the Google photo, not an initial, and
      the console shows no CSP refusal for `lh3.googleusercontent.com`.

## Saving offline counts as saved (2026-10-25)

The SDK keeps an offline write on the device and sends it on reconnect,
but its promise waits for the server, so every profile save offline spun
until the connection came back (`src/lib/settleWrite.ts`). Unit-tested
with the fake; only the phone shows the SDK replaying the write.

- [ ] **A Settings change offline sticks.** On the phone, turn on Airplane
      Mode, change a Settings value (units, max heart rate, a toggle).
      Passing: it saves at once with no spinner left turning, and after
      turning the connection back on and reopening the app, the value is
      still the changed one.
- [ ] **Connecting Apple Health offline shows steps.** With Airplane Mode
      on, connect Apple Health from Settings → Health. Passing: today's
      steps appear without waiting for a connection.

## Security review fixes (2026-11-01)

Server and rules half of the November security review: the legacy Apple
purchase functions deleted, the password-reset and verification emails
capped and made to answer the same whether or not an account exists, AI
scans counted by the UTC day, callable ids held to one document, Circle
names and leaderboard names taken from the public profile, one props or
like notification per giver, a restricted account's email kept only once
verified, shared photo links held to screened uploads and real avatars,
the feed word filter run over everything a card shows, post sizes bounded,
and the `users/{uid}` document no longer deletable from the app. Unit,
rules and emulator tests cover each; these need the consoles or a phone.

- [ ] **The Apple functions are gone.** After the first Deploy production
      run carrying this work, its "Deploy functions" log shows
      `restoreApplePurchases`, `verifyApplePurchase` and `appleIAPWebhook`
      each with "Successful delete operation".
- [x] **App Store notifications go to RevenueCat.** App Store Connect →
      the app → App Information → App Store Server Notifications: the
      Production and Sandbox URLs are both RevenueCat's (Version 2), not a
      `cloudfunctions.net` address.
      STATUS 2026-11-07: both set to RevenueCat's Apple Server Notification
      URL; both were empty before. App Store Connect no longer offers a
      version choice, as Version 2 is the only one.
- [ ] **The Apple secrets are deleted.** Once the functions are gone,
      delete `APPLE_KEY_ID`, `APPLE_ISSUER_ID` and `APPLE_PRIVATE_KEY` in
      Secret Manager (`npm run secrets:check` in `functions/` lists none of
      them). Keep the In-App Purchase key itself in App Store Connect if
      RevenueCat uses it. The `ALLOW_SANDBOX_IAP` repository variable, if
      set, can go too: nothing reads it.
- [ ] **Stored photo links still pass.** Before or soon after the rules
      ship, look through `users/*/public/profile` `photoURL` values in the
      Firestore console for any that are not a `profile-photos%2F` or
      `space-photos%2F` download link, a Google `lh3…/a/` or `/a-/`
      avatar, or an Apple CDN link. Such a document still renders, but a
      new post, join or membership that copies its photo is refused.
- [ ] **Photos and avatars on a phone and the web.** A fresh Google
      sign-up writes its profile with the Google avatar; a profile photo
      upload saves; a Space post with a photo posts; a comment shows the
      commenter's profile photo; a Circle's member list shows each public
      name.
- [ ] **Challenge joins on an installed iOS build.** The rules now want a
      join's name to match the public profile. Ship a TestFlight build
      carrying this work soon after the deploy, then join a challenge on it:
      the board shows the public name. An older build can be refused a
      join for an account whose private and public names differ.
- [ ] **Props on and off leaves one row.** With two accounts on TestFlight,
      give props to the other's post, take it back and give it again a few
      times. Passing: their tray shows one row, which does not come back
      unread.
- [ ] **A size flag reads well in moderation.** A feed post the server
      makes private for its size carries `flaggedField: "size"`. If one
      reaches `/admin/moderation`, it should read sensibly there.
- [ ] **Resend's daily allowance fits.** The project sends at most 500
      reset emails a day. Check the Resend plan's daily limit is above that
      plus verification and alert mail, and consider a log alert on
      `sendPasswordResetLinkCallable` lines at error level and its
      `dailyCap` warning.

## The starter goal's engine (Run9 STATUS 2026-11-01, S3)

The engine runs a starter plan (30 minutes without stopping, nine weekly
stages) once one exists; nothing in the app begins one until S4. The
server refuses the starter run mode beside a plan of another kind
(`validatePlanPayload`), and builds from before the starter leave its plan
alone on a rollover, a schedule change or a reset (S2), so an installed
build cannot replace a starter's plan.

- [ ] **An older build leaves a starter alone.** Once S4 ships and this
      release's Functions deploy has run, sign in on a TestFlight build
      from before S2 with an account on the starter goal, save a lifting
      change in Settings → Programme, then open the app on a Monday.
      Passing: the save is refused with a message rather than saved, and
      the new build still shows the starter's week and stage afterwards.

## The starter goal's ways in (Run9 STATUS 2026-11-01, S4)

Setup starts someone new to running on 30 minutes without stopping, Train
offers it to a free runner new to running, and Settings → Run plan lists it
for runners and new runners. Setup sends the goal through
`completeOnboarding` and Settings through `configurePlan`, which write it
whole (`wholeStarterGoal`), from this release's Functions deploy.

- [ ] **A new runner's first weeks on a phone.** On a TestFlight build after
      Deploy production, set up a running-only account as New to running and
      keep the 30-minute goal. Passing: Train reads "Week 1 of 9 · about 9
      weeks to go" with that week's run-walks on the strip; after a week
      with one run, the Monday after shows "This week again"; after a week
      with two, Week 2.
- [ ] **A new goal after a finished one starts clean.** On an account whose
      starter goal is finished, choose 30 minutes without stopping again in
      Settings → Run plan and save. Passing: Train shows Week 1 of 9 (a
      merge that kept the old `finishedOn` would leave the account on free
      running with Done showing).

## Together, you first, and the community goal (Soc14, 2026-11-02)

The Together tab leads with the person's Circles and joined challenges,
then this week's challenge, then Discover. The community goal counts every
eligible saved run in its month, joined or not: `onRunCreated` adds the
run's metres to the goal's `collectiveMeters` and the runner once to
`collectiveRunners`, through a per-run credit in
`users/{uid}/communityGoal`, and `onRunDeleted` takes exactly that credit
back off. Unit, rules and emulator tests cover it; these need the console
or a phone.

- [ ] **The triggers carry the goal.** After the Deploy production run that
      ships this, its deployed-source check passes, and the source of
      `onRunCreated` names `creditRunToCommunityGoals`.
- [x] **This month's goal is backfilled.** Only runs saved after the
      deploy count by themselves. The "Backfill community goal" workflow
      adds the earlier ones: it runs by itself once merged, and Run
      workflow repeats it (for another month's goal if one is named). Its
      second pass must credit nothing. It is safe to run again or beside
      the live triggers. Passing: the workflow is green, the goal's
      document shows a `collectiveMeters` and `collectiveRunners` that look
      right for the month, and Together's Discover shows the goal.
      Backfilled 2 Nov 2026: Backfill community goal run `41498222621` on
      `group-goal-2026-11-01` read 7 accounts and credited the one run
      saved before the deploy; its second pass credited 0. Every later run
      credited 0, the last `48421611744` (9 Dec) on December's goal. The
      goal's document and Discover were not looked at for this note. The
      script and workflow were removed with Compat1 (19 Dec 2026).
- [ ] **A run moves the goal, and its delete takes it back.** On a phone,
      save a short run: the goal's figure goes up by its distance and the
      runner count by one if it was your first this month. Delete the run:
      both go back.
- [ ] **Together on a phone.** Your Circles first (a Circle of one offers
      Invite someone), this week's challenge with the page's one filled
      button, then Discover. Scroll to the bottom: the last card clears the
      tab bar.

## Social capture fixes: invites, partner streaks, the route hero (2026-11-03)

Six fixes from capturing Social against the emulator rig. Unit and rules
tests cover them; these need a phone or the deployed rules.

- [ ] **An invite from the iPhone app opens the app.** On a phone, People →
      Share invite link, and a Circle's Share invite: the share sheet's
      link is `https://troposfit.com`, and it opens the web app from
      Messages. It was `capacitor://localhost`.
- [x] _(Retired 2026-11-12: partner streaks went with Trim1 call 3(b).)_
      **A partner streak is offered.**
- [ ] **The route keeps off the distance.** In the feed on a phone, at
      the phone's largest text size too, a run card's route sits above
      its distance, never on it.

## Following fills on follow, and the App Review account kept out of discovery (Soc15, 2026-11-03)

- [ ] **Set `DISCOVERY_HIDDEN_UIDS`.** Settings → Secrets and variables →
      Actions → Variables: a variable named `DISCOVERY_HIDDEN_UIDS` holding
      App Review's demo account uid (comma-separated if there is more
      than one), then run Deploy production. The step "Write
      functions/.env from repository variables" lists the name, and the
      Cloud Functions console shows the variable on `onActivityCreated`
      and `discoveryHiddenSweep`.
- [ ] **The demo account's posts leave Explore.** The day after that
      deploy (the sweep runs at 03:40 UTC), open Social → Explore as
      another account: none of the demo account's posts show, and it is
      not suggested as a recent poster (it can still be suggested to
      people in a Space it joined). A post the demo account makes now is
      followers-only (`discoveryHidden: true` on the activity).
- [ ] **Following shows a person's recent sessions at once.** Follow
      someone who shared sessions in the last 30 days and has not posted
      since: Following shows up to 10 of them, in date order, without
      waiting for their next session. Accepting a follow request does
      the same for the person who asked.

## Medals and a trophy case (Soc15, 2026-11-03)

A medal is a person's highest tier in one challenge edition. The new
`onChallengeParticipantWritten` trigger is its one writer
(`functions/lib/medals.js`): it keeps `users/{uid}/medals/{challengeId}`
and the public profile's `medalSummary` in step with the participant
document until the challenge settles (48 hours after its end), then leaves
them frozen. The profile shows the trophy case; Social reveals a new medal
once. Unit, rules and component tests cover it; these need the console, a
dispatch or a phone.

- [ ] **The trigger deploys and is read back.** After the Deploy
      production run that ships this, its deployed-source check lists
      `onChallengeParticipantWritten` (with `lib/medals.js`) and finds its
      retries on, and the Cloud Functions console shows it on
      `challenges/{challengeId}/participants/{uid}`, document write.
- [x] **Backfill the medals earned before the deploy (owner step).** Only
      tiers reached after the deploy make medals by themselves. Once the
      trigger is deployed, Actions → "Backfill medals" → Run workflow,
      with the challenge id left empty (every challenge that ended in the
      last 13 months, and the running ones). A dated line added to
      `.github/backfill-medals.request` on main runs it the same way; the
      first was added on 4 November 2026, after Deploy production run 676
      shipped the trigger. Nothing else runs it. Passing: the workflow is green (its second pass must write nothing),
      the first pass prints a `written` count, and your own profile's
      Medals section shows a medal for each challenge you reached a tier
      in. Safe to run again, or beside the trigger.
      Done 4 Nov 2026: Backfill medals run `41811928774` read 59
      challenges and 4 participants holding a tier, and wrote 4 medals; its
      second pass wrote 0. The profile's Medals section was not looked at
      for this note. The script and workflow were removed with Compat1
      (19 Dec 2026).
- [ ] **No client can set the summary.** After the rules deploy, the
      rules check (verify-production-rules) is green, and from a signed-in
      browser console a `setDoc` of `medalSummary` on your own public
      profile is refused while a write of your display name still lands.
- [ ] **A medal on a phone.** Join this month's Mileage and save runs past
      10 km: the next visit to Social opens the reveal ("Bronze ·
      <Month> Mileage") once, with the medal swinging in, confetti and
      the figure in your units; Done closes it and it does not come back.
      Reach 25 km: Silver is revealed. Delete a run that drops you under
      25 km while the month is running: the trophy case shows Bronze
      again. Another account opening your profile sees the same case.
- [ ] **Illustrate the medals (owner step, needs a Gemini key).** The
      medals are drawn in code until their art exists. With
      `GEMINI_API_KEY` exported, run `python3
scripts/art/generate-medals.py` (33 images: 11 challenge
      definitions × bronze, silver, gold), review them as
      `docs/badges/MEDAL_ART_BRIEF.md` says, and add the good ones to
      `MEDAL_ART_KEYS` in `src/features/challenges/medalDefinitions.ts`. Passing:
      the trophy case and the reveal show the round black-enamel medals,
      with the goal and the edition still printed on them.
- [ ] **Share from the reveal on the iPhone app.** Share opens the share
      sheet with a square image of the medal; Save Image keeps it.
- [ ] **Reduce Motion and large text.** With Reduce Motion on, the reveal
      fades in without the swing, the rays and the confetti. At the
      phone's largest text size the trophy case steps to fewer columns
      with every name whole, and the reveal scrolls rather than cutting
      off Done.

## Maps on run cards (Soc15 call 5, 2026-11-04)

A run posted online gets a street map: the author's app draws the post's
shared route on the basemap in both themes (`src/lib/routeMapImage.ts`),
uploads them to `route-maps/{uid}/{activityId}/{light,dark}.jpg`, has
`screenPhoto` check them and names them on the post as `routeMap`
(`routeMapUpload.ts`). The card shows the one for the theme on screen
(`RouteMapHero`). storage.rules lets only the author write there, beside
a post of theirs that exists; firestore.rules lets only the author name
the post's own two files; `onActivityDeleted` empties the post's folder
(`functions/lib/routeMapFiles.js`) and the deletion executor sweeps
`route-maps/{uid}/`. Unit, rules and function tests cover each part, and
Chromium drew a map; WebGL on an iPhone, the deployed rules and the
console are left.

- [ ] **The map on an iPhone, in both themes.** On a TestFlight build,
      save an outdoor run of a kilometre or more, online, with sharing
      on. Passing: within a minute Social's card for it shows the route
      on the streets, coral with a hollow start ring and a solid finish
      dot, sharp rather than blurred, with "OpenFreeMap © OpenMapTiles
      Data from OpenStreetMap" legible in its bottom-right corner and the
      distance under the map. Switch Settings → Units and theme to the
      other theme: the card shows the other map. At the largest text size
      the map keeps its shape and the distance stays under it.
- [ ] **The map hides what the post hides.** With a privacy zone round
      home and route ends hidden (the default), run from home through
      the zone and back. Passing: the card's map starts and ends away
      from the door, and the line has a gap at the zone rather than a
      line across it. A run saved while the privacy settings would not
      load posts with no route and gets no map.
- [ ] **A zone added on another phone reaches a run waiting to post.**
      With one account on two phones: on the first, finish a run in
      Airplane mode and share it to followers. On the second, add a
      privacy zone over part of its route. Then turn the first phone's
      signal on. Passing: followers see the post with a gap at the zone
      and no map image, and the run's own page on both phones still shows
      the whole route.
- [ ] **A zone added now reaches what is already shared.** Share one run
      to the feed and one to a Space, then add a zone over part of each.
      Passing: within a minute both posts have the gap and the feed post's
      map image is gone, and `sharedRoutes.recut` in the logs counts one of
      each. Remove the zone: neither post changes. Turn "Hide route start
      & end" off, share a run, turn it back on: that post loses its start
      and finish.
- [ ] **Storage refuses another person's path (after the Storage
      deploy).** Signed in as A in a browser console, upload a JPEG to
      `route-maps/{B's uid}/{B's post id}/light.jpg`, and to A's own uid
      with a post id A does not have. Passing: both are refused, and the
      same upload beside one of A's run posts lands. A `setDoc` merge of
      `routeMap` naming B's files on A's post is refused by the Firestore
      rules (verify-production-rules green first).
- [ ] **Deleting a post deletes its map.** After a run post's map has
      appeared, Undo it on the finish screen (or delete the run). Passing:
      within a minute `route-maps/{uid}/{activityId}/` is gone from the
      Storage console and the logs show
      `onActivityDeleted.route_map_removed`. Deleting a test account
      removes its whole `route-maps/{uid}/` folder.
- [ ] **The deploy reads back the cleanup and the screen.** After the
      Deploy production run that ships this, its deployed-source check
      lists `onActivityDeleted` with `lib/routeMapFiles.js`, and
      `screenPhoto` and `screenUploadedPhoto` with `lib/photoScreen.js`.
      Each map in the Storage console is under 150 KB.

## Invites that carry who sent them (Soc15 calls 4 and 5, 2026-11-04)

Each person has one invite code (`getInviteCode`, kept at
`inviteCodes/{code}` and on the user document as `inviteCode`). People's
Bring a friend shares `https://troposfit.com/?invite=<code>` and shows the
code; the web app keeps a link's code until setup (`pendingInvite.ts`),
and the welcome and sign-up screens name the inviter through the
signed-out `lookupInvite`. Setup's optional "Invited by a friend?" and
People's field for an account in its first 14 days use the code
(`redeemInvite`): the inviter follows the new person at once, and the new
person follows the inviter at once only when the inviter has Approve
followers off, otherwise asking with a request marked as from the invite
(Soc15 call 4, STATUS 2026-11-05). The inviter gets "X joined from your
invite" under a new Invites switch, or "X joined from your invite and
asked to follow you" under Follow requests. The rules refuse every client read and write of
`inviteCodes` and any client edge carrying `fromInvite`; deleting an
account deletes its code. Unit, rules and emulator tests cover each part;
these need a phone, the deployed rules or the console.

- [ ] **Sharing from the iPhone app.** On a TestFlight build, Social →
      Search → Bring a friend shows "Your code" with an eight-character
      code within a second or two of opening, and Share invite link opens
      the share sheet with "...my invite code K7P4-9M2H..." and
      `https://troposfit.com/?invite=K7P49M2H` (your code). Copy code puts
      the grouped code on the clipboard. A restricted test account shows no
      code and the button is off.
- [ ] **The link names the inviter, signed out.** Open the shared link in
      a private browser window. Passing: the address bar loses
      `?invite=…`, and the welcome screen says "<first name> invited you to
      Tropos" (or "A friend invited you to Tropos" for a code that is not
      real), also on Get started's sign-up form, not on sign-in.
- [ ] **Typing a code during setup on a phone.** Install the TestFlight
      build fresh, sign up, and on setup's last step open "Invited by a
      friend?", type a friend's code (lower case and with or without the
      dash), then Start my plan. Passing, with the friend's Approve followers
      on (the default): Home shows the toast "<name> follows you now. Your
      request to follow them is waiting", the friend appears under your
      Followers but not your Following, and the friend has a request from
      you. With the friend's Approve followers off: "You and <name> now
      follow each other", and both profiles list the other under Followers
      and Following. A mistyped code says "Invite codes are
      8 letters and numbers…" when leaving the field, and an unknown one
      toasts where to try again.
- [ ] **The inviter is told.** On the inviter's phone, with Approve
      followers on, Social's bell shows "<name> joined from your invite and
      asked to follow you" with Accept beside it, and Accept makes the
      follow both ways; nobody new can see a followers-only post before
      that. With Approve followers off, it shows "<name> joined from your
      invite. You follow each other now"; tapping it opens their profile. With Settings → Notifications → Invites off,
      the next person to join adds no row. No "started following you" row
      arrives for an invite, even with New followers on.
- [ ] **People offers the code for 14 days.** An account under 14 days old
      that skipped the field sees "Invited by a friend?" at the top of Find
      people; using a code there shows the one line in its place, and the
      field does not come back. An account older than 14 days, or one that
      has joined from an invite, does not see it.
- [ ] **Deployed rules and functions.** After the Deploy production run
      that ships this: verify-production-rules is green; a browser-console
      `getDoc(doc(db, "inviteCodes", "<a real code>"))` signed in is
      refused; the deployed-source check lists `redeemInvite` and
      `getInviteCode` with `lib/inviteCodes.js`; the Cloud Functions console
      shows `getInviteCode`, `lookupInvite` and `redeemInvite` at max
      instances 100. Deleting a test account that made a code removes its
      `inviteCodes` document.

## Photos on posts (Soc15 call 2, 2026-11-05)

A shared session can carry one to four photos, added after the post
exists: from the finish screen's posted row (Add photos, under Undo) or
on the author's own `/activity/:activityId` page (`PostPhotosSheet`).
Each photo is re-encoded on the phone to a 1600 px longest edge at JPEG
0.82 (`src/lib/imageEncode.ts`, which leaves its EXIF behind), uploaded
to `post-photos/{uid}/{activityId}/{photoId}.jpg` under a random id,
checked by `screenPhoto`, and only then named on the post's `photos`
list in one update (`postPhotoUpload.ts`). storage.rules lets only the
author write there, a JPEG under 2 MB beside a post of theirs that
exists; firestore.rules lets only the author set `photos` alone, at most
four, each the post's own file, with a verified email (a restricted
account on its private posts only; taking photos off is always open);
`onActivityDeleted` empties the post's folder whatever it names
(`functions/lib/postPhotos.js`); the deletion executor sweeps
`post-photos/{uid}/`; and a report of the post shows its photos on
`/admin/moderation`. Unit, rules (Firestore and Storage, against the
emulators) and function tests cover each part, and Chromium drew the
card, the viewer and the sheet; these need a phone, the deployed rules
or the console.

- [ ] **Picking from the library and the camera on an iPhone.** On a
      TestFlight build, finish a run with sharing on, online. Passing: the
      posted row shows Add photos under Undo; tapping it and then Add
      photos offers Photo Library and Take Photo (taking one does not end
      the app, which it would without `NSCameraUsageDescription`). Pick
      three from the library, one of them a HEIC portrait: each tile
      spins, then shows, and "Added 3 photos." appears; Social's card shows
      one large on the left and two stacked on the right, the portrait the
      right way up. Turn on Airplane Mode: the button greys out with
      "Photos need a connection."
- [ ] **A downloaded post photo carries no location.** Take a photo with
      Location Services on for the Camera (so the original carries GPS),
      add it to a post, then download the photo from the Storage console
      (or open its URL on a Mac) and read it with `exiftool` or Preview →
      Show Inspector. Passing: no GPS block, no camera model, no original
      date; the longest side is 1600 px or less and the file is well under
      1 MB.
- [ ] **A refused photo never appears (needs Cloud Vision on).** Add a
      photo SafeSearch rates as nudity (a classical nude from a museum's
      public-domain collection usually rates LIKELY), with one ordinary
      photo in the same pick. Passing: the sheet says "This photo can't be used. Photos
      with nudity aren't allowed.", the card and the post's page never show
      it, its file is gone from `post-photos/{uid}/{activityId}/`, and the
      logs show `screenPhoto.refused`. The ordinary photo is on the post.
- [ ] **Deleting the post deletes its folder.** After photos are on a
      post, Undo it on the finish screen (or delete the session). Passing:
      within a minute `post-photos/{uid}/{activityId}/` is gone from the
      Storage console, a file uploaded and never named included, and the
      logs show `onActivityDeleted.post_photos_removed`. Deleting a test
      account removes its whole `post-photos/{uid}/` folder. Taking one
      photo off in the sheet removes its file.
- [ ] **Storage refuses another person's path (after the Storage
      deploy).** Signed in as A in a browser console, upload a JPEG to
      `post-photos/{B's uid}/{B's post id}/AbCdEf123456.jpg`, and to A's
      own uid with a post id A does not have, and as `1.jpg` beside A's
      own post. Passing: all three are refused, and the same upload under
      a random id beside one of A's posts lands. A `setDoc` merge of
      `photos` naming B's file on A's post, or a fifth photo, is refused by
      the Firestore rules (verify-production-rules green first).
- [ ] **The moderation page shows the photos.** Report a post with
      photos from a second account, then open `/admin/moderation` as an
      admin. Passing: the report's Target shows the photos as thumbnails,
      each opening the full photo; Hide content makes the post private, and
      the author still sees it and its photos.
- [ ] **The deploy reads back the changed functions.** After the Deploy
      production run that ships this, its deployed-source check lists
      `onActivityDeleted` with `lib/postPhotos.js` and
      `lib/routeMapFiles.js`, `createReport`, `listPendingReports` and
      `resolveReport` with `lib/reportTargets.js` and `lib/postPhotos.js`,
      and `screenPhoto` and `screenUploadedPhoto` with
      `lib/photoScreen.js`.

## Weekly leagues (Soc15 call 3, 2026-11-05)

Groups of about 20, scored on sessions done against each person's own
plan, opt-in through `setLeagueSharing`, formed and settled by
`weeklyLeagueTurn` every Monday at 12:15 UTC, and kept current by the
session triggers (`functions/lib/leagues.js`). The unit, rules
(`firestore.leagues.rules.test.ts`), cross (`leaguePlanned.cross.test.ts`,
`leagueRules.cross.test.ts`) and emulator (`integration/leagues.test.js`)
suites cover the logic; these need the release, the console and phones.

- [ ] **The release carries the rules, the index and the functions.**
      Passing: the Deploy production run's Firestore and Functions stages
      are green; the rules check (verify-production-rules) is green; the
      console's Indexes tab lists `users` (leagueOptIn, lastActiveAt) as
      enabled; and the deployed-source check lists `weeklyLeagueTurn` and
      `setLeagueSharing` with `lib/leagues.js`, `lib/leagueRules.js` and
      `lib/leaguePlanned.js`, and the six session triggers with
      `lib/leagues.js`. Cloud Scheduler shows `weeklyLeagueTurn` at
      `15 12 * * 1`, Etc/UTC.
- [ ] **No client writes a league.** From a signed-in browser console a
      `setDoc` on `leagueMembers/{you}`, on your own standing or on
      `leagueStatus/current`, and an `updateDoc` of `leagueOptIn` on your
      own user document, are each refused, while a write of your display
      name still lands.
- [ ] **The first real Monday turn, in the console (owner step).** On the
      first Monday after ten or more people have joined and trained in the
      last 14 days, after 12:15 UTC. Passing: Firestore shows
      `leagueWeeks/{that Monday}` with `formed.groups` above 0 and a
      `finishedAt`; `leagueStatus/current` reads `open: true` with that
      week; each group in `leagueGroups` has 10 to 30 `memberUids` and a
      standing per member; `jobRuns/weeklyLeagueTurn` records a success.
      Before ten, the same run leaves `open: false` with the `joined`
      count, and the page says "The league starts once 10 people have
      joined." (worded so since App1 Q6, 2026-11-18)
      If it failed: Cloud Scheduler → Force run is safe (a second run does
      nothing twice).
- [ ] **The second Monday settles the first.** Passing: every member of
      last week's groups has `users/{uid}/leagueResults/{last Monday}`,
      the top quarter with points moved up, last week's groups are gone,
      and this week's are drawn from the new tiers.
- [ ] **The Monday notification on a phone.** On a TestFlight account in
      a league, after the second Monday's turn. Passing: Social's bell
      shows one new row, "You moved up to Silver" (or stayed, or moved
      down), naming nobody, with a medal icon; tapping it opens the league.
      With Settings → Notifications → Leagues off, the next Monday writes
      no row.
- [ ] **The reveal on an iPhone.** Open the league after the result, from
      Together's row or the notice. Passing:
      the full-screen result opens once, with the new tier's badge, its
      light, and for a rise the rays and confetti; See your league closes it
      on the page and it does not come back. With Reduce
      Motion on, the badge fades in and nothing is thrown. At the largest
      text size the reveal scrolls rather than cutting off its buttons.
- [ ] **A session moves the standing.** In a group, finish a workout.
      Passing: within a minute the page's row reads one more session and
      moves, and Together's row says the new place; deleting the workout takes it back.
- [ ] **Leaving is immediate.** Leave the league from the page. Passing:
      the confirmation names what happens; afterwards the group's other
      members no longer see your row, `leagueMembers/{you}` is gone, and
      the next Monday does not place you.

## Home's week from one layout, and race week's count (TrainWk1 step 2, 2026-11-18)

Home's session card, week strip, day card, its Manage sheet and the
"tomorrow" line read `layOutWeek`: a lift whose day passes moves to the
next lift day and is never shown missed. Race week's planned lifts leave
out the lifts the app rests, in the app (`trainingWeek.ts`) and the
league (`functions/lib/leaguePlanned.js`, read on the member's own day by
`lib/leagues.js`). `layOutWeek.sim.test.ts` (Q56), `todaySession.test.ts`,
`WeekStrip.test.tsx`, `DayPeekCard.test.tsx` and
`leaguePlanned.cross.test.ts` cover the rules; these need a phone and the
release.

- [ ] **A missed lift on an iPhone.** On a TestFlight account that lifts
      Monday, Wednesday and Friday, skip Monday's lift and open Home on
      Tuesday. Passing: Monday's segment is bare, not dashed, and VoiceOver
      reads "lift moved to Wednesday"; tapping Monday says "Pull · moved to
      Wednesday" (or the plan's name); Wednesday's segment is outlined and
      its day card names the lift Train calls Up next, "moved from Monday";
      Friday's names the next one. The Home Screen widget's week draws the
      same seven segments.
- [ ] **Race week's count in the league (console).** After the release, a
      league member in race week saves a session. Passing: the deployed
      source of the session triggers carries `lib/leaguePlanned.js` with
      `liftsAsked`, and their standing's `planned` leaves out the lifts
      the app rested (three lift days with two rested count one), as
      Home's "of N sessions this week" does.

## Plan groups (Soc15, 2026-11-05)

How many people on Tropos are training for each race, `raceCohorts/{spaceId}`,
recounted (never incremented) by `onRaceGoalWritten`, on any write to
`users/{uid}` that sets, moves or clears a goal bound to a race space, and by
`dailyRaceCohortRecount` at 04:30 UTC for every race still ahead
(`functions/lib/raceCohorts.js`). The unit (`raceCohorts.test.js`,
`planGroup.test.ts`, `PlanGroupCard.test.tsx`, `SpacePlanGroup.test.tsx`),
rules (`firestore.spaces.rules.test.ts`) and emulator
(`integration/raceCohorts.test.js`) suites cover the logic; these need the
release, the console and a phone.

- [ ] **The release carries the rules, the index and the functions.**
      Passing: the Deploy production run's Firestore and Functions stages
      are green; the rules check (verify-production-rules) is green, and the
      deployed rules read back with `match /raceCohorts/{spaceId}` (read
      when signed in, no write); the readiness gate passes and the
      console's Indexes tab lists `users` (raceGoal.eventSpaceId,
      raceGoal.targetDate) as enabled; and the deployed-source check lists
      `onRaceGoalWritten`, with retries on, and `dailyRaceCohortRecount`,
      each with `lib/raceCohorts.js`. Cloud Scheduler shows
      `dailyRaceCohortRecount` at `30 4 * * *`, Etc/UTC.
- [ ] **The first night fills in every race.** The morning after the
      release, or straight away with Cloud Scheduler → Force run (safe to
      repeat: it counts again and stores the same numbers). Passing:
      `jobRuns/dailyRaceCohortRecount` records a success whose summary has
      `catalogue: true` and `races` equal to the races in
      `config/raceEvents` whose date is today or later; each of them has a
      `raceCohorts/{id}` document. Until this has run, a race nobody has
      changed a goal for since the release shows the cold-start line.
- [ ] **The count matches the console.** For one race people are training
      for: in the console, Firestore → `users`, filter
      `raceGoal.eventSpaceId == <id>` and `raceGoal.targetDate >=
<yesterday's date, UTC>`. Passing: the number of documents equals
      `raceCohorts/<id>.count`. Then, on a test account bound to that race,
      choose another listed race in the run-plan editor and save. Passing:
      within a minute the first race's count is one lower and the second's
      one higher, and both `updatedAt` values are newer.
- [ ] **No client writes a count.** From a signed-in browser console a
      `setDoc` on `raceCohorts/<id>` is refused, and a `getDoc` of it
      succeeds.
- [ ] **The card and the hero on an iPhone.** On a TestFlight account
      bound to a race with 3 or more people in its group. Passing: Social →
      Together → This week shows "You and N others are training for <race>"
      with the weeks to go and the race's photo, and opens the race's space,
      whose hero says "N people on Tropos are training for this race". At
      the largest text size the card's words drop under the photo, and the
      hero's words stay clear of Back.

## The live pulse (Soc15, 2026-11-05)

One line on Social's Feed, "Today: 14 sessions on Tropos", read live from
`pulse/{the viewer's local today}`. The count is written only by the
session create and delete triggers, once per session through
`users/{uid}/pulseCredits` (`functions/lib/pulse.js`), and both expire by
TTL eight days after the day starts. The unit (`pulse.test.js`,
`PulseLine.test.tsx`), rules (`firestore.pulse.rules.test.ts`) and
emulator (`integration/pulse.test.js`) suites cover the logic; these need
the release, the console and a phone.

- [ ] **The release carries the rules, the TTL policies and the
      functions.** Passing: the Deploy production run's Firestore stage is
      green, its "Wait for indexes and retention policies to be ready" step
      included; the console's Firestore → Time-to-live tab lists `pulse`
      and `pulseCredits` on `expiresAt` as Active; the rules check
      (verify-production-rules) is green; and the deployed-source check
      lists `lib/pulse.js` for `onWorkoutCreated`, `onRunCreated`,
      `onWorkoutDeleted` and `onRunDeleted`.
- [ ] **No client writes the pulse.** From a signed-in browser console a
      `setDoc` or `updateDoc` on `pulse/{today}` and a `getDoc` of your own
      `users/{you}/pulseCredits/{any}` are each refused, while a `getDoc`
      of `pulse/{today}` reads.
- [ ] **A session moves the count.** Finish a workout on a TestFlight
      build. Passing: within a minute the console shows `pulse/{today}`
      one higher, with `expiresAt` eight days after today's midnight UTC,
      and `users/{you}/pulseCredits/workout_{id}`; deleting the workout
      takes it back one and removes the credit.
- [ ] **The first day the line appears (owner step).** On the first day
      ten or more sessions are saved across Tropos. Passing: Social → Feed
      shows "Today: 10 sessions on Tropos" (or more) under the source
      control, the dot pulsing; with Reduce Motion on, the dot is still;
      Home shows nothing of it. Below ten the line is absent, not "Today:
      3 sessions". At the largest text size the line wraps under the dot
      rather than running off the screen.
- [ ] **Old days go.** Ten days after the first day with sessions (TTL
      deletes within about a day of `expiresAt`). Passing: that day's
      `pulse` document is gone, and so is every `pulseCredits` document
      whose `dateKey` is that day.

## The finish screens' reward and summary (DS4 call 3, 2026-11-07)

After a lift or a run, a first, a new best, a streak milestone or a
finished plan makes the finish screen the full-screen reward: the
session's drawing (or the run's map) in a light of the achievement's
colour, the session done, one figure in Archivo's wide heavy italic,
one sentence, Share and Done; confetti for a first, a best and a plan.
Every other session gets the same screen calm. The register is
`finishRegister` (`src/lib/finishMoment.ts`, unit-tested); the frames
are `finish-screens.capture.spec.ts`. These need a phone.

- [ ] **The display figure draws in the wide italic cut on the iPhone.**
      Finish a workout on a TestFlight build. Passing: the kg figure is
      the slanted wide Archivo of `built-finish-lift-*` in
      `docs/visual-audit/ds4-2026-11-07/`, not an upright or synthesised
      slant, and a five-figure total fits a 320 pt screen.
- [ ] **Confetti on a first and a best, none under Reduce Motion.** On a
      new account's first workout, and on a set heavier than a lift's
      best. Passing: confetti falls once as the screen opens, in purple
      for the first and gold for the best, and nothing falls with
      Settings → Accessibility → Motion → Reduce Motion on, or on a
      routine session.

## Train's layout and the one-row rule (DS4, 2026-11-08)

Train keeps its order (title, Lift/Run, the day strip, the session) with
the oversized blocks shrunk: the Lift/Run track is drawn 36 pt with its
44 pt tap area made of padding (`SegmentedControl size="sm"`), the day
strip is one 62 pt row, and the week's notices sit under the session card.
Home's hero picture shrinks by a third under a 20em hero width so Start
clears the tab bar on a 320 pt phone. Frames: `built-train-*` and
`built-home-320-*` in `docs/visual-audit/ds4-2026-11-07/`. These need a
phone.

- [x] **The small Lift/Run switch is easy to hit.** Superseded by #3863
      (15 Dec 2026): Train replaced the Lift/Run segmented switch with the
      unified hybrid week strip (`UnifiedTrainWeekStrip`).
- [ ] **Start is on the first screen on a small iPhone.** On an iPhone SE
      (or another 320 pt-wide model), open Home and Train on a lifting
      day. Passing: the whole Start button shows above the tab bar
      without scrolling, in both themes, with the system text size at its
      default.

## Holding a post's photo full screen (2026-11-09)

The full-screen photo viewer follows the finger: a sideways swipe drags
the strip with the next photo beside it, a pull down closes it with the
stage fading, two fingers pinch (1× to 4×), a zoomed photo pans, and a
double tap zooms in to where it landed or back out. The rules are in
`src/lib/photoGesture.ts`. The unit suites and a touch-driven browser run
cover the logic; only a phone shows how it feels under a real finger.

- [ ] **Swipe, pull, pinch and pan on an iPhone.** On a TestFlight build,
      open a post with three photos. Passing: the photo moves with the
      finger and the next one slides in beside it; a short slow drag
      springs back; the first and last photos give a little and spring
      back; a pull down shrinks the photo and fades the stage, and letting
      go closes it, while a push up does not; a pinch zooms about the
      fingers and a zoomed photo pans without turning; a double tap zooms
      in where it landed and a second one zooms back out. Nothing behind
      the viewer scrolls, and the tab bar never changes tab.
- [ ] **Reduce Motion.** With Settings → Accessibility → Motion → Reduce
      Motion on, repeat the swipe and the pull. Passing: the photo still
      follows the finger, and a turn or a close happens at once, with
      nothing sliding by itself.

## Pull to refresh, drawn (2026-11-09)

Food, Analytics and Social share one pull-to-refresh indicator
(`PullToRefreshIndicator`, driven by `usePullToRefresh`'s `pull`): a round
chip comes down from under the status bar with the finger, turning as it
comes, turns the brand colour once a release would refresh (with one
light haptic), holds with a spinner while the refresh runs and springs
away after. The unit suites and a touch-driven browser run cover it; only
a phone shows the haptic and how it sits under the notch.

- [ ] **Pull on an iPhone.** On a TestFlight build, at the top of Food,
      Analytics and Social, pull down slowly. Passing: the chip follows
      the finger from under the status bar, never under the notch at rest;
      one light tap is felt as it turns purple; letting go there shows a
      spinner until the page has refreshed; letting go before it springs
      back with nothing refreshed; pulling while scrolled down scrolls the
      page as before; and on Food, a sideways swipe on a meal row never
      starts a pull.

## An exercise row's long press on Train (2026-11-09)

Holding an exercise row on Train opens its menu (Replace, Remove, Move).
It cancelled on any movement at all, so a finger's tremor often stopped
it, and when it did open, lifting the finger could also open the
exercise's history under the menu. It now allows 10 px of drift and
swallows the tap that follows a fired press (`useLongPress`, the Quick
Add rows' rules). Touch only, so a phone shows it.

- [ ] **Hold an exercise row.** On a TestFlight build, on Train's lift
      day, hold an exercise row for half a second without trying to keep
      perfectly still. Passing: one medium haptic and the menu opens, and
      the exercise's history does not open behind it; a quick tap still
      opens the history; starting a scroll on a row never opens the menu.

## A session opens its own page (TrainWk1 step 3, 2026-11-18)

A lift's session (`/program/lift/:day`) and a run's (`/program/run/:date`)
are pages of their own under Train, sharing Train's programme engine.
Train's Lift tab still draws the lift's session under its day strip; the
run card's ⋯ now opens the run's page where it opened the day's sheet, and
an action there (Mark as done, Skip, Move, Restore) goes back to Train on
that day. Unit tests render both pages; the iOS back gesture and the
offline case only a phone shows.

- [ ] **Back from a run's page.** On a TestFlight build, on Train's Run
      tab, tap the ⋯ on a planned run's card, then swipe back from the
      left edge. Passing: Train's Run tab, the same day selected, with no
      skeleton flash on the way in or out.
- [ ] **A change made offline shows on Train.** In flight mode, open a
      run's page from its ⋯ and tap Skip this run. Passing: Train shows the
      run skipped at once, and the skip holds once the phone is back
      online.

## The water tile on the compositor (2026-11-09)

Home's water tile no longer animates on the main thread: each wave is
drawn once and slid by `Element.animate`, the bubbles are `Element.animate`
of transform and opacity, and the fill rises by `translateY`. Measured in
headless Chromium at 6x CPU slowdown, the idle tile went from about
290 ms of main-thread work a second (30 layouts) to about 96 ms (none);
WebKit on a phone hands these animations to Core Animation, which only a
device shows.

- [ ] **The water still looks alive on an iPhone.** On a TestFlight build,
      log a drink from Home with three or more glasses already in. Passing:
      the surface stands up and settles as the fill rises, the two waves
      drift at different speeds with no visible seam or jump as they loop,
      bubbles rise and fade, and with Settings → Accessibility → Motion →
      Reduce Motion on the surface is still and there are no bubbles.
- [ ] **It costs nothing visible.** With Instruments' Core Animation (or
      Safari's Web Inspector Timelines over the device), sit on Home for
      10 seconds with the water tile on screen. Passing: no repeating
      layout or paint entries from the water tile.

## The league turn runs again until it finishes (2026-11-10)

`weeklyLeagueTurn` used to run once, at Monday 12:15 UTC. Cloud Functions do
not retry a scheduled function, so a run cut off part way (the 540 s
timeout, one failed write) left that week with no groups. It now runs at
quarter past every hour until the end of Monday UTC; a run after the week
has finished reads `leagueWeeks/{weekKey}.finishedAt` and stops. Only the
console shows the schedule that deployed.

- [ ] **The schedule deployed.** After the release that carries this, open
      Cloud Scheduler for `adaptive-fitness-af8bb` and find the
      `firebase-schedule-weeklyLeagueTurn-…` job. Passing: its frequency
      reads `15 12-23 * * 1` in `Etc/UTC`.
- [ ] **A Monday's later runs stop at once.** On the first Monday after
      that release, open `jobRuns/weeklyLeagueTurn` after 13:15 UTC.
      Passing: `lastOutcome` is `ok` and `lastSummary.alreadyFinished` is
      `true`, with `leagueWeeks/{that Monday}.finishedAt` set from the
      12:15 run.

## Touches that end early, or never end (2026-11-10)

#3131 fixed how a few gestures treat a finger that lets go early, stays
down, or is taken by the system: on a phone a released press fires
pointerup, then pointerleave, then click, and an incoming call or a
system gesture ends a touch with touchcancel instead of touchend. The
unit suites replay those orders; only a phone fires them for real.

- [ ] **Let go of Hold to finish halfway.** On a TestFlight build, during
      a run, press Hold to finish and let go before the ring fills.
      Passing: the ring empties and the run carries on; a full hold still
      finishes it.
- [ ] **A long press held on.** Hold an exercise row on Train for a full
      second before lifting, and hold a saved food under Food's Log again
      for a second. Passing: Train's menu opens and the exercise's history does
      not; the food is removed (with Undo) and nothing is logged.
- [ ] **Pinch, then tap.** Open a post's photo, pinch it bigger, lift one
      finger and then the other without moving it, then tap once. Passing:
      the photo stays zoomed; a second quick tap zooms it back out.
- [ ] **A touch the system takes.** Start a pull to refresh on Food, or a
      swipe on an exercise row in the programme editor, and with the finger
      still down pull Control Centre or take a call. Passing: the pull
      chip goes back up with nothing refreshed, and the row slides home.

## Together leads with your race; challenges show their medals (2026-11-10)

Soc16: Together opens on the person's race (`RaceHero`) when their goal is
bound to a race ahead, then This week, Circles and Discover. A challenge's
picture is its medal (`ChallengeMedalBand` on the weekly card and in a
challenge's sheet, `MedalArt` on every row), not a photograph. The medals
are SVG with an illustration inside; how WebKit draws them at row size is
for a phone to show.

- [ ] **The race leads.** On a TestFlight build, with a race goal bound to a
      race ahead (Settings → Run plan, a race picked from the list), open
      Social → Together. Passing: the race's photo fills the first card with
      its name, "Your race · N weeks to go", its date and place, and the
      words readable over the photo at Settings → Accessibility → Larger
      Text; tapping it opens the race's space. With no race goal, the
      weekly challenge's card is first.
- [ ] **The medals read.** On the same build, look at the weekly challenge
      and at a challenge row in This week and in Discover, then tap one.
      Passing: each shows a ribbon and a coin with its figure (not a blank
      or a broken image), sharp at its small size on the row and large in
      the sheet, in both light and dark mode.

## Lit edges, chips and cut tracks on a phone (DS6, 2026-11-10)

Affects: the dark theme's card edge (`--ds-shadow-card`), the pills'
(`chip-edge` on the muted and tinted buttons and the streak chip) and the
tracks cut into a card (`track-cut`: Home's week segments and This week
bars, the performance ring, and the bars on Train, History and Social).
The captures in `docs/visual-audit/ds6-2026-11-10/` are the real
components on a desktop Chrome; a hairline of light at 6 to 9% is the kind
of thing a phone's screen and WebKit decide.

- [ ] **The edges show.** On a TestFlight build in dark mode, open Home.
      Passing: each card has a thin lighter line along its top edge, the
      streak chip and the "Swap" style pills have one too, and no card has
      a doubled line. At the lowest screen brightness the cards still part
      from the page.
- [ ] **The edges reach every card (2026-11-18).** In dark mode, open
      Settings and a few of its sections, Social's People, a profile's
      followers, Progress (the charts and PRs), the badges, a run's setup,
      a Circle, the league's standings and a challenge card. Passing:
      every card and tile has the thin lighter line along its top (on a
      challenge card, over the medal band too), none has both a grey
      outline and the line, a chosen option keeps its coloured outline,
      and in light mode they look as they did.
- [ ] **A tinted card keeps its fill (2026-11-21).** Open Progress's
      personal records.
      Passing: the Running and Lifting bests cards are cards in both
      themes (white on light, the card's grey on dark, with the line
      along the top), the same radius and shadow as the records table
      beside them.
- [ ] **The tracks read as slots.** On Home, the week's rest days and the
      empty part of each This week bar are darker than the card, and a
      day's colour or a bar's fill stands out more than before. Tap a day:
      its white selection ring is drawn round the segment. Passing: an
      empty bar ("0 of 1") can still be seen end to end.
- [ ] **Focus is not lost.** With a keyboard attached (or on the web
      build), Tab to a "Swap" style pill in dark mode. Passing: the purple
      focus ring shows, with the pill's edge still under it.

## The tab bar's rim, the fade under it and Reduce Transparency (DS6 step 3, 2026-11-18)

Affects: the tab bar on every tab (`.bottom-nav-frost`, the new
`.bottom-nav-frame::before` fade) and Reduce Transparency, which WebKit
cannot see by itself and now reaches the page through the app's own
`AccessibilityPrefsPlugin` (`src/lib/reducedTransparency.ts`). The
captures were the real tab bar in a harness page on a desktop Chrome; a
phone's safe area, its blur and its brightness are for a phone to show.

- [ ] **Nothing reads below the bar.** On a TestFlight build, scroll Home,
      Food and Social so text passes under the tab bar. Passing: no words
      can be read in the gap under the bar or over the home indicator, the
      bar's upper half still shows a frosted blur of what passes behind,
      and every tab can be tapped where it could before.
- [ ] **The rim shows.** In dark mode at the lowest screen brightness,
      look at the bar over a card and over the bare page. Passing: a thin
      lighter line runs along the bar's top edge, as on the cards.
- [ ] **Reduce Transparency.** Settings → Accessibility → Display & Text
      Size → Reduce Transparency on, then back to Tropos without closing
      it. Passing: the bar is solid with no blur. Turn it off and return:
      the bar is frosted again, with no relaunch.
- [ ] **An older iPhone.** On iOS 15, 16 or 17, if one is to hand, scroll
      under the bar. Passing: the tab names are as readable as on iOS 18,
      blur or no blur.
- [ ] **Frames.** Scroll a long Social feed quickly. Passing: the bar and
      the page move without stutter. If they stutter, the bar goes back to
      solid with its rim (DS6's named risk).
- [ ] **Bold Text (24 December 2026).** Same screen, Bold Text on, then back
      to Tropos: words turn heavier on every screen within a second, and turn
      back when it is switched off. Nothing is cut on Home, a workout or
      Settings.
- [x] **Still blurred under Reduce Transparency (follow-up, not a
      check).** With the setting on, these kept a backdrop blur, since
      they predate the attribute: a Space's hero chips (`Space.tsx`,
      `SpacesDirectory.tsx`), a post's comment bar
      (`ActivityPostComments.tsx`) and the run map's chips
      (`RouteFollowChip`, `GpsSignalChip`, `BackToStartChip`,
      `GhostDeltaChip`, `RunMap.tsx`). Done 2026-11-21 with the
      `transparency-reduce:` variant, which also reached a run's Back and
      Replay, Run summary's Back and the plan editors' sticky footers.
      History's chip row had already gone (Hist5).
- [ ] **The chips and bars go solid too.** With Reduce Transparency on,
      open a Space with a cover photo, Spaces' directory, a saved run's
      map (Back and Replay), Run summary, a post's comments, the lift and
      run plan editors (scroll so the footer sits over content), and
      start a run with a route and a previous run to chase. Passing:
      every chip over a photo or the map is solid black with its words
      clear, the map's zoom and compass are the card's colour, and the
      sticky bars are the page's colour, with nothing showing through;
      off route, the route chip is solid amber. Turned off again without
      relaunching, they are frosted again.

## Motion 14 under every animation (2026-11-11)

Affects: every screen. `framer-motion` went from 12.40 to 14.6, two major
versions (#2965). Its upgrade guide lists nothing breaking for this app:
13.0 drops an optional dependency the app never installed, and 14.0 has
no breaking change. The unit suite passes on it. What no test here sees
is how a spring, a sheet or a layout change feels on a phone, so these
are checked on the first TestFlight build that carries it.

- [ ] **Sheets and drawers.** Open and drag shut a bottom sheet (the
      day's sheet from Home's week, the weight sheet, the share sheet).
      Passing: each follows the finger, settles without a jump, and
      closes on a flick as it did.
- [ ] **A workout's moving parts.** Start a lift, tick a set, let the
      rest timer run out, reorder two exercises by dragging, finish.
      Passing: the set's tick, the docked rest card, the reorder and the
      finish screen's entrance all play once and end where they should.
- [ ] **Home and the tab bar.** Switch tabs quickly, pull Home to
      refresh, tap a day on the week strip. Passing: no card flashes in
      from the wrong place, the day's card opens in place, and the tab
      bar's selection moves without a flicker.
- [ ] **Reduce Motion.** With Reduce Motion on in iOS Settings, repeat
      the first check. Passing: sheets and screens still appear and
      close, with a fade in place of the slide.

## Glass toasts, and the sheet's lit rim and handle (DS6 step 4, 2026-11-18)

Affects: every toast (`ToastProvider`: the card's colour at 94% on
light and 90% on dark over a static blur, the lit edge on dark) and every
sheet (`BottomSheet`, the sheets that draw their own handle, and Train's
plan options sheet: a hairline of light along the top on dark, and a grab
handle in the secondary grey at 45%). Sheets stay solid: a blur under
them measured as nothing. The captures were the real components in a
harness page on a desktop Chrome at 1x, the scale at which it draws a
backdrop blur.

- [ ] **A toast over a busy screen.** On a TestFlight build, delete a meal
      on Food so its Undo toast shows over the diary, in both themes.
      Passing: the toast's words read as clearly as before, what is behind
      it shows only as a soft blur, and in dark mode a thin lighter line
      runs along its top edge.
- [ ] **Two toasts.** Trigger two toasts in a row (a deleted meal, then
      another). Passing: the one behind does not show through the front
      one's words.
- [ ] **An older iPhone.** On iOS 15, 16 or 17, if one is to hand, show a
      toast. Passing: it reads as well as on iOS 18, blur or no blur.
- [ ] **Reduce Transparency.** With it on (Settings → Accessibility →
      Display & Text Size), show a toast. Passing: the toast is solid.
      This needs #3398's plugin on the build.
- [ ] **Sheets.** Open the streak's sheet from Home and an exercise's
      menu in a workout, in dark mode. Passing: a thin lighter line
      follows the sheet's rounded top, no sheet shows two lines there, and
      the grab handle can be seen in both themes.

## Food leads with the calorie wheel (Food11, 2026-11-11)

Affects: the Food page (`Food.tsx`, `FoodHeroCard`, `CalorieRing`,
`FoodWeekStrip`, `FoodMacroRow`, `FoodComposerCard`,
`FoodLogFlight`) and Home's food card, which draws the same wheel. The
captures in `docs/visual-audit/food-2026-11-11/` are the real components
in a desktop Chrome on the emulator. A phone decides the rest: the
keyboard, the safe areas, Dynamic Type, and how the flight runs in
WKWebView.

- [ ] **The first screen.** On a TestFlight build, open Food on an iPhone
      13 mini or an SE in Display Zoom. Passing: the wheel, Details, the
      week's bars, the macros and the whole composer field (the camera at
      its end included) are above the tab bar without scrolling.
- [ ] **The wheel fills.** Log a food on a day with nothing logged.
      Passing: the wheel starts as a grey track and grows by what was
      logged, in both the "left" and the "logged" view (tap the wheel to
      switch); the number alone changes between the two. Home's food card
      shows the same arc.
- [ ] **Over the target.** On a day over its target, the second lap is a
      deeper orange and its head stands clear of the first lap by a thin
      line of the page's colour. Passing: the two laps can be told apart
      at arm's length, in light and in dark.
- [ ] **The flight.** Log a food by typing, and again from the Log again
      list. Passing: its drawing rises from the field to the end of the
      arc and the arc then grows, in about half a second, with no stutter
      and no jump of the page; the keyboard stays up and the next food
      can be typed straight away. Scroll the wheel off the screen and log
      again: nothing flies. Edit a meal, delete one, and log on
      yesterday: nothing flies.
- [ ] **Reduce Motion.** With Settings → Accessibility → Motion → Reduce
      Motion on, log a food. Passing: nothing flies, and the wheel and
      the macros are at their new figures at once.
- [ ] **The meal comes from the clock.** The field has no meal control
      (11 November 2026). Log a food before 10:00, another after 15:00
      and a third after 17:00. Passing: the rows read Breakfast, Snacks
      and Dinner. Leave Food open across 10:00 or 15:00, come back to
      the app and log: the row reads the meal for the time it is now,
      not the time Food was opened. Tap a row and move it to another
      meal: the row's caption follows, and nothing else changes.
- [ ] **The camera in the field.** Tap the camera at the end of the
      field. Passing: the scanner opens, growing out of the camera; a
      thumb finds it without looking (its tap area is 48 pt); the orange
      camera can be made out on the light field in daylight. Type a few
      words and tap the send arrow, then the camera: each does its own
      thing and neither fires the other.
- [ ] **The field while typing.** Type a long line ("200g chicken and
      rice with a side salad"). Passing: the pencil has gone, the text
      wraps inside the field, the field grows with it, and the send arrow
      and the camera stay level with the field's middle. On an SE in
      Display Zoom the field is still one row, and it does not change
      height when it is tapped.
- [ ] **Larger text.** At the largest standard text size and at the
      largest accessibility size, open Food. Passing: the header row, the
      wheel's label (it may wrap inside the ring), the week, the macros
      (they stack) and the composer (one row: the pencil, the text and
      the camera) all fit the screen, with nothing cut off and no
      sideways scroll.
- [ ] **The usual foods follow the meal.** With a history of breakfast
      and lunch foods, focus the field before 10:00, then again between
      10:00 and 15:00. Passing: each list leads with that meal's foods,
      and logging one does not reshuffle the list on screen.
- [ ] **The Pro scan demo shows this page.** On a free account tap the
      camera in Food's field and watch the demo in the Pro offer through
      twice, then open Upgrade and watch it there. Passing: the Food
      page in the drawn phone has no title, the wheel on the page with
      its target in the label, the week as bars, and one field with the
      camera inside it and no meal control. After Log, the food's
      picture rises from the field to the wheel, the wheel, the week and
      the macros take the meal, the earlier diary rows move down for the
      new one, and nothing stutters. With Reduce Motion on it is the
      result sheet, still.

## The mark is a T whose stem rises (DS7, 2026-11-11)

Affects: the app icon in its three modes, the launch image and the launch
animation (`LaunchSplash`), Home's header mark (`BrandMark`), the guide's
face (`GuideMark`), the sign-in screens' logo and the mark on share cards.
The icons and the launch image were regenerated and looked at as files;
the launch animation never shows under automation, so only a phone shows
the handover.

- [ ] **The icon.** Install a TestFlight build made after the merge.
      Passing: the home screen shows the white T on purple; with the home
      screen set to Dark it is the purple T on a dark tile, and set to
      Tinted it takes the tint. Spotlight, Settings and a notification
      show the same T, and the gap under the bar is still open at the
      smallest of them.
- [ ] **The launch.** Force-quit and open the app three times. Passing:
      the launch image is the purple bar alone, a little above the middle
      of the screen; the stem rises into it without the bar moving or
      changing size as the image hands over; the whole mark then flies
      into Home's header and lands on the header's mark with no jump.
- [ ] **A slow start.** Open the app on a poor connection. Passing: once
      the stem is in, the mark breathes until the app is ready.
- [ ] **Reduce Motion.** With Reduce Motion on, open the app. Passing:
      the stem fades in where it stays, nothing breathes or flies, and
      the overlay fades.
- [ ] **A share card.** Share a run and a medal. Passing: the small mark
      in the card's corner is the T, in the card's colour.

## The finish's figure, the card's lockup (2026-11-22)

Affects: the finish screens' one figure (`.ds-display-finish` in
`FinishHero`: lift, run and circuit), the share card's hero figure and its
foot (`ShareCardRenderer`: every template, and so `PublicPost`'s card), and
the lift finish's New bests list, which leaves out a session's one best
when the line above it says it. Captured in Chromium from a harness of the
real components at 393 and 320 px; the share card was never rasterised by
`html-to-image` in WebKit. This replaces the last row of the DS7 section
above: the card's mark now sits in the lockup, purple on every card.

- [ ] **The finish on a phone.** Finish a lift with one new best, then one
      with two. Passing: the total is about half the screen's width, not
      wider than the drawing above it; with one best the screen says it
      once, in the gold line, and under it is what comes next; with two,
      New bests lists both.
- [ ] **A share card on the phone.** Share the lift as a Story and as a
      Square on Brand, Dark, Clear and Photo, and post the Clear one over
      a bright photo in Instagram. Passing: the foot reads "Tropos" beside
      the purple T, about a quarter of the card wide, with your name and
      the date at the right; on Clear the T and the words keep a dark edge
      over the bright photo; on Photo the foot is dark enough to read
      whatever the photo; a long display name ends in "…". A best's
      sentence on the card names no one ("Rowed 35 kg × 8, a new best by
      2.5 kg."), while the finish screen still says "You rowed".

## The welcome shows your week, and sign-in a lifter who faces you (DS8, 2026-11-11)

**The welcome rows below are replaced** by "The welcome stands on
photographs of athletes" (DS9, 2026-11-12) further down: the example week
is gone. The sign-in rows still apply; their button names now read "Sign in".

Affects: `Login.tsx` (the welcome, sign-in and sign-up), `WelcomePreview`,
`SignInFigure`, `AuthLockup` and the `.ds-auth-*`, `.welcome-*` and
`.signin-*` styles. Captured in Chromium at 393 and 320 px and measured for
overflow at 100%, 135% and 200% text; WebKit on a phone has not drawn them.

- [ ] **The welcome on a phone.** Delete the app, install a build made
      after the merge and open it. Passing: the lockup is clear of the
      status bar; the week card, today's card and the target card are all
      whole above "Get started"; the three cards rise in once and the ring
      draws; nothing reaches past either edge of the screen.
- [ ] **Sign-in on a phone.** Tap "Sign in". Passing: the lifter
      appears at once (the drawing is in the app, not fetched), presses the
      bar twice and rests with it overhead; "Welcome back" is on one line
      beside it; the screen fits from the lockup to "Sign up" without
      scrolling on a 6.1 inch phone.
- [ ] **Across the forms.** Tap "Sign up", then "Sign in". Passing: the
      heading changes and the lifter does not start its rep again.
- [ ] **The keyboard.** Tap Email. Passing: the field is above the
      keyboard, and the page scrolls so "Sign in" can be reached.
- [ ] **Reduce Motion.** With Reduce Motion on, open the welcome and
      sign-in. Passing: the cards are in place with no rise, and the lifter
      stands still.
- [ ] **Larger Text.** Set Larger Text to its largest standard size and
      open both. Passing: the words grow and wrap, the picture keeps its
      size, and nothing is cut off or leaves the screen.
- [ ] **iOS 15.** On a phone or simulator on iOS 15.4 to 15.8, open both.
      Passing: the picture's cards are sized and placed as on a current
      phone (they are measured from the screen, since iOS 15 has no
      container query units).

## The score is shown once, on Analytics (Trim1 calls 5 and 6, 2026-11-11)

The Performance page is gone. The score sits in a ring on the card at the
top of the Analytics overview, and "Score details" under it opens in place
what the page held. The unit suites cover the words, the colours and the
links; these need a phone.

_Note 2026-11-15 (App1 Q10, Q16): the ring with the score, the six-week
line and the training load's range pills described below have moved or
gone. The ring is now the first card inside Score details, the six-week
line and the load chart are gone, and the lead is the verdict over the
bars. "The score in one place, one load model" below has the current
checks; the link and tooltip rows here still apply._

- [ ] **The ring holds its score at the largest text size.** With the
      phone's text size at its largest, open Analytics. Passing: the score
      sits inside the ring with room around it, the words wrap under the
      ring instead of beside it where they no longer fit, and nothing runs
      past the card.
- [ ] **Score details opens where you are.** Tap Score details. Passing:
      the page does not jump, the six-week line gives way to the twelve-week
      chart, and the training load's range pills change its curve. Tap it
      again: the page closes back to the card.
- [x] _(Retired 2026-12-19: Compat1 keeps no code for links from older builds before the first release, so this address now opens the overview with Score details closed; `?score=details` holds it open.)_ **A saved link still lands.** Open `/history#performance` and
      `/history?view=performance` (a bookmark, or a link from before).
      Passing: each opens the overview with Score details open.
- [ ] **The tooltip opens on a tap.** Tap the small "i" beside
      Performance. Passing: the explanation opens, reads in both themes,
      and a tap elsewhere closes it.

## Badges and medals are one shelf, on the profile (Trim1 call 3(c), 2026-11-11)

Analytics' Badges tab is gone. A profile shows badges above medals, and on
your own "See all" opens the whole badge collection in place. The unit
suites cover the fold, the links and who sees what; these need a phone.

- [ ] **From the streak.** On Home tap the streak chip, then "See your
      badges". Passing: your profile opens with the Badges heading at the
      top of the screen and the whole collection open under it.
- [x] _(Retired 2026-12-19: Compat1 keeps no code for links from older builds before the first release, so this address now opens Progress's overview; Home's streak sheet links to the profile's `?badges=all`.)_ **A saved link to the tab.** Open `/history?tab=badges`. Passing: it
      lands on your profile with the collection open, and Analytics shows
      two tabs, Analytics and Bests.
- [ ] **Open and close.** On your profile tap "See all", then "Show
      fewer". Passing: the collection opens where it is, the page does not
      jump, and closing returns the newest four.
- [ ] **Someone else's profile.** Open another person's profile.
      Passing: their newest badges and their medals, and no "See all" on
      the badges.
- [ ] **Larger Text.** With the phone's text at its largest, open the
      collection. Passing: the three streak figures and the badge tiles
      wrap inside the screen, and nothing is cut off.

## Settings lists the two plan editors; four pages fold away (Trim1 calls 2 and 7, 2026-11-11)

Affects: the Settings list (ten rows, from twelve), Lift plan (the rest
timer's two controls and Reset programme at its foot), Run plan, Account (the plan, AI usage, the three exports and recently deleted
meals), and four routes that are now redirects (`/settings/training`,
`/settings/workout-prefs`, `/settings/subscription`, `/settings/data`).
Captured in Chromium at 393 and 320 px; a phone has not drawn them.

- [ ] **Back from the editors.** Settings → Lift plan, then swipe back
      from the screen's left edge; the same from Run plan. Passing: each
      returns to the Settings list, not to a blank or a third page.
- [ ] **Reset programme, at the foot of Lift plan.** Scroll Lift plan to
      its end and tap Reset programme. Passing: the confirmation opens
      over the page with Cancel first; Cancel leaves the plan as it was.
- [ ] **The rest timer, where it now lives.** On Lift plan, switch
      Auto-start rest timer off, start a workout and finish a set.
      Passing: no timer starts. Switch it back on and it does.
- [ ] **Voice cues, where they now live.** On Settings › Coach voice (its own
      row since 23 December 2026), switch Runs off and open a run's setup.
      Passing: its Run controls line reads "Voice cues off".
- [ ] **The plan on Account.** On a free account, Settings shows "Free"
      on the Account row; Account's first card opens the Pro page. On a
      trial it reads the days left.
- [x] _(Retired 2026-12-19: Compat1 keeps no code for links from older builds before the first release, so this address now opens Home; Lift plan is `/settings/lift-plan`.)_ **An old link.** From Safari or a note, open a saved link to
      `/settings/training` in the installed app. Passing: Lift plan
      opens.

## A sport added or removed in Lift plan and Run plan (TrainWk1 step 6a, 2026-11-18)

Affects: Settings → Lift plan for someone with no lift days (Add lifting,
setup's three lifting questions, one a screen), Settings → Run plan for
someone with no running (Add running: setup's running question, then the
goal cards with the 30-minute goal offered), and Stop lifting and Stop
running at each editor's foot with one confirmation. Unit tests and the
journey run them on the web; a phone has not drawn them.

- [ ] **Add lifting on a phone.** As a runner, open Settings → Lift plan.
      Passing: it opens on "How often will you lift?" with Continue above
      the tab bar, not under it or the home indicator; Back and Continue
      stack at the largest text size; Add lifting saves and the page turns
      into the lift plan editor.
- [ ] **The runs keep their days.** Before adding lifting, note the runner's
      run days on Home's week. After, passing: the same days are run days,
      and the lifts sit on the others.
- [ ] **Add running on a phone.** As a lifter, open Settings → Run plan,
      choose New to running. Passing: "30 minutes without stopping" is
      chosen, Add running saves, and Train's Run tab shows the goal's
      first runs.
- [ ] **Add running as someone who runs.** On a plan of three lifts, open
      Settings → Run plan and choose Regular runner. Passing: "Ongoing
      plan" is chosen, Add running saves, and Home's week reads lift, run,
      lift, run, lift, rest, run from Monday.
- [ ] **Stop running, then Stop lifting.** On a hybrid with no race, tap
      Stop running. Passing: the confirmation opens over the tab bar,
      Cancel changes nothing, Stop running takes the run days off Home's
      week and every saved run stays in Progress. Then Lift plan's foot
      reads "Your plan is lifting only. To stop lifting, add running
      first." with no Stop lifting.
- [ ] **Train the morning after a lift.** Finish a lift on Train, tap
      Done, and leave the app on Train in the background overnight.
      Passing: the next day, bringing the app back lands Train on the next
      lift with Start workout; the same day, it still shows the lift just
      finished as Completed.

## A short plan pairs its last lifts as supersets (Lift22, 2026-11-12)

Affects: new plans of 30 and 45 minutes past beginner (`planSupersets.ts`,
`sizeSessionsToTime`), the session clock (`estimateSessionSeconds`), a
session's opening supersets (`sessionPrescription`) and Train's day list
(`SupersetBlock`). Unit-tested and captured in Chromium from the app's own
components; no signed-in account has drawn Train on a phone.

- [ ] **A new 45-minute plan.** Reset the programme at 45 minutes,
      intermediate, four days or more. Passing: Train shows at least one
      day with a "Superset" block of two lifts, the block's line reads
      "One set of each, then rest", and the day's minutes are 45 or under.
- [ ] **The pair in the workout.** Start that day. Passing: the first
      lift of the pair reads "Superset with" the second, finishing a set
      of it moves to the second, and the rest timer runs after the second.
- [ ] **Splitting it.** Open the first lift's "…" and tap "Remove from
      superset". Passing: the two run as straight sets for the rest of the
      session, and Train still shows the pair after Finish.
- [ ] **An hour's plan.** Reset at 60 minutes. Passing: no day shows a
      "Superset" block.

## Train says when a lift day runs past its length (slice 4, 2026-11-12)

Affects: Train's Lift tab, under the day's card (`OutgrownDayNotice`), and
the lift plan editor's save, which now shares its builder input and its
refusal wording with Train's rebuild (`liftPlanRebuild.ts`). Captured from
the components in Chromium at 393 and 320 px; a phone has not drawn it, and
no rebuild has gone through the deployed `configurePlan` yet.

- [ ] **The owner's Pull A.** On the plan with the 12-lift Pull A, open
      Train on that day. Passing: under the card, "Pull A takes about N
      min" with N the card's own minutes, and "Your sessions are 45 min."
- [ ] **Rebuild for 45 min.** Tap it, then Rebuild. Passing: a toast says
      the lift days were rebuilt; every day's card reads 56 min or less;
      the week number in the header is unchanged; a day done this week
      still shows done, and its session still opens from it; the deadlift
      and the other lifts the new days hold keep their weights.
- [ ] **Cancel rebuilds nothing.** Tap Rebuild for 45 min, then Cancel.
      Passing: the days are as they were.
- [ ] **Keep this day.** On another long day, tap Keep this day. Passing:
      the notice goes; close and reopen the app and it stays gone; add a
      lift to that day and it comes back.
- [ ] **Not on a done day, nor in a past week.** Open a done day and a
      day of a past week. Passing: no notice on either.
- [ ] **Offline.** Turn on airplane mode and tap Rebuild. Passing: an
      error toast, and the plan unchanged once back online.

## The deadlift's card faces the person (2026-11-12)

Affects: the deadlift's card picture (Home's hero on a day it leads, Train,
the exercise rows), now drawn from the front
(`docs/exercise-art/cutout-sources/deadlift.json`), and Home's animation for
it, made again from the front the same day
(`docs/exercise-art/motion/README.md`). The form guide keeps its six frames
drawn from behind. Checked in Chromium at 393 px in both themes; no phone
has drawn it.

- [ ] **Home on a deadlift day.** On a day whose plan starts with the
      deadlift (Pull A), open Home. Passing: the hero shows the athlete from
      the front with the bar on the floor, plays the lift from the front
      for about five seconds (floor, lockout, back to the floor), and stops
      on the card with no jump.
- [ ] **The form guide is unchanged.** Open the deadlift's form guide in a
      workout. Passing: the six frames from behind, as before. (Other lifts'
      guides move since 23 December 2026; the deadlift's does not.)
- [ ] **Reduce Motion.** With Reduce Motion on, open Home on a deadlift
      day. Passing: the front-view card shows and nothing moves.

## The welcome stands on photographs of athletes (DS9, 2026-11-12)

Affects: the welcome in `Login.tsx`, `WelcomePhotos.tsx`, the photographs in
`src/assets/welcome/` and the `.welcome-*` styles. Captured in Chromium at
393, 375 and 320 px in both themes and at 1.35x and 2x text; WebKit on a
phone has not drawn it, and nothing here can film a cold start.

- [ ] **The first photograph on a cold start.** Delete the app, install a
      build made after the merge, and open it on mobile data. Passing: the
      first photograph (a woman sprinting) fades in within about a second,
      with no white flash; the lockup is clear of the status bar; the
      headline, Get started, Sign in and the links sit at the foot on the
      dark ground.
- [ ] **The fade.** Wait on the welcome. Passing: a new photograph fades in
      every four or five seconds, five in all, then the first again; the
      words never move; faces stay clear of the headline on a 6.1 inch
      phone and on an iPhone SE.
- [ ] **Away and back.** Switch to another app for a minute and back.
      Passing: the photographs carry on from where they were, with no jump.
- [ ] **Reduce Motion.** With Reduce Motion on, open the welcome. Passing:
      the first photograph only, still.
- [ ] **Light mode.** With the phone in light mode, open it. Passing: the
      same as dark, light words on the photographs.
- [ ] **Owner to-do (optional): the word on one strap.** One sports-bra
      strap in the third photograph (three women running) carries the word
      "RUN", about 3 px tall on a phone. It is a word, not a brand, and can
      stay. To remove it: open `93-lfDpgAP5_Ao.jpg` from the welcome
      originals zip in Photos on an iPhone, use Clean Up on the strap, and
      send the result; the next session swaps it into
      `src/assets/welcome/welcome-3-crew.webp` and its manifest.

## The welcome's logo in white, and two photographs replaced (2026-11-30)

Affects: the welcome's lockup (`.welcome-lockup` in `components.css`, the
top shade in `.welcome-photos::after`), the website header over Home's
photographs (`website.css`), and `welcome-4-overhead.webp` and
`welcome-5-underpass.webp` in `src/assets/welcome/` (`welcomePhotos.ts`).
Captured in Chromium at 393 and 375 px; Chromium has no status bar, so on a
phone the lockup sits 47 to 59 px lower, further into each photograph.

- [ ] **The logo on every photograph.** On a 6.1 inch iPhone, wait on the
      welcome through all five. Passing: the white mark and "Tropos" read
      at a glance on each, the underpass runner's pale sky included, with
      no dark patch around them; the top shade is gone well above every
      face.
- [ ] **The iPhone SE.** The same on an SE. Passing: the barbell's ends
      and the runner's head are in frame, clear of the logo and the
      headline.
- [ ] **troposfit.com on a phone.** Open the website's Home on a phone.
      Passing: the header's mark is white beside the name over the
      photographs, and purple on the plain pages.

## The welcome opens whenever no one is signed in, and sign-in's lifter shows on iPhone (DS9 STATUS, 2026-11-15)

Affects: `Login.tsx` (which screen a signed-out visit opens on, and
`returningDevice` on `auth_screen_viewed`), `SignInFigure` and the
`.signin-figure` style. The lifter's fault was measured in WebKitGTK 2.52 on
Linux (the box 0 by 176 px before, 121 by 176 px after) and in Chromium (121
by 176 px both times); no iPhone has drawn the fix.

- [ ] **Signed out, the photographs.** On a phone that has had an account,
      sign out from Settings → Account. Passing: the welcome opens, with the
      photographs fading from one to the next, "Get started" and "Sign in"
      under them.
- [ ] **Sign in, the lifter.** Tap "Sign in". Passing: "Welcome back", and
      beside it the lifter, about a third of the screen's width, pressing
      the bar in its soft purple light; no thin oval at the screen's right
      edge. (Its "Get started" now opens setup, A6; sign-up is Save your
      plan at setup's end.)
- [ ] **After deleting an account.** Delete a test account from Settings →
      Account. Passing: the app opens on Sign in with "Your account and all
      data have been deleted." above the buttons; close and reopen the app,
      and it opens on the welcome.
- [x] **The funnel in GA4 DebugView.** Sign out and back in on a phone that
      has had an account. Passing: `auth_screen_viewed` with
      `screen: welcome` and `returningDevice: true`, then `screen: sign_in`.
      To read the first rung in reports, register `returningDevice` as an
      event-scoped custom dimension (Admin → Custom definitions).
      Superseded: since 2026-11-23 Google Analytics hears nothing on the
      welcome or sign-in after a sign-out until the agreement is shown, so
      these events never reach DebugView. The server's setup counts took their
      place ("Google Analytics from the agreement on, and the setup counts").
      (Triage for launch-list.md, 2026-11-29.)

## Social covers and the race list's photographs (2026-11-12)

Affects: six interest Space covers in `src/assets/editorial/` (New to
Tropos, Runners, Women's Running, Lifters, Hybrid Training, Triathlon &
Multisport), and the race list in the run plan and in setup
(`UpcomingRacePicker.tsx`, `.race-pick-fade`). Captured in Chromium against
the emulators at 393 px; no phone has drawn them.

- [ ] **The Spaces row.** Open Social and scroll to Spaces. Passing: the six
      new covers are sharp, and each name sits clear of the faces.
- [ ] **A Space's header.** Open New to Tropos and Lifters. Passing: the
      faces and the bars are inside the header band.
- [ ] **The race list.** Settings → Run plan → Training for a race → A race
      I've entered → Choose an upcoming race. Passing: each race is a card
      with its place on the right, fading into the card under the date,
      distance and name; the words read in light and dark.
- [ ] **A long list.** Clear the filters and scroll the whole list.
      Passing: it scrolls smoothly, and each photograph appears as its card
      comes into view.
- [ ] **Choosing a race.** Tap one. Passing: it is selected (a tick and a
      coral edge), the list closes, and the race's name and date fill the
      plan.
- [ ] **Choosing a race in setup (2026-11-13).** On a new account, choose
      Support my running, a race plan, then "A race I've entered", and
      choose a race from the list. Passing: the same cards with their
      places; the race's day fills the date; the review names the race; and
      once setup is done, the run plan shows the race chosen, and its
      Space's hero counts you in the plan group (once 3 or more have it).

## Train's race band and Run plan's photograph cards (2026-11-13)

Affects: `RaceCockpitCard` (a band of the race's Space cover when the goal
is bound to a race), `PhotoChoiceCards` on Settings → Run plan (the running
goal and the distance), and the photographs in `src/assets/plan/`. Captured
in Chromium at 393 px in both themes against the emulators; no phone has
drawn them.

- [ ] **Train with a race chosen from the list.** Choose a race in Run plan
      or setup and open Train's Run tab. Passing: the race card opens on
      the race's place with its name on it, sharp, and the card's corners
      clip the photograph. A race typed in by hand keeps the plain card.
- [ ] **Run plan's cards.** Open Settings → Run plan. Passing: No race and
      Training for a race, then the four distances, are photographs with
      their names readable in both themes; tapping one moves the coral
      edge and the tick at once, and the photographs are there on the
      first open on mobile data within about a second.
- [ ] **VoiceOver.** Swipe through the cards. Passing: each is read as its
      name, "selected" or not, then its fact ("42.2 km, 12+ weeks").
- [ ] **Larger Text.** At the largest size, open Run plan and Train.
      Passing: the cards grow taller and keep every word; the band grows
      with the race's name.

## The plan revealed at setup's end (2026-11-30)

Affects: setup's review (`Onboarding.tsx` step 7), `RevealSeason` (Your
plan's chart on the plan setup has built, loaded on its own),
`RevealLifting`, `planReveal.ts`. Captured in Chromium at 393 px; no phone
has drawn it.

- [ ] **A race plan.** Set up Run + strength with a race about 16 weeks
      out. Passing: the heading is "16 weeks to your half" (the race's
      distance), the line under it names the race and its date, the season
      chart draws within a second with Base and Build and the lighter
      weeks, and Your lifting says how many leg sets the build takes off.
- [ ] **A beginner lifter.** Passing: the heading is "Your first week",
      the week is the first card, and Your lifting shows the main lifts'
      starting weights in your unit (kg or lb) and says nothing of lighter
      weeks.
- [ ] **A recent race time.** A runner who gives a recent 10K. Passing: a
      line under the season says what it puts your race at "today"; a
      runner who gives none sees no such line.
- [ ] **Larger Text.** At the largest size the heading wraps and the
      starting weights go one to a row; nothing is cut.

## Setup's goal and Lifting, Running or Both, and Lift plan's focus, as photograph cards (2026-11-30)

Affects: setup's first question (the five goals) and its Lifting, Running
or Both, and Settings → Lift plan's Training focus, now `PhotoChoiceCards`
with the photographs in `src/assets/plan/` (`GOAL_PHOTOS`,
`ACTIVITY_PHOTOS`). Captured in Chromium at 393 px in both themes; no phone
has drawn them.

- [ ] **Setup's cards.** Open setup from the welcome. Passing: the five
      goals are photographs, two to a row with General fitness and
      Support my running's names readable over the photograph in both
      themes; tapping Get stronger gives it the lifting colour's edge and
      a tick, Support my running the running colour's; on the next screen
      Lifting, Running and Both are photographs, and the week below
      follows the one chosen.
- [ ] **Lift plan's focus.** Open Settings → Lift plan. Passing: the five
      focus cards are photographs; the chosen one has a white (dark
      theme) or black (light theme) edge and tick, and choosing another
      opens Save changes as before.
- [ ] **VoiceOver.** Swipe through setup's goals. Passing: each is read as
      its name, "selected" or not, then its fact ("Heavier lifts, lower
      reps").
- [ ] **Larger Text.** At the largest size, open setup and Lift plan.
      Passing: the cards go one to a row, grow taller and keep every word.

## Readiness, and the Health plugin that reads sleep and heart (2026-11-13)

Affects: the Health plugin (`@capgo/capacitor-health` 8.12.3 in place of
`capacitor-health`), `healthKit.ts`, WatchRun's `openAppSettings`,
readiness on Home's lift hero (`ReadinessStrip`, `useTodayReadiness`,
`readiness.ts`), Train's `easier=1` link, and Pro's sleep and heart
(`useBodySignals`, `bodySignals.ts`). Unit tests mock the plugin and the
end-to-end tests run in Chromium; no phone has run any of it, and the
simulator build in CI is the only native compile.

- [ ] **Steps still read (the plugin switch).** On an account with steps
      connected, open Home. Passing: today's steps match the Health app;
      Settings → Apple Health's "Open Settings" opens Tropos's page in iOS
      Settings, as before.
- [ ] **The morning question.** On a lift day with nothing known, Home's
      hero asks "How do you feel today?". Passing: Tired shows "Steady ·
      You said you’re tired" and "Go easier today"; tapping it opens the
      session with one set less per lift and lighter loads; Change asks
      again; tomorrow it asks afresh.
- [ ] **Sleep and heart (Pro).** On a Pro account with a Watch, tap "Add
      sleep and heart from Apple Health" and allow all three. Passing:
      after a normal night Home says "Ready · 7 h … of sleep, resting
      heart rate as usual"; after a short night, Steady with the night's
      hours against the usual; the minutes match the Health app's Sleep
      for that night, counted once when both phone and Watch recorded it.
- [ ] **Refused in Health.** Turn the three off in the Health app.
      Passing: no sleep or heart line appears and nothing errors; the
      question is asked as for a free account.
- [ ] **The permission sheet.** Passing: iOS shows Steps on its first
      ask, and Sleep, Resting Heart Rate and Heart Rate Variability on
      the readiness ask, with the new wording; nothing asks to write.
- [ ] **App Store privacy answers.** Sleep and heart are read on the
      phone and never sent, so the "Health and Fitness" data answer is
      unchanged; confirm in App Store Connect before submitting.

## A free account is told its personal target (Q87, 2026-11-13)

Affects: `resolveAdaptiveTarget` (the estimate is worked out for a free
account, never applied), `PersonalTargetCard` under Food's wheel, Home's
Pro strip (the trial is offered once the target is ready, Q71) and the
formula line on Settings → Nutrition. Unit-tested; no phone and no store
sandbox has run it.

- [ ] **The card on a phone.** A free account with about three weeks of
      meals and eight or more weigh-ins over 14 days. Passing: Food shows
      "Your personal target is ready" under the wheel with the number and
      how far it is from today's target; the wheel keeps today's target.
- [ ] **The trial from the card.** Tap Try Pro free on a sandbox Apple ID
      that has never had the trial. Passing: Apple's sheet offers 7 days
      free; once it is confirmed Food's target moves the same day (to the
      personal target when it is within 150 kcal, else 150 toward it).
- [ ] **Not now.** Tap the cross. Passing: the card is gone, and stays
      gone after closing and reopening the app.
- [ ] **Home's strip.** On the same free account before and after the
      target is ready (from day 3). Passing: before, "Log meals from a
      photo with Pro" and See plans; after, "Your personal target is ready:
      try Pro free for 7 days" and Start trial.

## Charts older than 3 months and the score's details are Pro (Q84, 2026-11-13)

Affects: Analytics' range pills (6M and 1Y), an exercise's chart (6M, 1Y,
All), and Score details with the training load chart, for a free account.
A person's sessions, bests, lifetime totals and exports stay free.
Unit-tested; the capture specs that film 6M and the details now sign the
test user in as Pro for the length of the capture.

_Note 2026-11-15, updated 18 November (App1 Q10, Q16; the owner): the
score's number is free and sits small in the lead beside "Last 7 days";
Score details holds its card, its 12-week chart, average and breakdown,
which are Pro. The training load chart is gone._

- [ ] **A free account on Analytics.** Passing: 6M and 1Y carry a small
      lock; tapping one opens the Pro page and leaves the range where it
      was; Score details shows "Pro" and opens the Pro page, not the fold.
- [ ] **An old link.** As a free account, open a saved link to
      `history?range=1Y&score=details`. Passing: Analytics shows 3 months
      and the headline score, with the details closed.
- [ ] **VoiceOver.** Swipe the range pills as a free account. Passing:
      each locked one is read as "6M, Pro".
- [ ] **After a trial starts.** Passing: every range and the details open
      at once, with no restart.

## The score in one place, one load model (App1 Q10, Q12, Q13, Q16, 2026-11-15)

Affects: the top of Progress (`PerformanceSection`, `LoadAgainstUsual`),
Score details (`PerformanceDetails`) and the weekly review's first card.
The lead is the verdict at hero size over the last 7 days' lifting and
running against the usual week, with the 0–100 number small beside the
window, free (the owner, 18 November); its card, 12-week chart, average
and breakdown are under Score details, which is Pro (Q84); the
minutes-based training load chart is gone. Unit-tested; the capture specs
read the new lead and details on the emulator.

- [ ] **A free account on Progress.** Passing: the top card reads "Last 7
      days", a word such as Steady or Sharpening in large type, its line,
      Lifting and Running each with a bar and a tick at the usual week,
      and under them "No sign to ease off. Carry on with your plan" (or
      "Ease off this week rather than add more" under Backing off); "Your
      score 74" small at the top right of the card, never larger than the
      word; Score details shows "Pro".
- [ ] **A Pro account opens Score details.** Passing: "Your score" first,
      the ring with the figure and "Last 7 days · out of 100", then "Your
      score by week", Breakdown with the food logged, Load band and the
      week average; no Training load card, and no Fitness, Fatigue or Form.
- [ ] **Larger text.** Settings → Accessibility → Larger Text at the
      largest step on a small iPhone. Passing: "Sharpening" stays one
      word, a little smaller, and nothing runs past the card's edge
      (iOS 15 has no container queries: there the word may break inside
      the card instead).
- [ ] **Back after a break.** On an account whose newest score is more
      than a day old. Passing: the kicker names the window by its last day
      ("7 days to 2 Aug"), not "Last 7 days".
- [ ] **The weekly review.** Open a review for a week with training.
      Passing: the first card ends on its verdict in words alone, with no
      "performance" figure or change.

## The easy cue on easy and long runs (Run24 (12), 2026-11-13)

Affects: `checkEasyCeiling` in `useAudioCues`, called from `Run.tsx` on an
easy or a long run in its easy running (`judgesEasyNow`) for a runner with
a confirmed benchmark. Unit tests drive the spacing and the gate; no phone
has spoken it on a real run.

- [ ] **An easy run, too quick.** With a confirmed benchmark, start an easy
      run and run clearly faster than the fast end of your easy pace for
      two minutes. Passing: one spoken line about easing off after about
      half a minute, then at most two more, a minute and two minutes
      apart; nothing once you are back at easy.
- [ ] **Strides and a race-pace finish.** Run an easy run with strides and
      a long run that finishes at race pace. Passing: no easy cue during
      the strides or the race-pace block.
- [ ] **No benchmark, or the cue switched off.** Without a confirmed
      benchmark, or with pace alerts off in the run's settings, run fast on
      an easy run. Passing: no easy cue.

## Half and full marathon plans are Pro after their first week (Q85, 2026-11-13)

Affects: Home's run card and Train's Run tab (today's planned session offers
Pro), the Run page (a planned training run on a locked plan opens as a free
run), and the distance control in setup and Settings → Run plan (a note for a
free account choosing a half or full marathon). The race itself, recovery
weeks, 5K and 10K plans, the starter and free runs stay free. Unit-tested; no
phone has drawn it.

- [ ] **Week 1 free.** A free account sets up a half marathon. Passing: the
      plan's first week (and any lead-in days) start as usual from Home and
      Train; setup and Run plan say the plan is Pro after its first week.
- [ ] **Week 2 on.** The same account in its second week. Passing: Home's
      stack leaves the planned run out (under a lift there is no "Also
      today"; on a day with no lift the hero is a free run, which starts);
      Train's Start reads "Your half marathon plan continues with Pro" with
      Try Pro free (or See Pro); Start free run on Train still records a run.
      (Changed 23 Nov 2026: Home offered the locked run with a lock and Pro
      in Start's place; the owner's recording asked that Home offer only
      what can be started.)
- [ ] **After the trial starts.** Passing: Start comes back on Home and Train
      at once, on the week the plan has reached.
- [ ] **Race day and recovery.** Passing: Start race works on race day for a
      free account, and the recovery weeks after it start as usual.

## Faster paces after a run are Pro; slower stay free (owner, 2026-11-13)

Affects: the run summary's pace card after a race, a time trial, a tempo or
an interval session. Settings' pace insight is Pro as before. Unit-tested;
no phone has drawn it.

- [ ] **Free, faster.** A free account saves a 5K faster than its benchmark.
      Passing: the card reads "Pro moves every upcoming training pace from
      VDOT … to …." with Try Pro free (See Pro once the trial is used) and
      Not now; the button opens the Pro page and the paces stay as they were.
- [ ] **Free, slower.** A free account's saved targets are too quick for its
      runs. Passing: the card reads "Your saved targets may be too quick right
      now" with Update paces, and the tap updates them.
- [ ] **After the trial starts.** Passing: Settings → Run plan offers the
      faster paces with Update paces.

## The time trial in the plan (Run24 (4), 2026-11-13)

Affects: the plan's `time_trial_3k` and `time_trial_5k` sessions (`runScheduler`'s trial weeks), their segments on the run screen (`segmentsFromTimeTrial`), and the run summary reading the trial's work as a race (`benchmarkEffortOf`). Unit tests drive each piece; no phone has run a time trial.

- [ ] **Week 2 without a benchmark.** Set up a half 16 weeks out with no race time. Passing: week 2 shows "3K time trial" on the strides day, with its words (a warm-up, 3 km as hard as you can hold evenly, a cool-down, a parkrun does the same job).
- [ ] **Running it.** Start the time trial, once on an account with a benchmark (the 5 km trial every five weeks). Passing: Train's card shows its minutes and no pace; the run screen shows the warm-up, then "3 km time trial" (or 5 km) with no pace beside it, on the Watch too, no pace bar and no pace alerts, then the cool-down; the trial's segment ends at its distance. Before audit H7's fix a VDOT 40 runner read "5 km time trial at 4:36–4:43 /km".
- [ ] **The new paces.** Finish it faster than the paces in use. Passing: the run summary offers the new paces, read from the 3 km only (not the warm-up and cool-down); on a Pro account one tap takes them, on a free account the card names Pro and nothing changes; with no paces before, the card reads "Your training paces, from this run".

## A shorter base for a regular runner (Run24 (2), 2026-11-13)

Affects: setup's race preview, the stored run plan's `shortBase`, and every surface that names a week's phase (the race card's rail, "Why this run" on Home, Train and the run screen, Train's lift label). Unit tests drive each reader from one stored plan; no phone has made or carried such a plan.

- [ ] **Setup.** As a regular runner, give 330 minutes a week and a 120-minute longest run, and set a half 16 weeks out. Passing: the preview says "Your build starts in week 5, since you already run 330 minutes a week." A building runner with the same numbers sees no such line.
- [ ] **Week 5.** On the plan's fifth Monday, open Train and Home. Passing: the race card's rail lights Build, the week's tempo is there, "Why this run" reads "Build · week 5 of 16", and the lift label ends "· Build".
- [ ] **A plan made before this build.** On an account whose race plan was saved before this shipped, roll a week and change a run day in Settings. Passing: its phases stay where they were (Base until week 7 of a 16-week half); the plan gains no `shortBase`.

## The session library on the run screen (Run24 (5), 2026-11-13)

Affects: the new sessions' segments on the run screen (`segmentsFromIntervals` with a style, `segmentsFromProgression`), their spoken cues, the setup's step preview, and their words on Home, Train and the launch card. Unit tests build each session from template to segments; no phone has run one. Open each from a run day's template picker (day sheet → Template) to try it before a plan holds it.

- [ ] **Hills.** Start Hills 6×60s with a confirmed benchmark. Passing: a 15-minute warm-up, then "1 min uphill" headed "HARD · HILL 1/6" with no pace bar and no pace alerts, "Jog down" between, a spoken "Hill 1 of 6" at each climb.
- [ ] **A fartlek.** Start Fartlek 30. Passing: six "1 min pick-up" steps headed "COMFORTABLY HARD", no pace anywhere, "Pick-up 1 of 6" spoken.
- [ ] **Repeats at 5K pace.** With a confirmed benchmark, start 4×800m at 5K pace. Passing: each repeat shows its own pace (about the 5K pace the app predicts), headed "5K PACE · REP 1/4", and the in-run heading never swaps it for the interval band; a minute's rest between. Without a benchmark: "5K EFFORT", no pace.
- [ ] **A progression run.** Start Progression 50 with a confirmed benchmark. Passing: 35 minutes easy with no pace alert, then "15 min to finish" at the threshold band, judged on pace there only.
- [ ] **The setup's steps.** Open any of the four above and tap Customise. Passing: the steps shown are the session's own words until you change the repeats.

## Ultra and trail sessions on the run screen (Run26 (2), 2026-11-14)

Affects: the sessions an ultra or a trail plan holds, their segments, spoken cues and words (`segmentsFromIntervals` with a climb or downhill style, the time-on-feet long run's time target). Unit tests build each from template to segments; no phone has run one, and setup does not offer an ultra yet. Open each from a run day's template picker (day sheet → Template).

- [ ] **Climbs.** Start Climbs 3×5 min with a confirmed benchmark. Passing: a 15-minute warm-up "to the foot of a hill", three "5 min climb" steps headed "COMFORTABLY HARD · CLIMB 1/3", no pace bar and no pace alerts, "Climb 1 of 3" spoken, "Jog down" between.
- [ ] **Downhill repeats.** Start Downhill 4×60s. Passing: the warm-up says "to the top of a hill", four "1 min downhill" steps headed "EASY · DOWNHILL 1/4", "Descent 1 of 4" spoken, "Walk up" between with no pace anywhere.
- [ ] **A long run in time.** Start Long 2 h. Passing: a 2-hour time target, no distance target and no pace target; the summary keeps it as a long run.
- [ ] **A back-to-back run.** Start Back-to-back 1 h 30. Passing: a 90-minute easy run, counted on its day like any easy run.

## Ultras and a race's climb in setup and Run plan (Run26 (2), 2026-11-15)

Affects: setup's race step and Settings → Run plan (the Ultra row, Total climb, the goal time hidden for an ultra or a trail race), the race spaces' "Train for this race" for the listed ultras, `raceGoal.distance` and `raceGoal.climbM` through `completeOnboarding`, `configurePlan` and the rules, and the server's recovery after an ultra. Unit, page, cross and rules tests drive them (the rules tests in CI's emulator job); no phone has shown them. The production deploy runs Firestore → Storage → Functions → Hosting, so the rules and functions that accept an ultra land before the web build that offers one; an iOS build offering ultras must not ship before that deploy has run.

- [ ] **An ultra from setup.** On a new account, choose Race prep, then 50K under Ultra, 1500 in Total climb, a date 20 weeks out. Passing: the line under the climb says "A trail plan: long runs in time, hill work, run by effort."; Start my plan succeeds; the Firestore console shows `raceGoal` `{ distance: "50k", climbM: 1500, … }`; Train's long runs read "Long 2 h" and so on.
- [ ] **No goal time.** In Settings → Run plan, switch a marathon goal with a goal time to 100K. Passing: the Goal time field goes; after Save the stored `raceGoal` has no `targetTimeS`, and Train shows no race-day pace table in the taper.
- [ ] **A listed ultra.** Open the Race to the Stones 100K space. Passing: "Train for this race" opens Run plan with 100K chosen and the race bound; the Chiltern 50 lists under a 50K goal's "Choose an upcoming race".
- [ ] **Feet.** With miles chosen in Units, type 5000 in Total climb. Passing: the field says ft, and the stored `climbM` is 1524.
- [ ] **Recovery after an ultra.** Run the race on its day (at least 95% of the distance). Passing: the plan enters recovery for 4 weeks after a 50K, 5 after 50 miles or a 100K, and the run summary shows no prediction line (Tropos predicts no ultra time).

## Ultra plans are Pro after their first week (Run27 call 18, 2026-11-15)

Affects: what Q85 gates for the half and the marathon, now for 50K, 50
miles and 100K too (`racePlanLocked`): Home's run card ("Your 50K plan
continues with Pro"), Train's Start, the Run page's planned run, the note
under the distance in setup and Run plan ("Plans for a half marathon or
longer are part of Pro after their first week."), the Pro page's list and
Pro's month card. The free week is the account's one, shared with a half
or a marathon. Unit and component tests drive it; no phone has shown it.

- [ ] **Week 1 free, week 2 Pro.** A free account sets up a 50K. Passing:
      the note says plans for a half marathon or longer are Pro after their
      first week; week 1's runs start from Home and Train; in week 2 Home
      reads "Your 50K plan continues with Pro" with Try Pro free (or See
      Pro), Train's Start offers the same, and Start free run still records
      a run.
- [ ] **A 10K stays free.** A free account on a 10K plan in week 2.
      Passing: Start works on Home and Train, and no note shows in setup or
      Run plan.
- [ ] **The free week is shared.** A free account that has had its week of
      a marathon plan switches to a 100K. Passing: the note says "you’ve
      had your free week", and the 100K plan's first week already offers
      Pro.
- [ ] **The Pro page.** Open Pro from a free account. Passing: the list
      reads "Plans for a half marathon or longer, after their first week".

## No heavy legs the day before an ultra's back-to-back (Run27 call 19, 2026-11-15)

Affects: a new ultra plan's lift order (`orderForAdjacency` with `longRunDaysOf`) and "Why this session"'s next-day note before a back-to-back run (`liftSessionPurpose`). Unit tests build the plans through `buildPlan`; no phone has shown one. A plan made before this keeps its order.

- [ ] **Four lift days.** On a new account, set up Race prep, 50K, four runs and four lift days, a date 20 weeks out. Passing: the week strip shows the long run Sunday, a run Saturday, and Friday's lift is an upper session (no squat, deadlift or other leg lift); the lower sessions fall Monday and Wednesday.
- [ ] **Two lift days.** The same with two lift days. Passing: Friday is a full-body session (both are), and in a week whose Saturday holds "Back-to-back 1 h 30" or another back-to-back, Friday's "Why this session" ends "Your back-to-back run is the next day, and heavy leg work can leave your legs tired for it."
- [ ] **A marathon keeps its week.** Set up a marathon on the same days. Passing: nothing above changes for it; Friday's note appears only before a long run or a key session.

## The weekly race check against the plan's own peak (Run24 (11) review fix, 2026-11-13)

Affects: Home's race register of the fell-behind sheet (`raceLongRunCheck`),
which now reads `programState.runPlan.peakLongRunKm`, written whenever a race
plan's week is built. Unit and season tests drive it; no stored plan has
picked up the field yet.

- [ ] **A stored plan picks up its peak.** On an account with a race plan
      made before this shipped, open the app after its next Monday. Passing:
      `users/{uid}/programState/current` has `runPlan.peakLongRunKm` (the
      plan's longest long run in km), and until it does the sheet's race
      register never opens.
- [ ] **A slow marathoner in the taper.** A marathon plan whose long run
      peaks under 21 km (setup says "Your longest run will be 20 km"), every
      long run done, opened in a taper week. Passing: no "Your long runs and
      your race" sheet.

## A goal race against what Tropos predicted (real outcomes, 2026-11-14)

Affects: the goal race's prediction log (`users/{uid}/programState/racePrediction`, written from Home and Train by `useRacePredictionCapture`), the run summary and the saved run's page (`RacePredictionResult`), the race run's `racePrediction` record, and the operator report. Unit, hook, page and cross tests drive it; no phone has shown it, and the report has run only on fixtures.

- [ ] **Plan made.** Set up a 10K race plan with a recent 5K time. Open Home. Passing: in the Firebase console, `users/{uid}/programState/racePrediction` holds one snapshot, reason `first`, `weeksDone` 0, its `predictedS` the 10K time Analytics shows for that benchmark.
- [ ] **A pace update.** Accept faster paces after a time trial or a tempo, then open Train. Passing: the log has a second snapshot, reason `changed`, with the new time.
- [ ] **Race week.** Move the device date into the six days before the race and open Home. Passing: the log has a `race-week` snapshot; opening Home again that day adds nothing.
- [ ] **The race.** On race day, run the race (or start a plain run on the start line) over at least 95% of the distance, and open the summary. Passing: under the race's time, "Tropos predicted … You ran …, … faster" (or slower), and "First predicted … in week 1 of N." when the prediction moved; after Save, the run document carries `racePrediction` with the snapshots; the saved run's page shows the same line. A warm-up jog that morning shows nothing.
- [ ] **Offline at the finish.** Finish the race with the phone offline, having opened the app earlier that week. Passing: the line still shows (the log is read from the device's copy), and the run saves with it.
- [ ] **The report.** With application-default credentials for the project (`gcloud auth application-default login`), run `node functions/scripts/report-race-predictions.js --project=adaptive-fitness-af8bb` (add `--since=YYYY-MM-DD`, `--until=YYYY-MM-DD` for races in a date range, `--json` for JSON). Passing: it prints the goal races counted, then the error by distance and by weeks of the plan done, with no user ID; the race above is counted.

## A race plan's sizes kept on the plan (Run24 (1), (2), (8), 2026-11-14)

Affects: the run plan document (`programState.runPlan.blockInputs`), written
when a race plan is made and on every rebuild of its week, and read back on
the next one. Unit tests and the simulator drive the generator and the
rollover; no phone has written or read the field through Firestore.

- [ ] **Setup writes it.** Set up a half or a marathon at setup with a
      starting point and no race time. Passing: the Firestore console shows
      `runPlan.blockInputs` with `runsPaceSPerKm: null`, the starting
      point's figures and `heldLongKm` at the first week's long run.
- [ ] **The first rollover keeps a pace.** Save two or three runs, then open
      the app on the Monday after. Passing: `runsPaceSPerKm` holds the pace
      of those runs, and opening the app again the next Monday after a
      faster or slower run leaves it as it was.
- [ ] **A plan from before.** On an account whose race plan was made before
      this build, open the app. Passing: the week is the one it would have
      been; `blockInputs` appears once a rebuild has read saved runs.

## The session library in the plan (Run24 (5), 2026-11-13)

Affects: which sessions a race plan's base, build and taper weeks hold (`runScheduler`'s `BUILD_FAMILIES`, `BASE_LIGHT_SESSIONS`, `TAPER_SHARPENER`) and a regular runner's second quality day. Unit tests and the simulator's traces cover the plan; no phone has shown one.

- [ ] **A base week.** Set up a 10K 14 weeks out on four run days. Passing: Train's week 1 shows "Fartlek 30" (week 2 "Short hills 6×30s" or the 3K time trial) beside an easy run with strides, an easy run and the long run; its day sheet and Home's hero say what it is.
- [ ] **A 5K build.** Set up a 5K 12 weeks out. Passing: the build weeks show 4×1 km, then a 5K-pace session ("4×800m at 5K pace") and later 200s; the week before race week shows "6×400m at 5K pace".
- [ ] **A marathon taper.** Set up a marathon 18 weeks out with a confirmed benchmark and no goal time. Passing: each taper week shows "Sharpener 2×12 min", and Start plays its two 12-minute blocks at marathon pace.
- [ ] **Two quality days.** As a "Regular runner" at setup, on five run days with no lifting on two of them. Passing: a build week holds two quality sessions, neither on a lifting day; the same runner with every run day a lifting day holds one.

## A race block capped, with a rolling base before it (Run24 (3), 2026-11-13)

Affects: race plans more than 16 (5K, 10K), 18 (half) or 20 (marathon) weeks out (`RACE_BLOCK_MAX_WEEKS`, `raceBaseRolling` in `runScheduler`), and every reader of a plan's phase (`getPhaseForWeek`, `isRunStepBackWeek`): the race cockpit's rail and "Week N of M", the session words, the lifting's lighter weeks. Unit tests and the simulator's traces drive it; no phone has shown it.

- [ ] **A marathon a year out.** Set up a marathon 40 or more weeks away. Passing: the cockpit reads Base, "Week 1 of N" with N the whole plan; week 2 or 3 holds a tempo, a progression run, 8×200 m, a fartlek, short hills or a time trial, not easy runs only (Run24 (5), 2026-11-14); the long run climbs over the first weeks to 18 km and holds there; The weeks ahead shows a lighter week every fourth.
- [ ] **Into the block.** On the same plan, move the device date to 20 weeks before the race. Passing: the long run that week is the one the base held (or a rung above), not a drop; the cockpit still reads Base until the block's build.
- [ ] **The lifting's lighter week.** A hybrid plan with a far race. Passing: the lift side's lighter week falls in the same week as the run plan's lighter week, in the base and in the block.

## Plans with no race date, and what comes after a race (Run24 (3), 2026-11-14)

Affects: setup's "Plan, no race", Run plan's "Plan, no race" card and goal picker (`RollingGoalPicker`), a plan stored as `runPlan.mode` "rolling" on a free running profile (`rollingGoalOf`, `runModeWithPlan`), its weekly rollover (`nextRunWeek`, `generateRollingPlan`), Train's run tab and header, Home's rest day, and the recovery-complete banner. Unit tests and the simulator's `build-10k-no-date` trace drive it; no phone has shown it, and setup and Run plan save it through `completeOnboarding` and `configurePlan` as they stand.

- [ ] **Setup.** As a regular runner who also lifts, choose Plan, no race, then Build to 10K and 4 runs a week, and finish setup. Passing: Home leads with the first planned run; Train's run tab reads "Build to 10K · Week 1" and shows the week's runs; no Pro offer on any of them.
- [ ] **The next Monday.** Move the device date to the next Monday. Passing: Train reads "Week 2" and the week holds new runs, a session among them by the second week; the lift week moved with it.
- [ ] **Run plan.** Open Settings, Run plan. Passing: Plan, no race is chosen with Build to 10K; changing it to Keep fit and saving keeps the run days and starts Keep fit at Week 1; choosing No race and saving leaves no planned runs.
- [ ] **A planned run.** Start today's planned tempo from Home. Passing: the run screen shows its warm-up, work and cool-down, and the run summary counts it against the plan.
- [ ] **After a race.** On a race plan whose recovery has ended, open Train. Passing: the banner reads "Recovery complete" with Choose a plan, Set next race and No plan for now; Choose a plan opens Run plan on Plan, no race with Keep fit chosen, and saving it plans the week from today.
- [ ] **Free running.** On free running with no plan, open Train's run tab. Passing: "Keep your running going" is offered above "Set a race goal", opens Run plan on Keep fit, and stays gone once dismissed.
- [ ] **An older build.** With the plan saved, open the app on a build from before this change. Passing: the plan's runs stay as they are (a plan from a newer build is kept, `isRunPlanFromNewerBuild`), not wiped to free running.

## The session library in plans with no race date (Run24 (5), 2026-11-14)

Affects: the weeks of a plan with no race date and of the rolling base before a race far away (`rollingRun`, `freeFamilies` in `runScheduler`, `ROLLING_SPECS` in `rollingPlan`), the retired structured week (`scheduleStructuredWeekV2`), and Build to 5K's line in the goal picker ("with light sessions and a short tempo"). Unit tests (`rollingSessions.test.ts`) and the simulator's `build-10k-no-date`, `year-out-marathon` and `sick-six-weeks` traces drive it; no phone has shown it.

- [ ] **Build to 5K.** Choose Plan, no race, Build to 5K, 4 runs a week. Passing: week 1 shows "Fartlek 30", week 2 "Short hills 6×30s" and week 3 "Fartlek 30", each beside an easy run with strides, an easy run and the long run; week 4 is the lighter week with strides only; week 5 holds "20 Min Tempo" and week 9 "Progression 40". The goal picker's line reads "Up to a long run of 8 km, with light sessions and a short tempo."
- [ ] **Get faster at 5K.** With a confirmed benchmark, choose Get faster at 5K on 4 runs. Passing: week 2 shows "4×1K Intervals", week 5 "8×200m Speed" and week 6 "5×800m at 5K pace"; Start on the 200s plays eight quick repeats at a pace faster than the 4×1K's, with a full recovery between.
- [ ] **No benchmark.** The same goal with no benchmark. Passing: the fartlek, the hills and the 200s speak in effort words on the run screen, never a pace.
- [ ] **A new runner.** Set up as new to running with Plan, no race, Build to 10K. Passing: after the run-walk weeks no fartlek, hills, tempo or intervals appear until a run of 40 minutes is logged; from the week after it the sessions come, the first tempo "20 Min Tempo" and the first intervals "4×1K Intervals".

## Coming back after a break is one check for both sports (Q35, 2026-11-13)

Affects: Home's Welcome back for the weights (`LiftReturnSheet`, whose line
now reads "It’s been about N weeks since your last lift"), Home's run return
and the race plan's re-entry weeks, all measured by one rule over both
sports' sessions (`trainingReturn.ts`). A break from a sport is time away
from that sport; a sport the plan does not hold is never greeted. The easing
amounts are unchanged. Unit-tested; no phone has shown it.

- [ ] **Stopped lifting, kept running.** On a hybrid plan, run as usual and
      log no lift for three weeks. Passing: Home offers Welcome back for the
      weights with Ease back in first, and its line names the last lift; the
      run plan carries on, with no run greeting.
- [ ] **Stopped running, kept lifting.** On a race plan, lift as usual and
      log no run for three weeks. Passing: Home opens the race plan's
      welcome back, and a rebuild plans the re-entry weeks; no Welcome back
      for the weights.
- [ ] **A plan with no lifting.** Switch a hybrid who lifted a month ago to a
      running-only plan. Passing: no Welcome back for the weights.

## What comes after the 30-minute goal (Run24 (3), 2026-11-14)

Affects: the starter goal's Done card on Home and Train (`StarterDoneCard`) and Run plan opened from it (`?goal=build_5k`, `?goal=keep_fit`, `?goal=5k`). Component tests and the starter journey drive it; no phone has shown it, and no capture was taken.

- [ ] **The card.** Finish the 30-minute goal's last week. Passing: Home shows Done, "30 minutes without stopping", and three rows, Build to 5K, Keep fit and Train for a 5K, each with its line, then Not now; at 320 px and with large text the rows wrap and nothing is cut.
- [ ] **Build to 5K.** Tap it. Passing: Run plan opens on Plan, no race with Build to 5K chosen; Save plans the week, Train reads "Build to 5K · Week 1", the Done card is gone on Home and Train, and no Pro offer appears.
- [ ] **The 5K.** On another account at the same point, tap Train for a 5K. Passing: Run plan opens on Training for a race with 5K chosen and its date still to pick, as before.

## Race-pace long runs, strides in a three-day base, a beginner's pick-ups (Run24 (5), (8), 2026-11-14)

Affects: a marathon's or a half's later build weeks (`racePaceWeeks` in `runScheduler`, the `long_*_mp` and `long_*_hmp` templates), a three-run-day base week's easy run, and a new runner's weeks before they run 40 minutes (`easy_*_pickups`); their segments on the run screen (`segmentsFromLongWithRacePaceBlocks`, `segmentsFromEasyWithPickUps`), "Why this run" and the launch card. Unit tests and the simulator's traces cover the plan; no phone has run one.

- [ ] **A race-pace long run.** Set up a marathon 20 weeks out on four run days with a goal time, and move the device date into the last weeks of its build (about week 13). Passing: every other Sunday's run reads "Long 28K with marathon pace" or the like; its launch card shows "3 × 3 km at" the goal pace; Start plays easy running, three 3 km blocks headed "MARATHON PACE · BLOCK 1/3" with the pace bar on them and 1 km easy between, then 2 km easy, each block announced; the run summary gives no "faster than easy" verdict.
- [ ] **By effort.** The same with no goal time and no benchmark. Passing: the blocks read "MARATHON EFFORT", with no pace bar, and the words say marathon effort, never a pace.
- [ ] **A half.** A half 14 weeks out on three run days. Passing: week 9's long run is "Long 18K with half marathon pace", two 3 km blocks; weeks 1 to 5 hold the light session and an easy run "with strides" beside the long run.
- [ ] **Pick-ups.** As "New to running", a 5K 16 weeks out on three run days; move the date to week 8. Passing: one run reads "Easy 30 + pick-ups"; Start plays 10 minutes easy, six 1-minute pick-ups headed "COMFORTABLY HARD · 1/6" with a minute easy between, then easy to 30 minutes, with no pace shown and no easy-pace cue in the pick-ups; week 9's is "with strides" again.

## Run distance: the velocity filter and the trace step (2026-11-14)

Affects: every new run's distance, kilometre splits, best efforts, live pace
and saved figures (`VelocityKalmanFilter`, `traceStepMetres`, `isTraceStep`
in `src/lib/gps.ts`; `src/hooks/useGPS.ts`). Saved runs keep their stored
distance and splits. The numbers that chose it come from a synthetic bench
(`src/test/gpsBench.ts`), whose model of GPS error is an assumption: only a
phone on a measured course, beside another app, says whether it holds.

- [ ] **A track, beside Strava.** Run 10 laps of lane 1 of a 400 m track
      (4 km) with Tropos on one phone and Strava on another, auto-pause the
      same in both. Passing: Tropos reads 3.92 to 4.08 km, and within 2% of
      Strava; each lap-kilometre split within a few seconds of Strava's.
      Before this change the bench read a track 3% to 16% short.
- [ ] **A parkrun, beside Strava.** A measured 5 km course, both apps.
      Passing: Tropos reads 4.90 to 5.10 km, within 2% of Strava, and its
      run time differs from Strava's moving time only by the stops (see the
      note below).
- [ ] **A street grid.** A loop with many right-angle corners, both apps.
      Passing: Tropos within 2% of Strava. The old filter cut every corner.
- [ ] **Which error model the phone matches.** Stand still in the open for
      two minutes with a run recording and auto-pause off, then export the
      GPX, which carries the raw fixes.
      Work out the standard deviation of the change in position from one
      fix to the next, per axis. Under about 0.7 m: the bench's smooth
      model, where the new rule is within 2%. Over about 1.5 m: the rough
      one, where it reads 2% to 5.5% long on straights and the next step is
      Doppler speed in the distance (measured on the bench at within 3%).
      Note the distance the run gained while standing: in two minutes the
      bench read 18 to 55 m under the smooth model and up to 97 m under the
      rough one (the old filter 20 to 45 m, and up to 67 m). With
      auto-pause on (the default) a stop records none.
- [ ] **A 1K best effort.** On a run with a steady kilometre, the 1K best
      effort should be close to that kilometre's split, not much faster.
      On the bench it reads 5 s to 11 s fast under the smooth model and
      10 s to 25 s fast under the rough one (the old filter read 9 s to
      51 s slow).

Moving time is not the same rule as Strava's, on purpose, and this change
leaves it alone: Tropos's auto-pause stops the clock after 5 s below
0.5 m/s and restarts it at 1 m/s, from GPS speed; Strava's app pauses a run
from the accelerometer within about a second; and Strava's server, for an
activity recorded without pauses, takes out stretches below a speed
threshold that last more than 15 s. Two phones on the same run can read
different times for that reason alone.

## The 3-2-1, and a pushed phone that reads still (Run27 calls 1 and 5, 2026-11-15)

Affects: every run's start (Run27 (1): `useStartCountdown`,
`StartCountdown`, the reducer's `countdown`; the run screen keeps watching
location through it, and Go starts the clock on a fix within 20 m in hand
or goes on to "Finding GPS"), and auto-pause over a still phone (Run27 (5):
removed with Run27 call 5's reversal (#3364)). Page tests drive the
countdown with a faked location source; the steady heading's numbers come
from the synthetic GPS bench (removed with Run27 call 5's reversal
(#3364)), whose error models are assumptions.
Only a phone says how they behave outside.

- [ ] **The countdown, warm.** Outdoors, wait for "GPS ready" on a run's
      card, then tap Start. Passing: 3, 2, 1 fill the dark screen with
      "Tap to start now" under them, each digit settling in (still, with
      Reduce Motion on); nothing is spoken until "Go!" at the end, and the
      clock reads 0:00 then counts. The finish screen's start time is Go,
      three seconds after the tap.
- [ ] **A tap skips it.** Tap the screen on "2". Passing: the run starts at
      the tap, "Go!" is spoken once, and nothing happens a second later.
- [ ] **The countdown, cold.** With the phone just unlocked and no app
      having used location for a while, tap Start at once. Passing: the
      countdown, then "Finding GPS" with Start now, exactly as before;
      "Go!" and 0:00 come with the first good fix. Note how often a cold
      start's fix arrives during the three seconds, so no "Finding GPS"
      shows at all.
- [ ] **A treadmill run.** Start a run with "On a treadmill". Passing: the
      countdown, then the treadmill screen at 0:00 with "Go!".
- [ ] **Home's Start.** Start the day's run from Home. Passing: the run
      screen opens on the countdown, which runs out by itself.
- [ ] **The prompts over it.** On a fresh install, start an outdoor run
      with auto-pause on. Note where the Location and Motion & Fitness
      prompts appear (over the countdown, or over "Finding GPS"), and
      whether the countdown carries on under one; answering either way
      must still start the run.
- [ ] **Left mid-count.** Tap Start, leave the app on "2" for ten seconds,
      and come back. Passing: the run starts when you come back, not ten
      seconds before, and its clock reads 0:00 then.
- [ ] **Large text and a small phone.** At the largest text size, and on a
      320 px wide phone if one is to hand, the digit and its line fit the
      screen.
- [x] _(Retired 2026-11-15: Run27 call 5 reversed (#3363), the steady-heading rule removed.)_ **A buggy or a wheelchair.** Fix the phone to a buggy or a chair (a
      cup holder or a mount), start an outdoor run with auto-pause on, and
      push at an ordinary walk for two minutes on an open path, with one
      stop of 30 s. Passing: the clock pauses at the start, starts again
      about 10 s after you push off and keeps running while you walk on;
      the stop pauses it within a few seconds, and pushing on starts it
      about 10 s later. Note the GPS accuracy the map's chip shows: below
      15 m is where this works; rougher, a walking push waits for 2.5 m/s
      or a step, as before.
- [x] _(Retired 2026-11-15: Run27 call 5 reversed (#3363), the steady-heading rule removed.)_ **Crossings, with the phone still.** On a city run, stand at four
      crossings for 30 to 60 s each with the phone still in a hand or a
      pocket. Passing: "Auto-paused" stays while you stand, between tall
      buildings too, and the clock starts at your first steps. Count any
      restart while standing. On the bench a still phone restarted at
      least once in 13 of 20 two-minute stands under its rough ±10 m error
      (4 s of clock a stand on average) and in 1 of 20 under the smooth
      one, so more than one restart in four stops is worth filing with
      the run's GPX.

## Run start: the clock waits for the first good fix (2026-11-14)

Affects: every GPS run's start (Run25 call 2; `src/lib/gpsStart.ts`,
`useGPS`'s `warm` and `startAwaitingFix`, `useGpsWarmup`, the run
screen's "Finding GPS" in `src/pages/Run.tsx`). The run screen watches
location from the moment it opens, before Start (a foreground-only watch
that never asks for location), and a GPS run's clock, distance and steps
start on the first fix within 20 m, or at Go when such a fix from the
last 10 s is in hand (Start counts 3-2-1 first, Run27 (1), above). The unit tests
drive a faked location source; only a phone says how often iOS gives a
fix within 20 m, and how soon.

- [ ] **A cold start.** Outdoors in the open, with the phone just
      unlocked and no app having used location for a while: open Tropos,
      go straight to a run's card or Home's Start, and tap Start. Passing:
      the screen says "Finding GPS" with Start now; within about 5 to
      30 s it goes by itself to the run, "Go!" is spoken, and the clock
      reads 0:00 then counts. The saved run's start time (the finish
      screen's "07:42–08:23") is when "Go!" was spoken, not when Start was
      tapped.
- [ ] **A warm start.** Outdoors, open a run's card (or the picker) and
      wait until the chip reads "GPS ready", then tap Start. Passing: no
      "Finding GPS" at all; the run screen opens with the clock at 0:00 and
      "Go!". Then put the phone down on the card for a minute and tap
      Start: it should still be immediate. If the chip reads "Finding GPS"
      or "Weak GPS", Start shows "Finding GPS" until the fix comes, which
      is right. Note how long the chip takes to read "GPS ready" from
      opening the card: under about 10 s is the expectation.
- [ ] **An indoor start.** Indoors, a run on the treadmill (the setup's
      "On a treadmill", or a planned run started there): Passing: never
      "Finding GPS"; the treadmill screen and its clock start at once. An
      outdoor run started indoors waits on "Finding GPS" (indoor fixes are
      rarely within 20 m), and its Start now, Track without GPS (after
      15 s) and On a treadmill all work.
- [ ] **Start now under trees.** Under tree cover or between tall
      buildings, start a run, and on "Finding GPS" tap Start now at
      once. Passing: the clock starts at the tap; the distance reads
      0.00 km until the phone has a fix within 150 m, then counts from
      there; the map's chip reads "Acquiring GPS" until then. The run
      saves with its start at the tap.
- [ ] **The other clocks.** On one cold start with a Watch and the Live
      Activity on: the Live Activity, the Watch's figure, the first spoken
      cue and a structured session's first step all begin with "Go!", not
      at the tap. The Health workout's start is "Go!".
- [ ] **Location off.** With location turned off for Tropos, tap Start.
      Passing: "Location is off for Tropos", Open settings, Track without
      GPS, On a treadmill and Cancel, as before; no Start now.
- [ ] **No location indicator behind your back.** Open a run's card, then
      leave the app for the home screen without starting. Passing: the
      location arrow goes from the status bar within a few seconds, and no
      blue background-location pill appears at any point before Start.

## Adjust for heat (Pgm8 (E8) superseded by the owner, 2026-11-14)

Affects: the planned run's launch card and the full setup (`HeatPanel`:
the heat line, Adjust for heat, Clear adjustment, the swaps), the tile
picker and Home's day peek (the heat line), Home's Start of a planned run
(`startOnArrival`'s heat check, `HEAT_CHECK_MS`), the run screen's eased
bands, easy limit and heart-rate ceiling cue, and the run summary's verdict
(tone `heat`). Hot is a T+DP sum over 130 °F, extreme over 180 °F
(`heatLevel`). The weather is the setup strip's own read
(`getCurrentWeather`, MET Norway through the callable). It never asks for
location: on the web it reads only once location is already allowed, and
in the app it reads the native source (`nativeLocationSource.getCurrent`,
which never prompts), using a fix no older than five minutes and waiting
up to five seconds for a fresh one. Until 1 December 2026 the app used the
web's check, which WKWebView answers "prompt" whatever was chosen, so no
iPhone run had weather or any heat surface. Unit and page tests drive it;
no phone has shown it.

- [ ] **The weather in the app at all.** On an iPhone with location allowed
      for Tropos (While Using), open a run's setup (Customise), on iOS 15
      if a device has it and on the current iOS. Then do it again after
      travelling 20 km or more with Tropos closed for a few hours, and
      once with Settings, Tropos, Location set to Never, and once on a
      fresh install before any run has asked for location. Passing: with
      location allowed the weather strip shows the temperature and
      "Weather data from MET Norway" within about five seconds, for where
      the phone is now, not where it was (the five-minute limit on the
      phone's last-known fix); with location Never or not yet asked, no
      strip, no location prompt, and the setup opens without a wait. If
      the strip never shows with location allowed, no heat surface can
      show either: file it before the rows below.
- [ ] **A hot-day run, no strap.** On a hot day (for example 30 °C at 60%
      humidity), with a confirmed benchmark and a planned tempo today, tap
      Start run on Home. Passing: the run page opens on the tempo's card (it
      does not start) with "Hot today", the rule of thumb's range and
      "Adjust for heat"; tapping it shows "Adjusted for heat: work at
      X–Y /km." and the same range on the card; Clear adjustment gives back
      the plan's pace; Start after adjusting runs the tempo with its steps'
      paces slower than the plan's; the summary of a slow tempo reads
      "Slower in the heat today: …", and no "Take this week easier?" follows
      from it.
- [ ] **The swaps on a phone.** On a hot day, the same tempo's card offers
      "Run easy instead": it starts an easy run whose step lasts the minutes
      Home and Train state for the tempo, and the summary then asks what
      should happen to the planned tempo. A long run with a race-pace finish
      offers "Run it all easy", which runs the distance with no race-pace
      step.
- [ ] **An extreme day.** On a day over 180 °F T+DP (for example 36 °C at
      80%), Home's Start of any planned run shows its card with "Too hot to
      run hard" and that running outside isn't advised; Start still runs it.
- [ ] **A hot-day run with a strap.** Once the heart-rate source is live on
      iOS (the connected-training release and the strap source), with a
      measured max heart rate in Settings: the tempo's card offers "keep your
      heart rate under N bpm", N the top of the tempo's zone; during the run,
      going over N speaks "Heart rate over N. Ease off in the heat." at most
      every 90 seconds, and with the strap off the eased paces apply.
- [ ] **A mild day.** On a mild day, Home's Start of the same tempo starts
      it straight away, and no screen says anything of heat.

## A hot day's run never lowers the benchmark (Run27 call 14, 2026-11-15)

Affects: the run summary's new-paces card after a race, a time trial, a
tempo or an interval session, the weekly review's paces offer, and the
benchmark the app derives on the Programme page. A run started on a hot or
extreme day (the `runConfig.hotDay` the run screen saves) is read as an
effort that may raise the benchmark and never lowers it
(`heatHoldsBenchmark`). Unit and page tests drive it; no phone has shown
it.

- [ ] **A slow hot run.** On a hot day (for example 30 °C at 60% humidity),
      with a confirmed benchmark, run a 5K as "Race effort" well slower
      than the benchmark. Passing: the run summary shows no "Your saved
      targets may be too quick right now" card, and Settings → Run plan's
      paces are unchanged. In the Firebase console the run's
      `runConfig.hotDay` is `true`.
- [ ] **The same on a mild day.** Run the same slow 5K on a mild day.
      Passing: the summary offers slower paces, as before.
- [ ] **A fast hot run.** On a hot day, run a 5K faster than the
      benchmark. Passing: the summary offers the faster paces (Pro's to
      take, with Try Pro free or See Pro on a free account).

## Today's coolest hour (Run26 call 5, 2026-11-14)

Affects: the `getCurrentWeather` callable, whose answer now carries
`hours` (the next twelve hours' start, air temperature and dew point, read
from the same MET Norway response, `nextHours` in
`functions/lib/metWeather.js`), the client's weather read
(`src/lib/weather.ts`), `coolestHourAhead` in `src/lib/heatAdjustment.ts`,
and `HeatPanel`'s line on the run's card, the full setup, the tile picker
and Home's day peek: "Coolest at 21:00, 24 °C against 32 °C now." Named
only on a hot day, for an hour still to come today that starts at least an
hour from now, is a T+DP band (10 °F) cooler and has air a whole degree
cooler. Temperatures are °F only where the phone's region reads °F (the
US, LR, MM, BS, BZ, KY, PW, FM, MH, and since Run27 call 4 PR, GU, VI, AS
and MP, from the region the locale names) and
°C everywhere else, the setup strip included; the distance unit plays no
part. The callable ships with the next production
release (Deploy production runs the functions deploy for any change under
`functions/` and reads `getCurrentWeather`'s deployed source back); until
then no line shows anywhere. Unit and page tests drive it; no phone has
shown it.

- [ ] **The deployed callable sends hours.** After the release that
      carries this, open a run's setup on the web build with location
      allowed and read `getCurrentWeather`'s response in the browser's
      network panel. Passing: it has the six fields it had, and `hours`
      with twelve entries an hour apart, the first after now.
- [ ] **The line on an iPhone, on a hot day.** On a hot afternoon (for
      example 30 °C at 60% humidity), with a run planned today and location
      allowed for Tropos: Home's day peek and the run's card show "Coolest
      at HH:MM, X °C against Y °C now." with a later hour of today, and
      HH:MM is the phone's own clock, not UTC. With the iPhone's region
      the United Kingdom and Tropos on miles, the line and the setup strip
      read °C; with the region the United States, °F. If a UK phone shows
      °F or a US phone °C, the web view's `navigator.language` is not
      naming the region: note what it reads (Safari's Web Inspector).
- [ ] **A US territory reads °F (Run27 call 4).** With the iPhone's region
      Puerto Rico (or Guam), open a run's setup. Passing: the setup strip
      and the coolest-hour line read °F. If they read °C, note what
      `navigator.language` reads there: iOS may name the US, not the
      territory, which would read °F anyway.
- [ ] **An older build keeps working.** A TestFlight build from before
      this change, against the deployed callable: the setup strip still
      shows the weather and "Weather data from MET Norway", and a hot day
      still shows "Hot today".

## A Bluetooth heart rate sensor, and easy runs on heart rate (Run24 (12), 2026-11-14)

Affects: Settings › Run plan's Heart rate sensor (`HeartRateSensorSection`), the app's own CoreBluetooth plugin (`ios/App/App/HeartRateSensorPlugin.swift`, registered in `TroposBridgeViewController`), Info.plist's `NSBluetoothAlwaysUsageDescription` and `bluetooth-central` background mode, the run's heart rate stream (`heartRateSource.ts`: the sensor, and the Watch when no sensor reading is fresh), the easy cue's heart-rate path (`checkEasyHeartRate`: over the top of Zone 2 by more than 3 bpm for a minute), and the run summary's heart rate card for any run, the treadmill's too. Parser, stream, cue, store and card are unit-tested; the Swift is compiled only by CI's simulator job, and no phone or sensor has run it. Use a standard build (no Watch pilot) first, then the pilot with both.

- [ ] **Pairing a strap.** Wear a chest strap (a Polar H10, Garmin HRM or Wahoo TICKR) and open Settings › Run plan › Heart rate sensor › Pair a sensor. Passing: iOS asks for Bluetooth once, with the purpose string; the strap appears by name within 30 seconds; Pair shows its name and "Connected · N bpm" with the reading moving; Forget returns to "No sensor paired". Refusing Bluetooth shows "Bluetooth is off for Tropos" with Open settings, which opens Tropos's page in Settings.
- [ ] **An armband and a strap already in use.** Pair an optical armband (a Polar Verity Sense or Scosche) the same way; then, with the strap connected to another app, search again. Passing: both are found and read.
- [ ] **A run with the strap.** Start an outdoor easy run with the strap paired. Passing: the HUD shows HR and its zone within a few seconds of Start; the summary shows "Time in zone · Sensor covered N% of moving time" with the zones adding up to about the moving time; the saved run's detail shows the same card.
- [ ] **Losing and regaining it mid-run.** Mid-run, take the strap off for two minutes, then put it back; on another run, walk 30 m away from the phone and back. Passing: the HUD drops the reading within about 20 seconds and shows it again on reconnect without a tap; the run never stops; the summary's coverage falls by about the time it was off, and a run under half covered says "Partial reading" with no zones.
- [ ] **The cue with the phone locked.** On an easy run with the strap, lock the phone and run hard enough to stay a few beats above Zone 2's top (Settings › Run plan shows it) for over a minute. Passing: the easy cue speaks with the screen locked, at most three times a stretch; a short hill does not set it off; easing back to Zone 2 for 15 seconds ends the stretch.
- [ ] **Coverage under 50%.** Pair the strap, start a run, and take it off for more than half the run. Passing: the summary shows average and highest bpm and "Partial reading: heart rate covered N% of moving time, so time in zones isn’t shown."; nothing in the run's calories, the week's load or readiness changes with or without the strap.
- [ ] **A treadmill run.** Start a treadmill easy run with the strap. Passing: the HUD shows heart rate, the easy cue speaks over Zone 2 as outdoors, and the summary shows the card.
- [ ] **The Watch and a strap together (pilot build).** With Watch runs on and the strap paired, run outdoors. Passing: the HUD's heart rate follows the strap (compare with the strap's own app); take the strap off and the Watch's reading takes over within about 15 seconds; the summary names the source that covered most of the run.
- [ ] **A reloaded web view.** Mid-run with the strap, force the web view to reload (Safari Web Inspector's reload on a development build), then finish. Passing: the summary's coverage includes the time before the reload (native kept the readings).
- [ ] **App Review.** In the App Store submission notes, say the `bluetooth-central` background mode keeps a paired heart rate sensor's readings arriving while a run is recorded with the screen locked.

## Auto-pause reads the phone's motion as well as GPS (2026-11-14)

Affects: when a run's clock stops and starts by itself on iPhone
(`src/lib/runAutoPause.ts`, fed by the new `MotionActivity` plugin,
`ios/App/App/MotionActivityPlugin.swift`, through
`src/lib/runMotionSource.ts`), the Motion & Fitness prompt on the first
outdoor run with auto-pause on (`NSMotionUsageDescription`), and the
privacy policy's "Motion During Runs (iPhone)". The web keeps the GPS-only
rule. The decision table is unit-tested and the page wiring is tested with
the sensors stubbed; CI's `ios-native-compile` builds the plugin for the
simulator, which has no motion sensors. Only a phone outside shows the
rest. For each run, record Strava's moving time on the same run (Strava
recording on the same phone or a second one) beside Tropos's duration.

- [ ] **The prompt.** On a fresh install, start an outdoor run with
      auto-pause on. Passing: iOS asks for Motion & Fitness with the
      auto-pause reason while GPS is being found, after or beside the
      location prompt, and the run starts either way. Refuse it on a
      second install: the run auto-pauses on GPS as before, with no error.
- [ ] **Crossings.** A city run of 5 km or more with at least four stops
      at crossings, the phone in a pocket or armband. Passing: each stop
      shows "Auto-paused" within about 4 s of standing still, with no
      resume while standing even between tall buildings, and the clock
      starts within a second of setting off. Tropos's duration is within
      10 s of Strava's moving time.
- [ ] **Jogging on the spot.** At one crossing, jog on the spot. Passing:
      the clock keeps running, as Strava's does.
- [ ] **A hill.** A run with a climb steep enough to slow to a walk or a
      hike. Passing: no auto-pause on the climb; duration within 10 s of
      Strava's moving time.
- [ ] **A run-walk session.** Start a planned run-walk and stand still for
      a whole walk once. Passing: no auto-pause in any walk, walking or
      standing, and the next run's cue comes when the walk's time is up.
      Stopping during a run segment still auto-pauses.
- [ ] **Locked in a pocket.** A run of 3 km or more with the screen locked
      and the phone in a pocket, with two stops. Passing: both stops pause
      and resume (the Live Activity reads Paused, then the time moves
      again), and the duration is within 10 s of Strava's moving time.
- [ ] **A tunnel or a bag.** If a route has an underpass or tunnel, stop
      once inside it; or run with the phone in a bag. Passing: the stop
      pauses and setting off resumes with no GPS fix.
- [ ] **With the Watch.** In the connected-training pilot, stop at a
      crossing. Passing: the Watch shows Paused, and its Resume restarts
      the clock.

## Time as Strava keeps it: moving time with auto-pause off, elapsed time shown (Run28, 2026-11-15)

Affects: the finish of a run recorded with auto-pause off and no manual
pause (`src/lib/runMovingTime.ts`, wired in `src/pages/Run.tsx`'s finish):
its saved duration, average pace and splits are its moving time, the
GPS-only auto-pause rule replayed over the fixes the run screen saw, and its
distance is unchanged. The finish screen and the run's page show "Elapsed
time" under "Moving time" when the two are a minute or more apart
(`src/lib/runElapsed.ts`); best efforts are timed on elapsed time, and the
goal race's time is its elapsed time. The replay is unit-tested on traces
built in code and the page wiring with a stubbed GPS; how a real phone's
fixes read at a crossing (their speed, how many become points) only a run
outside shows. Record Strava on the same run (the same phone or a second
one) for each row.

- [ ] **Two stops at lights, auto-pause off.** Turn auto-pause off in the
      run setup and run 3 km or more with two stops of about 40 s at
      lights, the phone in a pocket or armband, without touching Pause.
      Passing: the finish screen's Moving time is within 15 s of Strava's
      moving time, its Elapsed time within 5 s of Strava's elapsed time,
      and the distance within 1% of Strava's. Write all four down. The
      run's page shows the same two figures after saving.
- [ ] **The splits.** On the same run, the kilometre with a stop in it.
      Passing: its split is within 15 s of Strava's split for that
      kilometre, not 35 s slower.
- [ ] **No stops.** A run of 2 km or more with auto-pause off and no
      stops. Passing: one figure, "Time", and it matches Strava's moving
      time within 5 s.
- [ ] **A manual pause.** Auto-pause off, one stop, and one Pause tapped
      by hand. Passing: the time is the clock's, as Strava keeps a run
      with a pause on its timer, and Elapsed time shows if the pause was a
      minute or more.
- [ ] **Best efforts.** On a run with a stop inside its fastest
      kilometre, the 1K under Best efforts. Passing: within 5 s of Strava's
      best 1K, the stop counted in both.
- [ ] **Large text.** At the largest text size, the finish screen and the
      run's page with both times shown. Passing: "Elapsed time" and its
      figure wrap inside the time's cell and nothing runs past the card.
      (The large-text capture spec needs the emulator rig, which this
      change's checkout could not run.)

## Apple Watch companion: device acceptance kit (2026-11-14)

The last step before `WATCH_RUN_RELEASE_ENABLED` and
`VITE_CONNECTED_TRAINING_ENABLED` are turned on for a standard build. Every
first-release item in `docs/proposals/connected-training.md` is built and
unit-tested (its "First release: built and tested" table), and both native
targets compile in CI's `ios-native-compile` job, but no device has run
them: everything below is what only a paired iPhone and Watch can show. It
covers the proposal's native feasibility gate (G1 to G6) and its acceptance
matrix. Run it in one sitting with a pilot build ("Connected training pilot"
in What to Test, docs/ios-release.md "Pilot builds on TestFlight") on a test
account, Save workouts to Apple Health off until the export block. Plan
about an hour: two short runs outdoors, then checks standing still. When
every row passes, ask for the flip; when one fails, write what you saw on
the proposal and keep the gates off (the proposal's "If this gate fails").

Affects: `ios/App/TroposWatch/` (the Watch app), `ios/App/App/WatchRunCoordinator.swift`,
`WatchRunPlugin.swift` and `HealthWorkoutStore.swift` (the iPhone side),
`src/lib/watchRunBridge.ts`, `watchRunStep.ts`, `watchRunSyncStatus.ts`,
`healthWorkoutExport.ts`, `src/pages/Run.tsx`, `RunSummary.tsx`, Settings →
Apple Health.

**Record first** (write the answers into the row when you tick it):

- [ ] **The devices.** iPhone model and iOS version; Watch model and watchOS
      version (the Watch app's minimum is watchOS 9, the iPhone's iOS 15.4);
      the TestFlight build number and the commit in its What to Test note.
- [ ] **The setup.** Settings → Apple Health on the iPhone: Use Watch for
      runs on, Save workouts to Apple Health off. The Watch app installed
      from the iPhone's Watch app. Today has a planned interval or tempo
      session, or build one in the run setup's interval options with short
      steps (a 1 min warm-up, 3 × 200 m with 60 s recoveries, a 1 min
      cool-down) so the steps come round quickly.

**Run A: a structured session, phone in a pocket, locked** (G1, G2, G3):

- [ ] **K1. The Watch asks once, with the right words.** Start the session
      on the iPhone, then open Tropos on the Watch (this release does not
      open it for you). Passing: it shows the run, and its Health prompt
      names heart rate (read) and
      workouts (save) with the Watch's texts: "Tropos reads heart rate
      during a run you start on your iPhone…" and "Apple Watch asks this of
      any app that runs a workout session… The Watch saves no workout to
      Health." After Allow, heart rate shows within 30 s.
- [ ] **K2. The step on the wrist.** Passing: the Watch shows the step the
      phone shows: "EASY" over "Warm-up" with its countdown (within a second
      of the phone's), "Next:" naming the first rep. At the warm-up's end
      the Watch buzzes once (Apple's start haptic) and shows the rep's
      heading ("… · REP 1/3"), its distance or time and pace target, metres
      or seconds left, and "Next: Recover"; the recovery buzzes the stop
      haptic; the last step says "Last step"; after it "All steps complete"
      with the success haptic. No buzz when the run starts. Note any step
      whose words differ from the phone's.
- [ ] **K3. With the phone locked.** Lock the phone and pocket it for at
      least two step changes. Passing: the Watch's time, distance and step
      keep moving, each step change still buzzes, and "Last update" never
      shows. Write down how often the figures moved (every second, every few
      seconds, or stopped). If they stop while the phone is locked, the web
      view is not running and the wrist controls cannot be promised (G2):
      stop here and record it.
- [ ] **K4. Pause and Resume from the wrist, phone locked.** Tap Pause on
      the Watch. Passing: within 8 s the Watch shows Paused (never "No phone
      response"), and on unlocking, the phone is paused at the same time.
      Resume from the wrist the same way. Then tap Pause twice quickly:
      one pause, the second tap refused or greyed.
- [ ] **K5. Heart rate with the wrist down.** Run two minutes with the wrist
      lowered. Passing: on the finish screen the heart rate card shows Time
      in zone (the Watch covered at least half the moving time), with no
      gap at the step changes longer than a few seconds (each haptic pauses
      HealthKit's collection while it plays).
- [ ] **K6. Lose the phone, find it again.** Mid-run, turn off Bluetooth
      and Wi-Fi in the iPhone's Settings app for 30 s (Control Center keeps
      the Watch connected), or leave the phone behind and walk out of range.
      Passing: the Watch says "Phone disconnected", Pause and End grey out,
      the phone keeps recording; once connected again the Watch says
      "Reconnecting to iPhone…" and then shows the phone's state, and
      nothing tapped while disconnected happens afterwards.
- [ ] **K7. End from the wrist, then lose the app.** With the phone locked,
      tap End run and confirm. Passing: the Watch says "Review and save on
      iPhone". Force-quit Tropos on the iPhone and open it again: Home
      offers the run waiting to be saved, and it opens on that run's finish
      screen. Save. Passing: the Watch shows "Saved on
      iPhone · syncing", then "Synced to Tropos"; History holds one run, and
      the planned session is done once.
- [ ] **K8. End twice.** On the next run, tap End and confirm twice before
      the Watch answers. Passing: one finish screen, one saved run.

**Run B: a free run, then the edge cases** (acceptance matrix):

- [ ] **K9. A free run.** Start a free run (not the planned one). Passing:
      the Watch mirrors it with no step block; the save gives only the plan
      credit the claim map would without a Watch.
- [ ] **K10. Saved offline.** Finish, turn on airplane mode on the iPhone,
      Save (privacy zones confirmed earlier in the session), force-quit,
      reopen, turn airplane mode off. Passing: the Watch shows "Saved on
      iPhone · syncing" until the run reaches the server, then "Synced to
      Tropos"; one run in History.
- [ ] **K11. The Watch app quit mid-run.** During a run, force-quit the
      Watch app and open it again. Passing: it shows the run and the current
      step with no buzz, and heart rate comes back.
- [ ] **K12. No Watch.** With the Watch off, start and save a short run.
      Passing: the run works as before; no heart rate card and no 0 bpm;
      Settings → Apple Health reads Connection lost or Watch app not
      installed, never a permission verdict.
- [ ] **K13. Heart rate not allowed.** In the Health app, turn off Heart
      Rate for Tropos and run briefly. Passing: the Watch shows "—" for
      heart rate, never 0; Settings says "No heart rate yet?" with the way
      to Health's Data Access, not "Denied".
- [ ] **K14. Another account.** Sign out on the iPhone. Passing: the Watch
      shows "Start a run on your iPhone". Sign in as another account and
      start a run: nothing of the first account's run, heart rate or step
      shows on the Watch.

**Apple Health** (G4; the export block on a test account):

- [ ] **K15. Export off writes nothing.** After Runs A and B, open Health →
      Browse → Activity → Workouts. Passing: no Tropos workout and no
      workout from the Watch app; the Activity rings count the runs once,
      from the Watch's own movement.
- [ ] **K16. Export on writes one.** Turn on Save workouts to Apple Health,
      run and save. Passing: exactly one Tropos workout, its start and end
      the run's recording, its duration the moving time (not the GPS wait
      or pauses), no route; the Move ring counts it once.
- [ ] **K17. Reinstall.** Delete the app, reinstall, sign in. Passing: no
      second workout for the same run, now or after the next foreground.
- [ ] **K18. Write access off, then on.** Turn off workout writing for
      Tropos in Health, save a run: Settings shows a pending update. Turn it
      on and tap Try again. Passing: the workout appears once, and the
      pending update goes (the verified-absence fix, `HealthWorkoutStore`).
- [ ] **K19. Removed in Health, then deleted in Tropos.** Delete an
      exported run's workout in Health, then the run in Tropos. Passing: no
      pending update is left in Settings after the next foreground.
- [ ] **K20. Deleted on another device.** Delete an exported run on the web
      app. Passing: on the iPhone's next foreground the workout leaves
      Health and Settings shows nothing pending.
- [ ] **K21. A time zone change.** Save a run after moving the iPhone to
      another time zone (Settings → General → Date & Time). Passing: the run
      stays on the day it started; the Health workout keeps its actual
      start and end.

**The screens on the smallest watch** (found on the Watch simulator, 18 December 2026):

- [ ] **K23. Nothing off the screen on a 40 or 41 mm watch.** At the
      Watch's default text size. With a lift open: the exercise's name,
      both steppers and Log set show without scrolling, and a rest shows
      its time, +15s and Skip rest. With a run open: the four figures and
      Pause (Resume when paused) show without scrolling, "152 bpm" on one
      line, End run one scroll below. Passing: all of that, the screen's
      round corners clip no button, and the − and + (35 pt tall on a 40 mm
      watch, shorter than Apple's own) are easy to hit mid-set. The
      simulator's frames (`ios-screens.yml`'s `watch` job, the
      `watch-screens` branch: a 40 mm SE and a 46 mm Series 10) are the
      reference; they cannot show the corners or a finger. Note the Watch
      model. On an interval run the step fills the screen and Pause is a
      scroll below it on every size: say if that got in the way.

**Packaging, from the run that built the pilot** (G6):

- [ ] **K22. Both apps signed.** The pilot run's logs show the Watch app
      signed with its own App Store profile (`com.tropos.app.watchkitapp`),
      HealthKit in both, and the archive verified with
      `--expected-connected-training YES`, including the Watch app's audio
      background mode and its two Health texts.

## The weeks ahead and "Why this run" for a plan with no race date (Run24 (3), 2026-11-14)

Affects: Train's run tab (`RollingPlanCard`, `RollingWeeksAhead`) and "Why this run" on Home's day peek, Train's day card, the day's sheet and the run's launch card (`rollingSessionContexts`). Unit and component tests drive them against the generator and the rollover; no phone has shown them, and no capture was taken.

- [ ] **The card.** On a Build to 10K plan in its first week, open Train's run tab. Passing: under the day's card, "Plan, no race", "Build to 10K" and its line; "The weeks ahead" opens on twelve weeks, "Lighter week" on the third, seventh and eleventh rows, long runs that climb to "Long 12K", and a last line naming the week the long run holds from. At 320 px and with large text, nothing runs off the card.
- [ ] **A plan past its climb.** On a plan some months in, open the weeks ahead. Passing: the last line reads "The long run holds at 12 km, with a lighter week every fourth."; on a miles account, in miles.
- [ ] **Why this run on Home.** Tap a planned long run on Home's week strip, then "Why this run". Passing: "Why it’s in your week" says the long run climbs a step at a time to the plan's longest, or holds there; in a lighter week it says so; a time trial says it finds your paces. The day's sheet, Train's day card and the run's launch card say the same.
- [ ] **No flash on Home.** Open Home cold on such a plan. Passing: Home draws as before, with nothing on it waiting for the plan's weeks.

## One lighter-week offer for both sports, in the words of its reason (Q11, 2026-11-13)

Affects: Train's "Consider a lighter week" banner. It is offered whenever
the engine recommends a lighter week and one can be taken, for a week of
lifting, of running or of both (a lifting-only week was never offered one),
and it now shows on the Run tab too, first among the week's notices (the
ease-week nudge waits while it shows). Its words name the engine's reason
(recovery score low, two high weeks running, or the plan's targets missed)
and the sport furthest over its usual week, then what a lighter week does
for the plan the person has. Unit-tested; no phone has drawn it.

- [ ] **A lifting-only week.** Seed a lifter whose last 7 days the engine
      flags. Passing: the Lift tab offers a lighter week, and its line starts
      "You lifted" with a per cent and never says running.
- [ ] **A running-only week, on the Run tab.** Passing: the offer leads the
      Run tab's notices, says "You ran …", and "Take a lighter week" shortens
      the runs left; it is gone from both tabs once taken, and dismissing it
      on one tab dismisses it on the other.
- [ ] **Each reason.** With weeks seeded for each: the recovery line ends
      "and your recovery score is low", the sustained one reads "… two weeks
      in a row", and the missed-targets one "… while missing your plan’s
      targets".
- [ ] **Race taper.** A runner in a race's taper or race week. Passing: no
      offer on either tab.
- [ ] **Larger text, 320 px.** Passing: the two sentences wrap inside the
      banner with the button under them.

## The day's fuel label on Food and Home (Q29, 2026-11-13)

Affects: Food's wheel (a line under it, above Details) and Home's food card
(a line under the macros, before a post-session note). Unit-tested; no phone
has drawn it.

- [ ] **The eve of a long run.** With a long run of 75 minutes or more
      planned tomorrow and a rest or easy day today, open Food and Home.
      Passing: both say "Long 20K tomorrow, fuel up today" (in miles for a
      miles account) in the food orange, one line each; Food's other days
      do not.
- [ ] **Race week and a taper.** In a race's final days, and in its taper
      week. Passing: both say "Race week, carb load", then "Taper week", for
      a free account as for Pro.
- [ ] **Any other day.** A hard lift day and a rest day. Passing: no label
      on either screen; "Hard session" does not come back to the wheel.
- [ ] **Room.** At 320 px and with larger text, on a label day. Passing: the
      line wraps under the wheel without pushing Scan under the tab bar.

## Hidden posts under Social & privacy (App1 Q38, 2026-11-13)

Affects: the report form's Hide from my feed (it now writes
`users/{uid}/hiddenPosts/{activityId}` in the account, not this device's
local storage), the feed and the Social tab's unread count that leave hidden
posts out, and the new Settings → Social & privacy → Hidden posts page
(`/settings/hidden-posts`). Needs the rules deploy (Deploy production runs it
before Hosting; the iOS build must not go out before the rules are live, or
every hide is refused). Unit-tested on the Firestore fake; the rules tests
ran on a local emulator. No phone has drawn it.

- [ ] **Hide on the phone, see it gone on the web.** Report a post, keep Hide
      from my feed on, submit. Passing: the post leaves the feed at once, also
      in aeroplane mode, and is gone from the web build's feed signed in as
      the same account.
- [ ] **The list.** Open Settings → Social & privacy → Hidden posts. Passing:
      the post shows with its author, its one line ("Easy run · 5.2 km ·
      12 Nov") and Unhide; nothing runs past the screen at 320 px with large
      text.
- [ ] **Unhide.** Tap Unhide. Passing: the row goes, "Back in your feed"
      offers Undo, and the post is back in the feed on both devices.
- [ ] **An updated build keeps the old hides.** On a phone that hid a post
      with a build from before this change, install the new one. Passing:
      the post stays hidden, and it shows in Hidden posts.
- [ ] **A block.** Block the author of a hidden post. Passing: the post
      leaves the Hidden posts list (it stays hidden); unblock and it is back
      in the list.

## Settings asks the sex the calorie maths uses (App1, 2026-11-13)

Affects: Settings → Profile. "Gender" (Male, Female, Prefer not to say),
which wrote a field nothing read, is now "Sex for calorie calculation"
(Male, Female), as setup asks it, with a line saying what it is for.
Unit-tested; no phone has drawn it.

- [ ] **The targets follow it.** An account with a goal weight changes
      Male to Female in Profile. Passing: Food's and Home's calorie target
      drops within a few seconds, and Settings → Nutrition shows the same
      number.
- [ ] **An older account.** An account set up before `sex` existed, with a
      gender of Female. Passing: Profile shows Female selected; nothing is
      written until it is tapped.

## The year of birth replaces the age range (App1, 2026-11-13)

Affects: setup's About you and Settings → Profile. Both ask "Year of birth"
(four digits on the number pad) where they asked an age range; Settings →
Nutrition shows the age worked out from it, read-only. The age the calorie
target and the heart-rate zones use is worked out from the year. A year
later than this year less 16 is refused with setup's under-16 line.
Unit-tested; no phone has drawn it.

- [ ] **The iOS field.** On an iPhone, at About you and in Profile. Passing:
      tapping the field opens the number pad, autofill may offer the year,
      four digits fit at 320 px with the text at double size, and leaving
      the Profile field saves it (the targets change on Food within a few
      seconds for an account with a goal weight).
- [x] **The under-16 line.** At About you, type this year less 15. Passing:
      "You need to be at least 16 to use Tropos." shows at once and Continue
      stays off; this year less 16 clears it.
      Superseded: Biz1 call 4 raised the minimum age to 18 (`AGE_YEARS` in
      `src/lib/bodyMetrics.ts` and `functions/profileSanitizer.js`). Setup now
      says "You need to be at least 18 to use Tropos.", pinned by
      `src/lib/__tests__/age.test.ts`. (Triage for launch-list.md,
      2026-11-29.)
- [ ] **An older account.** An account set up with an age range, so with an
      `age` and no `birthYear`. Passing: Profile's field is empty with "Until
      you add it, they use an age of N."; Nutrition keeps its Age field;
      adding a year in Profile turns Nutrition's Age read-only.
- [x] _(Retired 2026-12-19: Compat1 keeps no code for data an older build saved before the first release, so a draft with an age range is no longer read differently.)_ **A draft from before.** A setup draft saved at the review before this
      shipped. Passing: setup opens on About you for the year, and Back to
      review returns to the review.

## The plan's retired fields are stripped (App1 Q24, 2026-11-13)

Affects: `users/{uid}/programState/current`. Seven fields nothing reads are
no longer written: `fatigueScore`, `plateauResponses`, the plan's own
`templateId` (never a run day's), `recoveringMuscles`,
`settings.microloading`, `trainingBlock.amnestyWeeksLeft` and
`deloadSnapshot.fatigueScore`; `updatedAt` stays. The server deletes them
silently on every programme command and never refuses a command or a plan
save for one, so a stored plan, or an older app that still writes
`fatigueScore`, keeps working. The one exception, since Compat1 (19 December
2026): a settings command that names `microloading`, which only an app from
before then sends, is refused. Tested against a fake and in the emulator
suite. Run these after Deploy production has shipped the change (the
functions go out before the web build; the iOS build comes later), from
the repo root with the usual operator credentials. The script is
`functions/scripts/stripRetiredProgramFields.js`.

- [x] **Dry run.** Run the script with `--project adaptive-fitness-af8bb`
      and nothing else. Passing: a JSON report with `dryRun: true`, `plans`
      about the number of accounts with a plan, and a count for each of the
      seven fields (`fatigueScore` close to `plans`); nothing written.
      Done 15 Nov 2026 by the App1 data cleanup workflow, run
      `43730653184`: "8 of 8 plan(s) carry a retired field", nothing
      written.
- [x] **Strip.** The same command with `--apply` added. Passing: `stripped`
      equals the dry run's `carrying`. If it stops partway (a plan deleted
      mid-run), run it again, from the start or with `--after` and the last
      printed `cursor`. A second dry run then shows `carrying: 0`, or only
      plans an older app has written `fatigueScore` back to, which the
      server deletes again on their next command. Nothing else is needed.
      Done 15 Nov 2026, run `43730910060`: stripped 8 plans, and its
      recount read 0 of 8. The counts on 18 Nov (runs `44219681773` and
      `44233694983`) read 0 of 8 again. The script and workflow were
      removed with Compat1 (19 Dec 2026).
- [ ] **Lighter week on a stripped plan.** On a phone, on a plan the strip
      has run over, Apply lighter week, then Undo. Passing: both work and
      the week's sets come back as they were.

## The streak keeps the plan's rest days (Q32, 2026-11-13)

Affects: Home's streak chip and Your streak (the plan's rest days have a
solid ring, and a day off covered a dashed one), the evening streak
reminder and its first-week nudge on the phone, the server's 19:00 streak
push, and the streak other people see on a public profile. A rest day is a
day the plan holds no session; a missed planned session is still the one
forgiven day in seven, and a second within the week, or two missed sessions
with nothing logged between, ends the streak. No plan, no rest days.
Unit-tested; no phone has shown it.

- [ ] **A rest day on a phone.** With a three-day lifting plan, lift on a
      Monday and log nothing on Tuesday. Passing: Tuesday's flame shows one
      more day than Monday's; Your streak rings Tuesday; no evening reminder or
      streak push arrives on Tuesday.
- [ ] **The training day after.** Log nothing on Wednesday, a lifting day,
      until the evening. Passing: the streak still shows in the morning (not
      0), and the 19:00 push or the local reminder arrives as before.
- [ ] **Someone else's view.** From a second account, open the first
      account's profile on its rest days without the first account opening
      the app. Passing: its streak shows, and reads 0 two days after a
      missed session.
- [ ] **No plan.** On an account whose week holds no session, log on
      alternate days. Passing: the sheet's words say one rest day in seven is
      covered, and the streak behaves as before.

## A finished lift gets what a finished run gets (Q30, 2026-11-13)

Affects: the lift's finish screen once Save workout has worked (from Train, a
saved routine and an empty workout), Food's refuel line, and the run's finish
(its props prompt and recovery-food link are now the same components).
Unit-tested; no phone has drawn it.

- [ ] **Nothing before the save.** Finish a lift. Passing: the review shows
      Save workout, with no Log recovery food, no props card and no Share.
- [ ] **Log recovery food.** Save a lift from Train, then tap Log recovery
      food. Passing: Food opens on today with "Nice workout. Refuel with
      protein and carbs." in the lifting purple, the grams left after it, and
      the cross takes it away. Back returns to Train with the session closed.
      From a saved routine or an empty workout, Back does not start the
      session again.
- [ ] **The run's line.** Save a run and tap Log recovery food. Passing: "Nice
      run. Refuel with carbs and protein." in the run's coral.
- [ ] **Props.** With a followed account that trained today, save a lift.
      Passing: the props card shows under the week, once that day, and Give
      props gives them.
- [ ] **Share to circle.** In a Circle, save a lift from Train and tap Share.
      Passing: Share to circle sits under the card's Share; it closes the card
      and opens the Circle sheet over the finish screen, dimming it, and sharing
      posts "completed a session" with no numbers. A saved routine or an empty
      workout offers no Share to circle there.

## Circuit mode: the runner on a phone (Circ1, 2026-11-18)

Affects: Train's Lift tab (the Circuit row under Empty workout), the new
full-screen `/circuit` page (the picker, the runner, the end question and
the finish) and a circuit's feed post. Unit-tested on a fake clock in jsdom; no phone has run one, and
the iOS web view's screen lock, speech and haptics are only seen on a
device.

- [ ] **The screen stays awake.** On the iOS app, start a 10-minute circuit
      and put the phone down without touching it. Passing: the screen stays
      on to the end. The page asks for a screen wake lock on the native shell
      too (`useWakeLock({ onNative: true })`) while the clock runs, and lets
      it go on Pause; if the web view offers none, the screen sleeps after
      the Auto-Lock time.
- [ ] **Away and back.** Mid-work, switch to another app for about 10
      seconds and come back. Passing: the runner shows the step the clock
      says, with the right seconds left. Then switch away for two minutes.
      Passing: on return the circuit is paused on the step it was left on,
      with the seconds it had then, and the finish's minutes leave out the
      time away. The voice says nothing while the app is in the background.
- [ ] **Back asks.** In the browser, or with an Android back, press Back
      mid-circuit. Passing: "End circuit?" opens and the clock stops; Keep
      going carries on, and a second Back asks again.
- [ ] **The voice.** With the ringer on, run a circuit. Passing: "First up,
      Bodyweight Squat. Get ready." at the start, "Push-Ups. Go." at each
      move, "Rest. Next, …" at each rest, "Last one. … Go." on the final
      interval, "Switch sides." halfway through a Dumbbell Row (home gym,
      20 minutes), and "Circuit done." at the end; the speaker
      button mutes it.
- [ ] **Haptics.** Passing: a tap at each work and rest, a light one at the
      switch.
- [ ] **Under 7 minutes.** End a circuit after a minute. Passing: "End
      circuit?" says it won't be saved, End without saving goes back to Train,
      and no workout appears in History.
- [ ] **A save, online and offline.** Finish a 10-minute circuit, tap Easy and
      Save circuit. Passing: "Circuit saved", back on Train, the week counts
      one more session, and Home's streak counts the day. In flight mode:
      "Circuit saved. It syncs when you’re back online.", and it appears once
      the phone is back online. A first 7-minute circuit also ticks Home's
      "Finish your first workout".
- [ ] **The ladder.** Save a circuit rated Easy, then open Circuit again.
      Passing: that circuit's row reads "45 s on, 15 s off".
- [ ] **The post.** Save a circuit with automatic sharing on. Passing: the
      finish says it was shared, and Done goes back to Train; on another
      account that follows, the feed card reads the circuit's name, its
      rounds and minutes, "40 s on, 20 s off", its first three moves and
      "+2 more", with the first move's drawing. On a build from before
      circuits, the same post reads as a workout of 5 exercises.

## The retired "structured" run mode counted, then removed (App1 Q25, 2026-11-13)

Affects: `functions/scripts/countStructuredRunMode.js`, a read-only count of
the accounts whose profile (`runMode`) or plan (`programState/current`
`runPlan.mode`) still holds the structured run mode Run9 (3a) retired. The
removal that follows it (the mode out of the types, the scheduler, the
server's enums) merges only once this reads 0. Saved runs keep the mode as
history; their line does not hold the removal back.

- [x] **The count, before the removal merges.** From the repo root, with a
      service account that can read Firestore:
      `GOOGLE_APPLICATION_CREDENTIALS=/path/to/key.json node functions/scripts/countStructuredRunMode.js adaptive-fitness-af8bb`.
      Passing: `"holding": 0` and the line "No account holds the
      structured run mode: the removal can merge." Above 0, add `--uids`
      to see which accounts, and run it again once they have opened the
      app (each moves to free running when it does).
      Superseded: the removal merged in #3446, after #3385 moved the last test
      account off the mode, so a count before it is moot. (Triage for
      launch-list.md, 2026-11-29.)
      STATUS 2026-12-19: the App1 data cleanup run `44233694983` (18 Nov)
      moved the one account still on the mode to free running, and its
      count then read "No account holds the structured run mode". The
      script and workflow were removed with Compat1.

## One switch and one time per reminder; the app picks phone or push (App1 Q26, 2026-11-13)

Affects: Settings → Notifications (no push switch; Streak's time is a whole
hour, 08:00 to 21:00; Badges and challenges keep a switch each), the phone's
evening and Monday reminders, and the server's `hourlyStreakNudge` (the
streak push now goes at the chosen hour, not 19:00; the Monday recap at
09:00, not 08:00). Training days and meals still go from the phone only.
Unit-tested on both sides; no phone or deployed sender has shown it.

- [ ] **Streak by push, once, at its time, app closed.** On an iPhone build
      with push, turn Streak on with 18:00, log nothing that day and close
      the app. Passing: one "An evening reminder" at 18:00 local, and
      nothing from the phone itself (Settings shows "Arrives even with the
      app closed." under it, not a Next time).
- [ ] **Streak on the phone where push is off.** On a build without push
      (or an account whose push is off), turn Streak on with 18:00, open
      the app that morning without logging, then close it. Passing: one
      notification at 18:00, and Settings showed "Next: in … hrs" for it.
- [ ] **Weekly review, once, at 09:00 Monday.** An account with push on and
      something logged last week, app closed on Monday morning. Passing: one
      "Your week, reviewed" at 09:00 local (not 08:00), opening the review.
- [ ] **Turning a reminder on sets push up quietly.** On an iPhone whose
      account never had push, turn Weekly review on. Passing: one system
      prompt at most (the notifications one), the Badge and challenge
      switches stay off, and Streak does not turn itself on.
- [ ] **Off is off on both channels.** Turn Streak off on an account with
      push on. Passing: no evening push that day or the next, and no local
      notification either.
- [ ] **An account from before.** On an account that had the old "Push
      notifications" and "Streak nudges" on and never touched the phone's
      Streak switch, open Settings → Notifications. Passing: Streak reads
      on at 20:00, and the push comes at 20:00 (it came at 19:00 before).
- [ ] **Deployed sender.** After the functions deploy, read the deployed
      source of `hourlyStreakNudge` in the console. Passing: it calls
      `reminderChoices.streakReminderPushHour` and the recap
      `reminderChoices.reviewReminderByPush`.

## A dot on the Social tab for new activity (App1 Q34, 2026-11-13)

Affects: the Social tab (`BottomNavigation`, fed by `Layout` from the
notification tray's unread count in `useNotifications`) and Social's bell,
which opens the tray. The dot used to mean new posts in the feed since
Social was last tapped; it now means the tray holds something unread
(props, a comment, a follow request, an invite joined, a league result),
and it clears when the tray is opened or closed, not when the tab is
tapped. Unit-tested; no phone has drawn it.

- [ ] **A real notification.** From a second account, give props on a
      post of yours. Passing: within a few seconds a small purple dot sits
      on the Social tab's icon, on Home as well as on Social.
- [ ] **VoiceOver.** With the dot showing, move to the Social tab. Passing:
      it reads "Social, new activity"; with no dot it reads "Social".
- [ ] **Cleared by the tray.** Tap Social, then the bell. Passing: the dot
      stays after tapping the tab, and goes as the tray opens; it does not
      come back after closing the tray or relaunching the app.

## Steps offer a change to activity level; the steps tile leaves Home (Q31, 2026-11-13)

Affects: Food (a card under the wheel, today only, for a Pro account on the
formula's target, no manual target, not in a taper), Home (no Steps tile; the
Weight tile stands alone beside Water; the Apple Health prompt asks only a Pro
account on the formula's target), Settings → Apple Health (its words), and the
Health permission text iOS shows. The web never reads steps and never shows the
card. Unit-tested; no phone has drawn it.

- [ ] **The offer.** On an iPhone with Apple Health holding at least 5 days of
      steps last week, a Pro account whose stored activity level is far from
      them (for example Light at about 11,000 a day). Passing: Food shows
      "Your steps say Active" with last week's average, and "Active sets your
      target to … kcal, up from … kcal", where the second number is the
      wheel's.
- [ ] **Use.** Tap Use Active. Passing: the card goes, the wheel shows the new
      target, Settings → Nutrition shows Active selected with the same daily
      target, and the toast's Undo puts the old level and target back.
- [ ] **Keep.** Tap Keep Light. Passing: the card goes and does not come back
      on this phone or another signed into the account for 30 days.
- [ ] **A move down with a lift.** A week of few steps with one lift logged.
      Passing: no offer to move down that week.
- [ ] **Not offered.** A free account, a Pro account whose target has started
      adapting, and one with a manual target. Passing: no card, and on Home
      the Apple Health prompt does not ask a free account.
- [ ] **Home.** Passing: no Steps tile on Home at 393 and 320 pt with larger
      text; the Weight tile matches the Water tile's height and nothing runs
      past it.
- [ ] **The iOS permission sheet.** On a fresh install, connect Apple Health.
      Passing: the sheet's text says Tropos reads the daily step count to
      check the activity level the calorie target assumes.

## Runs from Apple Health: asked once, then added (Run31, 2026-12-18)

Affects: Home (the offer "Add your runs from Apple Health" to a plan with
running, the question "Found 3 runs. Add them?", then a line for each run
added since, with Remove), Settings → Apple Health (Runs, the switch), a
run's page ("From Apple Health · Apple Watch"), and the Health permission
text iOS shows. The web shows a sample and reads nothing. Unit-tested and
drawn on the web with the sample; no phone has read a real workout.

- [ ] **Which sources count for others.** Record a run on an Apple Watch,
      one in another app that writes to Health (Strava or Nike Run Club),
      and add one by hand in Health (Browse, Activity, Workouts, Add
      Data). Then turn the switch on. Passing: the watch run shows "Apple
      Watch" and no "Counts for you only"; the other two show "Counts for
      you only". If a watch or iPhone run says "Counts for you only", its
      `sourceId` (Console, filter `Health`) goes into `recordedByDevice`
      in `healthRunImport.ts`.
- [ ] **The question, once.** A plan with running, and runs in Health from
      the last 30 days. Tap the offer on Home. Passing: iOS asks to read
      workouts, its words naming running workouts; then the sheet lists
      the runs; Add puts them in history and the week's count with a toast
      saying how many, and the offer goes.
- [ ] **No means no.** On a second account tap No thanks, and on a third
      the ✕ on the offer. Passing: nothing is added, the offer does not
      come back after a relaunch, and Settings → Apple Health shows the
      switch off.
- [ ] **Added as they arrive.** With it on, record a run on the watch,
      let it reach Health on the phone, then open Tropos. Passing: Home
      shows "Added from Apple Health" with the run within a few seconds;
      Remove takes it out of history, it is not added at the next open,
      and it is still in the Health app.
- [ ] **Never twice.** With Save workouts to Apple Health on, record a run
      in Tropos, and a phone-led watch run. Passing: neither is added a
      second time.
- [ ] **Counts for others.** In a league or a challenge, add the watch run
      and the hand-entered one. Passing: the watch run moves the standing
      and the other does not, and its page says "Counts for you, not in
      leagues or challenges."
- [ ] **A second phone.** Sign in to the same account on another iPhone.
      Passing: Home offers it there, and iOS asks there before anything is
      read.
- [ ] **One workout, one run, on two phones.** With both iPhones on the same
      iCloud Health and the switch on in both, record one watch run and open
      Tropos on both. Passing: one run in history, under one id
      (`runs/health-…`). The id is the workout's HealthKit id, which this
      relies on being the same on both phones; if two runs appear, it is not.
      Then remove it on one, and open the other. Passing: it does not come
      back.
- [ ] **Off is off.** Turn the switch off as Home opens with a new watch run
      in Health, and again in airplane mode. Passing: the run is not added
      either time, and the switch is still off after a relaunch.

## The weekly review ends on the week ahead (App1 Q36, 2026-11-13)

Affects: the review's last card (`WeekAheadEnding`): the week's seven days
from the live plan, then any change offered for it (a realign from the
weekly check or the race check, a lighter week, new paces), each taken in
one tap through the command its own surface uses, then "Looks good", or
"Keep my plan" while an offer is open. Unit-tested with the plan reader
stood in; no phone has taken an offer from the review.

- [ ] **Opened from Monday's notification, before Home.** Passing: the card
      shows this week's days with their runs, not last week's plan or a week
      with no runs, once the plan has rolled over.
- [ ] **A lighter week, then Undo.** On an account Train offers a lighter week
      to, take it from the review, then tap Undo. Passing: Train shows the
      lighter week after taking it and the full plan after Undo.
- [ ] **Realign.** On a race plan the weekly check flagged, tap Realign my
      plan. Passing: the card says how many weeks were planned; Home does not
      open the fell-behind sheet afterwards.
- [ ] **Keep my plan.** With an offer open, tap Keep my plan. Passing: the
      review closes after the offer is set aside (a short wait at most), and
      neither Home nor Train asks the same thing again that week.
- [ ] **Lift-only, run-only and both.** Open a review on each kind of
      account, and a first review. Passing: every day reads Lift, a named
      run with its distance or minutes, or Rest; the card scrolls to its
      button at 320 px and with larger text.

## The profile's dead fields: stop, strip, then refuse (App1 Q24, 2026-11-13)

Affects: the profile document `users/{uid}`. No build from this release on
writes `adjustCaloriesForTraining`, `aiCalorieAdjustment`, `appleProductId`,
`autoPostBadges`, `autoPostRuns`, `autoPostWorkouts`, `crewId`,
`currentStreak`, `defaultVisibility`, `email`, `enableRolloverCalories`,
`goal`, `lastLogDate`, `longestStreak`, `macroTargets`, `targetCarbs`,
`targetFat`, `targetFiber`, `targetSodium`, `targetSugar`, `tdeeBase`,
`updatedAt`, or `program.startWeight`; nothing read them. The rules
allowed them (an older build's sign-up sends several, and the create checks
every key) until Compat1 (owner, 19 December 2026: no code for builds from
before the first App Store release), which refuses them and has the
callables warn on one. A one-off strip removed the stored copies on 15
November 2026 (7 of 7 profiles; a recount on 18 November read 0 of 7),
and Compat1 removed the script.

In this order:

- [x] **Ship a version older builds do not share.** Superseded by Compat1
      (19 December 2026): the rules refuse the fields without waiting for
      the version gate, so an older build's sign-up is refused instead.
- [x] **Dry run.** From the repo root, with `npm ci` done in `functions/`
      and gcloud application-default credentials for the project:
      `node functions/scripts/stripRetiredProfileFields.js --project adaptive-fitness-af8bb`.
      Passing: it writes nothing and prints how many profiles hold each
      field (`lastLogDate` should be about every account: sign-up stored
      it as null).
      Done 15 Nov 2026 by the App1 data cleanup workflow, run
      `43730653184`: "7 of 7 profile(s) hold a retired field", nothing
      written.
- [x] **Strip.** The same command with `--apply`. It prints a checkpoint
      after each page of 200; if it stops, run it again with
      `--after <the last checkpoint's cursor>`, or from the start. Passing: a
      second dry run reports `holding: 0`, and one profile in the Firestore
      console has none of the fields above (and `program` has no
      `startWeight`). Each profile written fires `onRaceGoalWritten` once,
      which returns without reading anything.
      Done 15 Nov 2026, run `43730910060`: stripped 7 of 7 profiles, and
      its recount read 0 of 7. The console look at one profile was not
      recorded.
- [x] **Raise the minimum version.** Superseded by Compat1 (19 December
      2026): it only kept older builds off before the rules refused their
      fields, and the rules refuse them now.
- [x] **Dry run again.** Closed 2026-12-19 (Compat1): the last counts, on
      18 Nov (runs `44219681773` and `44233694983`), read 0 of 7, and the
      rules now refuse a write of these fields, so no build can put one
      back. The script and its workflow were removed.
- [x] **Then merge the follow-up.** Done in Compat1 (19 December 2026):
      the RETIRED block is gone from `allowedUserFields()` (and the Apple
      product id from the two billing guards), with the registry's
      `retired` entries and the sanitiser's list. A sign-up on the current
      build reaching setup is the next row's check.
- [ ] **This build, on a phone.** Sign up with email, finish setup, log a
      weigh-in and undo it, and log something that moves the streak.
      Passing: setup finishes; the weigh-in's undo puts the weight back;
      the streak shows on Home and the profile badge; and in the console
      the new `users/{uid}` holds none of the fields above.

## Leagues, challenges and Spaces from the first day, filling up (App1 Q6, 2026-11-18)

Affects: Together (This week, Discover, the league's row), the league page,
the Spaces directory, the Feed's Spaces source and People's empty state.
The owner's "Show them, say filling up" reversed the 2026-11-14 section that
stood here, whose rows checked surfaces hidden below 10 people: none is
hidden now, whatever the count. Words: the league "The league starts once
10 people have joined. 4 so far." (count and bar from 3, no number before
`leagueStatus/current` exists) and "The league starts on Monday. 12 people
have joined."; a challenge "Filling up" under 3 joined, "12 joined" from 3;
a Space's card "Filling up" under 5 members (`src/lib/fillingUp.ts`). Unit
tests drive each surface on the Firestore fake; captures were taken from a
harness of the real components, since this sandbox has no Firebase CLI.

- [ ] **A new Tropos, on a phone.** On a database with no
      `leagueStatus/current` and no challenge or Space over its floor (a
      fresh emulator seeded with `seed:e2e` alone is one), sign in with an
      account that joined nothing. Passing: Together shows This week (the
      weekly challenge with "Filling up" under its name and Join challenge,
      then the league's row with "Starts once 10 people have joined"),
      Circles, and Discover (races, Spaces
      with "Filling up" on each interest card, the challenges to join);
      the Feed has three sources, Following, Spaces and Explore; People's
      "No suggestions yet" offers Browse spaces; `/league` shows the
      five badges, how points work and Join the league. Check in light and dark, and at the largest text size.
- [ ] **Joining while it fills.** On the same database, open the league,
      tap Join the league, then join the weekly challenge and a Space.
      Passing: the page says "You’re in" with the same line, and Together's
      row "You’re in · starts once 10 people have joined"; the challenge and the
      Space still say "Filling up" until the server's counts reach 3 and 5;
      nothing says a number the console does not show.
- [ ] **The counts arrive.** With `leagueStatus/current` at
      `{ joined: 4, needed: 10, open: false }`, a weekly challenge at
      `participantCount: 3` and a Space with 5 members. Passing: "The
      league starts once 10 people have joined. 4 so far." over a bronze
      bar, "3 joined" under the challenge's name, "5 members" on the
      Space's card.
- [ ] **App Review's account.** Signed in as the hidden review account on
      production. Passing: Together, the league and the Spaces directory
      are all drawn, each joinable, with no empty tab.

## One free week of a half or full marathon plan per account (Q85, 2026-11-13)

Affects: the same surfaces as Q85's rows above, and the profile field
`racePlanFreeWeekUsed` (value-gated in `firestore.rules`: `true`, or `null`
where never set, and kept once `true`). The first time a free account's half
or full marathon plan passes its free week, the app writes it on the profile
(`useRacePlanLocked`, from Home, Train's Run tab or the Run page); from then
on a new half or full marathon plan is Pro from its first week. The race
itself, recovery weeks, 5K and 10K plans and Pro or trial accounts are
unaffected. Unit-tested; the rules suite (`firestore.profile.rules.test.ts`)
has not been run against the emulator, and no phone has drawn it.

- [ ] **The record is written.** After the release, in the Firebase
      console, open a free test account's `users/{uid}` once its plan is in
      week 2. Passing: `racePlanFreeWeekUsed: true` is there, and no "Couldn’t
      save" toast showed on the phone.
- [ ] **A new race goal after the free week.** The same free account changes
      its race in Settings → Run plan to another half or full marathon.
      Passing: the note reads "Half and full marathon plans are part of Pro,
      and you’ve had your free week."; after saving, Home's run card and
      Train's Start offer Pro in the new plan's first week, with "After your
      free week, the plan is part of Pro."
- [ ] **A new race goal inside the free week.** A fresh free account sets up a
      marathon, then changes to a half marathon before its second week.
      Passing: the new plan's first week starts as usual (nothing was
      recorded yet), and it locks in its second week.
- [ ] **Race day, recovery, 5K and 10K.** On the account that has used its
      free week: Start race works on race day, recovery weeks start as usual,
      and a 5K or 10K plan starts every week.
- [ ] **Pro and trial.** An account that took Pro or a trial before its plan
      reached week 2 has no `racePlanFreeWeekUsed`; Start works throughout.

## Earned anniversaries (App1 Q58, 2026-11-14)

Affects: both finish screens, which now read
`users/{uid}/stats/anniversaries` after a save and show a full-screen
reveal for a 50th or 100th session, a year of Tropos or 1,000 km run, with
Share. Unit and component tests drive the rules, the marks and the reveal
on the Firestore fake; no phone has shown one or shared its card.

- [ ] **The 50th session on a phone.** On an account with 49 saved sessions,
      save a lift on the iPhone app. Passing: the reveal covers the finish
      screen edge to edge (safe areas kept, no tab bar under it), Share
      opens the share sheet with a square card that reads "Your 50th
      session", and the Firestore console shows `sessions50` with
      `shown: true`.
- [ ] **Once per account.** Open that finish again (Train's history, or
      the same session on the web build). Passing: no reveal.
- [ ] **An older account.** On an account with more than 100 sessions from
      before this build, save any session. Passing: no reveal, and the
      console shows `sessions50` and `sessions100` with `day: null`.

## Finishing a lift and checkout as one state each (App1 Q20, 2026-11-13)

Affects: the lift's finish screen (Save workout, Retry sync, the saved
screen's status line) and the iPhone's Start Pro, which now checks that
RevenueCat is the signed-in account before Apple's sheet opens
(`docs/state-machines.md`, "What App1 Q20 changed"). Unit-tested; no phone
has run either.

- [ ] **A lift saved as before.** Finish and save a lift online, then one in
      airplane mode and reconnect. Passing: Saved, then Waiting to sync and
      Saved once back online, exactly as before; Edit workout is gone once
      Save is tapped.
- [ ] **A reopened save.** Finish a lift in airplane mode, force-quit before
      it syncs, reopen online and tap Retry sync at once. Passing: the
      screen ends on Saved with Done, never "Needs attention" under Done,
      and no "Couldn’t save your workout" toast.
- [ ] **Start Pro on TestFlight.** On a TestFlight build with RevenueCat,
      tap Start Pro. Passing: Apple's sheet opens as before, and the boot
      trace lists "RevenueCat: account check" before the sheet.
- [ ] **Start Pro after a failed RevenueCat switch.** On one phone, sign
      out and sign in as a second account, turn on airplane mode as soon
      as sign-in finishes, and stay offline for more than six minutes so
      RevenueCat's switch and its three retries fail. Reconnect and tap
      Start Pro. Passing: the trace shows "switch account" before the
      sheet, and the purchase reaches the second account (Settings →
      Account shows Pro). Tapped while still offline, the paywall says
      "Couldn’t start checkout. Try again." and no sheet opens.

## One push a day, and a reminder stays on (App1 Q60 and Q62, 2026-11-14; Q62 reversed 2026-12-09)

Affects: every server push not from a person (`hourlyStreakNudge`'s
streak, first-week, recap and badge pushes; `hourlyChallengeAnnouncements`),
now at most 1 a day and 5 in any 7 local days per account
(`users/{uid}/settings/pushBudget`), the evening reminder first, then the
review, a closing challenge, new challenges, a badge (from 10:00 local).
Monday's review no longer silences that evening's streak reminder: on a day
the evening reminder may still go, the review push waits for it. Q62 had
every reminder go quiet after 3 ignored running; the owner reversed it on 9
December 2026 (the App1 row's STATUS): a reminder stays on until the person
turns it off, so its four checks (the opened signal, three ignored push and
phone reminders, a tap on a phone reminder) are retired unrun, and one
check below replaces them. Unit-tested; nothing has been seen on a phone or
a deployed sender.

- [ ] **One a day, by the order.** An account with push, the evening
      reminder on at 20:00, a streak of 2 or more, and a new badge earned
      that morning. Log nothing. Passing: no badge push in the day, one
      "An evening reminder" at 20:00, nothing else that day. The next day,
      with nothing else due, the badge push from 10:00 if it is under 2
      days old.
- [ ] **Monday with the evening reminder on.** Monday, push on, a review
      waiting, the evening reminder on with a streak a log would keep.
      Passing: no 09:00 "Your week, reviewed"; the evening reminder at its
      hour if nothing is logged. Turn the evening reminder off and the next
      Monday the review push comes at 09:00.
- [ ] **Five in seven days.** In the console, seed
      `users/{uid}/settings/pushBudget.sent` with five entries for the last
      six local days. Passing: no push from any non-social sender today;
      the sixth day after the oldest entry, one can go again.
- [ ] **Quiet hours.** Nothing from these senders between 22:00 and 08:00
      local, and no badge before 10:00, on an account in a time zone well
      away from UTC (Auckland or Los Angeles).
- [ ] **A reminder stays on.** On an account with push, the evening
      reminder on and a streak a log today would keep, set what the old
      rule kept in the console: `streakIgnored: 2` and a `streakSentAt`
      from yesterday on `users/{uid}/settings/reminders`. Log nothing.
      Passing: that evening's push comes, and Settings → Notifications
      still shows Streak on. Likewise for a phone reminder: meal reminders on and push off, do
      not open Tropos for 3 days, then open it. Passing: Home says nothing
      about reminders, Settings shows Meals on, and the next day's meal
      notification comes.
- [ ] **Deployed senders.** After the functions deploy, read the deployed
      source of `hourlyStreakNudge` and `hourlyChallengeAnnouncements`.
      Passing: both reach `pushBudget.claimPushBudget`, and neither the
      streak nor the recap sender reads or writes `settings/reminders`'
      `SentAt`, `Ignored` or `QuietAt` fields.

## Pushes from people, and props once a day (App1 Q18, 2026-11-14)

Affects: `onNotificationItemWritten` (a new Firestore trigger on
`notifications/{uid}/items`) and `hourlyPropsBundle` (a new hourly
schedule), the collection-group index on `settings.propsBundleDueAt`
(firestore.indexes.json), both service workers' tap routes, and
`nativePushRoute`. Comments (sessions and Space posts), follow requests and
their answers, an invite joined and a league result push as their tray row
is written; props come as one push at 19:00 local. Unit-tested; nothing has
been seen on a phone or a deployed function.

- [ ] **The index is built.** After the Firestore deploy, the console shows
      the `settings` collection-group index on `propsBundleDueAt` as
      enabled. Passing: `hourlyPropsBundle`'s run log has no
      FAILED_PRECONDITION and its job record reads succeeded.
- [ ] **A comment arrives.** Account B comments on A's run while A's app is
      closed. Passing: one push on A's iPhone, "New comment" / "B commented
      on your activity", within a minute; tapping it opens the run with its
      comments. The comment's own words are not on the lock screen.
- [ ] **Follow request, invite, league.** A follow request to an account
      with Approve followers on, an account joining from a code, and a
      Monday league result: one push each, opening the asker's profile, the
      new person's profile and the league.
- [ ] **A league result pushes (2026-11-15).** Until this fix no league
      result ever pushed: the league writes its row with no sender, and the
      check as the push goes refused a row without one. Now a
      `league_result` with no sender is checked for the account (push on,
      not being deleted) and the Leagues switch alone; every person's kind
      keeps the block, restriction and own-act checks. On an iPhone in a
      league, push on and Leagues on, after Monday's turn (12:15 UTC)
      settles last week. Passing: one push, "Your league week" with the
      tray row's sentence ("You moved up to Silver" or similar), opening
      the league; with Leagues off, no row and no push. After the functions
      deploy, the deployed source of `onNotificationItemWritten` calls
      `socialPush.pushSender`.
- [ ] **Props once a day.** Two accounts give props to A's run in the
      morning. Passing: nothing at the time; one push at 19:00 local, "2
      people gave props to your run", opening the run; nothing more that
      day for later props, which come the next day at 19:00.
- [ ] **Quiet hours.** A comment at 23:00 local. Passing: no sound and no
      lit screen; the push is in Notification Centre in the morning. The
      same on the web (a silent notification).
- [ ] **Never across a block, never restricted.** B blocks A, then A
      comments on B's older post through a stale screen (or seed a row in
      the console). Passing: no push to B. The same with B restricted.
- [ ] **The switches.** Turn Comments off under Settings → Notifications →
      Activity. Passing: no row and no push for a new comment. Turn Props
      off: no 19:00 push.
- [ ] **Deployed functions.** After the functions deploy, the console shows
      `onNotificationItemWritten` with retries on and `hourlyPropsBundle`
      with one instance and 540 s; the deploy's read-back passed for both.

## Every badge awarded by the server (App1 Q33, 2026-11-14)

Affects: every badge's award (`functions/lib/badgeAwards.js`, run by `onWorkoutCreated`, `onRunCreated` and the five new triggers `onMealWritten`, `onWaterLogWritten`, `onDailyNutritionWritten`, `onStreakWritten`, `onProgramStateWritten`), the rules that now refuse a client change to `streaks/data.badges`, `streaks/data.earlyLogDays` and the public `badgeSummary`, and the reveal, now fed by the server's record (`pendingBadgeReveals.ts`). Unit tests drive the rules and the award against the memory Firestore; the rules suites were updated but not run (no emulator in the build session); no deployed trigger or phone has awarded one.

- [ ] **The five triggers deployed.** After the Deploy production run, open each of the five new functions' source in the Cloud console (the dedup gotcha, `docs/agents/functions-deploy.md`). Passing: each shows `badgeAwards.awardFor…`, and `onWorkoutCreated` shows the `"badges"` step.
- [ ] **A first workout's badges.** On a new account, finish a first workout with a 60 kg squat. Passing: within a few seconds `users/{uid}/streaks/data.badges` holds `first_step` and `plate_club`, each with `earnedBy: { kind: "workout", id: <the workout id> }`, the public profile's `badgeSummary.count` is 2, and the seal opens on the finish screen if it is still open, or from Home's new-badge row if not.
- [ ] **A badge earned offline, then synced.** On the iPhone with flight mode on, finish a run of 5 km or more, close the app, turn flight mode off and open the app again. Passing: once the run syncs, `first_5k` is in the record with the run's id, and Home shows the new-badge row for it once (dismissing it, then reopening the app, does not bring it back).
- [ ] **Two devices.** Signed in on the iPhone and the web, earn a badge on the iPhone (a 10K run) with the web app closed. Passing: the web app shows the new-badge row for it the next time it opens, and the badge is in the record once, with one `earnedAt`.
- [ ] **An old app can no longer award.** With a TestFlight build from before this change, log the first meal of a new account. Passing: the old build logs a refused write and nothing else (no toast); `first_step` arrives from the server, with `earnedBy`.
- [ ] **The streak badges.** Keep a streak to 3 days. Passing: `three_day` lands with `earnedBy: { kind: "streak", id: <the third day> }` after the app saves the streak (the streak is the app's certificate; a phone that never opens the app does not save one).
- [ ] **A finished cycle.** On a plan with lighter weeks, finish every lift of week 4 and tap the week on. Passing: `programme_complete` lands with `earnedBy: { kind: "programme", id: "week-4" }`.
- [ ] **Badges from before stay.** On the owner's account, open your profile's badges (See all) after the deploy. Passing: every badge earned before is still earned with its old date; none is revealed again.

## Pro shows what it did (App1 Q56, 2026-11-14)

Affects: the weekly review's month card for a Pro account on a month's
first Monday ("Pro in October", `ProMonthCard`), the "Your year with Pro"
row on Home in the week before a yearly Pro renewal and the recap it opens
(`YearRecapRow`, `YearRecap`), the RevenueCat record's new `period`,
`willRenew` and `periodType` (functions/lib/revenueCatEntitlement.js), and
the `proChanges` record written beside the calorie target and accepted
paces. Unit-tested with the reads stood in; no phone or console has seen
any of it.

- [ ] **The record carries the renewal (console).** After the next
      functions deploy, buy or restore a yearly plan on a sandbox account.
      Passing: `users/{uid}.revenueCat` holds `period: "year"`,
      `willRenew: true` and `periodType: "normal"` (or `"trial"` during a
      trial); turning renewal off in the App Store's sandbox settings turns
      `willRenew` false within a minute (the webhook).
- [ ] **The month card.** On a Pro account whose target has moved and which
      has scanned meals, open the review on the first Monday of a month.
      Passing: "Pro in <last month>" sits before the week ahead with the
      moves and the scans in the account's own numbers; a free account's
      review has no such card; a Pro account with nothing to count reads
      "Pro made no changes for you in <month>."
- [ ] **The calorie target's move is kept.** On a Pro account whose target
      is due to move, open Home. Passing: `users/{uid}.proChanges` gains a
      `calories` entry with the old and new target; the target itself saved
      as before (`adaptiveCapState`).
- [ ] **Faster paces are kept.** Accept faster paces after a run on a Pro
      account. Passing: `proChanges` gains a `paces` entry from the old VDOT
      to the new; slower paces on a free account add nothing.
- [ ] **Your year, on the phone and on the web.** On a sandbox yearly plan
      within 7 days of its renewal (a sandbox year renews in an hour, so
      set `subscriptionExpiresAt` and the record's `expiresAt` by hand on a
      test account), open Home on the phone. Passing: "Your year with Pro"
      sits under the session; a tap opens the recap full screen with the
      year's sessions, kilometres and bests, then what Pro did, the renewal
      day and Manage Pro (the App Store's list on the phone, Account for a
      plan bought on the website); after it has drawn, the row is gone on
      the phone and on the web, and does not come back after a reload.
- [ ] **Share your year.** From the recap's share button, export the card.
      Passing: the card reads "This year" over the year's sessions, not
      "This week".
- [ ] **Larger text.** Open the month card and both recap cards at 320 px
      with 1.35x and 2x text. Passing: nothing runs past the screen and each
      card scrolls to its button.

## The fifth tab is Progress (App1 Q4, 2026-11-13)

Affects: the tab bar's fifth label (`Layout.tsx`), the page's title and its
first tab, now Overview (`History.tsx`), the way back from All sessions
(`TrainingHistory.tsx`) and the lines that send people there (Food's day
sheet, Reset programme, a performance insight). The route stays `/history`
and its `?tab=` and `?view=` values are unchanged, so saved links still
land. Older rows above that say Analytics mean this tab. Unit-tested; no
phone has drawn it.

- [ ] **The label fits.** On an iPhone SE (320 pt) with the largest text
      size, look at the tab bar. Passing: "Progress" sits on one line under
      its icon and no tab is pushed off the bar.
- [ ] **VoiceOver.** With VoiceOver on, move to the fifth tab. Passing: it
      reads "Progress", and the page's heading reads "Progress".
- [ ] **A saved link.** Open `/history?tab=analytics&view=running` from a
      note or bookmark. Passing: Progress opens on its Running page.

## A shared post's public page (App1 Q51, 2026-11-14)

Affects: the link at the end of a shared card's words (`publicPostUrl`, `ShareCardSheet`), the signed-out page at `/activity/:id` (`PublicPost.tsx`), the function behind Hosting's `/activity/**` rewrite (`publicPostPage`, `functions/lib/publicPost.js`), the run's map it cuts (`functions/lib/publicRoute.js`, drawn by `RunMap`) and the universal-links file (`scripts/ios/universal-links.ts`). Unit tests drive the function with a synthetic request and feed its page and its answer to the page's reader; nothing has been deployed, no map has been drawn in a browser, and no phone or messaging app has opened a link.

- [ ] **The rewrite is live.** After Deploy production, open `https://troposfit.com/activity/<a public post's id>` in a private window. Passing: the page shows the post's card, its author's name and photo, and Get Tropos; View Source shows `og:title` "<Name>’s run on Tropos" (or workout) and a `tropos-public-post` data block; the response carries `Strict-Transport-Security` and `X-Frame-Options: DENY`.
- [ ] **Previews.** Paste the same address into Messages, WhatsApp and Slack. Passing: each preview names the person and the session ("Sam’s run on Tropos") with its figures under it and the app icon; a followers-only post's address previews as Tropos itself and names nobody.
- [ ] **Not shown, never said why.** In a private window open the address of a followers-only post, a private post, a deleted post and a post by a restricted account. Passing: all four show "This post isn’t available" and Get Tropos, and no page says which it was.
- [ ] **Get Tropos.** Tap it on an iPhone in Safari. Passing: the App Store opens on Tropos (Apple ID 6762416918). Before the app is released Apple shows it as not available; check again on release day.
- [ ] **The link in a shared card.** Share a public run from its finish screen, and a followers-only workout from Train's history. Passing: the run's words end with `https://troposfit.com/activity/<id>`, the workout's with `https://troposfit.com`.
- [ ] **To do later (owner, 14 November 2026): troposfit.com links open the app.** The owner sets `IOS_APP_ID_PREFIX` on the Firebase Hosting build to the app's 10-character application-identifier prefix, normally the Apple Team ID (Apple Developer account, Membership details; check it against the released app's `application-identifier` entitlement, since a legacy account's prefix can differ), then deploys, as `docs/ios-invite-links.md` steps 1 to 5 describe (Associated Domains on the bundle ID and fresh profiles first). Until then shared posts' and invite links open in the browser, as the public post page and the web sign-up. Passing: `https://troposfit.com/apple-app-site-association` answers HTTP 200 JSON naming `<prefix>.com.tropos.app` with `/activity/*` and the invite link; on an iPhone with a build signed after it, tapping a shared post's or an invite's troposfit.com link in Messages opens Tropos, not Safari.
- [ ] **The universal link opens the app.** Once the association is served with this build's `/activity/*` entry (the Hosting build needs `IOS_APP_ID_PREFIX`, `docs/ios-invite-links.md`) and a build with this change is installed, tap a post's address in Messages. Passing: Tropos opens on the post (signed in), or opens and shows it after sign-in; Safari does not open. Long-press the link and choose Open in Safari: the public page shows, with Safari's Tropos banner at the top, and the banner's Open opens the post in the app.
- [ ] **A run from home, inside a privacy zone.** On a phone, add a privacy zone round home, run 5 km or more starting and finishing there, and share it publicly. Open its address in a private window on the deployed site. Passing: a map sits under the card, a still street map with the coral line and the tiles' (i) credit in its corner, "Start and finish hidden" under it, and no start or finish dot; the line stops well short of home at both ends (the zone and 400 m more along the route) and nowhere enters the zone; View Source shows `route` points and no `routePreview`, `timestamp` or `rawLat`.
- [ ] **A run from home, no zone.** With no privacy zone (or one elsewhere), run 5 km or more from home and share it publicly. Passing: the line starts and ends about 400 m along the route from home, never at the door; a loop that passes the door mid-run shows that pass (only a zone hides it), which is the case to show the owner if it looks wrong.
- [ ] **No map when too little is left.** Share publicly a run under 2 km from home, a treadmill run and a workout. Passing: each page shows the card with no map and no gap where one would be; the short run's page has no `route` in View Source.
- [ ] **Map and first paint.** On a phone over mobile data, open a public run's address. Passing: the card and Get Tropos show first and the map fills in under them; in both themes the map's colours match the page (dark signed out); at 320 px and at the largest text size the map keeps its shape and nothing runs off the screen.
- [ ] **A post page right after a web deploy.** Within a minute of Deploy production finishing, open a public post's address. Passing: the page draws (the function keeps its copy of the app's page for 5 seconds, so a copy naming the old build's files is gone by the next visit).

## The five launch numbers (App1 Q17, 2026-11-14)

Affects: what reaches Firebase Analytics, and two server writes. Setup
sends `onboarding_completed` as before. The session triggers now keep
`users/{uid}.launchMilestones` (stamped empty by `completeOnboarding` on a
first setup), the RevenueCat sync now keeps a web trial or payment
(`rc_billing`, `paddle`) in `activationBillingFirsts` as it did the App
Store's, and `src/lib/launchEvents.ts` sends `first_session_saved`,
`week_4_returned`, `trial_started` and `subscription_started` once per
account, claimed in `users/{uid}/settings/launchEvents`. Unit-tested; no
console or purchase has shown any of it. A sandbox purchase is never kept
(`activationBilling.revenueCatObservation`), so the money pair needs a real
purchase.

- [ ] **The four new events are in the console.** On a new account set up
      after the release, save a lift. Passing: Firebase Console → Analytics
      → DebugView (or Events after a day) shows `first_session_saved` with
      `kind` and `daysSinceSetup` 0, the account's
      `settings/launchEvents` document reads `first_session_saved: true`,
      and a second saved session sends nothing.
- [ ] **Register the parameters** (now launch list, console check 20). In
      Analytics → Custom definitions, add
      event-scoped dimensions `kind` and `purchasePlatform` and the metric
      `daysSinceSetup`, or the funnel cannot be cut at 7 days. Passing: the
      three appear in an Exploration.
- [ ] **One account, two devices, one event.** With the same account open
      on the iPhone and in a browser, save its first session. Passing:
      `first_session_saved` arrives once in total, from one of the two.
- [ ] **A real App Store trial.** On a production build, start the 7-day
      trial with a real Apple ID and cancel it at once. Passing:
      `activationBillingFirsts.trial` is written with `ios_iap`, and
      `trial_started` with `purchasePlatform` `ios` arrives once.
- [ ] **The app closed after Apple's sheet.** Buy, then swipe the app away
      as the sheet closes, and open it a minute later. Passing:
      `trial_started` still arrives, once.
- [ ] **A real website trial.** Start Pro on troposfit.com through the
      Purchase Link with a real card (production token), then cancel in
      the customer portal. Passing: `activationBillingFirsts.trial` reads
      `stripe`, `trial_started` arrives once with `purchasePlatform` `web`,
      and opening the iPhone app afterwards sends nothing more. If RevenueCat
      reports a web trial with a `period_type` other than `trial`, it is
      kept as paid instead: note it here.
- [ ] **A trial that turns paid.** Let one real trial convert. Passing:
      `subscription_started` arrives once, from the next device opened,
      with the conversion day's `daysSinceSetup`.
- [ ] **Week 4.** Hard to stage: a test account whose
      `onboardingCompletedAt` is set back 22 days in the console, then a
      saved session. Passing: `launchMilestones.week4Return` is written and
      `week_4_returned` arrives once.

## One first-week journey for every account (App1, whole-app grill Q27, 2026-11-13)

Affects: `src/pages/Home.tsx` (no walk; the first-week card counts from
setup and lists only the first workout and the first run, whatever journey
the account was stamped with), `src/pages/Onboarding.tsx` (setup ends on
Today for everyone), Settings → Support & legal (Show me around is gone),
and `completeOnboarding` in `functions/index.js` (every new account is
stamped `activationJourneyVersion: 2`; `functions/lib/activationCohort.js`
is deleted). Unit-tested on both sides (`Home.firstVisitGuide.test.tsx`,
`functions/__tests__/activationJourney.test.js`); no phone has run it.

- [ ] **An older account's first open after this ships.** Use an account
      still in its first seven days from setup that was in the comparison
      group (`activationJourneyVersion: 1` in the console) or has no
      version. Passing: Home opens with no dimming or walk; "Your first
      week" counts its days from the day setup finished and lists only
      "Finish your first workout" and, for a runner, "Go for your first
      run" (no first meal, no weigh-ins); a row opens that session's Start,
      or the plan; Food, Train, the first set and the first run each show
      their hint once, though the walk was never seen.
- [ ] **An established account's first open after this ships.** Passing:
      Home looks as it did. A free account's Pro strip and (on the phone)
      the Health steps prompt may hold off for that first visit, as they
      do on a new account's; the strip is back on the next visit to Home
      and the prompt on the next open of the app.
- [x] **A new account on the new build.** Passing: Start my plan lands on
      Today with no Pro page between; Settings → Support & legal has no
      Show me around.
      Superseded: A6 (2026-11-22) puts the trial offer between Save your plan
      and Today. "Sign in with Apple at the end of setup" checks that flow.
      (Triage for launch-list.md, 2026-11-29.)
- [x] **A new account on an older build** (a TestFlight build from before
      this change), against the deployed server. Passing: the console
      shows `activationJourneyVersion: 2` on the new profile, and setup
      lands on Today with no Pro page.
      Superseded by Compat1 (19 December 2026): the server keeps no path for
      a build from before App1. `completeOnboarding` ignores a journey
      version sent to it and refuses the setup such a build sends (no birth
      year, an older plan), so there is no older build's setup left to check.
- [ ] **After Deploy production.** The deployed `completeOnboarding` source
      (Cloud console, Functions → completeOnboarding → Source) has
      `ONE_ACTIVATION_JOURNEY_VERSION` and no `activationCohort`. Then the
      `activationJourneyV2Enabled` and `activationComparisonPercent` fields
      on `system/config` can be deleted: nothing reads them.

## Report a segment, and the moderator's Remove segment (App Review 1.2, owner 2026-11-18)

Someone else's segment page (`src/pages/Segment.tsx`) has a menu button
beside the name with one item, Report segment, which opens the report form;
its maker sees no menu and keeps Delete segment. The report goes to the
queue against the segment's maker, whom the reporter is never told. On
`/admin/moderation` a segment's card shows its name, "Made by" its maker's
name and uid, the reporter's reason with its sub-reason, and Open segment;
Remove segment deletes it as the maker's Delete does (everyone's times on
it, its board, its owner record), and Restrict user restricts the maker.
The report form also offers Child safety, Promotes eating disorders and
Illegal content under Inappropriate content, and Copyright under
Impersonation, for every kind of report. Unit-tested on both sides
(`Segment.test.tsx`, `AdminModeration.test.tsx`, `ReportModal.test.tsx`,
`reportTargets.cross.test.ts`, `functions/__tests__/reportCallables.test.js`);
no phone has run it.

- [ ] **The menu and the form on a phone.** On a TestFlight build, open a
      segment someone else made (one your run was timed on: the run's
      Segments card). Passing: the ⋯ button sits beside the name without
      pushing a long name off the screen, at 2× text too; Report segment
      opens the form titled "Report segment" with only Send to review
      team below the note; Submit says "Thanks. We got your report." and the alert
      email reads "New report: … (a segment)".
- [ ] **Your own segment.** Passing: no ⋯ button, and Delete segment at the
      foot as before.
- [ ] **After Deploy production, Remove segment.** File a report on a test
      segment from a second account, then on `/admin/moderation` check the
      card's name, maker and reason, tap Open segment (its page opens), go
      back and tap Remove segment. Passing: "Removed and resolved."; the
      segment's page now says "Segment not found"; the run's Segments card
      no longer lists it on either account; in the console `segments/{id}`
      is gone. `segmentOwners/{id}` and every `users/*/segmentEfforts` with
      that `segmentId` stay for 30 days, so that it can be put back, and then
      go. A
      `resolveReport.segment_cleanup_failed` log line means the sweep
      stopped part way: the segment is still gone for everyone, and the
      maker's Delete can't be repeated on it, so finish the sweep by hand.

## Analytics carries no food name and no real address (2026-11-21)

A saved food's id is its name (`chicken_and_rice`), and five pantry events
sent it to Google Analytics as `favouriteId`. They now send counts only
(`useCount`, `totalBefore`, `source`, `fromPantry`), and the redaction
denylist strips any key naming a favourite, a name, a title or a search.
Unit-tested at `emit` (`Food.pantryAnalytics.test.tsx`); only DebugView
shows what reaches Google. The app's own events carry a redacted page
address, but two of gtag's automatic events read the browser's, and only
the GA4 console turns them off.

- [ ] **After Deploy production, the pantry events in GA4 DebugView.** On a
      debug device, log a typed meal twice, tap it under Log again, pick it
      from the typeahead and long-press it away. Passing: each
      `food_pantry_*` event arrives with no parameter holding the food's
      name or `favouriteId`. If GA4 has a custom dimension registered for
      `favouriteId`, archive it.
- [ ] **Enhanced Measurement is off where it reads the address bar.** In
      GA4 Admin → Data streams → the web stream → Enhanced measurement,
      open the settings. Passing: "Page changes based on browser history
      events" (under Page views) and "Site search" are off. gtag sends
      those `page_view` and `view_search_results` events itself, from the
      real address (another person's uid on `/user/:uid`, a typed search in
      `?q=`), past the redacted page fields `analyticsProvider.ts` sets.

## Second-review follow-ups: Space photo cap, public post noindex (2026-11-21)

storage.rules now refuses a `space-photos` upload of 7 MB or more (it took
10 MB, and anything over about 7.86 MB was deleted on arrival because Vision
could not screen it). `publicPostPage` now answers every `/activity/**`
request with `X-Robots-Tag: noindex` and a `<meta name="robots"
content="noindex" />` in the page's head (legal audit §3.2). Unit-tested
(`functions/__tests__/photoScreen.test.js`,
`functions/__tests__/publicPost.test.js`); `storage.rules.test.ts` was
updated but could not run locally (the emulator jar's host is blocked
there), so CI's emulator job is its first run.

- [x] **The storage rules suite in CI.** On the pull request, the
      emulator job's `storage.rules.test.ts` passes, "refuses a photo of
      7MB or more, which Vision could not screen" among it.
      Verified 2026-11-29 (launch-list.md, agent check 4): Firebase Emulator
      Tests run 46192983346 on main (5f634f30) passed "Run storage.rules
      tests", which holds "refuses a photo of 7MB or more, which Vision could
      not screen".
- [ ] **After Deploy production, the post page's headers.** Passing:
      `curl -sI https://troposfit.com/activity/<id>`, for a public post's
      id, shows `x-robots-tag: noindex`, and `curl -s` of the same address has one
      `<meta name="robots" content="noindex" />` in its head. Pasting the
      address into Messages or Slack still draws the post's preview
      ("Sam’s run on Tropos").

## A shared card's own page (Soc17 calls 1 to 3, 2026-11-22)

Affects: the link at the end of every shared card's words that is not of a
public post (`ShareCardSheet`, `src/lib/sharedCardShare.ts`), the
`sharedCard` callable that keeps and takes back a card's copy (its `store`
needs a verified email) and the `sharedCardPage` function behind Hosting's
`/card/**` rewrite (`functions/lib/sharedCards.js`,
`functions/lib/sharedCardPage.js`), the page itself
(`src/website/pages/SharedCard.tsx`), the exercise cut-outs the Hosting
build now ships for it (`CARD_ART_FILES`, about 3.4 MB), the delete
triggers, the deletion executor (`sharedCards` by `ownerUid`) and the TTL
policy on `sharedCards.expiresAt` (a card that shows no session or post
lasts 30 days), and a public post's page, which takes the same layout
(the owner's of 22 Nov 2026, `SharedLanding`) with "Join Tropos" to the
App Store and no invite code. Unit-tested;
`firestore.sharedCards.rules.test.ts` passed in CI's emulator job. Nothing
has been deployed, and no phone or messaging app has opened a card's link.

- [x] **The rules suite in CI.** On the pull request, the emulator job's
      `firestore.sharedCards.rules.test.ts` passes: no client reads, lists,
      writes or deletes a `sharedCards` document, its owner included.
      Verified 2026-11-29 (launch-list.md, agent check 4): Firebase Emulator
      Tests run 46192983346 on main (5f634f30) passed "Run firestore.rules
      tests", which runs `firestore.sharedCards.rules.test.ts` (reads, lists,
      writes and deletes all refused).
- [ ] **The rewrite is live.** After Deploy production,
      `curl -sI https://troposfit.com/card/AbCdEfGhIjKlMnOpQrStUv` answers 200
      with `x-robots-tag: noindex`, and the page reads "This card isn’t
      available" with Get Tropos. Passing: the same for a token that was
      shared and then cancelled.
- [ ] **A card's link opens Safari, not the app.** On an iPhone with Tropos,
      share a followers-only lift from Train's history to Messages and tap the
      link in the sent message. Passing: Safari opens on the card under the
      small lockup and "<first name> shared a workout", the card as it was
      sent (the same format, background, drawing and hidden figures, no
      photo), no taller than 60% of the screen with Safari's bars shown or
      hidden, then "Join Tropos", a line about Tropos and Safari's Tropos
      banner. The button opens troposfit.com's invite page with the code to
      copy and the App Store badge
      (`https://troposfit.com/form-art/<id>.webp` answers 200).
- [ ] **A run's card has no line.** Share a GPS run's card to Messages.
      Passing: the shared image shows the route's line, and the card's page
      shows the figures with no line and nothing where it was.
- [ ] **Previews in Messages and WhatsApp.** Paste a card's link into
      Messages and into WhatsApp. Passing: each preview reads
      `<first name>’s workout on Tropos` (run, day, week) with the card's
      figures in
      a sentence under it and the app icon, and says no figure the sharer
      hid.
- [ ] **A cancelled share leaves nothing.** Open the share sheet, tap Share,
      and cancel the system sheet. Passing: in the Firestore console,
      `sharedCards` has no document for that token (it is in the words the
      sheet showed); share again and it has one. The same for a card
      downloaded on the web, and, once the Instagram bridge lands, a card
      sent to an Instagram story, which keeps no document at all.
- [ ] **An unverified email shares the invite link.** On a new email
      account before tapping the verification link, share a lift's card.
      Passing: the words end with `https://troposfit.com/?invite=<code>`;
      after verifying, the next share ends with a `/card/` link.
- [ ] **The TTL policy is on.** After Deploy production, Firebase Console
      › Firestore › Time-to-live lists `sharedCards` on `expiresAt` as
      Serving (`scripts/verify-firestore-readiness.py` checks it too).
      Passing: share a week's recap card, then in the console set its
      `expiresAt` to a minute ago; the link answers "This card isn’t
      available" at once, and the document is gone within a day.
- [ ] **The copy goes with its session.** Share a workout's card, then
      delete the workout. Passing: the link answers "This card isn’t
      available" at once, and within a minute `sharedCards` has no document
      for it. The same for a run, and for a feed post's card after deleting
      the post.
- [ ] **The copy goes with the account.** Share two cards from a test
      account, then delete the account. Passing: `sharedCards` has no
      document with its `ownerUid`, and both links answer "This card isn’t
      available".
- [ ] **A cold start.** After the functions have been idle for an hour,
      open a finish screen's Share and tap Share at once. Passing: the
      system sheet opens within a few seconds; the words end with the card's
      link, or, when the copy was not kept in 2.5 s, the sharer's invite
      link. Note how often a first share falls back: if most do, the sheet
      should start the function earlier.
- [ ] **New code stops old cards' invites.** Share a card, then press New
      code in Social. Passing: the card's page still shows the card and its
      heading, and its button goes to the App Store with no code.
- [ ] **A public post's page.** Open a public post's address in a private
      window. Passing: the same layout, "<first name> shared a run" (or a
      workout), the button reads "Join Tropos" and opens the App Store, and
      View Source has no invite code.

## Run plan settings: one max heart rate, the sensor's search, a race's name and the keyboard (owner's recording, 2026-11-23)

Affects: Settings › Run plan on the iPhone. The zones and every target heart rate read one max (`src/lib/maxHeartRate.ts`) from the one age (`profileAge`, which no longer reads an age nobody was let keep, such as a 2 the old TDEE field saved); the sensor's search waits for Bluetooth and ends when it is refused or off (`HeartRateSensorSection`); a distance that is not the race's takes the race's name and binding off the plan (`src/lib/raceLink.ts`); the save button is a new element for each goal chosen; the tab bar goes while the keyboard is up (`useOnScreenKeyboard`, app-wide); the climb takes six characters. Unit-tested and captured in Chromium; WebKit's painting, iOS's Bluetooth question and its keyboard are the phone's alone.

- [ ] **The max heart rate.** On an account with no year of birth whose zones said 207 bpm, open Settings › Run plan. Passing: Heart-rate zones says "Add your year of birth to see zones"; add the year in Profile, come back, and the header and the field's grey suggestion show the same number (188 for someone born in 1998), and a run's target zone on Train matches the zones' bands.
- [ ] **Searching waits for Bluetooth.** On a phone that has never been asked, with Bluetooth off in Control Center, tap Pair a sensor. Passing: while iOS asks, the button spins and nothing says "Looking for sensors…"; after Allow the card says only "Bluetooth is off. Turn it on in Control Center to pair a sensor." with Pair a sensor dimmed, and no Stop. Turn Bluetooth on: nothing searches until Pair a sensor is tapped again. On a second phone (or after Settings › General › Transfer or Reset › Reset Location & Privacy), tap Don't Allow. Passing: "Bluetooth is off for Tropos" with Open settings.
- [ ] **The save names the goal chosen.** With a race plan saved, choose No race, then Plan, no race, then the race again. Passing: the save bar reads "Save run plan" for the first two at once, with no scroll needed, and the race's label for the third.
- [ ] **No tab bar over the keyboard.** Tap the max heart rate field (Set), then the climb field, then the race name. Passing: the tab bar is gone while the keyboard is up and back when it goes, the Save bar sits on the keyboard rather than a bar's height above it, and the page does not jump. The same in Food's composer and a post's comments.

## Google Analytics from the agreement on, and the setup counts (2026-11-23)

Google Analytics stays on by default with Settings › Social & privacy ›
Share usage analytics to turn it off (the statistical-purposes exception),
and hears nothing before the person has met its line on the health-details
agreement (`USAGE_ANALYTICS_NOTICE`, `analyticsProvider.ts`). The welcome
and setup's start are counted instead on Tropos's own server as daily
totals with no identifier (`countSetupStep`, `functions/lib/setupCounts.js`),
and accounts made by `onAuthUserCreated`.

- [x] **GA4 set up as the owner chose (23 November 2026).** In Google
      Analytics › Admin for the Tropos property: Account settings › Data
      sharing settings has Google products and services off, Modelling
      contributions and business insights off (on at first; the owner turned
      it off on 29 November 2026, since pooling the data for Google's own
      benchmarks falls outside PECR's statistical exception), and Technical
      support and Recommendations on;
      Data collection, ads personalisation off for every region (0 of 307);
      Data retention, event data 2 months and user data 14 months; Product
      links, no Google Ads link; the web stream's enhanced measurement off;
      `account_created` a key event. The owner sent a screenshot of each page
      in the session on 23 November.
- [ ] **Modelling contributions off (owner, 29 November 2026).** In Google
      Analytics › Admin › Account settings › Data sharing settings, turn off
      Modelling contributions and business insights. Passing: the switch reads
      off, and a screenshot is in the session. The Privacy Policy says Google
      uses the data only to give Tropos the analytics, which is true only once
      this is off.
- [ ] **Google signals stays off.** Admin › Data collection › Google signals
      data collection reads off. It is off unless someone turns it on, and
      the App Privacy label's "Tracking: No" depends on it. Passing: a
      dated screenshot in this row.
- [ ] **A fresh iPhone install sends nothing to Google before the
      agreement.** Delete the app, install the TestFlight build, and with
      the phone on a proxy (Charles or Proxyman, with its certificate
      trusted) open it, look at the welcome, start setup and go as far as
      the step before the health-details agreement. Passing: no request to
      `app-measurement.com`, `google-analytics.com` or
      `firebaselogging-pa.googleapis.com`, and one POST each to
      `…cloudfunctions.net/countSetupStep` carrying `{"step":"welcome_viewed"}`
      and `{"step":"setup_started"}` and no cookie or Authorization header.
      Then reach the agreement: requests to `app-measurement.com` start.
      Sign out, and on the next welcome they stop again until the agreement
      is shown.
- [ ] **Turn off on the agreement, on an iPhone.** On a fresh install with
      the proxy on, reach the agreement and tap Turn off at the end of the
      analytics line. Passing: the line reads "Google Analytics is off. You
      can turn it on in Settings › Social & privacy.", no request to
      `app-measurement.com` follows for the rest of setup, and once the plan
      is saved Settings › Social & privacy shows Share usage analytics off.
- [ ] **The same on the web.** In a private window on the Pages build,
      with the network tab open, go from the welcome to the step before the
      agreement. Passing: no `gtag` script and no request to
      `google-analytics.com`; the two `countSetupStep` POSTs, each with no
      cookie. Reaching the agreement loads `gtag`.
- [ ] **The counts arrive.** After Deploy production, in Firebase Console ›
      Firestore, `setupCounts/<today in UTC>` carries `welcome_viewed`,
      `setup_started` and, after a test sign-up, `account_created`, with no
      other field than `updatedAt` and `expiresAt`. Passing: the numbers
      rise by one per showing, and Time-to-live lists `setupCounts` on
      `expiresAt` as Serving.

## The exercise warning in setup, Lift plan and Run plan, and the Terms' consumer fixes (legal audit 6.3, 7.2 and 9.4, 2026-11-21)

One sentence (`src/lib/exerciseWarning.ts`, drawn by
`src/components/legal/ExerciseWarning.tsx`) now shows in five places: under
setup's limitation choices, on setup's review just above the footer, under
Lift plan's Add lifting limitation choices, under Lift plan's Injuries
group, and under Run plan's Add running question. The Terms' Health section
points at it ("follow the warnings in the app"). Unit-tested in each spot
(`Onboarding.test.tsx`, `AddLiftingFlow.test.tsx`,
`ProgrammeSettings.test.tsx`, `RunPlanSettings.test.tsx`,
`legalCopyClaims.test.ts`); the first four were measured in a browser
harness at 393 and 320 px with 135% and 200% text: no breaks, seven lines
at the extreme. No phone has shown it.

- [ ] **Setup on a phone.** On a TestFlight build, make a new account and go
      through setup as a lifter. Passing: "Check with a doctor before you
      start…" is under Wrist on the limitations step, in the grey small
      print, and stays put when Knee opens "What this changes" below it;
      on the review it is under the invite code, just above the footer,
      and Start my plan is still reachable without the footer covering it,
      at the largest text size too.
- [ ] **Setup as a runner.** Choose Running. Passing: no limitations
      step, and the warning is on the review.
- [ ] **Lift plan.** Settings → Lift plan. Passing: the warning is under
      Elbow in Injuries. On an account with no lift days, Add lifting's
      third question shows it under Wrist.
- [ ] **Add running.** On an account with no runs on its plan, Settings →
      Run plan. Passing: the warning is under Regular runner, above the
      running goal's cards once a level is chosen.
- [ ] **The Terms' first material change after launch.** The Terms now
      promise notice in the app before a material change takes effect
      (section 11), and the app has no notice built for it. Before the
      first such change, decide how it is told (a Home card or a push)
      and when, and leave time to cancel Pro or delete the account.

## Signing out asks nothing about push (2026-12-01)

Every sign-out releases this device's push token (`unregisterDeviceToken`,
from `auth.tsx`). With no binding stored it used to mint a token to release.
On the web, Firebase's `getToken` showed the browser's notification prompt
and the sign-out waited on it. On the iPhone, the plugin's `getToken` turned
FCM auto-init on for good, overriding Info.plist's
`FirebaseMessagingAutoInitEnabled=false`, then minted a token over the
network and sent a claim, a release and a delete. A failed claim refused
the sign-out with "Couldn't sign out". Now that fallback runs only where
push is allowed, and a stored binding is released as before.
Unit-tested (`pushNotifications.test.ts`); no browser or phone has shown it.

- [ ] **An account that never turned push on signs out at once.** On the
      iPhone, on a fresh install, make an account, never turn on a
      streak or review reminder (so iOS never asks about notifications),
      and sign out, once online and once in Airplane Mode. Passing: Login
      shows at once both times, with no "Couldn't sign out", and in
      Proxyman or Charles (or Console, filtering on `FirebaseMessaging`)
      no request goes to `fcmregistrations.googleapis.com` or
      `fcmtoken.googleapis.com` during the sign-out. On the web build in a
      fresh profile, where the site has never been asked about
      notifications, sign in and sign out. Passing: no notification prompt
      shows, and Login follows at once.
- [ ] **Push still lets go of the device.** On an account with the streak
      reminder on by push (iOS asked, Allow), sign out, sign in as a
      second account that has push off, and wait for the first account's
      evening streak push time. Passing: no push for the first account
      reaches the phone.

## The ghost of your own run on the same route (Run32 step 1, 2026-12-19)

Affects: a run's page (`RunDetail`) and its 3D flyover (`RunFlyoverModal`).
A run on a route run before (`src/lib/runGhost.ts`: it starts and ends
within 150 m of the other run's start and end, its distance is within a
tenth, and each line stays within 60 m of the other, in the same order)
says "4th time on this route, 18 s faster than your best" under its stats.
The runs are read from those of about its distance (`readRunTraces`,
`useRouteHistory`). Replay and the flyover race a faded dot, your best
before this run or last time ("Replay against"), with the gap ("12 s ahead
of your best"). Nothing is stored, and the flyover's video leaves the
ghost out. Unit-tested; no phone or browser has shown it.

- [ ] **The ghost in the flyover.** On the iPhone, on an account with
      three or more outdoor runs of one loop from the same place, open the
      latest run's page and tap 3D Flyover. Passing: a faded dot in the
      run colour, paler than the runner's, moves along the line on the 3D
      ground (not floating apart from it, with 3D hills on and off), and
      the row under the HUD's stats reads "N s ahead of your best" or
      "N s behind your best", ending on the difference in the two runs'
      times that the page's line gives. Tap Race last time. Passing: the
      dot and the words move to last time's run, and the button reads
      Race your best. With Reduce Motion on, scrubbing the timeline moves
      the dot with the runner.
- [ ] **Out of the video.** In the flyover with a ghost, tap Export and let
      the video finish. Passing: the ghost's row goes while it records, no
      faded dot shows in any frame of the shared video, and both come back
      after.
- [ ] **Replay.** On the same run's page, tap Replay. Passing: a faded dot
      moves with the runner's on the map, and the pill at the map's top
      right says the gap, clear of the back button at 1.35× and 2× text;
      both go when the replay ends. Choose Last time under "Replay
      against" and replay again. Passing: the pill says "last time".
- [ ] **The line, and what is not the same route.** Passing: the line
      under the stats shows a moment after the page (note whether what is
      below it jumps). The same loop run the other way round, a run from
      another start, a treadmill run and the first run of a route show no
      line. In Airplane Mode the run's page shows no line (the count could
      be short).
- [ ] **Both themes.** In dark and light. Passing: the dot shows on the
      basemap, and the pill, the line and the switch read at the contrast
      floors.

### Run32 step 2 — Live ghost during a run (iPhone + Apple Watch)

Racing live is Pro since 31 December 2026, so every row below but the first
needs an account with Pro or a trial.

- [ ] **A free account's line.** Signed in without Pro, stand at the start of
      a route run at least twice in the last 12 runs and open Run. Passing:
      one small line, "You’ve run this route before. Race your best live with
      Pro", with Try Pro free (or See Pro) and a close; Start works beside it
      and the run shows no gap, dot, spoken gap or Watch line. The offer it
      opens leads with "Race your best run, live", and Not now comes back to
      Run. Close the line and open Run again. Passing: it stays gone. The
      ghost in Replay and the flyover after a run still shows.
- [ ] **Start-line prompt (familiar route).** After at least two GPS runs
      from the same start, open Run while standing within ~150 m of that
      start. Passing: a quiet `"Race your best"` card appears above the shoe
      picker (off by default; does not appear on a first run of the route, or
      on treadmill). Toggle it on and check the route line previews on the map.
      Switch between `"Your best"` and `"Last time"`; confirm the target time
      updates cleanly at 1× and 2× Dynamic Type in dark and light.
- [ ] **"Run this route again" hand-off.** On a saved run's page (even with
      only one run on that route), tap `"Run this route again"`. Passing: Run
      opens with `"Race your best"` (or `"Race last time"` when only one run
      exists) already toggled on; toggling it off still lets you follow the
      route without a ghost.
- [ ] **Live map dot, gap readout, and off-route silence.** Start the run with
      a ghost on. Passing: a faded dot moves along the route at the ghost's
      recorded time, the top readout shows `"N s ahead of your best"` /
      `"N s behind your best"` (or `"Level with your best"`), pausing stops
      the ghost cleanly without drift, and turning off the route (> 60 m)
      hides the gap quietly instead of showing a nonsense number.
- [ ] **Spoken km / mile cues.** Run past a full kilometre (or mile) with
      voice cues on. Passing: the split cue includes `"N seconds ahead of your
best"` (no duplicate at 0.5 km in every-500m mode); with `"Every 5 min"`
      selected, the ghost still speaks once per whole kilometre/mile; with
      voice cues muted, nothing speaks.
- [ ] **Apple Watch mirror.** Pair Watch and start a live ghost run. Passing:
      the Watch shows the compact ghost line (`"14 s ahead · best"` / `"Level ·
best"`) below pace while running, updates smoothly, and clears when the
      run moves to review or ends.

### Run32 step 3 — Same race next year (distance-split ghost)

- [ ] **Saving the race id on a goal race.** With a catalogue race goal active
      (e.g. London Marathon) on race day, finish and save a valid outdoor run
      covering ≥ 95% of the race distance. Passing: the saved run document
      carries `raceEventSpaceId` matching `raceGoal.eventSpaceId`, and any
      non-goal run or "Save anyway" invalid run omits it; no feed post or share
      card exposes `raceEventSpaceId`.
- [ ] **Pre-start offer next year.** Set a new goal for the same catalogue race
      and open `/run` outdoors on race day (or with `?type=race`). Passing:
      the calm pre-start card offers `"Race your <year> <Race Name>"` with
      `"by distance splits"`, toggleable on/off, and with a `"Your best"` /
      `"<year>"` switcher when two or more past editions exist.
- [ ] **Live distance-split racing without GPS lock-in.** Start the race with
      the ghost toggled on from a different location than last year's start.
      Passing: as soon as distance accumulates, the live HUD chip, spoken whole
      km/mile cues, and Apple Watch mirror show ahead/behind seconds compared
      against last year's saved kilometre splits without ever going off-route.
- [ ] **RunDetail line, Replay, and 3D Flyover.** Open the finished second
      edition's run page. Passing: the line under stats reads `"2nd time at
<Race Name>, ..."` and both Replay and 3D Flyover draw the ghost dot on
      this year's line using the split-based comparison.

## The polish pass: pull to refresh back under the header, the week named (2026-12-21)

Affects: the five tabs (`PullToRefreshIndicator`), Your plan
(`TrainingPlan`), Food's week strip and pictures, the circuit picker and
Settings › Notifications. The pull-to-refresh chip took 56 px of every
tab's layout from #3860 on. Unit-tested and driven in Chromium with touch
events; no phone has shown it.

- [ ] **Pull to refresh on the iPhone.** On Home, Train, Food, Social and
      Progress, the content starts straight under the header, with no empty
      band. Pull down: the round chip comes from under the status bar (the
      Dynamic Island on a phone that has one), holds while it refreshes and
      goes back up. Nothing on the page moves.
- [ ] **Your plan names each lift.** On a plan with lifts, Train › Your
      plan shows each day's lift by name with its drawing, the same lift
      Home and Train give that day; tapping one opens that lift.

## Home's session on a photograph (2026-12-22)

Affects: Home's header and hero (`SessionHero`, `usePhotoCover`,
`homePhotos.ts`) and the status bar's text (`systemChrome.ts`). Unit-tested
and driven in Chromium at 320, 375, 390, 393 and 932 px in both themes; no
phone has shown it.

- [ ] **The top of Home on an iPhone.** In light and in dark, the photograph
      starts at the very top of the screen, behind the clock and the Dynamic
      Island, and the clock is white over it. Scroll down in light: the clock
      turns dark as the photograph's foot passes it, and white again on the
      way up. Change tab and come back: the same.
- [ ] **Opening the app.** From a cold start the photograph fades in once,
      the words are there from the first moment, and nothing under them moves.
- [ ] **Pull to refresh over the photograph.** The chip shows on it, and the
      photograph does not come away from the top of the screen.

## Train's day on Home's photograph (2026-12-23)

Built and driven in Chromium at 320, 393 and 951 px, both themes. A phone
has yet to show:

- [ ] **Tapping through the week.** On Train, tap each day of the week in
      turn. Passing: the photograph changes with the day without a white or
      black flash, the words are there at once, and the card stays the same
      height from day to day unless its words need more.
- [ ] **Swiping on the card.** Swipe left and right on the photograph.
      Passing: the day moves as it did on the old card, and the page still
      scrolls when the swipe is up or down.
- [ ] **The clock over Train.** Go from Home, scrolled down, to Train and
      back, in light. Passing: the clock is dark on Train and white over
      Home's photograph, never white on Train's light page.

## A finished run opens on its flight (2026-12-23)

Affects: the run's finish (`RunSummary`, `FinishFlight`, `useFinishFlight`)
and the 3D flyover (`RunFlyoverModal`, `src/lib/flyover/`). An outdoor GPS
run of 1 km or more, finished with the app on screen, a signal and Reduce
Motion off, opens on the camera flying its route. Rebuilt on 25 December
2026 (DESIGN_DECISIONS 14aw): the light of the run's own hour, a planned
camera, the fastest kilometre in gold and a video of its own. Unit-tested
and filmed in Chromium on a software renderer, which says nothing about how
smoothly a phone draws it; no phone has shown it.

- [ ] **The opening.** Open the player on a run through a city, along a coast
      and over a hill. Passing: the whole route can be followed with the eye
      before the camera comes down, and it comes down without a lurch.
- [ ] **VoiceOver on Share video.** Start a video with VoiceOver on, then
      cancel it. Passing: the voice is on Cancel, and then on Share video
      again.
- [ ] **Smooth, oldest iPhone.** Finish an outdoor run of 3 km or more.
      Passing: the map is up within 4 seconds, moves without a stutter to the
      landing, and the phone is no more than warm after three replays from the
      run's page.
- [ ] **Low Power Mode.** The same with it on. Passing: the same film at a
      steady lower rate, no jumps.
- [ ] **The light.** Open runs from a morning, midday, a sunset and after dark.
      Passing: each has its own light, and the line is the first thing seen in
      all four. Look at the midday one outdoors, in the sun.
- [ ] **The light is really on (iPhone).** With the phone on a cable and
      Safari's inspector open, fly an evening run through a city. Passing: lit
      windows, a far city that fades into the sky with no line, and no
      "[RunFlyover] ... not lit" in the console. Edges are smoothed (4x), which
      is the thing to drop first if the phone gets hot.
- [ ] **Hills and city.** A run with 60 m or more of relief through a town.
      Passing: hills and buildings, the line whole over both.
- [ ] **The fastest kilometre.** Passing: the film slows and names it, with the
      time in the splits table.
- [ ] **Posts.** Look at the landing of a run of 10 km at arm's length, one by
      day and one after dark. Passing: every number on the line can be read,
      none is under the title or the figures, and none blinks as the map sways.
- [ ] **The timeline.** In the player, drag along the shape. Passing: the
      runner keeps under the finger with no lag, and the line over the distance
      names the kilometre there and its time. With VoiceOver on, a swipe up on
      it says the distance, time and climb.
- [ ] **Largest text.** Settings, text size at its largest, open both flights.
      Passing: nothing cut or on top of anything else, and Save run on the
      screen.
- [ ] **The sway.** Leave the landing alone for a minute. Passing: it moves
      slowly, never uncomfortably, and is still by the end; a touch stops it.
- [ ] **Hands.** In the player drag the map, then tap Follow; the same on a run
      over hills. Passing: the camera goes from under the finger without a
      drop, and returns in one smooth move.
- [ ] **Over hills.** A run with 100 m or more of climb. Passing: the camera
      rises and falls with the land in long moves, with no heave at each ridge.
- [ ] **Share video.** From a finish, and from a saved run's flyover. Passing:
      1080 x 1920 (Photos, swipe up on it), the colours of the screen, no
      dropped frames; plays in Photos, Messages and an Instagram story; the
      count, credit and name are clear of Instagram's own buttons. Note how
      long it took: 720 x 1280 means this phone would have been longer than 45
      seconds.
- [ ] **Share video with Reduce Motion on.** Passing: the camera does not move
      in it, and its first picture is the same size and light as the second.
- [ ] **Two videos running.** Make one, tap Replay, make another. Passing: the
      flight plays as before in between, and both are whole.
- [ ] **The start.** Open the flyover of a run in a town not opened before, on
      mobile data. Passing: the whole route and its city are there from the
      first picture, and no block of buildings appears late in its first four
      seconds. Open it again at once. Passing: it sets off in about a second.
- [ ] **Leave while it is made.** Go to the Home Screen during "Making your
      video". Passing: it says it stopped, and Share video makes it again.
- [ ] **Back after a while.** Leave the player open, use another app for five
      minutes, return. Passing: the line, posts and sky are still there.
- [ ] **Skip, and no signal.** Tap Skip mid-flight: the finish screen shows
      at once with nothing left over it. Finish another run in Airplane
      Mode, and one with Reduce Motion on: both open on the finish screen.
- [ ] **The status bar.** In the light theme the clock is white over the
      flight and dark again on the finish screen.
- [ ] **From the Watch.** End a run on the Watch with the phone locked in a
      pocket, then open the phone: the finish screen, not the flight.

## The coach in a workout, and a rest's end that sounds (23 December 2026)

Affects: a lifting workout (`useWorkoutCoach`, `liftCues.ts`, the rest band,
the hold timer), the notification a rest's end sends when the phone is locked
(`restTimerNotification.ts`), and `TroposRunAudioPlugin.saveClips`, which
writes the coach's line as a sound file for it. Off until asked for. Unit
tests cover what is said and when; only an iPhone plays it. Needs a
TestFlight build from this change onwards.

- [ ] **The rest's end can be heard with the phone locked, coach off.** Allow
      notifications, log a set, lock the phone with the ring switch on.
      Passing: "Rest over" arrives with the phone's own alert sound. Before
      this change it arrived in silence.
- [ ] **Locked, coach on.** In the workout tap the speaker at the top, pick a
      voice, log a set and lock the phone. Passing: as the rest ends the
      notification plays the coach's own line, "Set 2. 8 reps.", whole and
      without a click, and the next set's says its own line, not the one
      before. With the ring switch on silent it makes no sound, as any
      notification.
- [ ] **On screen, over music.** Start music, turn the coach on and log sets
      through a change of exercise. Passing: the coach names the next
      exercise, its weight and reps, music lowers under it and comes back,
      and a rest ends with the coach alone, no chime. The screen stays awake
      while a rest runs.
- [ ] **Asked once.** On an account that has never answered, log the first
      set. Passing: "Hear your next set" sits over the countdown; Not now
      takes it away for good, in the next workout too.
- [ ] **A hold.** Turn the coach on and start a plank's timer. Passing:
      "Halfway", then five to one in time with the seconds on screen, then
      "Done".

## The workout as one product (2026-12-23)

Affects: the workout screen (`WorkoutSession`, `WorkoutProgress`,
`CompactRestTimer`), and every live clock and finish figure, now upright
Barlow (`.ds-display-figure`: circuit, hold, treadmill, live run, 3-2-1,
finish, flyover and its video). Captured in Chromium at 393 and 320 px, both
themes, to double text.

- [ ] **A whole workout, at arm's length.** Lift through three exercises on
      the phone. Passing: the time left in a rest reads from the bench, the
      line along the top of the rest runs down smoothly and turns green when
      it is over, and each exercise's bar fills as its sets are done.
- [ ] **Tap a set that isn't boxed.** Tap the weight of a later set. Passing:
      it can be edited at once, with no first tap to choose the set.
- [ ] **The live run in sunlight.** Start a run outdoors. Passing: the time
      reads at a glance while moving, as well as the slanted one did.
- [ ] **The flight's video.** Finish a run of 1 km or more and share the
      video. Passing: the distance in the video is the same upright figure
      as on the screen.

## The run as the same product (2026-12-23)

Affects: the live run (`RunBottomSheet`, `RunControlButton`,
`HoldToFinishButton`, `PaceZoneBar`, `IntervalStepShell`), its map
(`RunMap`, `dressBasemap`), the locked screen and the treadmill. Captured in
Chromium at 393 and 320 px with a moving location.

- [ ] **Pause without looking.** Run with the phone in a hand or an armband
      and pause it at a crossing. Passing: the wide button is hit first
      time, and Resume is under the same thumb.
- [ ] **Hold Finish.** Hold it for a second and a half. Passing: the button
      fills from the left as the phone buzzes, and the run ends. Let go
      early: it runs back and nothing ends.
- [ ] **The map while running.** Run a few streets. Passing: the dot stays in
      the middle of the map showing above the panel, streets can be told
      apart in daylight, and dragging the panel down moves the dot with it.
- [ ] **Lock, then a pocket.** Lock the screen and put the phone away for a
      minute. Passing: it is still locked, and two quick taps unlock it.

## Progress opens with one story (2026-12-23)

Affects: Progress's overview (`ProgressStory`, `progressStory.ts`).

- [ ] **The story is true of your own training.** Open Progress on an
      account with two months of sessions. Passing: the sentence, and each
      row's "was → is", match what those lifts and runs show when you tap
      them.
- [ ] **It arrives once.** Close the app, open it on Progress. Passing: a
      grey placeholder, then one story; it does not change to another a
      second later, and what is under it does not jump.
- [ ] **VoiceOver.** Swipe through the story. Passing: the sentence is a
      heading, the picture is one item that says what it shows, and a row
      reads "80 to 82.5 kg".

## The form guide's moving reps (2026-12-23)

Affects: the form guide (`ExerciseFormFrames`, `useFormClip`) in a workout,
the exercise picker and an exercise's Form tab, for 23 lifts with a
flipbook. Captured in Chromium at 393 and 320 px; no phone has played one.

- [ ] **It moves smoothly.** In a workout, open the squat's guide. Passing:
      one rep plays round and round with no flash, no jump where it starts
      again and no black box round the figure; the step's name under it
      keeps up.
- [ ] **A finger moves the lift.** Drag slowly across the figure, then along
      the bars under it. Passing: the lift follows the finger both ways, and
      the page does not scroll sideways or close the sheet.
- [ ] **It rests sharp.** Tap Pause, then Next. Passing: the lift moves on to
      the next step, stops, and the picture sharpens with no jump in size or
      place.
- [ ] **No blink between drawings.** Open the leg press's guide, which steps
      through its drawings. Passing: the stage is never empty as the step
      changes (in Chromium it was, for up to 0.1 s, until this change).
- [ ] **Memory.** Open ten lifts' guides one after another in the picker.
      Passing: the app does not reload, and the last one still moves.
- [ ] **Reduce Motion.** Turn it on and open the squat's guide. Passing: the
      first drawing, still; Next steps through the six.

The lifts made since 24 December 2026 are videos (`useClipVideo`), the
barbell curl and the front squat among them. No phone has played one:

- [ ] **A video plays like the rest.** Open the front squat's guide, then the
      barbell curl's. Passing: smoother than the squat's, no black flash as
      it opens, no pause where the rep starts again, and no darker or lighter
      box round the figure at full screen brightness.
- [ ] **It follows a finger.** Drag slowly across the figure, back and forth.
      Passing: it keeps up, and Next then rests on the sharper drawing.
- [ ] **Your music plays on.** Start a song, then open the front squat's
      guide in a workout. Passing: the song does not stop, dip or lose its
      place on the Lock Screen.
- [ ] **Low Power Mode.** Turn it on and open the front squat's guide.
      Passing: it moves, or steps through its drawings; never one still
      picture. Tap Next, then Play. Passing: it moves.
- [ ] **A hold is got into once.** Open the plank's guide and watch for 20
      seconds, then the L-sit's and the Superman's (31 December 2026).
      Passing: the figure gets into position once, then stays there and
      breathes with no blink or pause between breaths. Tap Next: it comes
      down. Tap Replay: it gets into position again. In Low Power Mode it
      does the same, or stops on the hold's drawing.

## The muscle map's man (23 December 2026)

- [ ] **Both cards on a real iPhone.** Open a saved workout, then Progress ›
      Lifting. Passing: the man is sharp, his lines sit on the coloured
      muscles with no gap or fringe, and the light and dark purples can be
      told apart in both themes.

## The new light mode (24 December 2026)

Affects: `src/index.css`, `src/styles/tokens.css`,
`src/lib/themePreference.ts`, `src/lib/haptic.ts`. The contrast of every
colour is measured by tests; daylight and a real screen are not.

- [ ] **Outdoors in daylight.** With the phone in light, open Home, Food, a
      workout and a saved run in direct sun. Passing: the grey words read at
      arm's length, the empty part of Food's wheel can be made out, and a
      card can be told from the page.
- [ ] **The theme turns while the app is open.** With Settings → Units &
      appearance → System, leave the app on Home and change the phone's
      theme from Control Centre. Passing: the page, the tab bar and the
      status bar turn together, with no reload.
- [ ] **Taps you feel, and the switch.** Open five pages, change a segment,
      then log a set. Passing: nothing is felt when a page opens, a light
      tap is on the segment and a firmer one on the set. With Haptics off in
      Units & appearance, none of them is felt.
- [ ] **Key moments, and the four to feel.** In Settings → Units &
      appearance → Haptics, tap each play button at Off, Key moments and
      All. Passing: each is felt at every level and beats with its bars.
      Then, at Key moments, tick a chip, switch a toggle and log a set.
      Passing: only the set is felt.

## The workout in progress (24 December 2026)

- [ ] **It rises and goes back down.** Start a planned lift, a routine and an
      empty workout, and close each at the top right. Passing: the workout comes
      up over the page and goes back down over it without a stutter or a flash
      of an empty page, and nothing on the page behind takes a tap meant for
      it. With Reduce Motion on it fades.
- [ ] **A hold in its own card.** Add a plank and press Start hold with the
      phone on the floor. Passing: Pause is where Start hold was, Use puts the
      seconds on the row, and Log set then saves them.
- [ ] **No signal.** Start a lift, wait ten seconds, turn on aeroplane mode,
      then open an exercise's menu, the plate line and Add exercise. Passing:
      each opens at once.
- [ ] **The Lock Screen's drawings.** Start a lift whose picture used to be a
      pinker purple (bench press). Passing: the Live Activity's figure is the
      same purple as the workout screen's.

## Speed: the launch, the tabs and the workout (#3943, 25 December 2026)

Measured in Chromium on the emulator; only a phone can say how it feels.

- [ ] **Opens on the stored session.** Signed in, close the app fully, turn on
      Flight mode, open it: Home draws at once. Turn Flight mode off, wait
      over an hour, open it again on mobile data. Passing: Home draws without
      sitting on the spinner, and a set logged then is saved.
- [ ] **A disabled account is signed out.** Disable a test account in the
      Firebase console with the app closed, then open it online. Passing: the
      sign-in screen within a few seconds.
- [ ] **Tabs from the native bar.** Open the app, wait three seconds, tap each
      tab once. Passing: no grey placeholder, and no stutter if Home is being
      scrolled while the other tabs' code loads.
- [ ] **A workout left half done.** Log two sets, leave by Close, then again by
      killing the app. Passing: Home and Train offer Resume with both sets.
- [ ] **The exercise picker flicked to the bottom** as it opens. Passing: the
      rows are there, none blank.
- [ ] **VoiceOver in a rest.** Passing: "Rest, 1:30", then "Rest over".
- [ ] **A weigh-in made on another device** shows on Home the next time it is
      opened from another tab, with the old figure on the tile until then.
- [ ] **Verified while the app was closed.** Use the link in the email with the
      app closed, then open it. Passing: Home never asks to verify the address.
      With an address still unverified, nothing on Home moves after it is
      drawn, and the ask is there the next time Home is opened from a tab,
      or the app is left and opened again.

## Settings and account, the first six screens (§14ba, 26 December 2026)

Built and checked in a browser; these are what only an iPhone can answer.

- [ ] **Reminders held, then back.** With meal and streak reminders on, turn
      Tropos's notifications off in iPhone Settings and open Settings →
      Notifications. Passing: "Reminders on hold", quiet switches, and Open
      iPhone Settings lands on Tropos's page. Turn them on and come back.
      Passing: the card ticks with one tap felt, names the next reminder at its
      real time, and folds; that reminder arrives.
- [ ] **The way to Health.** From Settings → Apple Health with no steps today,
      follow the words on the card. Passing: searching iPhone Settings for
      Health finds it, and Data Access & Devices, then Tropos, are there. Do it
      on the oldest and the newest iOS to hand.
- [ ] **Sleep and heart from Settings.** On Pro, tap Connect. Passing: Apple's
      sheet asks for sleep and heart, the row then says it stays on this phone,
      and Home's readiness reads them without asking again.
- [ ] **Runs waiting for Health** (a build with connected training). Refuse
      writing in Apple's sheet, record a run, open Settings → Apple Health.
      Passing: "1 run waiting"; allow it in iPhone Settings and come back, and
      the run goes by itself, once.
- [ ] **Ten run files from the Files app**, a bike ride among them. Passing: the
      sheet rises as they are read, every place fills, the ride has its reason,
      and See your runs opens on the days they were run.
- [ ] **Forgot password with the keyboard up.** Tap it with no address typed.
      Passing: the field has the cursor, Send reset link stands above the
      keyboard, and the keyboard's own Send works. The email arrives.
- [ ] **VoiceOver on the four.** Passing: a reminder's row and its switch are two
      stops, "On hold" is heard, the import reads out how it went, and Check
      your inbox is read from its heading.

## Progress and what people share, the second group (§14bb, 26 December 2026)

Progress, one lift, Your streak, Shared training and the Activity inbox. Built
and checked in a browser; these are what only an iPhone, or two real accounts,
can answer.

- [ ] **A finger along the line, and along the weeks.** Open a lift from
      Progress → Bests and slide along its line; then open a profile and slide
      along the twelve weeks. Passing: one light tick at each session or week
      crossed and none on a scroll, the figures roll without lagging the
      finger, what it leaves on stays chosen, and the page does not swipe back
      or scroll while it slides.
- [ ] **Progress on a poor connection.** With the phone on a weak signal, open
      Progress. Passing: the four pages open at once, each row fills as its own
      data lands, nothing on the page moves as it does, and in flight mode with
      an empty cache each row says what it could not load, never a nought.
- [ ] **Your streak on a phone.** Tap the flame. Passing: the page covers the
      tab bar, clears the Dynamic Island, swipes and closes back to Home where
      it was, and a day on each side of midnight reads right.
- [ ] **Someone who trains a lot.** From a second account, open the profile of
      someone who has shared more than twenty sessions in twelve weeks. Passing:
      every week they trained has its marks, and one private session is in none
      of them.
- [ ] **A real request.** From a second account, ask to follow this one. Passing:
      it stands first in the inbox with their photo; Accept ticks with one
      haptic, says "Follows you now" and closes up; their Follow turns to
      Following. In flight mode Accept says "That didn’t save. Try again."
- [ ] **A real comment.** From a second account, comment on a run, then delete
      the comment. Passing: the row says it in their words; once it is deleted
      and the inbox opened again five minutes later, only who and when are left.
- [ ] **VoiceOver on the five.** Passing: a lift's line is one slider that says
      each session; a week is chosen with the two arrows and its dates are read;
      a streak day says what it was; a request reads as a name and two buttons;
      "New" is heard on a new row.

## The run screens, the third group (§14bc, 26 December 2026)

The session bar, the sync line, Did that run count, Share a run, Finding GPS and
Location privacy. Built and checked in a browser with a made-up GPS; these are
what only an iPhone outdoors, or two real accounts, can answer.

- [ ] **Finding GPS outdoors.** Start a run beside a tall building, then walk
      into the open. Passing: the circle on the map is wide and tightens as the
      signal does, never jumps to a new place, and closes on the dot as the run
      starts; the map does not reload; "GPS recovering" is never shown before
      the run has begun.
- [ ] **GPS that never comes.** Start a run indoors. Passing: Start now turns
      coral after 15 seconds and starts the clock; Track without GPS and On a
      treadmill both start a run with no map to wait for; with location off in
      iOS Settings the page says so and opens Settings.
- [ ] **The bar over the tabs.** Pause a run, go to Food, and scroll the diary.
      Passing: the bar is over the tab bar and nothing shows through it, the
      last meal scrolls clear of it, Resume goes back to the run; with a run
      going, its clock agrees with the Live Activity's.
- [ ] **A day in flight mode.** Log a meal, a weight and a run with no signal,
      then turn it on. Passing: the line says how many are on this phone, its
      sheet names each one, and they tick off as they land; Home's session does
      not move as the line comes and goes.
- [ ] **A run that is not the planned one.** On a day with intervals planned,
      do a free run. Passing: the sheet comes up once, after any reward, and
      Yes, count it ticks the day off on Home and Train.
- [ ] **A shared run, from the other side.** Share a run from home with
      Followers, and open it on a second account. Passing: its map is the one
      the sheet showed, with both ends left off; Undo takes it away from both.
- [ ] **A private zone at home.** Settings → Social & privacy → Add a zone.
      Passing: the map opens where the phone is, drags under one finger without
      closing the page, and the circle's edge falls where 500 m is; the next run
      from home has no line inside it, on this account too.
- [ ] **VoiceOver on the six.** Passing: the sync line, the three answers and
      the zone's size are each read with what they do; what happened after an
      answer is spoken once; the page finding GPS says when it is found.

## The everyday screens, the fourth group (§14bd, 26 December 2026)

Home, a workout under way, Food, Load the bar and Which swaps stay. Built and
checked in a browser; these are what only a phone in a hand can answer.

- [ ] **Home in light, outdoors.** On an easy run day and on a pull day, in the
      light theme. Passing: the photograph is a daylight one, its words and the
      phone's own clock are dark and easy to read in the sun, and coming back
      from another tab never flashes the clock the wrong colour.
- [ ] **A workout under way.** Do half a workout, press the home button, wait ten
      minutes and open Tropos. Passing: Home's hero says In progress with the set
      you were on and the right count; Resume opens on that set with no question.
      Then start a different day from Train. Passing: the sheet names the first
      workout; Discard asks before it deletes.
- [ ] **Home's ring into Food's.** Scroll Home to its food card and tap Log food,
      ten times, quickly and slowly. Passing: the ring grows into Food's in one
      move, never two rings, never a jump at the end.
- [ ] **Logging on a poor signal.** Log four foods in a row with one bar of
      signal. Passing: each appears at once and stays; the calories left only
      ever go down.
- [ ] **The food rows under a thumb.** Swipe a meal left and right, tap +, and
      scroll fast with a thumb on the rows. Passing: a swipe never opens the
      meal, a scroll never swipes, and the bin asks nothing but offers Undo.
- [ ] **Load the bar beside a real bar.** For a working set, load what the sheet
      draws. Passing: the plates and their order match the rack's, each tap has a
      light haptic and reaching the set's weight a stronger one; after the set,
      "Add 2.5 kg each side" is true of the bar in front of you.
- [ ] **Which swaps stay.** Swap two lifts, finish, untick one. Passing: next
      time that day comes round it has the kept one at the weight the question
      said, and the planned lift where the other was. Do it again and close the
      question with its X: the workout is saved and the plan is as it was.
- [ ] **A question over a sheet, with a thumb.** Quick add 7,000 kcal on Food and
      tap Log, then Edit. Passing: the question goes and what you typed is still
      there. The same with "Edit" on a new food and on a recipe, a workout's
      "Keep workout", and a tap on the dimmed screen round the question.
- [ ] **VoiceOver on the five.** Passing: the week card reads as one sentence; the
      hero says the set to go back to; a food row reads its name, then its + and
      bin; the bar reads as its plates and weight; each swap reads as a tick box
      with both names.

## Home's word for the person, and the week told full screen (§14be, 26 December 2026)

The missed day, the week's review and the day after a first or a best. Walked in
a browser through eight weeks of one account; these need a phone and real days.

- [ ] **The morning after a missed day.** With a streak of three or more, log
      nothing for a day and open Home the next. Passing: the flame is unlit and
      still shows the kept number, the week card says "Keep your 3-day streak",
      and logging a meal lights the flame at once with the missed day counted.
- [ ] **Monday, with the app left open since Sunday.** Passing: Home's week card
      opens with last week's photo, its name and its figures without being
      reloaded; a tap tells the week; after "Looks good" the row is gone and the
      small Weekly review link is there instead.
- [ ] **The review's photograph on a phone.** Passing: it runs behind the
      status bar, the clock stays readable, the page scrolls under the header
      without a hard edge, and swiping between the three pages is smooth.
- [ ] **The day after a best.** Beat a lift, then open Home the next day.
      Passing: "Yesterday" and the lift by name with what it beat, the same
      figures as the finish screen had; a tap opens that workout; the line is
      gone once today has a session.
- [ ] **VoiceOver on the week card.** Passing: the line is read as one link with
      its three parts, then the week; the review announces "Week, 1 of 3".

## The weekly print (§14bf, 27 December 2026)

"Share your week" draws a peak for each session. Its exported picture was
checked in Chromium on every background; Safari's engine makes the picture on a
phone.

- [ ] **The picture itself, on an iPhone.** Open last week's review, tap Share,
      then Share again and save the image; do it on Dark, Colour, Clear and one
      of your own photos. Passing: the saved picture has its lines, its minutes
      and its title in the slanted face, exactly as the sheet showed it, and
      Clear laid over a photo in an Instagram story can be read.
- [ ] **On your own photo.** Choose a photo of a person, then Top, Centre and
      Bottom. Passing: the face is clear of the words at one of the three.

## Your week (§14bg, 27 December 2026)

Checked in Chromium in both themes, at 393 and 320 px and to double text.

- [ ] **The motion on an iPhone.** Your plan → Usual weekly layout. Tap a few
      days, then change one to Lift and back. Passing: the outline glides
      without a stutter, the icon crosses over, the numbers roll, the sheet
      opens and closes for the line about a new lift plan with no jump, and
      there is one tick for each change and none for the same day again.
- [ ] **A swipe down with a change made** asks "Discard your changes?" and
      Keep editing brings the sheet back whole, not half way down.
- [ ] **Save and rebuild** on an account that can be thrown away: the button
      shows it is saving, the sheet closes, and Train has the new lift plan.

## Build 40's changes on main (#3988, 30 December 2026)

The browser walks cover the screens. These need a phone.

- [ ] **The rest clock on the Lock Screen.** Start a rest and lock the phone.
      Passing: it counts down, shows paused and over, and a tap returns to the
      workout. Close the app during a rest: its end sounds once, not twice.
- [ ] **The rest's end sound**, with the phone locked, and with the side switch
      on silent.
- [ ] **Take a minute** with Auto-Lock at 30 seconds. Passing: the screen stays
      on for the whole minute, and locks as usual afterwards.
- [ ] **Measurements.** Add a chest, waist and hip figure, hide the weight with
      the eye button and reopen the app. Passing: the choice holds, and another
      account on the same phone sees neither.
- [ ] **The design tour** shows in Settings in TestFlight and not in the build
      App Review gets.

Known and left:

- `functions/scripts/countOldDataShapes.js` counts a day of tape measurements as an old
  photo check-in.
- `functions/accountDeletionInventory.json` does not describe
  `progressCheckins`. The data is deleted with the account.

## The faults fixed before launch (30 December 2026)

Reports and Circles, setup and money, race weeks and Home, the website and
legal pages: about 170 faults found by reading the code, fixed in #3982 to
#3985. The unit, rules and emulator suites cover the logic. These need the
release or a phone.

After the release:

- [ ] **Remove photo and name**, on a test account someone has reported.
      Passing: `profile-photos/{uid}` is empty in Storage, the profile and its
      old posts and comments say "Athlete" with no photo, and the report has
      gone from the queue.
- [ ] **Put back.** From a second account, report a comment, Hide content, then
      Put back. Passing: the comment is back with its
      reactions, the count is right, and its writer has one row in Notifications,
      which said it was taken down and now says it is back. Then hide a Space post with a photo:
      its old photo link stops opening, and opens again after Put back.
- [ ] **Child safety is locked, not deleted.** With a second account and any
      picture of your own, report your own Space post as Child safety and press
      Hide content. Passing: the photo's old link opens nothing, the file is in
      `kept-reports/` in Storage and nowhere else, the page lists it as locked
      with no picture, and the owner can put the words back.
- [ ] **A hidden feed post's links close.** Hide an older feed post whose photo
      has a link of its own. Passing: the link opens nothing, and opens again
      after Put back.
- [ ] **What was locked goes at its end.** With the `expiresAt` of the test
      record above set to yesterday, the next run of `hourlyHeldPostSweep`
      deletes its folder in `kept-reports/`, and then the record.
- [ ] **What a report kept is cleared.** Thirty days after the first Hide
      content in production, its `reportAuthority` record has gone.
- [ ] **A heavier sweep.** Functions → `weeklyPerformanceRollup`,
      `dailyPerformanceRefresh` and `hourlyStreakNudge` show 1 GB, and their
      first runs finish inside 540 s.
- [ ] **Renewals are checked daily.** After 04:00 UTC, `jobRuns/trialReminderSweep`
      says how many renewals it read, and that none failed.
- [ ] **A backup put back changes no total.** Note lifetime distance, a running
      challenge and the league figure, restore a backup into the same account.
      Passing: none moves. Delete one run and restore again: it counts once.

On an iPhone:

- [ ] **The moderation queue.** Settings → Support & legal → Moderation queue as
      the owner. Passing: the back button sits clear of the notch, and another
      account has no such row.
- [ ] **What a moderator decided, in Notifications.** Hide a second account's
      comment that a third reported. Passing: the writer has one row saying what
      went and why, which opens Support & legal; the person who reported it has
      one that opens nothing. VoiceOver reads each whole, and both fit at the
      largest text, as do the lines above the buttons on the moderation page.
- [ ] **The thank-you after a report.** Report a post with Hide on. Passing:
      "Thanks. We got your report." stays after the post leaves, each help
      link opens in the browser and comes back, and it fits at the largest
      text. With VoiceOver the heading is read first.
- [ ] **Removing someone from a Circle, with VoiceOver.** Remove someone, a name,
      Cancel, Cancel. Passing: it reads the list, the question, the list and
      the row. With the other person's app open on the Circle, removing them
      says "You’re no longer in this circle." there.
- [ ] **Long comments.** A Space post with more than 50 comments opens at the
      newest, and the keyboard does not hide the last one.
- [ ] **A Circle with no signal.** In aeroplane mode, one this phone has not
      read says it couldn't load and offers no Leave.
- [ ] **Reminders with only food logged.** With push on, the evening reminder
      and Monday's review still arrive.
- [ ] **Units at setup.** A phone with a US region starts in miles and a UK one
      in kilometres. iOS sometimes sends only "en", which gives kilometres. Go
      through with a race and without: every distance follows the unit except a
      race's own name (5K, 50K).
- [ ] **The health agreement.** The Google Analytics line, Turn off and the
      Privacy Policy link show without scrolling, and swiping hard past the end
      of Fine-tune does not move the page.
- [ ] **Pro comes back by itself.** With the webhook paused in sandbox, let a
      renewal pass and open the app. Passing: Pro is on without Restore.
- [ ] **A progress photo** from the camera and one from the library each upload
      at about 1 MB or less and show afterwards.
- [ ] **A backup through the share sheet.** Export, save to Files, delete one
      run, restore. Passing: only that run comes back.
- [ ] **A name saved on the way out.** Settings → Profile, change the name and
      swipe back without leaving the box. Passing: the new name is saved.
- [ ] **A free run on Home.** Finish one on a day with no lift. Passing: Home
      and the Today widget both say it is done and tapping opens it. A
      treadmill run with no distance reads done on the widget too.
- [ ] **Race day.** Home says "Start race". After saving it, Train shows the
      rest line, no Start free run and no race-week card. At 320 px with the
      largest text "Start your half marathon" stays inside its button.
- [ ] **Race week with 3 or 4 lifting days.** Two days before, Train offers no
      "Start next week" and Your plan says "Rest before your race". On the
      Monday after, the plan moves on by itself.
- [ ] **Running days changed mid-week.** After the long run, change the running
      days. Passing: the long run is not asked for again and today's run stays
      ticked.
- [ ] **Credits and licences.** Settings → Support & legal. Passing: the links
      open in Safari. In aeroplane mode Open-source licences offers Try again,
      and with VoiceOver the list then reads paragraph by paragraph.
- [ ] **Reports by email.** Report by email and Report an intimate image, on
      Support and in Settings, open Mail with the questions filled in. Settings
      → Terms → "Support page" opens Support at its top, and Back returns to
      section 7.
- [ ] **Moderators.** After the release the `_engine.role` index says Enabled
      in the Firebase console. Add a second account by email, then by profile
      link. Passing: that phone shows Settings → Support & legal → Moderation
      queue without an update, a report about that account is not in its list,
      and removing it closes the page while it is open. Restricting a moderator
      takes them off the list.
- [ ] **Moderators with VoiceOver, and the keyboard.** Each Remove says whom,
      the question is read, and focus lands on the Moderators heading after
      adding and after removing. On a small iPhone the keyboard leaves Find
      account in view.

Known and left:

- A saved workout has no size limit in `firestore.rules`.
- Finding someone by surname needs the server to store the words of each name.
- After an unfollow, the Following list drops their posts when it is refreshed.
- A follow notice whose write fails and is tried again can count twice against
  the hourly allowance.
- A backup over 150 MB (about 1,800 runs with routes) cannot be restored, and
  photos, goals and the plan are not in one.
- During an Apple billing problem "Renews" can be the end of the grace period.
- When recent runs cannot be read, the weekly layout, Reset programme and
  Rebuild my plan still build as if nothing was run this week. Rebuild also
  misses saved runs that were not ticked.
- A long or hard run moved by hand to the day before a race that then moves
  into this week stays there, and a swapped run on a day you no longer run
  stays beside the new days.
- The Weekly review of the week someone joins, opened a week later, uses the
  smaller lift total.
- At 320 px with 2× text: setup's race distances are cut short, Train's race-day
  card and "Ready for intermediate programming?" run past their box, and so do
  the run plan's phase labels.
- Train writes "1 sets × 10–15 reps" in a taper week, and "Down from 60 kg × 8,
  9 Dec" can break before the 8.
- Link buttons whose label wraps at very large text are left-aligned
  (`buttonClasses.ts`); the three on Support are centred.
- Five exercises have no drawing: wall, incline and knee push-up, band-assisted
  pull-up and pull-up negative.
- The 14-day line could sit under the price too (`proPlans.ts`).
- The Privacy Policy's Mapbox paragraph goes once the saved-route audit in
  `docs/road-aware-route-planning.md` is done.
- `unit` could run over two machines. It is the required check, and GitHub
  counts a job skipped because another failed as passed, so the joining job
  needs `if: always()` and must fail unless every part passed.

### Food and calories (#3989)

- [ ] **Online food search on a phone.** Search for three British brands and tap
      Search online. Passing: each finds products. The browser tests answer the
      request themselves, so only this proves the food database still does.
- [ ] **Food with VoiceOver.** It says how many foods the list holds, "No match in
      the list" when there are none, and the portion sheet and scan result each
      have a Close button it can reach.
- [ ] **A slipped weigh-in.** On a weight-loss plan save 52 for 82, then the right
      weight the next day. Passing: the old plan comes back by itself.
- [ ] **The largest text.** Type "3 plantain, a chicken slice and 2 curries".
      Passing: "Is this right?" opens at its title and its buttons can be reached.
- [ ] **An iPhone mini or SE.** Home's Food card shows "Protein" whole.
- [ ] **After the release**, a Pro account whose learned target was under 1,200 is
      scored against 1,200.

Known and left:

- Nothing checks on a schedule that a real online food search still answers.
- Search does not put products sold in your own country first, and the barcode
  lookup does not name the app to the food database.
- In a race taper a target on the 1,200 kcal floor gets about 300 kcal too much,
  because the server has no maintenance figure to work from.
- A weigh-in saved offline and sent the next day does not update the profile
  weight or end a weight-loss plan.
- Not checked against the pack: Mars bar, Lucozade Sport, SiS gel, Sainsbury's
  brioche and Tesco pain au chocolat.

## What a person adds is in their account (30 December 2026)

Tested with three browser phones on the emulators
(`e2e/accountLists.auth.spec.ts`), one of them offline.

- [ ] **Two iPhones, one account.** On the first make an exercise, save an
      interval workout, log a swim and set a shoe's role. Passing: the second
      shows all four.
- [ ] **A delete stays.** Put the first in flight mode, delete the exercise on
      the second, then turn flight mode off. Passing: it goes from the first
      and does not come back on either.
- [ ] **An updated phone.** Open the new build on a phone that had these from
      before. Passing: nothing has gone, and signing in on another phone shows
      them.
- [ ] **After the release**, the deployed `accountDeletion.js` lists
      `customExercises`, `crossTraining` and `customIntervals`.

Known and left:

- Pinned setup cues, gym profiles, the grocery list, rest time per exercise,
  saved posts, and race target and pacing are still on the phone alone.
- `phoneListsCopyUp.ts`, `shoeRolesCopyUp.ts` and `owed` in `accountList.ts` go
  once every phone from before that day has opened a build with them.

### Runs and lifts (30 December 2026)

- [ ] **A long locked run.** Record one, lock the phone for 10 minutes, force
      quit and reopen. Passing: the distance matches a watch or a second phone.
- [ ] **A run cut off.** Force quit during a run and open the app more than 6
      hours later. Passing: Home says "Ready to review" and the run saves.
- [ ] **A comma for the decimal.** iPhone in English (UK) with region Germany:
      type 72,5 in a workout, Correct workout and Profile, 5,2 on a treadmill
      run, and 3,5 g of fat in Quick add, a scanned product and a meal you edit.
      Passing: each saves as typed. An edited meal's figures are whole, so its
      fat is 4 g, never 35.
- [ ] **Precise Location off** for Tropos. Start an outdoor run and wait 15
      seconds. Passing: it names the setting, and Open Settings opens it.
- [ ] **A run over 90 km** saves and opens in History.
- [ ] **A run with VoiceOver.** Each figure is read with its value. "GPS signal
      lost" and "GPS signal found" are said once each, and so are "Off route" and
      "Back on route" on a followed route.
- [ ] **A workout with VoiceOver.** At the review and again once saved, the
      heading is read and the page underneath can't be reached.
- [ ] **Large text on the smallest iPhone.** Lower the run panel. Passing: Pause
      and the captions are whole. Lap's message sits above the buttons.
- [ ] **A run in aeroplane mode.** "Map unavailable" has its own line, and the map
      credit's (i) can still be tapped.

Known and left:

- Signing out from setup, or after declining the health agreement, does not
  name an unsaved run or workout.
- With the phone's store full the run saves, but its copy to Apple Health may
  not be queued.
- The Watch is not told when a cut-off run is saved from the phone.
- A stretch a privacy zone hides at the very start or end of a run cannot itself
  be trimmed, and a split the trim cuts through is dropped.
- At 200% text on a 320 px wide phone with the panel lowered, the pace bar and
  "GPS recovering" reach over the map's zoom buttons. Pinch still zooms.
- After "Edit workout", focus goes to the top of the page.
- `largeText.capture.spec.ts` fails at 320 px on Social's "Bronze" and on Circle
  invite codes, and the notifications sheet can fail while its rows load.

## Signing in and carrying on with a run (30 December 2026)

From the owner's phone on 30 December: a Google sign-in failed as its sheet
closed with the network fine, the account would not load until it was asked
again, a run screen broke, and the run left behind could only be carried on
without its coaching. The app now sends a dropped sign-in again, reads an
account again by itself, starts itself afresh when a screen breaks twice or
its code did not arrive, and always carries on a session's coaching. The
steps it took are no longer listed on any screen a person uses; they go with
the error report and stand on the hidden `/diagnostics` page.

The owner's iPhone was in Lockdown Mode, which takes parts of the web view
away. Without WebGL2, MapLibre 6 makes half a map, says nothing, and throws
when the map is closed, which is the press of Start: `createMap.ts` now holds
that in, and the run records without a map. Without IndexedDB, a sign-in was
held in memory and any reload or launch signed the person out: it is now kept
in localStorage too. On the web preview, Google and Apple open a window on a
phone as on a computer; the redirect came back signed out.

- [ ] **Sign in with Google and with Apple, three times each.** Sign out
      between them, and once stay on Google's sheet for a minute. Passing:
      Home opens every time with no "Network issue" and no list of steps.
- [ ] **Sign in as the signal comes and goes.** Turn aeroplane mode on as
      the Google sheet closes and off a few seconds later. Passing: it signs
      in by itself, or says "Network issue" and the next try works; the
      account opens without "Couldn't load your account", or that message
      goes by itself once the signal is back.
- [ ] **Close a run as it starts.** Start a planned run and swipe the app
      away during the countdown or at 0:00, then open it. Passing: Home's
      card says "In progress" on one row with Resume, and Resume goes on
      with the run's steps and the coach's voice.
- [ ] **Close an interval run in its third repeat, and Resume.** Passing: it
      goes on in that repeat, and finishing says how the repeats went.
- [ ] **Start a run straight after the app has been in the background.** Open
      Run, go to another app for a few minutes, come back and tap Start.
      Passing: the run starts and records every time, with its map or with
      "Map unavailable" under the GPS chip.
- [ ] **Use the app in Lockdown Mode.** Settings, Privacy & Security, Lockdown
      Mode, with Tropos not turned off under Customize Web Sites. Sign in,
      swipe the app away and open it, then start a run and finish it. Passing:
      still signed in, "Map unavailable" where a map would be, the run
      recorded and saved, and no "Couldn't load this screen".

## VoiceOver follows the app (30 December 2026)

Focus was tested by keyboard in Chromium (`e2e/focusFollows.auth.spec.ts`).
What VoiceOver says, and whether the keyboard or a ring appears, needs an
iPhone.

- [ ] **Sheets.** With VoiceOver on, open Water, Quick start and Notifications.
      Passing: it reads the sheet's name first, and on close is back on the
      button.
- [ ] **Pages.** Open Settings, then Units & appearance, then go back. Passing:
      it reads the page's heading, then lands on the row.
- [ ] **The tab bar.** Change tabs on the iPhone's own bar. Passing: VoiceOver
      stays on the bar.
- [ ] **A workout.** Start one and close it. Passing: it reads the workout's
      name, then is back on Start.
- [ ] **The feed.** Set the rotor to Headings. Passing: one swipe moves one
      post, by its author's name.
- [ ] **By finger, VoiceOver off.** Close several sheets. Passing: no ring shows
      on anything and the keyboard stays down.

Known and left:

- The live run's screens (countdown, running, paused, locked) have no heading,
  so focus stays on the page after Start.
- A dialog still opens on its first control, not on its title.
