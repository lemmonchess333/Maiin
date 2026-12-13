/**
 * SessionCommandCard — command-surface contract.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import SessionCommandCard from "../SessionCommandCard";
import MiniMuscleFigure from "@/components/social/MiniMuscleFigure";

afterEach(cleanup);

function renderCard(
  props: Partial<React.ComponentProps<typeof SessionCommandCard>> = {}
) {
  return render(
    <SessionCommandCard
      sport="run"
      eyebrow="Up next"
      title="Long 15K"
      description="15km steady state"
      meta={["15 km", "Long"]}
      primaryActionLabel="Start run"
      onPrimaryAction={() => {}}
      onManage={() => {}}
      {...props}
    />
  );
}

describe("SessionCommandCard", () => {
  /* Under a photograph the small drawing rides beside the session's line.
     A run's card has no line, and its drawing alone on a row read as a
     picture left behind. */
  describe("the small drawing under a photograph", () => {
    const cover = { src: "cover.jpg" };
    const figure = <img src="runner.png" alt="" data-testid="figure" />;
    const label = () => document.querySelector("[data-figure-label]");

    it("says what it opens, across the row, with no line beside it", () => {
      const onFigurePress = vi.fn();
      renderCard({
        coverPhoto: cover,
        figure,
        onFigurePress,
        figureLabel: "Running form",
      });
      expect(label()).toHaveTextContent("Running form");
      // The drawing and its words are one button.
      const row = label()!.closest("button")!;
      expect(row).toContainElement(screen.getByTestId("figure"));
      fireEvent.click(row);
      expect(onFigurePress).toHaveBeenCalledTimes(1);
    });

    it("keeps to its own corner beside a line", () => {
      renderCard({
        coverPhoto: cover,
        figure,
        onFigurePress: vi.fn(),
        figureLabel: "Barbell Squat form",
        line: { title: "55 kg × 8", detail: "Same as last time", mark: "same" },
      });
      expect(screen.getByTestId("figure")).toBeInTheDocument();
      expect(label()).toBeNull();
    });

    it("is left out when it opens nothing and has no line", () => {
      renderCard({ coverPhoto: cover, figure });
      expect(screen.queryByTestId("figure")).toBeNull();
    });
  });

  it("uses a temporal eyebrow (Up next), never the old 'Next · Pending' row", () => {
    renderCard();
    expect(screen.getByText("Up next")).toBeInTheDocument();
    expect(screen.queryByText(/Next ·/)).not.toBeInTheDocument();
  });

  it("renders the title, description and ONE metadata line — not pills", () => {
    const { container } = renderCard();
    expect(
      screen.getByRole("heading", { name: "Long 15K" })
    ).toBeInTheDocument();
    expect(screen.getByRole("region")).toHaveTextContent("15km steady state");
    // Static facts read as one quiet line, "15 km · Long", with real spaces
    // (so a screen reader hears two items, not "15 kmLong").
    const card = screen.getByRole("region", { name: /Up next: Long 15K/ });
    expect(card).toHaveTextContent("15 km · Long");
    // No enclosed pill chrome around metadata: a pill is a selection or a
    // state, and these are neither.
    expect(container.querySelector(".rounded-full.px-2\\.5")).toBeNull();
    // Numerals take the numeral font; words stay in the text font.
    expect(
      screen
        .getAllByText("15")
        .every((element) => element.className.includes("font-mono"))
    ).toBe(true);
    expect(screen.getByText("km").className).not.toContain("font-mono");
  });

  it("fires onPrimaryAction from the Start button (not the whole card)", () => {
    const onPrimaryAction = vi.fn();
    renderCard({ onPrimaryAction });
    fireEvent.click(screen.getByRole("button", { name: /Start run/i }));
    expect(onPrimaryAction).toHaveBeenCalledTimes(1);
  });

  it("fires onManage from the overflow button", () => {
    const onManage = vi.fn();
    renderCard({ onManage });
    fireEvent.click(screen.getByRole("button", { name: /Manage session/i }));
    expect(onManage).toHaveBeenCalledTimes(1);
  });

  it("hides the overflow button when onManage is omitted", () => {
    renderCard({ onManage: undefined });
    expect(
      screen.queryByRole("button", { name: /Manage session/i })
    ).not.toBeInTheDocument();
  });

  it("draws Start as the one neutral filled button for both sports", () => {
    // DS4 (§14m rule 12): the sport's colour stays on the card, not the
    // button, as on Home's Start workout and Start run.
    const { rerender } = render(
      <SessionCommandCard
        sport="run"
        eyebrow="Up next"
        title="Easy 30"
        meta={[]}
        primaryActionLabel="Start run"
        onPrimaryAction={() => {}}
      />
    );
    const runBtn = screen.getByRole("button", { name: /Start run/i });
    expect(runBtn.className).toContain("bg-foreground");
    expect(runBtn.className).not.toContain("bg-running");

    rerender(
      <SessionCommandCard
        sport="lift"
        eyebrow="Up next"
        title="Push"
        meta={[]}
        primaryActionLabel="Start lift"
        onPrimaryAction={() => {}}
      />
    );
    const liftBtn = screen.getByRole("button", { name: /Start lift/i });
    expect(liftBtn.className).toContain("bg-foreground");
    expect(liftBtn.className).not.toContain("bg-primary-strong");
  });
});

describe("SessionCommandCard — the picture at the right (DS3)", () => {
  it("draws the sport's icon in a tile after the title when there is no figure", () => {
    const { container } = renderCard();
    const heading = screen.getByRole("heading", { name: "Long 15K" });
    const tile = container.querySelector("svg.lucide-footprints")!;
    expect(tile).not.toBeNull();
    // After the title in reading order: the words lead, the picture follows.
    expect(
      heading.compareDocumentPosition(tile) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("makes the picture a named button when it opens a guide", () => {
    const onFigurePress = vi.fn();
    renderCard({
      figure: <span data-testid="runner" />,
      onFigurePress,
      figureLabel: "Running form",
    });
    // The words under the meta stand in for the picture where it gives
    // way (jsdom applies no container queries, so both are in the tree).
    const [words, picture] = screen.getAllByRole("button", {
      name: "Running form",
    });
    expect(picture).toContainElement(screen.getByTestId("runner"));
    expect(picture).toHaveClass("@max-[14em]:hidden");
    expect(words).toHaveClass("hidden", "@max-[14em]:inline-flex");
    fireEvent.click(picture);
    fireEvent.click(words);
    expect(onFigurePress).toHaveBeenCalledTimes(2);
  });

  it("leaves the picture out of the tab order when it opens nothing", () => {
    renderCard({ figure: <span data-testid="runner" /> });
    expect(
      screen.queryByRole("button", { name: "Running form" })
    ).not.toBeInTheDocument();
  });

  it("lets a figure take the tile's place", () => {
    const { container } = renderCard({
      sport: "lift",
      figure: <span data-testid="muscles" />,
    });
    expect(screen.getByTestId("muscles")).toBeInTheDocument();
    expect(container.querySelector("svg.lucide-dumbbell")).toBeNull();
  });

  it("sets the description and dose beside the picture, under the title", () => {
    /* Below the picture, a lift day's figure (taller than two lines of
       heading) left an empty band between the title and "~57 min". */
    renderCard({
      sport: "lift",
      figure: <span data-testid="muscles" />,
      meta: ["~57 min"],
    });
    const column = screen.getByRole("heading", {
      name: "Long 15K",
    }).parentElement!;
    // MetaLine sets the numeral in its own span, so read the text.
    expect(column.textContent).toContain("~57 min");
    expect(column.textContent).toContain("15km steady state");
    expect(column).not.toContainElement(screen.getByTestId("muscles"));
  });

  it("keeps the figure from screen readers, as it does the tile", () => {
    // Train's lift card passes the day's muscles, whose own label says
    // "Muscles trained this session": untrue of a day not yet done. The
    // title names the day, so the picture beside it adds nothing to hear.
    const { container } = renderCard({
      sport: "lift",
      eyebrow: "Up next",
      title: "Pull A",
      figure: <MiniMuscleFigure categories={["vertical_pull"]} />,
    });
    // Anchored: the figure is drawn, and the card is named by its day.
    expect(container.querySelector("svg polygon")).not.toBeNull();
    expect(
      screen.getByRole("region", { name: "Up next: Pull A" })
    ).toBeInTheDocument();
    expect(screen.queryByRole("img")).toBeNull();
  });
});

describe("runTemplateIcon", () => {
  it("maps a template's icon key and falls back to footprints", async () => {
    const { runTemplateIcon } =
      await import("@/components/run/runTemplateIcons");
    const { Flag, Footprints } = await import("lucide-react");
    expect(runTemplateIcon("flag")).toBe(Flag);
    expect(runTemplateIcon("no-such-icon")).toBe(Footprints);
    expect(runTemplateIcon(undefined)).toBe(Footprints);
  });
});

describe("SessionCommandCard — Home's hero for the same session (DS4)", () => {
  it("names the session at Home's hero size and draws Home's numbers line", () => {
    renderCard({
      sport: "lift",
      title: "Pull A",
      line: {
        title: "Barbell Row 35 kg × 8",
        detail: "2.5 kg more than last time",
        mark: "up",
      },
    });
    const heading = screen.getByRole("heading", { name: "Pull A" });
    expect(heading.className).toMatch(/\btext-hero\b/);
    expect(screen.getByText(/Barbell Row/)).toBeInTheDocument();
    expect(screen.getByText(/more than last time/)).toBeInTheDocument();
    // Home's Start: 44 tall.
    expect(
      screen.getByRole("button", { name: /Start run/ }).className
    ).toContain("min-h-[44px]");
  });

  it("keeps the H2 step on the plan page's compact card", () => {
    renderCard({ compact: true, title: "Easy 30" });
    expect(screen.getByRole("heading", { name: "Easy 30" }).className).toMatch(
      /\btext-h2\b/
    );
  });
});

describe("SessionCommandCard — an action that cannot be taken yet", () => {
  /* The plan page left the label out until the plan was checked, so the
     card grew by the button's row (56 px) and the week under it moved. */
  it("draws the button in its place, and keeps a tap from starting anything", () => {
    const onPrimaryAction = vi.fn();
    renderCard({ primaryActionDisabled: true, onPrimaryAction });
    const start = screen.getByRole("button", { name: /Start run/ });
    expect(start).toBeDisabled();
    expect(start.className).toContain("min-h-[44px]");
    fireEvent.click(start);
    expect(onPrimaryAction).not.toHaveBeenCalled();
  });
});

describe("SessionCommandCard — directional colour bleed", () => {
  it("applies the sport-matched directional bleed card surface without a stock photo", () => {
    const { rerender } = renderCard({ sport: "lift", title: "Pull A" });
    const liftCard = screen.getByRole("region", { name: "Up next: Pull A" });
    expect(liftCard).toHaveClass(
      "session-bleed-card",
      "session-bleed-card--lift",
      "rounded-2xl"
    );

    rerender(
      <SessionCommandCard
        sport="run"
        eyebrow="Up next"
        title="Easy 30"
        meta={["5 km"]}
        primaryActionLabel="Start run"
        onPrimaryAction={() => {}}
      />
    );
    const runCard = screen.getByRole("region", { name: "Up next: Easy 30" });
    expect(runCard).toHaveClass(
      "session-bleed-card",
      "session-bleed-card--run",
      "rounded-2xl"
    );
  });
});
