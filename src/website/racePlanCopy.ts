import { EXAMPLE } from "@/website/data/example";
import { FACTS } from "@/website/data/facts";
import { PLAN_FACTS } from "@/website/data/planFacts";
import type { PlanKey } from "@/website/data/types";
import { PRICES } from "@/website/copy";
import { capital, inWords } from "@/website/home/facts";
import type { Question } from "@/website/parts/Questions";
import { PLAN_WEEKS } from "@/website/siteFigures";
import type { SitePageKey } from "@/website/sitePages";

/** What each race plan's page says. The figures are the plan's own. */
export interface RacePlanCopy {
  page: Extract<
    SitePageKey,
    "plan5k" | "plan10k" | "planHalf" | "planMarathon"
  >;
  title: string;
  lede: string;
  /** "the 10K plan" */
  name: string;
  questions: readonly Question[];
  next: { to: string; label: string };
}

const week = (key: PlanKey) => {
  const { runsAWeek, liftsAWeek } = PLAN_FACTS[key];
  return `${capital(inWords(runsAWeek))} runs and ${inWords(liftsAWeek)} lifts a week`;
};

/** Asked of every plan. */
const EVERY = (key: PlanKey): Question[] => [
  {
    q: "Can I run it without lifting?",
    a: "Yes. Choose running only in setup, and the week is runs and rest.",
  },
  {
    q: `What if I start with fewer than ${String(PLAN_FACTS[key].weeks)} weeks?`,
    a: "The plan is built back from your race date, so it uses the weeks there are.",
  },
  {
    q: "Is it for beginners?",
    a: "Start with the first 5K plan if you don’t run yet. It begins at one-minute runs with walking between.",
  },
];

const long = (key: PlanKey) => PLAN_FACTS[key].longestKm;

export const RACE_PLAN_COPY: Readonly<Record<PlanKey, RacePlanCopy>> = {
  "5k": {
    page: "plan5k",
    title: `An ${String(PLAN_WEEKS["5k"])}-week 5K plan, free from start to finish`,
    lede: `${week("5k")}. One of the runs is a fast one, and the longest is ${String(long("5k"))} km. This is the plan Tropos makes for one runner, week by week.`,
    name: "the 5K plan",
    questions: [
      {
        q: `Why is the longest run ${String(long("5k"))} km for a 5K?`,
        a: "It’s run at an easy pace, slow enough to talk. It builds the fitness that the faster runs draw on.",
      },
      ...EVERY("5k"),
    ],
    next: { to: "/race-plans/10k", label: "Next: the 10K plan" },
  },
  "10k": {
    page: "plan10k",
    title: `A ${String(PLAN_WEEKS["10k"])}-week 10K plan with two lifts a week`,
    lede: `${week("10k")}, for a runner whose last 10K took ${EXAMPLE.tenK}. The long run goes from ${String(PLAN_FACTS["10k"].firstLongKm)} to ${String(long("10k"))} km, and one run a week is fast.`,
    name: "the 10K plan",
    questions: EVERY("10k"),
    next: {
      to: "/race-plans/half-marathon",
      label: "Next: the half marathon plan",
    },
  },
  half: {
    page: "planHalf",
    title: `A ${String(PLAN_WEEKS.half)}-week half marathon plan that keeps your lifting`,
    lede: `${week("half")}. Long runs build from ${String(PLAN_FACTS.half.firstLongKm)} to ${String(long("half"))} km.`,
    name: "the half marathon plan",
    questions: [
      {
        q: `Why is the longest run ${String(long("half"))} km and not the whole distance?`,
        a: "The race is where you run all of it. The long runs before it are easy ones, so the week still has room for a fast run and two lifts.",
      },
      ...EVERY("half"),
    ],
    next: { to: "/race-plans/marathon", label: "Next: the marathon plan" },
  },
  marathon: {
    page: "planMarathon",
    title: `A ${String(PLAN_WEEKS.marathon)}-week marathon plan with two lifts a week`,
    lede: `${week("marathon")}. Long runs build from ${String(PLAN_FACTS.marathon.firstLongKm)} to ${String(long("marathon"))} km, one of them with marathon pace in its second half.`,
    name: "the marathon plan",
    questions: [
      {
        id: "longest-run",
        q: `Why is the longest run ${String(long("marathon"))} km?`,
        a: `Tropos keeps a marathon plan’s long run to about ${inWords(FACTS.marathonLongRunMinutes / 60)} hours at your easy pace. For this runner that is ${String(long("marathon"))} km. A faster runner’s plan goes further, up to 32 km.`,
      },
      ...EVERY("marathon"),
    ],
    next: { to: "/race-plans", label: "Every race plan" },
  },
};

/** What a plan costs, in the two ways it can. */
export const costOf = (free: "whole" | "first-week") =>
  free === "whole"
    ? {
        lead: "Nothing.",
        rest: "Every week is free, from the first to race day, with the lifting on the same week. There are no adverts.",
      }
    : {
        lead: "The first week is free.",
        rest: `After that this plan is part of Pro, at ${PRICES.yearly} a year or ${PRICES.monthly} a month. Your lifting, your log and your runs stay free either way.`,
      };
