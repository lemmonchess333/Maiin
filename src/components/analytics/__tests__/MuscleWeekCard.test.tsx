import { describe, it, expect, vi, afterEach } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import MuscleWeekCard, { type MuscleWeekCardProps } from "../MuscleWeekCard";
import type { MuscleWeekVolume } from "@/lib/performedVolume";
import {
  classifyVolume,
  judgementLandmark,
  type JudgementMuscle,
} from "@/features/program/volumeModel";
import { THEME } from "@/lib/theme";
import { contrast, distance } from "@/test/colourVision";

const theme = vi.hoisted(() => ({ dark: true }));
vi.mock("@/hooks/useIsDarkTheme", () => ({
  useIsDarkTheme: () => theme.dark,
}));
vi.mock("@/hooks/useReducedMotion", () => ({ useReducedMotion: () => true }));

afterEach(() => {
  cleanup();
  theme.dark = true;
});

/**
 * Progress › Lifting's muscles (Hist7 call 3): Sets per muscle and the
 * map as one card. Below is the finding and says so first; above is
 * information, not alarm; nothing is called below in the first full week.
 */

const GOAL = "hypertrophy";
function row(muscle: JudgementMuscle, setsPerWeek: number): MuscleWeekVolume {
  const landmark = judgementLandmark(GOAL, muscle);
  return {
    muscle,
    setsPerWeek,
    landmark,
    status: classifyVolume(setsPerWeek, landmark),
  };
}

function renderCard(props: Partial<MuscleWeekCardProps> = {}) {
  return render(
    <MuscleWeekCard
      rows={[]}
      weeks={3}
      firstWeek={false}
      soFar={[]}
      focus="Build muscle"
      {...props}
    />
  );
}

const line = () => screen.getByTestId("muscle-week-line");

/** Text as the eye reads it, across the numerals' own spans: the element
 *  that holds it all and no child that does. */
const reads = (text: string) => (_: string, el: Element | null) =>
  el?.textContent === text &&
  ![...el.children].some((child) => child.textContent === text);

describe("MuscleWeekCard — whole weeks judged", () => {
  const rows = [row("Chest", 14), row("SideDelts", 3), row("Calves", 0)];

  it("says how many are on target and names the ones below", () => {
    renderCard({ rows });
    expect(
      screen.getByRole("heading", { name: "Muscles each week" })
    ).toBeInTheDocument();
    expect(
      screen.getByText("Weekly average, 3 weeks. Your focus: Build muscle.")
    ).toBeInTheDocument();
    expect(line()).toHaveTextContent(
      "1 of 3 muscles on target. Side delts and calves are below their range."
    );
    expect(screen.queryByText(/behind/i)).toBeNull();
  });

  it("gives each muscle below a row: its sets a week, its range, how far short", () => {
    renderCard({ rows });
    const { low, high } = judgementLandmark(GOAL, "SideDelts");
    const below = within(
      screen.getByRole("heading", { name: "Below their range" })
        .parentElement as HTMLElement
    );
    expect(
      below.getByText(
        `Side delts: 3 sets a week, below its range of ${low} to ${high}. ${low - 3} sets a week short.`
      )
    ).toBeInTheDocument();
    expect(below.getByText(reads(`3 of ${low}–${high}`))).toBeInTheDocument();
    expect(below.getByText(reads("No sets in 3 weeks"))).toBeInTheDocument();
    // Only the muscles below have rows until All N muscles opens.
    expect(below.queryByText(/^Chest:/)).toBeNull();
  });

  it("opens every muscle behind All N muscles", () => {
    renderCard({ rows });
    const all = screen.getByRole("button", { name: "All 3 muscles" });
    expect(all).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(all);
    expect(all).toHaveAttribute("aria-expanded", "true");
    expect(all).toHaveTextContent("Show fewer");
    const { low, high } = judgementLandmark(GOAL, "Chest");
    expect(
      screen.getByText(
        `Chest: 14 sets a week, on target for its range of ${low} to ${high}.`
      )
    ).toBeInTheDocument();
  });

  it("names the ones above when none is below", () => {
    renderCard({ rows: [row("Chest", 14), row("Quads", 40)] });
    expect(line()).toHaveTextContent(
      "1 of 2 muscles on target. Quads is above its range."
    );
    expect(
      screen.queryByRole("heading", { name: "Below their range" })
    ).toBeNull();
  });

  it("keys the figures with the states they show", () => {
    renderCard({ rows: [row("Chest", 14), row("SideDelts", 3)] });
    for (const key of ["On target", "Below", "Not trained"]) {
      expect(screen.getByText(key)).toBeInTheDocument();
    }
    expect(screen.queryByText("Above")).toBeNull();
    expect(
      screen.getByRole("img", { name: "Each muscle against its range" })
    ).toBeInTheDocument();
  });

  it("shows quiet antagonist balance notes when push:pull or quad:hamstring is skewed", () => {
    renderCard({
      rows: [
        row("Chest", 14),
        row("Triceps", 6),
        row("Lats", 6),
        row("UpperBack", 4),
        row("Quads", 12),
        row("Hamstrings", 4),
      ],
    });
    expect(
      screen.getByText("Push sets are 2.0× pull (20 vs 10 a week).")
    ).toBeInTheDocument();
    expect(
      screen.getByText("Quad sets are 3.0× hamstrings (12 vs 4 a week).")
    ).toBeInTheDocument();
  });

  it("carries each trained muscle's recovery on its row", () => {
    renderCard({
      rows: [row("Chest", 14), row("Quads", 4)],
      recovery: new Map([
        ["Chest", { status: "ready", readyInDays: 0 }],
        ["Quads", { status: "recovering", readyInDays: 1 }],
      ]),
    });
    expect(screen.getByLabelText("Quads ready in ~1d")).toBeInTheDocument();
    // The tilde, the number and the unit are one token.
    expect(screen.getByText(/^~\d+d$/).textContent).toBe("~1d");
    fireEvent.click(screen.getByRole("button", { name: "All 2 muscles" }));
    expect(screen.getByLabelText("Chest is recovered")).toBeInTheDocument();
    expect(screen.getAllByText("ready").length).toBeGreaterThan(0);
  });
});

describe("MuscleWeekCard — before the weeks are judged", () => {
  it("holds off on Below in the first full week", () => {
    renderCard({
      rows: [row("Chest", 4), row("SideDelts", 2), row("Calves", 0)],
      weeks: 1,
      firstWeek: true,
      focus: "Get stronger",
    });
    expect(
      screen.getByText("Your last full week. Your focus: Get stronger.")
    ).toBeInTheDocument();
    expect(line()).toHaveTextContent(
      "First full week. Volume ranges settle after 2 weeks."
    );
    expect(screen.queryByText("Below")).toBeNull();
    expect(screen.queryByText(/below/i)).toBeNull();
    expect(screen.getByText("Trained")).toBeInTheDocument();
    const { low, high } = judgementLandmark(GOAL, "SideDelts");
    expect(
      screen.getByText(
        `Side delts: 2 sets last week, target range ${low} to ${high}.`
      )
    ).toBeInTheDocument();
  });

  it("judges one full week for someone past their first", () => {
    renderCard({
      rows: [row("Chest", 14), row("SideDelts", 2)],
      weeks: 1,
    });
    expect(line()).toHaveTextContent(
      "1 of 2 muscles on target. Side delts is below its range."
    );
    // One week: short of the floor, not short a week.
    const { low } = judgementLandmark(GOAL, "SideDelts");
    expect(
      screen.getByText(reads(`${low - 2} sets short`))
    ).toBeInTheDocument();
  });

  it("counts the muscles trained so far before the first full week", () => {
    renderCard({
      weeks: 0,
      soFar: [
        { muscle: "Chest", sets: 3 },
        { muscle: "Triceps", sets: 3 },
        { muscle: "Quads", sets: 0 },
      ],
    });
    expect(line()).toHaveTextContent("You’ve trained 2 of 14 muscles so far.");
    expect(
      screen.getByText(
        "Ranges after your first full week. Your focus: Build muscle."
      )
    ).toBeInTheDocument();
    expect(screen.getAllByText(reads("3 sets"))).toHaveLength(2);
    expect(screen.queryByText("Quads")).toBeNull();
  });

  it("waits for a first full week when nothing is trained yet", () => {
    renderCard({ weeks: 0 });
    expect(
      screen.getByRole("heading", { name: "Muscles each week" })
    ).toBeVisible();
    expect(
      screen.getByText(/^Ranges after your first full week\./)
    ).toBeVisible();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("draws nothing with full weeks and no muscle to judge", () => {
    const { container } = renderCard({ rows: [] });
    expect(container).toBeEmptyDOMElement();
  });
});

/* Owner, 28 November 2026: the map's figures were dark on dark. Held
   here since the map became this card. */
describe("MuscleWeekCard — the figures in both themes", () => {
  const CARD_DARK = "#17171B";
  const palette = () => {
    const svg = screen.getByTestId("muscle-week-front");
    return {
      body: svg.getAttribute("data-body-color") ?? "",
      tiers: (svg.getAttribute("data-tier-colors") ?? "")
        .split(",")
        .filter(Boolean),
    };
  };
  const rows = [row("Chest", 14), row("Quads", 40), row("Calves", 2)];

  it("draws the untrained body 2:1 or more on the dark card", () => {
    renderCard({ rows });
    expect(contrast(palette().body, CARD_DARK)).toBeGreaterThanOrEqual(2);
  });

  it("keeps every trained muscle in a lifting purple, 20 or more from the body in every vision", () => {
    renderCard({ rows });
    const { body, tiers } = palette();
    expect([...tiers].sort()).toEqual(
      [THEME.liftingLight, THEME.lifting, THEME.brandStrong].sort()
    );
    for (const c of tiers)
      for (const v of ["normal", "deutan", "protan"] as const)
        expect(distance(c, body, v), `${c} ${v}`).toBeGreaterThanOrEqual(20);
  });

  it("draws the step furthest from the body last: lightest on dark, darkest on light", () => {
    for (const dark of [true, false]) {
      theme.dark = dark;
      renderCard({ rows });
      const { body, tiers } = palette();
      const byContrast = tiers.map((c) => contrast(c, body));
      expect(byContrast).toEqual([...byContrast].sort((a, b) => a - b));
      cleanup();
    }
  });
});
