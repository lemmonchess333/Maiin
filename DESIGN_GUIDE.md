# Tropos Design Guide

> **Living reference.** Read this before touching anything visual. Historical
> rationale, DS1–DS11 sweeps, and dated owner calls live in
> [`docs/DESIGN_DECISIONS.md`](./docs/DESIGN_DECISIONS.md). Illustration and
> photography rules live in [`docs/ART_DIRECTION.md`](./docs/ART_DIRECTION.md).
> Open `/dev/ui` in dev/test builds to inspect every core primitive in light,
> dark, and enlarged Dynamic Type.

## How this guide works

Tropos is a warm, iOS-inspired fitness app: a light and a dark theme of equal
standing, the phone's own until a person picks one, neutral chrome, five domain colours that sit on the person's own data,
two font families, and one clear hero per screen.

- **Fixed floors (never traded):** 44 px touch targets, WCAG AA contrast,
  readable text (16 px body, 12 px labels, 11 px `text-caption` floor),
  Reduce Motion, Reduce Transparency, light and dark parity, and full support
  for 1,000+ user states (first-use, sparse, lapsed, offline, error).
- **House style (movable as a system):** Everything else below is the active
  default. To improve a pattern, update the system and this guide (plus its
  guard test) in the same change. Never introduce a one-off look on one screen.

---

## 1. Source of truth

| File                                                                        | Owns                                                                                                                                                                |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/index.css`                                                             | Canonical HSL theme tokens (`:root` + `.dark`), Tailwind `@theme` bridge, typography scale, `card-shadow`, `surface-flat`, `chip-edge`, `track-cut`, link utilities |
| `src/styles/tokens.css`                                                     | `--ds-*` shadows (light + dark), spacing/type vars, transition tokens                                                                                               |
| `src/lib/theme.ts`                                                          | `THEME` JS constants (charts, SVG, inline styles); theme-aware macros via `src/hooks/useMacroPalette.ts`                                                            |
| `src/lib/motion.ts`                                                         | Curves (`EASE_*`), springs (`SPRING_*`), and durations (`DURATION_*`)                                                                                               |
| `src/styles/components.css`                                                 | `.ds-card-interactive`, `.ds-input`, `.bottom-nav-frost`, `.pressable`                                                                                              |
| `src/styles/animations.css`                                                 | Skeleton shimmer/pulse, live ring pulse, global reduced-motion reset                                                                                                |
| `src/components/ui/`                                                        | Shared React primitives (inspected live at `/dev/ui`)                                                                                                               |
| `src/lib/__tests__/designSystemInvariants.test.ts` & `motionCurves.test.ts` | Automated design-system & motion guardrails                                                                                                                         |
| `docs/ART_DIRECTION.md`                                                     | Shared craft and per-family rules for all 9 art/photo families                                                                                                      |
| `docs/DESIGN_DECISIONS.md`                                                  | Chronological archive of DS1–DS11 and dated owner calls                                                                                                             |

Never re-declare an existing colour, radius, shadow, or curve. Never paste hex
or coloured `rgba()` into components.

---

## 2. Colour system

### Semantic meanings (closed palette)

| Meaning                   | Tailwind / CSS token                                                                               | JS (`THEME`)                          | Use                                                                                                                                      |
| ------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **Chrome (neutral)**      | `bg-primary`, `text-primary`, `bg-primary-strong`, `text-primary-foreground`, `--segment-selected` | `THEME.chrome.*`                      | Selection, focus rings, switches, links, generic actions (`Save`, `Done`, `Follow`, `Upgrade`), and a screen's one full-width filled CTA |
| **Lifting**               | `bg-lifting`, `text-lifting-strong`, `bg-lifting-fill`                                             | `dataColour("lifting")`               | Lifting data, active muscles, rest ring, lift controls, brand mark & drawn lift art                                                      |
| **Running**               | `bg-running`, `text-running-strong`, `bg-running-fill`                                             | `dataColour("running")`               | Running data, live run HUD/route, run CTAs (`Button` `sport` / `sport-tinted`). Never "slow" or "error"                                  |
| **Nutrition**             | `bg-nutrition`, `text-nutrition-strong`, `bg-nutrition-fill`                                       | `dataColour("nutrition")`             | Calorie ring, food composer focus, camera icon, food CTAs                                                                                |
| **Hydration**             | `bg-teal`, `text-teal`, `text-teal-foreground`                                                     | `dataColour("teal")`                  | Water tile and hydration progress                                                                                                        |
| **Achievement / PR**      | `text-achievement-strong`, `bg-achievement-bg`                                                     | `--achievement`                       | New bests, PR trophies, longest streak only                                                                                              |
| **Done / Positive**       | `text-success`, `text-success-strong`, `bg-success-bg`                                             | `THEME.semantic.positive` (`#4DB872`) | Completed ticks beside neutral copy (never PR); green words only on a request just accepted, §14bb                                       |
| **Warning / Destructive** | `text-warning`, `bg-warning-bg`, `bg-destructive`, `text-destructive`, `bg-destructive-bg`         | `THEME.amber`, `THEME.danger`         | Warning banners / errors & destructive actions (always with icon)                                                                        |

### Colour rules

- **Colour lives on data, not chrome.** Everyday screens keep colour to <= 8%
  area on dark and <= 15% on light, with one leading domain hue and at most
  three hues. A screen's largest patch of colour is user data (ring, segments,
  route, lit muscles), never a generic button. The photograph behind a day's
  session on Home and Train is outside the budget: its colour is skin,
  clothes and light on a dark ground.
- **A sport's colour is a pair, one per theme.** Dark's soft purple, coral,
  orange and teal (`#7B72E9`, `#D4637A`, `#D9884E`, `#52A3BD`) read as faded on
  white, so light has its own (`#6F61EF`, `#E43F66`, `#D95300`, `#006C9E`), each
  3:1 or more on a white card, on the page and on a grey track
  (`tokenContrast.test.ts`). In the DOM and in SVG take the class, or
  `dataColour(name, alpha)` where the code needs a string: both follow the
  theme. `THEME`'s hexes are dark's, for a canvas, a share card, map paint, a
  video and a Live Activity. Never glue an alpha onto a hex (`${hex}1f`).
- **Filled `bg-primary` pairs with `text-primary-foreground`**, never
  `text-white` (dark-mode primary is near-white). Small domain text (< 24 px)
  uses `-strong` tokens (`text-lifting-strong`, `text-running-strong`,
  `text-nutrition-strong`) to clear 4.5:1 AA.
- **Macros use one unified warm Nutrition hue via `useMacroPalette()`**
  (`accent`: `#D9884E` dark / `#D95300` light for all labelled individual
  protein, carbs, and fat progress bars, sparklines, and swatches; `text`:
  neutral foreground; `icon`: neutral `muted-foreground` grey). Multi-part
  stacked/donut charts without inline segment labels
  (`MacroDistribution`) take `split` — a 3-step monochrome luminance ramp
  inside the same warm Nutrition hue (`#D9884E` / `#F5D2B0` / `#A85924` dark;
  `#A03D00` / `#E5752A` / `#4A1C04` light).
- **Data scales:** Finished run route/splits use `THEME.routePace` within
  coral (`#A8344F`, `#D4637A`, `#EDA8B7`). HR Zone 5 uses `THEME.hrZoneMax`
  (`#CD1D93`). A split's bar runs out from the run's own average, right
  for faster and left for slower (`run/PaceBar.tsx`): from zero, every bar
  of a steady run is the same length. A chart names its lines: the heights
  or loads they stand at beside them, and where it starts and ends under
  it. A control on a run's map is `run/MapDisc.tsx`, a 44 px card disc,
  and a map a page opens on reaches the top edge. The live pace bar has no scale: it says fast or slow in
  words, and its target range turns coral while the runner is inside it.
  The flyover's line is not a pace scale: coral, cream behind the runner,
  and gold for the fastest kilometre only (`LINE` in
  `src/lib/flyover/light.ts`).
- **Surfaces:** Dark is a `#0E0E11` page, `#1F1F24` card, `#28282E` raised
  and `#F4F4F6` text (`#17171B` is the frost behind the tab bar, not a card). Light is white cards on a cool
  near-white page, as iOS groups a list. A grey surface inside a card
  (`bg-muted`) is see-through grey in light, so it reads on a card, on the
  page and on a tint alike; where it must cover what is behind it, use
  `hsl(var(--muted))`. Always verify both themes. Every colour dark mode has
  is pinned (`darkUnchanged.test.ts`), so a change to light cannot move dark
  by accident; a change meant for dark changes the pinned file with it.
- **A white card holds rows, not grey boxes.** Two or more figures that belong
  together are rows with a hairline between them, or figures side by side; the
  one picked over a chart stands on a 2 px bar of ink. A grey ground inside a
  card is for what you can press or have picked. A plain fact ("Logged 27 of 30
  days") is a line of words.
- **An outline means "type here".** A field and a number box have the one 3:1
  edge (`FIELD_EDGE`, `border-control-edge`). A labelled button is a grey plate
  on a white card and a white one on the page or a sheet, with no outline:
  its word is what identifies it. The ground sets which (`QUIET_PLATE`), so a
  call site never says; an unpicked loose chip is the same plate. Two screens
  are the exception, on the owner's choice of 25 December 2026: a workout's
  buttons and the empty box of a set not done (§14au), and Together's Join
  challenge (§14as), keep their outline (`SECONDARY_ON_CARD_EDGE`).
- **Picked looks one way.** On a track (`SegmentedControl`), a round pill of ink with
  the page's colour on it, in both themes; over a figure or a chart that is the
  screen's own (Progress's range), the quiet grey pill (`pill="quiet"`), so the
  control is not the brightest thing there. In a list of options, `optionTile(picked, on)`
  with an `OptionMark`: a white tile with a solid line and a filled mark.
  Not picked, it follows what it stands on, which every call names: white on
  the page (`"page"`: setup) and on a sheet (`"sheet"`),
  which is the page's own grey, and grey only inside a white card or dialog
  (`"card"`). A loose chip is a filled pill (`FilterChip`), the quiet plate
  before it is picked (over the exercise picker's long list it is ink with a
  tick, §14ax), and the day you are on in a
  week is a disc of ink. Never a sport's tint: it
  says "running" where it means "chosen". The two Pro plans are the exception
  the owner kept (25 December 2026, §14at): outlined cards with a radio that
  fills (`PlanPicker`).

---

## 3. Typography

**One face on every screen, a second only on pictures** (never add a third):

1. **Barlow** (`src/styles/barlow.css`, 4 static weights `400 / 500 / 600 / 700`,
   `font-synthesis-weight: none`), in our own build of it: Regular's stems a
   sixth heavier, a wider word space and a "×" that stands apart, so "80 kg × 8"
   reads as three things at 13 px. Change the build
   (`scripts/fonts/build-barlow.py`), never the files. It sets all UI copy, inline
   numbers (`font-mono`), and every figure that stands alone
   (`font-figure`), from a tile's to the largest: the live run,
   the 3-2-1, a circuit, a hold, a rest, the flyover and a finish
   (`.ds-display-figure`, `54–120 px`, `700`, upright).
   `--font-weight-extrabold` maps to real `700`.
2. **Archivo**, wide, heavy and slanted — **words over a photograph** (Home's
   and Train's session name, a recap's month, a week's name in its review and
   beside its photograph on Home, `.photo-hero__title`, an 11 KB static cut in
   `src/styles/archivo-cover.css`), **share cards** and **3D medals**. Never a
   clock, a count or a control: on those it made one workout look like four
   apps (`docs/DESIGN_DECISIONS.md` §14af). `typographyScale.test.ts` lists
   the files that may set it.

### Type scale (additive Dynamic Type)

Body (`17px`) and smaller scale proportionally with iOS text size (`1×–2×`);
headings (`text-h3`–`text-display`) and `text-xl`–`text-5xl` scale additively
(`calc(1rem + Npx)`) so large figures never overflow 320 pt screens.

The small steps are 13, 15 and 17, one up from the 12, 14 and 16 they were
(24 December 2026): iOS sets its own captions, lines and body at these sizes,
and Barlow's letters are narrower than the system's. The screens whose
earlier layout the owner chose keep the 12, 14 and 16 (`compact-type`, 25
December 2026, §14as to §14av): Together, the Pro offers (the trial offer, the
Pro page and its sheet), a workout, and Settings, Nutrition. The larger steps
wrapped their words and pushed them off the first screen. No other screen
takes it.

| Token          | Base size | Line-height | Role                                                        |
| -------------- | --------- | ----------- | ----------------------------------------------------------- |
| `text-display` | 48 px     | 1.00        | Hero KPI figures                                            |
| `text-hero`    | 36 px     | 1.08        | Train's session card, a race's hero                         |
| `text-h1`      | 32 px     | 1.125       | Page titles (`PageShell`, setup), Progress's figures        |
| `text-h2`      | 25 px     | 1.20        | Secondary hero titles (Train Up next)                       |
| `text-h3`      | 20 px     | 1.25        | Page section headings (`SectionHeading` `page`)             |
| `text-body`    | 17 px     | 1.40        | Body copy, card/sheet headings (`SectionHeading` `compact`) |
| `text-small`   | 15 px     | 1.40        | Secondary copy, meta lines, chips/segments                  |
| `text-micro`   | 13 px     | 1.385       | Captions, `SectionLabel` (caption), HUD labels              |
| `text-caption` | 11 px     | 1.35        | Hard minimum floor — dense numerals/units only, not prose   |

### Weight, casing, and numbers

- **Weight ladder:** `700` page/hero titles, the 20 px section headings
  (§14ba) & everyday figures · `600` card headings, row names, buttons, pills,
  selected tabs · `500` small-text emphasis
  only (`text-sm` / `text-xs`, **never above `text-base`**) · `400` body &
  quiet meta. Never mix `700` and `800` in the same tier.
- **A size carries its own line height and tracking.** `tracking-tight` and
  `leading-tight` are not written beside one, and Tailwind's `text-lg` is not
  used: 17 px is `text-base`, 20 px is `text-h3`. Three figures and names on the
  screens the owner kept stay at its 18 px: a workout's weight and reps,
  Nutrition's two burn figures and the weekly challenge's name
  (`designSystemInvariants.test.ts`).
- **Sentence case everywhere.** Spaced uppercase (`uppercase tracking-*`) is
  not used in UI chrome. Units keep their symbol casing (`km`, `kcal`, `kg`).
- **Numbers & units:** a figure that stands alone is `font-figure`, and one
  inside a line is `font-mono`, at the words' weight. Digits keep their own
  widths; `tabular-nums` goes with either face where a number moves (a clock,
  a count) or stands in a column (a set table, splits, an axis). Units
  inside a figure step back to `font-sans` (`81.7 kg`, `250 ml`; food grams
  stay unspaced `128g`). Keep number + unit together (`whitespace-nowrap` /
  `keepTogether()`).
- **No em dashes on screen.** Use a full stop, colon, or middot (`·`). Bare
  `—` for an empty value is allowed (`emDashCopy.test.ts`).

---

## 4. Spacing, radii, and elevation

### Spacing rhythm

- **Page gutter:** `px-4` (16 px). Bottom clearance uses `--page-bottom-pad`
  (plus `var(--mini-bar-height, 0px)` for sticky bars and toasts when a live
  session is active). Respect `--safe-top` / `--safe-bottom`.
- **Card padding:** `p-4` hero/standard, `p-3` compact tile.
- **Vertical stacks:** `space-y-1 / 2 / 3 / 4` only — no half-step stacks
  (`space-y-0.5 / 1.5 / 2.5`, enforced by `designSystemInvariants.test.ts`).
- **Icon containers:** a round `TintedIcon`: 40 px (icon 20) at the start of a row,
  48 px (icon 23) at the head of a card. Its wash says what the row is about,
  coral a run, purple a lift or the streak, orange food, teal the body and
  water, amber something waiting, green something done; plain for the rest. A
  page of six colours says as little as a page of none, so a row with no domain
  stays plain.

### Radius scale (3 UI tiers)

Tailwind's `--radius` curve in `src/index.css` maps cleanly to three everyday
tiers:

| Tier               | Class          | Computed | Use                                                                                               |
| ------------------ | -------------- | -------- | ------------------------------------------------------------------------------------------------- |
| **Card / Sheet**   | `rounded-2xl`  | 22 px    | Standard & hero cards, a Settings group, sheets, dialogs                                          |
| **Control / Tile** | `rounded-xl`   | 16 px    | Inputs (`.ds-input`), compact tiles, inset callouts (`rounded-lg` 10 px for dense inner elements) |
| **Pill / Chip**    | `rounded-full` | 9999 px  | Buttons, chips, segmented controls, status pills, icon buttons, toggles, avatars                  |

Do not invent arbitrary `rounded-[...]` radii for cards or buttons. Exceptions
are geometric only (2–3 px chart bars, concentric `SegmentedControl` inner
pills, hardware device mockups, website frames).

### Elevation ladder (tokens only)

A light card is told from the page by a hairline and a soft shadow, both
neutral and both in one token, never by a tinted rim. With Increase Contrast
on, it is a solid line and no shadow. One line stands between two rows:
`row-divider`, half a pixel in light, from where the words start to 16 px short
of the card's edge. Together's lists keep a line from edge to edge
(`divide-y`, §14as).

A Settings page is groups of rows and nothing else (`SettingsGroup`,
`SettingsItem`, `SettingsRow`), 24 px apart, each group under its heading. A
row that opens a page of ours has a chevron right; one that opens under itself
has a chevron down; one that leaves the app has none. A row can open something
and carry a switch: its words are the button, their chevron stands just before
the switch, and the switch keeps its own tap (Notifications, §14ba). A row with
an icon is 68 px, its line runs from edge to edge under the icon, and one
choice with its own heading stands on the page with no card round it
(`SettingsChoice`). What a page is for comes first and largest. A mistake is said under its field, not in a toast
(`settingsRows.test.ts`).

Nutrition is the exception, kept as it was before the light pass (owner, 25
December 2026, §14av): the calculator's card, then one card holding the goal
weight, the sum it sets, the macros and the override, in quiet inner panels,
16 px apart and at the smaller text steps (`compact-type`, `SettingsSection`'s
`compact`).

A sheet that sets how much of a food was eaten says what that comes to first:
`PortionFigures`, the calories large with the three macros named under them, and
the amount below in a field that holds its unit (`FigureField`,
`PortionAmountField`). A food from search, a scan's result, Log again, Copy to
another day and a recipe all use it. A name the pantry already holds is refused
under the name (`FoodNameField`). A group on a sheet is `SHEET_TILE`, a white
card in light: the sheet is the page's grey, and a grey box on it cannot be
seen.

Shadows flip automatically between light drop-shadows and dark lit rims
(`tokens.css`). Never use raw `shadow-card` (Tailwind no-op trap) or ad-hoc
`shadow-[...]` drop shadows.

| Depth                | Utility / Token                                                     | Use                                                                            |
| -------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| **Hero card**        | `card-shadow` (`--ds-shadow-card`)                                  | Primary hero card per screen (allowlisted in `designSystemInvariants.test.ts`) |
| **Secondary card**   | `surface-flat` (`--ds-shadow-flat`)                                 | Everyday interactive cards and compact tiles                                   |
| **Floating / Modal** | `--ds-shadow-elevated` / `--ds-shadow-nav`                          | Popovers, dialogs, sticky bottom bars, bottom nav capsule                      |
| **Inset / Edge**     | `chip-edge` (`--ds-shadow-chip`), `track-cut` (`--ds-shadow-track`) | Dark-mode chip rims and recessed progress tracks                               |

**A card may carry a light of its own, one to a screen** (§14ba): a soft wash in
one corner, amber on the card that is waiting for the person
(`AttentionCard`), purple on one that shows the app at work (`card-light`).
Three pages, checking the inbox, the health agreement and Your streak,
have the purple behind their top (`page-light`). Never on a card of the
person's data.

**Two details have a light behind them** (§14bb). The selected point on a
lift’s line and the profile photo (`profile-light`) can each have a soft light,
with at most one per screen. Keep muscle maps on a plain background so the
colour reads as the muscles worked.

**Progress opens with the comparison itself.** When both lists are available
and most lifts improved, show the count and any running result beside the
muscle map. Use neutral type, label the time window, and give each result
once before the detailed comparisons. Stack the map below at larger text
sizes. The loading state reserves the same space.

**A run is a circle and a lift is a diamond** wherever small marks stand for
sessions (`SportMark`), the diamond inside a circle for a day with both. The
shape says it without the colour (§14bb).

**A chosen point stays chosen** (§14bb). On a chart that opens what it draws, the
page's own figure and words follow the point, nothing pops up beside the finger,
and it is still chosen when the finger lifts. A tap or a finger along it, a tick
at each one crossed: `useSlideChoice`, for a lift's sessions and a profile's
weeks alike.

**A page of several reads shows each as it lands** (§14bb). Every row and card
waits for its own data, in its own grey shape (`LineBar thin` on the flat page),
and fades in where that shape was (`part-in`); nothing under it moves. A
sentence that speaks for two reads waits for both. A read that failed is said
where its figures would be, with Try again, and past 15 seconds "Taking longer
than usual" with Reload. Its figures are a dash, never a nought.

**A question about what is counted or who sees something has equal answers**
(§14bc): `AnswerRows`, a row each with its icon and what it will do, none filled
or pushed. The one tapped keeps its light, and ticks once what it does is done.
On a finish page the outcome is then one line where the answer was given
(`FinishSaid`), with Undo at its end where there is one.

**A map is dragged under what is being placed on it** (§14bc), which stands
still in the middle (`ZoneMap`). A circle on a map is always to the map's own
scale: coral and soft for how sure GPS is, the page's ink for a place the person
chose.

**A dark part of a light page** carries `dark on-photo on-stage` (§14bc): the
tokens are said again inside it, which `dark` alone does not do.

Glass (`backdrop-blur-*`) is restricted to floating chrome over scrolling
content (bottom nav capsule, sheets, toasts) — never data cards — and must
always pair with `transparency-reduce:backdrop-blur-none` plus a solid
`transparency-reduce:bg-*` fallback. In light the tab bar is a plain frost with
a flat grey lens, and a page's collapsed header is the page's own colour: the
dome, rim and refraction are dark's. A toast is dark in both themes, and the
scrim behind a sheet only dims, 30% in light and 45% in dark, with no blur.

---

## 5. Motion & haptics

### Curves, springs, and durations (`src/lib/motion.ts` & `src/index.css`)

Everything that moves uses one of four curves, two springs, and four named
durations (pinned by `motionCurves.test.ts`):

- **Curves:**
  - `EASE_OUT` / `ease-out` (`0.23, 1, 0.32, 1`) — arrivals and touch responses (Tailwind default)
  - `EASE_MOVE` / `ease-move` (`0.77, 0, 0.175, 1`) — on-screen element repositioning
  - `EASE_DRAWER` / `ease-drawer` (`0.32, 0.72, 0, 1`) — sheets and edge panels
  - `EASE_OVERSHOOT` (`0.34, 1.56, 0.64, 1`) — rewards only (never controls)
- **Springs:** `SPRING_SNAP` (hand-moved settling, no bounce) · `SPRING_POP`
  (reward landing, small bounce) · `SPRING_PLATE` (a thing put on or ticked: a
  plate on the bar, a swap that stays).
- **Durations:**
  - `DURATION_INSTANT` (`0.08s`) — immediate micro-swap / press response
  - `DURATION_FAST` (`0.15s` / `--ds-transition-fast` / `duration-150`) — controls, chips, press states
  - `DURATION_BASE` (`0.25s` / `--ds-transition-normal` / `duration-200`) — standard panels, banners, reveals
  - `DURATION_SLOW` (`0.35s` / `duration-300`) — hero transitions, ring/bar swaps
  - A sheet rises in `0.5s` on `ease-drawer`, vaul's own, and then follows the finger.
- **Under a finger** (`buttonClasses.ts`, all in 120 ms): a card gives 2%
  (`PRESS_CARD`), a button 3% (`PRESS_BUTTON`), a round button 5% (`PRESS_ROUND`),
  and a card that is a photograph also darkens by 12% (`PRESS_PHOTO`).
  Settings' pills ask for a lighter one, 1.5% in 80 ms (`refinedPress` on
  `SegmentedControl`).

**Motion rules:**

- Name transitioned properties explicitly (`transition-colors`, `transition-transform`) — `transition-all` is banned.
- Every Framer `m.button` must carry `data-motion-driven` (`motionDrivenButtons.test.ts`) so global CSS button transitions do not fight Framer frames.
- State arriving on initial mount stands still (`PageShell` uses `initial={false}`); animate changes caused by user action or content replacing a skeleton (`ArrivalFade`). Charts animate once per visit via `useChartEntrance` (never Recharts' rAF loop).
- Honour `prefers-reduced-motion`: gate opacity, `pathLength`, stroke offsets, and count-ups with `useReducedMotion` / `useMotionSafe`.

### Launch and Home

Use the same rounded T as the app icon. The stem pushes the bar up once
with a soft violet light at the join. Keep the artwork large through the
first part of the turn, then land on the 22 px mark before the Home date.
Match the header text over the photograph, white on dark and near black
in daylight. Sport colour goes on the session. This holds on lift, run,
mixed and rest days. Never add a loading delay for the animation.

Fade in place with Reduce Motion. A screen that cannot show Home never
waits for the mark. The diary can finish loading after the training card
is visible. Keep the original full-page timing for comparisons.

### Rest, recovery and progress

- **The rest on the Lock Screen** draws the dial as a still, segmented rim with the system clock inside it. In the app, only the clock reveals the presets and Undo, and the last of its 90 rays goes dark at zero.
- **Shorter lift** keeps the drawings in place while the set bars and selector travel for 335 ms. The solid pill clips a second copy of its labels so they stay legible as it moves. Only the original labels enter the accessibility tree. Wrapped controls keep their usual layout.
- **Progress → Body** keeps dated chest, waist and hip entries private to the account. Only draw bands for readings the person entered. A chart selection sticks to a date until changed. Latest returns to the most recent reading. Respect the hidden weight preference throughout.
- **First week** uses the first lift medal after a successful save. Its 540 ms reveal and 850 ms reflection play once per appearance. Weekly review fans out the actual session covers over 610 ms with 55 ms between starts, then settles them into the row in 550 ms.
- **Social** keeps dates on the race photographs in Together. A race opens on its full photograph, with the date under the countdown. Keep member photos on their own posts. Open the photograph in 450 ms and change its tab in 300 ms. Use the hand for Props and keep Cheer anonymous. With reduced motion, show the result immediately. Posting from the Spaces feed names the destination, and a draft shows the workout summary its post has under the Spaces’ cards. Circle sharing previews only the completion and an optional note, with the chosen Circle on the button.

### Training, diary and sharing interactions

- **Lifting.** Carry the loaded Home photo into the 47 px workout header when there’s room. Keep the handoff still with Reduce Motion. The progress strip counts working sets. Supersets show both loads and the current round. Between sets, expand the compact timer into a 90-mark dial. Pause holds the remaining time. Collapse and corrections preserve the clock. Skip ends rest and Undo reverses the set. Hide lifting details also hides the Lock Screen photo and suppresses spoken details.
- **Running.** The voice preview pairs a transcript with Stop. The interval clock drives the cue, phase, track and countdown. Use coral for work and teal for recovery. The phase text changes over 205–225 ms and the marker settles in 375 ms. Keep a selected effort after release, with a 285 ms transition. Compare equal, reliable efforts only. The return sheet has a 2.18 s sunrise, 320 ms outline and 578 ms photo change. Reduce Motion shows the final state.
- **Today’s plan.** Session length is a preview. Show the exercises and working sets before starting a shortened lift. Keep paired movements together. A dated run move shows its destination’s sessions and checks for conflicts. Recurring changes stay in the weekly editor.
- **Food.** Keep the dial, week, macros, composer, combined log and tabs in place. Separate the barcode label reference from the actual serving. Give the moving gram scale a fixed pointer, presets and direct input. A meal copy starts with nothing selected. Price the selection against the destination date. The glass and list select the same drink by receipt ID. Four-second Undo restores that receipt on the original date.
- **Lifting feed posts (owner, 29 December 2026).** Start with the author, title and caption. On ordinary lifting posts, lead with a compact purple volume summary and the exercise rows, without instructional artwork. For a recorded personal best, put the gold figure and corresponding released exercise drawing after the caption, before the same session summary. Only fold an exercise row into that hero if its stored first-set figures match the best exactly and its comparison and set count remain available; retain distinct sets and superset labels. Keep the routine action next to the remaining-exercise link and Props labelled, with the existing comment, save and share actions. Full post, run, hybrid and circuit layouts keep their existing specialised presentation.
- **Social.** Keep one last-visit boundary while reading a feed. The Feed’s Spaces draw one card for each Space: its photo and name, who trained today, its week, then its newest post with no card of its own. Say who trained only from sessions that were read, and leave the line out when there is nobody else to name. Use a race’s own destination for its page and only the person’s attachments for their post. A saved post is a private reference on this device. Confirm access before drawing it again. A reply stays with its parent, including through retries. The running best print uses the same freshly rendered 1080 × 1350 PNG for preview and export. Use Archivo Cover for the distance and finish time in this share card. Its controls stay in Barlow. Omit a comparison if the prior record is ambiguous.

### Haptics (`src/lib/haptic.ts` & `TroposHapticsPlugin.swift`)

- Use semantic patterns only (`"select"`, `"light"`, `"medium"`, `"heavy"`, `"success"`, `"warning"`, `"error"`, `"split"`, `"setLogged"`, `"newBest"`, `"restOver"`, `"finish"`). Never pass raw millisecond numbers or arrays.
- `light` is for a value that changed or a thing that was saved. A tap that opens another page is silent, whatever its call site asks for (`haptic.ts` drops it): the page arriving is the answer.
- The person chooses how much plays (`hapticsPreference.ts`): all of it, the key moments (every shape in `SIGNATURES`, and `"error"`), or nothing. So a moment that must be felt has a shape there, and is not a `"success"` or a press.
- Native iOS pre-warms `light` and `selection` UIKit generators on plugin load.

---

## 6. Component primitives

Use `src/components/ui/` primitives instead of hand-rolled markup (live visual
reference at `/dev/ui`):

- **Actions:** `Button` (`primary`/`neutral`, `secondary`, `destructive`, `ghost`, `outline`, `sport`, `sport-tinted`, `lifting-tinted`, `nutrition`, `nutrition-tinted`; default `md` 44 px, `lg` 52 px; `sm` is 36 px drawn in a 44 px target), `IconButton` (44 px square, requires `aria-label`), `DisclosureSummary` (a `<details>`' own summary, with our chevron; the `<details>` takes `group`), `BackButton` (the one way back from a pushed page: a chevron on the page's margin, with the name of where it goes when there is room; `round`, a 44 px disc, above a Settings page's large title; an `X` only closes something that rose), `ShowAll` (the end of a cut list: "Show all 13 muscles", on the card's left edge), `RunControlButton`, `link-standalone` (with trailing chevron) / `link-inline` (underlined).
- **Surfaces & headings:** `PageShell` (route title at `text-h1`), `Card` (`hero` / `flat` / `compact`), `TintedIcon`, `AttentionCard` (the one card that waits for the person: what is waiting, that it is safe, why, and what to tap; it ticks, one success haptic, and folds away when it comes right in front of them), `ProPill`, `.ds-card-interactive` (on real `<button>`/`<a>` only), `SectionHeading` (`page` 32 px / `section` 20 px / `compact` 17 px), `SectionLabel` (13 px caption).
- **Inputs & navigation:** `.ds-input`, `Select` (`SelectPlate` for a filter beside a search), `Toggle` (`held`: on, and quiet, while the phone stops what it does), `RangeInput`, `SegmentedControl` (pill track default; `size="sm"`, 36 px drawn in a 44 px target, wherever it switches a view, its words never cut: a longer one takes more room, and a row too short wraps; and the 52 px one only for an answer in a form; `emphasis="solid"` Food meals, `emphasis="tabs"` secondary tabs).
- **Overlays & feedback:** `BottomSheet` (editing), `OverlayScreen` (a whole page over the one that asked for it, with no address: Forgot password, Your streak), `Dialog` (portaled modal), `ConfirmDialog` (destructive confirmation with built-in haptics), `ChoiceSheet`, `Tooltip`, `Banner` (`info` / `warning` — transient errors use `sonner` toasts, never a banner).
- **Data & states:** `ProgressRing`, `AnimatedNumber`, `RollingNumber`, `StatFigure`, `MetaLine`, `DotPair` (two facts and a dot, which goes when the second takes its own line), `Spinner`, `EmptyState` (brand hexagon — for no-results/errors only, never Day 1), `ErrorState`.
- **Icons:** what the app is about is drawn by us
  (`src/components/icons/TroposIcons.tsx`); tools and arrows are individual
  `lucide-react` imports. Filled means done, on, or a mark on data; an outline
  means an action. A Tropos icon takes its size from a `size-*` class or `size`
  and sets its own stroke; draw a macro's `filled`, since an outline crowds at
  14 and 16 px. The tab bar has its own set (`TabIcons.tsx`), and the brand mark
  is `BrandMark.tsx`.

  | Idea                       | Icon                                                                                                     |
  | -------------------------- | -------------------------------------------------------------------------------------------------------- |
  | A run; its types           | `RunIcon`; `TempoIcon`, `IntervalsIcon`, `ProgressionIcon`, `HillsIcon`, `LongRunIcon`, `RaceIcon`       |
  | Shoes (never a run)        | `ShoeIcon`                                                                                               |
  | A lift; kit                | `LiftIcon`; `PlatesIcon`, `RackIcon`, `KettlebellIcon`, `PullUpBarIcon`, `TreadmillIcon`, `SuitcaseIcon` |
  | Other training             | `WalkIcon`, `BikeIcon`, `SwimIcon`, `RowIcon`, `SkiErgIcon`, `EllipticalIcon`                            |
  | A rest day                 | `RestIcon`                                                                                               |
  | Food; protein, carbs, fat  | `FoodIcon`; `ProteinIcon`, `CarbsIcon`, `FatIcon` (or `MACRO_ICON` in `macroIcons.ts`)                   |
  | Water, body weight, streak | `WaterIcon`, `BodyWeightIcon`, `StreakIcon` (`StreakFlame` for the number's flame)                       |
  | Props (never a flame)      | `PropsIcon`, `filled` in the text colour once given                                                      |
  | AI only                    | lucide `Sparkles`                                                                                        |
  | Pro                        | lucide `Crown`                                                                                           |
  | A best; a favourite        | lucide `Trophy`; `Star`                                                                                  |

---

## 7. Page patterns & six surface states

- **One hero per screen:** 30–60% of the first viewport, holding the largest
  text, with everything below stepping down. Cards are for things you act on;
  read-only sections sit on the flat page with hairline dividers. No nested
  cards.
- **Home's hero is a photograph** (owner, 22 December 2026): today's kind of
  session, from the top of the screen down behind the header, with the facts,
  the name in Archivo italic, one line of numbers and the one filled button on
  its dark lower half. Words on a photograph sit in `dark on-photo` and hold
  4.5:1 (3:1 for the title) over its brightest spot, which
  `homePhotos.test.ts` measures. In light mode it is a daylight photograph
  with dark words (§14bd); a session with no daylight partner yet keeps its dark
  one whole, never brightened by a filter. What may be in the picture:
  `src/assets/home/README.md`. A workout under way takes the hero over: the set
  to go back to with its drawing, the count, the time, and Resume.
- **Train shows the same session the same way** (§14ad): Home's photograph as
  a card under the week, with the same name, line and button. One photograph a
  screen: a double day's second session is the small washed card with its
  drawing. The exercise rows keep their drawings, which show what a photograph
  cannot: the muscles at work. Another day's photograph fades in over the one
  before it (240 ms) while its words come in from the side; the card itself
  stays up.
- **Run finishes** lead with the route when there is one. A run without a
  map and the final reward of a plan use the same short photo card as Train.
  Keep the date, time and title on the photograph, with the result immediately
  below. A plan reward keeps its route below the reward.
- **Weekly Review** uses three distinct session photographs, in the same
  order on Home and in the review. Keep a later session's own photograph
  available when choosing an alternative for a repeated lift or run.
- **Between sets** uses the large lilac dial and the paired `--ds-dial-*`
  colours. The marker follows the countdown. Keep the 15-second controls and
  pause under the clock, and the editable logged set below those controls.
- **The rest bar and its sheet** are the workout's own parts (§14af): "Rest"
  in the small grey over its clock, Skip rest and Undo set in the one button
  shape, and the line along the card's foot, cut to its corners. A rest is
  written as a clock whatever its length ("0:45"), on the bar, its button and
  its sheet; a hold keeps "45 s". One control has one text size.
- **Rest day** keeps its photograph. Take a minute guides six breaths on the
  selected landscape. Changing scenery pauses the exercise. Keep the prompts,
  time and controls available with reduced motion.
- **An offer about the week is one row** (`OfferRow`): what is offered and a
  chevron, on a white card. The reason, the yes and "Not this week" are in the
  sheet it opens. A tinted card with its own buttons, between the session and
  its exercises, was louder than both.
- **Striped is not eaten yet** (§14bd). A sheet that asks how much draws the
  day's ring: eaten solid, this portion striped, what is left empty. Hollow is
  planned and filled is done, on the week's bars too. Stripes mean nothing else.
- **A week that can be changed is seven tall days** (§14bg, `WeekDays.tsx`):
  each one's wash, icon and word say what it is, and a plain outline in the
  text's colour says which is chosen. The choice is never a sport's colour.
  A sheet's second step has a chevron before its title (`backLabel`), and its
  one confirmation is on that step, not in a box over it.
- **A shared week is a print** (§14bf): a peak a session, as tall as its minutes,
  on one scale for every week. What a card shares is drawn with plain paths and
  inline styles, never a mask, gradient or filter found by an id.
- **A log is on the page, not in a card** (§14bd): a heading with its total, a
  row for each thing with its picture and its two actions showing, thin lines
  between. Food's holds sessions too, in the same line of time and quieter.
- **A choice that stays has a thin edge and a soft fill in its sport's colour**
  and a solid tick (`.swap-kept`); one that doesn't is a plain card with an empty
  ring. The button says what the ticks add up to ("Keep 1 swap").
- **Closing a question never loses the work behind it** (§14bd). A sheet that
  opens over a finished workout saves it whichever way it is closed, on the
  answer that changes least.
- **Gold is the standing best.** On an exercise's page one point of the chart
  and one session carry it, not each session that was a best in its day.
- **Live workout & PRs:** Live logging keeps steppers unobstructed at all
  times. Mid-workout PRs fire `haptic("newBest")`, say "Best" under the set's
  tick in gold, and
  show a compact, tap-to-dismiss top-bar pill (`NewBestMoment` `variant="pill"`,
  3.5 s auto-clear); full PR celebration cards appear post-workout on
  `SessionCompleteScreen`.
- **Moments that matter:** Firsts, new bests, streak milestones, and finished
  plans get a full-screen reward; routine saves get a calm summary with art. An
  outdoor run of 1 km or more opens on the flight over its route first,
  skippable from the start (`docs/DESIGN_DECISIONS.md` §14ae).
- **A session under way** (workout, circuit, run): each fact once, only the set
  in hand boxed, the row's buttons one shape, and progress as one thin line on
  the thing it measures (`docs/DESIGN_DECISIONS.md` §14af). A workout keeps
  the layout and the sizes it had before light mode was redrawn (owner,
  25 December 2026, §14au): an empty box for each set to do, the plates for the
  set in hand as the quiet line under the table, and the note whole above the
  button. A circuit shows the move by name,
  large, with "Next" above it in a rest and "Then ..." below. A workout rises
  over the page that started it and goes back down (`WorkoutRise`). A run's
  panel is as tall as what it holds, its buttons never scroll away, and the
  map keeps the runner in the part still showing (§14ag).
- **Setup.** Open on the crew in dark mode and the studio sprinter in light.
  Set the two-line welcome and the first-week photo title in the same Archivo
  cut as Home. Keep the account form, questions and race details in Barlow.
  The signed-out sun or moon previews the other theme during this visit.
  Show the sport drawings on dark tiles, then the lifting goals as a single
  group of wrapping radio pills. Running alone skips these. Let the draft
  week respond to the schedule controls above the fold. Sport icons and
  labels distinguish lift, run, both and rest without colour. Show the
  chapter progress through the questions and leave it off the final photo.
  A week of both sports gets a split photograph. A race keeps its own cover.
  The week’s Edit button returns to the schedule. Keep the photo through
  Save your plan.
- **Mileage medals.** Set the threshold in Archivo Cover and the unit and
  edition in Barlow. Use one, two or three ribbon stripes and stars. The
  board uses the 117 px compact award and the detail sheet uses up to 240 px
  of the full award, both at 4∶5. The trophy shelf uses the coin at 1∶1.
  A threshold crossed on the open board turns the face once against the
  fixed ribbon. The tally and track settle together over 1.27 s. Keep the
  medal visible even if motion is unavailable. Reduce Motion shows the
  final result immediately.
- **Maps:** every map built on the dark basemap calls `dressBasemap`
  (`src/lib/basemap.ts`), which lifts its roads and names off the ground.
- **Wide screens (iPhone Duo):** a touch screen 800 px or wider (`split:`)
  lays a page out in `ui/TwoPanes`, equal halves with the gap on the fold;
  every other page keeps the phone's column, centred. Full-screen layers and
  routes outside Layout clear the side status-bar column with `--safe-left`
  / `--safe-right`. A fold changes classes, never which components are
  mounted. Full rules: `docs/DESIGN_DECISIONS.md` §14aa.
- **Every surface owes six states:**
  1. **First use (Day 1 full):** Lead with the first action and full-size zero
     metrics, not a blank `EmptyState`.
  2. **No results:** Explain what missed and offer a direct recovery action.
  3. **Loading / saving:** Match loaded geometry with `LoadingSkeleton` /
     `Held` / `useRememberedHeight` — never render `0` as a loading state or
     shift layout on arrival. The placeholder is the page's own shape: a page
     pushed over a tab has its own (`RoutePlaceholder`), never the tab's. In
     light a placeholder is grey, a photograph's included, never black. A tab
     opened again within five minutes shows what it showed, live, with no
     placeholder (`sharedStreamRegistry.ts`). Keep the tab still on return.
     Restore its saved position before paint when possible. If the page is
     short while loading, yield immediately to the next gesture or key.
     A phone new to
     the account holds part of its history: the rows it holds are drawn at
     once, and a line that claims the whole ("45 routes", "your longest")
     waits for the server while online (`evidenceReady`).
  4. **Offline / queued:** Claim device durability only where backed by
     `offlineQueue` / save queues.
  5. **Error / interruption:** State what failed, what was preserved, and the
     next safe action.
  6. **Success / correction:** Neutral specific confirmation plus Undo or edit.

---

## 8. Accessibility floors

- **Touch targets:** >= 44 × 44 CSS px on every interactive control with clear
  spacing and `focus-visible` ring (`ring-2 ring-primary ring-offset-2`).
- **Contrast:** WCAG AA (>= 4.5:1 normal text, >= 3:1 large text & UI control
  boundaries) in both light and dark modes. The sum is measured on every
  ground a colour stands on, in `tokenContrast.test.ts` and
  `controlBoundaries.test.ts`. A segment on a track is told by its bold label
  in the text colour, not by its plate.
- **Text:** 17 px body, 15 px secondary, 13 px labels, and an 11 px
  `text-caption` floor for a chart's ticks alone,
  Dynamic Type safe up to 2×.
- **Semantics & keyboard:** Native `<button>`/`<a>`/`<select>`, proper ARIA
  roles/labels, Escape & focus return on sheets/dialogs, Reduce Motion and
  Reduce Transparency honoured everywhere. A page that opens gives focus to
  its h1 and a sheet to its name, with no ring; a feed post is an `article`
  headed by its author.

---

## 9. Pre-flight checklist

- [ ] Only closed-palette tokens (`bg-*` / `THEME.*` / `useMacroPalette()`), no hardcoded hex or coloured `rgba()`.
- [ ] Sport coding intact (purple = lifting, coral = running, orange = nutrition, teal = water, gold = PRs; chrome neutral).
- [ ] Barlow (`400–700`) for every word, number and clock; Archivo only for the name over a photograph, share cards and medals; sentence case, no em dashes.
- [ ] Named radii (`rounded-2xl`/`xl`/`full`), elevation utilities (`card-shadow`/`surface-flat`), and motion tokens (`EASE_*`/`SPRING_*`/`DURATION_*`) with `transition-all` avoided and `data-motion-driven` on `m.button`.
- [ ] Primitives used (`Button`, `IconButton`, `Card`, `BottomSheet`, `Dialog`, `.ds-input`), >= 44 px targets, semantic `haptic(...)`.
- [ ] Verified in **light and dark** mode, Reduce Motion, Reduce Transparency, and sparse/loading/error states.
- [ ] `npm run verify` passes cleanly.
