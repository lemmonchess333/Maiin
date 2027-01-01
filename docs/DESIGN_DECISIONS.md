# Tropos Design Decision Log (Archive)

> **Living spec:** Read [`DESIGN_GUIDE.md`](../DESIGN_GUIDE.md) first for the
> current rules, tokens, scales, primitives, and floors. Read
> [`docs/ART_DIRECTION.md`](./ART_DIRECTION.md) for illustration and photography
> rules.
>
> This file preserves the chronological history of dated owner calls, DS1–DS11
> passes, and detailed rationale moved out of `DESIGN_GUIDE.md` on 11 December
> 2026 so the active guide stays concise and contradiction-free. Whenever a
> decision here conflicts with `DESIGN_GUIDE.md`, the current rule in
> `DESIGN_GUIDE.md` wins.

---

**Daily logging simplification (user direction, 2026-09-09):** Keep decorative food photos out of the calorie summary; retain meal photos on meal entries. Home session cards show the session and dose; rationale lives behind “Why this run” in day details. Water and weight saves update the tile, with editing available by reopening; persistent sync errors remain visible.

**Set types and the set table (owner direction, 2026-10-04):** A set's type is picked from its badge, as Hevy and MacroFactor do it: tap the number (or W, D or F) and a sheet lists Working set, Warm-up, Drop set and To failure, each with one line on what it does in Tropos. The words live in `setLabels.ts` beside the numbering, and the sheet works on a done set too, working the session's bests out again. Warm-ups are lettered, not numbered: the sets that count are "Set 1 of 3" however long the ramp, and a warm-up is optional, so starting the working sets passes over the ramp and never holds the exercise open (`isSetOutstanding`). Previous shows the same counted set last session. A done row turns green with the filled tick; the row being logged keeps the lifting tint. (Revised 2026-10-12, owner: "tone down colours". A done row keeps the card's colour and says done with its filled green tick alone, the row being logged is the table's one tinted row, the warm-up badge is grey, not amber (amber is a status colour, and every exercise opens on three or four warm-ups), and Previous is grey, not purple, still a tap to fill.) (Revised 5 December 2026, owner, §14u: the table went. A set is a chip, done, in hand or to come; the set in hand's type is picked from the button above its steppers, a done set's from its edit sheet's Change set type, and last time's set is one line under the steppers, still a tap to fill.)

**Lift reasons (owner choice, 2026-10-03):** A lift day's details carry the same closed disclosure, “Why this session”: under the session card on Train's lift tab (on a day still to train this week), in the day sheet's lift block, and under the planned lift in Home's day details. One control draws both (`PurposeDisclosure`). The words come from `liftSessionPurpose.ts`, which states only what the plan stores — the training focus, a lighter week, the last full week before one, and weights holding in an easing block's first weeks — and says nothing without a programme. Home's Today cards stay free of reasons.

**The live run screen (owner call, 2026-10-12, the run screen pass):** its accent is the run's coral: the timer, the km bar, the best lap, Resume, the step card, the route and the position dot on the live map, and the GPS search. It was teal, water's colour, from before DS3. Teal stays only as the first step of the heart-rate zone scale, which is a scale, not the accent. `runScreenCoral.test.ts` holds it.

**The rules sheet (owner lock Lift4 (3), 2026-10-05):** "Why this session" keeps its place on all three surfaces, but opens one sheet rather than a disclosure: the session's reasons first, then "How your plan works", the plan's rules for this person (`liftRules.ts`, its numbers read from the engine's constants), ending on "Stuck on a lift? A variation often gets it moving." Train had an ⓘ beside the week label too, opening the same rules on any day; the owner took it out on 2026-10-26 ("there's two and it's not needed"), so "Why this session" is Train's one way in. The sheet loads when first opened (`LiftRulesSheet`). "Why this run" stays a disclosure.

**Daily logging refinement (user direction, 2026-09-09):** The Food calorie
summary may use a subtle, static halo made from existing theme tokens to
restore depth after the photo removal. Keep the ring and its contrast intact;
no new palette, illustration or motion. Water keeps equal icon-only minus/plus
controls (revised 2026-09-20, owner call from the options page: that now
names the FULL-WIDTH card only — the compact Home tile keeps ONE filled plus
in its label row, with Undo in the toast and a Remove row in the sheet, because
two 44 px controls cannot share a 151 px row with anything and four passes
had proved it); presets add immediately and Other amount expands inside the
same sheet. Avoid extra quick-add settings and a separate total-edit flow in that
sheet. Home has no persistent streak-recovery or rest-day banner; native timed
notifications are a deferred feature in `POST_LAUNCH.md`.

## 14. Decision notes and component specs (moved from CLAUDE.md, 2026-10-05)

These sat in CLAUDE.md's design-system section until 2026-10-05, loaded on every turn. They carry the owner's dated design decisions (DS3 and after), the training-plan primitives and the button mapping. Some of it restates §1–§10 above; where the two disagree, this section wins.

### 14a. Visual Identity

- **Aesthetic:** Dark is the DEFAULT theme — a deep, cool neutral: page #0E0E11, cards #17171B, raised #212127, text #F4F4F6 (DS3, 2026-09-27; it was #121214 / #1A1A1F under DS2). It is what new users and the signed-out/Login state see. There is no ambient glow: DS3 retired the brand-purple wash that sat at the top of every signed-in page (`AmbientGlow`), so colour belongs to content.
- **DS3 redesign (owner-approved 2026-09-27, lock row DS3 in the plan file):** one colour per job, one big thing per screen, drawings where they help. It ships screen by screen — foundations, Home, Train and the workout, Running, Analytics, moments and polish — and the Food page had its own pass. The owner kept Food's layout and its one timeline (Food8) on 2026-09-28, and chose two changes from the mockups: a week strip above the calorie card (`FoodWeekStrip`, Home's strip with each day a ring of calories eaten against that day's target), and the calorie ring in the food orange instead of purple. On 2026-09-29 Home's food card took the Food page's own ring and macro tiles, smaller and side by side (`size="compact"` on `CalorieRing` and `MacroColumn`), with the one left/logged switch shared: the two screens draw the same object, so change it in one place. The same day the ring went quiet: its number is the text colour, "kcal left" / "kcal logged" is plain grey text under it (no tag, no swap arrow), and the arc is one solid orange on a grey groove with no gradient, track shadow or pulsing glow; Home's macros sit on the card with no box of their own. The second view says "logged", not "eaten": the number counts what is in the diary, not what the person ate. The stored mode key is still `"eaten"`. Read the DS3 row before re-deciding any of it.
- **The Food hero keeps its wash and three macro cards (owner, 1 November 2026).** A 31 October pass put the ring and the macros on one plain card to calm the page; the owner compared the two on a phone and kept the earlier look, which was restored. Don't flatten the Food hero again without asking. The same day the welcome screen got back its three rows (Lifting, Running, Food, each with its drawing) in place of the pass's single photo. On 11 November 2026 the owner chose the welcome's picture over those rows (DS8, §14p). On 12 November 2026 he replaced that picture with photographs of athletes (§14p).
- **Light mode:** The opt-in alternate (selectable in Settings → writes `profile.darkMode = false`). It's a clean, warm, iOS-inspired look (#F2F2F7 grouped background, cards on white — minimal and calm with subtle depth, NOT a dark-glass app rendered light). Default-dark is applied pre-React in `public/init.js` (dark unless an explicit `"false"` is stored) and mirrored by the `profile.darkMode` defaults in `src/lib/auth.tsx`.
- **Brand colour:** Purple #7B72E9 — lifting, and the brand in the mark, the lockup and the drawn art (DS4 call 1, DS10 call 1). Lifting actions and data and progress on a lifting goal take it; the open tab, selection, links, switches, focus and generic actions are neutral (DS10, owner 22 November 2026: the chrome had made purple mean "selected", "a link", "Pro" and "lifting" at once). Never as a full background, and no button carries a gradient (the paywall's purple-to-teal ones went in the plain-text cleanup).
- **Sport-coding:** Lifting = purple (#7B72E9), Running = coral (#D4637A). These two colours appear in calendar dots, section headings, icon tints, and contextual cards.
- **Logo:** a T whose stem rises into its bar: a bar notched under its middle and a stem pointed to fit, with an upward chevron as the gap between them. Its corners, its stem's foot and its chevron are rounded (owner, 25 December 2026, §14az; they were square to within 20 of the icon's 1024 until then). White on a purple field that lightens toward the top on the app icon, and brand purple in the app. The owner chose it on 2026-11-11 (DS7; `docs/visual-audit/bakeoff/DECISION.md`, decision 5) over the hexagon of decision 4, from the top apps' marks: a letter of the name, one shape straight on the field. It is the app icon (with dark and tinted versions for iOS's home-screen modes), the mark in the welcome and sign-in screens' lockup (DS8, §14p), the mark in the share card's lockup, and the launch image (the bar alone). The hexagon is no longer the logo; it stays the shape of badges and empty states (§7). Home no longer carries the "TROPOS" wordmark: DS3 titles it with the date and "Today", and the user's initials open Settings. The mark itself signs Home, small, before the date (`BrandMark`), so "Today" keeps the left edge the cards below it start on. The geometry lives in `src/lib/brandMark.ts` and `src/assets/brand/app-icon.svg`, held together by `BrandMark.test.tsx`; after changing it, run `node scripts/art/gen-app-icon.mjs` (every app and web icon, and the Watch app's) and `node scripts/art/gen-splash.mjs` (the launch image).
- **Launch animation:** `LaunchSplash` takes over from the launch image (index.html paints the same bar, `#boot-splash`, until the bundle runs). Once its first frame is up it takes the native launch image down (`nativeLaunchImage.ts`; the two frames are the same), so the rise is seen and not played underneath it. The stem rises into the bar; if the app is still loading a beat later, the mark breathes until it leaves. Once the app is ready (on Home, once Home's header mark holds still and Home has drawn today's session and food, `data-page-ready`, waited for at most a second) the mark flies into Home's header mark on a soft arc that leaves upward, on a spring with no bounce, as the page shows; anywhere but Home it lifts a little as the overlay fades. Every movement is a transform or an opacity, played by the Web Animations API on a layer of its own, so it keeps its frames while the app starts underneath. Reduce Motion: the stem fades in where it stays, nothing breathes, and the overlay fades. Its ground and mark are the page's in the theme the launch opened in (`data-launch`, set by `public/init.js`; §14ap), as the launch image's are, and it keeps them to the end: an account whose theme is not the one this phone last drew turns the page out of sight beneath it. It never shows under automation (`navigator.webdriver`), so specs and captures see the app as before. The four copies of the first frame (launch PNG, index.html, the overlay's CSS size, `brandMark.ts`) are pinned together by `launchSplash.test.ts`.

### 14b. Colour System (src/styles/tokens.css + src/lib/theme.ts)

- Purple: #7B72E9 (lifting; the mark and the art), #9590E0 (light), #6560C8 (dark). `--primary` is NOT purple: it is the text colour (DS10 call 1)
- Running coral: #D4637A
- Nutrition orange: #D9884E / #e87316
- Hydration teal: #52A3BD
- Success green: #4DB872 / #22b558
- Icon backgrounds: the text colour at 8% (`THEME.iconBg`, `THEME.chrome.tint`), neutral since DS10
- Card backgrounds: white (light) / #17171B (dark)
- Page background: `240 12% 95.5%` = #F2F2F5 (light) / #0E0E11 (dark). Each is also its theme's cold-start colour (launch image, launch overlay, theme-color), derived from the token and pinned by `coldStartChrome.test.ts`: move a token, move its `--launch-light` or `--launch-dark` with it, re-run `node scripts/art/gen-splash.mjs`, and update the hex copies the test names. The PWA manifest and Android's window take one colour, the dark page's
- Raised surface (`--muted`: chips, tracks, tiles inside a card): #212127 (dark)
- New bests: gold, the `--achievement` family (`text-achievement-strong` for small text). Gold means a personal best and nothing else: a new best's value on the finish, the longest streak, and a best's trophy and New chip; the Bests page's values are plain, as Strava's and Hevy's are (DS10 call 4). Success green is a tick beside neutral words, never "PR"
- Text muted: the theme-aware `--muted-foreground` token (light `240 3.8% 43%`, dark `240 5% 73%` ≈ #B7B7BE) — tuned to clear 4.5:1 on card, muted AND page background in both themes, and on dark to read at APCA Lc 60 or more on all three (owner, 28 November 2026: at 65%, #A1A1AA, the small captions read dim on dark, Lc 49 to 51 against the light theme's 66 to 77, though WCAG 2 measured 6.25:1 or more). The old fixed #8E8E93 was deleted in the DS2 consolidation (2026-08-22, owner-decided): one grey serving both themes measured 2.53–3.26:1 across the light surfaces it rendered on. No fractional `text-muted-foreground/<n>` anywhere — de-emphasis is the type scale's job (banned + pinned in `tokenContrast.test.ts`). In JS/style contexts use `"hsl(var(--muted-foreground))"`.

### 14c. Typography (Barlow + Archivo)

- **Display font:** Barlow (all UI text, and every number inside a line of text)
- **Figure font:** Archivo (a figure that stands on its own — the calorie ring, a tile, a hero stat, a timer). Proportional, not monospace; tabular figures forced on `.font-mono` and `.font-figure`. Replaced JetBrains Mono (brand bake-off — `docs/visual-audit/bakeoff/DECISION.md`). The `font-mono` utility means "a number inside text" and resolves to the text face; `font-figure` resolves to Archivo.
- **Barlow replaces Plus Jakarta Sans (owner, 23 November 2026; DS11
  call 4).** Designers who saw the app said it looked AI-generated, and
  Plus Jakarta Sans is on the lists of faces AI tools reach for by
  default, beside Inter. Of the three faces in the bake-off (Schibsted
  Grotesk, Fira Sans, Barlow), Barlow is the one that changes the app's
  voice: straight sides and squared curves, drawn from California's road
  signs and plates, so the words read as sport, not software. Its narrow
  words beside Archivo's wide italic figures give the contrast Nike Run
  Club gets from its two faces. Decided:
  1. Barlow, static weights 400 to 800 from `@fontsource/barlow` (SIL
     OFL), self-hosted. Archivo stays on `--font-figure`.
  2. `size-adjust: 106%` in its `@font-face` (`src/styles/barlow.css`).
     Barlow's x-height is 0.506 em to the old face's 0.536 and its lines
     run about 8% narrower, so at the same size captions read small and
     lines reflowed. At 106% Home, the plan and the finish reflow almost
     exactly as before, with no size token changed. Ascent and descent
     are the font's own.
  3. The five Latin files are preloaded for the web's first paint
     (`scripts/first-paint-fonts.ts`); on iOS they ship in the app
     bundle.
  4. Image text drawn on a canvas (the progress photo's dates, the map
     image's credit) names Barlow and waits for it to load; the share
     card and the medal are rasterised from the page, which has it.
  5. The bake-off's captures, and captures of the app before and after,
     are in the pull request that made the change.
- **Two number tiers (owner, 2026-10-26).** The owner, on phone captures of
  Home and Train: "I feel like the writing of the text is weird a lot,
  does this make sense? The numbers saying what weight to do then the reps
  and such misalign and same with a lot of the typography's and such." On
  the proposal — figures keep Archivo, numbers inside text take the text
  face — "Yeah you figure it out." What was wrong: every number was
  Archivo, so "3 sets × 8 reps · 52.5 kg" and "Last: 52.5 kg × 10, 10, 10"
  set Archivo digits, taller and heavier-looking, between Plus Jakarta
  Sans words; "~59 min" and "about 59 min" did the same in the session
  cards. Decided:
  1. A figure that stands on its own at display size keeps Archivo
     (`font-figure`): the calorie ring, the macro grams, the weight,
     water and steps tiles, "0 of 5", hero and analytics stats, ring and
     chart centres, the run HUD's readouts, the rest timer, the set log's
     inputs, finish-screen stats.
  2. A number inside a line of text is the text face at the same weight
     as the words beside it, with tabular figures (`font-mono`): meta
     lines, captions, sentences, "Last:" lines, durations, counts, chips
     and small list text.
  3. A unit sits on its number's baseline in the text face, without an
     odd size drop or a gap: the macro tiles' "g" is 14px medium under a
     20px figure (16px under 24px on the Food page), not a 12px bold
     subscript, and still unspaced ("91g"); the water chips read "250 ml"
     with one space, not the button's gap; "0 ml" matches "81.7 kg" beside
     it. `font-sans` resolves to the text face, so a unit stepping out
     of a figure never lands on the system font.
     `designSystemInvariants.test.ts` pins the tokens and both size
     boundaries; the share card (`ShareCardRenderer`) keeps its own
     rasterised look.
- **One style per role (owner, 2026-10-26).** After the number tiers the
  owner asked "what's next in the same vein?", and said "Go" to giving
  every kind of text one style across the app. A dark-mode probe of the
  main screens at 393 px measured each role's variants first. What was
  wrong: a card's title came at four sizes (20px bold on Analytics' chart
  cards, the same size as the "Lifting" heading above them; 18px on Home's
  Food card; 16px on Home's Performance row; 14px semibold or bold on
  race predictions, training load, elevation, PRs); the run screen and a
  dozen other places still set spaced capitals that DS3 had retired; six
  figures set their unit in Archivo; facts broke across lines ("15 / kg"
  on Train at 320 px). Decided:
  1. The role table in §4: one treatment per role. A card title is 16px
     bold, one step under its section heading; the session card keeps the
     one hero title.
  2. Same role, same weight: the session card's dose is 500 on Home and
     Train alike, a day's number in a strip of days is 600 on Home, Food
     and Train.
  3. Capitals in one place only, table column headers (§4 Capitals);
     the brand name is title case, the run screen is sentence case, and the
     hold-to-finish control reads "Finish" with the accessible name "Hold
     to finish run".
  4. A unit inside a figure is the text face (`font-sans`, 14px medium),
     pinned per figure in `designSystemInvariants.test.ts`.
  5. Facts stay whole and helpers keep no lone last word (§4 Line
     breaks).
- **Scale (1.25 modular):**
  - Display: 3rem/48px — hero stat numbers (health score)
  - H1: ~31px — page titles ("Program", "Social", "Progress")
  - H2: 25px
  - H3: 20px — page section headings (`SectionHeading`, "This week", "Running"); a card's own title is 16px bold, under it
  - Body: 16px — standard text
  - Small: 14px — secondary descriptions
  - Micro: 12px — labels and captions, in sentence case
- **Weight rules:** 800 (extrabold) for hero numbers and page titles. 700 (bold) for section headings and card titles. 600 (semibold) for pill text and button labels. Never mix 700 and 800 in the same visual tier.
- **Numeric displays:** a stand-alone figure is `font-figure tabular-nums` (Archivo); a number in a line of text is `font-mono tabular-nums` (the text face, at the words' weight). See §4 and the owner decision below.
- **Medium (500, `font-medium`) IS a tier — the small-text emphasis
  weight.** Use it at `text-sm` and `text-xs` for secondary labels, meta
  rows and pill text; hierarchy at `text-lg` and above is carried by
  600 / 700 / 800. It was previously held under a count ratchet on the
  theory that it was off-scale drift. Counting where it actually lands
  settled that: of 269 sized uses, 113 are `text-sm`, 105 are `text-xs`,
  and **zero** are `text-lg` or above. A convention that consistent
  across ~96 components is the scale, not drift. The count ratchet is
  gone; `designSystemInvariants.test.ts` now pins the boundary that
  matters — font-medium never appears at heading scale.

### 14d. Card Patterns

- **Cards render through the `Card` primitive** (`src/components/ui/Card.tsx`;
  pressable cards take the same look from `cardClasses` in its `.ts`
  sibling). Two sizes, decided once: **hero** = rounded-2xl + p-4,
  **compact** = rounded-xl + p-3. The radius curve is DS2's (`--radius`
  10px), so rounded-2xl is 22px and rounded-xl 16px, not Tailwind's
  defaults. The old "standard card, padding
  3-4" was the drift — 45 `bg-card` surfaces sat on some third pairing.
  `designSystemInvariants.test.ts` ratchets hand-rolled off-pairing
  `bg-card` surfaces down and bans the `shadow-card` class outright: it is
  a Tailwind shadow COLOUR, not a shadow, and cards that used it were flat.
  The elevation utility is `card-shadow`.
- **Hero card (Health Score, Water):** `Card` (hero); an icon, where there is one, sits bare beside the label at its size (§14r)
- **Compact tile (Weight, Steps):** the compact pairing on the card surface (`bg-card card-shadow`), 2-col grid. It sat one step darker than the page (`tone="muted"`) until DS3 deepened the dark surfaces, where a muted tile read as a hole beside the cards around it.
- **Home hero (`LiftCTACard` / `RunCTACard` / `RestDayCard`, drawn by `SessionHero`; DS4, the Today card of DS3):** open on the flat page rather than in a card, with nothing behind its picture (§14o): the session as a 36px title (`text-hero`), its focus and minutes ("Back and biceps · about 26 min", "5 km · about 30 min"), its picture (the lead lift's drawing, a runner for a run), one line with a number and its comparison (`homeHero.ts`: "Barbell row 35 kg × 8", "2.5 kg more than last time"; a lift with no last time, the plan's own weight and "A starting weight. Change it if it feels off.", or, when the plan has set none, the day's size and "Pick a weight you could lift 3 more times than the reps ask."), and a full-width `neutral` Start. The kicker beside the date gives the plan's position ("Week 9 of 12") or a first session ("Your first workout"). A rest day's hero is "Rest day" and the next session, with no Start. A day with two sessions draws the second as a compact card under the hero, its Start in its sport's colour. The week sits in the card under it: the sessions done of the plan's, the next session, and seven segments (done lifts purple, done runs coral, planned outlined in their sport's colour, today outlined in the foreground), each opening its day's peek. Start begins the session (`/program?day=N&start=1`, `/run?template=…`); the rest of the card is a sibling button that opens the day in Train to look it over, because a button cannot sit inside a button. A lift shows the cut-out drawing of its first exercise that has one (`formArtCutouts`). A finished or skipped day shows its status instead of Start. A session under way on the phone (a workout closed with its sets kept, a run left before it was saved) shows the In progress strip in Start's place, "In progress · 5 sets · 18:40" and Resume (`InProgressStrip`, Hevy and Strong's pattern); the day's second card says it in its own three lines instead, "In progress", the name, the clock, with Resume where Start was, and its colour stays one when pressed (owner, 30 December 2026: a panel inside the card was "a big block"); a session under way that is not the card's leads the stack on a strip of its own, and Train's day card draws the same primitive. Which card it goes on is `todaySession.ts`'s rule, and only a session Resume will actually open is offered (`sessionsInFlight.ts`). No rationale and no plan position ("Base · week 3 of 16") on Home: owner direction 2026-09-09, pinned in `SessionPurpose.test.tsx`. DS4 call 5 (2026-11-07) lets Home's hero show the plan position and today's main lift against last time ("Week 9 of 12"; "35 kg × 8 · last time 32.5 kg"); reasons stay behind "Why this session". It landed with the Home hero, and `SessionPurpose.test.tsx` now pins the position on the kicker and the reasons off the hero.
- **Home's week card (Trim1 call 1, 11 November 2026):** one card under the hero says the week once. The week's sessions as a figure with its caption and the next session ("3 of 5 sessions this week", "Long run tomorrow"), the seven segments, then one muted line of what the count is made of: "Lifts 2 of 3", "Runs 1 of 2", "Food logged 4 of 7 days", with the Weekly review link beside it while a review waits. Lifts and runs are listed only when the week holds both; with one of them the figure above is already its count. No bars: the segments are the card's picture. It replaces the "This week" card that closed Home (DS3), three columns with bars over the Performance row, which read the same counts a second time. The owner: "streamline all". Home's always-on blocks went from seven to five.
- **Progress's Performance card (Trim1 call 5, 11 November 2026; the tab was Analytics until App1 Q4):** the one place the score is shown, at the top of the Progress overview. A ring in the band's colour with the score in it (96px at the default text size and sized in rem, so the figure still fits at larger text; brand purple, or amber when the week says back off), the change on last week as the chip, the verb and its line ("Sharpening. Lifting and running both strong this week"), and the last six weeks as one line. Until the baseline has formed the verb gives way to "Early read" in brand purple. Under the card one row, "Score details", opens in place what the score is made of: the seven days against the usual week, the index over twelve weeks (the card's six-week line gives way to it while open), the training load with its own range, the four factors, the load band and average, the running suggestions and the Weekly Review's row. `?score=details` holds it open, and the links that opened the old page (`?view=performance`, `#performance`) land there. It replaces three showings: Home's row, this card's bare digits, and a Performance page that opened on a gauge of the same score under a second set of words and its own five-colour scale. Analytics went from six views to five. The page's body sat behind a second "Score details" fold; one tap shows all of it now (Hist6).
  **Under the story since §14af (23 December 2026):** the verb is `text-h2`, the card's largest words and not the screen's, and Fitness and form is a second row beside "Score details".
  **App1 Q10, Q12, Q13 and Q16 (13 November 2026), built 15 November:** the card leads with the verdict and the load against the usual week; the 0–100 number is free and small in the lead (the owner, 18 November), and its card, history and breakdown are its details. Under "Performance" (its ⓘ explains the usual week, "these 7 days", and that only "Backing off" says to ease off), the card is the window as a kicker, with "Your score 74" at caption rank on the same row ("Last 7 days", or "7 days to 2 Aug" for a score kept from before a break, with the year when it is not this year's; never "This week", which means Monday to Sunday), the verb at `text-hero` in the band's colour (the screen's largest words, stepping down to 17% of the card's width where a long word would not fit, as at 320 pt with the largest text; "Early read" in brand purple until the baseline forms), its line, about you and never about "load", lifting and running against the usual week (`LoadAgainstUsual`: the figure, a bar with a tick at the usual week, what it was made of), and under them whether you can take more, in the engine's terms (`takeMoreLine`): "Ease off this week rather than add more" under Backing off, "No sign to ease off. Carry on with your plan" otherwise, and while the baseline forms when the usual week will. The six-week line went: the twelve-week chart in the details says it. "Score details" (Pro, Q84: the score's 12-week chart, average and details) opens "Your score" first, the ring in the band's colour with the score in it (72px at the default text size, in rem), its window "· out of 100" and the change on the 7 days before as the chip, then "Your score by week" over twelve weeks, the four factors with the food logged, the load band and the "N-week average", the running suggestions and the weekly review's row. One name for the number on Progress: "your score". One load model, the score's (Q16): the minutes-based training load chart with its fitness, fatigue and form and its two warnings is gone, and the lighter-week offer stays the engine's alone (Q11). The weekly review says its verdict in words and no number (Q12).
- **The shelf: badges and medals on the profile (Trim1 call 3(c), 11 November 2026):** a profile shows a person's badges under a "Badges" heading and their medals under "Medals", one after the other. On anyone's profile the badges are the newest four. On your own, "See all" opens the whole collection in place, as the medals' case opens: the next badge, your streak figures and every badge with its date or its progress, under one line saying only you see it, since the page otherwise shows your profile as other people do. `?badges=all` holds it open; the streak sheet's "See your badges" and any link to the old tab (`/history?tab=badges`) land there with the shelf brought to the top. The collection was a third tab under Analytics, which Hist5b called an interim place. Progress (Analytics until App1 Q4) has two tabs, Overview and Bests. The three full-screen reveals (a badge, a medal, a league result) are unchanged.
- **Quick actions:** there is no pill row. Today's actions are the Start
  buttons on the Today cards, and food logging is the "Log food" button in
  `TodayEnergy`'s header.
- **Inline banners:** the `Banner` primitive (`src/components/ui/Banner.tsx`), three variants — `info` (coral, running context), `warning` (amber), `neutral` (muted, no domain colour) — on the compact-card pairing, `rounded-xl p-3`. The sustained-offline notices render through `neutral` and render NOTHING while idle: the permanent live-region wrapper they used to keep was an empty first child in the page rhythm, pushing Food's and Train's headers down a step. Pinned in `designSystemInvariants.test.ts`. The global online/offline strip in `Layout` (`ds-status-banner`) is app-shell chrome, not an inline banner. **STATUS 2026-12-26 (owner):** that strip is one short line with a sheet behind it (`SyncLine`, §14bc).
- **Section headings:** a group of cards or rows opens with `SectionHeading` (`src/components/ui/SectionHeading.tsx`) — a real heading in sentence case: `page` size (20px bold, the H3 step) on a page or tab, `compact` (16px bold) inside a sheet, a card or a dense settings form, with an optional `action` on the same row. DS3 retired the 12px capital-letter group label. `SectionLabel`'s `tier="section"` now marks a small group inside a Food sheet or list only (the Details sheet, the food suggestions): 12px bold, sentence case since the Food pass. Its surfaces are pinned by `designSystemInvariants.test.ts`.
- **Labels inside a card:** `SectionLabel`'s caption tier — 12px semibold muted, **sentence case**, no letter-spacing. Write the text the way it is said ("Total volume"); it renders as written. Capitals are kept for table column headers. No hand-rolled label classes (ratcheted in `designSystemInvariants.test.ts`)

### 14e. Training plan primitives

**Your plan workspace (owner-authorised, 2026-10-29).** Train's neutral
"Your plan" header action opens `/program/plan`. It shows the current local
Monday-to-Sunday agenda with actual dated activity and planned lift day-types,
plus the separate rotation-based next lift or a real Resume action near the
top. Future named lifts are never pinned to calendar dates (ADR-0002).
**STATUS 2026-12-21:** TrainWk1 call 1 overturned that rule in November and
Home and Train followed it; this page now does too, so a lift to do carries
its name, its muscles and its main exercise's drawing on the day the shared
week layout gives it (`layOutWeek`), and a passed day still only names what
was saved. The
original Lift/Run execution tabs each keep their one selector; the workspace
adds no third tab or second date navigator. "Move a run" opens a two-step
sheet over the agenda: source/destination, then review and any spacing-warning
acknowledgement. It changes one dated run only. "Usual weekly layout" opens
the existing recurring editor. Unknown/failed activity reads must not claim an
empty/rest week; queued changes must distinguish waiting, applied and refused
outcomes. The implementation specification is
`docs/product/training-plan-workspace/SPEC.md`.

The Programme Run section is a **hybrid training cockpit**, not a settings
list. It is built from named, reusable training-plan primitives. These are
NOT considered decorative one-off patterns — they are components, reused
consistently, and part of the design system.

Primitives (all in `src/components/program/`, fed by the pure view model in
`src/lib/runProgrammeViewModel.ts`):

- **`RaceCockpitCard`** — race-prep identity card: readable distance heading
  (Marathon / Half Marathon / 10K / 5K), one date line ("28 Dec 2026 · 63
  days out · week 1 of 10"), "Edit run plan" at the top right, and a phase
  rail. There are no Week or Phase tiles: the date line carries the week,
  the rail the phase. The rail reflects the REAL
  engine phases (`getPhaseForWeek`): **Base · Build · Taper · Race** — no
  invented "Peak" segment, so the active highlight always maps to a phase
  the scheduler can emit. Renders ONLY in the race-goal overlay.
  Under the rail sits a closed disclosure, "The weeks ahead"
  (`RaceWeeksAhead`, R23 in Pgm8, 2026-10-11): one row a week to race
  week, each week's long run and quality sessions by name and "Lighter
  week" on a step-back week, with no days, no easy runs and no base, build
  or peak (E3a). It is worked out when opened. Below it, quiet neutral
  rows (a muted fill, an icon, a chevron, 44px): Adjust this week (not in
  recovery or after the race), Train together, and Race community when
  the goal is bound to a race space. A Circle and a race space are social,
  so their rows are neutral, never a coral button.
- **One way into each (owner, 2026-10-26).** The owner, on the Run tab
  and Settings → Run plan: "edit plan also appears as I edit plan and
  adjust". So the Run tab offers each once. With a race card on screen,
  its "Edit run plan" is the way into `/settings/run-plan` and its Adjust
  this week row the way into the week's sheet; the tab's footer "Edit run
  plan" shows only when there is no race card (a free runner, or a race
  plan that is over or recovering). Settings → Run plan no longer has an
  Adjust this week row. This changes Run13 (1), which put the sheet's
  entry in both the cockpit and `/settings/run-plan`; the plan file's
  Run13 row is updated on its own lock branch.
- **`SessionCommandCard`** — the "what's next" command surface. Eyebrow +
  title (the card's one big line, H2) + one quiet meta line + a single
  primary action (its own control, NOT the whole card) + an overflow that
  opens the run's own page (`/program/run/:date`, TrainWk1 call 2). Temporal eyebrow ("Up next" / "Due today" /
  "Tomorrow" / "Pending") — never "Next · Pending". DS3: a lift day's
  eyebrow leads with its category and its title is the focus ("Pull · Up
  next" over "Lat focus", as on Home); its picture sits at the right, as
  on Home's cards: a lift day's muscles (`figure`), or a run's type in a
  tile (`icon`, from `RunTemplateIcon`); the halo went with the app's
  other glows. A free runner's Run tab leads with the same card ("Start a
  run" over "Pick your pace today").
- **Run and Lift pick the day the same way (owner, 2026-10-26).** The
  owner: "the lifting and running are very different for selecting the
  current day for example start exercise but then for run its a lot
  smaller and looks weird", and left the answer to the review ("you
  figure it out"). So every Run tab state is a `SessionCommandCard`, the
  Lift tab's size. The tab opens on today's run, or, when today has none
  to start, on the week's next one ("Up next · Tue 27 Oct"), as the Lift
  tab opens on its next session; the week strip still rings today
  (`defaultRunDayKey`). Runs stay date-pinned (ADR-0002), so there is no
  Make this next. A day with no run to start is the same card: its date
  as the eyebrow, "Rest day" or "Lift day" as the title, and Start free
  run. Today's run says "Start run" and goes straight into the run
  (`?start=1`), as the Lift tab's Start begins its workout; another day's
  says "View run" and opens the run's own card. The run card's meta is
  the dose, the pace when there is one, and the zone: "30 min · Z2
  112–130 bpm". That changes Run21 (1)'s "Z2 · Easy" on this card only:
  the feel line just above it starts with the effort's name, and the
  day's sheet keeps "Z2 · Easy · 112–130 bpm". A tomorrow's run with
  none before it is "Up next", not "Tomorrow". Train's day list below it draws each
  exercise through `ExerciseRowSummary` (`ExerciseThumb`: the cut-out
  drawing, else the category's muscles, else a dumbbell), and Train shows
  one advice notice at a time (`programNotices`).
- **`OutgrownDayNotice`** (slice 4; the owner chose B on 2026-11-12, from
  `docs/visual-audit/lift-day-outgrown-2026-11-12/`) — a warning `Banner`
  under a lift day's card, above "Why this session", when a day still to
  train prices past 125% of the length its plan is fitted to: "Pull A
  takes about 95 min", then the length and the two choices. "Rebuild for
  45 min" (secondary, small) asks first in a `ConfirmDialog`, since it
  builds every lift day again; "Keep this day" (ghost) hides it on the
  device until the day or the length changes. Never inside the card: its
  action slot holds Start workout, and a row at the top of the list hid
  it (option A). It gives way to the week-level lighter-week notice.
- **`ProgrammeWeekSelector`** — the one day-navigation primitive per tab
  (`2b4e07b8`, "competing navigators" unification): circular sport-coloured
  day cells (purple lift / coral run) in the Home WeekStrip visual language
  (a done day is filled in its sport with a white tick, §14ay; it was the
  success green until DS3, then the sport at 30%),
  a real selected-key controller driving the content beneath it. Lift tab =
  split-ordered rotation cursor; Run tab = date-pinned 7-day selector
  (ADR-0002's dual ontology, per tab). Extras (logged runs that claimed no
  slot) surface as day-cell indicators here and in full in `DayActionSheet`
  via `unclaimedByDate`. Its predecessor **`HybridWeekRail`** (two-lane
  week-at-a-glance) was superseded by that unification and sat orphaned —
  rendered by nothing, tests green — until deleted on 2026-08-08; its
  `extras-pill-v1` coachmark went with it (the capture rigs' pre-dismissals
  of that key are now inert).
- **`DayActionSheet`** — per-day command sheet (run + lift blocks of equal
  visual weight), Home's. Its content (`DayActionContent`) is also a run's
  own page, run block only, opened from Train's run card. Race-day detection is by template **type** (`type ===
"race"`), never `templateId === "race"` (race ids are `5k_race` …
  `marathon_race`). Template swap is scoped per-day ("Changes this day
  only.").
- **`SupersetBlock`** — a pair of lifts the plan wrote as a superset
  (Lift22), on Train's day list: the two rows in a block of the lifting
  colour at 6%, under one line, "Superset · One set of each, then rest".
  The owner chose it on 12 November 2026 (B) over a rail beside the rows
  with a "Superset A" tag, which squeezed the rows' words, and over a link
  chip between them, which covered the second row. A pair lasts only while
  its two lifts stand together (`pairSlot.ts`), so a reorder ends it.

Locked model (Run9a): the Run surface is **two states only** — freeform
substrate + optional race-goal overlay (`resolveRunPlanSurface`). There is
NO user-facing freeform/structured/race_prep toggle and no mode chips. Do
not reintroduce structured mode or structured-mode transitions. Settings →
Run plan asks the one question the model has, whether there is a race:
a `SegmentedControl`, "No race | Training for a race", the same
control as the race's Distance. It never names the stored mode.

Constraints these primitives must keep:

- Closed palette: **coral = running, purple = lifting**; existing semantic
  tokens for success/warning/destructive. No new colours unless added as
  tokens. No decorative gradients; a gradient within one hue that fades into
  its surface is allowed (DS4, §14m).
- 44px+ touch targets (use the `Button` / `IconButton` primitives).
- Light + dark mode; reduced-motion respected (`motion-safe:` prefixes).
- Active plan editing deep-links to `/settings/run-plan` — the focused
  run-plan editor (Set1.2 nested-settings IA; originally
  `/settings/training` per Run8 PR1a, destination superseded but the
  "deep-link out, don't edit inline" decision unchanged). The entry copy
  reads as "Edit run plan", not a generic settings jump.

### 14f. Spacing

- **Page horizontal padding:** px-4 (16px)
- **Card internal padding:** p-3 (12px) for compact, p-4 (16px) for hero cards
- **Stack rhythm (vertical):** three steps and nothing between them. space-y-2 (8px) within a group — the cards under one section heading, rows inside a card; space-y-3 (12px) for a break inside a card; space-y-4 (16px) between page sections, which `PageShell` owns. No half steps (`space-y-2.5` was Home's group rhythm beside `space-y-8` on Analytics — the same role at 10px and 32px), and a section heading carries no margin of its own: its group's stack places it. Ratcheted in `designSystemInvariants.test.ts`; the five route pages and the shell are pinned to the scale outright.
- **Grid gap:** gap-2 (8px) for compact grids
- **Icon container:** w-9 h-9 (36px) for standard, w-12 h-12 (48px) for hero
- **Icon inside container:** w-4 h-4 (16px) standard, w-5 h-5 (20px) hero

### 14g. Interactive Patterns

- **Tap feedback:** scale(0.97) on active, 150 ms on the arriving curve (§8)
- **Haptic:** Called on all button/card taps via haptic() utility
- **Count-up animation:** the moments' numbers count up as they appear: Home's streak and performance score (`useCountUp`, once a session), the Food ring and macros (on Food and on Home's food card, which draws the same ring and tiles), the workout finish screen's three figures and the weekly recap's first card (`AnimatedNumber`, which is plain text from the first paint under Reduce Motion)
- **Water card:** Fill-from-bottom gradient animation, wave SVG, bubble particles, ripple on add
- **Bottom sheet:** Vaul drawer for editing (exercises, weight logging)
- **Tab navigation:** Horizontal scrolling tabs with active pill indicator

### 14h. Glow & motion rules (WKWebView-safe — 2026-07 visual pass)

- **Glow recipe (non-negotiable):** a glow is a STATIC blurred layer whose
  **opacity/transform** animates — never animate blur radius or any filter
  value (filter animation stutters in WKWebView; opacity/transform composite
  on the GPU). Reference implementation: `src/components/BodyMapGlow.tsx`
  (blurred overlay `Model` behind the body diagrams — analytics heat map +
  exercise guide share it).
- **One ambient loop per surface, maximum.** On the muscle heat map, only
  the single most-trained muscle pulses; nothing else loops. `prefers-
reduced-motion` always gets the settled static state — no entrance, no
  loop.
- **Motion calls, owner-delegated (2026-11-09),** from the audits run
  with Emil Kowalski's animation-performance, choreograph, gestures and
  remove-animations skills:
  - A page arrives at once: no route fade, and the tab bar's pill moves
    with the tab, as a native tab bar's does.
  - The rest card fades in over 150 ms after a set, with no rise. (Since
    5 December 2026 the rest's ring takes the drawing's place with the
    same 150 ms fade, §14u.)
  - Train's day change: the old day goes at once and the new one comes in
    16 px from its side over 180 ms; taps are never held.
  - The live run map takes pans and pinches; a tap on it raises the panel.
  - Hold to finish: a hold let go early only resets the ring; a tap opens
    the Stop dialog.
- **Warning register:** warnings use `THEME.warning`, and since the D19
  split (2026-08-22, owner-delegated) that is the AMBER family —
  `#D97706`, one value with `THEME.amber`, matching the CSS ramp that was
  already amber (`--warning` light ≈ amber-700, dark = amber-500). Orange
  (`THEME.semantic.nutrition`, `#D9884E`) is the FOOD domain identity and
  is now visually distinct from warnings. Warning TEXT takes
  `hsl(var(--warning-strong))`, never the bare identity (amber-600 is
  ~3.1:1 on white — fill/icon only). When touching a `THEME.warning`
  call site, check the SEMANTIC first: the D19 sweep found half of them
  meant "food" and repointed those to `semantic.nutrition` — a new
  warning-token use on a food surface recreates the old collision in the
  other direction. `danger`/`semantic.vitals` and
  `success`/`semantic.positive` remain value-aliases (pixel-correct,
  name-only debt, pinned in `colorCanonical.test.ts` alongside the
  warning≠nutrition inequality that IS the D19 contract).
- **Framer Motion is gated globally only for POSITION; CSS animations
  and transitions are gated globally in full.** `MotionConfig reducedMotion="user"` in
  `App.tsx` settles positional values (x, y, scale, rotate, width,
  height) and nothing else: opacity, a stroke offset, `pathLength` and a
  motion-value count-up all still animate under Reduce Motion. A non-positional animation
  asks `useReducedMotion` in its own component (`ProgressRing`,
  `CalorieRing`, `EmptyState`, `AnimatedNumber` are the patterns), and a
  framer target that fades goes through `useMotionSafe`. CSS needs no
  such step: under Reduce Motion the reset in `animations.css` gives
  every animation and transition 0.01 ms and one iteration, so a
  Tailwind `animate-*` class stops there with or without the
  `motion-safe:` variant, an unprefixed `animate-spin` spinner included,
  which stands still. Every skeleton pulse and ping carries the
  prefix all the same, saying so where the class is written; the
  spinners stay unprefixed (`UNGUARDED_ANIMATION_BASELINE = 8` in
  `designSystemInvariants.test.ts` is exactly the spinner set).
- **No-results and error states go through the `EmptyState` primitive**
  (`src/components/ui/EmptyState.tsx`; `compact` for in-card use) — no
  hand-rolled centered-icon-tile blocks. The primitive owns the brand
  hexagon, accent tinting, and reduced-motion handling. A first use is not
  an empty state (DS4, §0 rule 11): it leads with the first action and draws
  the goal at full size, so a new account's screens do not all end in the
  same hexagon (8 of 27 captured screens did, before DS4). Progress before
  the first session draws the person's own first week over the words and
  the button (`ProgressDayOne`, owner, 6 December 2026, §14w): a bar for
  each session the plan holds, outlined until it is done, built from the
  tokens, still under Reduce Motion.

### 14i. Button variants (canonical CTA mapping)

Every **CTA / action button** uses the shared `Button` primitive
(`src/components/ui/Button.tsx`) — never a hand-rolled `<button>` with bespoke
Tailwind. The primitive already supplies the 44px floor, focus-visible ring,
0.97 press, loading state, and `type="button"` default, so reusing it is also
how the "every interactive element clears 44px" invariant is satisfied. Pick
the variant by the action's role:

| Action role                   | Variant                         |
| ----------------------------- | ------------------------------- |
| Main generic CTA (and Pro)    | `primary` (neutral since DS10)  |
| A lift's own quieter action   | `lifting-tinted` (purple 10%)   |
| Main running CTA              | `sport` (coral)                 |
| Secondary action              | `secondary` or `outline`        |
| Low-emphasis action           | `ghost`                         |
| Destructive action            | `destructive`                   |
| Running non-critical action   | `sport-tinted` (coral 10%)      |
| Nutrition-primary CTA         | `nutrition` (orange)            |
| Nutrition low-emphasis action | `nutrition-tinted` (orange 10%) |

The `nutrition` / `nutrition-tinted` variants are the food-domain analogue of
`sport` / `sport-tinted`, resolving via the `--nutrition` / `--nutrition-strong`
tokens (warm orange #D9884E identity; #B45309 amber-700 AA white-text/text step).
They exist to close the design-system gap — nutrition was the only documented
domain/sport colour with no first-class token + variant, which is what kept
leaking one-off hex orange past the hex guardrail.

**An action takes its domain's colour wherever it appears** (Polish3, call 3).
The colour says what the button does, not which page it sits on. The role
picks the emphasis (filled for the main action, tinted for a secondary one,
neutral for a low one) and the domain picks the hue.

**DS4 (owner, 7 November 2026): a screen's one full-width filled button is
neutral** (white on dark, ink on light), whatever its domain: Start workout,
Start run and Food's main Log button included. A full-width filled button in
a domain colour was the largest patch of colour on the screen, and the
measured rule is that the largest colour is the person's data (§14m rule
10). The domain keeps its colour on the button's icon, on tinted and text
actions ("Log food" in orange on Home's food card), and on the data around
it. The table below still names each domain's variants for those smaller
controls; the filled column applies where a domain button is not the
screen's one full-width main action. It landed with the Home hero build:
the `neutral` variant (`bg-foreground text-background`), and
`designSystemInvariants.test.ts`, which pins the variants and names the
screens' one full-width neutral button (`NEUTRAL_MAIN_ACTIONS`: Home's
Start workout and Start run, and since §14ac Log a meal on a new person's
rest day). A day's second session, on its compact card
under the hero, keeps its sport's filled Start at its own size. The live
workout's bar (Log set, Next exercise, Finish workout) is the same
neutral button, at 64 pt since the owner made it the screen's one big
button (5 December 2026, §14u; it was Start's 44 pt from 8 November
2026); its purple is on the exercise bars, the done sets' chips and the
rest's arc.

| The action                          | Filled      | Tinted             |
| ----------------------------------- | ----------- | ------------------ |
| Logging food, on any page           | `nutrition` | `nutrition-tinted` |
| Starting, logging or planning a run | `sport`     | `sport-tinted`     |
| Starting a lift                     | `neutral`   | `lifting-tinted`   |

So "Log meal" is orange on Progress's empty state and in the manual logger,
"Log food" is orange on Home's food card and in a search result's serving sheet,
and "Log recovery food" is orange after a run, where Done stays coral. Food10's
"every Log is orange" was the first case of this rule: it scoped the Food
page, and the rule under it holds on every page.

What the orange is NOT is a page colour. An action that does not log food
keeps its role's variant wherever it sits, the Food page included: Try
again, Turn on (AI analysis), Set focus, Pro ("Try Pro free" stays brand
purple), Cancel, and the Save that corrects an entry already in the diary.
An action that belongs to no domain (a settings form's Save, account
actions, Retry, Follow, Edit profile, Start a circle, Done) is neutral:
`secondary`, `outline` or `ghost` (DS4 call 1: purple means lifting and the
brand, and a colour on every button means nothing). The neutral filled
variant (`neutral`, white on dark, ink on light) arrived with the Home hero
build, the first screen that needs one. A screen has one filled button
(DS4, §14m). Water has no Button variant: its
one filled control, the tile's +, is the hydration teal.

`designSystemInvariants.test.ts` holds the rule for the actions it can name
from their label: a control that logs food (Log food, Log meal, Log this
portion, Log to Breakfast…) carries a nutrition variant, "Start run" a sport
one and "Start lift" / "Start workout" the primary, whether it is a
`Button`, a `Link` wearing `buttonClasses` or an empty state's CTA.

**How the rule arrived: four owner calls on the Food page**, kept as the
record of what each button was for:

- **2026-09-22 — the "Your usual" row's Log.** Every other food control on
  that page is orange, and a purple Log sat directly above the orange meal
  pills.
- **2026-09-23 — the camera button beside the composer's text box.** It
  replaced the coral camera icon inside the field (itself the June Wave 2
  shrink of a full-width scan CTA): photo scanning is one of the page's main
  actions, and a 20px grey icon read as decoration. It is a filled square,
  camera only: it carried the word "Scan" for a day, and the owner found a
  camera beside "Scan" read as two different actions. Its accessible name is
  "Scan a meal". Coral (`THEME.food.scan`) now stays inside the scanner.
  Every account gets the same button; a free account's opens the scanner on
  Barcode, which is always free (F2b), with the photo tabs holding the Pro
  offer. The scanner opens by growing out of it (`ScanGrow`).
- **2026-09-23 — the scan result sheet's Log** ("Log to Breakfast"). It
  matches the usual row's Log: logging food is the page's one action, and
  the sheet opens over the orange camera button that started it.
- **2026-10-13 — Copy yesterday's "Log selected meals"** (Food10 (2),
  decided under the owner's delegation). The page's third way to log food
  says it in the same colour as the other two.
- **2026-11-07 — Food: the owner kept the original screen (title, week
  strip, macro cards with their icons and colours, draining ring, filled
  meal pill) and took three fixes.** Its buttons stay as they were: the
  filled orange meal pill, Scan and the usual row's Log, so Food has more
  than DS4's one filled button (§14m rule 21). The fixes and the rules it
  still misses are in §6.
- **2026-11-11 — Food11: the meal is a chip, not a filled pill.** The
  owner picked a new Food page (§6 has it whole). Of the buttons above:
  the filled orange meal pill is gone, with the row of four meals it sat
  in, for one neutral chip in the field whose dot is the food orange;
  the edit sheet's meal picker is on the neutral track. The usual row's
  Log and Copy yesterday's Log are unchanged. Scan has the next entry.
- **2026-11-11, later — the field asks for no meal.** The owner: "Take
  out the side bar that selects breakfast lunch dinner snacks and just
  have the food log?" The chip above is gone, a day after it went in.
  The clock files a log under a meal (breakfast before 10:00, lunch
  before 15:00, snacks before 17:00, then dinner, kept current while
  Food stays open), and the sheet a diary row opens moves it. Of ten
  food apps' logging flows, none has a row of meals; the four whose
  diary is a time-ordered log, as Food's is, ask for no meal. The field
  is one row at every width: the two-row layout below 19.5em existed to
  fit the chip. What it costs: a snack between 10:00 and 15:00 is filed
  as lunch until it is moved on its row, and that cancels the day's
  lunch reminder. This replaces Food11 call 3's chip.
- **2026-11-11, Trim1 call 4 — Copy yesterday is gone.** The owner:
  "streamline all". Its "Log selected meals" button (the 13 October
  entry above) went with it. The weekly logging focus card left the page
  in the same change.
- **2026-11-11 — Food11: Scan is an icon inside the field.** The owner
  asked for scanning to be placed as the food apps place it. Of ten apps
  surveyed, none draws a filled, coloured camera button on its day
  screen and five keep the camera one tap away in a plus menu. Of five
  text fields with a scan control seen in four of them, three hold it
  inside the field as an icon (MacroFactor, Yazio, Lifesum's AI box),
  two set a plain icon beside the field (Lifesum's search, Fitbit) and
  none has a filled button. So the camera is at the end of the
  composer's field: 24 pt, the food orange (the deeper orange on the
  light field), a 48 pt tap area, and it stays there while there is
  text, with send before it. This replaces the 23 September filled
  square. That square had replaced a 20 pt icon that read as decoration;
  this one is larger and keeps its colour, where the three apps draw
  theirs grey or black. The usual row's Log is now Food's one filled
  control.

Scope note: this is for **buttons** — visual CTA/action controls. It is NOT a
mandate to wrap every `<button>` element: pressable cards, list/table rows,
day-cells, chips, and icon taps are legitimately their own controls (use
`IconButton` for icon taps; `SegmentedControl` for single-select pill groups).
Unlike the hex guardrail, "use `Button`" can't be lint-enforced (a linter can't
tell a CTA from a pressable card), so this is a per-PR convention: when adding
or touching a CTA button, route it through `Button` with the variant above.

### 14j. Design Principles (for Claude Code when improving UI)

- **Keep the existing colour scheme** — the purple/coral/orange/teal/gold semantic system is intentional and should not be changed; DS4 keeps each colour to its one meaning and puts it on the person's data
- **One hero, calm chrome (DS4)** — each screen leads with one hero holding its largest text; the chrome around it keeps subtle shadows, soft tinted backgrounds and no harsh contrasts
- **Breathing room over density** — generous padding, clear visual hierarchy
- **iOS conventions** — grouped background, card-based layout, safe area padding, 44px minimum touch targets
- **Consistent numeric treatment** — stand-alone figures in Archivo (`font-figure`), numbers inside text in the text face (`font-mono`), all with tabular-nums
- **Sport-coding everywhere** — lift content uses purple tints, run content uses coral tints
- **Semantic colour consistency** — orange always = nutrition, teal always = hydration, coral always = vitals/running, purple always = brand/lifting
- **Progressive disclosure** — cards link to detail views, sheets for editing, don't overload screens
- **When improving a screen:** start with its hero (§0 rule 9): what it is, its size and rank, its colour on data, its picture, its one sentence with a number, and how it looks on day 1. Then check the screen against §14m's numbers. Only then polish the chrome: typography weight, spacing, shadows, icon containers. A pass that only removes things has not done the job (DS4).

### 14k. Current Known Design Considerations

- The water card's fill rises by `translateY`, and its waves and bubbles move by `Element.animate` on transform and opacity, so the compositor runs them (WaterWave + WaterBubbles). Keep it that way when modifying
- Group headings are sentence-case `SectionHeading`s and in-card labels are sentence-case captions (DS3). Nothing sits below the 12px micro floor except `text-caption` numerals and units
- New-best and PR badges are gold (`--achievement`), never the food orange
- The streak flame is brand purple (Polish3, call 4). Its tiers are steps of the purple ramp, deeper as the streak runs longer (1, 7, 30 days), and at 100 days its heart is the platinum of the top badge tier. The table is `src/features/streaks/flameTiers.ts`, built from `THEME.purpleRamp` and `THEME.tier.platinum`; `eslint.config.js` bans any hex literal in it (`PALETTE_TABLES`). Gold is never a tier colour
- A challenge's bar fills in its sport's colour (Polish3, call 6): coral for a running challenge, purple for a lifting one, brand purple for a mixed or time one (`challengeSport.ts`). The tier metal is a marker, never the bar's fill and never text: a reached tier's dot is the metal, and the trophy badge and a leaderboard row's tier word are drawn in the text colour inside a ring of it, as the leaderboard ranks are
- People's names (owner, 2026-10-05, from the break-social pass). A name reads in its own direction (`dir="auto"`) but keeps to the start of its row. A profile's heading wraps to two lines before it truncates. On a card narrower than 20.5em (under 360px at normal text size) a post's Follow is an icon (`InlineFollow`), so the author's name and time keep the room. At large text sizes the feed card, exercise rows and leaderboard rows wrap rather than clip: the card is a query container measured in em, its stats go from three columns to two to one, and the capture spec measures every dataset at 200% text. Display names are 2–50 characters in the app, the server's sanitizer and every rules cap on a copied name, pinned by `displayNameLimit.cross.test.ts`. The worst cases live at `/dev/break-social`
- **Settings lists the two plan editors, and has no page that only links on (Trim1 calls 2 and 7, 11 November 2026).** The owner: "streamline all". Ten rows in three groups: Your plan (Lift plan, Run plan, Nutrition, Shoes), App (Notifications, Units & appearance, Social & privacy, Apple Health) and Account (Account, with the plan as its value; Support & legal). Programme was a page that changed nothing itself; Workouts held three controls, Subscription one button and Your data four rows. Each control now sits beside what it belongs to: the rest timer and Reset programme on Lift plan, voice cues on Run plan, the plan, the exports and recently deleted meals on Account. This reverses Set2 (1) and (2). A page whose rows only open other pages is not added back: list the destinations where the person already is.

### 14l. Social and rewards may be loud (Soc15 call 1, 3 November 2026)

- **DS4 (7 November 2026) refines this.** Measured on 29 reward screens, a reward is loud through one object in the achievement's own colour on the plain page (about 5-15% of the screen), not a full-screen flood: 5 of 29 flood, and Nike Run Club's flood fails contrast. The full-screen reward is for a first, a new best, a streak milestone and a finished plan (§0 rule 12, §14m).

- **The owner's call.** Calm stays for logging and Home. Social and rewards may be loud: colour, motion, a full-screen reveal for a medal. Social has to pull people back the way Strava, Hevy and Nike Run Club do, and it starts with the moments that happen to you ("Kudos on your first activity!", a streak slide). §0's calm rule still holds everywhere else.
- **Moments on posts come from real data, never free text.** A moment is a kind and its numbers (`src/lib/postMoments.ts`): a new PR, the longest run yet, a first 5K, 10K, half or marathon, a fastest 1K, 5K or 10K, a streak reaching 7, 14, 30, 50, 100, 200 or 365 days, a plan's week done or the programme complete, a first session. The finish screens work them out from what they already hold, a post carries at most three (most significant first), and firestore.rules refuses any other shape. The card words them in the reader's units (`postMomentLines.ts`), so nothing a person types becomes a moment.
- **Medals and their reveal are the loud register call 1 allows.** A medal is a person's highest tier in one challenge edition, kept in the trophy case on their profile after ChallengeFinaleCard has gone (`functions/lib/medals.js` is its one writer; `src/features/challenges/medals.ts` reads it). It is drawn, not iconised (`MedalArt`): a round medal in the tier's metal from the badges' own `TIER_PALETTES`, on a ribbon in the challenge's sport colour, with the sport's icon, the tier's goal and the edition. It is to be illustrated with Gemini like the badges, one image per challenge definition and tier, round with the badges' black enamel and metal relief (`docs/badges/MEDAL_ART_BRIEF.md`, `MEDAL_ART`); the drawn medal stays as the fallback, and the ribbon, the goal and the edition are always drawn in code over the art. A new medal or tier is revealed once, full screen on the dark stage, with the tier's rays, confetti and the medal swinging in on its ribbon, Share and Done; Reduce Motion fades it in where it stays and throws nothing. The reveal is a coordinator surface (ADR-0004) on Social only: rewards still never open over Home.
- **A medal opens as a badge does** (owner, 3 November 2026). The reveal opens on the badges' sealed capsule in the medal's tier, and the person taps it open with the badge's own ceremony, one implementation for both (`SealStage` and `SealPrompt` in `src/features/streaks/SealCeremony.tsx`, run by `useSealBreak`): three taps, each a crack, a rising tick and a haptic, then the shatter, the chime and the confetti. The medal blooms out of the break with the tier's rays, in place of the swing on its ribbon, and its title, figure, dates, Share and Done follow, laid out unseen from the start so the break moves nothing on the screen. Reduce Motion takes one tap and throws nothing. The medal stays a round coin; the seal is the badges' capsule.
- **How a moment draws.** A row above the post's actions, as Strava's are: an icon tile, a bold line and the figures under it. A best (a PR, the longest run, a first distance, a fastest effort) is gold, the `--achievement` family, because gold means a new best and nothing else (§14b). A streak keeps its flame's brand purple (§14k), and a plan's week and a first session take the same. At large text the tile stands above the words. Older posts keep their PR and challenge lines as they were.
- **A run's card shows its route on a real map** (Soc15 call 5, 4 November 2026). Strava, Nike Run Club and Garmin draw a run on the streets it went down; a coral line on a wash said nothing about where. Once a run is posted online, the author's app draws the post's route on the basemap the live maps use (OpenFreeMap's Positron and Dark) and names both images on the post (`routeMapUpload.ts`, `routeMapImage.ts`). The card shows the one for the theme on screen in a 5:2 box, the image's own ratio, so nothing is cropped at any text size, and fades it in over the drawn route (`RouteMapHero`; Reduce Motion skips the fade). The drawn route stays when there is no image or it fails to load, and it is never drawn over the image. The line is the drawing's: coral, layered for its glow, a hollow start ring and a solid finish dot. The distance keeps its row under the map. The map shows exactly what the post's preview may (`sharedRouteTrace`: privacy zones cut, ends clipped unless the runner shows them, nothing while the route is withheld), and the credit the live maps fold behind their (i) is drawn into the image's bottom-right corner (`burnBasemapCredit`). A post queued offline, a run on a Space post, a share image and posts from before keep the drawn route.
- **A lift's card leads with what was done** (owner, 28 November 2026). Every lift post opened on a large drawing of its lead lift, so the feed read as the same picture over and over; Hevy, Strava and Garmin put a session's figures first, and Tonal its volume, large. The panel at the top of a lift's card now holds the session's new best, large, where the post has one: "New best" in gold over the load and reps ("105 kg × 5") in gold and the exercise under them, the strongest of its PR moments by estimated one-rep max, or the PR line of a post from before moments, which stored the weight alone. Without one it holds the lead lift's set as the post lists it ("100 kg × 5", "Barbell Squat · 4 sets") in the lifting purple; a post stores each exercise's first set, so the card never calls that set a best. The figure is Archivo at `text-4xl` with its unit and the × as captions on its baseline, and the drawing of that lift stands beside it at 96 px, smaller; beside a best whose lift has no drawing it is the muscle figure, never another lift's drawing. Under 16em of card (large text) the drawing goes and the figure wraps. The best it shows is not drawn again among the moments, a count of bests stays under the rows only when there were more than the one named, and the volume is one of the figures under the rows, a step down. A circuit leads with its rounds, and a post with no figures to lead with, the oldest, with its volume (`liftPostLead`, `liftPost.ts`). Run cards keep their map, and the hybrid card its route. Captures: the pull request's sheets.
- **Photos on posts** (Soc15 call 2, owner, 3 November 2026). Strava, Hevy and Nike Run Club let a post carry the person's own photos; a Tropos post could not. A shared session now carries one to four, checked automatically before anyone else sees them and reportable like the rest of the post. They go on a post that exists, as its map does: Add photos sits under Undo on the finish screen's posted row, where most posts are made because sharing is mostly automatic, and on your own post's page at any time (`PostPhotosSheet`: add up to four in one pick, take any off). The share sheet has no picker; a post waiting offline offers nothing until it is posted, and offline the button is off with "Photos need a connection." Each photo is saved again on the phone at a 1600 px longest edge, JPEG 0.82 (`imageEncode.ts`, which leaves its EXIF, the place it was taken included, behind), uploaded under a random id, screened, and only then named on the post; a refused photo gets the screen's own sentence, any other failure a plain one with Try again, and the photos that passed are added all the same. On the card the photos are one block under the session's numbers and route and before its moments, the same place on a run's, a lift's and a hybrid card, rounded to the card's inner media radius (`rounded-xl`) with a 4px gap: one is the card's width at 4:3; two side by side, square; three one large on the left and two stacked on the right inside 4:3, so the card is as tall as with one; four a 2×2 of squares. Every tile is a box of a fixed ratio before its photo arrives, object-cover, lazy and async, so nothing moves as it loads, and a photo that fails to load leaves a quiet tile (`PostPhotoGrid`). A tap opens the viewer on the media stage (`PostPhotoViewer`): the photo whole, "2 of 3", Close, the arrows, a swipe and the arrow keys between photos, Escape and the device's back to close, focus kept inside and handed back to the photo tapped, and each photo named "Photo 2 of 3 from Maya Chen's run". A photo slides in from its side; Reduce Motion only fades it. The moderation queue shows a reported post's photos as thumbnails; Hide content makes the post private as before. Food9 is unchanged and separate: a meal photo stays on the device.
- **An invite carries who sent it, and joining from it follows both ways** (Soc15 calls 4 and 5, 4 November 2026). Strava, Duolingo and Hevy credit the person who invited you and connect you at once; Tropos's invite link was the bare front door and carried nobody. Each person has one invite code, eight characters with no 0, O, 1, I, L or U, shown grouped ("K7P4-9M2H"). People's Bring a friend shares `https://troposfit.com/?invite=<code>` and shows the code under "Your code" with Copy code, to read out or paste after installing. Compatible signed iPhone builds can open invite-only Universal Links once Associated Domains and the hosted association are configured (see `docs/ios-invite-links.md`). A link opened before installation does not transfer its code automatically: the browser shows Copy invite code and explains where to paste it, or to reopen the original message’s link afterward. The web app keeps a link's code on the device until setup uses it (`pendingInvite.ts`); the welcome and sign-up screens say "Maya invited you to Tropos" (the first word of the inviter's public name, from a signed-out lookup that names no one it should not) or "A friend invited you to Tropos", with "They'll follow you once you've set up your plan." under it. Setup's last step has an optional "Invited by a friend?" under the name, closed unless a code is waiting; the code is used once the plan is made and a toast says what it made. People offers the same field to an account in its first 14 days that has not used one. **STATUS 5 November 2026 (owner, on a privacy flag):** using an invite counts as the new person accepting the inviter, so the inviter follows them at once; the new person follows the inviter at once only when the inviter has Approve followers off ("You and Maya now follow each other", and the inviter is told "Sam joined from your invite. You follow each other now" under its own switch, Invites, on by default). With approval on, the default, the new person's follow waits as a request marked as from the invite: their toast says "Maya follows you now. Your request to follow them is waiting", and the inviter's notification says "Sam joined from your invite and asked to follow you", with Accept beside it, so a code posted publicly reaches no followers-only post. Bring a friend says which the person's own setting makes. A refusal says why in a sentence (`invites.ts`), and an unknown code, a block either way and a restricted or deleting inviter read the same, so nothing says who has blocked whom. Circles keep their own invite codes.
- **Weekly leagues** (Soc15 call 3, owner, 3 November 2026; built 5 November 2026). Duolingo's league gives a week a stake: a group of strangers, a countdown, a promotion zone and a result. Tropos's is opt-in and scored against each person's own plan. **Opt-in:** a league shows a first name, a photo and a week's points to about twenty people who may be strangers, so nobody is in one until they tap Join, under a line that says exactly that ("Your first name, photo and weekly points show to the people in your group. Nobody else sees them, and you can leave at any time."). A restricted account sees why it cannot join in Join's place; Leave the league, behind a confirmation, takes the person's row out of the group at once. **Scoring:** points are the share of your own plan done this week, out of 100 (`functions/lib/leagueRules.js`, the planned count `functions/lib/leaguePlanned.js` pinned to `trainingWeek.ts`), so a three-day week done beats six runs half done, and sessions beyond the plan add nothing. **The card** sits in Together's This week, under the weekly challenge, both being this week's and ending on Sunday; it keeps the page's one filled button for the challenge, so Join is the quiet secondary pill. Its four states: not joined (the line above and Join), locked ("The league starts once 10 people have joined. 4 so far." over a bar of the count), waiting ("Your group starts on Monday."), and in a group, where the card wears its tier: the drawn badge, "4th of 18" and the points as figures, a bar of the points in the tier's metal, "3 of 4 sessions" and "Ends Sunday". The whole card opens `/league`. **The page:** the badge large, the countdown to the end of your own week ("Ends in 2 days 4 h"), every row (rank, face, first name, "3 of 4 sessions", tier, points), your row picked out as the weekly challenge's leaders pick it out (`LeaderboardRow`), a line under the places that move up ("Top 5 move up a tier", in the text colour since DS10) and one above those that move down, and Leave the league. Someone blocked either way is left out of your view; the places still count them, so the numbers can skip. **The tiers are drawn, not iconised** (`TierBadge`): a shield in the tier's metal with the tier's mark, one, two and three chevrons for Bronze, Silver and Gold, a star for Platinum and a cut stone for Diamond, so shape as well as colour tells them apart. The first four metals are the badges' own; Diamond's is the brand's purple ramp, pale like the others, as the streak flame's tiers rise through it, so the closed palette gains no colour (`leaguePalettes.ts`). **The result** is revealed once per result per device, full screen on the dark stage, the first time Social opens after Monday's turn (`league-result`, ADR-0004): the new tier's badge, "You moved up to Silver", the place and points, See your league and Done. A rise gets the rays, a spring and confetti; a week held gets the badge alone; a fall gets the badge settling in and "A new week has started", and never more than the facts. Reduce Motion fades the badge in and throws nothing. No mid-week nudges: the one notification is Monday's result, under its own switch (Leagues, on by default). **Since Soc16 (owner, 10 November 2026)** the league closes This week, under the challenges the person joined, and the waiting card is quiet: "Weekly league" (not "You're in the league", which a league that has not opened is not), "Leagues open when 10 people have joined." with "4 so far." and its bar only from 3, the bar in bronze, the tier the person starts in, beside the badge; the line on how groups are made lives on the league page. **Since App1 Q6 (owner, 18 November 2026: "Show them, say filling up")** the league is offered from a person's first day, however few people are on Tropos, and Join stays: until groups are made, the card and the page say "The league starts once 10 people have joined. 4 so far." (the count and its bronze bar only from 3, and no number before the server has counted anyone), and once there are enough, "The league starts on Monday. 12 people have joined." Challenges and Spaces are offered the same way, a small one saying "Filling up" in its count's place: the weekly challenge under its name and a challenge's sheet under 3 joined, a Space's card under 5 members (`src/lib/fillingUp.ts`). This reverses the reading of 13 November, which drew no league, challenge or Space for someone not in one below 10 people training; Strava shows a club's real count however small, and Duolingo shows its leaderboard before it opens with what it takes to start. **STATUS 2026-12-24 (owner):** the card is off Together, to keep the page calm, and one quiet row stands in its place (§14ar).
- **Plan groups** (Soc15, built 5 November 2026). Strava's clubs and Runna's race spaces tell you who else is running your race; Tropos knows which race each plan is for. A plan group is the people on Tropos whose race goal is bound to the same race's space while that race is ahead. They share its date, so they are the same number of weeks out. Only someone in one sees anything of it, and only until their race day. **The card** sits last in Together's This week, under the league: the race's own photo in a 56px rounded tile (the coral flag tile when it has none), "You and 11 others are training for Manchester Marathon" in bold, and "9 weeks to go" under it in the running coral's strong ink ("1 week to go", then "Race week" inside the last seven days), all over the running coral's light, as the league card wears its tier's. The whole card opens the race's space. With fewer than two others (a count under 3, the viewer included), or with no count to read, it says "You're training for Manchester Marathon": a small group is not shown as a number, and a missing count is never a zero. While the count is read, a placeholder holds the card's height. At large text the words drop under the photo rather than stand a word a line beside it. **The hero** of the race's space, for the same person, gains a line under the space's size: "12 people on Tropos are training for this race", and nothing under 3. The hero is 176px and grows when its words need more (larger text, this second line), so they never run up under Back. **The count** is `raceCohorts/{spaceId}`, a number the server recounts and never increments; it names no one, so nobody is left out of it. The weeks are whole weeks from the viewer's own today to their race day (their day of a two-day race), as the "Training for" chip counts them (`planGroup.ts`). **No faces yet.** The people who chose to show "Training for this race" on their profile could stand beside the hero's count, but the app cannot tell a restricted account or the hidden App Review account from anyone else without new rules, and the query needs a collection-group index the emulator cannot check, so the hero shows the number alone. **Since Soc16 (owner, 10 November 2026) the card is Together's hero** (`RaceHero`), the first thing on the page while the person trains for a race: the race's photo the width of the page and at least 280px tall under the coral wash and the dark scrim, "Your race · 9 weeks to go" as its kicker, the race's name as the page's largest words (`text-hero`), its date and place, and, from a group of 3, "You and 11 others on Tropos are training for it". It draws at once and the group's line joins it once the count is read; under 3, or with no count, the line is left out. Without a race the weekly challenge's photo card leads the page.
- **Together's order** (Soc16, owner, 10 November 2026: "Ok fine I agreed just build it", on a critique of the page). Laid out by the person's question, not by code module: the hero (their race, or the weekly challenge's card), This week (the weekly challenge, the challenges they joined, then the league), Circles, then Discover led by races and Spaces, then the community goal and the challenges to join. Every challenge row carries the medal it is working toward (`MedalArt`, `rowMedal.ts`): bronze for one not joined, the next tier for one joined, gold once gold is theirs; the community goal awards none and keeps its strip. A challenge's header, on the weekly card and in its sheet, is that medal at poster size beside its name and time left, with no light behind it (`ChallengeMedalBand`, §14o), not a photograph. No count of people under 3 on the page: the community goal's runners, the waiting league's joined count; a Circle of one says nothing of its size (a pair is a Circle, so a Circle's size shows from 2). Ended Circles fold under one "Ended circles" row. The page's one filled button is neutral: the weekly challenge's action, or Start a circle while there is no Circle. **STATUS 2026-12-24 (owner):** This week ends in one quiet row for the league, not its card (§14ar).
- **The live pulse** (Soc15, built 5 November 2026). One line that says other people are training today, the last of the lock's list before plan groups. It sits on Social's Feed, the first line under the source control whichever source is on screen, so the control never moves under a thumb when it arrives: "Today: 14 sessions on Tropos" in the small muted line the Feed's other notes use, the figure `font-mono tabular-nums` and semibold, grouped as the reader's locale groups (`toLocaleString`). Before it a brand-purple dot, and a ring of the same purple that grows out of it and fades every 2.4 s (`ds-live-pulse`: transform and opacity only, §14h, and the Feed's one ambient loop); under Reduce Motion the ring is not drawn and the dot stays still. The count is every saved session the challenges would credit, on its own local day, across Tropos (`functions/lib/pulse.js`); the line reads the viewer's own local today live and moves as sessions are saved. Below 10 sessions, while the day's first answer is coming and when it cannot be read, nothing is drawn, not a zero: "Today: 1 session" reads as an empty room, and every new Tropos lives there first. It is not a live region, so a screen reader is not told of every session. Social only: Home stays calm (call 1).

### 14m. The measured rules (DS4, 7 November 2026)

- **Why.** The owner said Tropos looked "vibe coded blank" next to Strava, Hevy and Duolingo and asked for rules derived from the apps people come back to before any were written. Five passes on Mobbin measured screens with code: hierarchy and type (80 reference screens, 18 apps), colour (145, 21), layout (68, 17), imagery, rewards and first use (74, 16), and words (322 lines, 82 screens, 16 apps), each against Tropos's own frames of main captured on the emulator rig. The rules below carry the number to check on a screenshot; the evidence, cited screens and method are in `docs/design-rules-2026-11/`, and the words rules are in CODING_STANDARDS' house voice. DS4 in the plan file is the decision.
- **What it found.** Tropos was not short of colour (3.1% of an everyday screen against 2.4%) but its biggest colour was a button on 17 of 32 frames, where the apps' is the person's data (6 of 85). Its hierarchy was upside down: the "Today" title out-ranked the session, large titles sat on 78% of its screens against 13%, and chrome took 31% of the screen against 14%. Home had no hero picture, 7 of 12 lists had no picture per row, and all 30 badges shared one silhouette. The finish screen was 2.1% colour in about 9 blocks where a reward is about 13% in one object. The research also overturned a first round of mockups: a purple flood on Home (35% colour against the 8% ceiling), 76 px type on Home (against 48), and a flooded nine-block finish screen.
- **Hierarchy.** (1) Every main screen and every finish or reward screen has one hero: 30-60% of the first 852 pt, its top within the first 260 pt (63 of 80 reference screens). (2) The hero holds the largest text, at least 1.2x the next size; no large page title sits above a hero, which names the screen itself, with the date as a small kicker (DS4 call 2 for Home). (3) The next block is at most 0.8x the hero's height, 0.65x on Home (reference median 0.60; Tropos Home was 0.97). (4) A detail or reward hero leaves the card (in a card: 3 of 18 detail and 2 of 12 reward heroes); a Home hero is dressed differently from the cards under it.
- **Type.** (5) Home and detail heroes: a headline at 25-38 px or a figure at 40-48 px, nothing above 48 px on those screens (no reference Home exceeds about 50 pt). (6) The display register, 64-120 px, only on finish, new-best, streak and live screens (10 of 79 reference screens; 0 of 30 Home screens), one element, in the hero, Archivo's wide heavy cut, capitals. A finish's figure is 64 px on a standard phone and 54 on a 320 px one, at any length (§4, `.ds-display-finish`; owner, 21 November 2026). (7) At most six text sizes per screen (median 5). (8) A unit on a big figure is a caption or sits on its baseline at 0.4-0.7 of the figure's height, as Tropos already does.
- **Colour.** (9) An everyday screen carries at most 8% colour on dark and 15% on light (saturated pixels; 80 of 86 reference screens). (10) The biggest patch of colour is data: a ring, week segments, a route, a figure's lit muscles; never a button. (11) At most three hues per screen, one holding at least 60% of the colour (leading hue median 92%). (12) One meaning per colour, generic actions neutral (8 of 8 apps that give colours meanings); a domain action keeps its domain's colour on its icon and its tinted or text form (§14i), and the screen's one full-width filled button is neutral, Start workout included (owner, 7 November 2026). (13) A gradient stays within one hue (30° or less) and fades into its page or card (15 of 15 everyday reference gradients; Food's orange-into-purple hero wash was the only multi-hue one in 178 screens). (14) On dark, colour is strokes and figures on a near-neutral ground, with no light behind a hero (§14o); filled areas stay small (median 0.4% of a dark reference screen; 0 of 31 flood). (15) Each colour keeps its hue in both themes, and dark is never louder than light. (16) An empty metric is a full-size grey track; colour arrives with data.
- **Layout.** (17) Chrome (title, control rows, tab bar) takes at most 20% of a tab's main screen and 12% of a pushed one (reference median 14.4%; Tropos 31%). (18) At most one control row under the title, its track 32-40 pt with the 44 pt hit area from padding. (19) The tab bar sits on the home indicator, its bottom chrome within 90 pt of the screen edge (reference about 82; Tropos 106). (20) One card radius, 16 pt; 10-12 inside a card; 8-12 pt between cards in a group and about 32 between sections. (21) One filled button per screen, about 45 pt tall (63 of 65). (22) List rows 56-64 pt, taller only with a thumbnail or a big number. (23) A screen about one session or place opens on a full-bleed band 25-75% tall: a run's map, a Space's photo, the finish screen (19 of 65 reference screens; Tropos had none).
- **Imagery and badges.** (24) Home, a session's detail and the finish screen each carry one picture of at least 10% of the first screen (9 of 15 reference home screens; 9 of 9 detail screens). (25) Every row that stands for a session, a person or an award has its own picture, 36-80 pt. (26) At least 80% of the imagery is the person's own (data, routes, photos) or Tropos's own art (the rendered form figures, the body map, badges, medals); no stock photography anywhere. **Since Soc16 (owner, 10 November 2026)** that reads: photographs only for places and communities, a race's real place and a Space's cover (Runna's race pages, Strava's clubs); a challenge's picture is its own medal (`ChallengeMedalBand`, as Strava's, Nike Run Club's and Garmin's challenges are badge art); never a photograph on Home, Train, Food, History or Profile beyond the person's own. **Owner, 13 November 2026**, choosing between prototypes: Train's race card opens on its race's place, a band of the race's Space cover across its top with the race's name on it (`RaceCockpitCard`), when the goal is bound to a race; and Settings → Run plan draws the running goal and the distance as photograph cards (`PhotoChoiceCards`, `src/assets/plan/`), people included, as Runna's plan setup does. The owner preferred the band to a photograph fading in at the card's right, though the band competes more with the hero above it, and photograph cards to cards of Tropos's drawn runners. These are the only photographs on Train or in Settings; a race with no cover keeps the plain card. **Owner, 30 November 2026 (DS12)**: setup's sport (its first question: Running first, Strength first or Run + strength), its goal, and Lift plan's Training focus are photograph cards too (`PhotoChoiceCards`, `GOAL_PHOTOS` and `ACTIVITY_PHOTOS` in `src/lib/planPhotos.ts`), each an Unsplash+ photograph of someone doing that training, where DS3 drew the goals and Lift plan had a glyph; the kit, experience and the runner's level stay drawn. A chosen goal card is the lifting colour in setup (the running colour for Support my running) and neutral in Lift plan (DS10 call 1). Each photograph is chosen by looking at it at the card's size: one or two people, large in the band, the face or the whole body in it, no logos. (27) A badge collection has at least three silhouettes (reference median 4); a badge for a count or a distance carries its number in the art (72% of 103); a locked badge is the same art greyed with its progress, as Tropos already draws it. All 30 badges are redrawn this way (DS4 call 4) in four families (lifting, running, food and water, consistency), through the Gemini pipeline that made them. Owner, 8 Nov 2026: the badges stay as the current hexagon set (sampled three silhouettes with the number in the art, and with the emblem plus a ribbon; the owner kept the originals). (28) Tab icons are drawn at 20-24 pt.
- **Rewards.** (29) A full-screen reward is for a first, a new best, a streak milestone and a finished plan (firsts in 6 apps, streaks in 7); a routine session gets a calm summary with its picture (DS4 call 3). (30) A reward screen holds one object about half the screen's width in its top 40%, one display figure, at most one sentence, one main button and at most six blocks. (31) Its colour is the achievement's own, on the object over the plain page, about 5-15% of the screen (reference median 13%). (32) Confetti only for a first, a new best and a finished plan.
- **First use.** (33) Day 1 leads with the first action (7 of 8 reference home screens); a metric at zero is drawn full size at zero (15 of 18); the hero keeps at least 75% of its size; the icon-only "nothing yet" block stays for no results and errors.
- **Mockups.** `docs/visual-audit/ds4-2026-11-07/` holds the current frames and mockups that pass these numbers, each with its measured colour share, hero share and largest text.
- **Order of work.** Home's hero in its four states (lift, run, rest, first day), the week strip folded into it; the lift and run finish screens and the share card; Food; the profile, the streak and the badges; the plan on Train; a reading under every History chart. One PR each, with before and after captures (§0 rule 13).
- **Home's hero on a day with no session (owner, 28 November 2026; DS4 STATUS).** A free day showed "Free run" over a running figure taking most of the first screen, with "0 km this week" under it, and a rest day the walker at the same size: a picture about nothing that could be done. On a day with no session planned (a rest day, the free runner's rest day, or a run day whose run the plan has not written) the hero leads with the week: the day's name steps down to a label in its sport's colour, the sessions done of those planned are its figure (`text-display`, 48 px, the "of" a caption between them), "sessions this week" under them, then the next session and its day ("Pull A tomorrow", "Lower A on Monday"). The day's picture stands beside them at 176 px, where it was 280, on its floor, and goes under 14em of hero (large text). The free run keeps its distance line and Start run, and the rest day its suggestion and See tomorrow. The week card under the hero then drops the line that said the count and the next session, and keeps its segments and summary. While the week's sessions are read the count's place is held, never a zero. On these days rule 24's picture is under a tenth of the first screen, by the owner's call; a day with a session (a lift, a planned run, a new person's first workout) keeps its hero, and so does a new person's first meal. The words are `heroWeek` and `heroLeadsWithWeek` (`homeHero.ts`); which card a day gets is still `todaySession`'s.

### 14n. Habit loops, setup, logging and selling (DS5, 10 November 2026)

- **Why.** The owner asked what makes the apps people come back to easy, fun and hard to put down, and for the answer to be added to these rules. DS4 measured how a screen looks. This pass counted what a flow does: 168 preview screens from 51 apps over 16 Mobbin searches, each read by eye, against Tropos's code on main. The counts, their small samples and their limits are in `docs/design-rules-2026-11/rules-engagement.md`. Nothing here was measured in pixels, so nothing here overrides a number in §14m.
- **What it found.** Tropos already has the mechanics: of the eleven rules it meets nine, partly meets two and breaks none. What brings people back is a count they can see, forgiveness when it breaks, a next thing that is always named, a log that takes one tap and a reminder they agreed to in words they had read. The gap to the reference apps is how quietly Tropos draws these, which is §14m's work. So most of these rules are floors Tropos already stands on, written down so a later change cannot lower one.
- **The streak.** (45) The streak's own screen shows its days, as a week row or a month, beside the count (10 of 15). (46) The count stands against something: your best, or the next tier and how far off it is (8 of 15). Tropos shows neither on the sheet; add both with the streak's DS4 redesign. (47) A missed day is absorbed, or answered with a next step; it is never blamed, and protection is never sold (5 of 5 comeback screens; Streak1 holds).
- **Asking.** (48) A permission is asked with its reason; a notification ask also shows the notification in its real words and at its real time; saying no is one plain tap (reason first on 10 of 10; shown on 6 of 11; plain decline on 8 of 10).
- **Setup.** (49) One thing a screen, the reason under the question, progress shown, and no more than eight steps (reference flows run 12 to 34 screens). **Owner, 30 November 2026 (DS12 call 2):** the sport is now setup's first screen, on its own, so a plan with both sports takes nine steps; one thing a screen wins over the eighth. (50) Setup ends on your plan in your own numbers, changeable there, behind one button (10 of 10). **Owner, 30 November 2026 (DS12 call 3):** that screen opens on the plan revealed: a race plan's heading counts down to its race over its season (Your plan's chart), every other plan's is its first week, and under it the week, the first session and the lifting (where the main lifts start and how they climb, in the rules sheet's words; never a weight promised for a later week), then the answers folded under them.
- **Logging.** (51) A set row arrives filled in; one tap on the row logs it and the row changes at once (6 of 6). (52) Adding food opens on what you ate before; a row adds in one tap and carries its calories (7 of 8; 7 of 8; 6 of 8).
- **The week.** (53) Seven days in a row with done against planned (7 of 9 draw the days; 5 of 9 set a target).
- **Selling.** (54) A paywall states the price and the period beside its button, says how to cancel and can be left; a trial names the day it charges and the reminder before it (9, 8 and 10 of 10).
- **Never.** (55) No paid or earned-currency streak protection, no countdown or "streak lost" interruption, no second prompt that argues with a no, no multiplier without a source the person can open, no drawn copy of a system dialog, no struck-through price, no setup question that serves the business and not the plan, no marketing opt-in that arrives ticked, and no limit on how much someone may train or log. Each was seen in the sample.
- **Not reopened.** All five training apps with a streak count it in weeks; the nine that count days are habit, language, food and wearable apps. Tropos counts days and keeps them alive on a weekly cadence (Streak1). The evidence is recorded for whoever reopens Streak1, and that is an owner call.

### 14o. Lit edges, glass on what floats, heroes on the flat page (DS6, 10 November 2026; owner, 23 November 2026)

- **Why.** The owner asked why Tropos lacks the definition an app like Opal has, and whether glass and neon need to stay banned. Pixel samples from his screen recordings of both apps the same day answered it: a dark Tropos card was `#17171B` on a `#0E0E11` page with no edge, 1.06:1 against the page; Opal's card fill is about the same against its page (1.11:1) but carries a 2 px lit rim at 1.7:1. Most of that definition is neither glass nor neon. He was shown Home three ways and chose the fuller one (lock row DS6 in the plan file).
- **Lit edges on every dark surface.** A card, a compact tile, a chip and a pill button take a hairline of light along the top and a faint outline all round. They come from the shadow tokens (`--ds-shadow-card` and its hover step), so `card-shadow` stays the one place a card's elevation is set and no component writes its own edge. On a dark page the edge is light, not shadow: a black shadow cannot show there. A fill may fall from a slightly lighter top to the surface colour, inside one neutral. The light theme keeps its shadows.
- **Secondary cards drop the lit top edge on dark (owner, 28 November 2026).** This reopens the bullet above for secondary surfaces only, under §14s rule 1: a flat card (`surface-flat`, `tone="flat"`) keeps its stepped surface on dark and loses the hairline of light along its top, so the screen's hero, which keeps it, stands out on dark as it does on light. The step alone measures 1.08:1 against the page, the state this section's measurement called no edge at all, so a flat card keeps a plain hairline round it at border/40 (1.16:1 at the rim), with no light. One token, `--ds-shadow-flat`; chips, tiles and pill buttons keep their edge. Undone on 29 November 2026 (owner): every card takes the lit edge again, the hero and the rest alike (§14s).
- **Tracks are cut in.** A track that holds progress (the week's segments, a ring's groove, a slider's rail) is darker than its surface, with an inner shadow above and a hairline of light below, so what fills it sits in something.
- **Where each is set.** `card-shadow` is a card's edge. `chip-edge` is a chip's or a pill's: the muted and tinted `Button` and `IconButton` variants carry it, and so does the streak chip. `track-cut` is a track's, fill and cut together (`--track`, `--ds-shadow-track`), and a ring asks for its groove with `ProgressRing`'s `cut`. The two utilities draw through Tailwind's shadow variable, so a focus ring or a selection ring on the same element is drawn with the edge and not in its place; their tokens are a transparent shadow in the light theme, never `none`, which would void that list. A card that has `card-shadow` carries no border in the dark theme: the two stack into a doubled edge. A card or tile drawn by hand takes the same edge (18 November 2026): `dark:card-shadow` on a card whose light look is its own, with `dark:border-transparent` where it has a border, and `chip-edge` on a tile, which the `muted` card tone now carries too. `litEdges.test.ts` holds every one, with its few exceptions named. Two orderings to know beside the edge: `card-shadow` writes `box-shadow` itself, so a plain `ring-2` on the same element is lost on dark (a `focus-visible:` ring still shows), and `dark:border-transparent` outranks `border-primary`, so a border that carries meaning (a selection, a tier) goes in a branch of its own without it.
- **A track on the page is not cut.** On a card the cut track measures 1.11:1 against it, as the lighter one did (1.12:1), and a lifting fill rises from 4.1:1 to 5.1:1 against its track. The page is already near black: a cut track there measures about 1.03:1 and all but goes, so a track that sits on the page (setup's progress, Food's week bars) keeps its lighter fill. The calorie ring keeps its plain grey groove (DS3's quiet-ring call): on Food it sits on the page, not a card.
- **Glass on what floats, and only there.** A surface that sits over scrolling content and moves or can be dismissed may be frosted: the tab bar (so since 8 September 2026), header chips over a hero, a sheet and its handle, a toast, and the workout's docked rest and new-best cards. It is a static backdrop blur with a translucent fill and a lit rim. A card that holds the person's numbers in the page's flow is never glass. Every frosted surface keeps opaque labels, a solid fallback under Reduce Transparency and where backdrop blur is unsupported, and the §10 contrast floors measured over the busiest content that can pass behind it. The blur is never animated (§14h).
- **Glass, as built (step 3, 18 November 2026).** The tab bar's rim is the card's lit edge at the bar's size: on dark a faint outline at 8% and a hairline of light at 14% along the top, 1.55:1 against the page in a capture where it measured 1.37:1 (1.60:1 and 1.39:1 computed over the solid fill). Behind the bar the page's own colour rises from nothing at the bar's top edge to solid at its bottom edge, and stays solid to the screen's foot, so nothing scrolled past reads in the gap and the safe area below it; a plain gradient, since a second full-width blur would double the cost. Four WebKit facts hold every frosted surface. Write `-webkit-backdrop-filter` beside `backdrop-filter`: the app runs from iOS 15.4 and the unprefixed name arrived in Safari 18. Write the blur as a literal: `-webkit-backdrop-filter` ignores a custom property (WebKit bug 289800). Give the fill enough strength to read with no blur at all: before Safari 18 a blur could fail to draw on an element added after the page loaded. And never fade, filter or mask an ancestor of a frosted surface: that makes it a backdrop root, and the blur no longer sees what is behind it. WebKit has no `prefers-reduced-transparency` (WebKit bug 175497), so on iPhone the phone's Reduce Transparency reaches the page as `data-reduced-transparency` on `<html>` (`src/lib/reducedTransparency.ts`, from `AccessibilityPrefsPlugin`). Each frosted surface writes its solid fallback under that attribute and under the media query alike: the tab bar and the status bar's scrim from step 3, each later surface in its own step.
- **Heroes stand on the flat page (owner, 23 November 2026, after designers said the app looked AI-generated).** A radial light behind a hero is a named tell of a generated app, so nothing is drawn behind a hero or a figure: Home's session, the finish screens, the rest day, sign-in's lifter, Food's wheel, a medal, a badge, a league tier and the share card's stage all stand on the page or the card as it is. The calorie ring keeps its arc and its colour and has no glow, even when the day's goals are met: "Goal hit" says so. A feed card's route and lift panels are the card's own surface, ruled off from the post under them, with no tint or gradient. Depth comes from type, contrast and the surface levels: the hero's headline or display figure, the drawing's own light and shadow, and the lit edges above. A drawn figure stands on a short floor shadow under its feet (`.figure-floor`, Home's hero and `FinishFigure` on every finish), so it sits on the page instead of floating; on a finish the figure is as wide as the screen allows, up to 22rem, so the space the light took is the drawing's. A reward is loud through its object, its figure, its coloured line, its rays and its confetti, never a light. The run screen's Resume is the coral fill with a neutral shadow, no glow. Kept: the live pulse's ring, which says sessions are happening now; the muscle map's glow on the muscles it counts; the seal's glint and its flash as it breaks; and the welcome photographs' dark fade, which holds the words' contrast. The Live Activity card's light (§14q) and the website's hero lights (`docs/website/design.md`) are outside the app and follow in their own passes. **STATUS 2026-12-26 (owner):** one exception, the body Progress opens with, while its muscles are lit (§14bb).
- **Still out.** Neon (a saturated outline or glow on chrome, text or buttons), a "nice blue", a two-hue or rainbow gradient, a coloured wash over a whole page, a light behind a hero or a figure, and glass on data.
- **Check on a phone.** Backdrop blur costs paint in a web view. Each frosted surface is checked on a phone while content scrolls behind it, and one that drops frames goes back to solid with its rim.
- **Toasts are glass; sheets stay solid (step 4, 18 November 2026).** A toast floats over the page with nothing between, so it is glass: the card's colour at 94% on light and 90% on dark over a static blur, so the grey line holds 4.5:1 with a margin (4.77:1 and 5.28:1; 6.78:1 on dark since the dark grey rose to 73% on 28 November 2026, §14b) over black and over white with no blur at all, and the lit edge on dark. A sheet sits under a 50% black overlay on a near-black page: measured, a blur at the 90% fill its words need moved no pixel by more than 3 levels in 255 on dark, and on light the grey line falls to 3.7:1 at 90%. So a sheet keeps its solid fill and takes what shows, the lit rim along its top on dark (`sheet-surface`) and a grab handle that can be seen (`sheet-handle`, the secondary grey at 45%).
- **Solid under Reduce Transparency, everywhere (21 November 2026).** A Tailwind `backdrop-blur` on a chip or a bar (a Space's hero chips and the directory's, the run map's chips and controls, a run's Back and Replay, the comment bar, the plan editors' sticky footers) carries `transparency-reduce:backdrop-blur-none` and a solid `transparency-reduce:bg-*` in the same class string. The variant (`src/index.css`) keys on the same attribute, so the setting reaches it on iPhone and in a browser alike. A scrim chip goes solid black, a page-coloured bar the page's colour, a map control the card's: taking the blur away alone would leave a 55% fill over a busy photo, which reads worse than the frosted one. A fill set inline (which a button variant's hover tint cannot grey on a pointer) needs the important form, `bg-black!`, to win over the style, and so does a fill on a button whose variant has a translucent hover tint, which outranks a variant at equal weight (Run summary's Back). `reducedTransparencyChips.test.ts` holds every class string to it, and refuses a blur set as a style prop.
- **Order of work.** The card and tile tokens; chips, pills and tracks; the tab bar's rim and a fade under it; sheets and toasts; the workout's docked cards. One PR each, with before and after captures (§0 rule 13). The captures are in `docs/visual-audit/ds6-2026-11-10/`; from the second step they are the real components, built with the app's stylesheet into a harness page, since the emulator rig cannot run where they were made.

### 14p. The signed-out screens (DS8, 11 November 2026)

- **Why.** The owner said the welcome and sign-in screens could be better and that the top apps' "got a lot of personality". Both were a centred frosted card: the app icon in a tile, the name in spaced capitals, a centred heading and, on the welcome, three grey rows. He was shown three welcome directions and a sign-in screen on a canvas and chose the third welcome and the sign-in, with a different drawing: "the deadlift looks weird showing just the back" (lock row DS8 in the plan file).
- **The welcome's picture is the product.** (Superseded on 12 November 2026 by the photographs below; `WelcomePreview` is gone.) `WelcomePreview` drew what the first questions lead to: an example week of lift and run days, today's session with its drawing, and a daily calorie target. It is one image to a screen reader, named as an example, and never the visitor's own numbers. It is sized from the column's width and not the text size, as a picture is, and on a short screen it gives up its lower edge before "Get started" leaves the first screen.
- **The forms open on a lifter who faces you.** `SignInFigure` stands to the right of the heading on sign-in (and on sign-up, until A6 moved it into setup): front on, never from behind. It is the overhead press, playing its rep through the hero's flipbook (`HeroMotion`) when the screen opens and then resting, and still under Reduce Motion. The heading runs under the bar and stops short of the body. Under 14rem of column the lifter gives way to the words. A different drawing is one constant in `authArt.ts`; it needs a flipbook.
- **The lockup.** `AuthLockup`: the mark at 26 px in brand purple beside "Tropos" in Archivo 800 at 23 px, title case, top left on all three screens. A logo, so a fixed size. **Owner, 30 November 2026: white on the photographs.** On the welcome's photographs, and on the website's header over the same photographs, the mark is white with the name and both carry a shadow that hugs the letters (`.welcome-lockup`, `website.css`). Brand purple is mid-dark, so on the pale walls behind three of the photographs it measured 1.0 to 1.4:1 and no shade light enough to keep the faces brought it to 3:1; white measures 3.3:1 or more against the pixels just around the letters on every photograph. Every welcome with a photograph among the reference apps carries its logo white. The mark stays purple everywhere it stands on a plain ground: sign-in, setup, Home, the share card. **The photographs are one set.** They fade into each other, so they share one muted grade, the colour in the clothes and never in a vivid background, and their top left holds the lockup (the rules, the measurements and the two replaced that day are in `src/assets/welcome/README.md`).
- **The lockup signs the share card (owner, 21 November 2026: "my logo is too small at the bottom").** Bottom left on every card, the mark 64 px tall in brand purple beside "Tropos" in white Archivo 800 at 56 px, about a quarter of the card's 1080 px (the median of the 9 of 12 reference cards that carry a wordmark), with the sharer's name and the date right-aligned across the same row, the name ending in an ellipsis before it moves the lockup. The same on every template and background: the template's colour is for the person's data. On a clear card the lockup and the words carry a dark keyline (text shadows and a stroke under the mark, which the rasteriser draws in every engine), and a photo card is darker under its foot, so over plain white the mark holds 3:1 and the words 4.5:1. The square card scales it with the rest of its type.
- **On the flat page.** No card, no glass and no light behind the picture (§14o): the content sits on the plain page, left-aligned, in a column a phone wide. The buttons are as they were: "Get started", "Create account" and "Sign in" are the brand's filled purple, as setup's Continue is, so the way in is one colour from the welcome to the plan. DS4's neutral main button (§14i) has not been taken to the signed-out and setup flow; that is one owner call for the whole flow, not a button at a time.
- **Signed out is dark.** `public/init.js` and sign-out both put a signed-out app in the dark theme, so these screens are reviewed in dark. They hold in light, should that change.
- **Measured from the screen, not a container.** The picture's unit and the lifter's giving way read `--auth-column` (the screen less the page's margins, up to the column's limit). Container query units arrived in iOS 16 and the app runs on 15.4.
- **Light to load.** The drawings are named by path (`authArt.ts`, held to the released cut-outs by `authArt.test.ts`), and `eagerGraph.test.ts` keeps Login from importing the exercise database or framer: these screens are fetched before anyone has signed in.
- **The launch's ground stays black (11 November 2026).** The owner was shown the launch opening on the icon's purple beside today's black and left the call to the agent. It stays black: six surfaces paint before the app's first frame, and `coldStartChrome.test.ts` holds them all to the dark canvas, because the native launch image can lift before the web layer has drawn and a second colour in that chain is a flash on a slow start. The brand's colour at launch is the mark itself. Reopen it only with a phone to check a cold start on. **STATUS 2026-12-24:** black in dark, the light page in light, now that a new account follows its phone (§14ap); the purple stays refused.
- **Captures.** `docs/visual-audit/welcome-2026-11-11/`: before and after at 393 and 320 px, and at 1.35x and 2x text.
- **The welcome stands on photographs (owner, 12 November 2026).** The owner asked for the welcome to carry "photos of the athletes or people in athletic wear", as Strava's does, and chose against Strava's, Nike's and Tonal's welcomes on Mobbin. `WelcomePhotos` fills the screen with five Unsplash+ photographs (`src/assets/welcome/`, its README and manifest) that fade from one to the next every 4.5 s: a woman sprinting, a man overhead squatting, three women running, a woman doing a pull-up, a man running. Running and lifting take turns, and a lift is chosen so the weight is up high, above the words, or it reads as a portrait. The words sit at the foot on their own dark ground, which starts 120 px above the headline and is drawn from the words, not the screen, so faces stay clear of them on a tall phone and a short one. The headline is `text-h2` there, smaller than a page title, so the words sit lower, as Strava's and Nike's do. "I have an account" became a quiet "Sign in" under Get started. The screen reads the same in either theme: its words take the stage's fixed light colours on the photographs. The first photograph loads with the screen and the rest once it has drawn; under Reduce Motion the first stays still and the rest are never fetched. This is the one place Soc16's "photographs for places and communities only" is opened, for people. Unsplash+ and not the free licence, because its photographs carry model releases. It is locked as DS9 in the plan file. The owner then compared the two lifts with lighter and darker alternatives and kept them (DS9 STATUS 2026-11-12).
- **The welcome opens whenever no one is signed in (owner, 15 November 2026; DS9 STATUS).** A phone that had had an account opened on Sign in, so the owner, signed out on his own phone, never met the photographs. Strava and Nike open on their welcome every time no one is signed in, with a quiet way in for an account, and Tropos does the same: "Sign in" under Get started. Sign-in keeps "Welcome back". A screen with a message to give opens where the message belongs, on sign-in: an account just deleted, an address just changed. `auth_screen_viewed` carries `returningDevice`, so the funnel's first rung is still a phone's first welcome.
- **The lifter's box has a size of its own (15 November 2026).** `.signin-figure` is 121 by 176 px, the flipbook's frame at that height, and the drawing fills it; `SignInFigure.test.tsx` holds the two together. On the TestFlight build the lifter drew nothing and its light showed as a sliver at the screen's right edge: the box took its width from the drawing, a box with an aspect ratio under `max-width: 100%`, and Safari's engine counts that as 0 px wide when a grid's `auto` column measures it, where Chromium counts 121 px. Every capture had been Chromium. Check a signed-out screen's layout in WebKit too.
- **Sign-up moves to the end of setup (A6, owner 22 November 2026).** Get started opens setup's first question, with no form before it, and setup ends on the review, then Save your plan, then the plan, then the trial offer, then Home. The sign-up screen with the lifter is gone: Save your plan is setup's own last screen, in setup's frame (its chapter bar, its Back to the review), with the same ways in in the same order as sign-in (Apple, then Google, then email, from one component, `AccountForm`) and the Terms line under all of them, "Create account" still the brand's purple, and "Already have an account? Sign in" switching the form in place. Sign-in keeps the lifter and "Welcome back", and its way for someone with no account is Get started. The trial offer (`TrialOffer.tsx`) is a paywall under §14n (54): the price and its period under its button, the day it charges and the last day to cancel, Restore and the legal links, and Not now, which goes Home, as every other way off it does; its button is the paywalls' neutral one. §14n (50) holds: setup still ends on the plan in the person's own numbers, behind one button, and Save your plan comes after it. Captures of each screen at 393 and 320 px, dark and light, are on its pull request.
- **troposfit.com is the welcome without its way in (App1 Q52, owner 15 November 2026).** The website no longer serves the app; its page (`src/website/Landing.tsx`) is the welcome's photographs, lockup and words, then Apple's own "Download on the App Store" badge where Get started stands in the app, with Privacy Policy, Terms of Service and Support under it and Apple's trademark line. The badge is Apple's file unchanged (the black US-UK badge from Apple's Marketing Resources), 48 px tall with its quarter-height clear space, and it is the page's one way on: no sign-up and no sign-in. An invite's link adds the welcome's invite note with the code to copy and the checkout's return a status line, each on an opaque `--stage-raised` card so its words never meet a photograph's mid-tones, and a Space's link one line above the headline. A shared post's page and the legal pages are the app's own. Captures: `docs/visual-audit/website-2026-11-15/`, before and after at 393 px and at desktop width, and the invite at 320 px with double text.

### 14q. Outside the app: Live Activities and widgets (Wid2, 12 November 2026)

- **Why.** The owner sent an article on designing a Dynamic Island from three options on a phone mockup, and chose design C, the picture leads, from three shown that way (a figure, a ring, our drawings). Wid1 decided what the widgets hold; Wid2 decides how they and the Live Activities look. The plan file's Wid2 row is the decision; this is how to draw to it.
- **The picture leads where it can be read.** The Lock Screen card and the expanded island open on the session's own drawing (the lead lift, or the runner) with a kicker in the sport's colour, one large figure and one line. A compact side is 37 pt tall, where a drawing cannot be read: it shows the sport's icon and the live figure, and the smallest size shows the live figure alone.
- **One pose at a time.** A Live Activity plays no clip and Apple caps an animation at two seconds. The drawing is one pose of Home's flipbook and takes the next as the card updates, slowly enough not to twitch; paused, it holds and dims.
- **One soft light, no glass.** The card is dark to its corners with one light of the session's colour behind the drawing (§14o). The island is black: iOS allows no other ground there.
- **Sizes are Apple's.** For a 393 pt screen: compact sides up to 52 x 37, minimal 37 to 45 wide, expanded and Lock Screen 371 x 84 to 160 with 14 pt margins; widgets 158 x 158 and 338 x 158; Lock Screen widgets 160 x 72, 72 x 72 and one line, in one tone with no drawing. An image larger than its card stops the card from showing at all.
- **One button at most, and none yet.** A tap opens the session. A button waits for a test on a phone of whether it can reach a workout with the app asleep.
- **Built so far.** The run's card (`runLiveActivity.ts`, `liveActivityArt.ts`), the lift's whole-workout card (`liftLiveActivity.ts`) and the three widgets (`ios/App/LiveActivities/`); see the STATUS lines below.
- **STATUS 2026-11-14 (Run26 call 1).** The rest's smallest view shows its countdown ("1:24"), centred, where it showed the dumbbell, and the compact and minimal figure is 12 pt on the run and the rest (`ISLAND_FIGURE_PT` in `liveActivities.ts`), where the compact side was 14. That is what shows when music shares the island: the minimal view on most iPhones, and on the iPhone 18 Pro each side of the compact view at a reduced width, where Apple asks it to fit a 28 pt circle ("Displaying live data with Live Activities"; HIG, Live Activities, "Limited width"). "12.4" and "1:24" need about 26 pt at 12 pt and about 30 at 14, so 14 was cut to "1…" (a Tropos estimate; the device rows in `docs/qa/pre-launch-backlog.md` confirm it). The Lock Screen card, which an iPhone without an island shows, sends the same layout as before, byte for byte.
- **STATUS 2026-11-15 (Wid1, Wid2 calls 1, 2, 4, 5 and 6).** The lift's card runs from the first set to the finish (`liftLiveActivity.ts`): the session's lead lift drawn mid-rep on a set, standing in a rest and set up once it is over (three poses of each of the 24 flipbooks), "SET 2 OF 4" with the set's weight and reps at 28 pt, the rest's countdown at the run's 34 pt, the day's name in the top corner, in one soft purple light. The island's compact and minimal views show the set's number ("2/4"), the countdown or "Go". A drawing done lying down stands in a box at most 120 pt wide (a Tropos heuristic, so "+12.5 kg × 10" keeps its room). The finish takes the card away at once, and Settings → Notifications → Lock Screen → Live Activities turns every card off. The plugin draws all of it, so the lift's card is started again at each change between a set and a rest; the soft light is the plugin's gradient, and the pose changes without a transition. The three widgets are our own SwiftUI: Today with the session's drawing at the right in its light (none on a rest day) and the week's segments on the medium size; Streak as the purple flame with the count on it; Today's food as the calories-left ring, with protein, water and "+ Glass" on the medium size; the Lock Screen ones in one tone with no drawing. Not seen on a phone yet: the backlog's widgets section holds the checks.

### 14r. Cards for what you act on, sections on the page (Cards1, 23 November 2026)

- **Why.** Designers told the owner the app looks generated, and one cause he agreed to fix was that everything was a card, often in equal grids, so nothing stood out. Progress had a two-by-two of identical cards with an icon top left, three identical icon tiles for the lifetime totals and a card round every list; Progress › Food had four identical stat cards. Hevy's monthly report and exercise summary, MacroFactor's food detail and Strava's activity detail put their sections straight on the page, with ruled rows and one lead figure a section (Mobbin). WHOOP keeps cards, and is told apart by its own type and ground, so dark cards are not the fault; cards round everything are.
- **A card is for a thing you act on.** One session, one meal, one offer, one tile that opens something, one group of settings. The whole card is the thing, and it is pressed or holds the controls for it.
- **A section you read sits on the page.** Its heading, then its rows on the page's own ground, ruled with the `border` hairline (`divide-y divide-border`), 56 to 64 pt each (§14m rule 22). A row that opens a page is the whole row's width, with the chevron at its end. Totals are one line of figures, each with its unit on the figure and a caption under it, not a tile each.
- **One lead figure a section.** Where a section has a figure that matters most (Progress › Food's calories a day), it leads at `text-4xl` Archivo with its line across the width, and the rest follow as rows. Four equal tiles say nothing is first.
- **No card holds only a heading and a sentence**, and no card sits inside another. An empty day is a row on the page with its picture (the Food diary's plate).
- **No chip behind an icon.** An icon on a row or a tile sits bare at the label's size (14 to 20 pt), in the colour the row already had; where the label says it alone, the icon goes. The tinted rounded square is gone from Settings rows, the notifications tray, Home's Water and Weight tiles and Food's water row.
- **What stays a card.** Progress's Performance card (the screen's hero until §14af), the range summary with its chart and controls, the muscles map (on Lifting alone since §14af), the two charts on Progress › Food, Home's week and food cards and its tiles, the Settings groups, and every card of a session, a meal or an offer.
- **Progress reads in sections (owner, 28 November 2026; the order and the number of them are §14af's now).** The overview had become a wall: Performance, Score details, the range pill, the range card, Trends, Muscles trained, Fitness and form and the load pattern one after another, at 16 pt apart. It now reads in the order a person asks: the Performance hero; "This period" (the range pill, the range's summary and its chart); "Trends" (ruled rows); "Muscles and form" (the muscles map, Fitness and form, the load pattern); then "Go deeper" and "Lifetime". Each is a heading on the page about 32 pt from the next (§14m rule 20), with its cards 12 pt apart under it; a card keeps its own small title, as Fitness and form's always had, and the muscles card's name moved inside it. "Muscles and form" hides when none of its cards has anything to draw. On dark the muscle map's untrained body is `#4E4E57` (2.2:1 on the card, where `#2A2A30` was 1.25:1 and the figure's head and arms went into the card), and the most-trained muscles take the lightest purple, so on both themes more sets stand further from the body. `History.overviewSections.test.tsx` and `muscleMapDark.test.tsx` hold both.
- **Built.** `AnalyticsGoDeeper` (ruled rows: name, its line, chevron), `AnalyticsTrends` and the Lifetime line on the overview; `FoodAverages` and `FoodDaysCard` on Progress › Food; `SettingsRow`, `NotificationsSheet`, `WaterCard`, `WeightTile`, `FoodWaterRow` and the empty diary row. Before and after captures are on the pull request.

### 14s. Athletic Hierarchy & Visual Restraint (2026-11-24)

Benchmarked against Runna, Hevy, and Strava:

1. **Hero-only bezel chrome.** Reserve elevated inset-bezel card chrome strictly for the single primary Hero Workout/Run card; render secondary metric groups on flat surface-stepped planes (`tone="flat"` / `surface-flat`) or separated by `1px` hairlines.
2. **Tabular numerals & single accent.** Lead with oversized tabular numerals (`font-variant-numeric: tabular-nums`) and one dominant athletic accent per screen; keep food/water semantic hues inside rings/charts rather than tinting full cards.
3. **Zero-clutter guidance.** Avoid placing floating coachmark tooltips over interactive inputs, headers, or toggles; prefer inline micro-signals (`RIR 2`, `Zone 2`) and optional tap-to-learn sheets.
4. **Unified desktop container.** Use one consistent desktop container width across standard tabs, Active Workout, and `/run`.
5. **Platform-neutral copy & gated upsells.** Keep web copy platform-neutral (`"saved on this device"` instead of `"saved on this phone"`) and gate Pro upsell banners behind one shared availability flag.

- **Rule 1, as built (flat sweep, 28 November 2026).** One raised card a screen, its hero; every other card is a flat plane. Flat is one token, `--ds-shadow-flat` through `surface-flat` (`tone="flat"` on `Card` and in `cardClasses()`): the card's step with a hairline drawn as an inset shadow and no lift, so a card that goes flat keeps its size to the pixel; on dark the hairline is at border/40 and there is no lit top edge, which only the hero keeps (owner, 28 November 2026; §14o). The heroes that stay raised: Train's next session (the Lift and Run tabs, and the plan page's next lift), the workout's set table for the exercise in hand, Progress's Performance card, the League page's standing, Together's race hero, a segment's best time, a shared post's route and a shared card. The workout's rest and new-best docks float over the page as glass (§14o) and keep the raised card under their frost. Home's session, Food's wheel and the finishes' figure and headline stand on the page with no card, and setup's screens raise none: each leads with its question. A card that holds only a heading and a sentence went onto the page (§14r), and the exercise page's three total tiles became one line of figures. `designSystemInvariants.test.ts` counts every raised card outside the named heroes (Card, `cardClasses()` and a hand-drawn `card-shadow`); the website keeps its own design doc. Before and after captures are on the pull requests. Since 5 December 2026 the workout's hero is the set in hand's two steppers, and only the new best and Undo float as glass; the rest is in the drawing's place (§14u).
- **Secondary cards are raised again (owner, 29 November 2026).** Watching the flat cards on his phone, the owner said: "the cards flattening I don't think was a good idea. I think they looked better before they got flattened." Rule 1 no longer holds for cards: every card is raised, the hero and the rest alike, with the soft lift on light and on dark the lit edge (light along the top, a faint outline all round, a contact and an ambient shadow; §14o). It is one token: `--ds-shadow-flat` is `var(--ds-shadow-card)` in both themes, so `surface-flat` and `tone="flat"` draw the raised card. They keep their names as the seam that decides how every card that is not a hero looks, so the call stays one line if it moves again. What the sweep did beyond the token stands: Home's session, Food's wheel and the finishes still stand on the page with no card, the frosted surfaces are as §14o has them, a card that held only a heading and a sentence stays on the page and the exercise page's totals stay one line of figures (§14r), and the Water tile keeps no tint of its own (rule 2). The caret over Home's day peek drops the hairline it took to match a flat card. `litEdges.test.ts` holds the token; `designSystemInvariants.test.ts` still names each screen's hero, and a card that is not one still asks for the secondary token.
- **Cards stand out more (owner, 29 November 2026, later the same day).** Raised again was not enough: the owner asked for cards that "stand out more" than before they were flattened. On dark the card is lighter, `#25252A` on the `#0E0E11` page, 1.26:1 where the DS3 card was 1.08:1, and its lit rim is clearer, light along the top at 14% and an outline at 8% (the tab bar's rim), 2.51:1 at the rim in a WebKit capture. The border rose with it (`#35353B`, the same step over the card as before), and the raised tile to `#28282E`, which stays lighter than the card but no further, since a segmented control's selected fill must hold 3:1 against it. On light the card's lift is half as strong again. The text colours hold their floors unchanged. What frosts (toasts and the workout's docks) and Home's streak chip keep the DS3 card through `--frost`, so the glass, its measured floors and Home's header do not move. `tokenContrast.test.ts` holds the step (1.25:1 to 1.35:1).

### 14t. One style, and the style can move (owner, 5 December 2026)

- **Why.** Watching another app's motion, haptics and 3D, the owner said
  the guide is there to keep the app's flow together, so that different
  kinds of design and style do not creep in on one another, but as written
  it was too strict and held development back.
- **The call.** The floors stay hard and the rest is the current style
  ("How this guide works", at the top). A change that would make the app
  better moves the style here in the same change, rather than being refused
  or squeezed under the old rule, and the owner sees it before it ships.
- **What it opens first.**
  - Haptics with a shape for each moment (`src/lib/hapticPatterns.ts`,
    played by `TroposHapticsPlugin.swift`).
  - A bigger, simpler workout screen.
  - The mark forming at launch.
  - Video and 3D as Tropos's own art, made with Flow, Colab and Blender
    beside the drawn figures and the photographs.

### 14u. The workout, one set in hand (owner, 5 December 2026)

- **Why.** The owner watched another lifting app run a session ("bigger,
  simpler, one big button, a 3-2-1, a finish that feels like a win") and
  asked for Tropos's workout to work that way, keeping everything the old
  screen could do. A mockup was shown to the owner first.
- **The screen, top to bottom.** The top bar: Close, the day's name over
  the session's clock, Finish once a working set is done. The exercises
  as one bar each (`ExerciseSegments`), filling set by set; a tap goes
  there. The exercise in hand: its drawing as large as the phone allows,
  "2 of 5 · Back", its name. Its sets as chips (`SetChips`): done ones
  tinted with a tick (a trophy for a new best) and a tap to correct, the
  set in hand filled, the rest grey, Add set last; done warm-ups fold into
  one chip. The set in hand: its type and its rest on one row, then weight
  and reps as two steppers (`LoadStepper`), the screen's largest figures
  and its one raised card, typed into or stepped a plate or a rep at a
  time, then last time's set as a tap to fill. Below the fold: the last
  note, the target, Show RPE, today's note, Up next and Add exercise.
- **One button.** The bar is one 64 pt neutral button that says what a
  tap does with its figures, "Log set 2 · 60 kg × 8", then Next exercise
  and Finish workout. Under it, the session so far: "7 of 18 sets ·
  2,340 kg lifted".
- **The rest takes the drawing's place.** A ring that empties, the time
  in the display figures, ±15 s and End rest, and the next set named only
  when it is on another exercise; the steppers under it stay, so the next
  set can be set up while resting, and Log set ends the rest.
- **The 3-2-1.** A session opened from Start counts in over the first
  exercise, a tick to feel each second and a knock at Go; a tap goes at
  once. A resumed draft never counts, and nothing waits on it.
- **What went.** The set table, its tick per row, its Previous column and
  its column headers (the last spaced capitals in the app, §4), the three
  figures under the title (the clock and the bar's line say them), the
  progress bar and the drawings strip.

### 14v. The design pass of 6 December 2026: one hand, and colour on the figure

- **Why.** The owner asked for the app's look, feel and motion to be
  improved, and for a designer's account of what works, what does not and
  what reads as machine-made. Every main screen was captured in both
  themes and scored against §14m; nearly every measured rule passed, so
  what was wrong was not on that list. It was sameness: one curve for
  everything, the same ringed icon and boxed thumbnail on every card, and
  colour drawn beside the person's numbers as a stripe, not on them.
- **One hand in the motion.** §8's three curves and two springs. Presses
  and arrivals start fast; nothing eases in; only rewards bounce.
- **The hero's line.** The line under a session's title (Home's hero,
  Train's session card) carries its mark as a small glyph in the words,
  in the sport's colour when the number went up. It was a ringed circle
  the size of a button, which read as something to tap. The session's
  small drawing beside it stands on the card with no tile behind it: a
  drawing is the app's own art (§0), and a grey box made it a thumbnail.
- **The recap's figures carry their own colour.** `StatRow` draws a
  figure that belongs to one job in that job's text colour (kg lifted,
  km run, food days, new bests) and one that counts across jobs
  (sessions, weight) in the foreground. The coloured rule down each
  row's left edge is gone: it gave the rows a second margin, and a
  stripe beside a number is the commonest mark of a generated layout.
- **Left for the owner to call, with frames to compare.** Each of these
  revises a dated call of the owner's, so none is built: the dark card's
  outline (29 November), the selected segment's inverted fill
  (2 December), and one tinted box for every notice (`Banner`).
- **Frames for a pass.** `npm run design:frames` shoots the main screens
  at 393 and 320 px in both themes into `screenshots/design-pass/<name>`
  (`TROPOS_DESIGN_PASS=<name>`), and `TROPOS_DESIGN_CSS=<file>` adds a
  trial stylesheet to every page, so a token can be tried on every screen
  before it is written into the app. `npm run design:first-run` walks the
  first run the same way, as a new account made on Save your plan: the
  welcome, sign-in, each of setup's questions, Save your plan, the trial
  offer, then Home and every tab with nothing in them yet.
- **The first run, walked as a new account.** The owner asked for the
  pass to start where a new person does. What the walk changed:
  - **The welcome's Get started is light on the photographs in both
    themes.** It takes the stage's colours by class. In light mode it was
    the theme's near-black fill on a dark photograph, the screen's one
    button the hardest thing on it to see: `.welcome-shell` re-declares
    `--primary`, and a Tailwind colour class, worked out once on the
    root, never hears a token re-declared lower down. A button on the
    stage is coloured by the stage's own classes.
  - **Save your plan keeps the review's photograph** behind its heading.
    The review shows the plan and the next screen asks for an account to
    keep it; as a bare form it showed nothing of what was being saved.
  - **A chosen plan is an outline on the card's ground** (`PlanPicker`):
    the primary border and a ring. Its fill was a tint of the primary,
    which in light mode is a grey, so the chosen plan read as the one
    switched off.
  - **A message about a field goes to the field.** Forgot password with
    no address typed says "Enter your email, then tap Forgot password"
    and puts the cursor in Email. It said "Enter your email above" on a
    line that stands above the field.
  - **A drawing does not stand alone on a row.** The session card's small
    drawing under a photograph rides beside the session's line. A run's
    card has no line, and its runner stood by itself on an empty row with
    nothing to show it opens the running form guide; it now says so,
    "Running form" and a chevron across the row, the drawing and the
    words one button. A drawing that opens nothing and has no line is
    left out.
  - **Home says a session once.** Under a hero that offers the first
    workout now, the line naming that same workout for tomorrow is left
    out. A count of one is "1 day".
- **Left for the owner from the first run.** The trial offer is all words
  where the Pro page shows the product moving, and at 320 px its last
  timeline row meets the footer (Biz1 call 3's screen); the health
  agreement's Not now sits mid-screen (Priv1's screen); Train's Run tab
  opens under the lift plan's bars for someone who runs free; sign-in
  holds two filled buttons.
- **STATUS 6 December 2026.** The owner called the first-run list and the
  selected segment the same day: §14w. The dark card's outline and the
  one tinted box for every notice are still his to call.

### 14w. The first run and the selected tab, called (owner, 6 December 2026)

- **Why.** §14v ended on things it would not build, because each revised
  a dated call of the owner's. Shown them with frames, the owner said: "I
  want all". Seven calls, each naming what it revises.
- **The selected segment is grey again.** `--segment-selected` is one
  grey, `#71717A`, under a white label in both themes. Revises 2 December
  2026, which made it the theme's ink, near-black in light and near-white
  in dark, because the grey had read as switched off. As ink it was a
  second filled pill beside a screen's one filled button (§14m rule 12):
  on Train, the Lift tab and Start workout were the same white pill. The
  label is 4.83:1 on the fill and the fill clears 3:1 against its track in
  both themes (`controlBoundaries.test.ts`). The exercise picker's chosen
  chip takes the same pair. (**STATUS 2026-12-25:** the picker's muscle chip
  is ink again, with a tick, §14ax. Every other chip and segment stays grey.)
- **Sign-in and Save your plan hold one filled button:** Continue with
  Apple, the first way in (A6's order stands). Google's and the email
  form's own button ("Sign in", "Create account") are outlined. Filled as
  well, Apple's and the form's stood at one weight and neither led.
  Revises §14p's filled "Create account" and "Sign in", and A6's
  "'Create account' still the brand's purple".
- **Setup says where you are once.** The chapter bar says it: five
  segments, the chapter in hand filling a step at a time. The header
  names the chapter and nothing more. The count beside the name
  ("Your aim · 1/5") and the line over the question ("1 of 2 in this
  chapter") are gone: with the bar they were three accounts of one place.
  A screen reader hears it on the bar, "About you, step 2 of 3". Revises
  §4's question role of 7 September 2026, whose five chapters stand.
- **The health agreement's Not now is at the foot,** under Back and
  I agree, where the agreement's own screen (`HealthConsentGate`) has it.
  It stood alone between the text and the buttons, tied to neither. The
  words and their version are Priv1 call 1's, unchanged.
- **Train's switch leads its header.** Lift and Run sit straight under
  the title, and the week's line and the plan's bars follow them and
  belong to the tab chosen (`PageShell`'s `controlsAbove`). The lift
  plan's bars are not drawn on Run (`planShapeBelongsOn`): someone who
  runs free opened Run under purple bars that were not theirs. Revises 29
  November 2026, which laid the strip in the header above the switch.
- **Progress before the first session draws the person's first week**
  (`ProgressDayOne`). Seven days as columns: a session is a bar in its
  sport's colour with its icon, an outline until it is done and at full
  strength on the day up next; a day with a lift and a run splits its
  column; a rest day is the bare track; Home's count sits under it. It is
  Home's week (`useFirstWeek`, `firstWeekPicture.ts`), so the two cannot
  plan one week two ways. Once this week's last session has gone it draws
  next week as Monday's rollover leaves it, and says "Next week". The
  bars rise from Monday on, 50 ms apart, and stand still under Reduce
  Motion. Revises 29 November 2026's three blank cards tilted back: a
  picture of nothing in particular, the same for everyone.
- **The trial offer shows the product.** A small tile of a meal photo
  being read (`ScanTile`: the photograph, a line passing down it, the
  figures it gives) stands beside the list of what Pro adds. One loop of
  7 s, transform and opacity only, still under Reduce Motion, and under
  16em of column it gives way to the words. The Pro page's phone-sized
  demo does not fit a screen that already filled 852 px. §14n (54) and
  Biz1 call 3 hold unchanged: the price and its period under the button,
  the day it charges and the last day to cancel, Restore, the legal
  links and Not now. At 320 px by 852 the Day 7 row starts in view and
  the rest is a scroll away; the button's own line says the charge at
  every size.
- **Frames.** Before and after of each, at 393 and 320 px in both
  themes, are on the pull request.

### 14x. Mid-session screens: bigger, and less on them (owner, 7 December 2026)

- **Why.** Of the workout screen the owner said "things are bigger and
  there's less on screens" (§14u), and on 7 December 2026 made it the
  rule for every screen used mid-session, not the workout alone. A person
  mid-set, mid-run or mid-interval reads the screen at arm's length,
  breathing hard, in a glance.
- **The rule.** A screen used during a session (the workout, a run under
  way, a circuit's timer) leads with the one figure the person is
  watching, as its largest text, at the display size: `ds-display-figure`
  (56 to 96 px by the screen's width, never the text size), or on the
  run's sheet its 68 px clock over two 46 px figures. One button leads,
  filled; the rest are outlined or secondary. Anything not needed this
  second goes under the fold, into a sheet, or off the screen.
- **As built.** The workout: its two steppers (`ds-display-stepper`) and,
  resting, the ring (`ds-display-ring`), one 64 pt button (§14u). A run:
  the clock at 68 px leads the sheet, the map behind it. A circuit: its
  clock is the full display figure. It was the old rest dock's compact
  44 to 52 px (`ds-display-rest`, gone with the dock in §14u), smaller
  than the workout's figures; Pause is its one filled button, Skip
  beside it secondary.
- **Held by** `src/styles/__tests__/midSessionScreens.test.ts`: the
  circuit's clock carries no class that sets the figure smaller, the
  workout's figures are display figures, the run's clock is at least
  64 px and its sheet's largest, and `.ds-display-figure` is never under
  56 px.

<!-- 2026-12-07: owner, "do all" to "should 'things are bigger and there's less on screens' become a rule for every mid-session screen (run, circuit)?" -->

### 14y. The trial offer opens on the plan (owner, 19 December 2026)

- **Why.** Shown eleven paywalls of the apps that sell best, the owner
  picked Calm's: the paywall at the end of setup opens on the plan the
  person has just built, so it reads as setup's last step and not a
  toll. Of four mockups (as it was, the plan first, a Free and Pro line
  about the calorie target, both) the owner called the plan first. With
  both, the plans fell below the first screen of a 393 by 852 phone.
- **As built.** `TrialPlanCard` takes the kicker's place: "Your plan is
  ready", what the week holds ("3 lifts and 1 run this week", or next
  week when this one has no session left), the week drawn as Progress
  draws it on day one (`DayOneWeek`, at half height, the same outlines
  and icons), and the first session named as Home names it ("Full Body A
  first, on Monday", `plannedSessionName`). The words are
  `trialPlanCard.ts`. The lead says the plan stays free, and the macros
  line is said of the plan: "More carbs on your training days, the same
  calories", which is what Pro's day shift does (`dayIntensity`).
- **States.** While the plan is read the card holds its place, the
  words held by placeholders and the seven days bare, so the heading and
  the price never move. A week with no session (a person who runs freely
  and does not lift) or a read that failed keeps the plain kicker and
  the general macros line. The card stands flat on the page; the heading
  stays the screen's hero.
- **Left out.** The mockup's "about 50 min": this screen reads no
  estimate of a session's length, and a number made up for it would be
  the kind of claim the offer must not make.

### 14z. The iPhone's own tab bar (owner, 19 December 2026)

- **Why.** Of the ranked list, the owner called "native frames" in three
  steps: the tab bar, then page headers, then sheets. The web's bar
  copied iOS 26's glass by hand (a spring-driven lens, refraction where
  Chromium can draw it), and on iPhone it was still a web page's bar: no
  long-press label at large text sizes, VoiceOver reading links rather
  than tabs, and a look that drifts from the system's as iOS moves. On
  iPhone the bar is now UIKit's `UITabBar`, so it is the system's glass
  on iOS 26 and later and the system's bar before.
- **As built.** `NativeTabBar` (page) drives `TroposTabBarPlugin.swift`
  (phone). The page keeps every decision: which tab is open
  (`activeTabForPath`, as before), when the bar shows (the web bar's own
  conditions: a pushed page, the keyboard, `/run` and `/upgrade` hide
  it), Social's dot and its spoken name, and what a tap does (a new tab
  opens and is timed, the open one goes back to its top and Social
  refreshes, `retapTab`). The bar sends taps back and its height above
  the home indicator, which becomes the tab bar's size on the page, so
  pages leave the room they left before. The icons are DS3's own, drawn
  into the asset catalog as templates by `scripts/ios/tab-icons.ts`
  (28 pt, so the glyph is near the system symbols' 20 pt); the open tab
  takes the label colour and its filled form, as the web's did. The dot
  is the label colour too, not the system red. No haptic on a tap: the
  system's tab bars have none.
- **Sheets and full-screen views.** The phone's bar sits above the whole
  page, so a sheet would have opened under it. The page keeps an empty
  block where the web's bar was, at the same height in the stacking
  order, and checks after each change to the page whether anything is
  topmost over it; while something is, the bar steps aside, as the web's
  bar sat under the sheet. A guide card stays above that block
  (`screenBand`).
- **Fallback.** The web, Android, a build without the plugin and a tab
  with no icon in the app keep the web's bar (`useNativeTabBar`); so do
  every Chromium capture and journey, so the rig cannot show the phone's
  bar. Its pictures come from the iOS Simulator (`ios-screens.yml`).
- **The Pro offer's demo.** The little phone on the Pro page, the trial
  offer and the Pro sheet (`ScanDemo`) draws the tab bar the person's
  app draws: the phone's on iPhone, the web's elsewhere
  (`useTabBarLook`, `DemoTabBar`, measured from build 35's
  screenshots). `/dev/ui`'s "Pro offer demo" shows both. The demo draws
  the Food page, the scanner and the tab bar by hand where it cannot
  use the app's own parts, so `scripts/paywall/demoLooks.test.ts` fails
  when a screen it draws changes how it looks (its classes, words or
  elements, not its logic): look at the demo beside the screen, change
  the demo where it no longer matches, then `npm run pin:pro-demo`.

### 14aa. Wide screens: the iPhone Duo (Duo track, 18 November, 9 and 21 December 2026)

- **Why.** Apple's foldable has an outer display of 466 × 678 pt and an inner one that opens to 951 × 669, wider than it is tall. Apple asks that an app keep its functions on both, "show an additional level of hierarchy on the larger inner display if it makes sense", and not make "extreme layout changes as people fold the device" (HIG, Designing for iPhone Duo). Since #3440 the app is built with the iOS 27.1 SDK, so it fills both displays rather than running letterboxed. `docs/ios/iphone-duo.md` has the sources and the Tropos decisions this section follows.
- **The side column.** The Duo keeps its status bar and Dynamic Island in a column at one side, on the outer display and on the inner one open on its side. `--safe-left` and `--safe-right` carry it (0 on every portrait iPhone). Layout's shell, the tab bar's frame, every full-screen layer (the workout and its finish, the run, its setup bar and lock screen, the rewards, the camera, the pickers), every route outside Layout (setup, the trial offer, sign-in, the circuit, the legal pages), a sheet at a phone's width, and the live run's chips, controls, credit and panel keep inside it; a map, a photograph or a panel's ground may run under it. `fullScreenSafeArea.test.ts` holds the list. On the inner display the larger side's inset goes on both sides, so two panes stay centred on the fold.
- **One variant, `split`.** A touch screen at least 800 pt wide: the inner display open on its side. The outer display, half of Split View (about 475) and the inner display standing up (669) keep one column, as Apple's split arrangement stacks when taller than wide; a desktop window keeps the phone layout. A tablet's browser at 800 or wider gets the two panes too, which suits it. Use the variant, never a width read in script.
- **Two panes, the gap on the fold.** A page's panes are `ui/TwoPanes` and its two `Pane`s, equal halves so the gap sits where the hinge is (the HIG's "even number of columns"). On a phone they add only the page's own rhythm, so it draws exactly the column it did, in the same order. The wrapper carries `data-two-panes`, and Layout's column widens only for a page holding one (`split:has-[[data-two-panes]]`). A page's placeholder takes the same panes, so the page arriving moves nothing across. Nothing drawn in a pane comes within 8 px of the fold.
- **Home is in two panes:** training (the hero, the week, a first week) in one; anything to answer, food, water, weight and the Pro offer in the other.
- **Everything else keeps its column, centred, for now.** The workout (§14u), the run (§14x), Food and Progress get their wide forms once each has been designed and shown to the owner (§14t); Train, Social, Settings and the detail pages after them, whose wide form is a list beside the item opened from it. Sheets keep a phone's width from 640 pt up. The tab bar stays at the foot (Tropos decision 6: a side rail would take its width from the outer display's phone layout, and be a second way round the app to learn). On iPhone it is UIKit's (§14z), pinned to the screen's sides and foot, and UIKit keeps its items inside the safe area, so the side column needs nothing from the page; the web's bar (the web, Android, every capture) pads its frame by `--safe-left` and `--safe-right`.
- **A fold must lose nothing.** It is a resize of the same page, so a wide layout changes classes, never which components are mounted: a weight half typed keeps its field and its focus, and a run's clock keeps running. `iphoneDuo.capture.spec.ts` checks it.
- **Pictures.** A change to a wide layout shows the outer display (466 × 678) and the inner one open (951 × 669) beside the usual 393 and 320, from the capture rig with touch on (`e2e/helpers/screenSize.ts`, sizes in `src/test/iphoneDuo.ts`). Chromium reports no side inset, so `iphoneDuo.capture.spec.ts` also draws Home with a stand-in column (62 pt on the outer display's right, 84 on both sides of the inner) and checks nothing to tap sits under it. The phones' frames must not move.

### 14ab. The workout's foot, and one ring on a field (owner's screenshots, 22 December 2026)

- **The rest is a row, not a card.** It floated over the set table as glass, two rows and 115 px tall with half of the second one empty, covered a whole set and left a strip of cut-off list between it and the Log button. It is one row now (the ring and the time left, −15 s, +15 s, End rest), solid, on the same ground as the Log bar and joined to it, so the foot of the screen reads as one thing. This replaces §14o's docked cards and their glass, which nothing else used.
- **The next set is said once.** The Log button under the rest says "Log set 2 · 15 kg × 10", so the rest no longer repeats it. When the rest leads to another exercise, the button cannot say so, and a line with that exercise's drawing, name and load stands over the row.
- **A bar pinned to the foot is solid.** The bars under a finished lift, a finished run and the weekly review were the page's colour at 95% over a blur, and the outlined Share let the words behind it through. They are the page's colour, whole.
- **The home indicator's room is the room under a button.** A bar adds its own padding only where the phone has no home indicator, not on top of it.
- **A pinned layer covers the screen.** Inside a page's `space-y` stack it took the stack's 16 px margin out of its own height. index.css takes the margin off every `fixed` layer set to an edge.
- **One ring on a focused field.** Food's search box drew the white focus ring round its own orange one. It has the orange one alone, 2 px, in the step that holds AA as text.
- **A food in Log again** is its drawing from the diary, its name, its portion and calories on one line, and Log at the end of the row. It was three lines of words with Log in the middle of the second.
- **Three columns start and end together.** When one macro's figure is long enough to wrap, the names stay on one line across the row and the bars stay on another.

### 14ac. Home's session is a photograph (owner, 22 December 2026)

- **Why.** People who tried the app called it "a bit boring" and "a series of dashboards". Set beside Strava, Runna and Nike Run Club, Home was the screen with no people in it. The owner saw it with photographs before anything was built, turned down a first set (muted, mostly runners' backs), and chose this one. On the rules it changes: "I don't care if we have to change our design rules".
- **What it is.** Today's kind of session, from the top of the screen down behind the status bar and the header, about 65% of a phone's height. On its dark lower half: the facts, the session's name in Archivo italic (58 px for "Pull A", less for a longer name), one line against last time, and Start. `src/assets/home/README.md` says what may be in the picture.
- **It replaces** the drawn figure, its floor and its flipbook on Home (§14m rule 24's "our own art" there), §14v's hero, and the colour bleed behind Home. Train, the finish screen and the widgets keep the drawings: they show which muscles work, which a photograph cannot.
- **A day with no session no longer leads with the week's count** (owner's call of 28 November 2026, changed here): a rest day and a free run are photographs like every other day, and the count and the next session are in the week's card right under them, as on every other day.
- **Readable on any of them.** Two shades, one under the header and one as tall as the words, hold 4.5:1 (3:1 for the title) over the brightest spot of each photograph. `homePhotos.test.ts` reads the shades from the stylesheet and measures every file, so a new photograph that breaks this fails there.
- **Dark in both themes.** The words on it are the dark theme's, and the phone's clock is white while the photograph is under it (`data-cover`, `systemChrome.ts`). In light it is a dark picture on a light page with rounded lower corners; in dark it fades into the page.
- **From 768 px it is a card** in its column, and the header is the page's again.

### 14ad. Train's day is Home's photograph (owner, 22 December 2026)

- **Why.** With Home's photograph live (§14ac), the next tap led to a white card with a small drawing: the same session, looking like another app's. The owner: "Yeah, do it", to Train getting the same photo look. This replaces §14ac's "Train … keep the drawings" for the day's card; the finish screen and the widgets still do.
- **What it is.** The day's photograph as a card under the week, 46% of a phone's height (a lift's is 32% since 25 December, §14ay): the status and the dose, the name in Archivo italic, one line, and Home's button. `homePhotos.ts` chooses the picture for both pages, so a session looks the same on each. It covers a lift, a planned run, a free run, a rest day, a skipped or finished day, and a lift's own page.
- **A card, not the top of the screen.** Train's title, its week and the plan button come first, because the week is how a day is chosen. The photograph changes with the day tapped.
- **The muscles stay in the exercise rows.** The large lifter that opened the muscle guide went from the card; each exercise's own drawing opens its guide. The runner's guide has words of its own under the run ("Running form").
- **One photograph and one filled Start a screen.** The second session of a double day, a free run under a lift, and the plan page's next lift are the small card: its sport's wash, its drawing, a quieter button.
- **A day nothing was planned on says what was done.** The week ticked a Monday with a saved run while the card under it said "Rest day". It now names the run or the workout, with its time and a way to open it.
- **The date is not on the card.** The week above says which day is open. Only a day with no session is named by its date.
- **Gone with it:** the page's colour wash behind the title, and the card's cover-photo form, which no page used.
- **Large text.** The room at the card's top is the options button's, so words never run under it, and the card grows with them. A day's circle in the week is a seventh of the row at most: at twice the text size on a 320 pt phone the circles ran into each other.

### 14ae. A finished run opens on its flight (owner, 22 December 2026)

- **Why.** The same words, "a bit boring" and "a series of dashboards", about the moment that should be the best of the week. A finished run opened on a page of figures, and the flyover, the one picture of the run itself, sat behind a button.
- **What it is.** The camera flies the route over a dusk city while the distance counts up, then pulls back over the whole of it, with Share video and Save run. It lasts 6.5 to 10.5 seconds by distance, and the pull-back; Skip is there from the first moment. The owner approved it as a mockup.
- **When.** Straight after an outdoor GPS run of 1 km or more, once per run, with the app on screen and a signal, and the map ready within 4 seconds. Anything else, and Reduce Motion, opens on the finish screen as before (`finishFlight.ts`). There is no switch in Settings: Skip and Reduce Motion are the ways out.
- **Its own colours, in both themes.** Indigo ground, plum water, buildings warmer as they get taller, and the run from coral to amber (`flyoverStyle.ts`). The place is quiet and the run is the light in it. Everything over it is the dark theme's, and the phone's clock is white (`data-stage`).
- **The city or the hills, never both.** MapLibre lays the line on the hills but under the buildings, which then hide it. A route with 120 m between its lowest and highest points opens on the hills; the player's hills button swaps the two.
- **The count is the run's.** It ends on the distance the finish screen says, even where the route was cut short to hide a home.
- **No record is claimed on it.** Bests and medals are decided when the run is saved, so they stay on the finish screen, one tap later.
- **The video is the same flight,** at 720 × 1280 with the same figure and colours, made on the phone.
- **STATUS 2026-12-24:** "The city or the hills, never both", the single dusk look, 6.5 to 10.5 seconds and 720 × 1280 are replaced by 14aw.

### 14af. The workout is one product: one face, one button shape, one box (owner, 23 December 2026)

- **Why.** The owner, on the workout screen: "It looks like we've joined 4 different apps all together into one screen", "so many different bars that … have weird different shapes and different size fonts", and of the rest timer's slanted figure, "that … font that doesn't really fit anywhere else apart from the finishing screens and some of the running screens". Measured on a 393 px phone during a rest: 38 boxes with an edge or a fill, 5 corner shapes, 6 text sizes, 2 faces, and the first set 338 px down.
- **Where the slanted figure came from.** §14m rule 6 gave finish screens and share cards a poster face. DS4 then used it for every live clock, so it reached the rest row, the holds, the circuit and the run, where it sat beside Barlow buttons.
- **One face.** Every clock, count and finish figure is Barlow 700, upright, at the size it had. Archivo stays where the words are on a picture: Home's and Train's session name, share cards, medals (§3). This replaces rule 6's face, not its sizes.
- **The top is three rows, not five.** The name with its controls; one line of small text for time, sets and weight lifted (it was three figures with a word under each); the exercises. The progress line under the header is gone: each exercise's tile carries a bar filled by its sets, and the bars read together are the session's progress.
- **What to do is said once,** beside the exercise's drawing: its name, "3 × 8 · 80 kg", and how hard to go. The name was in the rail and again under it, "Warm-up 1 of 3" repeated the table's own rows, and the target sat under the table. The drawing opens the form guide.
- **One box.** Only the set in hand has boxed fields; the other rows are plain figures, with no lines between them. Tapping a figure still edits it.
- **One button shape.** Add set, Rest and Effort are three equal buttons at the table's foot, and −15 s, +15 s, End rest and Undo are the same button. End rest and Show effort were bare words, and the rest length was a chip by the name.
- **The rest runs out along the top edge of its bar,** a line instead of a ring beside the time, green when it is over.
- **After, measured the same way:** 24 boxes, one face, 5 text sizes, the first set 296 px down.
- **Seconds are spaced** ("45 s", "3 × 30 s"), as every other unit is.

### 14ag. The run is the same product as the workout (owner, 23 December 2026)

- **Why.** The owner's words for the workout (§14af) were "same with some of running". On a 393 px phone the live run had two boxed tiles, a boxed strip of three small figures, a pill over the Pause button, three round buttons in two sizes with a word under each, and a big empty space, in a panel that covered 91% of the map. The runner's own dot was behind it.
- **What other apps do** (Mobbin, December 2026). Runna: the step and one segmented line at the top, six plain figures in two rows of three, the map in view, one wide Pause. adidas Running: one very large time, three equal figures, one wide button. Strava: the map fills the screen under one card of three plain figures and one wide Pause. None of them boxes a figure.
- **One block of figures.** The time (or whichever figure the runner taps) at 24% of the screen's width, then two rows of three at one size with a word under each, no boxes: distance, pace now, average, the last whole kilometre, climb, calories; the heart rate takes the last kilometre's place when there is one. The words are 14 px, up from 12.
- **The buttons are the workout's.** Lock, Lap and Finish are three equal buttons; Pause runs the width of the screen under them, white, and becomes Resume in the same place, coral. Finish fills from its left edge as it is held. "Stop" on the paused screen and "End run?" in its question are both Finish now, so one action has one name.
- **The panel is as tall as what it holds,** and the map has the rest: 43% of the screen on a new run, from 9%. The camera keeps the runner in the middle of the part still showing. On a small phone the figures scroll and the buttons do not.
- **The dark map can be read.** As served, a street is 1.1:1 on its ground. `dressBasemap` lifts streets and names, makes water blue and parks green, on every dark map. The map's own buttons are dark in both themes, as the run is; they were white in the light theme.
- **The pace bar has one colour.** It was amber, orange and blue (DS10 call 2). It is a grey line with the target's range on it, coral while the runner is inside it, and the words say "18 s slow". That keeps call 2's reasons (nothing rests on telling two colours apart, coral never means slow) without three colours the rest of the run does not use.
- **Intervals** open the panel: the steps, then what to do now and what is left of it at the figures' size, in sentence case. It was a box above the buttons.
- **The locked screen and the treadmill** take the same time, figures and buttons.

### 14ah. Progress opens with one story (owner asked, 23 December 2026)

- **Why.** The owner called Progress the most "series of dashboards" screen in the app. It opened on a verdict about seven days and then six sections of charts, so "am I getting anywhere?" was left to the reader. Oura and Apple Health open on a sentence and draw the one chart that proves it; Bevel gives each lift a line with what it was and what it is (Mobbin).
- **What it is.** One sentence about the person at `text-hero`, one line saying what it is counted from, one picture made of their own sessions, and up to three rows, each showing the two things being compared and opening the lift or the run. The word that carries the claim takes its sport's colour. It stands on the flat page.
- **It is worked out, never written.** `progressStory.ts` compares the last four weeks with the four before, and takes the first claim the sessions support: time away, a return, the first two weeks, stronger and faster, stronger, a running best or a quicker easy pace, strength kept while losing weight, one lift up, every week trained, more sessions, strength held, a quieter month, a tougher one, a steady one.
- **What it will not say.** A lift is up only with two sessions on each side and a bar at least as heavy. Easy runs are faster only if the heart rate, where it was measured, did not rise. "Yet" and "longest" wait for every run to be read. A month that went down says so and shows the lifts that did. Nothing sets the person beside anyone else.
- **It does not follow the range pill.** Choosing "1W" would otherwise change what the page says about someone.
- **Under it, fewer things.** Performance, smaller, with Fitness and form folded beside "Score details"; the range and its card; Go deeper; then the training calendar and the lifetime totals as the long view. Trends went: its four figures opened the same four pages as Go deeper, so each page is one row now, with its figure and its line. The small muscles card went for the same reason: Lifting keeps the full one, and its row says "9 of 13 muscles on target". **STATUS 2026-12-26 (owner):** the four rows stand right under the picture, with no heading, and each waits for its own data (§14bb).
- **Day one keeps its picture** (§14w): with nothing saved there is no story, and the person's own first week is the picture. Only the Go deeper rows under it change, to the two-line form.

### 14ai. Guided runs: the coach talks you through (owner, 23 December 2026)

- **Why.** The owner asked for the coach to talk a person through "a whole run, not just the splits", as an answer to people finding the app "a bit boring".
- **It is a voice, not a run type.** Trim1 call 8 took three fixed guided workouts out of the setup because the plan already makes sessions with steps. These have no steps: the run is an easy or a free one, and is recorded, judged and saved as that.
- **Where it is chosen.** One row, "Guided run", in the card the shoes are in, on Start a run and in the full setup. On Start a run that card was the shoes' alone, so the screen has no more boxes than before. Off unless picked; the sheet names who talks, each run's length and what it is for. Picking one sets the run's type and length; picking another type, or turning voice cues off, ends it.
- **On the run,** its name stands over the big figure, as plain text, and over the time on a treadmill. Nothing else changes.
- **The words.** 11 to 14 lines a run, one every two or three minutes, each one thing to do or notice. They hold at any pace, in any weather and indoors, and never say how far, how fast or how the person feels: the app's own cues have the figures. `coachedRun.test.ts` holds them to it.
- **They give way.** A line waits 8 seconds after any other cue and holds when a split is under 10 seconds off. One that tells the time is dropped when it is over 25 seconds late, any other after a minute, and two are never said together to catch up. The clock is the run's, so a pause stops the script too.
- **Not on a session with steps.** A planned interval or tempo run has its own words. Picking a guided run there drops the steps, as picking another type does, and Off brings them back.

### 14aj. The muscle map is our own man (owner, 23 December 2026)

- **Why.** The owner on the live map: "It looks like SVG's drawed it again. It looks so bad compared to the last one." And on what to do: "Can we improve it? I don't just want to reset back to how it was before." The figure was a flat outline with blocks on it, and nothing like the man in the exercise drawings.
- **One body in the app.** The maps draw the exercise drawings' man, front and back: his outline, a shape for each of the fourteen muscles the plan counts, and the drawing's own ink over both, so a coloured muscle keeps its shading. The lats and the side delts have shapes of their own now; before, they shared the upper back's and the front and rear delts'.
- **Darker is more, in both themes.** Dark purple did the main work and light purple helped, as the drawings colour it. The live map had them the other way round in dark mode. On Progress the light purple is below the range, the main purple on target, and a deeper one above it.
- **Bigger.** 320 px tall, from 224, in pixels so double-size text does not push him out of the card; the pair Progress opens on is 300 px, from 264.
- **Plain words.** "4 this week, aim for 12" where it said "4 of 12–20 · 8 to go", and up to five helping muscles by name before it counts the rest.

### 14ak. A lift's form guide moves (owner, 23 December 2026)

- **Why.** The owner asked for the forms as videos. The guide stepped through six drawings, one every 1.2 seconds, so a squat was six poses and never a squat, while Home had played the same lift moving since November.
- **What it is.** A lift with a flipbook does one controlled rep on a loop, about 3.4 seconds, on the same dark stage at the same size as its drawings. Pause, Slower, Previous and Next stay. The step's name, the scrubber and the lit row in the list follow the rep.
- **It rests on the drawings.** They are sharper than the flipbook, and the words are about them. A step plays the frames that lead to it and ends on the drawing.
- **A finger moves the lift itself,** every frame of it, on the figure or on the scrubber.
- **No cue is shown for half a second.** In the picker, where the step's cue sits under the figure, a moving rep says "Pause or drag to read each step." and a paused one shows the cue.
- **Only frames somebody has looked at.** The old rule in the code was "never interpolate anatomy". It stands: nothing is drawn between frames in the app, and a flipbook from another angle than its drawings is not used. The deadlift keeps its drawings for that reason.
- **Reduce Motion** shows the drawings and moves nothing, as before.
- **STATUS 2026-12-24: smoother.** The owner looked at the first five new lifts beside a smoother version and chose it. A lift made since then is a small video: twice the pictures, 20 a second, in about a third of the size. The lifts from November keep their flipbooks. On an iPhone in Low Power Mode, which refuses a video nobody tapped, the guide steps through its drawings until the first tap.

### 14al. Light mode is its own theme, and one of each part (owner, 24 December 2026)

- **Why.** The owner asked for "every single detail ... pixel by pixel, the individual icons ... one more concise app", and said that "light mode is the weakest". On a 393 px phone the light card was 1.09:1 on a warm grey page, sport colours were dark mode's on white, the picked segment was the same dark grey as a disabled button, and every labelled button wore the outline a field wears.
- **White cards on a cool page.** The page is a cool near-white, a card is white with a hairline and a soft neutral shadow, and a grey plate inside one is see-through grey, so it is as visible on the page as on a card. Increase Contrast gives a card a solid line instead.
- **Sport colours are a pair.** Light has its own purple, coral, orange and teal, brighter than dark's and still 3:1 on a card, on the page and on a track. The hues and what they mean are §2's. This is what §14i's single set of values becomes; share cards, maps, videos and the Lock Screen keep the one set.
- **The picked segment is a white plate** with a bold label, on a grey track, as iOS draws it. It was the filled grey of §14w, which stays for what has no track: a chip, a day, a wrapped choice. In dark it is as §14w left it.
- **An outline means "type here".** Fields and number boxes have the only one. §14o's outline on a labelled button on a card is gone in light: a grey plate on a card, a white one on the page. A button that cannot be pressed is a grey plate with grey words; at half strength it looked like a picked chip. (A workout's buttons and Together's Join challenge have their outline back since 25 December, §14as and §14au.)
- **The bars are quiet in light.** The tab bar is a plain frost with a flat grey lens, and a collapsed header is the page's colour with a hairline. The glass's dome, rim and refraction (§14o) are light on something dark, and over white they were smudges. They stay in dark. The iPhone's own tab bar (§14z) is not touched.
- **Toasts are dark in both themes,** so one is never a white card on white cards. The scrim behind a sheet dims without blurring the page.
- **Home's photograph goes under the page.** In light the page rises over its foot with two round shoulders, where the photograph used to end in round corners of its own above a page it never met. Dark still fades into the page.
- **Text is 13, 15 and 17 px,** from 12, 14 and 16: iOS's own footnote, subheadline and body. A size has one step whichever name asks for it, and the large ones carry their tracking. Digits keep their own widths unless they move or stand in a column. (Four screens keep 12, 14 and 16: `compact-type`, §14as to §14av.)
- **An icon's line keeps its weight** at every size: a 12 px icon is drawn with a thicker stroke in its own units than a 24 px one, so both come out near the weight of the words beside them.
- **One of each part.** One mark and one tile for an option in a list, one line between rows, one switch (48 × 28 with a 44 px target), one press per size of thing.
- **A tab opened again is there at once.** What a screen reads stays open for five minutes after it is left and closes when the account changes, so Food's wheel no longer empties and fills on every visit.
- **Dark did not change,** but for the switch's size, the text sizes, icon strokes and the parts above that say both themes. `darkUnchanged.test.ts` holds every one of its colours.

### 14am. The front door: setup, sign-in, the offer and the legal pages (24 December 2026)

- **Why.** Setup's tiles were pale figures on pale grey in light, its Back was a grey button beside Continue, its plan reveal was a card with a photograph in it, and the last screen asked for a name after the plan it had just celebrated. The offer after setup put two paragraphs of small print between what Pro adds and what it costs, so on an iPhone the second plan was cut by the footer.
- **One dark tile for every drawing,** in both themes: the figures are drawn for a dark ground. Run + strength is the runner beside the lifter.
- **One header.** Back at the left, the chapter's name, and the way out at the right, over the five segments. Continue stands alone, full width, and the line over it says what is still missing in the order it is asked. The line's place is kept, so Continue does not move.
- **The name is asked first on About you's numbers,** as "What should we call you?". The review shows it among the answers. A draft that reaches the review without one goes back to the field.
- **The plan reveal opens on a photograph** behind the header, with the plan's name on it, and the page rises over its foot as Home's does. The week is seven bars that rise once, in Home's week's shape. The first lift or run is not listed twice: a card under the week shows it only where the week does not open on it.
- **Runs per week is six numbers to tap,** 2 to 7, where it was a slider.
- **A race or an ongoing plan has a screen of its own,** "Your race" or "Your running plan", straight after how running fits in. One screen asked thirteen things. The race's climb, lighter leg sessions, a recent race and the usual days wait behind one row, Fine-tune, which opens by itself when something in it holds Continue.
- **The offer.** What Pro adds, then the two plans whole, then the free trial's days and the small print. The yearly plan is first, with the app's own radio. (Its layout was turned down on 25 December, §14at; the yearly plan is still first.)
- **The legal pages have a bar** that stays, with the way back and the page's name once its title has gone, and the two long ones list their sections under the title. Settings › Support & legal opens the help page, says the address once, and shows a chevron only on a row that opens a page.

### 14an. Social leads with what was done (owner's design pass, 24 December 2026)

- **A run in the feed leads with its distance.** The figure stands large in coral with its unit on the same line, and the route is drawn beside it in its own proportions, as a lift's card leads with its weight beside the lift. The route used to run the card's whole width over the same distance in small. A run with no route leads with its distance alone; one posted with a map keeps the map.
- **The share card lists the session.** A lift's card has the day's name, up to four lifts with their loads, its new bests first and in gold, then the total. A **Colour** background (violet for a lift, coral for a run) stands beside Dark, Clear and Photo. Dark is still the one it opens on; which should be is the owner's.
- **A challenge opens on its medal and how far you are.** The medal the person is working toward, their own figure large, and what is left in words ("13.6 km to silver"). Before they join, the goal takes the figure's place and Join is the sheet's one filled button. The name is the sheet's title, so the page does not say it again.
- **A Circle's sheet is its people.** Faces first, the week's focus as its one filled button, and the circle's upkeep (its code, its name, leaving) as rows on one plate at the foot. Seven buttons of one weight had set leaving beside checking in. STATUS 2027-01-01: the week took the focus's place (§14bh); the upkeep is still one plate at the foot.
- **Everyone has their month and their year.** "Your December", offered for the first week of January, and "Your 2026" with it: the sessions over a photograph with the days they fell on, the best moment with its drawing, every new best beside what it was, to scale, and Share. It is `TrainingRecapStory`; the recap of what Pro did (`YearRecap`) is still its own. A quieter month is not told it was one, and under four sessions it points at the next session.
- **An award can be sent.** A badge and a league week that went up or held have Share, as a medal has. A week moved down has none.

### 14ao. The last screens of the design pass (24 December 2026)

- **Food's day is one card in light.** The wheel, its week and its macros share a white card: on the pale page the wheel's track all but went. Dark keeps the wheel on the page. The orange light that had come back behind it in December is gone from both themes, as §14o asks.
- **A day on Food does not move the page.** "Learning your metabolism" is a card at the foot of today, where the learned target arrives. It stood between the wheel and the week on today alone, so every step to another day moved everything under it by 38 px.
- **Every search result has its picture** and one line of facts, in the diary's shape, so six fit above the keyboard where fewer than four did.
- **Home keeps today's lift when only the runs are missing.** A race plan's week that could not be built took the whole of Home's training away. The lift and the week are drawn now, over one line, "Your runs for this week haven't loaded.", with Retry. With nothing known about today, the notice is a card with its own Retry in place of a button to another screen.
- **A recap slide has one figure.** The weekly review had five of one size in four colours, each a line above its unit. "6 sessions" leads now, with what it is made of under it, and the rest are ruled rows with the figure beside its unit at the right. The week ahead counts the runs it lists, and its button is docked like the first slide's.
- **The weekly challenge is counted in segments,** one a lift, so what is left can be seen without reading it. It stands on the page beside its medal with no box of its own, and the week's leaders keep a card. (Turned down on 25 December, §14as.)
- **A Space opens on its photograph,** from the top of the screen behind Back and Share down to the Space's name, in the way Home does at half the height (`photo-hero--short`). A race's page leads with the days to go, then Train for this race as its one filled button; entering it and starting a race circle share a line under it. Five buttons stood in one card, two of them Join.
- **A profile has its way back while it loads,** over the boxes it is about to fill, where it was a spinner alone. A best shows the trophy there as everywhere; a star is a favourite.
- **A page under Progress is named by what it holds.** Lifting, Running, Body and Food stood under the title "Progress", each with its own name in small below it in its own colour. The page's name is the title now, with the way back above it, and the ranges have the width of the page. Body's Log weight is in its header.
- **Your routes is on Progress › Running,** as the latest four shapes over the page's name, so the row is a picture of what it opens. It is not drawn before there is a route to draw.
- **The run you are about to start is the title.** The launch sheet and More options are headed by the type picked ("Easy run") with its pace and how it feels under it, where one said "Start a run" and the other "Ready to run?". On More options the type's own mark stands beside it with Change, and a route, which few runs have, comes after what every run has, in the page's quiet buttons.
- **Placeholders are the page they become.** A Space, a profile and Social have their own; a feed card's has the person first and the figure beside its picture.
- **What the pass took out stays out.** `designSystemInvariants.test.ts` refuses the footprints, the branching share mark and the back arrow, `text-lg` outside the screens of §14as to §14av, a tighter line or tracking beside a heading size, and a picked option drawn as a primary wash with a primary edge.

### 14ap. A new account follows the phone (owner, 24 December 2026)

Every new account opened dark whatever the phone was set to, so nobody met light mode without finding Settings. With light redrawn (§14al), an account that has picked nothing follows its phone, and turns with it at sunset.

- **The account holds the pick.** `darkMode` is true or false once a theme is picked, and absent while the account follows the phone. Settings' System takes the field off, so a second phone follows itself too. Dark or Light already picked is kept (`lib/themePreference.ts`). Someone who had picked System picks it once more: until this release the account held only the look of that moment, so it reads as a pick of Dark or Light.
- **No flash.** The first frame, the launch overlay, the browser's bar and the iPhone's launch image each have a light and a dark version. iOS draws its launch image before any app runs, so it can only follow the phone: for someone who picked the other theme it fades into theirs over 200 ms, where a cut would flash.
- **Signed out**, the screens follow the phone. The welcome keeps its photographs and their light words in both, and the phone's clock is light over them.

### 14aq. Props are a raised hand (owner, 24 December 2026)

Props were a flame on a post, a heart in the notices and gold when given, so one mark meant a streak and a thank-you, and gold meant a best and a tap. Props are `PropsIcon` everywhere now: the feed, a Space's post, the finish screens' prompt and the notices. Given, the hand is filled in the text colour, and the ring that opens round it is the same ink. The flame is only ever the streak and gold only ever a best (`designSystemInvariants.test.ts`), so the Three plates badge takes the dumbbell its two siblings have.

### 14ar. The league is one quiet row (owner, 24 December 2026)

The league's card was taken off Together to keep the page calm, and nothing took its place: `/league` could be opened only from a notice its members get, while the App Store words, the website and the press page promise a weekly league. One row now closes the page (`LeagueRow`; in This week until 25 December, §14as): the tier's badge, "Weekly league", and one line that is true today ("Starts once 10 people have joined", "You’re in · your group starts on Monday", "4th of 18 · 3 days left"). Join is on the page it opens, not on Together.

The league page opens on what a league is (`LeagueIntro`) in place of three grey paragraphs: the five badges on the flat page with the person's own the largest, a heading, how points work in one line, what the league is waiting for, what joining shows and to whom, and Join, the page's one filled button. How a week moves you is two lines under it.

Last week's result is revealed on the league page, not on Social, so its See your league closes it. The finish screens have no league line. The card, its loading shape and the finish's line are deleted.

### 14as. Together keeps its earlier layout (owner, 25 December 2026)

On 25 December the owner compared fifteen screens before and after the light pass (§14al to §14ar). Eleven are fine as redrawn. Four were better before, and go back to the layout they had, in the pass's colours, icons and Barlow files: Together, the Pro offer (§14at), a workout (§14au) and Settings, Nutrition (§14av).

On Together the weekly challenge had lost its card.

- **The weekly challenge is one white card**: the medal at 72 px with the time left, the name on one line at 18 px and who is in it beside it, a line, the week's count, then Join challenge, outlined while Start a circle is the page's filled button (`SECONDARY_ON_CARD_WHITE`). The segments, the medal at 126 px and the name at a page title's size are gone (§14ao).
- **Its small type is 12, 14 and 16 px** (`compact-type` in `index.css`). At 13, 15 and 17 the lines wrapped and Discover left the first screen. The sheets it opens keep the app's own steps.
- **The lines between its rows run edge to edge** (`divide-y`), as they did.
- **The league's row stays** (§14ar), as the last card on the page, under Discover's challenges. In This week it pushed Discover's search behind the tab bar, which the earlier layout shows, and joined to the challenges' card it read as a second card tucked under the first.
- **What it took from the light pass**: the shared colours, icons, tab bar, picked segment and Barlow, and the repairs to spoken names, contrast, larger text and dates.

### 14at. The Pro offer goes back to three reasons (owner, 25 December 2026)

The owner preferred the trial offer as it was (§14as): a photograph beside three reasons. The price change of 24 December had cut the reasons to one, and the light pass moved the small print under the plans and set the page a step larger.

- **The order is the earlier one**: the plan just built, the heading, the lead, the photograph beside three reasons, the small print, the plans, what stays free, the trial's days, the links. At 393 px every box above the reasons, and the footer, stands where the live app of 25 December has it, and the yearly plan is whole on the first screen. For someone whose long race plan waits on Pro, the line that says so starts the plans lower, and the button covers most of the yearly one.
- **Three reasons, each true of the person** (`trialOfferReasons`): the meals Pro reads, then higher carbs on training days where theirs would move, the target that adapts, and charts past 3 months. At 320 px the last two take two lines each, so the top of the yearly plan shows on the first screen. A long race plan that waits on Pro leads; a target set by hand is never sold as one that adapts, and readiness takes its place.
- **"From day one" is gone from the lead**, since the target needs two weeks and the charts three months: it reads "Your plan stays free. Pro adds:". The small print says what waits.
- **The plans are outlined cards with a radio that fills** (`PlanPicker`), on the trial offer, the Pro page and the Pro sheet.
- **Its type is the earlier steps**, 12, 14, 16 and a 31 px title (`compact-type`), on all three. In rem, so they grow with the phone's text.
- **What it took from the light pass**: the shared colours and icons, Barlow, a card's shadow and a picked plan's line no longer cut at the scroll's edge, and hyphened words kept whole.

### 14au. A workout keeps its earlier layout (owner, 25 December 2026)

The third of the four screens that were better before (§14as).

- **What was worse.** The empty boxes had become grey ticks, the plates had a row of their own inside the table, and larger type pushed the note under the Log button.
- **What came back.** An empty outlined box per set, filled when it is tapped; "Best" under a best's tick; the plates as one quiet line under the table and the calculator in the kg heading; the outline on Add set, Rest, Effort, Undo, the rest's buttons and the exercise menu's; the strip's bars filling from the first warm-up; the cross at the top right; the rest's clock at 25 px and the Log button at 44; a hold timed by the button in its own card; effort in RPE under each set to do. The type is 12, 14 and 16 px (`compact-type`), with weight and reps at 18, and grows with the phone's text as before.
- **What stays from the pass.** Its page, card and sport colours, the icons, the font files, the rise over the page and the rest coming up from behind the bar, the spoken name of each box ("Mark set 2 complete"), Undo there for the whole rest (leaving part way through it, it put Log under a thumb on its way to Undo), and the list fading under the header.
- **The plates are the set in hand's.** The line used to give the working weight's plates all through the warm-ups. It says "Just the bar" for an empty bar, and "10 kg a side" for 40 kg.
- **Not touched:** the empty workout, the finish, an exercise's own page, and the other sheets a workout opens.

### 14av. Settings, Nutrition keeps its earlier layout (owner, 25 December 2026)

The owner preferred Nutrition as it was (§14as). The pass had led with the target in use at 48 px and split the page into three groups, which put the goal weight at the foot of the first screen.

- **The order is the earlier one**: the daily burn calculator in its own card; then one card with the goal weight and its stepper, the weekly pace, the phase and its offset, the base and target lines, the three macros and the override; then Your foods. The stepper's buttons are white with their outline, the inner panels are a shade off the card, and a macro's mark is its dot.
- **Its type is the earlier steps**, 12, 14, 16 and a 31 px title (`compact-type`), with 16 px between cards. `SettingsSection`, `SettingsGroup` and `SettingsRow` take `compact` for it. The other Settings pages keep the app's steps.
- **The target in use is said in the status line** when it is not the sum's last line: "In use now: 2,200 kcal." ends it, where the line had room, so nothing moves.
- **What it took from the light pass**: the shared colours, Barlow, the back button and the pantry row's name, "steady weight" in place of "0.00 kg/wk", and a target that is no longer saved over by opening the page.

### 14aw. The flyover has the light of your run (owner asked, 24 December 2026)

- **Why.** The owner: "Look at the 3D flyover that we've just made and try and improve that as much as possible." Filmed as it was: one hour of day for every run, no horizon in any still, water the brightest thing, the fastest kilometre nowhere, and a flat street plan to end on.
- **The light is the run's own.** Night, dawn, day, golden or dusk, from the sun's height and side at the middle of the run (`src/lib/flyover/light.ts`). A run with no times gets dusk, the look approved in 14ae. Lit windows at night, a path of sun on water, long shadows by day.
- **How it is drawn.** The light is written into MapLibre's own shaders as it links them (`cityPatch.ts`): warm and cool walls, lit windows, water, shadows, and one haze for sky, ground, buildings and hills that is whole where MapLibre stops drawing the ground, so there is no line at the horizon. A shader a phone refuses is put back as MapLibre wrote it. A phone that runs late lets go of shadows and waves first, then windows (`quality.ts`).
- **The line is the clearest thing on the ground** in all five, held by a test at three to one against the ground, grass, woods, water and lanes, and four to one on what is paler, where it has a dark edge under it. By day it is a deep coral with little light of its own and no pale tail: brighter than a noon city it cannot be. Its warm end is cream after dark; gold means one thing, the fastest kilometre.
- **No pace colours in flight.** The run's page keys pace as deep for faster, which a dark city would hide. One named stretch says more at a glance.
- **The city and the hills together.** This replaces 14ae's "never both": the line is now drawn over both, and shows through a building at 72% instead of going behind it. The hills button is gone.
- **The camera is planned before it flies** (`shots.ts`): 28 degrees a second at most, the horizon in the frame, slower and closer at the fastest kilometre and the highest point, then one slow sway over the landing and still (one whole wave in 48 seconds, 7 degrees either side, eased in and out; 1.5 in a video, which rests for two seconds and is framed closer for it).
- **Both ends are the whole route, close to.** It rests at 68 degrees, from where there is a sky, or at 65 or 62 where the route would come to less than a fifth of the picture's height. It opens from whichever side of the runner, within 80 degrees, shows the route largest, no more than 0.45 of a zoom level further out than it will rest: from straight behind the runner a coast was a dot on the horizon. Where no side is near enough, it opens over the runner, as a finish does. While it is up there the road ahead is at 0.7 and not 0.3, and shows through the city. On hills the camera goes by the route's heights and not only its ground, so the summit is under the title and the last dot is above the words.
- **Over hills** it holds an even height and does not heave with the ground under it (`ground.ts`).
- **Whose the camera is.** The plan's in flight. The person can send it up over the route (Overview), or take it with a drag, a pinch or a turn, and Follow takes it back in one move (`camera.ts`). A finish takes no hands until it has landed. Speeds are 1x, 2x and 0.5x.
- **The city at rest** needs MapLibre asked for the closest tiles there are (`cityTiles.ts`): only those have buildings with their own heights, and left alone it reads most of a tilted view from further out. Shadows go before the camera is that high: a pixel or two there, and over half of all that was drawn.
- **It goes at your pace,** softened: 60% of the real difference.
- **One foot for both flights,** so the sky is free: a caption, the distance, time, pace and climb. The timeline is the run's height, or its pace where it is flat.
- **What is said beside the line** (`moments.ts`): the fastest kilometre in gold on the line, its post and the timeline, with the time its page's table prints; numbered posts at every 1, 2, 5 or 10 laps, twelve at most, only those passed and the next one, and always the fastest kilometre's; five of them, a size smaller, once it has landed, less any whose tab would stand on the runner's dot; each lap's own time for 1.4 seconds as it is passed, or two fifths of the lap. The line turns gold under the runner as they run the fastest kilometre, and the words name it for as long as it is gold. The words are in one line over the distance, and it lands on the fastest kilometre. A lap's time is left out where laps come faster than 1.25 seconds apart (a finish of about 6 km or more).
- **The map's credit stands under the buttons,** in line with them. It was half behind Skip and Close.
- **The video is a film of its own** (`film.ts`, `filmSet.ts`), the same one from either flight: the finish's plan in a story's frame, 9 to 12.5 seconds and 1.8 at rest. Each picture is drawn at its own time on the map's clock, waits up to 1.5 seconds for its tiles (20 seconds in all, so a dead network costs that and not minutes), and is encoded with that time on it (`filmEncoder.ts`, H.264 Baseline, 1080 x 1920, 30 a second, in an MP4 we write ourselves, `mp4.ts`). A slow phone takes longer and loses nothing. It is always in full light, whatever the phone can fly in. A phone that would be longer than 45 seconds over it makes 720 x 1280; one with no `VideoEncoder` (before iOS 16.4) has the flight recorded as it plays.
- **Its first picture is its last:** the landed route with its figures for 0.7 seconds, which is what a chat shows for it, and then the flight from the start.
- **With Reduce Motion the video stands still too:** the whole route seen from above, and the line drawn along it.
- **What the video says** (`filmWords.ts`) is the flight's own head and foot, laid out on a 360 by 640 page: the name, the day and never the time of day, the mark, the caption, the count, the figures, the run's shape, and the map's credit whole. No ghost.
- **While it is made** the flight on the screen stays as it was, behind a dimmed picture of itself, with "Making your video 42%" and Cancel. Leaving the app stops it and says so; nothing half made is kept.
- **It reads ahead in the dark** (`warm.ts`), from the moment the map knows where its tiles are: the first three seconds of the way, then all of it, into the phone's own cache. Once the opening is drawn the map stands at three places of the way down, and sets off as soon as they are ready, 1.5 seconds later at most (1.2 in a finish, and inside the 4 it has already).
- **At rest** it draws thirty times a second and keeps twelve tiles it cannot see (`useFlyoverMap.ts`). A phone that falls behind there lets go of one thing.
- **The map no longer keeps a copy of every frame** (`preserveDrawingBuffer`). What reads its picture does so in the task that drew it.
- **Refused:** a warm glow over the ground towards a low sun (a picture drawn over the whole screen on every frame), place names, trees, weather, a tap to end the flight, an endless orbit, 4x.
- **Built and taken out:** a curtain of light standing on the climbs. The camera follows from behind, so it saw the curtain edge on: a stain on the hillside and a spike over the runner, at the metres climbed and at three times them. The land, the timeline and the count of metres up say the climb.
- **In the light pass** (§14al) it stays one look in both themes, on the dark stage. It took that pass's share mark and its 13, 15 and 17 px steps, with a pixel or two more room kept in the foot for them. The film's own words are set in its own px and did not change.

### 14ax. Home's hero says each thing once, and the picker's kit moves beside its search (owner, 25 December 2026)

The owner set a second set of mockups beside the redesign and asked for "the best bits of ours and that designs". On Home the mockup used our own track photograph and looked better with it: an interval day here said "6×1K" in the name and again under it, ran the name onto two lines, and spent three more on readiness, and the shade behind the words is as tall as the words (`--cover-words`), so the picture was mostly dark. Shown the two side by side, the owner: "Yeah add both to the redesign".

- **An interval run is named by its kind** ("Intervals", "Hills", "10K pace"; `runHeroTitle`). Its repeats are the line's, on one line: "6 × 1K · 3 min easy between". Train's card has no such line, so it keeps the whole name, as every other list does.
- **Its shape stands beside the name** (`RunShapeBars`): a tall bar for a repeat, a short one for each rest. A run that is one effort has none, and the bars are the first thing to go when the name needs the width.
- **A round button beside Start opens the session in Train** (`HeroActions`). A tap on the photograph always has, and nothing said so. A screen reader meets the button and not the photograph.
- **"Go easier today" ends the reason for it,** where it had a line of its own. What it changes is in its spoken name. For a lift it is on Train's card too ("one set less per lift, lighter loads"); for a run nothing on screen says it until the easier run is under way, as "Easy 60 min".
- **Kept from ours:** a lift's weight against last time on its two lines, the readiness note, the week card and the glass tab bar.
- **The exercise picker's kit filter is beside the search** (`SelectPlate`): as a second row of chips it cost the list 44 px, two thirds of a row. It is a plate, since an outline means "type here" (§14al), as wide as its own word, and ink once it narrows the list. It stays up through a search, which it narrows too, so the field's Cancel is a cross inside it.
- **The picked muscle is ink with a tick** (`FilterChip`'s `ticked`). This takes back, for this one row, the grey of 6 December (§14w): the chip has to be found again over a list of 150, and the picker's filled button is there only once something is picked.
- **A picked exercise is a violet row with a violet tick,** as the set in hand is in a workout. "Clear selection" stands beside the first heading once there is one to clear, in room kept for it, so a tick never moves the list.
- **Not taken:** the mockup's boxes around each picked row and its empty circles. One card of rows fits more, and a plus says "add" where an empty circle says "choose one".
- **At the largest text sizes a row gives up its picture for the name,** which had been squeezed to nothing between the picture and the circle.

### 14ay. Train and Food start their lists on the first screen (owner, 25 December 2026)

Asked whether anything else in the second set of mockups was better than ours (§14ax), the answer was how soon their lists start: four exercises on Train's first screen where ours showed one, and three meals on Food's where a day with a question about the target showed none. Shown five changes as pictures, the owner: "Yeah do those".

- **A lift's card on Train is a third of a phone's height** (`photo-hero--brief`: 32%, 240 to 300 px), from 46%. On a 393 × 852 phone the exercises start 120 px higher, and nearly three show. Each lift photograph has its own cut (`CARD_CUT`, the line under its face), which is slid to the top of the words on any phone and under any number of lines, so the face stays above them. The shade comes in over 84 px, not 150.
- **The card has no numbers line.** The lead lift's weight and last time are the list's first row, right under it. The card says only what that row does not: a first session's step ("A starting weight. Change it if it feels off."), and why the weight goes back up after a session the plan had lighter ("Back at your usual weight"). Home keeps the line, since it lists no exercises.
- **A run, a rest day and a free day keep the taller card.** A run says more, and on the short one its words covered the photograph; nothing is listed under it. While Train loads, the grey card is as tall as the one this weekday opened on last time (`rememberedTrainCard`).
- **A day done is filled in its sport's colour with a white tick** in Train's week and its past weeks (`doneDayFill`), half and half for a day of both, as Home fills its bars. The colours are the ones made for white on top (`--running-fill`, `--lifting-fill`), 4.5:1 or more in both themes. A dark tint with a dot under it read as switched off. A filled day has no dot; the day you are on keeps its own.
- **On Food, what comes and goes is under the diary**: "What fits the rest of today" and the question about the daily target. Both arrived above it a moment after the page, so they also moved every meal down. The wheel, the week, the macros and the box to type in are where they were.
- **The race banner on Together is 228 px,** from 280, so Circles starts sooner. It grows with its words, and while the group's count is read it waits at the height it had last time.
- **A pin stands beside the live run's main figure.** A tap on distance, pace or time has always swapped it, and only a screen reader was told.
- **Settings, Social & privacy says who can follow**: "Approved only" or "Open to all". It was the one row of its kind with nothing beside it.
- **Not taken:** two-line exercise rows, which drop the weight or last time, and the mockup's smaller calorie ring.

### 14az. The rounded logo, and six screens from the second set of mockups (owner, 25 December 2026)

The owner sent a second set of mockups; eight ideas from it were drawn beside the app's own screens, and the owner took seven. The welcome screen's headline was the eighth: the owner found the mockup's lettering odd, so the welcome keeps its own.

- **The logo is rounded.** Same T, same chevron, same box: the bar's corners go from a radius of 20 to 60, the stem's foot matches them, and the notch and the point are eased. The Watch app had kept the hexagon that DS7 retired, because no generator wrote its icon; `gen-app-icon.mjs` does now, and `BrandMark.test.tsx` holds the two icons equal. The site's press files are copies and change with the site.
- **Bests opens on the newest best** (`NewestBest`): for the week it is new, the figure in the display face over a photograph of the movement, or of the kind of run, and a tap opens its exercise or its run. Lifting and running each have their own; of one run's bests it is the time over the longest distance. The lists under it keep its row, since they are the whole record book.
- **The picker shows what is picked** (`PickedTray`): a picture each over the Add button, in the order they were ticked, which is now the order they are added in. A tap takes one out. On a screen under 560 px tall, such as a phone with its keyboard up, the tray gives its row back to the list.
- **Setup's draft week is drawn in colour**: each training day a capsule in its sport's `-fill`, a day with both half and half, rest quiet. The mockup's "tap to move" is not taken: tapping opens the day, and which days to train is the question before.
- **Haptics has three levels** (`HapticsGroup`): Off, Key moments and All, kept on the phone. Key moments is every haptic with a shape of its own and a failure (§5 of the guide). Four rows play one each at any level, and draw it from the shape the phone plays.
- **Home's photograph lends the dark page its colour**: its foot fades to a deep red for a run and a deep purple for a lift, and that into the page behind the week. This takes back part of 23 November's rule that nothing stands behind a hero (§14o): the colour is the picture's own edge and not a light behind it, and a rest day has none.
- **Not taken:** the welcome headline in the mockup's lettering.

### 14ba. Settings and account, the first six screens built (owner, 26 December 2026)

Twenty-three screens (studies 74 to 100) were drawn one at a time beside the owner's own mockups and agreed, and are built in groups. This is the first group: Units & appearance, Notifications, Apple Health, Import results, Forgot password and the health agreement. Two of the owner's rules hold for all of them: what a drawing does not show stays in the app, and a drawing's facts give way to the app's (a countdown, a "synced at" time and a weight it did not know were left out).

- **One look for every Settings page.** A small round tinted icon in restrained colours, coral running, purple lifting, orange food, teal body and plain for the rest (`TintedIcon`); rows grouped in one card with lines from edge to edge; the picked option a round pill of ink. Buttons are round everywhere. The way back over a large title is a round disc.
- **Units & appearance shows what a unit does.** A run of 5 km and a lift of 60 kg at the top, made by the app's own formatters, whose digits roll to the new unit as it is picked. The four small explanations are one line. Never the person's own weight.
- **Notifications: one row a reminder.** Its times stand under its name and a tap opens them in a sheet (`ReminderTimesSheet`), where they unfolded down the page. While the iPhone lets nothing through and a reminder is on, one amber card says "Reminders on hold", that the times are saved and what to tap; the groups say "On hold" and their switches keep their place and go quiet. Not "paused by iOS": the person turned it off. Activity says "Under the bell only", since those still show there. On the way back it ticks, names the next reminder the phone really holds (`nextReminder.ts`), and folds. The weekly review alone never raises the card.
- **Apple Health in two directions.** From: steps, runs, and sleep and heart, which readiness reads for Pro and this page never said. To: runs you record, then the Apple Watch, only in a build where they are released. iOS never says whether reading was refused, so no steps is "None yet today" and where to look, never "denied". What is waiting to be written is one card, "2 runs waiting" only when every one is a run to add and otherwise "2 changes pending", and it goes by itself once access is given. The way there is "search for Health": it has not been in one place across iPhone versions.
- **Import results is a sheet over Account.** Each run file fills its own place as it is read, green in, amber and hatched left out, and each one left out has its reason in the app's own words. A run already in the history is a plain tick. "Try 2 files again" is offered only for a reason that can pass. See your runs opens the history on the days they were run. A file's name stays on the phone.
- **Forgot password has its own screen** (`ForgotPassword`), over the form, on sign-in and on Save your plan. It never says whether an account exists. No countdown: the server does not say how long is left, so its own words are shown. With no address typed it asks for one, where that was an error.
- **The health agreement in three parts**, under headings the owner approved: What Tropos stores, How it’s used, How to withdraw. The sentences are unchanged, so the version stays and nobody is asked again. Not now is a real button. Setup's own step keeps its layout for now: its file is being changed elsewhere.
- **Links in purple** on the last two only (`LIT_PAGE_INK`), as drawn; in a sentence they keep their underline. Everywhere else a link is the page's ink.
- **Sheets**: the title is a group heading's size, the close a round disc, and no line under them.

### 14bb. Progress and what people share, the second group built (owner, 26 December 2026)

The next five of the twenty-three agreed drawings: Progress with part of its data, one lift up close, the Streak calendar, Shared training weeks and the Activity inbox. §14ba's two rules hold: what a drawing does not show stays in the app, and a drawing's facts give way to the app's.

- **Progress shows each part as it lands.** One switch held almost the whole page until every kind of data had answered, food included, so the slowest read decided when anybody saw their headline. Now each part waits for its own. The headline speaks for lifting and running together, so it waits for both and for nothing else: "stronger" never turns into "stronger and faster" a second later. (Someone losing weight on purpose waits for their weigh-ins too, since the headline may be about them; not for longer than 15 seconds.) Until then its lines are grey and the body stands unlit; the light and the muscles come up together over it.
- **The four pages are right under the body.** Lifting, Running, Body and Food, each with its icon on its own tint, a line, a small drawing of its shape, its figure and a chevron. They were at the foot of the page under "Go deeper". They open from the first moment, whatever has loaded. Lifting draws the working sets of its last full weeks, Running each easy run's pace with faster higher.
- **A read that failed is said on its own row**, "Couldn’t load your runs" with Try again, and past 15 seconds "Taking longer than usual" with Reload. Two cards lower down the page said the same for all of them at once.
- **The headline claims only what loaded.** Lifts alone: "You’re getting stronger this month". Runs alone: "Your easy pace has improved", over the pace drawing. Neither: "Your training this month", and no claim. Nothing that counts sessions, weeks or a break is said from one list, since the other may hold the answer (`missing` in `progressStory.ts`).
- **A list that did not load is not a nought.** "This period" said "0 km run" and called a count of lifts "sessions" when the runs failed, and Lifetime said 0 km and 0 runs. Both show a dash and say which list they need; the training calendar says some days are blank; Fitness and form, which needs both lists, is not drawn.
- **The numbers under the headline have a name**: "What went up" when they all did, "Then and now" when they did not, "Last time" and "So far" for someone away or in their first weeks.
- **Kept, not drawn**: Performance with Score details and Fitness and form, This period and its ranges, the weekly review, the training calendar, Lifetime, Bests, All sessions, and day one.

**Looking closely at one lift.**

- **The chosen session stays.** A finger along the line, or a tap, chooses a session, and it is still chosen when the finger lifts. The page's big figure, the sentence under it and the row under the chart all follow it, so nothing pops up beside the finger (a small readout over the chart said it before, and went as the finger did). A light tick at each session crossed; the figure rolls. "Latest" goes back, and is there only once an older one is chosen.
- **The point says which it is**: a dashed line, a ringed dot with a soft lilac light behind it, and its date in a pill on the axis. This is the second light behind data the owner allows (§14o); it is on the one chosen point. The gold best stays gold while another is chosen.
- **The row under the chart is that session**: its workout, its day and "4 sets · 77.5 kg × 6", and it opens that workout by its id, so two sessions on one day are two points. Sets that were not equal read "5 sets · top 80 kg × 8", so the two never look the same. Recent sessions says it the same way.
- **One session draws where the line will go**: "One session so far. Your next one starts the line." It is not called a best, there being nothing to beat.
- **The movement stands beside its name** on the page, with no tile behind it; one with no drawing shows the muscles it works.
- **Drawn by us, not by Recharts**, because the chosen point has to know where the line is (`lineDrawing.ts`). The line never bends past a session, so it cannot draw a best nobody lifted.
- **Kept, not drawn**: Form and Leaderboard, the bests as the chart's switch, the ranges with their Pro locks, Bests by reps, Weights for your level, Recent sessions, the sentence a screen reader hears. A slider with a stop a session makes the same choice by keyboard or VoiceOver.

**Your streak.**

- **A page of its own**, over Home, where it was a sheet: the flame and the count in the middle, the days it runs over and the longest under them, the month in a card, the chosen day, and "See your badges" at the foot with the next badge, a ring for how close it is and "6 days to a 30-day streak". The app's lilac stands behind its top (`page-light`), as on the two pages in §14ba. The next badge's own card and the full-width button became the one row.
- **Three marks for three things.** Filled is a day logged, a solid ring the plan's rest day, a dashed ring a day off covered by the one in any seven. The last two were one ring, "Covered", which said a planned rest and a day with nothing on it were the same. Under the month only the marks it draws are named.
- **Tap a day and it says what it was**: what was logged, by name; "Your plan’s rest day. It keeps your streak going."; "Nothing logged. One day off in any seven is covered."; "Nothing logged." Only as far as the streak itself knows, from the rows it is counted from, so nothing more is read. The chosen day has a plain outline that glides to it. The paragraph of rules went, since each day says its part.
- **Today is a filled disc once the streak holds it, and a soft one until then.** It says "Nothing logged yet." and never a warning (Streak1). While today is open the dates read "Since 3 December": "3–25 December" would say it had ended. Yesterday covered takes the dates' place, "Yesterday was covered".
- **Kept, not drawn**: months back as far as the streak reads (90 days; an older day cannot be tapped), loading, couldn't load (which the sheet never said, and now has Try again), a badge already held, past the last badge.
- **`OverlayScreen`** is the page over a page: Forgot password's, made shared.

**Shared training, on a profile.**

- **The page opens on the person**: the way back and the menu as two round discs, then the photo, the name, Follow beside it and the counts, on the page itself with no card. The ring round the photo stays, half lilac and half coral for someone who trains both, with a very soft light of the same colours behind it. No photograph behind the name.
- **Twelve weeks, one of them open.** A column a week and a mark a day: a circle for a run, a diamond for a lift, the diamond in a circle for both, so the two are told apart without their colour. A finger along the grid, a tap, or the arrows choose a week, and the outline glides to it; its three figures roll and its own sessions stand under them, each a row that opens its post. It opens on this week.
- **Read by date.** The grid was drawn from the twenty newest posts, so someone who shares five sessions a week had eight empty weeks. The page reads on from the twentieth post to the first of the twelve weeks, only for the people it has to, and draws nothing until it has them all: a week not read would look like a week with nothing in it.
- **"No sessions shared this week"**, never "no training": a profile knows only what was shared. Someone with nothing in twelve weeks but something before has "Nothing in the last 12 weeks."
- **The weeks that could not be read say so in their own card**, with Try again, while the newest sessions under them stay.
- **Follow waits in the quiet look.** It opened on the solid Follow with a spinner and turned to Following, as if something had been undone.
- **Kept, not drawn**: the bar that says how a week split between lifting and running, "Show all" on a week of more than seven sessions, your own counts as links to your lists, Edit profile on your own.
- **Kept as they were**: the race chip (its weeks written out now, "17 weeks"), a request's answer, report and block, blocked, badges, highlights with their trophies, Recent sessions with its filter.

**The Activity inbox.**

- **Still a sheet over Together**, titled Notifications, with a gear to their settings beside the close.
- **Waiting for you comes first.** Every follow request still unanswered, read from the requests themselves, so one older than the newest fifty notices is not lost. Two at most, then "See all 6 requests", which opens People. A request is a person to answer and never a line of news as well.
- **Accept turns into a soft green tick once it is saved**, never before, with one haptic; "Follows you now" stands for 1.2 seconds and the card closes up. An answer that was not saved says "That didn’t save. Try again." on the card and keeps both buttons, where a toast said it.
- **Then Today and Earlier.** A person has their face with a small mark for the kind of news, in the colour of the session it is about: coral for a run, purple for a workout, plain for the rest. News from nobody (a league, a Circle, a meet-up) has an icon and never a name.
- **A row says what it was about**, "Evening run · 26 min ago", or the comment in its own words. The phone reads both from the post, so a deleted comment is simply not there, and nothing the server writes has changed. While they are read a grey bar holds their place.
- **The dot at the far right is news since the last look.** Opening the inbox clears the bell and not the dots: they stay for that visit and are gone at the next.
- **The row's type is 15 over 13**, where the drawing has 16 over 14: at the scale's next step up, "commented on your run" took two lines.
- **Kept, not drawn**: a request that came from the person's own invite says so, the requests that could not be read have their own Try again, a request answered elsewhere stays as news, all nineteen kinds and where each goes.

### 14bc. The run screens, the third group built (owner, 26 December 2026)

The next six of the twenty-three agreed drawings: the session bar, When saving goes wrong, Did that run count, Share a run, Finding GPS and Location privacy. §14ba's two rules hold: what a drawing does not show stays in the app, and a drawing's facts give way to the app's.

**The session bar**, over the tabs while a run or a workout waits.

- **Solid, where it was glass**, with the page fading out behind it: the diary's words showed through its own. It rises from behind the tabs and goes back the same way, and the page keeps clear of it by its measured height.
- **The button names the tap.** "Review & save" for a finished run that is not saved (the one session that can be lost, so the one solid button), "Resume" for one paused or a workout, "Finish" once every set of the workout is done (1 January 2027, as Home and Train already said), "View" for a run still going, whose clock ticks and whose icon breathes. A thin line in the sport's colour fills when there is something to measure against.
- **What it says is one function** (`sessionBar.ts`), apart from the drawing.

**When saving goes wrong.**

- **One short line at the top**, "Offline · 2 saved on this phone", "Syncing 2 changes", "1 couldn’t sync", where a banner took up to three lines. On Home it hangs in the photograph's header, which gives up the room, so the session's words do not move. At narrow widths or large text it drops "saved on this phone".
- **Its tap names each one**: the run, meal, workout or weight, its day and time, and why it is still here. Try again ticks each off as it lands. One the server will never take has its own words, and Discard asks first, one change at a time.
- **A meal's own daily count is not a second change.** The old banner counted it.
- **Kept, not drawn**: "Back online", the plan's changes counted as one row, and a change whose document the phone cannot name.

**Did that run count.**

- **A sheet, once**, 1.2 seconds after the save, or after any reward: what was planned beside what was run, then three answers that each say what they do. It was a card headed "Off-plan save", half below the first screen. The answer leaves one line on the page (`FinishSaid`).
- **A day already done is not asked about.** A free run on an easy day counts by itself, and the page asked about it all the same. A race asks "Is today’s race still on?": it offered a "complete" the plan always refuses.
- **Share and Done take a row each** on both finish pages when large text leaves no room for the two.

**Share a run.**

- **The post's own map**, whole, with its credit, where the sheet drew the route squashed; the post then takes that picture instead of drawing a second.
- **What is kept back is said as it is**: "Your first and last 200 m are hidden", or a short run's own figure, since a run under 2 km hides a tenth at each end. The drawing said 200 m for every run.
- **"Just this run" or "Every run from now on"** stands over the answers and always opens on just this one. Followers, Everyone and Don’t share are three equal taps, ticked only once the post is in.
- **"Everyone" is the word everywhere**, Settings included, where it was "Public".
- **"Shared with your followers · Undo" stands where the row was tapped**, lower on the page than the drawing had it: it comes up under the finger, and nothing above it moves.

**Finding GPS.**

- **On the run's own map.** The circle is the phone's real accuracy, to scale, and tightens as the signal does; when the fix comes it closes on the dot, the dot pulses once and the sheet grows into the run's panel. Nothing is loaded again. It was a page of its own with rings that meant nothing.
- **"Start now" is quiet for the first 15 seconds** and coral after, when Track without GPS opens into room kept for it, so nothing moves under a finger. It was "Start anyway".
- **With no place yet the map is the last run's, faded.** It opened on London.
- **Dark in both themes**, though a light one was drawn. The countdown before it and the run after it are dark, so a light page between them would flash, and the map would load twice.
- **No handle on its sheet**, which cannot be dragged, and no "GPS found" card between the search and the run: the map says it.
- **Faults found on the way**: the map lurched as the panel measured itself, and "GPS recovering" showed on a run started before GPS had ever been found.

**Location privacy.**

- **A zone is placed on a map and seen before it is saved.** The zone stands still and the map is dragged under it, so the finger never covers the place; the circle is to scale; the last run turns to dots where the zone would take it out. Adding one was a name, a size and a tap, round wherever the phone was, unseen. Save waits for the map to be on screen.
- **The words say what a zone does**: that part of a run is gone before the run is saved, for its own runner too, and distance and time still count. Removing one says that what it took does not come back.
- **The circle is the page's ink, not coral**: coral round a dot is how sure GPS is.
- **Kept, not drawn**: no location (the map opens on the last run), neither (it says so, with Try again), and no map at all, when a zone can still be saved round where the phone is, as before.
- **At large text the words over the map give way** to the zone, and are read out.

### 14bd. The everyday screens, the fourth group built (owner, 26 December 2026)

Five of the last six agreed drawings: Home, a workout under way, Food, Load the bar and Which swaps stay. Your week, the sixth, waits for the training work it edits (#3945). §14ba's two rules hold: what a drawing does not show stays in the app, and a drawing's facts give way to the app's. From the owner's design kit of the same day come the striped portion on the ring, "Add 2.5 kg each side" and Home's ring growing into Food's.

**Home.**

- **"This week" is headed**, with its count beside it and one line under its bars. A planned session is a hollow bar in its sport's colour, a done one is filled, a rest day is plain grey. It was seven small pills with no title.
- **Food reads the same on both pages**: the ring, then the three macros on one line each. On Home a macro's word sits under its figure since 31 December 2026: in a 70 px column "left" fitted beside it and "of 140g" did not, so every switch between the two moved the lines.
- **Water's button says what it adds**, so the line that explained it goes.
- **In light mode the photograph is a daylight one**, with dark words, a dark header and the phone's clock turned dark with it. This moves §14ac's "Dark in both themes". An easy run and a pull day have one. Push, legs, full body, intervals, tempo, the long run, a race and rest still show their dark photograph, whole: a dark picture brightened by a filter looked worse than either. Train's card keeps the dark ones.
- **A day's second session keeps its own Start**, where the drawing had an arrow.

**A workout under way.**

- **It takes Home's hero**: "In progress", the workout, the set to go back to with its lift drawn, a thin line, sets done and the time, and one full-width Resume that goes straight to that set. It was a card laid over the photograph. While it is there the muscles and "same as last time" are not (agreed).
- **Starting another asks about this one first**, in a sheet that names it, says how far it got and shows its next set. "Discard workout…" is a quiet line that asks again before it deletes: "Start fresh" deleted the sets with one tap.
- **Kept, not drawn**: starting the other workout with this one kept.

**Food.**

- **The log is on the page, not in a card**: a heading with the day's calories, then a row a meal with its picture, a + to log it again and a bin. The two swipes stay. A run or a workout is a row in the same line of time, quieter than a meal, in its sport's colour.
- **"What fits today?" is a slim row under the meal box**, where §14ay had it under the log. It opens the same list, by the same rules, and "Your usual" still goes before it.
- **Search is Yours, then More.** "+ Log" logs; the rest of the row changes how much first. A food the app knows opens how much when it is typed alone; inside a longer meal it finishes the words, as before.
- **Every sheet that asks how much shows the day's ring with the portion striped on it**: eaten is solid, the portion is striped, what is left is empty. Striped is not eaten yet, here and nowhere else.
- **"Log food" on Home grows its ring into Food's** (350 ms). Any other way to Food opens it as before.
- **Faults found on the way**: a meal just logged showed, went and came back while the phone changed from its own copy to the saved one; water's sheet said "Today’s drinks" over yesterday's; "Details" covered the target at double text.

**Load the bar.**

- **The load is the headline, over the whole bar**, both ends drawn, with how far it is from the set: "2 kg under your set". Plates are the colours competition plates are painted, the 5 kg one edged in light.
- **A tap on a plate slides it on at both ends** as the weight rolls (`SPRING_PLATE`); a tap on a loaded one takes it off. One button uses the weight, or is Done where the set has it already.
- **"Add 2.5 kg each side" shows only after a set whose plates this sheet loaded.** A weight does not say which plates made it.
- **Kept, not drawn**: below the bar, just the bar, small plates, the 15 kg bar and pounds.

**Which swaps stay.**

- **Each swap has its own answer**, all ticked at first, with the planned lift dim beside the one done and "Starts at 28 kg × 8" under it. That figure is the save's own step asked early, so it is what the plan then holds. The button says how many are kept. One answer used to cover them all.
- **Every way out saves the workout.** Closing the question left a finished workout unsaved behind it; it now saves, with the swaps just for today.
- **A saved routine is not asked.** Its answer went nowhere, and its finish already offers Update saved routine.

**Every sheet.** On a phone, a tap on a question standing over a sheet closed the sheet too: "Edit" on a meal's high figure threw the meal away, and "Keep workout" left the workout. The library tells a sheet about a finger's tap once the finger lifts, when the question has already gone. `BottomSheet` now leaves such a tap alone. A mouse never showed it, so check a new question with `touchscreen.tap`, not `click`.

### 14be. Home has a word for the person, and the week is told full screen (owner, 26 December 2026)

The owner asked for an app people look forward to opening. Four moments were drawn before and after; three were agreed. "Something noticed" (what the app has worked out about your training) waits.

- **One line, at the top of the week card, and only on a day with something to say.** On any other day Home is as it was. It is a row in the card, never a card of its own, and the summary under the week steps aside for it, so the card keeps its height and the hero its place. The first that applies: a streak that missed yesterday, last week's review until it is opened, yesterday's first, yesterday's best. Nothing once today has a session: the day has its own answer then (`homeMoment.ts`).

**A missed day.**

- **The flame goes out and keeps its number.** A streak that covers one missed day in seven read 0 the next morning, which said it was gone. It is unlit with the 3 still beside it, and the card says "Keep your 3-day streak" over "Log a lift, run or meal today to reach 5 days." No countdown and no warning (Streak1). A streak that is really over is an unlit flame with no number.
- **"Go easier today" stands under the session's name**, in place of the line about effort, on that day only. It is Train's own easier session. The page never chooses it.

**The week's review.**

- **Monday's line is the week itself**: a photograph of what was trained, its name, and "3 sessions · 4,013 kg · 5.0 km". The small Weekly review link is there on every other day.
- **A week is named by its number**, "Week one", "Week nine": the plan's own number where there is a plan, since the hero counts by it, and the account's otherwise. Someone who joins at a weekend starts week one on the Monday. A week with neither is "Your week".
- **Three pages, each with one thing to say.** What you did: the photograph, three figures and a tile for every session, which opens it. What you worked: our man, front and back, in two shades. The week ahead: "Up next", the next two sessions, the check-in, "Looks good". The photographs are the hero's own.
- **The seven bars went.** They drew how much on which day; the tiles say what. "2 more than the week before" stays, on level or better weeks only.
- **Kept, not drawn**: the longest run, food and weight when logged, the best moment and Pro month pages, a quiet week, the first days, a week with food and no training, every offer, sharing, which moved to the top.
- **On the first Monday of a month the month's recap goes first** and the row waits until it is opened, so Home never offers two looks back. Not in someone's first week, which is the bigger news.

**The day after a first or a best.**

- **"Yesterday · Your first lift", "Your first run", "Your best squat · 57.5 kg × 10, up from 9 reps".** A first lift, a first run or a record, and nothing after an ordinary session. It is what the finish screen said, kept on the phone (`lastReward.ts`), and never worked out again on Home, so the two cannot disagree. An easy run later the same day leaves it standing, and a session deleted or corrected since is not celebrated.

### 14bf. The weekly print (owner, 27 December 2026)

From the owner's design kit, drawn first and then built: "Share your week" makes a picture worth keeping. It was three small figures on a black card, headed "This week" over last week's numbers.

- **A peak for each session, as tall as its minutes**, on the day it was done: lilac for a lift, coral for a run, flat lines on a rest day. Two on a day stand side by side. The minutes are over each peak, and "Minutes" is a switch of its own.
- **One scale for every week**: 100 minutes is full height, so a quiet week looks quiet. A longer session stretches its own week's, which stays in proportion. A session saved without its time, or a run marked done by hand, has a small peak and no figure.
- **The title is the week's one double** ("A double on Friday"), else its number of sessions. Hiding Sessions takes the count out of the title too.
- **A key under the title**: a dot and "Lifts", a dot and "Runs", "in minutes". The owner, on the first pictures: "What do these mean? The numbers attached to the red and purple?" A friend sees the picture with nobody to ask.
- **On a photo everything keeps to the lower half**, clear of whoever is in it. A square has no lower half to spare, so there the photo is dimmed.
- **Colour is both sports' colours at the ends of the dark stage**, the one card with a graded field: a week is of both, and white lines would say neither. §14o's flat field stands for the rest.
- **For the share picture and nowhere else.** The month's and the year's recap have no single week and keep their figures. The card's public page keeps its words and figures too: the sessions and their minutes are never sent (`sharedCardShare.ts` lists what is).
- **Plain lines, no mask, gradient or filter found by an id** (`weekPrint.ts`): the picture is a copy of the DOM, where one may not be found.
- **Kept**: Story and Square, the four backgrounds, a switch for each figure, the public link. A sport the week had none of is left out, where it read "0km".

### 14bg. Your week (owner, 26 December 2026)

The last of the 23 agreed screens. The usual week was edited in "Edit weekly layout": seven small cards that changed each time they were tapped, under "Tap any day to cycle through Rest, Lift, Run, Both".

- **Seven tall days, each with its wash, icon and word**, Monday first; a day with both is half of each colour. They are ours, in the other designer's shape. Home keeps its own compact week.
- **Choose a day, then what it is**: Rest, Lift, Run or Both, on the app's one selector. The chosen day has a plain outline in the text's colour, so a choice never reads as lifting. It opens on today. No line explains it.
- **Three numbers: Lifts, Runs, Active days**, and once a change is made what each was ("3 → 4"). Active days took the place of the count of Both (agreed): a day with both is one of them. The chosen day says "Was rest".
- **One button, which says what it does**: Done, Save changes, or Review changes. Reset is beside the close button once there is something to undo.
- **A new number of lift days is said before it is a surprise**: "Four lift days need a new lift plan. You’ll check it before it’s saved." The sheet opens up for it. Seven is refused as before, in words that say what to do.
- **The review is the sheet's second step**, with the week, the days that changed outlined, and what changes line by line, the lift plan's name included. "Save and rebuild" there is the one confirmation: it was a second box over the first, and from the weekly review a third. A plan whose name stays the same is "New Full Body".
- **Motion**: the outline glides, the day swells to 1.03 and settles, one icon gives way to the next, the numbers roll. One tick for a change, none for the same day tapped again.
- **Kept, not drawn**: a week changed from the weekly review's reset is always reviewed, and says it is for every week; "Your plan changed while this was open"; saving, which holds the week still; a save that failed, which keeps the draft; a stored week of seven lifts, which opens and closes.
- **Unsaved changes are asked about before they are dropped from either way in.** From Your plan they were dropped without a word. "Keep current week" says it itself, so it does not ask.
- **Large text**: a day has room for its letter and icon, and the numbers become rows. On the narrowest phone at double size the buttons scroll with the page.
- `BottomSheet` gained `backLabel`: a chevron before the title, for a sheet's second step.

### 14bh. A Circle shows its week (owner asked, 1 January 2027)

"One of the most lackluster features." A Circle asked for a check-in and then showed a list of who had checked in, so a Circle whose people were all training looked empty. Drawn first, from the layout Together has.

- **Who trained, without anyone saying so.** The sheet opens on everyone's sessions against everyone's plans ("13 of 17"), a bar with a cell a session in its sport's colour, and a row a person: the week's seven days with a run's circle and a lift's diamond on the ones they trained, and one short line ("Ran today", "2 of 4 done"). Never a weight, a distance or a time.
- **It ranks nobody.** You are first and the rest stand in the order they joined. The one figure is everyone's.
- **One hand a person a day**, for someone who trained or asked for a push. Given, it fills with a tick, as props do on a post (the drawing had a plain tick).
- **"How's your week?"** has three answers, On track, Want a push and Easy week, and a second tap takes one back. There is no weekly question and no form.
- **The row on Together says the day**: a meet-up today or tomorrow, else who trained or wants a push, else what it always said. Faces lead it, a thin bar shows the week, and its one next step is a cheer.
- **A Circle of one shows what it will be**: two friends' places under your own row, over Invite someone. It names nobody and counts nothing that has not happened.
- **A finished session says what it did for the Circle**, on the finish screens: the bar with it in, and one cheer to send. It takes the props prompt's place for someone in a Circle, so there is still one card about other people there.
- **Your days can be switched off** in the sheet's upkeep. Your row then says "Days not shown", and the count leaves you out.
- **At large text** the days go under the name, in the same columns as their letters.
