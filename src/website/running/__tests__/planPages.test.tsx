import {
  configure,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { STARTER_STEP_BACK_EMPTY_WEEKS } from "@/features/program/starterPlan";
import { DEFAULT_CLIP_METERS } from "@/lib/shareCard/polyline";
import { PACES, PACES_START } from "@/website/data/paces";
import { PLAN_10K } from "@/website/data/plan10k";
import { PLAN_5K } from "@/website/data/plan5k";
import { PLAN_HALF } from "@/website/data/planHalf";
import { PLAN_MARATHON } from "@/website/data/planMarathon";
import { RACE_DAY } from "@/website/data/raceDay";
import { STARTER } from "@/website/data/starter";
import { EXAMPLE_RUN } from "@/website/home/exampleRun";
import RacePlan10k from "@/website/pages/RacePlan10k";
import RacePlan5k from "@/website/pages/RacePlan5k";
import RacePlanHalf from "@/website/pages/RacePlanHalf";
import RacePlanMarathon from "@/website/pages/RacePlanMarathon";
import RacePlanFirst5k from "@/website/pages/RacePlanFirst5k";
import RacePlans from "@/website/pages/RacePlans";
import Running from "@/website/pages/Running";
import GhostRace from "@/website/running/GhostRace";
import RaceDayLine from "@/website/running/RaceDayLine";
import PlanView from "@/website/running/PlanView";
import TheTest from "@/website/running/TheTest";
import WeekByWeek from "@/website/running/WeekByWeek";
import { formatClock } from "@/utils/formatters";

// Most of a page here is parts whose scripts load after it, and the first
// load of each is compiled on the spot: seconds on a busy machine.
configure({ asyncUtilTimeout: 20_000 });

const show = (page: React.ReactNode) =>
  render(<MemoryRouter>{page}</MemoryRouter>);

const PLANS = [PLAN_5K, PLAN_10K, PLAN_HALF, PLAN_MARATHON];

/** Words the site leaves out of every running page. */
const NEVER = /taper|eases? off|lighter before|rested on race day|!|—|'/i;

describe("the race plan pages", () => {
  it.each([
    { plan: PLAN_5K, kind: "hard" },
    { plan: PLAN_10K, kind: "hard" },
    { plan: PLAN_HALF, kind: "long" },
    { plan: PLAN_MARATHON, kind: "long" },
  ])("$plan.key opens on a $kind run, with one Tab stop", ({ plan, kind }) => {
    const { container } = show(<PlanView plan={plan} />);
    const stops = container.querySelectorAll('button[tabindex="0"]');
    expect(stops).toHaveLength(1);
    expect(stops[0]).toHaveAttribute("data-kind", kind);
    expect(stops[0]).toHaveAttribute("aria-pressed", "true");
  });

  it.each([
    [PLAN_5K, "an 8-week 5K plan"],
    [PLAN_10K, "a 10-week 10K plan"],
    [PLAN_HALF, "a 12-week half marathon plan"],
    [PLAN_MARATHON, "a 16-week marathon plan"],
  ])("$key's table is named as a sentence", (plan, name) => {
    const { container } = show(<PlanView plan={plan} />);
    expect(container.querySelector("caption")?.textContent).toBe(
      `Every session of ${name}, a row for each week.`
    );
  });

  it("calls a session's pace the race's only when they are one figure, and counts the long runs", () => {
    const about = (plan: typeof PLAN_5K) =>
      show(<TheTest plan={plan} />).container.textContent;
    expect(about(PLAN_5K)).toContain(
      "at 5:18 /km, within a second or two of the pace the race asks"
    );
    // Weeks 5, 6 and 7 at 10 km and week 8 at 12, before the race.
    expect(about(PLAN_10K)).toContain(
      "covered the distance three times and gone past it once"
    );
    expect(about(PLAN_HALF)).toContain(
      "apart from half marathon pace in part of week 6’s"
    );
  });

  it.each(PLANS)("$key prints every session of the plan as words", (plan) => {
    const { container } = show(<WeekByWeek plan={plan} />);
    const weeks = container.querySelectorAll("details");
    expect(weeks).toHaveLength(plan.weeks);
    expect(weeks[0].open).toBe(true);
    plan.plan.forEach((week, i) => {
      const text = weeks[i].textContent;
      expect(text).toContain(`${String(week.km)} km`);
      for (const { sessions } of week.days)
        for (const session of sessions) {
          expect(text).toContain(session.name);
          for (const lift of session.exercises ?? [])
            expect(text).toContain(lift.name);
        }
    });
  });

  it.each([
    ["5k", RacePlan5k],
    ["10k", RacePlan10k],
    ["half", RacePlanHalf],
    ["marathon", RacePlanMarathon],
  ])("%s says nothing of the last weeks, and one h1", async (_, Page) => {
    const { container } = show(<Page />);
    await screen.findByText("What it costs");
    await screen.findByRole("table");
    expect(container.querySelector("main")?.textContent).not.toMatch(NEVER);
    expect(container.querySelectorAll("h1")).toHaveLength(1);
  });

  it("a marathon plan answers for its longest run", async () => {
    const { container } = show(<RacePlanMarathon />);
    await screen.findByText("What it costs");
    const text = container.textContent;
    expect(text).toContain(
      `Why the longest run is ${String(PLAN_MARATHON.longestKm)} km`
    );
    expect(text).toContain("about three hours at your easy pace");
    // No splits are printed for a marathon: its predicted time stands alone.
    expect(text).toContain(formatClock(PACES[PACES_START].predicted.marathon));
  });

  it("the first 5K page draws every stage and says how one ends", () => {
    const { container } = show(<RacePlanFirst5k />);
    const text = container.textContent.replaceAll("\u00a0", " ");
    for (const stage of STARTER.stages) expect(text).toContain(stage.about);
    expect(container.querySelectorAll("li .stage-bar")).toHaveLength(
      STARTER.stages.length
    );
    expect(text).toContain("two of a stage’s three runs");
    expect(STARTER_STEP_BACK_EMPTY_WEEKS).toBe(3);
    expect(text).toContain("After three weeks without a run");
  });

  it("the hub links to all five plans", () => {
    show(<RacePlans />);
    const cards = document.querySelectorAll<HTMLAnchorElement>(".plan-card");
    expect([...cards].map((a) => a.getAttribute("href"))).toEqual([
      "/race-plans/first-5k",
      "/race-plans/5k",
      "/race-plans/10k",
      "/race-plans/half-marathon",
      "/race-plans/marathon",
    ]);
  });
});

/** The page with every part's script in. */
async function showRunning() {
  show(<Running />);
  await screen.findByRole("slider");
  await screen.findByRole("table");
  await screen.findByText("Every run, measured");
  await screen.findByText("A plan for race day");
  await screen.findByText("Your streets, your segments");
  await screen.findByText("Before you run");
}

describe("/running", () => {
  it("opens on the 10K and brings another plan when it is asked for", async () => {
    await showRunning();
    const plans = document.querySelector<HTMLElement>("#plans");
    if (!plans) throw new Error("no plans");
    expect(within(plans).getAllByRole("row")).not.toHaveLength(0);
    expect(plans.textContent).toContain("The longest run is 12 km.");
    fireEvent.click(within(plans).getByRole("radio", { name: "Marathon" }));
    expect(
      await within(plans).findByText(/Four runs and two lifts a week/)
    ).toHaveTextContent("The longest run is 24 km.");
    expect(
      within(plans).getByRole("link", { name: /Read the marathon plan/ })
    ).toHaveAttribute("href", "/race-plans/marathon");
  });

  it("moves through the plan by arrow key, past the rest days", async () => {
    await showRunning();
    const chosen = () =>
      document.querySelector<HTMLElement>('.plan-cell[aria-pressed="true"]');
    const first = chosen();
    expect(first?.textContent).toContain("3 × 8 min");
    first?.focus();
    fireEvent.keyDown(first!, { key: "ArrowRight" });
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    // Thursday is a rest day in every week of this plan.
    expect(chosen()?.textContent).toContain("Full B");
    expect(document.activeElement).toBe(chosen());
  });

  it("changes every pace with the 10K time", async () => {
    await showRunning();
    const slider = screen.getByRole("slider");
    fireEvent.change(slider, { target: { value: "0" } });
    expect(document.querySelector("#paces output")).toHaveTextContent(
      formatClock(PACES[0].tenKS)
    );
    expect(document.querySelector("#paces")).toHaveTextContent(
      formatClock(PACES[0].predicted.marathon)
    );
  });

  it("hides the ends of a shared run, as the app does, until asked not to", async () => {
    await showRunning();
    expect(DEFAULT_CLIP_METERS).toBe(200);
    expect(screen.getByText(/first and last 200 m/)).toBeInTheDocument();
    const box = document.querySelector(".doorstep");
    expect(box).toHaveAttribute("data-hidden");
    fireEvent.click(
      screen.getByRole("switch", { name: /Hide the start and end/ })
    );
    expect(box).not.toHaveAttribute("data-hidden");
  });

  it("keeps the flight and the ghost off the page until a phone has proven them", async () => {
    await showRunning();
    expect(screen.getByText("Every run, measured")).toBeInTheDocument();
    expect(document.querySelector("#ghost")).toBeNull();
    expect(document.querySelector("main")?.textContent).not.toMatch(NEVER);
  });
});

describe("race day", () => {
  it.each(["5k", "10k", "half", "marathon"] as const)(
    "%s shows every split and gel",
    (key) => {
      const day = RACE_DAY[key];
      show(<RaceDayLine day={day} race="Race" />);
      expect(screen.getByText(formatClock(day.targetS))).toBeInTheDocument();
      for (const split of day.splits.slice(0, -1))
        expect(screen.getByText(formatClock(split.atS))).toBeInTheDocument();
      expect(screen.queryAllByText(/^Gel \d$/)).toHaveLength(day.gels.length);
    }
  );
});

describe("the ghost", () => {
  it("finishes on what the clip says, for the kilometre it is said at", () => {
    show(<GhostRace />);
    const text = document.querySelector("#ghost")?.textContent;
    expect(text).toContain("8 s");
    expect(text).toContain("8.00");
    // The recording says 6:52; the example run's eighth kilometre must too.
    expect(formatClock(EXAMPLE_RUN.splits[7].paceS)).toBe("6:52");
    expect(text).toContain("8K. Pace 6:52. 8 seconds ahead of last time.");
  });
});
