/**
 * What the Social page copies from the app, held to the app: the shortest
 * segment, the races with a Space, what earns each medal, the clip at a
 * shared route's ends and the buttons' own words. And its working parts,
 * worked.
 */
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { AUDIENCE_ANSWERS, DONT_SHARE } from "@/components/social/shareAnswers";
import { leagueWeekEnd } from "@/features/league/league";
import { raceSpaceDefs } from "@/features/spaces/spaceDefs";
import { DEFAULT_CLIP_METERS } from "@/lib/shareCard/polyline";
import { MIN_SEGMENT_METRES, STRETCH_REFUSALS } from "@/lib/segments";
import { ACTIVE_DAYS, OTHERS } from "@/website/social/challengeFigures";
import Challenges from "@/website/social/Challenges";
import CircleOfEight from "@/website/social/CircleOfEight";
import League from "@/website/social/League";
import RaceAStretch from "@/website/social/RaceAStretch";
import { RACES_BY_DISTANCE } from "@/website/social/races";
import {
  HIDDEN,
  MIN_METRES,
  TOO_SHORT,
  boardFor,
} from "@/website/social/stretch";
import { TIME_LEFT } from "@/website/social/standings";
import { timeLeftWords } from "@/utils/formatters";
import SendACard from "@/website/social/SendACard";
import WhoSees from "@/website/social/WhoSees";

interface ChallengeDef {
  name: string;
  tiers: Record<string, number>;
}
const { buildCurrentChallenges } = createRequire(import.meta.url)(
  "../../../../functions/lib/challengeDefs.js"
) as { buildCurrentChallenges: (now: Date) => ChallengeDef[] };

const source = (path: string) => readFileSync(`src/${path}`, "utf8");

afterEach(cleanup);

describe("what the page copies from the app", () => {
  it("cuts no segment shorter than the app does, and says so in its words", () => {
    expect(MIN_METRES).toBe(MIN_SEGMENT_METRES);
    expect(TOO_SHORT).toBe(STRETCH_REFUSALS.short);
  });

  it("says how long a session’s card opens as the server keeps it", () => {
    // Only a card of a day's food or of a week carries an end date.
    const server = readFileSync("functions/lib/sharedCards.js", "utf8");
    expect(server).toContain(
      'const SESSION_TEMPLATES = Object.freeze(["run", "lift", "hybrid"]);'
    );
    const { container } = render(<SendACard />);
    expect(container.textContent).toContain("until you delete the session");
    expect(container.textContent).not.toMatch(/\d+ days/);
  });

  it("names every race with a Space, once, at its distance", () => {
    const app = raceSpaceDefs().map(
      (s) => `${String(s.event?.distance)}: ${s.name}`
    );
    const page = Object.entries(RACES_BY_DISTANCE).flatMap(
      ([distance, names]) => names.map((name) => `${distance}: ${name}`)
    );
    expect(page.sort()).toEqual(app.sort());
  });

  it("gives each medal the server’s own figure", () => {
    // January's featured challenge is the days trained.
    const january = buildCurrentChallenges(new Date("2027-01-12T12:00:00Z"));
    const tiers = (name: string) =>
      january.find((c) => c.name.endsWith(name))?.tiers;
    const featured = january.find((c) => c.tiers.gold === ACTIVE_DAYS.gold);
    expect(featured?.tiers).toEqual(ACTIVE_DAYS);
    for (const medal of OTHERS) {
      const all = tiers(medal.name) ?? featuredTiers(medal.name);
      expect(all?.[medal.tier.toLowerCase()], medal.name).toBe(medal.figure);
    }
  });

  it("leaves out as much of a shared route as the app does", () => {
    expect(HIDDEN).toBe(DEFAULT_CLIP_METERS);
  });

  it("uses the app’s own words on its buttons", () => {
    const meetup = source("components/social/CircleMeetupList.tsx");
    for (const words of ["I’m in", "Can’t make it", "Every week"])
      expect(meetup).toContain(words);
    const { container } = render(<WhoSees />);
    const asked = within(container.querySelector("fieldset") as HTMLElement);
    for (const answer of [...Object.values(AUDIENCE_ANSWERS), DONT_SHARE])
      expect(asked.getByText(answer.title)).toBeInTheDocument();
  });
});

/** The month's featured challenge changes, so look through a year. */
function featuredTiers(name: string) {
  for (let month = 0; month < 12; month++) {
    const found = buildCurrentChallenges(
      new Date(Date.UTC(2027, month, 12))
    ).find((c) => c.name.endsWith(name));
    if (found) return found.tiers;
  }
  return undefined;
}

describe("the page’s parts, worked", () => {
  it("lets you out of Saturday’s run and back in", () => {
    render(<CircleOfEight />);
    fireEvent.click(screen.getByRole("button", { name: "Can’t make it" }));
    expect(screen.getByText("Maya and Jordan are going")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "I’m in" }));
    expect(
      screen.getByText("You, Maya and Jordan are going")
    ).toBeInTheDocument();
  });

  it("re-orders a stretch’s board by where it starts and ends", () => {
    // Tom starts fast and fades; Maya does the opposite.
    expect(boardFor(0, 2000)[0].name).toBe("Tom");
    expect(boardFor(8000, 10_000)[0].name).toBe("Maya");
    render(<RaceAStretch />);
    const end = screen.getByLabelText(/End/);
    fireEvent.change(end, { target: { value: "10000" } });
    expect(end).toHaveAttribute("aria-valuetext", "10.00 km into the run");
    fireEvent.change(end, { target: { value: "2100" } });
    expect(screen.getByText(TOO_SHORT)).toBeInTheDocument();
  });

  it("wins the medals as the days add up", () => {
    const { container } = render(<Challenges />);
    const won = () => container.querySelectorAll("[data-won]").length;
    const days = screen.getByRole("slider");
    fireEvent.change(days, { target: { value: "7" } });
    expect(won()).toBe(0);
    fireEvent.change(days, { target: { value: "20" } });
    expect(won()).toBe(3);
    expect(screen.getByRole("status")).toHaveTextContent("all three");
  });

  it("says the time left in the league as the app’s row does", () => {
    const end = leagueWeekEnd("2027-02-08").getTime();
    const left = (day: number, hour: number) =>
      timeLeftWords(end - new Date(2027, 1, day, hour).getTime());
    expect(TIME_LEFT).toEqual({ friday: left(12, 20), saturday: left(13, 12) });
  });

  it("moves you up the league with a planned session, by the app’s rule", () => {
    const { container } = render(<League />);
    const you = () =>
      container.querySelector("[data-you] .league-rank")?.textContent;
    expect(you()).toBe("6");
    fireEvent.click(screen.getByText("After Saturday’s 10 km"));
    expect(you()).toBe("3");
  });

  it("shows who sees a session you share, and who doesn’t", () => {
    const { container } = render(<WhoSees />);
    const sees = () =>
      [
        ...container.querySelectorAll<HTMLElement>(".who-people [data-sees] b"),
      ].map((b) => b.textContent);
    expect(sees()).toEqual(["You", "Maya"]);
    const options = within(container.querySelector("fieldset") as HTMLElement);
    fireEvent.click(options.getByText("Everyone"));
    expect(sees()).toEqual(["You", "Maya", "Alex", "Anyone else"]);
    fireEvent.click(options.getByText("Don’t share"));
    expect(sees()).toEqual(["You"]);
  });
});
