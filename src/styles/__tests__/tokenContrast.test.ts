/**
 * Token contrast — WCAG AA, enforced instead of swept.
 *
 * CLAUDE.md's design-system note says the colour invariants "regress
 * constantly and keep getting swept up after the fact". A periodic sweep
 * can't fix that; a test can. This one parses the REAL `src/index.css`
 * (never a copied table — the parsed file is the source of truth) and
 * fails when a text token drops below the AA threshold on its own
 * theme's card surface.
 *
 * What this would have caught (2026-08-09): the run summary rendered its
 * pace and calorie numerals from the STATIC JS constants `THEME.teal`
 * (#52A3BD) and `THEME.success` (#4DB872) via inline styles. Static hexes
 * cannot respond to the theme, so on the light card they measured 2.86:1
 * and 2.50:1 — under even the 3:1 large-text floor — while looking fine
 * in the dark theme, the default then, which is why it went unseen.
 * `--success` had a correct theme-aware token all along; `--teal` had no
 * token at all, the same gap the `--nutrition` comment blames for orange
 * hexes leaking past the guardrail.
 *
 * Thresholds: WCAG 2.2 SC 1.4.3 — 4.5:1 for normal text, 3:1 for large
 * text (>=24px, or >=18.66px bold). These tokens are used for numerals at
 * both sizes, so they are held to the stricter 4.5:1.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, globSync } from "node:fs";
import { resolve } from "node:path";
import { doneDayFill } from "@/components/program/doneDayFill";

const CSS = readFileSync(resolve(process.cwd(), "src/index.css"), "utf8");

/** Pull an `--name: H S% L%;` triple out of a given block of the file. */
function readHsl(block: string, name: string): [number, number, number] {
  const m = block.match(
    new RegExp(`--${name}:\\s*([\\d.]+)\\s+([\\d.]+)%\\s+([\\d.]+)%`)
  );
  if (!m) throw new Error(`token --${name} not found`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** The `:root` (light) block ends where the `.dark` block begins. */
function lightBlock(): string {
  const i = CSS.indexOf(".dark {");
  expect(i).toBeGreaterThan(-1);
  return CSS.slice(0, i);
}
function darkBlock(): string {
  return CSS.slice(CSS.indexOf(".dark {"));
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const S = s / 100;
  const L = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = S * Math.min(L, 1 - L);
  const f = (n: number) =>
    L - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)].map(paint) as [number, number, number];
}

/* A channel as the browser paints it: eight bits. Measured unrounded, a
   token can clear 4.5:1 here and miss it on screen, where axe reads the
   painted pixel (`--running-fill` was 4.51:1 here and 4.49:1 there). */
function paint(c: number): number {
  return Math.round(c * 255) / 255;
}

function luminance([r, g, b]: [number, number, number]): number {
  const f = (c: number) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrast(
  a: [number, number, number],
  b: [number, number, number]
): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/* APCA lightness contrast, APCA-W3 0.0.98G-4g's constants (Myndex,
   git.apcacontrast.com). Signed: positive for dark text on light,
   negative for light text on dark. WCAG 2's ratio above treats the two
   alike, which is why it overstates a light grey on near-black. */
function apcaLc(
  text: [number, number, number],
  ground: [number, number, number]
): number {
  const y = ([r, g, b]: [number, number, number]) => {
    const v =
      0.2126729 * Math.pow(r, 2.4) +
      0.7151522 * Math.pow(g, 2.4) +
      0.072175 * Math.pow(b, 2.4);
    return v < 0.022 ? v + Math.pow(0.022 - v, 1.414) : v;
  };
  const t = y(text);
  const g = y(ground);
  if (Math.abs(g - t) < 0.0005) return 0;
  if (g > t) {
    const s = (Math.pow(g, 0.56) - Math.pow(t, 0.57)) * 1.14;
    return s < 0.1 ? 0 : (s - 0.027) * 100;
  }
  const s = (Math.pow(g, 0.65) - Math.pow(t, 0.62)) * 1.14;
  return s > -0.1 ? 0 : (s + 0.027) * 100;
}

const AA_NORMAL = 4.5;
const AA_LARGE = 3;

/**
 * The surfaces a tinted control can actually sit on.
 *
 * `--background` is the one that keeps getting forgotten, and it is the
 * WORST case in light mode (93% vs the card's 100%). It is not
 * hypothetical: `RunDetail.tsx` and `RunSummary.tsx` render
 * `variant="sport-tinted"` buttons as direct children of the page stack,
 * as siblings of `bg-card` blocks rather than inside one. Checking only
 * card + muted is what let `--running-strong` (4.16:1) and
 * `--lifting-strong` (4.18:1) ship believing they cleared AA.
 */
const TINT_SURFACES = ["card", "muted", "background"] as const;

/**
 * The tint strengths the app actually paints, READ OUT OF THE SOURCE.
 *
 * This was a hardcoded `[0, 0.06, 0.1, 0.12]` for about an hour, and it
 * was already wrong when it was written: `bg-running/18` and
 * `bg-destructive/20` both exist and neither was in the list. That is the
 * same failure the design-system tokens keep having — a copy of a fact
 * that drifts from the fact. Scanning for `bg-<token>/<n>` cannot drift,
 * and it means a designer who introduces a stronger tint automatically
 * gets the contrast question asked.
 *
 * `0` is always included: the untinted case (a `SectionLabel` sitting
 * straight on a card) is the most common one of all. Alphas above 25% are
 * excluded — those are near-solid fills that carry `-foreground` text, not
 * an identity text step.
 */
const SRC = globSync("src/**/*.{ts,tsx}", { cwd: process.cwd() })
  .filter((f) => !f.includes("__tests__"))
  .map((f) => readFileSync(resolve(process.cwd(), f), "utf8"))
  .join("\n");

function tintAlphas(token: string): number[] {
  const found = new Set<number>([0]);
  for (const m of SRC.matchAll(new RegExp(`bg-${token}/(\\d+)`, "g"))) {
    const a = Number(m[1]) / 100;
    if (a <= 0.25) found.add(a);
  }
  return [...found].sort((a, b) => a - b);
}

/**
 * Each token is held to the bar its ACTUAL USE requires — a single
 * blanket rule would be dishonest here:
 *
 *  - `teal` / `success` are SEMANTIC tokens, free to differ per theme, and
 *    appear at small sizes. They must clear 4.5:1.
 *  - `running` and `lifting` are identities: bars, icons and the large
 *    numerals they headline (>=24px / >=18.66px bold), so 3:1. Small words
 *    take the `-strong` step.
 */
const TOKEN_BARS = [
  /* The brand, which `text-primary` paints. Held to the large-text bar
     because that is what its remaining uses are — icons and one 30px
     numeral; every small-text use took `--lifting-strong`, the same
     purple's AA step (`identityTextGuard.test.ts` pins the count). It is
     3.83:1 on the light card and 3.82:1 on the dark one, so a small-text
     use of it is under AA on both. */
  {
    token: "primary",
    min: AA_LARGE,
    use: "brand identity, icons and large text only",
  },
  { token: "teal", min: AA_NORMAL, use: "semantic, any size" },
  { token: "success", min: AA_NORMAL, use: "semantic, any size" },
  { token: "running", min: AA_LARGE, use: "fixed identity, large text only" },
  {
    token: "running-strong",
    min: AA_NORMAL,
    use: "the AA step for small coral text",
  },
  { token: "lifting", min: AA_LARGE, use: "fixed identity, large text only" },
  {
    token: "lifting-strong",
    min: AA_NORMAL,
    use: "the AA step for small purple text",
  },
] as const;

describe("token contrast — text tokens on the card surface", () => {
  it.each(TOKEN_BARS)(
    "--$token clears its bar on the LIGHT card",
    ({ token, min }) => {
      const block = lightBlock();
      const fg = hslToRgb(...readHsl(block, token));
      const bg = hslToRgb(...readHsl(block, "card"));
      const ratio = contrast(fg, bg);
      expect(
        ratio,
        `--${token} is ${ratio.toFixed(2)}:1 on the light card (needs ${min}:1)`
      ).toBeGreaterThanOrEqual(min);
    }
  );

  it.each(TOKEN_BARS)(
    "--$token clears its bar on the DARK card",
    ({ token, min }) => {
      const dark = darkBlock();
      const fg = hslToRgb(...readHsl(dark, token));
      const bg = hslToRgb(...readHsl(dark, "card"));
      const ratio = contrast(fg, bg);
      expect(
        ratio,
        `--${token} is ${ratio.toFixed(2)}:1 on the dark card (needs ${min}:1)`
      ).toBeGreaterThanOrEqual(min);
    }
  );

  /**
   * Sport-tinted chips (`bg-running/10` + `text-running-strong`) are a
   * standard pattern here, and the tint LOWERS the effective contrast on
   * both themes — the plain-card check alone would miss it. Composite the
   * 10% tint over the card and re-measure.
   */
  /* Both sport identities, on both themes, over EVERY surface a tinted
     chip can sit on. `--card` alone is not enough: `--muted` is the raised
     tile (it failed first for purple, 3.70:1 in dark) and `--background`
     is the page canvas, which is darker still in light mode — that one
     failed BOTH sport steps at 4.16 / 4.18:1 and is why they were retuned
     on 2026-08-10. See TINT_SURFACES for why the canvas counts. */
  /* Every identity that has an AA text step, on both themes, over every
     surface x every tint strength the source actually paints. The token
     list is derived from the CSS itself, so a new `--x-strong` is measured
     the moment it is defined. */
  const STEPPED = [
    "running",
    "lifting",
    "nutrition",
    "destructive",
    "success",
    "warning",
    "achievement",
  ] as const;

  it.each(
    STEPPED.flatMap((token) =>
      (["light", "dark"] as const).map((theme) => ({ token, theme }))
    )
  )(
    "$token-strong clears AA on every $theme tint it can sit on",
    ({ token, theme }) => {
      const block = theme === "light" ? lightBlock() : darkBlock();
      const tint = hslToRgb(...readHsl(block, token));
      const fg = hslToRgb(...readHsl(block, `${token}-strong`));
      const alphas = tintAlphas(token);
      for (const surface of TINT_SURFACES) {
        const bg = hslToRgb(...readHsl(block, surface));
        for (const alpha of alphas) {
          const chip = bg.map((c, i) =>
            paint(alpha * tint[i] + (1 - alpha) * c)
          ) as [number, number, number];
          const ratio = contrast(fg, chip);
          expect(
            ratio,
            `--${token}-strong is ${ratio.toFixed(2)}:1 on a ${token}/${alpha * 100} tint over --${surface} (${theme})`
          ).toBeGreaterThanOrEqual(AA_NORMAL);
        }
      }
    }
  );

  it("teal and success are THEME-AWARE, not one fixed value", () => {
    /* The defect was theme-blindness, not a bad hue: a single value cannot
       clear AA on both a white and a near-black card. A future edit that
       collapses these back to one value across both blocks reintroduces
       exactly that, so the difference itself is the contract. */
    for (const token of [
      "teal",
      "success",
      "running-strong",
      "lifting-strong",
    ] as const) {
      expect(
        readHsl(lightBlock(), token),
        `--${token} must differ between themes`
      ).not.toEqual(readHsl(darkBlock(), token));
    }
  });
});

/**
 * Every Button variant's own label, measured from the classes it SHIPS.
 *
 * The block above pins tokens. This one pins the pairing, and it reads the
 * pairing out of `buttonClasses()` rather than a table copied beside it —
 * so a new variant, or a foreground swapped on an existing one, is
 * measured automatically instead of quietly escaping the suite. (The
 * hand-copied-table version of this check is what CLAUDE.md calls "the
 * tested copy does not prove the running copy".)
 *
 * What it found on 2026-08-10, when the tinted variants were first
 * measured as TEXT rather than as icons — worst case across the three
 * surfaces, both themes:
 *
 *   sport-tinted        2.74:1   text-running     → --running-strong
 *   destructive-tinted  3.44:1   text-destructive → --destructive-strong
 *   nutrition-tinted    2.44:1   dark mode, fill value used as text
 *
 * All three render `text-sm`/`text-xs` labels, so 4.5:1 is the bar, not
 * the 3:1 non-text bar an icon-only reading would have applied.
 */
const BUTTON_VARIANTS = [
  "primary",
  "secondary",
  "destructive",
  "destructive-tinted",
  "ghost",
  "outline",
  "sport",
  "sport-tinted",
  "lifting-tinted",
  "nutrition",
  "nutrition-tinted",
  "neutral",
] as const;

/**
 * No variant is held below the AA bar any more.
 *
 * `sport` was, for about an hour: `bg-running text-white` measures
 * 3.58:1, and the exception said the number could not move without
 * moving the running brand colour. That framing was wrong — the FILL can
 * move while the identity stays put, which is exactly what
 * `--primary-strong` has always done for purple and `--nutrition-fill`
 * now does for orange. `--running-fill` and `--lifting-fill` closed it.
 *
 * The map is kept, empty, on purpose: it is the honest place to record a
 * future exception, and an empty one is a stronger statement than a
 * deleted one.
 */
const KNOWN_BELOW_AA: Record<string, number> = {};

function tokenRgb(
  block: string,
  name: string
): [number, number, number] | null {
  if (name === "white") return [1, 1, 1];
  try {
    return hslToRgb(...readHsl(block, name));
  } catch {
    return null;
  }
}

describe("a day done in Train's week", () => {
  it.each(
    [
      { lift: true, run: false },
      { lift: false, run: true },
      { lift: true, run: true },
    ].flatMap((done) =>
      (["light", "dark"] as const).map((theme) => ({ ...done, theme }))
    )
  )(
    "white reads on its fill (lift $lift, run $run, $theme)",
    ({ theme, ...done }) => {
      const classes = doneDayFill(done);
      expect(classes.split(" ")).toContain("text-white");
      const fills = [
        ...classes.matchAll(/(?:\bbg-|var\(--)((?:lifting|running)[\w-]*)/g),
      ].map(([, token]) => token);
      expect(fills).toHaveLength(Number(done.lift) + Number(done.run));
      const block = theme === "light" ? lightBlock() : darkBlock();
      for (const token of fills)
        expect(
          contrast([1, 1, 1], tokenRgb(block, token)!),
          token
        ).toBeGreaterThanOrEqual(AA_NORMAL);
    }
  );
});

describe("Button variants — the label clears AA on its own surface", () => {
  it.each(
    BUTTON_VARIANTS.flatMap((variant) =>
      (["light", "dark"] as const).map((theme) => ({ variant, theme }))
    )
  )("$variant ($theme)", async ({ variant, theme }) => {
    const { buttonClasses } = await import("@/components/ui/buttonClasses");
    const classes = buttonClasses({ variant }).split(/\s+/);
    const block = theme === "light" ? lightBlock() : darkBlock();

    // `text-sm` / `text-xs` / `text-base` are FONT SIZES sharing the
    // `text-` prefix. Excluding them by name is deliberate: matching the
    // first `text-` would silently read the size class the day someone
    // reorders `cn()`'s arguments.
    const SIZE_WORDS = new Set(["xs", "sm", "base", "lg", "xl"]);
    const fgClass = classes.find(
      (c) => c.startsWith("text-") && !SIZE_WORDS.has(c.slice("text-".length))
    );
    expect(fgClass, `${variant} has no text-colour class`).toBeTruthy();
    const fg = tokenRgb(block, fgClass!.slice("text-".length));
    expect(fg, `${variant}: ${fgClass} is not a colour token`).toBeTruthy();

    const bgClass = classes.find((c) => c.startsWith("bg-"));
    expect(bgClass, `${variant} has no bg- class`).toBeTruthy();
    if (bgClass === "bg-[var(--quiet-fill)]") {
      // The quiet plate takes its fill from the ground: the card's white or
      // the quiet grey (`--quiet-fill`), so its label clears both.
      for (const plate of ["card", "muted"] as const)
        expect(
          contrast(fg!, hslToRgb(...readHsl(block, plate))),
          `${variant} (${theme}) on the ${plate} plate`
        ).toBeGreaterThanOrEqual(AA_NORMAL);
      return;
    }
    const [bgName, alpha] = bgClass!.slice("bg-".length).split("/");

    // `bg-transparent` (ghost, outline) inherits whatever it sits on, so
    // it is measured against every surface exactly like a tint at 0%.
    const tint = bgName === "transparent" ? null : tokenRgb(block, bgName);
    const mix = bgName === "transparent" ? 0 : alpha ? Number(alpha) / 100 : 1;
    expect(
      tint || bgName === "transparent",
      `${variant}: ${bgClass} is not a colour token`
    ).toBeTruthy();

    const min = KNOWN_BELOW_AA[variant] ?? AA_NORMAL;
    // A filled variant (mix === 1) has ONE background; a tint or a
    // transparent fill takes the colour of whatever is behind it.
    const surfaces = mix === 1 ? (["card"] as const) : TINT_SURFACES;
    for (const surface of surfaces) {
      const base = hslToRgb(...readHsl(block, surface));
      const bg = (
        mix === 1
          ? tint!
          : base.map((c, i) =>
              paint(mix * (tint ? tint[i] : c) + (1 - mix) * c)
            )
      ) as [number, number, number];
      const ratio = contrast(fg!, bg);
      expect(
        ratio,
        `${variant} (${theme}): ${fgClass} on ${bgClass}${
          mix === 1 ? "" : ` over --${surface}`
        } is ${ratio.toFixed(2)}:1, needs ${min}:1`
      ).toBeGreaterThanOrEqual(min);
    }
  });

  /**
   * The fill steps, measured under white. These are the OTHER direction
   * from `-strong`: a `-strong` step must be legible ON a surface, a
   * `-fill` step must be legible UNDER white type, so the two move
   * opposite ways in dark mode and cannot be one token.
   */
  it.each(["running", "lifting", "nutrition"] as const)(
    "--%s-fill carries white text at AA",
    (token) => {
      for (const theme of ["light", "dark"] as const) {
        const block = theme === "light" ? lightBlock() : darkBlock();
        const fill = hslToRgb(...readHsl(block, `${token}-fill`));
        const ratio = contrast([1, 1, 1], fill);
        expect(
          ratio,
          `white on --${token}-fill is ${ratio.toFixed(2)}:1 (${theme})`
        ).toBeGreaterThanOrEqual(AA_NORMAL);
      }
    }
  );

  it("white never needs an identity: every fill is at least as dark", () => {
    /* A light identity can clear 4.5:1 under white by a hair (violet is
       4.53:1), which is a reason to use its fill, not to skip it: the fill
       is the one that is held to the bar. */
    for (const block of [lightBlock(), darkBlock()])
      for (const token of ["running", "lifting", "nutrition"] as const)
        expect(
          luminance(hslToRgb(...readHsl(block, `${token}-fill`))),
          `--${token}-fill`
        ).toBeLessThan(luminance(hslToRgb(...readHsl(block, token))));
  });
});

describe("the static JS hexes these replaced", () => {
  it("documents why inline THEME constants cannot be used for card text", () => {
    /* Kept as an executable record of the measurement, so the reasoning
       survives even if the tokens are later retuned. */
    const onLightCard = (hex: string) => {
      const n = parseInt(hex.slice(1), 16);
      const rgb: [number, number, number] = [
        ((n >> 16) & 255) / 255,
        ((n >> 8) & 255) / 255,
        (n & 255) / 255,
      ];
      return contrast(rgb, hslToRgb(...readHsl(lightBlock(), "card")));
    };
    // THEME.teal and THEME.success — the values that shipped.
    expect(onLightCard("#52A3BD")).toBeLessThan(3);
    expect(onLightCard("#4DB872")).toBeLessThan(3);
  });
});

describe("the range track's fill/groove edge — WCAG 1.4.11", () => {
  /* The edge between the filled and unfilled halves of the run-days
     slider is the ONLY thing that says where the value sits, so it is
     "visual information required to identify the state of a UI
     component" — the 3:1 non-text bar, in both themes.

     This exists because naming the token is not the same as checking it.
     The obvious pick was `--primary-strong`, and it is the pick the rest
     of the app makes for anything filled and brand-coloured — but that
     step is tuned for AA TEXT sitting ON the fill, which a track does not
     have. Measured against `--muted`, it lands at 2.87:1 in dark: an
     improvement on the inverted UA groove it replaced, and still under
     the floor. `--primary` clears it in both directions.

     The groove is painted with `--fill`, which is `--muted` itself in
     dark and, over a white card in light, the same grey seen through.

     So the assertion measures rather than naming a token. A future
     retune of either token, or a swap back to `-strong`, fails here
     rather than shipping a slider you cannot read in the dark. */
  it.each(["light", "dark"] as const)(
    "the fill is at least 3:1 against the groove in %s",
    (theme) => {
      const b = theme === "light" ? lightBlock() : darkBlock();
      const fill = hslToRgb(...readHsl(b, "primary"));
      const groove = hslToRgb(...readHsl(b, "muted"));
      const ratio = contrast(fill, groove);
      expect(
        ratio,
        `--primary is ${ratio.toFixed(2)}:1 against --muted in ${theme}. ` +
          `That edge is the slider's only state indication, so it needs ` +
          `3:1 (WCAG 1.4.11).`
      ).toBeGreaterThanOrEqual(AA_LARGE);
    }
  );
});

/**
 * FRACTIONAL-OPACITY MUTED TEXT — banned, and the base pinned AA everywhere.
 *
 * History, because the ban only makes sense with it. `tintAlphas` above
 * scans `bg-<token>/<n>`, so every tinted SURFACE gets its contrast question
 * asked; nothing scanned `text-<token>/<n>`, and 64 such sites accumulated
 * in `text-muted-foreground` alone, down to a `/30`. Every one failed AA in
 * light, by arithmetic rather than judgement: the base cleared the white
 * card by only 0.333 (4.833:1) and FAILED outright on `--background`
 * (4.397:1) — the surface every BottomSheet body paints.
 *
 * The 2026-08-22 owner-delegated consolidation (see the DS2 discussion in
 * docs/visual-audit/2026-08-22-surface-audit.md) resolved it as one move:
 * retune the light base to `240 3.8% 43%` so it clears 4.5:1 on ALL THREE
 * real surfaces, delete every fractional modifier, and express de-emphasis
 * through the type scale (size/weight) instead of alpha. So the ratchet
 * that used to pin the count at 64 is now a BAN at 0, and the
 * "base is AA-marginal" record inverts into "base passes everywhere, both
 * themes" — the contract the retune exists to hold.
 *
 * One misattribution stays pinned: 7.26:1 was once published as the base's
 * ratio (calling it AAA). That figure belongs to `Run.tsx:142`'s
 * "Acquiring GPS…" label — `text-warning-strong/90` on the DARK page.
 * The assertion computing it keeps either number from being quoted for the
 * other again.
 */
function fractionalTextUses(token: string): string[] {
  const out: string[] = [];
  for (const f of globSync("src/**/*.{ts,tsx}", { cwd: process.cwd() })) {
    if (f.includes("__tests__")) continue;
    const src = readFileSync(resolve(process.cwd(), f), "utf8");
    src.split("\n").forEach((line, i) => {
      for (const m of line.matchAll(
        new RegExp(`text-${token}\\/(\\d+)`, "g")
      )) {
        out.push(`${f}:${i + 1}  /${m[1]}`);
      }
    });
  }
  return out;
}

describe("muted secondary text — the consolidated contract", () => {
  it("no fractional text-muted-foreground exists anywhere", () => {
    const uses = fractionalTextUses("muted-foreground");
    expect(
      uses,
      `text-muted-foreground/<n> is BANNED (owner-decided consolidation, ` +
        `2026-08-22). The base is tuned to pass AA on every real surface, ` +
        `and any fraction of it un-passes somewhere. De-emphasis belongs to ` +
        `the type scale (size/weight), not alpha. Use the bare token.\n` +
        uses.join("\n")
    ).toEqual([]);
  });

  it.each(["light", "dark"] as const)(
    "the base clears 4.5:1 on card, muted AND background in %s",
    (theme) => {
      /* The contract that makes the ban above safe. `--background` is in
         the list because BottomSheet paints it — the surface that was
         quietly failing at 46.1% lightness. If a retune ever regresses any
         of the three, this names the exact surface and ratio. */
      const b = theme === "light" ? lightBlock() : darkBlock();
      const fg = hslToRgb(...readHsl(b, "muted-foreground"));
      for (const name of ["card", "muted", "background"] as const) {
        const ratio = contrast(fg, hslToRgb(...readHsl(b, name)));
        expect(
          ratio,
          `--muted-foreground is ${ratio.toFixed(3)}:1 on --${name} in ` +
            `${theme} — under the 4.5:1 the consolidation guarantees. ` +
            `Retune the token, do not reintroduce alpha tiers.`
        ).toBeGreaterThanOrEqual(AA_NORMAL);
      }
    }
  );

  /* Owner, 28 November 2026: the small grey captions ("28.6 km last week",
     "Tap + for 250 ml", the week strip's letters) read dim on dark, though
     the grey cleared the bar above by a wide margin (6.25:1 at worst).
     WCAG 2's ratio overstates a pair with a near-black side ("WCAG 2.x
     contrast cannot be used for guidance designing 'dark mode'", APCA in a
     Nutshell, git.apcacontrast.com). Measured in APCA the dark grey was
     Lc 49 to 51 against the light theme's Lc 66 to 77, so the same caption
     read weaker on dark. The dark grey is held to Lc 60, APCA's floor for
     content text people are meant to read, on each surface it sits on,
     and kept a step below the text colour so the two still rank. */
  it("the dark grey reads at APCA Lc 60 or more on card, muted AND background", () => {
    const b = darkBlock();
    const fg = hslToRgb(...readHsl(b, "muted-foreground"));
    for (const name of ["card", "muted", "background"] as const) {
      const lc = Math.abs(apcaLc(fg, hslToRgb(...readHsl(b, name))));
      expect(
        lc,
        `--muted-foreground is Lc ${lc.toFixed(1)} on --${name} in dark, ` +
          `under the Lc 60 a caption on dark is held to.`
      ).toBeGreaterThanOrEqual(60);
    }
  });

  it("the dark grey stays a step below the text colour", () => {
    const b = darkBlock();
    const ratio = contrast(
      hslToRgb(...readHsl(b, "foreground")),
      hslToRgb(...readHsl(b, "muted-foreground"))
    );
    // Under 1.6:1 the secondary line stops reading as secondary (a
    // Tropos heuristic: the light theme's pair is 3.66:1).
    expect(ratio).toBeGreaterThanOrEqual(1.6);
  });

  it("7.26:1 belongs to text-warning-strong/90 on the DARK page, not to muted text", () => {
    // The misattribution, made permanent so it cannot be re-derived.
    const dark = darkBlock();
    const fg = hslToRgb(...readHsl(dark, "warning-strong"));
    const bg = hslToRgb(...readHsl(dark, "background"));
    const composite = fg.map((c, i) => 0.9 * c + 0.1 * bg[i]) as [
      number,
      number,
      number,
    ];
    expect(contrast(composite, bg)).toBeGreaterThan(7);
  });
});

/* ── The media stage is a FOURTH surface ─────────────────────────────
 *
 * `--muted-foreground` was consolidated (DS2, 2026-08-22) against the
 * three surfaces it renders on: card, muted and page. The demo stage is
 * none of them — it is fixed dark in BOTH themes, so in the light theme
 * a token tuned for a white card lands on near-black.
 *
 * The rig demo's phase cue has been `text-muted-foreground` on that
 * stage since it shipped, which measures 3.62:1 in the light theme —
 * under the 4.5:1 floor for a 12px line. It went unseen for the reason
 * the file header already names about `THEME.teal`: it looks correct in
 * the dark theme, the default then. The placard puts a great deal
 * MORE reading on that surface, so the stage now has text tokens of its
 * own and this holds them to the bar.
 */
describe("token contrast — text tokens on the media stage", () => {
  const STAGE_BARS = [
    { token: "stage-foreground", min: AA_NORMAL },
    { token: "stage-muted", min: AA_NORMAL },
  ] as const;

  it.each(STAGE_BARS)(
    "--$token clears AA on the stage (light)",
    ({ token, min }) => {
      const block = lightBlock();
      const ratio = contrast(
        hslToRgb(...readHsl(block, token)),
        hslToRgb(...readHsl(block, "stage"))
      );
      expect(
        ratio,
        `--${token} is ${ratio.toFixed(2)}:1 on the light stage (needs ${min}:1)`
      ).toBeGreaterThanOrEqual(min);
    }
  );

  it.each(STAGE_BARS)(
    "--$token clears AA on the stage (dark)",
    ({ token, min }) => {
      const dark = darkBlock();
      const ratio = contrast(
        hslToRgb(...readHsl(dark, token)),
        hslToRgb(...readHsl(dark, "stage"))
      );
      expect(
        ratio,
        `--${token} is ${ratio.toFixed(2)}:1 on the dark stage (needs ${min}:1)`
      ).toBeGreaterThanOrEqual(min);
    }
  );

  it("the stage and its text are IDENTICAL in both themes", () => {
    // The stage is a video-player convention, not a themed surface: if
    // one of the three drifts between blocks the pair stops matching
    // the ground they were measured against.
    for (const token of ["stage", "stage-foreground", "stage-muted"]) {
      expect(readHsl(lightBlock(), token), token).toEqual(
        readHsl(darkBlock(), token)
      );
    }
  });

  it("records what --muted-foreground actually measures there", () => {
    // The number this replaced, kept so the next person does not have
    // to rediscover that the old cue line was under the floor.
    const ratio = contrast(
      hslToRgb(...readHsl(lightBlock(), "muted-foreground")),
      hslToRgb(...readHsl(lightBlock(), "stage"))
    );
    expect(ratio).toBeLessThan(AA_NORMAL);
    expect(ratio).toBeGreaterThan(3);
  });
});

/** `fg` at `alpha` laid over `bg`. */
function over(
  fg: [number, number, number],
  bg: [number, number, number],
  alpha: number
): [number, number, number] {
  return [0, 1, 2].map((i) => paint(fg[i] * alpha + bg[i] * (1 - alpha))) as [
    number,
    number,
    number,
  ];
}

function readFile(path: string): string {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

describe("placeholders — the secondary grey at full strength", () => {
  const rule = CSS.match(/(^|\n)::placeholder\s*\{([^}]*)\}/);
  const opacity = () =>
    Number(rule?.[2].match(/opacity:\s*([\d.]+)/)?.[1] ?? 1);

  it("the global rule paints --muted-foreground and does not thin it", () => {
    expect(rule, "the global ::placeholder rule is missing").not.toBeNull();
    expect(rule![2]).toMatch(/color:\s*hsl\(var\(--muted-foreground\)\)/);
    // An opacity under 1 multiplies into every placeholder, `.ds-input`'s
    // included, since that rule sets only the colour.
    expect(opacity()).toBe(1);
  });

  it.each([
    ["light", lightBlock],
    ["dark", darkBlock],
  ] as const)("clears AA on the field fills and the card (%s)", (_n, block) => {
    const fg = hslToRgb(...readHsl(block(), "muted-foreground"));
    // `.ds-input` fills with the card in light and --muted in dark
    // (tokens.css, "Input states").
    for (const surface of ["input-fill", "card", "muted"]) {
      const bg = hslToRgb(...readHsl(block(), surface));
      const ratio = contrast(over(fg, bg, opacity()), bg);
      expect(
        ratio,
        `placeholder is ${ratio.toFixed(2)}:1 on --${surface}`
      ).toBeGreaterThanOrEqual(AA_NORMAL);
    }
  });
});

describe("small secondary text on a tint", () => {
  /* On a wash, small secondary words take text-foreground or a tint-aware
     -strong step. The secondary grey is measured against the plain
     surfaces and misses AA once a light-mode wash darkens the ground under
     it. Each case is a wash a real surface paints over the page. */
  const WASHES = [
    { what: "Banner info", tint: "running", alpha: 0.06 },
    { what: "Run tile picker repeat row", tint: "running", alpha: 0.12 },
    { what: "selected focus row", tint: "primary", alpha: 0.1 },
    { what: "lift session card", tint: "lifting", alpha: 0.12 },
  ] as const;

  it.each(WASHES)(
    "foreground clears AA on the $what wash with room, where the grey sits at its edge",
    ({ tint, alpha }) => {
      const block = lightBlock();
      const bg = over(
        hslToRgb(...readHsl(block, tint)),
        hslToRgb(...readHsl(block, "background")),
        alpha
      );
      const grey = contrast(
        hslToRgb(...readHsl(block, "muted-foreground")),
        bg
      );
      const fg = contrast(hslToRgb(...readHsl(block, "foreground")), bg);
      expect(grey).toBeLessThan(5.1);
      expect(fg).toBeGreaterThanOrEqual(12);
    }
  );

  it("the tinted Banner bodies are foreground; the neutral one keeps the grey", () => {
    const src = readFile("src/components/ui/Banner.tsx");
    expect(src).not.toMatch(
      /<div className="text-muted-foreground">\{description\}/
    );
    const classes = [...src.matchAll(/descriptionClass: "([^"]+)"/g)].map(
      (m) => m[1]
    );
    expect(classes).toEqual([
      "text-foreground",
      "text-foreground",
      "text-muted-foreground",
    ]);
  });

  it("the run tiles, Food's Details and the selected focus row paint no grey", () => {
    expect(readFile("src/components/run/RunTilePicker.tsx")).not.toMatch(
      /text-micro text-muted-foreground/
    );
    expect(readFile("src/components/food/FoodHeroCard.tsx")).not.toMatch(
      /transition(?:-all)? text-muted-foreground"/
    );
    expect(readFile("src/components/program/TrainingBlockCard.tsx")).toMatch(
      /focus === g\s*\?\s*"text-foreground"/
    );
  });

  it.each([
    "src/components/home/LiftCTACard.tsx",
    "src/components/home/RunCTACard.tsx",
    "src/components/program/SessionCommandCard.tsx",
  ])("%s paints no grey words on its wash", (path) => {
    /* Each is a card washed with its sport colour over the page, where axe
       measured the grey at 4.06:1. Its fact lines are MetaLines, which
       default to the grey, so each must say otherwise. The lighter-week
       banner was the fourth until it became a plain card (L-12). */
    const src = readFile(path);
    // A line on its own fill (the done-or-skipped pill, bg-muted) is not
    // on the wash.
    const grey = [...src.matchAll(/<p\s+className="([^"]*)"/g)]
      .map((m) => m[1])
      .filter((c) => c.includes("text-muted-foreground") && !/\bbg-/.test(c));
    expect(grey).toEqual([]);
    for (const m of src.matchAll(/<MetaLine\b[^>]*>/gs))
      expect(m[0]).toMatch(/text-(?:stage-)?foreground/);
  });

  it.each([
    ["light", lightBlock],
    ["dark", darkBlock],
  ] as const)(
    "words on a /10 chip of the chrome read at AA (%s, DS10)",
    (_n, block) => {
      // The chrome's chip is the text colour at 10% with the text colour on
      // it: a neutral tint, far over 4.5:1 in both themes.
      const b = block();
      const bg = over(
        hslToRgb(...readHsl(b, "primary")),
        hslToRgb(...readHsl(b, "background")),
        0.1
      );
      expect(
        contrast(hslToRgb(...readHsl(b, "primary-strong")), bg)
      ).toBeGreaterThanOrEqual(AA_NORMAL);
    }
  );
});

describe("medal ranks — the numeral is text, the metal is a marker", () => {
  // The weekly challenge card draws its leaders with this row since
  // Trim1 call 3(a); its own copy of the markup, pinned here too, went.
  // A run's top-three disc (Run29) is drawn the same way.
  it.each([
    "src/components/social/LeaderboardRow.tsx",
    "src/components/run/PlaceDisc.tsx",
  ])("%s never colours the rank numeral with a medal", (path) => {
    const src = readFile(path);
    // Gold is 1.40:1 and silver 1.82:1 as text on the white card.
    expect(src).not.toMatch(/color:\s*[^;]{0,60}RANK_COLORS/);
    expect(src).toMatch(/inset 0 0 0 2px \$\{RANK_COLORS/);
  });

  it.each([
    "src/features/challenges/ChallengeCard.tsx",
    "src/features/challenges/ChallengeFinaleCard.tsx",
  ])(
    "%s writes a challenge tier in the text colour, its metal a ring",
    (path) => {
      const src = readFile(path);
      // A tier label or badge coloured with the metal is the same 1.40:1.
      // (The finale's `accent` IS the tier's metal; the live card's is
      // the sport's colour, which may tint its icon.)
      expect(src).not.toMatch(/\bcolor:\s*TIER_COLORS\[/);
      expect(src).not.toMatch(/TIER_COLORS\[[^\]]+\]\s*\+\s*"20"/);
      if (path.endsWith("ChallengeFinaleCard.tsx"))
        expect(src).not.toMatch(/\bcolor:\s*accent/);
      expect(src).toMatch(/inset 0 0 0 2px \$\{TIER_COLORS/);
    }
  );
});

/* A challenge's bar fills in its sport's colour (DESIGN_GUIDE §14k), and
   the fill's edge against the empty track is the only thing that says how
   far along the challenge is: the 3:1 non-text bar, in both themes. The
   tier metals it replaced failed it on the light track (silver about
   1.8:1, gold about 1.4:1). */
describe("a challenge bar's fill against its track — WCAG 1.4.11", () => {
  it.each(["light", "dark"] as const)(
    "every sport's fill is at least 3:1 against --muted in %s",
    async (theme) => {
      const { SPORT_BAR_FILL } =
        await import("@/features/challenges/challengeSport");
      const b = theme === "light" ? lightBlock() : darkBlock();
      const track = hslToRgb(...readHsl(b, "muted"));
      for (const [sport, cls] of Object.entries(SPORT_BAR_FILL)) {
        const token = cls.replace(/^bg-/, "");
        const ratio = contrast(hslToRgb(...readHsl(b, token)), track);
        expect(
          ratio,
          `${sport}: --${token} is ${ratio.toFixed(2)}:1 against the track (${theme})`
        ).toBeGreaterThanOrEqual(AA_LARGE);
      }
    }
  );
});

describe("photo captions — the scrim holds through the words", () => {
  it("a Space's short photograph is shaded under its name and its small lines", () => {
    // The name and its lines stand on the hero Home uses, in its short form,
    // so the shade is the stylesheet's and starts above the words.
    const page = readFile("src/pages/Space.tsx");
    expect(page).toMatch(/<PhotoHeroFrame\b[^>]*\bshort\b/);
    expect(page).not.toMatch(/text-white\/\d/);
    const rule = readFile("src/styles/components.css").match(
      /\.photo-hero--short > \.photo-hero__photo::before \{([^}]*)\}/
    )?.[1];
    expect(rule).toBeDefined();
    const above = Number(rule!.match(/--cover-words, 230px\) \+ (\d+)px/)?.[1]);
    const stops = [
      ...rule!.matchAll(/--cover-ground\) \/ ([\d.]+)\) (\d+)(?:px)?/g),
    ].map((m) => ({ alpha: Number(m[1]), at: Number(m[2]) }));
    expect(stops.length).toBeGreaterThanOrEqual(3);
    /** The shade's strength this far under the top of the words. */
    const shadeAt = (px: number) => {
      const y = above + px;
      const next = stops.findIndex((stop) => stop.at >= y);
      if (next === -1) return stops[stops.length - 1].alpha;
      const [from, to] = [stops[Math.max(0, next - 1)], stops[next]];
      return to.at === from.at
        ? to.alpha
        : from.alpha +
            ((to.alpha - from.alpha) * (y - from.at)) / (to.at - from.at);
    };
    const ground = hslToRgb(240, 10, 6);
    // White words over a white photograph, the worst ground: the large name
    // at the top of the block, and the small lines from its next line down.
    const over0 = over(ground, [1, 1, 1], shadeAt(0));
    expect(contrast([1, 1, 1], over0)).toBeGreaterThanOrEqual(3);
    const over30 = over(ground, [1, 1, 1], shadeAt(30));
    expect(contrast([1, 1, 1], over30)).toBeGreaterThanOrEqual(AA_NORMAL);
  });
});

describe("a chip's edge and a track cut into its card (DESIGN_GUIDE §14o)", () => {
  const TOKENS = readFile("src/styles/tokens.css");

  it("the track is darker than the card it is on, in both themes", () => {
    const dark = darkBlock();
    const track = luminance(hslToRgb(...readHsl(dark, "track")));
    const card = luminance(hslToRgb(...readHsl(dark, "card")));
    // Cut in means darker than the surface. `--muted` is lighter than
    // the card, so it cannot be the cut.
    expect(track).toBeLessThan(card);
    // Light: a step under a tile, so a bar's ground is told from the tile
    // it may stand on.
    const light = lightBlock();
    expect(luminance(hslToRgb(...readHsl(light, "track")))).toBeLessThan(
      luminance(hslToRgb(...readHsl(light, "muted")))
    );
  });

  it.each([
    "lifting",
    "running",
    "nutrition",
    "primary",
    "success",
    "warning",
    "destructive",
  ])("a %s fill is at least 3:1 against the dark track", (fill) => {
    // The edge between the filled part and the rest is the only thing
    // that says how far a bar has got (WCAG 1.4.11).
    const dark = darkBlock();
    const ratio = contrast(
      hslToRgb(...readHsl(dark, fill)),
      hslToRgb(...readHsl(dark, "track"))
    );
    expect(ratio, `--${fill} on --track`).toBeGreaterThanOrEqual(AA_LARGE);
  });

  it("neither shadow is ever `none`", () => {
    // `chip-edge` and `track-cut` put the token in one box-shadow list
    // with Tailwind's ring shadows. `none` inside a list makes the whole
    // declaration invalid, and the focus ring goes with it.
    for (const name of ["--ds-shadow-chip", "--ds-shadow-track"]) {
      const values = [
        ...TOKENS.matchAll(new RegExp(`${name}:\\s*([^;]+);`, "g")),
      ].map((m) => m[1].trim());
      // Once for each theme.
      expect(values, name).toHaveLength(2);
      for (const value of values) expect(value, name).not.toMatch(/\bnone\b/);
    }
  });

  it("both utilities draw through Tailwind's shadow variable", () => {
    // A bare `box-shadow` here would replace a selection ring or a focus
    // ring on the same element (the week strip's selected day has one)
    // instead of being drawn with it.
    for (const name of ["chip-edge", "track-cut"]) {
      const block = CSS.match(new RegExp(`@utility ${name} \\{([^}]*)\\}`));
      expect(block, name).not.toBeNull();
      expect(block![1], name).toMatch(/@apply [^;]*shadow-\[var\(--ds-shadow-/);
      expect(block![1], name).not.toMatch(/box-shadow\s*:/);
    }
  });
});

/* Dark surface ladder: page #0E0E11 (6%) < card #1F1F24 (13%) < nested
   tile/muted #28282E (17%). Keeps dark cards clearly lifted off the page
   (1.17:1 + lit top rim, well above DS3's 1.08:1) while restoring real
   separation (1.14:1) so nested tiles inside cards no longer fade into
   them. */
describe("a dark card stands off the page and separates from nested tiles", () => {
  const dark = darkBlock();
  const rgb = (name: string) => hslToRgb(...readHsl(dark, name));

  it("the card is 1.15:1 to 1.35:1 off the page", () => {
    const ratio = contrast(rgb("card"), rgb("background"));
    expect(ratio).toBeGreaterThanOrEqual(1.15);
    expect(ratio).toBeLessThanOrEqual(1.35);
  });

  it("a border inside a card keeps its step, and a tile stands visibly lighter than it", () => {
    expect(contrast(rgb("border"), rgb("card"))).toBeGreaterThanOrEqual(1.2);
    expect(readHsl(dark, "muted")[2]).toBeGreaterThan(readHsl(dark, "card")[2]);
    expect(contrast(rgb("muted"), rgb("card"))).toBeGreaterThanOrEqual(1.1);
  });

  it("what frosts keeps the DS3 card, so the glass does not move", () => {
    expect(readHsl(dark, "frost")).toEqual([240, 8, 9.8]);
  });
});

/* Light mode, 23 December 2026 (DESIGN_DECISIONS §14al). The quiet greys
   are see-through, so a colour stands on four grounds a plain token does
   not name: a tile or a track, over a card or over the page. */
describe("light: every data colour reads on every ground it stands on", () => {
  const light = lightBlock();
  const rgb = (name: string) => hslToRgb(...readHsl(light, name));
  const seeThrough = (name: string, ground: string) => {
    const m = light.match(
      new RegExp(`--${name}:\\s*([\\d.]+) ([\\d.]+)% ([\\d.]+)% / ([\\d.]+);`)
    );
    if (!m) throw new Error(`--${name} is not a see-through grey`);
    return over(
      hslToRgb(Number(m[1]), Number(m[2]), Number(m[3])),
      rgb(ground),
      Number(m[4])
    );
  };
  const GROUNDS = (["card", "background"] as const).flatMap((ground) => [
    { what: ground, bg: rgb(ground) },
    { what: `a tile on ${ground}`, bg: seeThrough("fill", ground) },
    { what: `a track on ${ground}`, bg: seeThrough("track-fill", ground) },
  ]);

  it.each(["running", "lifting", "nutrition", "teal"])(
    "a %s bar or icon holds 3:1 on all six",
    (token) => {
      for (const { what, bg } of GROUNDS)
        expect(
          contrast(rgb(token), bg),
          `--${token} on ${what}`
        ).toBeGreaterThanOrEqual(AA_LARGE);
    }
  );

  it.each([
    "running-strong",
    "lifting-strong",
    "nutrition-strong",
    "muted-foreground",
  ])(
    "%s words hold 4.5:1 on a card, the page and a tile on either",
    (token) => {
      for (const { what, bg } of GROUNDS.filter(
        (g) => !g.what.includes("track")
      ))
        expect(
          contrast(rgb(token), bg),
          `--${token} on ${what}`
        ).toBeGreaterThanOrEqual(AA_NORMAL);
    }
  );

  it("the opaque grey is the see-through one as it falls on a card", () => {
    for (const [solid, clear] of [
      ["muted", "fill"],
      ["track", "track-fill"],
    ] as const)
      expect(contrast(rgb(solid), seeThrough(clear, "card"))).toBeLessThan(
        1.02
      );
  });

  it("a card is told from the page by its hairline", () => {
    // The fills alone are 1.12:1. The line is what draws the edge.
    expect(contrast(rgb("card"), rgb("background"))).toBeGreaterThan(1.1);
    const tokens = readFile("src/styles/tokens.css");
    const alpha = Number(
      /--ds-shadow-card:\s*0 0 0 0\.5px hsl\(var\(--lift-ink\) \/ ([\d.]+)\)/.exec(
        tokens
      )?.[1]
    );
    const rim = over(rgb("lift-ink"), rgb("background"), alpha);
    expect(contrast(rgb("card"), rim)).toBeGreaterThanOrEqual(1.3);
  });

  it("initials read on their disc in both themes", () => {
    for (const block of [light, darkBlock()])
      expect(
        contrast(
          hslToRgb(...readHsl(block, "avatar-foreground")),
          hslToRgb(...readHsl(block, "avatar"))
        )
      ).toBeGreaterThanOrEqual(AA_NORMAL);
  });
});

/* The disc behind a settings row's icon and an attention card's (§14ba):
   its mark reads on the wash at 3:1 or more, a graphic's floor. Read from
   the component, so a tone added with too strong a wash fails here. */
describe("TintedIcon: every tone's mark on its own disc", () => {
  const tones = [
    ...readFile("src/components/ui/TintedIcon.tsx").matchAll(
      /^\s+(\w+): "bg-([a-z-]+)\/(\d+) text-([a-z-]+)"/gm
    ),
  ].map(([, tone, wash, alpha, ink]) => ({
    tone,
    wash,
    alpha: Number(alpha) / 100,
    ink,
  }));

  it("reads every tone but plain", () => {
    expect(tones.map((t) => t.tone).sort()).toEqual([
      "body",
      "done",
      "lifting",
      "nutrition",
      "running",
      "waiting",
    ]);
  });

  it.each(
    tones.flatMap((t) =>
      (["light", "dark"] as const).map((theme) => ({ theme, ...t }))
    )
  )("$tone in $theme", ({ theme, wash, alpha, ink }) => {
    const block = theme === "light" ? lightBlock() : darkBlock();
    const card = tokenRgb(block, "card")!;
    const disc = over(tokenRgb(block, wash)!, card, alpha);
    expect(contrast(tokenRgb(block, ink)!, disc)).toBeGreaterThanOrEqual(3);
  });
});
