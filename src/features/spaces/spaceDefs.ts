/**
 * Community Spaces — curated space definitions (Spc1, locked 2026-07-12).
 *
 * The public community layer is TROPOS-CREATED only (Spc1a): this
 * config is the entire taxonomy, the same pattern as
 * functions/lib/challengeDefs.js — adding/merging a space is a config
 * change, not a schema migration or a release of new infrastructure.
 * Users join and post; they can never create public spaces
 * (S1's rejection of user-created public communities stands).
 *
 * IMPORTANT: the space id list here is mirrored by the literal
 * allowlist in firestore.rules (isKnownSpaceId) — the parity test in
 * __tests__/spaceDefs.test.ts pins the two lists equal, the same
 * D1-parity idiom as profileFieldRegistry. Adding a space touches
 * all three files (including functions/lib/spaceIds.js for deletion)
 * or the parity tests fail.
 */

import type {
  RaceDistance,
  RoadRaceDistance,
} from "@/features/program/programTypes";

export const RACE_COUNTRIES = {
  GB: "United Kingdom",
  US: "United States",
  FR: "France",
  DE: "Germany",
  IE: "Ireland",
  ES: "Spain",
  JP: "Japan",
  AU: "Australia",
  NL: "Netherlands",
  DK: "Denmark",
  ZA: "South Africa",
  IT: "Italy",
  GR: "Greece",
  CZ: "Czechia",
  AT: "Austria",
} as const;
export type RaceCountryCode = keyof typeof RACE_COUNTRIES;

export type SpaceKind = "interest" | "race" | "location";

/** The road distances an event is listed at, and its plan's. */
export type TrainingRaceDistance = RoadRaceDistance;
/** An ultra is listed as one, with its organiser's kilometres
 *  (`distanceKm`); its plan's distance comes from them
 *  (`raceEventPlanDistance`). */
export type RaceEventDistance = TrainingRaceDistance | "ultra";
/** The distances a plan prepares for (programTypes' `RaceDistance`). */
export type RaceEventPlanDistance = RaceDistance;

/**
 * Event metadata for kind === "race" spaces (Races & Events plan,
 * locked 2026-07-19). Evergreen space, dated metadata: one space per
 * event forever; `dateKey` is pasted forward each edition. Everything
 * downstream derives from `dateKey < today` (card hidden from the
 * training picker, CTA hidden; directory stays visible awaiting a new date) — a stale
 * date degrades gracefully, never lies.
 *
 * RACE-EVENTS-REMOTE (locked 2026-07-20): merging a change to this
 * file mirrors the event blocks into the Firestore doc
 * `config/raceEvents` (sync-race-events.yml), so date updates reach
 * every platform — including stale native binaries — without an app
 * release. Clients render server values over these bundled ones
 * (raceEventOverrides.ts); this config stays the source of truth and
 * the offline fallback.
 */
export interface SpaceEventInfo {
  /** Race day, local date "YYYY-MM-DD". Verified against the official
   *  site when written — never guessed. */
  dateKey: string;
  /** Confirmed race-day choices. dateKey is the final day of this edition;
   * training must use the participant's chosen day, never the whole range. */
  dateKeys?: string[];
  distance: RaceEventDistance;
  /** Exact organiser distance for an ultra, in kilometres. */
  distanceKm?: number;
  city: string;
  /** ISO country code for browsing; UK nations share GB. */
  countryCode: RaceCountryCode;
  /** Emoji flag rendered beside the city (Runna's card anatomy): the
   *  country's, as the Location filter draws it, so every UK race has the
   *  UK flag and one city never has two. */
  countryFlag: string;
  /** Only set where the official site states it — never inferred. */
  elevation?: "flat" | "rolling" | "hilly";
  /** Official event site (nominative use; no logos/brand assets). */
  websiteUrl: string;
  /** The organiser's own page for getting a place (Reg1, 23 November
   *  2026): https, on the race's official domains (`raceOfficialDomains`
   *  in raceEntry.ts), never a reseller, a ticketing marketplace or an
   *  affiliate link, and never guessed. Absent means the race page shows
   *  no entry button. Checked every month by race-entry-link-check.yml. */
  entryUrl?: string;
  /** How places are given, only where that rarely changes ("Entry is by
   *  ballot."). Never a status that moves within an edition, such as
   *  sold out or opening on a date. */
  entryNote?: string;
  /** The organiser's other domains, where its entry page lives on one
   *  that is not the website's (a rebrand, a parent company's site). */
  entryDomains?: string[];
}

export interface SpaceDef {
  /** Firestore path segment (spaces/{id}/…) AND the editorial photo
   *  stem suffix — `space-<id>` in src/assets/editorial/. */
  id: string;
  name: string;
  /** One-line card/header description (the Runna "A space for…" line). */
  tagline: string;
  /** Curated interests and evergreen races; location is reserved. */
  kind: SpaceKind;
  /** Closed-palette accent for tint washes + the no-photo fallback
   *  band: coral = running-flavoured, purple = lifting, brand = mixed. */
  accent: "running" | "lifting" | "brand";
  /** lucide icon name for the fallback band (resolved in the UI layer,
   *  same string-map idiom as challenge icons). */
  icon: string;
  /** Present on every kind === "race" def; never on interest defs. */
  event?: SpaceEventInfo;
}

/**
 * Run26 (2): the plan an event trains for, or null for one no plan holds.
 * A road event's own distance; an ultra's from its kilometres, to the
 * nearest of the plan's ultras with the bands split halfway between them
 * (above the marathon to 65 km a 50K, to 90 km 50 miles, to 130 km a
 * 100K). A Tropos heuristic. Beyond 130 km, nearer 100 miles than 100K,
 * and an ultra without its kilometres, no plan fits.
 */
export function raceEventPlanDistance(
  event: Pick<SpaceEventInfo, "distance" | "distanceKm">
): RaceEventPlanDistance | null {
  if (event.distance !== "ultra") return event.distance;
  const km = event.distanceKm;
  if (typeof km !== "number" || !Number.isFinite(km) || km <= 42.195)
    return null;
  if (km < 65) return "50k";
  if (km < 90) return "50mi";
  if (km < 130) return "100k";
  return null;
}

/** An event a plan can be built for (`raceEventPlanDistance`). */
export function isTrainableRaceEvent(event: SpaceEventInfo): boolean {
  return raceEventPlanDistance(event) !== null;
}

export const SPACE_DEFS: SpaceDef[] = [
  {
    id: "new-to-tropos",
    name: "New to Tropos",
    tagline: "Say hi and ask anything. Everyone here started at zero.",
    kind: "interest",
    accent: "brand",
    icon: "sprout",
  },
  {
    id: "hybrid-training",
    name: "Hybrid Training",
    tagline: "Lift and run in the same week.",
    kind: "interest",
    accent: "brand",
    icon: "zap",
  },
  {
    id: "womens-running",
    name: "Women's Running",
    tagline:
      "A space for women to ask questions and back each other, from first 5Ks to marathons.",
    kind: "interest",
    accent: "running",
    icon: "heart",
  },
  {
    id: "runners",
    name: "Runners",
    tagline: "Routes, races and paces.",
    kind: "interest",
    accent: "running",
    icon: "footprints",
  },
  {
    id: "trail-running",
    name: "Trail Running",
    tagline: "Dirt, hills and long climbs.",
    kind: "interest",
    accent: "running",
    icon: "mountain",
  },
  {
    id: "lifters",
    name: "Lifters",
    tagline: "Programmes, PRs and plates.",
    kind: "interest",
    accent: "lifting",
    icon: "dumbbell",
  },
  {
    id: "triathlon-multisport",
    name: "Triathlon & Multisport",
    tagline: "Swim, bike and run.",
    kind: "interest",
    accent: "running",
    icon: "medal",
  },
  {
    id: "travel-racecations",
    name: "Destination Races",
    tagline:
      "Where are you racing next? Trips, destination races, run-tourism.",
    kind: "interest",
    accent: "brand",
    icon: "plane",
  },
  /* ------------------------------------------------------------------
   * Races & Events — kind "race" (plan locked 2026-07-19, Q5 twelve-
   * race UK catalogue). Dates verified against each race's official
   * site on 2026-07-19; the only annual config duty is pasting the
   * next edition's dateKey forward. Elevation set ONLY where the
   * official site states it. All race spaces are coral (running).
   * ---------------------------------------------------------------- */
  {
    id: "london-marathon",
    name: "London Marathon",
    tagline: "Training for the capital’s 26.2? This is your crew.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      // 2027 is the first two-day edition (Sat 24 + Sun 25 April);
      // dateKey carries the Sunday mass day.
      dateKey: "2027-04-25",
      dateKeys: ["2027-04-24", "2027-04-25"],
      distance: "marathon",
      city: "London",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://www.londonmarathonevents.co.uk/london-marathon",
      entryUrl: "https://www.londonmarathonevents.co.uk/ballot",
      entryNote: "Entry is by ballot.",
    },
  },
  {
    id: "manchester-marathon",
    name: "Manchester Marathon",
    tagline: "The UK's flat and friendly big-city marathon.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-04-18",
      distance: "marathon",
      city: "Manchester",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      elevation: "flat",
      websiteUrl: "https://www.manchestermarathon.co.uk",
      entryUrl: "https://www.manchestermarathon.co.uk/register-your-interest",
    },
  },
  {
    id: "brighton-marathon",
    name: "Brighton Marathon",
    tagline: "A spring marathon by the sea.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-04-04",
      distance: "marathon",
      city: "Brighton",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl:
        "https://www.londonmarathonevents.co.uk/brighton-marathon-weekend",
      entryUrl:
        "https://www.londonmarathonevents.co.uk/brighton-marathon-weekend",
    },
  },
  {
    id: "edinburgh-marathon",
    name: "Edinburgh Marathon",
    tagline: "Scotland's biggest marathon weekend.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-05-30",
      distance: "marathon",
      city: "Edinburgh",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://www.edinburghmarathon.com",
      entryUrl: "https://www.edinburghmarathon.com/marathon",
    },
  },
  {
    id: "great-north-run",
    name: "Great North Run",
    tagline: "The world's biggest half, Newcastle to the sea.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-09-12",
      distance: "half",
      city: "Newcastle",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://www.greatrun.org/events/great-north-run/",
      entryUrl: "https://www.greatrun.org/events/great-north-run/",
      entryNote: "Entry is by ballot.",
    },
  },
  {
    id: "the-big-half",
    name: "The Big Half",
    tagline: "London's community half, Tower Bridge to Cutty Sark.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-09-05",
      distance: "half",
      city: "London",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      elevation: "flat",
      websiteUrl: "https://www.londonmarathonevents.co.uk/big-half",
      entryUrl: "https://www.londonmarathonevents.co.uk/big-half",
    },
  },
  {
    id: "royal-parks-half",
    name: "Royal Parks Half",
    tagline: "13.1 through four Royal Parks in autumn colour.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-10-10",
      distance: "half",
      city: "London",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://www.royalparkshalf.com",
      entryUrl: "https://www.royalparkshalf.com/enter",
      entryNote: "Entry is by ballot.",
    },
  },
  {
    id: "cardiff-half",
    name: "Cardiff Half Marathon",
    tagline: "One of the UK's flattest, best-supported halves.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-10-03",
      distance: "half",
      city: "Cardiff",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      elevation: "flat",
      websiteUrl: "https://www.cardiffhalfmarathon.co.uk",
      entryUrl: "https://www.cardiffhalfmarathon.co.uk/take-part/register/",
    },
  },
  {
    id: "london-10000",
    name: "London 10,000",
    tagline: "Fast, flat 10K finishing outside Buckingham Palace.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-09-26",
      distance: "10k",
      city: "London",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      elevation: "flat",
      websiteUrl: "https://www.londonmarathonevents.co.uk/london-10000",
      entryUrl: "https://www.londonmarathonevents.co.uk/london-10000",
    },
  },
  {
    id: "great-birmingham-run",
    name: "Great Birmingham Run",
    tagline: "Birmingham's biggest running day out.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-05-02",
      distance: "10k",
      city: "Birmingham",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://www.greatrun.org/events/great-birmingham-run/",
      entryUrl: "https://www.greatrun.org/events/great-birmingham-run/",
    },
  },
  {
    id: "great-manchester-run",
    name: "Great Manchester Run",
    tagline: "Europe's biggest 10K, through the heart of Manchester.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-05-23",
      distance: "10k",
      city: "Manchester",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://www.greatrun.org/events/great-manchester-run/",
      entryUrl: "https://www.greatrun.org/events/great-manchester-run/",
    },
  },
  {
    id: "leeds-10k",
    name: "Leeds 10K",
    tagline: "Yorkshire's flagship summer 10K.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-06-13",
      distance: "10k",
      city: "Leeds",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://www.runforall.com/events/10k/leeds-10k/",
      entryUrl: "https://www.runforall.com/events/10k/leeds-10k/",
    },
  },
  // Marathon expansion — dates and sources: docs/proposals/marathon-expansion.md
  {
    id: "yorkshire-marathon",
    name: "Yorkshire Marathon",
    tagline: "Long runs, race plans and support for 26.2 miles around York.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-10-17",
      distance: "marathon",
      city: "York",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl:
        "https://www.runforall.com/events/marathon/yorkshire-marathon/",
      entryUrl: "https://www.runforall.com/events/marathon/yorkshire-marathon/",
    },
  },
  {
    id: "chester-marathon",
    name: "Chester Marathon",
    tagline: "Build towards 26.2 miles with the Chester community.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2026-10-11",
      distance: "marathon",
      city: "Chester",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://www.activeleisureevents.co.uk/marathon",
    },
  },
  {
    id: "loch-ness-marathon",
    name: "Loch Ness Marathon",
    tagline: "Train together for a marathon in the Scottish Highlands.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-09-26",
      distance: "marathon",
      city: "Inverness",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://www.lochnessmarathon.com/event/loch-ness-marathon/",
      entryUrl: "https://caledoniangroupevents.co.uk/loch-ness-marathon",
      entryDomains: ["caledoniangroupevents.co.uk"],
    },
  },
  {
    id: "newport-marathon",
    name: "Newport Marathon",
    tagline: "Training and race-day support for Newport, Wales.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-04-18",
      distance: "marathon",
      city: "Newport",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://newportwalesmarathon.co.uk/",
      entryUrl: "https://newportwalesmarathon.co.uk/register-marathon/",
    },
  },
  {
    id: "belfast-marathon",
    name: "Belfast City Marathon",
    tagline: "Work towards 26.2 miles through Belfast together.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-05-02",
      distance: "marathon",
      city: "Belfast",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://belfastcitymarathon.com/",
      entryUrl: "https://belfastcitymarathon.com/",
    },
  },
  {
    id: "leeds-marathon",
    name: "Rob Burrow Leeds Marathon",
    tagline: "Share your build-up to the Rob Burrow Leeds Marathon.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-05-09",
      distance: "marathon",
      city: "Leeds",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://www.runforall.com/events/marathon/leeds-marathon/",
      entryUrl: "https://www.runforall.com/events/marathon/leeds-marathon/",
    },
  },
  {
    id: "milton-keynes-marathon",
    name: "Milton Keynes Marathon",
    tagline: "Long-run company and race plans for Milton Keynes.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-05-03",
      distance: "marathon",
      city: "Milton Keynes",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://mkmarathon.com/mk-marathon/",
      entryUrl: "https://mkmarathon.com/mk-marathon/",
    },
  },
  {
    id: "southampton-marathon",
    name: "Southampton Marathon",
    tagline: "Build towards a full marathon in Southampton together.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-04-11",
      distance: "marathon",
      city: "Southampton",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://www.southamptonmarathon.co.uk/",
      entryUrl: "https://www.southamptonmarathon.co.uk/",
    },
  },
  {
    id: "new-york-city-marathon",
    name: "New York City Marathon",
    tagline: "Five boroughs, one marathon.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-11-07",
      distance: "marathon",
      city: "New York City",
      countryCode: "US",
      countryFlag: "🇺🇸",
      websiteUrl: "https://www.nyrr.org/tcsnycmarathon",
    },
  },
  {
    id: "chicago-marathon",
    name: "Chicago Marathon",
    tagline: "Training, travel and race-day plans for Chicago.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-10-10",
      distance: "marathon",
      city: "Chicago",
      countryCode: "US",
      countryFlag: "🇺🇸",
      websiteUrl: "https://www.chicagomarathon.com/",
      entryUrl: "https://www.chicagomarathon.com/apply/",
    },
  },
  {
    id: "boston-marathon",
    name: "Boston Marathon",
    tagline: "Share your build-up and pacing prep for Boston.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-04-19",
      distance: "marathon",
      city: "Boston",
      countryCode: "US",
      countryFlag: "🇺🇸",
      websiteUrl: "https://www.baa.org/races/boston-marathon/",
      entryUrl: "https://www.baa.org/races/boston-marathon/qualify/",
      entryNote: "Entry is by qualifying time.",
    },
  },
  {
    id: "paris-marathon",
    name: "Paris Marathon",
    tagline: "Find company for the long road to 26.2 miles in Paris.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-04-04",
      distance: "marathon",
      city: "Paris",
      countryCode: "FR",
      countryFlag: "🇫🇷",
      websiteUrl: "https://www.asicsmarathondeparis.com/en",
      entryUrl: "https://www.asicsmarathondeparis.com/en",
    },
  },
  {
    id: "berlin-marathon",
    name: "Berlin Marathon",
    tagline: "Long runs, race plans and encouragement for Berlin.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-09-26",
      distance: "marathon",
      city: "Berlin",
      countryCode: "DE",
      countryFlag: "🇩🇪",
      websiteUrl: "https://www.bmw-berlin-marathon.com/en/",
      entryUrl: "https://www.generali-berlin-marathon.com/en/registration/run",
      entryNote: "Entry is by ballot.",
      entryDomains: ["generali-berlin-marathon.com"],
    },
  },
  {
    id: "dublin-marathon",
    name: "Dublin Marathon",
    tagline: "Share the miles and the build-up to Dublin race day.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-10-24",
      distance: "marathon",
      city: "Dublin",
      countryCode: "IE",
      countryFlag: "🇮🇪",
      websiteUrl: "https://irishlifedublinmarathon.ie/",
      entryUrl:
        "https://irishlifedublinmarathon.ie/2027-event-dates-entry-information/",
      entryNote: "Entry is by ballot.",
    },
  },
  // Winter and spring: the catalogue had nothing between the New York
  // City Marathon and Brighton/Paris in April, so a runner planning a
  // spring marathon over winter saw an empty directory for five months.
  {
    id: "valencia-marathon",
    name: "Valencia Marathon",
    tagline: "December 42.2 finishing among the City of Arts and Sciences.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2026-12-06",
      distance: "marathon",
      city: "Valencia",
      countryCode: "ES",
      countryFlag: "🇪🇸",
      websiteUrl: "https://www.valenciaciudaddelrunning.com/en/marathon/",
      entryUrl:
        "https://www.valenciaciudaddelrunning.com/en/marathon/info-registration-2026/",
    },
  },
  {
    id: "houston-marathon",
    name: "Houston Marathon",
    tagline:
      "January's big-city marathon, with a half and a 5K on the same weekend.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-01-17",
      distance: "marathon",
      city: "Houston",
      countryCode: "US",
      countryFlag: "🇺🇸",
      websiteUrl: "https://www.chevronhoustonmarathon.com/",
      entryUrl: "https://www.chevronhoustonmarathon.com/registration/",
    },
  },
  {
    id: "seville-marathon",
    name: "Seville Marathon",
    tagline: "February 42.2 through the old city to the Paseo de las Delicias.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-02-21",
      distance: "marathon",
      city: "Seville",
      countryCode: "ES",
      countryFlag: "🇪🇸",
      websiteUrl: "https://www.zurichmaratonsevilla.es/",
      entryUrl: "https://www.zurichmaratonsevilla.es/zms-inscripciones",
    },
  },
  {
    id: "brighton-half",
    name: "Brighton Half Marathon",
    tagline: "Seafront 13.1 at the end of February.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-02-28",
      distance: "half",
      city: "Brighton",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://brightonhalfmarathon.com/",
      entryUrl: "https://brightonhalfmarathon.com/",
    },
  },
  {
    id: "tokyo-marathon",
    name: "Tokyo Marathon",
    tagline: "The World Marathon Major that opens the spring.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-03-07",
      distance: "marathon",
      city: "Tokyo",
      countryCode: "JP",
      countryFlag: "🇯🇵",
      websiteUrl: "https://www.marathon.tokyo/en/",
      entryUrl: "https://www.marathon.tokyo/en/participants",
      entryNote: "Entry is by ballot.",
    },
  },
  {
    id: "cambridge-half",
    name: "Cambridge Half Marathon",
    tagline: "13.1 through the colleges and out past the Backs.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-03-14",
      distance: "half",
      city: "Cambridge",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://cambridgehalfmarathon.com/",
      entryUrl:
        "https://cambridgehalfmarathon.com/how-to-take-part/how-to-take-part",
    },
  },
  {
    id: "bath-half",
    name: "Bath Half Marathon",
    tagline: "Two laps of the Georgian city in mid-March.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-03-14",
      distance: "half",
      city: "Bath",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://www.londonmarathonevents.co.uk/bath-half",
      entryUrl: "https://www.londonmarathonevents.co.uk/bath-half",
    },
  },
  {
    id: "barcelona-marathon",
    name: "Barcelona Marathon",
    tagline: "March 42.2 past the Sagrada Família and back along the sea.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-03-14",
      distance: "marathon",
      city: "Barcelona",
      countryCode: "ES",
      countryFlag: "🇪🇸",
      websiteUrl: "https://zurichmaratobarcelona.es/en/",
      entryUrl: "https://zurichmaratobarcelona.es/en/",
    },
  },
  {
    id: "sydney-marathon",
    name: "Sydney Marathon",
    tagline: "Harbour views and a major marathon in Sydney.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-08-29",
      distance: "marathon",
      city: "Sydney",
      countryCode: "AU",
      countryFlag: "🇦🇺",
      websiteUrl: "https://www.tcssydneymarathon.com/marathon",
      entryUrl: "https://www.tcssydneymarathon.com/sign-up",
      entryNote: "Entry is by ballot.",
    },
  },
  {
    id: "amsterdam-marathon",
    name: "Amsterdam Marathon",
    tagline: "Canals, city streets and an Olympic Stadium finish.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-10-31",
      distance: "marathon",
      city: "Amsterdam",
      countryCode: "NL",
      countryFlag: "🇳🇱",
      websiteUrl: "https://www.tcsamsterdammarathon.nl/en/",
      entryUrl: "https://www.tcsamsterdammarathon.nl/en/register",
    },
  },
  {
    id: "rotterdam-marathon",
    name: "Rotterdam Marathon",
    tagline: "A spring marathon through Rotterdam.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-04-11",
      distance: "marathon",
      city: "Rotterdam",
      countryCode: "NL",
      countryFlag: "🇳🇱",
      websiteUrl: "https://nnmarathonrotterdam.nl/en/",
      entryUrl: "https://nnmarathonrotterdam.nl/en/register/",
    },
  },
  {
    id: "copenhagen-marathon",
    name: "Copenhagen Marathon",
    tagline: "Run through the neighbourhoods of Denmark’s capital.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-05-09",
      distance: "marathon",
      city: "Copenhagen",
      countryCode: "DK",
      countryFlag: "🇩🇰",
      websiteUrl: "https://copenhagenmarathon.dk/en/",
      entryUrl:
        "https://copenhagenmarathon.dk/en/entries-for-copenhagen-marathon-2027-will-be-allocated-through-a-lottery/",
      entryNote: "Entry is by ballot.",
    },
  },
  {
    id: "oxford-half",
    name: "Oxford Half Marathon",
    tagline: "A half marathon through Oxford’s historic streets.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-10-10",
      distance: "half",
      city: "Oxford",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://www.oxfordhalf.com/",
      entryUrl: "https://www.oxfordhalf.com/",
    },
  },
  {
    id: "great-bristol-10k",
    name: "Great Bristol Run 10K",
    tagline: "Harbourside views and city streets over 10K.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-05-09",
      distance: "10k",
      city: "Bristol",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://www.greatrun.org/events/great-bristol-run/",
      entryUrl: "https://www.greatrun.org/events/great-bristol-run/",
    },
  },
  {
    id: "edinburgh-5k",
    name: "Edinburgh Marathon Festival 5K",
    tagline: "Five kilometres in the surroundings of Holyrood Park.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-05-29",
      distance: "5k",
      city: "Edinburgh",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://www.edinburghmarathon.com/5k",
      entryUrl: "https://www.edinburghmarathon.com/5k",
    },
  },
  {
    id: "river-ness-5k",
    name: "River Ness 5K",
    tagline: "A welcoming 5K through the Highland capital.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-09-26",
      distance: "5k",
      city: "Inverness",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl:
        "https://caledoniangroupevents.co.uk/loch-ness-marathon/event/river-ness-5k",
      entryUrl:
        "https://caledoniangroupevents.co.uk/loch-ness-marathon/event/river-ness-5k",
    },
  },
  {
    id: "edinburgh-half",
    name: "Edinburgh Half Marathon",
    tagline: "A half marathon from Edinburgh to the East Lothian coast.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-05-30",
      distance: "half",
      city: "Edinburgh",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://www.edinburghmarathon.com/halfmarathon",
      entryUrl: "https://www.edinburghmarathon.com/halfmarathon",
    },
  },
  {
    id: "bournemouth-half",
    name: "Bournemouth Half Marathon",
    tagline: "Coastal miles along Bournemouth’s seafront and piers.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-10-10",
      distance: "half",
      city: "Bournemouth",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://www.runbournemouth.com/halfmarathon",
      entryUrl: "https://www.runbournemouth.com/halfmarathon",
    },
  },
  {
    id: "sheffield-half",
    name: "Sheffield Half Marathon",
    tagline: "A city start with a climb towards the Peak District.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-04-04",
      distance: "half",
      city: "Sheffield",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl:
        "https://www.runforall.com/events/half-marathon/sheffield-half-marathon/",
      entryUrl:
        "https://www.runforall.com/events/half-marathon/sheffield-half-marathon/",
    },
  },
  {
    id: "valencia-half",
    name: "Valencia Half Marathon",
    tagline: "A Mediterranean city setting for 21.1 kilometres.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-10-24",
      distance: "half",
      city: "Valencia",
      countryCode: "ES",
      countryFlag: "🇪🇸",
      websiteUrl:
        "https://www.valenciaciudaddelrunning.com/en/half/half-marathon/",
      entryUrl:
        "https://www.valenciaciudaddelrunning.com/en/half/valencia-half-marathon-registration-info/",
    },
  },
  {
    id: "edinburgh-10k",
    name: "Edinburgh Marathon Festival 10K",
    tagline: "Ten kilometres through Edinburgh’s Holyrood Park.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-05-29",
      distance: "10k",
      city: "Edinburgh",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://www.edinburghmarathon.com/10k",
      entryUrl: "https://www.edinburghmarathon.com/10k",
    },
  },
  {
    id: "bournemouth-10k",
    name: "Bournemouth Supersonic 10K",
    tagline: "A seaside 10K with Bournemouth’s piers in view.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-10-10",
      distance: "10k",
      city: "Bournemouth",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://www.runbournemouth.com/supersonic10k",
      entryUrl: "https://www.runbournemouth.com/supersonic10k",
    },
  },
  {
    id: "lincoln-10k",
    name: "City of Lincoln 10K",
    tagline: "A city 10K with a finish beside Lincoln Cathedral.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-04-04",
      distance: "10k",
      city: "Lincoln",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://www.runforall.com/events/10k/city-of-lincoln-10k/",
      entryUrl: "https://www.runforall.com/events/10k/city-of-lincoln-10k/",
    },
  },
  {
    id: "york-10k",
    name: "York 10K",
    tagline: "Ten kilometres through York’s historic streets.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-08-01",
      distance: "10k",
      city: "York",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://www.runforall.com/events/10k/york-10k/",
      entryUrl: "https://www.runforall.com/events/10k/york-10k/",
    },
  },
  {
    id: "river-ness-10k",
    name: "River Ness 10K",
    tagline: "A Highland city 10K finishing beside the River Ness.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-09-26",
      distance: "10k",
      city: "Inverness",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl:
        "https://caledoniangroupevents.co.uk/loch-ness-marathon/event/river-ness-10k",
      entryUrl:
        "https://caledoniangroupevents.co.uk/loch-ness-marathon/event/river-ness-10k",
    },
  },
  {
    id: "bournemouth-5k",
    name: "Bournemouth Supernova 5K",
    tagline: "An evening 5K along the illuminated seafront.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-10-09",
      distance: "5k",
      city: "Bournemouth",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://www.runbournemouth.com/supernova5k",
      entryUrl: "https://www.runbournemouth.com/supernova5k",
    },
  },
  {
    id: "supernova-forth-5k",
    name: "Supernova Forth Road Bridge 5K",
    tagline: "An evening run across the Firth of Forth.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-11-06",
      distance: "5k",
      city: "South Queensferry",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://www.supernovarun.com/forthroadbridge",
      entryUrl: "https://www.supernovarun.com/forthroadbridge",
    },
  },
  {
    id: "supernova-kelpies-5k",
    name: "Supernova Kelpies 5K",
    tagline: "Choose a night to run beside the illuminated Kelpies.",
    kind: "race",
    accent: "running",
    icon: "flag",
    event: {
      dateKey: "2027-03-13",
      dateKeys: ["2027-03-12", "2027-03-13"],
      distance: "5k",
      city: "Falkirk",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://www.supernovarun.com/",
      entryUrl: "https://www.supernovarun.com/",
    },
  },
  {
    id: "race-to-the-king-100k",
    name: "Race to the King 100K",
    tagline: "A continuous 100 km trail run across the South Downs.",
    kind: "race",
    accent: "running",
    icon: "mountain",
    event: {
      dateKey: "2027-06-19",
      distance: "ultra",
      distanceKm: 100,
      city: "West Dean",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://www.thresholdtrailseries.com/race-to-the-king/",
      entryUrl: "https://www.thresholdtrailseries.com/race-to-the-king/",
    },
  },
  {
    id: "race-to-the-stones-100k",
    name: "Race to the Stones 100K",
    tagline: "Follow the Ridgeway to Avebury in the non-stop 100 km event.",
    kind: "race",
    accent: "running",
    icon: "mountain",
    event: {
      dateKey: "2027-07-10",
      distance: "ultra",
      distanceKm: 100,
      city: "Lewknor to Avebury",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://www.thresholdtrailseries.com/race-to-the-stones/",
      entryUrl: "https://www.thresholdtrailseries.com/race-to-the-stones/",
    },
  },
  {
    id: "chiltern-50",
    name: "Chiltern 50 Ultra Challenge",
    tagline: "A 50 km loop through the Chilterns’ wooded hills.",
    kind: "race",
    accent: "running",
    icon: "mountain",
    event: {
      dateKey: "2027-09-25",
      distance: "ultra",
      distanceKm: 50,
      city: "Henley-on-Thames",
      countryCode: "GB",
      countryFlag: "🇬🇧",
      websiteUrl: "https://www.ultrachallenge.com/chiltern-50/",
      entryUrl: "https://www.ultrachallenge.com/chiltern-50/sign-up-now/",
    },
  },
  {
    id: "cape-town-marathon",
    name: "Cape Town Marathon",
    tagline: "A space for runners preparing for Cape Town’s marathon.",
    kind: "race",
    accent: "running",
    icon: "footprints",
    event: {
      dateKey: "2027-05-23",
      city: "Cape Town",
      countryCode: "ZA",
      countryFlag: "🇿🇦",
      websiteUrl: "https://capetownmarathon.com/",
      entryUrl: "https://capetownmarathon.com/",
      entryNote: "Entry is by ballot.",
      distance: "marathon",
    },
  },
  {
    id: "rome-marathon",
    name: "Rome Marathon",
    tagline: "A space for runners taking on the marathon in the Eternal City.",
    kind: "race",
    accent: "running",
    icon: "footprints",
    event: {
      dateKey: "2027-03-14",
      city: "Rome",
      countryCode: "IT",
      countryFlag: "🇮🇹",
      websiteUrl: "https://www.runromethemarathon.com/",
      entryUrl: "https://www.runromethemarathon.com/",
      distance: "marathon",
    },
  },
  {
    id: "athens-marathon",
    name: "Athens Authentic Marathon",
    tagline:
      "A space for runners preparing for the historic Marathon-to-Athens route.",
    kind: "race",
    accent: "running",
    icon: "footprints",
    event: {
      dateKey: "2026-11-08",
      city: "Athens",
      countryCode: "GR",
      countryFlag: "🇬🇷",
      websiteUrl: "https://www.athensauthenticmarathon.gr/en",
      distance: "marathon",
    },
  },
  {
    id: "prague-marathon",
    name: "Prague Marathon",
    tagline: "A space for marathon runners heading to Prague.",
    kind: "race",
    accent: "running",
    icon: "footprints",
    event: {
      dateKey: "2027-05-02",
      city: "Prague",
      countryCode: "CZ",
      countryFlag: "🇨🇿",
      websiteUrl: "https://www.runczech.com/en/events",
      entryUrl:
        "https://www.runczech.com/en/events/vodafone-prague-marathon-2027",
      distance: "marathon",
    },
  },
  {
    id: "vienna-marathon",
    name: "Vienna City Marathon",
    tagline: "A space for runners preparing for Vienna’s city marathon.",
    kind: "race",
    accent: "running",
    icon: "footprints",
    event: {
      dateKey: "2027-04-18",
      city: "Vienna",
      countryCode: "AT",
      countryFlag: "🇦🇹",
      websiteUrl: "https://www.vienna-marathon.com/?lang=en",
      entryUrl: "https://www.vienna-marathon.com/?lang=en",
      distance: "marathon",
    },
  },
  {
    id: "frankfurt-marathon",
    name: "Frankfurt Marathon",
    tagline: "A space for runners heading to Frankfurt’s marathon.",
    kind: "race",
    accent: "running",
    icon: "footprints",
    event: {
      dateKey: "2027-10-31",
      city: "Frankfurt",
      countryCode: "DE",
      countryFlag: "🇩🇪",
      websiteUrl: "https://www.frankfurt-marathon.com/en/",
      entryUrl: "https://www.frankfurt-marathon.com/en/",
      distance: "marathon",
    },
  },
  {
    id: "honolulu-marathon",
    name: "Honolulu Marathon",
    tagline: "A space for runners preparing for Honolulu’s island marathon.",
    kind: "race",
    accent: "running",
    icon: "footprints",
    event: {
      dateKey: "2026-12-13",
      city: "Honolulu",
      countryCode: "US",
      countryFlag: "🇺🇸",
      websiteUrl: "https://www.honolulumarathon.org/",
      entryUrl: "https://www.honolulumarathon.org/key-information/how-to-enter",
      distance: "marathon",
    },
  },
  {
    id: "los-angeles-marathon",
    name: "Los Angeles Marathon",
    tagline: "A space for marathon runners heading to Los Angeles.",
    kind: "race",
    accent: "running",
    icon: "footprints",
    event: {
      dateKey: "2027-03-07",
      city: "Los Angeles",
      countryCode: "US",
      countryFlag: "🇺🇸",
      websiteUrl:
        "https://www.mccourtfoundation.org/event/los-angeles-marathon/",
      entryUrl:
        "https://www.mccourtfoundation.org/event/los-angeles-marathon/register/",
      distance: "marathon",
    },
  },
];

export const SPACE_IDS = SPACE_DEFS.map((d) => d.id);

export function spaceDef(id: string): SpaceDef | undefined {
  return SPACE_DEFS.find((d) => d.id === id);
}

/** Race-kind defs, soonest race day first — the single feed for both
 *  doors (Races & Events directory section AND the race-goal editor's
 *  "Choose an upcoming race" picker). */
export function raceSpaceDefs(): SpaceDef[] {
  return SPACE_DEFS.filter((d) => d.kind === "race").sort((a, b) =>
    (a.event?.dateKey ?? "").localeCompare(b.event?.dateKey ?? "")
  );
}

/**
 * Upcoming races only (Q2 lock: everything derives from
 * `dateKey < today`). Race DAY itself still shows — it's the
 * community's biggest day. Training pickers omit expired editions; the
 * community directory keeps their evergreen Spaces visible.
 * `todayKey` is a local "YYYY-MM-DD" (dateHelpers.localDateString) —
 * lexicographic compare is date order for this shape.
 */
export function upcomingRaceSpaceDefs(todayKey: string): SpaceDef[] {
  return raceSpaceDefs().filter((d) => (d.event?.dateKey ?? "") >= todayKey);
}

/** Density gate (Spc1c, Soc8 idiom): a member count below this is never
 *  shown. The directory card shows nothing in its place; the Space page's
 *  hero says "New space" when it has nothing else to say. */
export const SPACE_MEMBER_COUNT_MIN_VISIBLE = 5;
