import { EXAMPLE } from "@/website/data/example";
import { PLAN_FACTS } from "@/website/data/planFacts";
import type { PlanKey } from "@/website/data/types";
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
  next: { to: string; label: string };
}

const week = (key: PlanKey) =>
  `${PLAN_FACTS[key].runsAWeek === 4 ? "Four" : "Three"} runs and two lifts a week`;

const long = (key: PlanKey) => PLAN_FACTS[key].longestKm;

export const RACE_PLAN_COPY: Readonly<Record<PlanKey, RacePlanCopy>> = {
  "5k": {
    page: "plan5k",
    title: `An ${String(PLAN_WEEKS["5k"])}-week 5K plan, free from start to finish`,
    lede: `${week("5k")}. One of the runs is a fast one, and the longest is ${String(long("5k"))} km. This is the plan Tropos makes for one runner, week by week.`,
    name: "the 5K plan",
    next: { to: "/race-plans/10k", label: "Next: the 10K plan" },
  },
  "10k": {
    page: "plan10k",
    title: `A ${String(PLAN_WEEKS["10k"])}-week 10K plan with two lifts a week`,
    lede: `${week("10k")}, for a runner whose last 10K took ${EXAMPLE.tenK}. The long run goes from ${String(PLAN_FACTS["10k"].firstLongKm)} to ${String(long("10k"))} km, and one run a week is fast.`,
    name: "the 10K plan",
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
    next: { to: "/race-plans/marathon", label: "Next: the marathon plan" },
  },
  marathon: {
    page: "planMarathon",
    title: `A ${String(PLAN_WEEKS.marathon)}-week marathon plan with two lifts a week`,
    lede: `${week("marathon")}. Long runs build from ${String(PLAN_FACTS.marathon.firstLongKm)} to ${String(long("marathon"))} km, one of them with marathon pace in its second half.`,
    name: "the marathon plan",
    next: { to: "/race-plans", label: "Every race plan" },
  },
};
