/**
 * MacroColumn — pin the `onTap` contract.
 *
 * The component is rendered as a `<button>` and the comment in the
 * source declares onTap as a "forward-compat tap hook (no-op for
 * phase 1)". Q1 of the verifier walkthrough surfaced that the tap
 * was wired but no caller passed a handler, so the macro tiles felt
 * dead. This test pins the contract: when the caller DOES pass
 * onTap, clicking the button must fire it.
 *
 * Why this is the right surface to test: the regression risk is
 * future MacroColumn refactors removing the onClick wiring on the
 * outer button. That's structural — not visible from FoodHeroCard
 * integration tests, which would still pass if the wiring quietly
 * went away.
 */
import { describe, it, expect, vi } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";

import MacroColumn, { MacroColumnPlaceholder } from "../MacroColumn";

describe("MacroColumn — tap contract", () => {
  it("calls onTap when the tile is clicked", () => {
    const onTap = vi.fn();
    render(
      <MacroColumn
        macroKey="protein"
        consumed={42}
        target={120}
        label="Protein"
        mode="eaten"
        onTap={onTap}
      />
    );
    fireEvent.click(screen.getByRole("button"));
    expect(onTap).toHaveBeenCalledTimes(1);
  });

  it("does not throw when onTap is omitted (default no-op)", () => {
    render(
      <MacroColumn
        macroKey="protein"
        consumed={42}
        target={120}
        label="Protein"
        mode="eaten"
      />
    );
    expect(() => fireEvent.click(screen.getByRole("button"))).not.toThrow();
  });

  // Food-delight #3: once a macro meets its goal the glyph shows a lasting
  // "hit it" state (halo + sr-only announcement); below goal it doesn't.
  it("announces the goal-reached state only when consumed >= target", () => {
    const { rerender } = render(
      <MacroColumn
        macroKey="protein"
        consumed={80}
        target={120}
        label="Protein"
        mode="eaten"
      />
    );
    expect(screen.queryByText(/protein goal reached/i)).toBeNull();

    rerender(
      <MacroColumn
        macroKey="protein"
        consumed={120}
        target={120}
        label="Protein"
        mode="eaten"
      />
    );
    expect(screen.getByText(/protein goal reached/i)).toBeInTheDocument();
  });

  /**
   * The icon is a bare glyph in EVERY state — no disc behind it, ever.
   *
   * This has been wrong in both directions, which is why it is pinned
   * rather than left to the eye:
   *
   *   1. The disc originally rendered only once the goal was met. With
   *      protein and fat met and carbs short, two icons had a circle and
   *      the wheat had none — reported as the wheat icon being broken.
   *      Nothing said the circle meant anything, so "one of these is
   *      drawn differently" was the only reading available.
   *   2. The first fix rendered it always, moving the signal to
   *      intensity. That removed the misreading, and the operator's call
   *      on seeing it was that the tiles read cleaner with no disc at
   *      all — which answers the same problem more completely, since
   *      three identical tiles cannot be misread whatever the numbers do.
   *
   * The goal state is still carried, so this costs no information: the
   * sr-only announcement (asserted above), the progress bar, the
   * "X / Yg" line, and LEFT mode's "over" label.
   *
   * Both directions are covered — met AND unmet — because a regression
   * that reintroduces the disc would most likely do it on one branch,
   * which is exactly how the original asymmetry arose.
   */
  it("keeps the icon neutral grey while drawing the bar in the food orange", () => {
    const { container } = render(
      <MacroColumn
        macroKey="protein"
        consumed={80}
        target={160}
        label="Protein"
        mode="eaten"
      />
    );
    const icon = container.querySelector("svg")!;
    expect(icon).toHaveClass("text-muted-foreground");
    expect(icon.getAttribute("style") ?? "").not.toContain("color:");
    const fill = container.querySelector<HTMLElement>(
      "[data-macro-bar] > div"
    )!;
    expect(fill.getAttribute("style")).toContain(
      "background: hsl(var(--nutrition))"
    );
  });

  it("renders NO disc behind the icon, goal met or not", () => {
    function discOf(container: HTMLElement) {
      return container.querySelector<HTMLElement>(
        'span[aria-hidden="true"].rounded-full'
      );
    }

    const under = render(
      <MacroColumn
        macroKey="carbs"
        consumed={53}
        target={504}
        label="Carbs"
        mode="eaten"
      />
    );
    expect(screen.queryByText(/carbs goal reached/i)).toBeNull();
    expect(discOf(under.container)).toBeNull();
    under.unmount();

    const over = render(
      <MacroColumn
        macroKey="carbs"
        consumed={520}
        target={504}
        label="Carbs"
        mode="eaten"
      />
    );
    // Goal IS met — announced to screen readers, and still no disc.
    expect(screen.getByText(/carbs goal reached/i)).toBeInTheDocument();
    expect(discOf(over.container)).toBeNull();
  });
});

/**
 * The tile is a toggle shared with the calorie ring, so its accessible
 * name has to say what the tap DOES, not what the tile currently shows.
 * The visible number already carries the state; what a screen-reader
 * user cannot see is the destination.
 *
 * Before this, the button had no `aria-label` at all — its accessible
 * name was the concatenated visible text ("42g logged 42 / 120g PROTEIN"),
 * which announces the state twice and the action never.
 */
describe("MacroColumn — accessible toggle label", () => {
  function renderIn(mode: "eaten" | "left") {
    render(
      <MacroColumn
        macroKey="protein"
        consumed={42}
        target={120}
        label="Protein"
        mode={mode}
      />
    );
  }

  /* Each name starts with the tile's words as drawn (WCAG 2.5.3, Label
     in Name), then the grams against the target and what a tap does. */
  it("in EATEN mode, offers to show what is remaining", () => {
    renderIn("eaten");
    expect(
      screen.getByRole("button", {
        name: "42g logged Protein. 42g logged of 120g. Show protein remaining",
      })
    ).toBeInTheDocument();
  });

  it("in LEFT mode, offers to show what has been logged", () => {
    renderIn("left");
    expect(
      screen.getByRole("button", {
        name: "78g left Protein. 42g logged of 120g. Show protein logged",
      })
    ).toBeInTheDocument();
  });

  it("names the macro it belongs to, so three tiles are distinguishable", () => {
    // All three tiles are otherwise identical to a screen reader walking
    // the row; the macro name is what separates them.
    render(
      <MacroColumn
        macroKey="carbs"
        consumed={10}
        target={200}
        label="Carbs"
        mode="eaten"
      />
    );
    expect(
      screen.getByRole("button", {
        name: "10g logged Carbs. 10g logged of 200g. Show carbs remaining",
      })
    ).toBeInTheDocument();
  });
});

describe("MacroColumn — numeric hierarchy", () => {
  it("renders the unit smaller than the figure it qualifies", () => {
    // The `g` shipped at text-2xl, identical to the number, so "42g"
    // read as one token rather than a value with a unit. The NUMBER is
    // deliberately unchanged — it is glanceable data, and shrinking it
    // to fix a problem caused by its neighbour is the wrong lever.
    const { container } = render(
      <MacroColumn
        macroKey="protein"
        consumed={42}
        target={120}
        label="Protein"
        mode="eaten"
      />
    );
    const unit = Array.from(container.querySelectorAll("span")).find(
      (el) => el.textContent === "g"
    );
    expect(unit).toBeDefined();
    expect(unit).toHaveClass("text-base");
    expect(unit).not.toHaveClass("text-2xl");

    const figure = unit?.closest("p");
    expect(figure).toHaveClass("text-2xl");
    // The tile's number is a stand-alone figure: Archivo (DESIGN_GUIDE §4).
    expect(figure).toHaveClass("font-figure");
    expect(figure).toHaveClass("tabular-nums");
    // A three-digit value plus its unit must stay on one line now the
    // column can be narrower than it was under flex-1.
    expect(figure).toHaveClass("whitespace-nowrap");
  });

  it.each([
    [false, "text-base"],
    [true, "text-xs"],
  ])(
    "sets the g as a word on the figure's baseline (compact: %s)",
    (compact, size) => {
      /* The owner read "150g left" on Home as a big number with a much
         smaller "g" glued to it: a 12px bold g under a 20px figure sits
         like a subscript. The g is a word, so it takes the text face at
         the weight of the word after it, about two thirds of the
         figure, as the weight tile's "kg" does — and stays unspaced,
         the food surface's "128g". */
      const { container } = render(
        <MacroColumn
          macroKey="protein"
          consumed={42}
          target={120}
          label="Protein"
          mode="eaten"
          size={compact ? "compact" : "tile"}
        />
      );
      const unit = container.querySelector("[data-macro-unit]");
      expect(unit).toHaveTextContent(/^g$/);
      expect(unit).toHaveClass("font-sans", "font-medium", size);
      expect(unit).not.toHaveClass("font-bold");
      expect(unit?.previousSibling?.textContent).toMatch(/\d$/);
    }
  );
});

describe("MacroColumn — the goal-reached state stays in the accessible name", () => {
  /* Regression guard. Adding an `aria-label` to this button REPLACED the
     content-derived accessible name, which silently dropped the sr-only
     "{label} goal reached" out of it. `surfaces.screens.capture.spec.ts`
     asserts that name as the state-independent proof of the halo — but
     that spec only runs in the screenshot CI job, so the whole unit
     suite stayed green while the regression shipped to main.

     This is the unit-level guard that was missing. It fails if the state
     is ever dropped from the name again, whatever draws the halo. */
  function renderAt(consumed: number, target: number) {
    render(
      <MacroColumn
        macroKey="protein"
        consumed={consumed}
        target={target}
        label="Protein"
        mode="eaten"
      />
    );
  }

  it("announces the goal alongside the action once the target is met", () => {
    renderAt(130, 120);
    const btn = screen.getByRole("button");
    expect(btn).toHaveAccessibleName(/goal reached/i);
    // The action half must survive too — the name has to say what the
    // tap does, not only what state the tile is in.
    expect(btn).toHaveAccessibleName(/show protein remaining/i);
  });

  it("says nothing about a goal that has not been reached", () => {
    renderAt(42, 120);
    expect(screen.getByRole("button")).not.toHaveAccessibleName(
      /goal reached/i
    );
  });
});

/**
 * The bar fades when nothing is drawn on it. It follows the left and
 * logged switch (`ringFill`), so that is nothing logged in the logged
 * view and the target used up in the left one; a full left bar (nothing
 * logged) is at full strength, and an empty first lap still carrying a
 * second lap past the target does not fade it.
 *
 * Each case anchors on the accessible name first, so the opacity is read
 * from the state the test claims to be in.
 */
describe("MacroColumn — the bar fades only when it is empty", () => {
  function renderAt(mode: "left" | "eaten", consumed: number) {
    const { container } = render(
      <MacroColumn
        macroKey="protein"
        consumed={consumed}
        target={150}
        label="Protein"
        mode={mode}
      />
    );
    const bar = container.querySelector<HTMLElement>("[data-macro-bar]");
    expect(bar).not.toBeNull();
    return bar!;
  }

  it("LEFT mode with nothing logged fades the empty track", () => {
    const bar = renderAt("left", 0);
    expect(
      screen.getByRole("button", {
        name: "150g left Protein. 0g logged of 150g. Show protein logged",
      })
    ).toBeInTheDocument();
    expect(bar.style.opacity).toBe("0.4");
  });

  it("EATEN mode with nothing eaten fades the empty track", () => {
    const bar = renderAt("eaten", 0);
    expect(
      screen.getByRole("button", {
        name: "0g logged Protein. 0g logged of 150g. Show protein remaining",
      })
    ).toBeInTheDocument();
    expect(bar.style.opacity).toBe("0.4");
  });

  it("LEFT mode with the target reached draws the full bar at full strength", () => {
    const bar = renderAt("left", 150);
    expect(
      screen.getByRole("button", { name: /150g logged of 150g\./ })
    ).toBeInTheDocument();
    expect(bar.style.opacity).toBe("1");
  });

  it("LEFT mode past the target keeps the track at full strength under its second lap", () => {
    const bar = renderAt("left", 180);
    expect(
      screen.getByRole("button", { name: /180g logged of 150g\./ })
    ).toBeInTheDocument();
    expect(bar.style.opacity).toBe("1");
  });

  it("EATEN mode with the target reached draws the full bar at full strength", () => {
    const bar = renderAt("eaten", 150);
    expect(
      screen.getByRole("button", { name: /150g logged of 150g\./ })
    ).toBeInTheDocument();
    expect(bar.style.opacity).toBe("1");
  });

  it.each(["row", "compact"] as const)(
    "the %s form keeps its empty groove at full strength, as the wheel's track is",
    (size) => {
      // Beside the wheel the bars share its grey groove. Faded, an empty
      // bar was 8% grey under a wheel track at 20%.
      for (const mode of ["left", "eaten"] as const) {
        const { container } = render(
          <MacroColumn
            macroKey="protein"
            consumed={0}
            target={150}
            label="Protein"
            mode={mode}
            size={size}
          />
        );
        const bar = container.querySelector<HTMLElement>("[data-macro-bar]")!;
        expect(bar.style.background).toContain("var(--muted-foreground)");
        expect(bar.style.opacity).toBe("1");
        cleanup();
      }
    }
  );

  it("a part-eaten bar is at full strength in both modes", () => {
    for (const mode of ["left", "eaten"] as const) {
      const bar = renderAt(mode, 60);
      expect(
        screen.getByRole("button", { name: /60g logged of 150g\./ })
      ).toBeInTheDocument();
      expect(bar.style.opacity).toBe("1");
      cleanup();
    }
  });
});

/**
 * Which way the bar runs: fills 0 → 100% with what is logged in BOTH views
 * (`ringFill`), matching the calorie wheel. Past the target the first lap
 * stays full and the second lap shows what is over, in both views.
 */
describe("MacroColumn — the bar fills with what is logged in both views", () => {
  function widths(mode: "left" | "eaten", consumed: number) {
    const { container } = render(
      <MacroColumn
        macroKey="protein"
        consumed={consumed}
        target={150}
        label="Protein"
        mode={mode}
        drawIn={false}
      />
    );
    /* Each layer is the track's width slid left: translateX(-60%)
       shows 40% of it, and no transform shows all of it. */
    const layers = Array.from(
      container.querySelectorAll<HTMLElement>("[data-macro-bar] > div")
    ).map((el) => {
      const slid = /translateX\((-?[\d.]+)%\)/.exec(el.style.transform);
      return `${100 + Number(slid?.[1] ?? 0)}%`;
    });
    cleanup();
    return { fill: layers[0], over: layers[1] ?? null };
  }

  it.each([
    [0, "0%"],
    [60, "40%"],
    [150, "100%"],
  ])("%i of 150g: %s in both views", (consumed, expected) => {
    expect(widths("eaten", consumed)).toEqual({ fill: expected, over: null });
    expect(widths("left", consumed)).toEqual({ fill: expected, over: null });
  });

  it("past the target: full in both views with the excess on the second lap", () => {
    // 180 of 150g: 30g over, a fifth of the target.
    expect(widths("eaten", 180)).toEqual({ fill: "100%", over: "20%" });
    expect(widths("left", 180)).toEqual({ fill: "100%", over: "20%" });
  });

  it("LEFT mode counts the figure down while the bar fills", () => {
    render(
      <MacroColumn
        macroKey="protein"
        consumed={60}
        target={150}
        label="Protein"
        mode="left"
        drawIn={false}
      />
    );
    expect(screen.getByRole("button")).toHaveTextContent(/90g\s*left/);
  });
});

/**
 * The compact tile is Home's: the same tile, smaller, on Home's card
 * beside the calorie ring. What changes is size, and the bar track, which
 * takes the ring's grey groove so the card has one grey for "not yet".
 */
describe("MacroColumn — compact size", () => {
  function draw(size?: "tile" | "compact") {
    const { container } = render(
      <MacroColumn
        macroKey="carbs"
        consumed={56}
        target={220}
        label="Carbs"
        mode="left"
        size={size}
      />
    );
    const icon = container.querySelector("svg")!;
    const number = container.querySelector("[data-macro-unit]")!.parentElement!;
    const track = container.querySelector<HTMLElement>("[data-macro-bar]")!;
    const out = {
      icon: icon.getAttribute("class") ?? "",
      number: number.className,
      track: track.style.background,
    };
    cleanup();
    return out;
  }

  it("keeps the centred tile as the default", () => {
    const tile = draw();
    expect(tile.icon).toContain("size-6");
    expect(tile.number).toContain("text-2xl");
    expect(tile.track).toContain("var(--muted)");
  });

  it("gives the mark's room to the name on a narrow phone, loading or not", () => {
    const { container } = render(
      <>
        <MacroColumn
          macroKey="protein"
          consumed={0}
          target={168}
          label="Protein"
          mode="left"
          size="compact"
        />
        <MacroColumnPlaceholder label="Protein" size="compact" />
        <MacroColumn
          macroKey="protein"
          consumed={0}
          target={168}
          label="Protein"
          mode="left"
        />
      </>
    );
    const [home, food] = container.querySelectorAll("[data-macro]");
    const mark = (tile: Element) => tile.querySelector("svg")!.parentElement!;
    expect(mark(home)).toHaveClass("max-[389px]:hidden");
    expect(mark(food)).not.toHaveClass("max-[389px]:hidden");
    const held = screen.getByRole("group", { name: "Protein loading" });
    expect(held.querySelector(".ds-skeleton")).toHaveClass(
      "max-[389px]:hidden"
    );
  });

  it("draws Home's line smaller, with the ring's grey track", () => {
    const compact = draw("compact");
    expect(compact.icon).toContain("size-[14px]");
    expect(compact.number).toContain("text-xl");
    expect(compact.track).toContain("var(--muted-foreground)");
  });

  /* Side by side, "164g left" fitted Home's 70 px columns and "56g of 220g"
     did not, so each tap on the wheel lifted some of the three columns and
     let them drop. One under the other, both views are as tall. */
  it.each([
    ["left", /^Carbs 164g left$/, /^left$/],
    ["eaten", /^Carbs 56g of 220g$/, /^of 220g$/],
  ] as const)(
    "puts the word under the figure in the %s view",
    (mode, all, word) => {
      const { container } = render(
        <MacroColumn
          macroKey="carbs"
          consumed={56}
          target={220}
          label="Carbs"
          mode={mode}
          size="compact"
          showTargetWhenLogged
          drawIn={false}
        />
      );
      const tile = container.querySelector("[data-macro]")!;
      expect(tile).toHaveTextContent(all);
      expect(tile.firstElementChild).toHaveTextContent(/^Carbs$/);
      expect(tile.lastElementChild).toHaveAttribute("data-macro-bar");
      const figure = tile.querySelector("[data-macro-unit]")!.parentElement!;
      expect(figure.nextElementSibling).toHaveTextContent(word);
      expect(figure.parentElement).toHaveClass("flex-col", "items-start");
    }
  );
});

/**
 * The row is Food's (Food11 call 4): no box, read from the left. The
 * name leads at the page's 14px, the figure has its word beside it, and
 * the bar is a 4px line on the wheel's grey groove.
 */
describe("MacroColumn — the row form", () => {
  function drawRow(mode: "left" | "eaten" = "left") {
    return render(
      <MacroColumn
        macroKey="carbs"
        consumed={172}
        target={273}
        label="Carbs"
        mode={mode}
        size="row"
        drawIn={false}
      />
    );
  }

  it("reads name, then figure and word, then bar, from the left", () => {
    const { container } = drawRow();
    const button = container.querySelector("[data-macro]")!;
    expect(button).toHaveClass("text-left", "items-stretch");
    expect(button).not.toHaveClass("text-center", "items-center");

    const [nameLine, figureLine, bar] = Array.from(button.children);
    expect(nameLine).toHaveTextContent(/^Carbs$/);
    expect(nameLine).toHaveClass("text-sm", "font-semibold", "text-foreground");
    expect(nameLine.querySelector("svg")).toHaveClass("size-4");
    expect(figureLine).toHaveTextContent(/^101g\s*left$/);
    expect(bar).toHaveAttribute("data-macro-bar");
  });

  it("sets the figure at 20px with its g and its word at 14px", () => {
    const { container } = drawRow();
    const unit = container.querySelector("[data-macro-unit]")!;
    expect(unit).toHaveClass("text-sm", "font-sans", "font-medium");
    const figure = unit.parentElement!;
    expect(figure).toHaveClass("text-xl", "font-figure", "whitespace-nowrap");
    expect(figure).not.toHaveClass("text-2xl");
    const word = figure.nextElementSibling!;
    expect(word).toHaveTextContent(/^left$/);
    expect(word).toHaveClass("text-sm", "text-muted-foreground");
    // The word may drop under the figure in a narrow column, never clip.
    expect(figure.parentElement).toHaveClass("flex-wrap");
  });

  it("draws a 4px bar on the wheel's groove, with no inner shadow", () => {
    const { container } = drawRow();
    const track = container.querySelector<HTMLElement>("[data-macro-bar]")!;
    expect(track).toHaveClass("h-1");
    expect(track).not.toHaveClass("h-1.5");
    expect(track.style.background).toContain("var(--muted-foreground)");
    expect(track.style.boxShadow).toBe("");
  });

  /* "10,152g of 196g" takes two lines where "280g of 381g" takes one, and
     centred columns then put Protein's name and bar out of line with the
     other two (build 38). Names start together and bars end together. */
  it("keeps the three names and bars in line when one figure wraps", () => {
    const { container } = drawRow();
    expect(container.querySelector("[data-macro]")).toHaveClass(
      "justify-start"
    );
    expect(container.querySelector("[data-macro-bar]")).toHaveClass("mt-auto");
  });

  it("is at least 44px tall and fills its column", () => {
    const { container } = drawRow();
    expect(container.querySelector("[data-macro]")).toHaveClass(
      "min-h-[44px]",
      "w-full",
      "min-w-0"
    );
  });

  it("keeps the tile's name for screen readers", () => {
    drawRow("eaten");
    expect(
      screen.getByRole("button", {
        name: "Carbs 172g logged. 172g logged of 273g. Show carbs remaining",
      })
    ).toBeInTheDocument();
  });
});

/* The placeholder is the tile's own lines, so the card it stands in is
   the same height before and after the meals land. Bars sized by hand
   were 10px short of the tile, and Home's food card grew by that when the
   day's meals arrived, moving the tiles under it. jsdom lays nothing out,
   so this holds the classes that give each line its height. */
describe("MacroColumnPlaceholder", () => {
  const sizing = (element: Element | null | undefined) =>
    // The attribute, not `className`: an svg's is not a string.
    (element?.getAttribute("class") ?? "")
      .split(/\s+/)
      .filter(
        (c) =>
          /^(text-|leading-|mt-|h-|size-|font-)/.test(c) &&
          !/^text-(muted-foreground|foreground)$/.test(c)
      )
      .sort()
      .join(" ");

  it.each(["tile", "compact"] as const)(
    "has the %s tile's lines, each in its own type",
    (size) => {
      const real = render(
        <MacroColumn
          macroKey="protein"
          consumed={42}
          target={120}
          label="Protein"
          mode="left"
          size={size}
        />
      );
      const tile = real.container.querySelector("[data-macro='protein']")!;
      const figure = tile.querySelector("[data-macro-unit]")!.parentElement!;
      const tileName =
        size === "compact" ? tile.firstElementChild : tile.lastElementChild;
      const lines = {
        icon: sizing(tile.querySelector("svg")),
        figure: sizing(figure),
        unit: sizing(tile.querySelector("[data-macro-unit]")),
        word: sizing(figure.nextElementSibling),
        bar: sizing(tile.querySelector("[data-macro-bar]")),
        name: sizing(tileName),
      };
      real.unmount();

      const held = render(
        <MacroColumnPlaceholder label="Protein" size={size} />
      );
      const group = screen.getByRole("group", { name: "Protein loading" });
      const parts = Array.from(group.firstElementChild!.children);
      const [icon, text, bar, name] =
        size === "compact"
          ? [parts[0].children[0], parts[1], parts[2], parts[0]]
          : parts;
      const [heldFigure, heldWord] = Array.from(text.children);
      expect(sizing(icon)).toBe(lines.icon);
      expect(sizing(heldFigure)).toBe(lines.figure);
      expect(sizing(heldFigure.lastElementChild)).toBe(lines.unit);
      expect(sizing(heldWord)).toBe(lines.word);
      expect(sizing(bar)).toBe(lines.bar);
      expect(sizing(name)).toBe(lines.name);
      held.unmount();
    }
  );

  it("says nothing but that it is loading", () => {
    render(<MacroColumnPlaceholder label="Protein" size="compact" />);
    const group = screen.getByRole("group", { name: "Protein loading" });
    expect(group.firstElementChild).toHaveAttribute("aria-hidden", "true");
    expect(group.querySelector("[data-macro]")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
