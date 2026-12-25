import { PRICES } from "@/website/copy";
import { FACTS } from "@/website/data/facts";
import { PLAN_FACTS } from "@/website/data/planFacts";
import type { PlanKey } from "@/website/data/types";
import { inWords } from "@/website/home/facts";
import type { Question } from "@/website/parts/Questions";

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

/** The questions at the foot of each plan's page. */
export const PLAN_QUESTIONS: Readonly<Record<PlanKey, readonly Question[]>> = {
  "5k": [
    {
      q: `Why is the longest run ${String(long("5k"))}\u00a0km for a 5K?`,
      a: "It’s run at an easy pace, slow enough to talk. It builds the fitness that the faster runs draw on.",
    },
    ...EVERY("5k"),
  ],
  "10k": EVERY("10k"),
  half: [
    {
      q: `Why is the longest run ${String(long("half"))}\u00a0km and not the whole distance?`,
      a: "The race is where you run all of it. The long runs before it are easy ones, so the week still has room for a fast run and two lifts.",
    },
    ...EVERY("half"),
  ],
  marathon: [
    {
      id: "longest-run",
      q: `Why is the longest run ${String(long("marathon"))}\u00a0km?`,
      a: `Tropos keeps a marathon plan’s long run to about ${inWords(FACTS.marathonLongRunMinutes / 60)} hours at your easy pace. For this runner that is ${String(long("marathon"))} km. A faster runner’s plan goes further, up to 32 km.`,
    },
    ...EVERY("marathon"),
  ],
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
        rest: `That is once an account, on your first longer plan. After it this plan is part of Pro, at ${PRICES.yearly} a year or ${PRICES.monthly} a month. Your lifting, your log and your runs stay free either way.`,
      };
