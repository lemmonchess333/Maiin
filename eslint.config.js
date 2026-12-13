import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
// npm install -D eslint-plugin-jsx-a11y
import jsxA11y from "eslint-plugin-jsx-a11y";
import tseslint from "typescript-eslint";
import { defineConfig, globalIgnores } from "eslint/config";
import tropos from "./scripts/eslint/tropos-rules.js";

// The colour, theme and motion rules every source file is held to. A
// file that needs one rule more (PALETTE_TABLES, below) spreads these
// into its own list: a later config's rule REPLACES the earlier one, it
// does not merge with it.
const RESTRICTED_SYNTAX = [
  {
    selector: "Literal[value=/(^|\\s)text-muted(\\s|$)/]",
    message:
      'Use "text-muted-foreground" — the bare "text-muted" class maps to the muted SURFACE fill and renders near-invisible text.',
  },
  {
    selector:
      "JSXAttribute[name.name='style'] Literal[value=/#[0-9a-fA-F]{3,8}/]",
    message:
      "No hardcoded hex in inline style — use a THEME token or Tailwind semantic class (e.g. THEME.success, bg-lifting).",
  },
  {
    selector:
      "JSXAttribute[name.name='style'] TemplateElement[value.raw=/#[0-9a-fA-F]{3,8}/]",
    message:
      "No hardcoded hex in inline style — use a THEME token (e.g. `${THEME.success}` + alpha) or a Tailwind semantic class.",
  },
  {
    selector:
      "JSXAttribute[name.name='className'] Literal[value=/\\[#[0-9a-fA-F]{3,8}\\]/]",
    message:
      "No Tailwind arbitrary hex (bg-[#…]) — use a semantic token class (bg-lifting, text-running, bg-success/…).",
  },
  // The same class written into a variant MAP (`{ dark: "bg-[#…]" }`)
  // or a template string reaches className one hop later and was
  // invisible to the attribute-scoped selector above — Dialog's
  // TONE_PANEL carried `bg-[#1A1A1F]` unflagged until it got a token.
  {
    selector: "Property > Literal[value=/\\[#[0-9a-fA-F]{3,8}\\]/]",
    message:
      "No Tailwind arbitrary hex (bg-[#…]) in a class map either — give the colour a token (see --stage / --stage-raised for a fixed-dark surface).",
  },
  {
    selector: "TemplateElement[value.raw=/\\[#[0-9a-fA-F]{3,8}\\]/]",
    message:
      "No Tailwind arbitrary hex (bg-[#…]) in a template string — use a semantic token class.",
  },
  // ── Dark-mode leak guard ─────────────────────────────────────────
  // Solid `bg-white` / `text-black` don't flip with the .dark theme —
  // on theme-aware surfaces they render dark-on-dark / white flashes.
  // Use the semantic classes (bg-card / bg-background / text-foreground)
  // instead. Alpha tints (bg-white/10) stay allowed: they're deliberate
  // overlays on the ALWAYS-dark surfaces (active-run screen, camera
  // chrome). Genuinely always-white elements (iOS-style switch thumbs,
  // the camera shutter) carry a line-level eslint-disable with a reason.
  {
    selector: "Literal[value=/(^|[\\s:])bg-white(\\s|$)/]",
    message:
      "Solid bg-white doesn't flip in dark mode — use bg-card / bg-background. If this surface is genuinely always-white (switch thumb, camera shutter), add an eslint-disable-next-line with the reason.",
  },
  {
    selector: "Literal[value=/(^|[\\s:])text-black(\\s|$)/]",
    message:
      "text-black doesn't flip in dark mode — use text-foreground (or text-card-foreground on cards).",
  },
  // ── Reduce Motion reaches scrolling ──────────────────────────────
  // An explicit `behavior: "smooth"` beats the stylesheet's
  // reduced-motion scroll rule by spec, so a smooth scroll passed in
  // code animates for someone who asked for less motion. Pass no
  // behaviour and the stylesheet decides; "instant" is fine. This
  // was a text scan in e2e/reducedMotionScroll.spec.ts, which runs
  // only after a build in CI; as a lint rule it fails in seconds.
  {
    selector:
      "Property:matches([key.name='behavior'], [key.value='behavior'])[value.value='smooth']",
    message:
      'Pass no scroll behaviour (the stylesheet picks smooth, or instant under Reduce Motion). An explicit "smooth" animates for people who turned motion off.',
  },
];

// Colour tables that must be built from tokens alone: see the last block.
const PALETTE_TABLES = [
  "src/features/streaks/flameTiers.ts",
  "src/features/league/leaguePalettes.ts",
];

export default defineConfig([
  globalIgnores(["dist", "functions/node_modules", ".claude", "ios"]),
  {
    files: ["**/*.{ts,tsx}"],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
      jsxA11y.flatConfigs.recommended,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      // ── React-Compiler-readiness rules (eslint-plugin-react-hooks 7.1.x) ──
      // `set-state-in-effect` / `refs` / `purity` / `preserve-manual-memoization`
      // are aimed at React Compiler adoption. Tropos does NOT use the Compiler,
      // and these fire on many intentional, correct patterns here — data-fetch +
      // subscription effects, the latest-ref pattern, refs captured on open for
      // popover positioning, `Date.now()` in event handlers. Kept as WARN so the
      // genuine hits (e.g. resetting state in an effect) stay visible for
      // gradual cleanup, WITHOUT forcing ~50 scattered eslint-disable comments
      // that would bury any future real violation. The load-bearing hooks rules
      // (rules-of-hooks, exhaustive-deps) keep their recommended severity. #1051.
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/refs": "warn",
      "react-hooks/purity": "warn",
      "react-hooks/preserve-manual-memoization": "warn",
      // The `Select` primitive renders a native <select>, so a <label>
      // wrapping it is associated with a control; the rule cannot see
      // through the component without being told.
      "jsx-a11y/label-has-associated-control": [
        "error",
        { controlComponents: ["Select"] },
      ],
      // DS1 footgun guard: the bare Tailwind class `text-muted` resolves
      // to --color-muted (a SURFACE fill), NOT a text colour, so it
      // renders near-invisible text. The correct token is
      // `text-muted-foreground`. The regex requires whitespace/boundary
      // after `text-muted`, so `text-muted-foreground` (and `-bg` etc.)
      // are unaffected. Zero current misuse — purely preventive.
      // ── Hardcoded-hex guardrail ────────────────────────────────────────
      // Colours must come from THEME / Tailwind semantic tokens. This rule is
      // the durable fix for the "stray hex keeps creeping back" drift the
      // codebase has repeatedly had to sweep. New code is blocked everywhere;
      // the files with pre-existing hex are grandfathered in the override
      // block at the bottom of this config (burn down when next touched).
      //
      // TWO THINGS THESE SELECTORS CANNOT SEE, both by construction:
      //   1. Decimal rgba(). Every selector below matches on a literal "#",
      //      so `rgba(123, 114, 233, 0.12)` — THEME.brand in decimal — was
      //      invisible to all of them.
      //   2. Colours hoisted out of the JSX. The style-attribute selectors
      //      are scoped to JSXAttribute[name.name='style'], so the same hex
      //      moved into a VARIANT_CONFIG map or a variantStyle() switch one
      //      hop away is unseen.
      // Both are covered by src/styles/__tests__/rgbaColourGuard.test.ts, a
      // file scan with a documented per-file ledger — it also reaches the
      // multi-line gradient and box-shadow strings no single-Literal
      // selector can. Deliberately NOT duplicated here: a weaker second copy
      // of the same rule is one more mirror to keep in sync.
      "no-restricted-syntax": ["error", ...RESTRICTED_SYNTAX],
    },
  },
  // ── Palette tables: tokens only, no hex at all ──────────────────────
  // A colour table that must be built from the closed palette, not merely
  // kept out of a style attribute. The rules above see a hex only inside
  // `style`; a table one hop away is invisible to them, which is how the
  // streak flame's tiers held twelve raw Tailwind hexes, three of them hues
  // the app used nowhere else. Here any hex literal is an error: the table
  // names THEME values, and a step the palette lacks is a token to add,
  // not a hex to paste.
  {
    files: PALETTE_TABLES,
    rules: {
      "no-restricted-syntax": [
        "error",
        ...RESTRICTED_SYNTAX,
        {
          selector: "Literal[value=/#[0-9a-fA-F]{3,8}\\b/]",
          message:
            "A palette table names THEME tokens (THEME.purpleRamp, THEME.tier.platinum), never a hex.",
        },
        {
          selector: "TemplateElement[value.raw=/#[0-9a-fA-F]{3,8}/]",
          message:
            "A palette table names THEME tokens (THEME.purpleRamp, THEME.tier.platinum), never a hex.",
        },
      ],
    },
  },
  // ── Single-door localStorage enforcement (replaces localStorageGuard.test.ts) ──
  // src/lib/localStore.ts is the sole browser wrapper around localStorage so
  // private-mode, quota, and blocked-storage errors are handled in one place.
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: [
      "src/lib/localStore.ts",
      "src/test/**",
      "src/**/__tests__/**",
      "src/**/*.test.{ts,tsx}",
      "src/**/*.spec.{ts,tsx}",
    ],
    rules: {
      "no-restricted-globals": [
        "error",
        {
          name: "localStorage",
          message:
            "Use src/lib/localStore.ts (readString/writeString/remove/readJson/writeJson) instead of touching localStorage directly.",
        },
      ],
    },
  },
  // ── One date, one time of day, one unit treatment ──────────────────
  // CLAUDE.md's Conventions, held by scripts/eslint/tropos-rules.js. An
  // exception is an eslint-disable-next-line at its site with the reason;
  // --max-warnings 0 fails on one that no longer disables anything.
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: [
      "src/test/**",
      "src/**/__tests__/**",
      "src/**/*.test.{ts,tsx}",
      "src/**/*.spec.{ts,tsx}",
    ],
    plugins: { tropos },
    rules: {
      "tropos/date-treatment": "error",
      "tropos/time-treatment": "error",
      "tropos/unit-treatment": "error",
    },
  },
  // The helpers' home, where a date's and a time's patterns are written.
  {
    files: ["src/utils/formatters.ts"],
    plugins: { tropos },
    rules: {
      "tropos/date-treatment": ["error", { home: true }],
      "tropos/time-treatment": ["error", { home: true }],
    },
  },
  // The rasterised share card's compact stats ("12.3km") are a
  // deliberate variant for its small figures: see distanceLabel2Compact.
  {
    files: ["src/components/share/ShareCardRenderer.tsx"],
    plugins: { tropos },
    rules: { "tropos/unit-treatment": "off" },
  },
  // ── No unconditionally disabled unit/rules tests (replaces noDisabledTests.test.ts) ──
  // Conditional skips (describe.skipIf, ternary describe.skip) remain allowed.
  {
    files: [
      "src/**/*.test.{ts,tsx}",
      "scripts/**/*.test.{ts,tsx}",
      "firestore.*.test.ts",
      "storage.rules.test.ts",
    ],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...RESTRICTED_SYNTAX,
        {
          selector:
            "CallExpression[callee.type='MemberExpression'][callee.object.name=/^(it|test|describe)$/][callee.property.name=/^(skip|todo)$/]",
          message:
            "Do not commit unconditionally skipped or todo tests. Fix and enable, delete, or use a conditional guard like describe.skipIf(...).",
        },
        {
          selector: "CallExpression[callee.name=/^(xit|xdescribe)$/]",
          message:
            "Do not commit xit()/xdescribe() disabled tests. Fix and enable, or delete.",
        },
      ],
    },
  },
  // ── Cloud Functions (CommonJS runtime) ──────────────────────────────
  {
    files: ["functions/**/*.js"],
    ignores: ["functions/vitest.config.js", "functions/__tests__/**/*.js"],
    extends: [js.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "commonjs",
      globals: globals.node,
    },
    rules: {
      "no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
    },
  },
  // ── Cloud Functions tests & Vitest config (ESM) ─────────────────────
  {
    files: ["functions/vitest.config.js", "functions/__tests__/**/*.js"],
    extends: [js.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: globals.node,
    },
    rules: {
      "no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "CallExpression[callee.type='MemberExpression'][callee.object.name=/^(it|test|describe)$/][callee.property.name=/^(skip|todo)$/]",
          message:
            "Do not commit unconditionally skipped or todo tests. Fix and enable, delete, or use a conditional guard like describe.skipIf(...).",
        },
        {
          selector: "CallExpression[callee.name=/^(xit|xdescribe)$/]",
          message:
            "Do not commit xit()/xdescribe() disabled tests. Fix and enable, or delete.",
        },
      ],
    },
  },
]);
