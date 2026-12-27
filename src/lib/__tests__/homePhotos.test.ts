/**
 * The photographs behind a day's session on Home and Train
 * (src/assets/home/README.md): which one a day gets, that every file is
 * recorded and shown, and that the words stay readable over the brightest
 * spot of each, at the size each page draws it.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { addLocalDays, localDateString } from "../dateHelpers";
import {
  CARD_CUT,
  DAYLIGHT,
  HOME_PHOTOS,
  liftBestPhoto,
  liftPhoto,
  restPhoto,
  runBestPhoto,
  runPhoto,
} from "../homePhotos";

const DIR = resolve(process.cwd(), "src/assets/home");
const files = readdirSync(DIR).filter((f) => f.endsWith(".webp"));
const name = (src: string) => basename(src).replace(/(-[\w-]{8})?\.webp$/, "");
const shown = new Set(Object.values(HOME_PHOTOS).flat().map(name));

function checkRecords(dir: string, manifests: string[]) {
  const assets = readdirSync(dir).filter((f) => f.endsWith(".webp"));
  const recorded = manifests.flatMap(
    (f) =>
      (
        JSON.parse(readFileSync(resolve(dir, f), "utf8")) as {
          images: { asset: string; sha256: string; license: string }[];
        }
      ).images
  );
  expect(recorded.map((r) => r.asset).sort()).toEqual(assets.sort());
  for (const { asset, sha256, license } of recorded) {
    const bytes = readFileSync(resolve(dir, asset));
    expect(createHash("sha256").update(bytes).digest("hex"), asset).toBe(
      sha256
    );
    // Only Unsplash+ comes with releases for the faces.
    expect(license, asset).toBe("Unsplash+ License");
  }
}

describe("the set", () => {
  it("shows every file it ships", () => {
    expect(files.map(name).sort()).toEqual([...shown].sort());
  });

  it("records where each file came from, as the file that ships", () => {
    checkRecords(
      DIR,
      readdirSync(DIR).filter((f) => f.startsWith("sources-"))
    );
  });
});

describe("which photograph a day gets", () => {
  const days = Array.from({ length: 400 }, (_, i) =>
    localDateString(addLocalDays(new Date(2026, 0, 1, 12), i))
  );

  it("never shows the same easy run or rest day two days running", () => {
    for (let i = 1; i < days.length; i += 1) {
      expect(runPhoto("easy", days[i])).not.toBe(runPhoto("easy", days[i - 1]));
      expect(runPhoto(null, days[i])).not.toBe(runPhoto(null, days[i - 1]));
      expect(restPhoto(days[i])).not.toBe(restPhoto(days[i - 1]));
    }
  });

  it("gives each kind of run its own set", () => {
    for (const kind of ["tempo", "intervals", "long", "race"] as const)
      expect(HOME_PHOTOS[kind]).toContain(runPhoto(kind, days[0]));
    expect(HOME_PHOTOS.easy).toContain(runPhoto(null, days[0]));
  });

  it("tells a week's two days of one split apart, the same every week", () => {
    const a = liftPhoto({ dayType: "pull", title: "Pull A" });
    const b = liftPhoto({ dayType: "pull", title: "Pull B" });
    expect(a).not.toBe(b);
    expect(liftPhoto({ dayType: "pull", title: "Pull B" })).toBe(b);
  });

  it("shows a deadlift on the programme's deadlift days", () => {
    for (const [dayType, title] of [
      ["legs", "Legs B"],
      ["lower", "Lower B"],
    ])
      expect(liftPhoto({ dayType, title })).toMatch(/deadlift/);
    expect(liftPhoto({ dayType: "legs", title: "Legs A" })).toMatch(/squat/);
    expect(liftPhoto({ dayType: "lower", title: "Lower A" })).toMatch(/squat/);
  });

  it("shows five photographs in a week of push, pull, legs, upper and lower", () => {
    const week = ["push", "pull", "legs", "upper", "lower"].map((dayType) =>
      liftPhoto({ dayType, title: dayType })
    );
    expect(new Set(week).size).toBe(5);
  });

  it("reads a day a person named by what it trains", () => {
    const photo = (muscleGroups?: string) =>
      liftPhoto({ dayType: "custom", title: "Monday", muscleGroups });
    expect(photo("Chest · Triceps")).toBe(HOME_PHOTOS.push[0]);
    expect(photo("Back · Biceps")).toBe(HOME_PHOTOS.pull[0]);
    expect(photo("Quads · Glutes")).toBe(HOME_PHOTOS.legs[0]);
    expect(photo()).toBe(HOME_PHOTOS.full[0]);
  });
});

describe("which photograph a new best gets", () => {
  const best = (exercise: string, category?: string) =>
    basename(liftBestPhoto({ name: exercise, category }));

  it("is the movement's own where there is one", () => {
    expect(best("Romanian Deadlift", "Legs")).toMatch(/deadlift/);
    expect(best("Front Squat", "Legs")).toMatch(/front-squat/);
    expect(best("Barbell Squat", "Legs")).toMatch(/back-squat/);
    expect(best("Pull-Ups", "Back")).toMatch(/pull-up/);
    expect(best("Dumbbell Bench Press", "Chest")).toMatch(/dumbbell-press/);
  });

  it("is otherwise one of what the exercise trains", () => {
    expect(best("Bench Press", "Chest")).toMatch(/^home-push/);
    expect(best("Barbell Row", "Back")).toMatch(/^home-pull/);
    expect(best("Leg Press", "Legs")).toMatch(/^home-legs/);
    // A person's own exercise, which the library has no group for.
    expect(best("Sled drag")).toMatch(/^home-full-body/);
  });

  it("tells the longest run from the fastest", () => {
    expect(name(runBestPhoto("distance"))).toMatch(/long/);
    expect(name(runBestPhoto("speed"))).toMatch(/tempo/);
  });
});

/* ─── What is written on them ──────────────────────────────────── */

const css = readFileSync(
  resolve(process.cwd(), "src/styles/components.css"),
  "utf8"
);

/** A shade's stops in the stylesheet: how dark, and how far down. */
function shade(
  selector: string,
  safeTop = SAFE_TOP
): { alpha: number; px: number | null }[] {
  const block = new RegExp(
    `\\n${selector.replace(/[.:[\]]/g, "\\$&")} \\{([^}]*)\\}`
  ).exec(css)?.[1];
  if (!block) throw new Error(`no ${selector} in components.css`);
  return [
    ...block.matchAll(
      /hsl\(var\(--cover-ground\)(?: \/ ([\d.]+))?\) (?:calc\(var\(--safe-top\) \+ (\d+)px\)|(\d+)(?:px)?(?!%|\d)|100%)/g
    ),
  ].map(([, alpha, afterSafeTop, px]) => ({
    alpha: Number(alpha ?? 1),
    px:
      afterSafeTop !== undefined
        ? safeTop + Number(afterSafeTop)
        : px !== undefined
          ? Number(px)
          : null,
  }));
}

/* A 390 pt iPhone. Home's photograph is 65% of 844 pt tall, under a 47 pt
   status bar, with a two-line hero's words on it. Train's is a card in the
   page's 16 pt margins, 46% of the height, its own shade under the header
   left out; its words are a run's, whose facts take two lines. */
const HOME = { W: 390, H: 549, WORDS: 197 };
const CARD = { W: 358, H: 388, WORDS: 245 };
/* The weekly review's pages, under the story's header (`photo-hero--story`):
   half the height, on the light page, whose sheet's round shoulder has the
   photograph run on 28 px under it; the first page's words, and the last
   one's with "The week ahead" over them. */
const STORY = { W: 390, H: 450, WORDS: 156 };
const STORY_AHEAD = { W: 390, H: 450, WORDS: 176 };
/* The short card's, a third of the height, each photograph slid to its own cut:
   with its name and button, and with a first session's step under the name
   on one line and on two ("Pick a weight you could lift 3 more times than
   the reps ask."). WORDS is `--cover-words`, the foot's 16 px in it. */
const BRIEF = { W: 358, H: 270, WORDS: 162 };
const STEP = { W: 358, H: 270, WORDS: 190 };
const TWO_LINE_STEP = { W: 358, H: 270, WORDS: 210 };
/* The same card on the smallest phone and on the iPhone Duo open. */
const SMALL = { W: 288, H: 240, WORDS: 162 };
const SMALL_STEP = { W: 288, H: 266, WORDS: 210 };
const DUO = { W: 480, H: 240, WORDS: 162 };
const DUO_STEP = { W: 480, H: 266, WORDS: 190 };
const LIFT_CARDS = [
  BRIEF,
  STEP,
  TWO_LINE_STEP,
  SMALL,
  SMALL_STEP,
  DUO,
  DUO_STEP,
];

/** How far up a lift's photograph is slid on the card, px: the stylesheet's
 *  `object-position` beside `--card-cut`. */
function slid({ W, H, WORDS }: typeof HOME, cut: number): number {
  const picture = W * 1.4;
  return -Math.min(
    0,
    Math.max(H - Math.max(WORDS, 162) - cut * picture, H - picture)
  );
}
const SAFE_TOP = 47;
const GROUND = [14, 14, 17];

/** What the foot of Home's photograph fades to on the dark page, in the
 *  session's colour (§14az), read from the stylesheet. */
const TINTS = Object.fromEntries(
  (["run", "lift"] as const).map((sport) => {
    const [, h, sat, light] =
      new RegExp(
        `\\.dark \\.photo-hero\\[data-hero-sport="${sport}"\\] \\{\\s*--cover-ground: (\\d+) (\\d+)% (\\d+)%;`
      ).exec(css) ?? [];
    const [H, S, L] = [Number(h), Number(sat) / 100, Number(light) / 100];
    const part = (n: number) => {
      const k = (n + H / 30) % 12;
      const a = S * Math.min(L, 1 - L);
      return Math.round(
        255 * (L - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))
      );
    };
    return [sport, [part(0), part(8), part(4)]];
  })
);

const channel = (v: number) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const luminance = ([r, g, b]: number[]) =>
  0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
const contrast = (a: number, b: number) =>
  (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

function alphaAt(
  stops: { alpha: number; px: number | null }[],
  height: number,
  y: number
): number {
  if (y < 0 || y > height) return 0;
  const at = stops.map((s) => ({ alpha: s.alpha, px: s.px ?? height }));
  const next = at.findIndex((s) => s.px >= y);
  // Past the last stop it stays as it is there.
  if (next === -1) return at[at.length - 1].alpha;
  if (next === 0) return at[0].alpha;
  const [from, to] = [at[next - 1], at[next]];
  return (
    from.alpha +
    ((to.alpha - from.alpha) * (y - from.px)) / (to.px - from.px || 1)
  );
}

describe("the words on them", () => {
  const top = shade(".photo-hero__photo::after");
  const foot = shade(".photo-hero__photo::before");
  const briefFoot = shade(".photo-hero--brief > .photo-hero__photo::before");
  const white = luminance([244, 244, 246]);
  /** `--muted-foreground` on a photograph, 240 6% 88%. */
  const quiet = luminance([223, 223, 226]);
  /** Where a page's words start, and [what, its colour, the ratio it
   *  needs, top, foot, left, right] of each line. */
  type Line = readonly [string, number, number, number, number, number, number];
  const homeWords = HOME.H - HOME.WORDS;
  const cardWords = CARD.H - CARD.WORDS;
  const briefWords = BRIEF.H - BRIEF.WORDS;
  const isLift = (size: typeof HOME) => LIFT_CARDS.includes(size);
  const onHome: Line[] = [
    ["the date", white, 4.5, 86, 108, 16, 112],
    ["the plan's week", quiet, 4.5, 86, 108, 112, 250],
    ["the facts", white, 4.5, homeWords - 1, homeWords + 22, 16, 360],
    ["the title", white, 3, homeWords + 28, homeWords + 88, 16, 330],
    ["the numbers", white, 4.5, homeWords + 90, homeWords + 140, 16, 300],
  ];
  const PAGES: [string, typeof HOME, Line[], number[]?][] = [
    ["Home", HOME, onHome],
    ["Home, on a dark run's red", HOME, onHome, TINTS.run],
    ["Home, on a dark lift's purple", HOME, onHome, TINTS.lift],
    [
      "Train",
      CARD,
      [
        ["the facts", white, 4.5, cardWords - 1, cardWords + 46, 16, 342],
        ["the title", white, 3, cardWords + 50, cardWords + 110, 16, 342],
        ["what it is", quiet, 4.5, cardWords + 112, cardWords + 160, 16, 342],
      ],
    ],
    [
      "the short card",
      BRIEF,
      [
        ["the facts", white, 4.5, briefWords - 1, briefWords + 22, 16, 300],
        ["the title", white, 3, briefWords + 28, briefWords + 86, 16, 342],
      ],
    ],
    ...[STORY, STORY_AHEAD].map((size): [string, typeof HOME, Line[]] => {
      const over = size.WORDS - STORY.WORDS;
      const words = size.H - size.WORDS;
      const title = words + over;
      return [
        over ? "the review's week ahead" : "the review's first page",
        size,
        [
          ["the week and its dates", quiet, 4.5, 82, 102, 16, 250],
          ...(over
            ? ([
                ["the week ahead", white, 4.5, words, title, 16, 130],
              ] satisfies Line[])
            : []),
          ["the title", white, 3, title, title + 62, 16, 340],
          ["what was done", white, 4.5, title + 64, title + 88, 16, 300],
          ["the week before", quiet, 4.5, title + 88, title + 108, 16, 300],
        ],
      ];
    }),
    ...[STEP, TWO_LINE_STEP].map((size): [string, typeof HOME, Line[]] => {
      const words = size.H - size.WORDS;
      return [
        `Train's lift with a step (${size.WORDS} px of words)`,
        size,
        [
          ["the facts", white, 4.5, words - 1, words + 22, 16, 300],
          ["the title", white, 3, words + 28, words + 86, 16, 342],
          ["the step", quiet, 4.5, words + 90, size.H - 76, 16, 342],
        ],
      ];
    }),
  ];

  it("reads the shades' stops from the stylesheet", () => {
    expect(top).toHaveLength(3);
    expect(foot).toHaveLength(5);
    expect(briefFoot).toHaveLength(5);
    expect(css).toContain("--muted-foreground: 240 6% 88%;");
    expect(css).toContain("height: calc(var(--safe-top) + 170px);");
    expect(css).toContain("height: calc(var(--cover-words, 230px) + 150px);");
  });

  it("draws the review's pages at the size measured here, with Home's shade", () => {
    expect(shade(".story-cap::before")).toEqual(top);
    expect(css).toMatch(
      /\.photo-hero--story \{\s*flex: 1 0 auto;\s*min-height: calc\(clamp\(320px, 50svh, 460px\) - var\(--story-head, 0px\)\);/
    );
    expect(css).toMatch(
      /:root:not\(\.dark\) \.photo-hero\.photo-hero--story \{\s*--cover-foot: 28px;/
    );
  });

  it("draws Train's card at the size measured here, with no header shade", () => {
    expect(css).toContain("min-height: clamp(340px, 46svh, 420px);");
    expect(css).toContain("min-height: clamp(240px, 32svh, 300px);");
    expect(css).toContain("height: calc(var(--cover-words, 230px) + 84px);");
    // What the smallest phone's and the Duo's steps make of the height.
    expect(css).toMatch(
      /\.photo-hero--brief \{\s*min-height: [^;]*;\s*padding-top: 56px;/
    );
    expect(css).toMatch(/\.photo-hero--brief \{\s*padding-top: 76px;/);
    // What `slid` works out.
    expect(css.replace(/\s+/g, " ")).toContain(
      "object-position: 50% min( 0px, max( 100cqh - max(var(--cover-words, 162px), 162px) - var(--card-cut) * 140cqw, 100cqh - 140cqw ) );"
    );
    expect(css).toMatch(
      /\.photo-hero--card > \.photo-hero__photo::after \{[^}]*background: none;/
    );
  });

  /** The short card's own cut of each photograph, by its file's name. */
  const cuts = new Map(
    Object.entries(CARD_CUT).map(([photo, cut]) => [name(photo), cut])
  );

  it("cuts every lift's and run's photograph for the short card", () => {
    const { rest, ...trained } = HOME_PHOTOS;
    const sessions = Object.values(trained).flat().map(name);
    expect([...cuts.keys()].sort()).toEqual([...new Set(sessions)].sort());
    expect(rest.map(name).some((photo) => cuts.has(photo))).toBe(false);
    expect(Object.keys(FACES)).toHaveLength(cuts.size - 1);
  });

  /** Where the face is in each photograph, as shares of its height: the
   *  brow, and the mouth. The pull-up is taken from behind. On the
   *  kettlebell's it is at the right-hand edge, beside the facts and above
   *  the name. */
  const FACES: Record<string, [brow: number, mouth: number]> = {
    "home-full-body-kettlebell": [0.31, 0.42],
    "home-legs-back-squat": [0.185, 0.265],
    "home-legs-deadlift": [0.22, 0.3],
    "home-legs-front-squat": [0.18, 0.265],
    "home-pull-dumbbell-row": [0.26, 0.345],
    "home-push-dumbbell-press": [0.48, 0.525],
    "home-push-incline-press": [0.32, 0.395],
    "home-run-city-night": [0.26, 0.365],
    "home-run-intervals": [0.265, 0.33],
    "home-run-long-forest": [0.215, 0.31],
    "home-run-night-crew": [0.295, 0.395],
    "home-run-race-day": [0.335, 0.455],
    "home-run-stone-steps": [0.195, 0.25],
    "home-run-street-crew": [0.345, 0.415],
    "home-run-tempo": [0.215, 0.305],
  };

  it.each(LIFT_CARDS)(
    "keeps the face above the words on a card of $W by $H px, $WORDS px of words",
    async (size) => {
      for (const [photo, [brow, mouth]] of Object.entries(FACES)) {
        const { width, height } = await sharp(
          resolve(DIR, `${photo}.webp`)
        ).metadata();
        expect(height! / width!, photo).toBeCloseTo(1.4, 2);
        const picture = size.W * 1.4;
        const up = slid(size, cuts.get(name(`${photo}.webp`))!);
        const top = size.H - size.WORDS;
        const beside = photo === "home-full-body-kettlebell" ? 28 : 0;
        // One picture on one phone has no more of itself to slide: the man
        // lying down, with a two-line step at 320 px.
        const atItsFoot = up === picture - size.H;
        expect(atItsFoot, photo).toBe(
          photo === "home-push-dumbbell-press" && size === SMALL_STEP
        );
        // The letters start 5 px under the top of their line.
        if (!atItsFoot)
          expect(mouth * picture - up, `${photo}: the mouth`).toBeLessThan(
            top + beside + 5
          );
        // And the brow is not slid off the card's top.
        expect(brow * picture - up, `${photo}: the brow`).toBeGreaterThan(-2);
      }
    }
  );

  it("keeps the week's quiet letters readable on the session's colour", () => {
    // `--muted-foreground` in dark, 240 5% 73%, straight on the page.
    for (const tint of [TINTS.run, TINTS.lift])
      expect(
        contrast(luminance([183, 183, 190]), luminance(tint))
      ).toBeGreaterThanOrEqual(4.5);
  });

  const cases = PAGES.flatMap(([page, size, lines, ground = GROUND]) =>
    files
      .filter((file) => !isLift(size) || cuts.has(name(file)))
      .map((file) => [page, file, size, lines, ground] as const)
  );
  it.each(cases)(
    "on %s are readable over the brightest of %s",
    async (page, file, size, lines, ground) => {
      const { W, H, WORDS } = size;
      const brief = isLift(size);
      const runUp = brief ? 84 : 150;
      const image = sharp(resolve(DIR, file));
      const { width, height } = await image.metadata();
      const scale = Math.max(W / width!, H / height!);
      const w = Math.round(width! * scale);
      const h = Math.round(height! * scale);
      const { data, info } = await image
        .resize(w, h)
        .extract({
          left: Math.floor((w - W) / 2),
          // `object-position: 50% 30%`, or the lift card's own cut
          top: Math.round(
            brief ? slid(size, cuts.get(name(file))!) : (h - H) * 0.3
          ),
          width: W,
          height: H,
        })
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      expect([info.width, info.height, info.channels]).toEqual([W, H, 3]);

      for (const [what, colour, needs, y0, y1, x0, x1] of lines) {
        const under: number[] = [];
        for (let y = y0; y < y1; y += 1) {
          // The words' shade, then the header's, each to its own dark.
          const shades: [number, number[]][] = [
            [
              alphaAt(
                brief ? briefFoot : foot,
                WORDS + runUp,
                y - (H - WORDS - runUp)
              ),
              ground,
            ],
            [
              page.startsWith("Home") || page.startsWith("the review")
                ? alphaAt(top, SAFE_TOP + 170, y)
                : 0,
              GROUND,
            ],
          ];
          for (let x = x0; x < x1; x += 1) {
            const i = (y * W + x) * 3;
            under.push(
              luminance(
                [0, 1, 2].map((c) =>
                  shades.reduce(
                    (v, [a, to]) => v * (1 - a) + to[c] * a,
                    data[i + c]
                  )
                )
              )
            );
          }
        }
        // The brightest fiftieth of what is under the line.
        under.sort((a, b) => a - b);
        const bright = under[Math.floor(under.length * 0.98)];
        expect(contrast(colour, bright), what).toBeGreaterThanOrEqual(needs);
      }
    }
  );
});

/* ─── The bright ones, in the light theme ──────────────────────── */

describe("a daylight photograph", () => {
  const dir = resolve(DIR, "daylight");
  const days = Object.values(DAYLIGHT);
  const header = ".photo-hero[data-daylight] > .photo-hero__photo::after";
  const foot = shade(".photo-hero[data-daylight] > .photo-hero__photo::before");
  /** The light page's foreground and its quiet grey on a photograph
   *  (`.on-daylight`). */
  const ink = luminance([11, 11, 13]);
  const quiet = luminance([49, 49, 53]);

  it("pairs every session with a distinct file for the same slot", () => {
    const set = new Set<string>(Object.values(HOME_PHOTOS).flat());
    expect(new Set(Object.keys(DAYLIGHT))).toEqual(set);
    for (const dark of set) {
      expect(basename(DAYLIGHT[dark].src)).toBe(
        basename(dark).replace(/^home-/, "")
      );
    }
    const shipped = readdirSync(dir).filter((f) => f.endsWith(".webp"));
    expect(days.map(({ src }) => basename(src)).sort()).toEqual(shipped.sort());
  });

  it("records the licence and shipped hash of every daylight file", () => {
    checkRecords(dir, ["sources.json"]);
  });

  it("reads the shades' stops from the stylesheet", () => {
    expect(shade(header)).toHaveLength(3);
    expect(foot).toHaveLength(5);
    expect(css).toContain("height: calc(var(--safe-top) + 130px);");
    expect(css).toContain("height: calc(var(--cover-words, 230px) + 120px);");
    expect(css).toMatch(/\.on-daylight \{[^}]*--muted-foreground: 240 4% 20%;/);
  });

  // 65svh with a 430px floor, as on 320×568, 390×844 and 430×932 phones.
  const frames = [
    { W: 320, H: 430, WORDS: 218, safe: 20 },
    { ...HOME, safe: SAFE_TOP },
    { W: 430, H: 606, WORDS: 197, safe: 59 },
  ];
  const cases = frames.flatMap((frame) =>
    days.map((day) => ({ ...day, ...frame }))
  );
  it.each(cases)(
    "$src is readable at $W px",
    async ({ src, at, W, H, WORDS, safe }) => {
      const top = shade(header, safe);
      const image = sharp(resolve(dir, basename(src)));
      const { width, height, format } = await image.metadata();
      expect([width, height, format]).toEqual([1200, 1680, "webp"]);
      const scale = Math.max(W / width!, H / height!);
      const w = Math.round(width! * scale);
      const h = Math.round(height! * scale);
      const down = Number(/ ([\d.]+)%$/.exec(at)![1]) / 100;
      const { data } = await image
        .resize(w, h)
        .extract({
          left: Math.floor((w - W) / 2),
          top: Math.round((h - H) * down),
          width: W,
          height: H,
        })
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const words = H - WORDS;
      const lines: [string, number, number, number, number, number, number][] =
        [
          [
            "the clock",
            ink,
            4.5,
            Math.floor(safe / 3),
            Math.ceil(safe * 0.75),
            30,
            90,
          ],
          ["the date", ink, 4.5, safe + 39, safe + 61, 16, 112],
          ["the plan's week", quiet, 4.5, safe + 39, safe + 61, 112, 250],
          ["the facts", ink, 4.5, words - 1, words + 22, 16, W - 30],
          ["the title", ink, 3, words + 28, words + 88, 16, W - 60],
          ["the numbers", ink, 4.5, words + 90, words + 140, 16, W - 90],
        ];
      for (const [what, colour, needs, y0, y1, x0, x1] of lines) {
        const under: number[] = [];
        for (let y = y0; y < y1; y += 1) {
          const white = [
            alphaAt(foot, WORDS + 120, y - (H - WORDS - 120)),
            alphaAt(top, safe + 130, y),
          ];
          for (let x = x0; x < x1; x += 1) {
            const i = (y * W + x) * 3;
            under.push(
              luminance(
                [0, 1, 2].map((c) =>
                  white.reduce((v, a) => v * (1 - a) + 255 * a, data[i + c])
                )
              )
            );
          }
        }
        // The darkest fiftieth of what is under the line.
        under.sort((a, b) => a - b);
        const dark = under[Math.floor(under.length * 0.02)];
        expect(contrast(colour, dark), what).toBeGreaterThanOrEqual(needs);
      }
    }
  );
});
