/**
 * The right-hand side of each page's share picture: the page's own part,
 * drawn from the figures the page itself prints (`src/website/data/`), its
 * photographs (`src/website/photos/`) and the app's screens
 * (`src/website/screens/`), so a picture cannot say what its page does not.
 */
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { estimate1RMRange } from "../../src/lib/analytics";
import { EXAMPLE } from "../../src/website/data/example";
import { FOOD_TARGET, PLATES, WEEK6 } from "../../src/website/data/week";
import { CARBS_BY_DAY } from "../../src/website/data/pro";
import { PACES } from "../../src/website/data/paces";
import { PLAN_FACTS } from "../../src/website/data/planFacts";
import { STARTER } from "../../src/website/data/starter";
import type { PlanKey, SessionKind } from "../../src/website/data/types";
import {
  SCREEN_HEIGHT,
  SCREEN_WIDTH,
  type ScreenName,
} from "../../src/website/screens/names";
import type { SitePageKey } from "../../src/website/sitePages";

export const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const TYPES: Record<string, string> = {
  webp: "image/webp",
  woff2: "font/woff2",
  png: "image/png",
};
export function dataUrl(path: string): string {
  const type = TYPES[path.split(".").at(-1)!];
  return `data:${type};base64,${readFileSync(join(root, path)).toString("base64")}`;
}

const photo = (name: string, at = "50% 30%", width = 400) =>
  `<img class="photo" src="${dataUrl(`src/website/photos/home-${name}-${width}.webp`)}" style="object-position:${at}">`;
/** A screen, or the part of it from `from` (0 to 1) of its height down, for
 *  one whose top is the dimmed page behind a sheet. */
const screen = (name: ScreenName, place: string, from = 0) =>
  `<div class="screen" style="${place}"><img src="${dataUrl(`src/website/screens/${name}.webp`)}" style="margin-top:-${(from * SCREEN_HEIGHT * 100) / SCREEN_WIDTH}%"></div>`;

const SPORT: Record<SessionKind, string> = {
  lift: "lift",
  hard: "run",
  easy: "run",
  long: "run",
  race: "run",
  rest: "rest",
} as Record<SessionKind, string>;
const DAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const clock = (seconds: number) => {
  const s = Math.round(seconds);
  const [h, m] = [Math.floor(s / 3600), Math.floor((s % 3600) / 60)];
  const two = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
};

/** Home: the told week, each day its photograph. */
const HOME_PHOTOS: readonly [string, string][] = [
  ["legs-back-squat", "50% 20%"],
  ["run-tempo", "50% 20%"],
  ["run-city-night", "50% 20%"],
  ["rest-coffee", "50% 30%"],
  ["push-dumbbell-press", "50% 30%"],
  ["run-long-forest", "50% 20%"],
  ["rest-laugh", "50% 20%"],
];
const weekOfPhotos = `<div class="days">${WEEK6.days
  .map(({ sessions: [s] }, i) => {
    const [name, at] = HOME_PHOTOS[i];
    return `<div class="day ${SPORT[s.kind]}">${photo(name, at)}<b>${DAY[i]}</b><i>${s.short}</i></div>`;
  })
  .join("")}</div>`;

/** Hybrid: the same week as bars, a minute a step, by sport. */
const longest = Math.max(
  ...WEEK6.days.map((d) => d.sessions.reduce((sum, s) => sum + s.minutes, 0))
);
const weekOfMinutes = `<div class="card week">${WEEK6.days
  .map(({ sessions: [s] }, i) => {
    const words = s.kind === "rest" ? "Rest" : `${s.minutes} min`;
    const width = s.minutes ? Math.round((s.minutes / longest) * 268) : 0;
    return `<p><b>${DAY[i]}</b><span class="bar ${SPORT[s.kind]}" style="width:${width}px"></span><em>${words}</em></p>`;
  })
  .join("")}</div>`;

/** A plan's weeks as columns of km, the long run in each in full colour. */
function skyline(key: PlanKey, height: number, width: number): string {
  const { km, longKm, weeks } = PLAN_FACTS[key];
  const top = Math.max(...km);
  const step = width / weeks;
  const bars = km.map((all, i) => {
    const x = i * step + step * 0.11;
    const w = step * 0.78;
    const h = (all / top) * height;
    const long = (longKm[i] / top) * height;
    const race = i === weeks - 1;
    return `<rect x="${x}" y="${height - h}" width="${w}" height="${h}" rx="${Math.min(8, w / 3)}" class="${race ? "ink" : "soft"}"/>${
      long
        ? `<rect x="${x}" y="${height - long}" width="${w}" height="${long}" rx="${Math.min(8, w / 3)}" class="run"/>`
        : ""
    }`;
  });
  return `<svg class="sky" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${bars.join("")}</svg>`;
}
const plan = (key: PlanKey) => {
  const { weeks, longestKm, km } = PLAN_FACTS[key];
  return `<div class="card plan"><div class="top"><p><b>${weeks}</b> weeks</p><p><b>${Math.max(...km)}</b> km in the biggest</p></div>${skyline(key, 268, 484)}<p class="axis"><span>Week 1</span><span>Race week</span></p><p class="key"><i class="run"></i>Long run, up to ${longestKm} km</p></div>`;
};
const fourPlans = `<div class="four">${(
  ["5k", "10k", "half", "marathon"] as const
)
  .map(
    (key) =>
      `<div class="card mini"><p><b>${PLAN_FACTS[key].race}</b>${PLAN_FACTS[key].weeks} weeks</p>${skyline(key, 128, 226)}</div>`
  )
  .join("")}</div>`;

/** First 5K: a row a stage, walking pale and running in colour. */
const stages = `<div class="card stages">${STARTER.stages
  .map(({ stage, steps }) => {
    const all = steps.reduce((sum, s) => sum + s.seconds, 0);
    return `<p><b>${stage}</b><span>${steps
      .map(
        (s) =>
          `<i class="${s.kind}" style="flex:${(s.seconds / all) * 100}"></i>`
      )
      .join("")}</span></p>`;
  })
  .join(
    ""
  )}<p class="key"><i class="run"></i>Run<i class="walk"></i>Walk</p></div>`;

/** The calculators' own sums, worked for the example runner. */
const paces = PACES.find((p) => p.tenKS === EXAMPLE.tenKS)!;
const band = ([fast, slow]: readonly [number, number]) =>
  `${clock(fast)} to ${clock(slow)}`;
const paceRows = `<div class="card table"><h2>10K in ${clock(paces.tenKS)}</h2>${[
  ["Easy", paces.easy],
  ["Marathon", paces.marathon],
  ["Tempo", paces.tempo],
  ["Interval", paces.interval],
]
  .map(
    ([name, pace]) =>
      `<p><span>${name as string}</span><b>${band(pace as readonly [number, number])}</b><em>/km</em></p>`
  )
  .join("")}</div>`;

/* Monday's squat, as a set taken to its end. */
const MAX_SET = { kg: PLATES.kg, reps: 5 };
const { low, high } = estimate1RMRange(MAX_SET.kg, MAX_SET.reps)!;
const SCALE = [50, 80] as const;
const along = (kg: number) =>
  `${((kg - SCALE[0]) / (SCALE[1] - SCALE[0])) * 100}%`;
if (low < SCALE[0] || high > SCALE[1])
  throw new Error(`${low} to ${high} kg is off the drawn scale`);
const oneRepMax = `<div class="card max"><h2>${MAX_SET.kg} kg × ${MAX_SET.reps}</h2><p class="big">${low} to ${high} <em>kg</em></p><div class="scale"><i style="left:${along(low)};right:calc(100% - ${along(high)})"></i></div><p class="axis"><span>50</span><span>60</span><span>70</span><span>80 kg</span></p></div>`;

const share = {
  protein: FOOD_TARGET.protein * 4,
  carbs: FOOD_TARGET.carbs * 4,
  fat: FOOD_TARGET.fat * 9,
};
const calories = `<div class="card max"><h2>A day</h2><p class="big">${FOOD_TARGET.kcal.toLocaleString("en-GB")} <em>kcal</em></p><div class="split"><i style="flex:${share.protein}"></i><i style="flex:${share.carbs}"></i><i style="flex:${share.fat}"></i></div><p class="macros"><span><b>${FOOD_TARGET.protein}g</b>Protein</span><span><b>${FOOD_TARGET.carbs}g</b>Carbs</span><span><b>${FOOD_TARGET.fat}g</b>Fat</span></p></div>`;

/** A plate's look: the discs are the colours a gym's are, by weight. */
const DISC: Record<number, [height: number, width: number, colour: string]> = {
  15: [236, 40, "#E5B62F"],
  1.25: [104, 18, "#8E8E99"],
};
const bar = (extra = "") => {
  const side = PLATES.perSide.map((kg) => DISC[kg]);
  let x = 212;
  const discs = side.map(([h, w, colour]) => {
    const rect = `<rect x="${x}" y="${140 - h / 2}" width="${w}" height="${h}" rx="9" fill="${colour}"/>`;
    x += w + 5;
    return rect;
  });
  return `<svg class="bar" ${extra} viewBox="0 0 500 280"><rect x="0" y="132" width="198" height="16" fill="#A9A9B4"/><rect x="196" y="112" width="13" height="56" rx="4" fill="#777782"/><rect x="209" y="126" width="291" height="28" rx="5" fill="#BDBDC7"/>${discs.join("")}</svg>`;
};
const plates = `<div class="card max"><h2>Each side</h2><p class="big">${PLATES.perSide.join(" + ")} <em>kg</em></p>${bar()}<p class="note">${PLATES.kg} kg on a ${PLATES.barKg} kg bar</p></div>`;

const fourTools = `<div class="four"><div class="card tool"><p>Easy pace</p><b>${clock(paces.easy[0])}</b><em>/km</em></div><div class="card tool"><p>One-rep max</p><b>${low} to ${high}</b><em>kg</em></div><div class="card tool"><p>Calories a day</p><b>${FOOD_TARGET.kcal.toLocaleString("en-GB")}</b><em>kcal</em></div><div class="card tool"><p>Plates a side</p><b>${PLATES.perSide.join(" + ")}</b><em>kg</em></div></div>`;

/** Pro: the told week's carbs, more on the harder days. */
const lowest = Math.min(...CARBS_BY_DAY.map((d) => d.carbs)) - 60;
const most = Math.max(...CARBS_BY_DAY.map((d) => d.carbs));
const carbs = `<div class="card carbs"><h2>Carbs that follow your training</h2><div>${CARBS_BY_DAY.map(
  (d, i) =>
    `<p><b>${d.carbs}g</b><i style="height:${Math.round(((d.carbs - lowest) / (most - lowest)) * 230)}px"></i><span>${DAY[i]}</span></p>`
).join("")}</div></div>`;

const list = (title: string, lines: readonly string[]) =>
  `<div class="card list"><h2>${title}</h2>${lines.map((line) => `<p>${line}</p>`).join("")}</div>`;

type Shown = readonly [name: ScreenName, from?: number];
const screens = (first: Shown, second: Shown) =>
  `<div class="pair">${screen(first[0], "top:64px;left:0", first[1])}${screen(second[0], "top:150px;left:300px", second[1])}</div>`;

/** Each page's part. Home's stands under its words, the rest beside them. */
export const PARTS: Partial<Record<SitePageKey, string>> = {
  home: weekOfPhotos,
  lifting: screens(["set-log"], ["muscle-map", 0.064]),
  running: screens(["run-detail"], ["race-day", 0.172]),
  food: `<div class="pair">${screen("food-day", "top:64px;left:60px;width:436px", 0.03)}</div>`,
  social: screens(["challenge", 0.273], ["circle", 0.151]),
  pro: carbs,
  racePlans: fourPlans,
  first5k: stages,
  plan5k: plan("5k"),
  plan10k: plan("10k"),
  planHalf: plan("half"),
  planMarathon: plan("marathon"),
  hybrid: weekOfMinutes,
  history: list("Files Tropos reads", [
    "Runs as GPX or TCX",
    "Lifts as CSV, from Hevy or Strong",
    "Weigh-ins as CSV",
    "Meals as CSV",
  ]),
  tools: fourTools,
  toolPace: paceRows,
  toolMax: oneRepMax,
  toolCalories: calories,
  toolPlates: plates,
  help: list("Answers about", [
    "Your plan",
    "Runs",
    "Lifts",
    "Food",
    "Pro",
    "Your account",
  ]),
  about: `<div class="crew">${photo("run-street-crew", "50% 40%", 1200)}</div>`,
  press: screens(["home-today"], ["train-week"]),
  proInfo: list("Before you pay by card", [
    "The price and when it renews",
    "How to cancel",
    "Refunds",
    "Who sells it",
    "Where to write",
  ]),
};
