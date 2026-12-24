# Tropos Art Direction

> **Companion to [`DESIGN_GUIDE.md`](../DESIGN_GUIDE.md).** Every illustration,
> photograph, badge, and vector mark in Tropos belongs to one of the ten
> families below. New assets must match the shared craft rules and their
> family's rules, and record generation prompts / licensing provenance beside
> the source files.

---

## 1. Shared craft rules (all drawn families)

1. **Clean educational clarity:** crisp, smooth forms with soft, even
   studio-style shading and fine dark-charcoal contour lines (`#222226`–`#2E2E34`
   range — dark enough to anchor edges on light `#FFFFFF` cards, never pure
   `#000000` outer ink that merges with the key backdrop).
2. **Pure solid `#000000` generation backdrop for cutouts:** every asset keyed
   through `scripts/art/keying.ts` is generated on pure solid black (`#000000`)
   edge-to-edge with no vignette, floor line, table, cloth, plate shadow, cast
   shadow, frame, or border. The UI surface supplies the ground.
3. **Framing & scale:** square `1024×1024` master canvas, single subject
   centred, filling ~75–80% of the frame with even margins and zero clipped
   edges. No embedded text, labels, watermarks, arrows, or mock UI.
4. **Dual-theme legibility:** every cutout is reviewed at actual rendered size
   on both dark (`#17171B` card / `#0E0E11` page) and light (`#FFFFFF` card /
   `#ECECEE` page) surfaces before release.
5. **Provenance beside sources:** every generated or licensed family stores
   exact prompts, reference hashes, or licence records in a sibling
   `provenance.json` / `sources-*.json`, verified by unit tests (`foodArt.test.ts`,
   `runPoses.test.ts`, `runForm.test.ts`, `audit-form-art.ts`).

---

## 2. The ten visual families

| #   | Family                              | Location                                                                           | Palette & treatment                                                                                                                                                                                                                                                                                      | Primary surfaces                                                   |
| --- | ----------------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| 1   | **Exercise form-art cutouts**       | `public/form-art/`, `docs/exercise-art/`                                           | Canonical bald faceless off-white/light-grey anatomical athlete (`athlete-anatomy-v3.png`), white trainers, smooth neutral pelvis. Primary muscles in brand purple (`#7B72E9`), secondary in lilac, stabilisers pale purple, all at one hue (246 degrees), which `art:cutouts` and `hero-motion.ts` set. | Train lift cards & rows, Finish screen, Live Activity, Home widget |
| 2   | **Exercise 6-beat form frames**     | `public/form-frames/`, `docs/exercise-art/masters/`                                | Same canonical athlete & muscle hierarchy, fixed camera across 6 movement beats (`PRODUCTION_BRIEF.md`). Rendered on fixed-dark `--stage`. A lift with a flipbook (`docs/exercise-art/motion/`) moves between them.                                                                                      | Exercise form player, Workout session form sheet                   |
| 3   | **Running poses & stride frames**   | `public/form-art/run-*.webp`, `public/run-form/`, `docs/exercise-art/run-poses/`   | Same canonical anatomical athlete mid-stride (`run-easy`, `run-fast`, `rest-walk`) on transparent cutout, matching exercise contour weight. See `RUN_CARD_RUNNER_BRIEF.md`.                                                                                                                              | Train run cards, Run form tips, Weekly review                      |
| 4   | **Food diary illustrations**        | `public/food-art/`, `docs/food-art/`                                               | **Natural, appetising food colour** (real greens, golden crusts, rich berries, seared protein, warm ceramics) in the same clean soft-shaded illustration style, fine dark-grey contour lines, 3/4 overhead angle, keyed at 192×192 WebP (`npm run art:food`). Never monochrome white/orange.             | Food diary rows (without user photos), website food showcase       |
| 5   | **Badges & medals**                 | `public/badges/`, `public/medals/`, `scripts/art/generate-*.py`                    | Brand hexagon geometry (reserved exclusively for badges & `EmptyState`), procedural/metallic tier palette (`bronze`, `silver`, `gold`, `platinum`) and 3D tilt finishes.                                                                                                                                 | Profile trophy case, `BadgeEarnedModal`, Challenges                |
| 6   | **Welcome photography**             | `src/assets/welcome/`                                                              | Full-bleed high-craft athletic photography (licensed Unsplash+ / approved sources in `sources-*.json`), dark scrim graded for white wordmark & copy legibility.                                                                                                                                          | Signed-out Welcome carousel                                        |
| 7   | **Editorial & Space photography**   | `src/assets/editorial/`                                                            | Authentic city landmarks, marathon routes, and community scenes (`1200×600` WebP, zero recognisable faces under free Unsplash licences; see `src/assets/editorial/README.md`). Never used on personal peer activity feed cards.                                                                          | Social Spaces & race community headers                             |
| 8   | **Plan & onboarding photography**   | `src/assets/plan/`                                                                 | Real-world training & race-milestone photography (`sources-*.json`) reserved for onboarding choice cards and race-goal banners. A day's session has its own set (family 10); Train's exercise rows keep drawn form art (families 1 & 3).                                                                 | Onboarding questions, Race plan setup headers                      |
| 9   | **Brand mark, Pro demo & UI icons** | `src/components/ui/BrandMark.tsx`, `src/components/icons/`, `src/assets/pro-demo/` | Minimal geometric white/purple `T` chevron mark (`BrandMark`), custom 24-grid tab icons (`TabIcons.tsx`) + avocado icon, and token-driven product demos (`ScanDemo.tsx`). All other icons use individual `lucide-react` imports.                                                                         | App icon, Home header, Tab bar, Paywall                            |
| 10  | **Session photos (Home, Train)**    | `src/assets/home/`                                                                 | Dark, high-contrast photographs of people training (Unsplash+ only, `sources-*.json`): a face or real effort, the person bright, the rest falling to the page's near-black. Rules in `src/assets/home/README.md`.                                                                                        | Home's hero: today's lift, run or rest day                         |

---

## 3. Food illustration specification (natural-colour v2)

The v1 food set (`2026-11-07`) constrained food to off-white forms with a single
orange accent (`#D9884E`), making berries, salads, and chicken read as bleached
anatomical diagrams rather than food. From **11 December 2026**, all food diary
drawings follow **natural-colour v2**:

- **Style:** Clean, modern editorial food illustration with soft cel-like
  volumetric shading, crisp fine warm-charcoal contour lines (`#2C2623`, never
  pure black outer strokes), matching the visual clarity and polish of the
  exercise art family without turning food monochrome.
- **Colour:** Authentic, appetizing natural colours with slightly restrained,
  warm editorial saturation (no neon, no harsh specular glare): fresh leafy
  greens, ruby tomatoes, golden-brown toast/crusts, creamy oats, deep indigo
  blueberries, warm golden yolks, rich espresso crema, warm ivory/stoneware
  bowls and plates so light ceramic rims stay crisp on dark cards and subtle
  charcoal outlines stay crisp on light cards.
- **Camera & framing:** Consistent 3/4 view from ~35–40° above, single subject
  centred, ~76% of square canvas width, even black margins all around.
- **Backdrop:** Pure solid black (`#000000`) edge to edge — zero cast shadows,
  surfaces, wood tables, napkins, steam, sparkles, or text.
- **Pipeline:** Save 1024×1024 master JPEG to `docs/food-art/<kind>.jpg`,
  record prompt + SHA-256 in `docs/food-art/provenance.json`, run
  `npm run art:food` to produce `public/food-art/<kind>.webp` and update
  `src/lib/foodArt.data.ts`, then verify `foodArt.test.ts` and inspect both
  light and dark tiles.
