/**
 * The run a stretch is cut from on the Social page, and what cutting one
 * comes to. The route is the site's 10 km example along the Thames
 * (`scripts/website/flight/thames10k.json`), in metres on the picture
 * `art/stretch-streets-*.webp`; the streets are OpenFreeMap's, drawn on
 * 24 December 2026 in the app's dark map colours.
 */
export const ROUTE_BOX = { width: 3840, height: 1800 } as const;
export const ROUTE =
  "M3750 1435L3735 1393L3698 1358L3680 1349L3664 1369L3424 1237L3237 1129L3211 1121L3169 1149L3147 1138L3142 1111L3150 1086L2899 996L2822 1101L2700 1036L2629 983L2427 942L2411 980L2381 922L2301 899L2243 897L2236 878L2204 842L2131 811L2106 815L2075 786L2005 760L1754 744L1702 740L1630 755L1574 740L1497 746L1336 730L1324 746L1322 772L1306 783L1280 784L1197 821L1127 825L1115 817L1090 820L1048 783L1029 775L998 776L950 762L693 842L625 885L628 903L587 926L492 1022L411 1221L369 1472L356 1587L400 1585L397 1599L133 1589L94 1580L84 1560L122 1295L173 1035L287 788L417 643L646 530L667 511L665 500L886 454L966 457L1217 444L1327 445L1397 417L1419 474L1449 470L1725 482L1926 509L1944 503L1959 463L2026 469L2078 462L2206 490L2213 501L2230 498L2470 573L2480 595L2465 650L2467 675L2484 683L2568 679L2619 691L2652 712L2858 747L2867 732L2997 754L3022 752L3041 710L3036 693L3144 627L3292 652L3419 642L3517 681L3528 700L3499 910L3456 1013L3441 1026L3424 1088L3411 1105L3381 1192L3370 1206L3361 1194L3233 1127";
export const ROUTE_METRES = 10_000;

/** The shortest segment the app makes, and what it says below that
 *  (`src/lib/segments.ts`, held to it by `social/__tests__`). */
export const MIN_METRES = 400;
export const TOO_SHORT = "A segment needs to be at least 400 m.";

/** What a shared route leaves out at each end, in metres
 *  (`DEFAULT_CLIP_METERS`, on by default). */
export const HIDDEN = 200;

/** Four made-up runners' paces on each kilometre, in seconds. */
const RUNNERS: readonly { name: string; paces: readonly number[] }[] = [
  { name: "Tom", paces: [312, 309, 311, 318, 322, 326, 331, 334, 338, 341] },
  { name: "Maya", paces: [335, 331, 327, 324, 321, 318, 315, 312, 308, 304] },
  { name: "You", paces: [330, 330, 325, 318, 316, 319, 322, 325, 322, 315] },
  { name: "Priya", paces: [348, 342, 339, 340, 336, 338, 335, 337, 333, 330] },
];

export interface BoardRow {
  name: string;
  seconds: number;
  /** Seconds a kilometre. */
  paceS: number;
}

/** Each runner's time from one point of the run to another, fastest
 *  first. */
export function boardFor(from: number, to: number): BoardRow[] {
  return RUNNERS.map(({ name, paces }) => {
    let seconds = 0;
    for (let km = 0; km < paces.length; km++) {
      const start = Math.max(from, km * 1000);
      const end = Math.min(to, (km + 1) * 1000);
      if (end > start) seconds += ((end - start) / 1000) * paces[km];
    }
    return { name, seconds, paceS: seconds / ((to - from) / 1000) };
  }).sort((a, b) => a.seconds - b.seconds);
}

/** "400 m", "1.2 km" */
export const lengthLabel = (metres: number): string =>
  metres < 1000
    ? `${String(metres)} m`
    : `${(metres / 1000).toFixed(metres % 100 === 0 ? 1 : 2)} km`;
