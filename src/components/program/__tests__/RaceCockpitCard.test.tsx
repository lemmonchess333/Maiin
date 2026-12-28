/**
 * RaceCockpitCard — cockpit identity card contract.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

// PROGRAM-CIRCLE-01: the card's "Train together" action navigates —
// mock useNavigate so tests can pin the exact hand-off URL.
const navigateMock = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual =
    await vi.importActual<typeof import("react-router-dom")>(
      "react-router-dom"
    );
  return { ...actual, useNavigate: () => navigateMock };
});

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

import RaceCockpitCard from "../RaceCockpitCard";

afterEach(cleanup);
beforeEach(() => {
  navigateMock.mockClear();
});

function renderCard(
  props: Partial<React.ComponentProps<typeof RaceCockpitCard>> = {}
) {
  return render(
    <MemoryRouter>
      <RaceCockpitCard
        distanceLabel="Marathon"
        targetDate="2026-10-17"
        daysToRace={140}
        currentWeek={0}
        totalWeeks={20}
        phaseLabel="Base"
        phaseWeeks={[
          { label: "Base", weeks: 9 },
          { label: "Build", weeks: 7 },
          { label: "Taper", weeks: 3 },
          { label: "Race", weeks: 1 },
        ]}
        inTaper={false}
        compressed={false}
        onEdit={() => {}}
        {...props}
      />
    </MemoryRouter>
  );
}

describe("RaceCockpitCard", () => {
  it("renders the readable distance as a heading (Marathon, not MARATHON)", () => {
    renderCard();
    const heading = screen.getByRole("heading", { name: "Marathon" });
    expect(heading).toBeInTheDocument();
    expect(screen.queryByText("MARATHON")).not.toBeInTheDocument();
  });

  it("shows the human date and days-out countdown", () => {
    renderCard();
    expect(screen.getByText(/17 Oct 2026/)).toBeInTheDocument();
    expect(screen.getByText("140")).toHaveClass("text-4xl");
    expect(screen.getByText("days to go")).toBeInTheDocument();
  });

  /* The week is on the date line and the phase on the rail. Week and
     Phase tiles said both again, under a page header that names the week
     too: one fact four ways on one screen. */
  it("puts the week on the date line, with no Week or Phase tiles", () => {
    renderCard();
    // Each fact is its own unbreakable span, so the line breaks at a
    // middot on a narrow card, never inside "week 1 of 20".
    const line = screen.getByText("17 Oct 2026").closest("p")!;
    expect(line.textContent).toBe("17 Oct 2026 · week 1 of 20");
    expect(screen.queryByText("1 / 20")).not.toBeInTheDocument();
    expect(screen.queryByText("Week")).not.toBeInTheDocument();
    expect(screen.queryByText("Phase")).not.toBeInTheDocument();
    // The phase is the rail's highlighted segment, once.
    expect(screen.getAllByText("Base")).toHaveLength(1);
  });

  /* Owner's recording, 29 November 2026: the line wrapped as "Half
     Marathon · 10 Oct 2027 / · 315 days out · week 1 of 46", a line
     opening on its separator. Each separator is held to the fact after
     it, in a box the line's clip cuts away when it opens a line, as on
     MetaLine. */
  it("never opens a wrapped date line on a separator", () => {
    renderCard({ eventName: "Bournemouth Half Marathon" });
    const line = screen.getByText("17 Oct 2026").closest("p")!;
    expect(line.textContent).toBe("Marathon · 17 Oct 2026 · week 1 of 20");
    expect(line).toHaveClass("overflow-hidden");
    expect(line.firstElementChild).toHaveClass("-ml-[0.6em]", "block");
    const facts = line.querySelectorAll(":scope > span > .whitespace-nowrap");
    expect([...facts].map((f) => f.textContent)).toEqual([
      "Marathon",
      "· 17 Oct 2026",
      "· week 1 of 20",
    ]);
    for (const fact of facts) {
      const box = fact.querySelector("[data-meta-separator]")!;
      expect(box).toHaveAttribute("aria-hidden", "true");
      expect(box).toHaveClass("inline-block", "w-[0.6em]");
    }
  });

  it("draws the season a week at a time, each phase as wide as its weeks", () => {
    const { container } = renderCard({ currentWeek: 4, totalWeeks: 20 });
    const weeks = [...container.querySelectorAll("[data-season-week]")];
    expect(weeks).toHaveLength(20);
    expect(weeks.map((w) => w.getAttribute("data-season-week"))).toEqual([
      ...Array<string>(4).fill("done"),
      "now",
      ...Array<string>(15).fill("ahead"),
    ]);
    expect(
      screen.getByText("Taper").parentElement!.querySelectorAll("span")
    ).toHaveLength(3);
  });

  it("says today on the day", () => {
    renderCard({ daysToRace: 0 });
    expect(screen.getByText("Today")).toBeInTheDocument();
    expect(screen.queryByText(/to go/)).toBeNull();
  });

  it("hides the week and the rail when there are no week counters", () => {
    renderCard({ currentWeek: null, totalWeeks: null });
    expect(screen.queryByText(/week \d+ of/)).not.toBeInTheDocument();
    expect(screen.queryByText("Base")).not.toBeInTheDocument();
  });

  it("surfaces the compressed-plan note when compressed", () => {
    renderCard({ compressed: true });
    expect(screen.getByText(/Compressed plan/i)).toBeInTheDocument();
  });

  /**
   * RUN-EV-05, applied to the site the 2026-08-09 pass missed.
   *
   * That pass removed the safety promise from `realignCopy.ts`'s below-floor
   * message ("the old finish-safely / train-safely phrasing implied a safety
   * promise") and from this card's below-floor branch. The COMPRESSED branch
   * kept saying "…the long-run progression shortened to keep it safe" — so the
   * product went on promising safety in the one place the message is permanent
   * rather than transient.
   *
   * The sentence was also backwards. In the compressed-but-above-floor band
   * the long-run progression is the STEEPEST in the system, not shortened:
   * racePlanSafetySweep.test.ts measures a six-week marathon stepping
   * 12 km → 25 km in one week (+108%) against 25-33% steps in a full build.
   *
   * Nothing pinned the old string, which is how the site was missed. These two
   * assertions are the guard: the claim must be honest, and no compressed-plan
   * copy may promise safety.
   */
  it("does not promise safety, in either compressed state", () => {
    for (const belowFloor of [false, true]) {
      const { unmount } = renderCard({ compressed: true, belowFloor });
      const body = document.body.textContent ?? "";
      expect(body, `belowFloor=${belowFloor}`).not.toMatch(/keep it safe/i);
      expect(body, `belowFloor=${belowFloor}`).not.toMatch(/safely/i);
      unmount();
    }
  });

  it("says the long-run build is PACKED IN, not shortened", () => {
    renderCard({ compressed: true });
    expect(screen.getByText(/packed into fewer weeks/i)).toBeInTheDocument();
    expect(
      screen.getByText(/bigger jumps between long runs/i)
    ).toBeInTheDocument();
    expect(document.body.textContent ?? "").not.toMatch(
      /progression shortened/i
    );
  });

  /* Deep dive D8: a compressed block with no build (a marathon four weeks
     out) has no long-run build to pack, so the card says it tapers. */
  it("says a block with no build tapers to race day", () => {
    renderCard({ compressed: true, noBuild: true, totalWeeks: 4 });
    expect(
      screen.getByText(/no weeks for a build at this distance/i)
    ).toBeInTheDocument();
    expect(screen.queryByText(/packed into fewer weeks/i)).toBeNull();
    expect(screen.queryByText(/bigger jumps/i)).toBeNull();
  });

  /**
   * A below-floor plan ALWAYS also has `compressed: true`, so before
   * 2026-08-04 it fell into the compressed branch and permanently told the
   * user that "interval work is trimmed and the long-run progression
   * shortened". It has no long-run progression to shorten — measured, a
   * marathon 3 weeks out emits `easy_30` x3 in every non-race week. The
   * honest wording existed only in the transient realign toast.
   *
   * Both halves are asserted deliberately: the compressed sentence must be
   * ABSENT, not merely joined by a second one, or the card would say two
   * contradictory things at once.
   */
  it("says mostly-easy, NOT compressed, when the plan is below the floor", () => {
    renderCard({ compressed: true, belowFloor: true });
    expect(screen.getByText(/Mostly-easy plan/i)).toBeInTheDocument();
    expect(screen.queryByText(/Compressed plan/i)).not.toBeInTheDocument();
  });

  it("promises no quality sessions, matching the realign toast", () => {
    // The transient message and the persistent one have to agree — a user
    // who realigns is told "all easy runs, no quality sessions", and the card
    // is what they see every day afterwards. "Hard" is the effort word only
    // (Run21 (4)), so the family is "quality sessions".
    renderCard({ compressed: true, belowFloor: true });
    expect(screen.getByText(/no quality sessions/i)).toBeInTheDocument();
    expect(screen.getByText(/finish strong, not to PR/i)).toBeInTheDocument();
    expect(document.body.textContent ?? "").not.toMatch(/\bhard\b/i);
  });

  /* DESIGN_GUIDE §14e: the entry reads as "Edit run plan", not a bare
     "Edit". It is the Run tab's one way into the editor while a race is
     set; the tab's footer link shows only when there is no race card. */
  it("calls onEdit from its Edit run plan link", () => {
    const onEdit = vi.fn();
    renderCard({ onEdit });
    fireEvent.click(screen.getByRole("button", { name: "Edit run plan" }));
    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  /* Owner: one way into each. Adjust this week is a row on the race card,
     under the rail, and nowhere else. */
  it("offers Adjust this week as a row when the week can be adjusted", () => {
    const onAdjustWeek = vi.fn();
    renderCard({ onAdjustWeek });
    const row = screen.getByRole("button", { name: "Adjust this week" });
    expect(row.className).toContain("min-h-[52px]");
    expect(row.textContent).not.toContain("›");
    fireEvent.click(row);
    expect(onAdjustWeek).toHaveBeenCalledTimes(1);
  });

  it("has no Adjust this week row without the handler", () => {
    renderCard();
    expect(
      screen.queryByRole("button", { name: "Adjust this week" })
    ).not.toBeInTheDocument();
  });

  /* PROGRAM-CIRCLE-01 (slice 4a) — the hand-off carries EXACTLY the
     space type, a readable title and the race date. Nothing else may
     ever travel (privacy fence). */
  it("Train together navigates with exactly type/title/date params", () => {
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: "Train together" }));
    expect(navigateMock).toHaveBeenCalledTimes(1);
    expect(navigateMock).toHaveBeenCalledWith(
      "/social?circleCreate=race&circleTitle=Marathon%20training&circleDate=2026-10-17"
    );
  });

  /* A Circle is social, not a sport: Train together is a quiet neutral
     row like Race community, where it was a coral-tinted button that
     read as a second run action under the session card's Start. */
  it("Train together is a neutral row, not a coral button", () => {
    renderCard();
    const row = screen.getByRole("button", { name: "Train together" });
    expect(row.className).toContain("text-foreground");
    expect(row.className).not.toMatch(/running/);
  });

  it("Train together renders even without week counters", () => {
    renderCard({ currentWeek: null, totalWeeks: null });
    expect(
      screen.getByRole("button", { name: "Train together" })
    ).toBeInTheDocument();
  });

  /* Races plan PR4 — cockpit → race space cross-link, exact-id (Q4). */
  it("Race community links to the space when the binding resolves", () => {
    renderCard({ raceSpaceId: "london-marathon" });
    fireEvent.click(screen.getByRole("button", { name: /Race community/i }));
    expect(navigateMock).toHaveBeenCalledWith("/space/london-marathon");
  });

  it("no community row without a binding or with an unknown/non-race id", () => {
    renderCard();
    expect(
      screen.queryByRole("button", { name: /Race community/i })
    ).not.toBeInTheDocument();
    cleanup();
    renderCard({ raceSpaceId: "not-a-real-space" });
    expect(
      screen.queryByRole("button", { name: /Race community/i })
    ).not.toBeInTheDocument();
    cleanup();
    // An interest space id must never render as a race community.
    renderCard({ raceSpaceId: "runners" });
    expect(
      screen.queryByRole("button", { name: /Race community/i })
    ).not.toBeInTheDocument();
  });

  /* Owner, 2026-11-13 (prototype (a)): a race bound to its Space opens
     on its place, a band across the top with the race's name on it. */
  it("opens a bound race on its place, with its name on the band", () => {
    const { container } = renderCard({
      raceSpaceId: "london-marathon",
      eventName: "London Marathon",
    });
    const photo = container.querySelector("img");
    expect(photo?.getAttribute("src")).toMatch(/space-london-marathon/);
    // Decorative: the heading says which race it is.
    expect(photo).toHaveAttribute("alt", "");
    expect(photo).toHaveAttribute("aria-hidden", "true");
    expect(
      screen.getByRole("heading", { name: "London Marathon" })
    ).toBeInTheDocument();
    // One heading, one "Race plan": the band's, not the plain card's too.
    expect(screen.getAllByRole("heading")).toHaveLength(1);
    expect(screen.getAllByText("Race plan")).toHaveLength(1);
  });

  it("falls back to the distance photograph when a race has no Space, or an interest Space", () => {
    for (const raceSpaceId of [undefined, "not-a-real-space", "runners"]) {
      const { container } = renderCard({ raceSpaceId });
      const photo = container.querySelector("img");
      expect(photo).not.toBeNull();
      expect(photo?.getAttribute("src")).not.toMatch(/space-/);
      expect(photo).toHaveAttribute("alt", "");
      expect(photo).toHaveAttribute("aria-hidden", "true");
      expect(screen.getByText("Race plan")).toBeInTheDocument();
      cleanup();
    }
  });

  it("omits social rows and week count when configured for Train, and wires Race pacing & fuelling", () => {
    const onRaceStrategy = vi.fn();
    renderCard({
      raceSpaceId: "london-marathon",
      hideSocialRows: true,
      hideWeekCount: true,
      onRaceStrategy,
    });
    expect(
      screen.queryByRole("button", { name: "Train together" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Race community/i })
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/week 1 of 20/)).not.toBeInTheDocument();

    const pacingRow = screen.getByRole("button", {
      name: "Race pacing & fuelling",
    });
    fireEvent.click(pacingRow);
    expect(onRaceStrategy).toHaveBeenCalledTimes(1);
  });
});

describe("the first week back from a break (A2)", () => {
  it("says so in place of the taper's week", () => {
    renderCard({
      inTaper: true,
      returning: true,
      daysToRace: 12,
      onAdjustWeek: vi.fn(),
    });
    expect(screen.getByText("First week back")).toBeInTheDocument();
    // With the week's place in the plan, not alone under the card's actions.
    expect(
      screen
        .getByText("First week back")
        .compareDocumentPosition(
          screen.getByRole("button", { name: "Adjust this week" })
        ) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    // How long is left stands at the card's head, taper or not.
    expect(screen.getByText("days to go").previousSibling).toHaveTextContent(
      /^12$/
    );
    expect(screen.queryByText(/Taper week/)).not.toBeInTheDocument();
  });

  it("a week kept easy after a marathon is a recovery week, taper or not", () => {
    renderCard({ inTaper: true, easing: "Recovery", daysToRace: 12 });
    expect(screen.getByText("Recovery week")).toBeInTheDocument();
    // How long is left stands at the card's head.
    expect(screen.getByText("days to go").previousSibling).toHaveTextContent(
      /^12$/
    );
    expect(screen.queryByText(/Taper week/)).not.toBeInTheDocument();
  });

  it("a week kept easy is marked on the rail, under no phase's name", () => {
    const base = () => screen.getByText("Base");
    renderCard({ currentWeek: 1 });
    expect(base()).toHaveClass("text-running-strong");
    cleanup();
    for (const easing of ["Recovery", "Building back"] as const) {
      const { container } = renderCard({ currentWeek: 1, easing });
      expect(
        container.querySelectorAll('[data-season-week="now"]')
      ).toHaveLength(1);
      expect(base()).not.toHaveClass("text-running-strong");
      cleanup();
    }
  });

  it("the taper's week keeps its own words", () => {
    renderCard({ inTaper: true, daysToRace: 12 });
    expect(screen.getByText(/Taper week/)).toBeInTheDocument();
  });
});
