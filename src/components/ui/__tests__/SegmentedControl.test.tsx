/**
 * SegmentedControl primitive tests.
 *
 * Pins the WAI-ARIA radiogroup contract the hand-rolled pill rows
 * never had: radiogroup/radio roles + aria-checked, roving tabindex,
 * and Arrow/Home/End selection that skips disabled options and wraps.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { SegmentedControl } from "../SegmentedControl";

afterEach(() => cleanup());

const DAYS = [
  { value: 3, label: "3" },
  { value: 4, label: "4" },
  { value: 5, label: "5" },
];

describe("SegmentedControl", () => {
  it("renders a labelled radiogroup with one radio per option", () => {
    render(
      <SegmentedControl
        options={DAYS}
        value={4}
        onChange={() => {}}
        ariaLabel="Lift days"
      />
    );
    expect(screen.getByRole("radiogroup", { name: "Lift days" })).toBeTruthy();
    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(3);
    expect(radios.map((r) => r.getAttribute("aria-checked"))).toEqual([
      "false",
      "true",
      "false",
    ]);
  });

  it("commits the clicked option", () => {
    const onChange = vi.fn();
    render(
      <SegmentedControl
        options={DAYS}
        value={4}
        onChange={onChange}
        ariaLabel="Lift days"
      />
    );
    fireEvent.click(screen.getByRole("radio", { name: "5" }));
    expect(onChange).toHaveBeenCalledWith(5);
  });

  it.each(["click", " ", "Enter"])(
    "does not change an already-selected radio on %j by default",
    (activation) => {
      const onChange = vi.fn();
      render(
        <SegmentedControl
          options={DAYS}
          value={4}
          onChange={onChange}
          ariaLabel="Lift days"
        />
      );
      const selected = screen.getByRole("radio", { name: "4" });
      if (activation === "click") fireEvent.click(selected);
      else fireEvent.keyDown(selected, { key: activation });
      expect(onChange).not.toHaveBeenCalled();
      expect(selected).toHaveAttribute("aria-checked", "true");
    }
  );

  it.each(["click", " ", "Enter"])(
    "calls the opt-in reselect action once on %j",
    (activation) => {
      const onChange = vi.fn();
      const onReselect = vi.fn();
      render(
        <SegmentedControl
          options={DAYS}
          value={4}
          onChange={onChange}
          onReselect={onReselect}
          ariaLabel="Lift days"
        />
      );
      const selected = screen.getByRole("radio", { name: "4" });
      if (activation === "click") fireEvent.click(selected);
      else fireEvent.keyDown(selected, { key: activation });
      expect(onReselect).toHaveBeenCalledExactlyOnceWith(4);
      expect(onChange).not.toHaveBeenCalled();
      expect(selected).toHaveFocus();
    }
  );

  it("does not call the reselect action when changing to another option", () => {
    const onChange = vi.fn();
    const onReselect = vi.fn();
    render(
      <SegmentedControl
        options={DAYS}
        value={4}
        onChange={onChange}
        onReselect={onReselect}
        ariaLabel="Lift days"
      />
    );
    fireEvent.click(screen.getByRole("radio", { name: "5" }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(5);
    expect(onReselect).not.toHaveBeenCalled();
  });

  it.each(["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown", "Home", "End"])(
    "does not reselect with %s when only the selected option is enabled",
    (key) => {
      const onChange = vi.fn();
      const onReselect = vi.fn();
      render(
        <SegmentedControl
          options={DAYS.map((day) => ({ ...day, disabled: day.value !== 4 }))}
          value={4}
          onChange={onChange}
          onReselect={onReselect}
          ariaLabel="Lift days"
        />
      );
      fireEvent.keyDown(screen.getByRole("radio", { name: "4" }), { key });
      expect(onChange).not.toHaveBeenCalled();
      expect(onReselect).not.toHaveBeenCalled();
    }
  );

  it.each([false, true])(
    "never reselects a disabled option (whole-group disable: %s)",
    (disabled) => {
      const onReselect = vi.fn();
      render(
        <SegmentedControl
          options={DAYS.map((day) => ({ ...day, disabled: day.value === 4 }))}
          value={4}
          onChange={vi.fn()}
          onReselect={onReselect}
          ariaLabel="Lift days"
          disabled={disabled}
        />
      );
      const selected = screen.getByRole("radio", { name: "4" });
      fireEvent.click(selected);
      fireEvent.keyDown(selected, { key: "Enter" });
      expect(onReselect).not.toHaveBeenCalled();
    }
  );

  it("uses roving tabindex — only the selected radio is tabbable", () => {
    render(
      <SegmentedControl
        options={DAYS}
        value={4}
        onChange={() => {}}
        ariaLabel="Lift days"
      />
    );
    const [a, b, c] = screen.getAllByRole("radio");
    expect(a.tabIndex).toBe(-1);
    expect(b.tabIndex).toBe(0);
    expect(c.tabIndex).toBe(-1);
  });

  it("ArrowRight moves selection forward and wraps at the end", () => {
    const onChange = vi.fn();
    render(
      <SegmentedControl
        options={DAYS}
        value={4}
        onChange={onChange}
        ariaLabel="Lift days"
      />
    );
    const radios = screen.getAllByRole("radio");
    fireEvent.keyDown(radios[1], { key: "ArrowRight" }); // 4 → 5
    expect(onChange).toHaveBeenLastCalledWith(5);
    fireEvent.keyDown(radios[2], { key: "ArrowRight" }); // 5 → wrap → 3
    expect(onChange).toHaveBeenLastCalledWith(3);
  });

  it("ArrowLeft moves backward and wraps to the end", () => {
    const onChange = vi.fn();
    render(
      <SegmentedControl
        options={DAYS}
        value={3}
        onChange={onChange}
        ariaLabel="Lift days"
      />
    );
    const radios = screen.getAllByRole("radio");
    fireEvent.keyDown(radios[0], { key: "ArrowLeft" }); // 3 → wrap → 5
    expect(onChange).toHaveBeenLastCalledWith(5);
  });

  it("Home/End jump to the first/last enabled option", () => {
    const onChange = vi.fn();
    render(
      <SegmentedControl
        options={DAYS}
        value={4}
        onChange={onChange}
        ariaLabel="Lift days"
      />
    );
    const radios = screen.getAllByRole("radio");
    fireEvent.keyDown(radios[1], { key: "End" });
    expect(onChange).toHaveBeenLastCalledWith(5);
    fireEvent.keyDown(radios[1], { key: "Home" });
    expect(onChange).toHaveBeenLastCalledWith(3);
  });

  it("skips a disabled option during arrow nav and never selects it", () => {
    const onChange = vi.fn();
    const opts = [
      { value: "a", label: "A" },
      { value: "b", label: "B", disabled: true },
      { value: "c", label: "C" },
    ];
    render(
      <SegmentedControl
        options={opts}
        value="a"
        onChange={onChange}
        ariaLabel="Letters"
      />
    );
    const radios = screen.getAllByRole("radio");
    expect((radios[1] as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(radios[0], { key: "ArrowRight" }); // a → skip b → c
    expect(onChange).toHaveBeenCalledWith("c");
    expect(onChange).not.toHaveBeenCalledWith("b");
  });

  it("a whole-group disable blocks selection", () => {
    const onChange = vi.fn();
    render(
      <SegmentedControl
        options={DAYS}
        value={4}
        onChange={onChange}
        ariaLabel="Lift days"
        disabled
      />
    );
    const radios = screen.getAllByRole("radio");
    expect(radios.every((r) => (r as HTMLButtonElement).disabled)).toBe(true);
    fireEvent.click(radios[2]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("Space/Enter commit the focused option", () => {
    const onChange = vi.fn();
    render(
      <SegmentedControl
        options={DAYS}
        value={4}
        onChange={onChange}
        ariaLabel="Lift days"
      />
    );
    const radios = screen.getAllByRole("radio");
    fireEvent.keyDown(radios[2], { key: " " });
    expect(onChange).toHaveBeenCalledWith(5);
  });

  it("fills the selected option with crisp neutral ink and thumb, with no edge (iOS track look)", () => {
    render(
      <SegmentedControl
        options={DAYS}
        value={4}
        onChange={() => {}}
        ariaLabel="Lift days"
      />
    );
    const selectedEl = screen.getByRole("radio", { name: "4" });
    const selected = selectedEl.className;
    expect(selected.split(" ")).toContain("text-segment-thumb-foreground");
    expect(
      selected.includes("bg-segment-thumb") ||
        selectedEl.querySelector(".bg-segment-thumb") !== null
    ).toBe(true);
    expect(selected).not.toMatch(/\bborder\b|shadow-sm|bg-card/);
    // Unselected segments are transparent on the shared track.
    const unselectedEl = screen.getByRole("radio", { name: "3" });
    const unselected = unselectedEl.className;
    expect(unselected).not.toMatch(/bg-segment-(thumb|selected)|bg-card/);
    expect(unselectedEl.querySelector(".bg-segment-thumb")).toBeNull();
    expect(unselected).toContain("text-muted-foreground");
  });

  it("wrapped, the unselected pills are quiet plates and the selected one is filled", () => {
    render(
      <SegmentedControl
        options={DAYS}
        value={4}
        onChange={() => {}}
        ariaLabel="Lift days"
        layout="wrap"
      />
    );
    expect(screen.getByRole("radio", { name: "4" }).className).toContain(
      "bg-segment-selected"
    );
    expect(screen.getByRole("radio", { name: "3" }).className).toContain(
      "bg-[var(--quiet-fill)]"
    );
  });

  it("fill-wrap keeps the track, and no part gets narrower than its label", () => {
    render(
      <SegmentedControl
        options={DAYS}
        value={4}
        onChange={() => {}}
        ariaLabel="Feed source"
        layout="fill-wrap"
      />
    );
    const track = screen
      .getByRole("radiogroup", { name: "Feed source" })
      .className.split(" ");
    expect(track).toEqual(
      expect.arrayContaining(["bg-track", "rounded-[26px]", "flex-wrap"])
    );
    // Equal parts that wrap rather than cut: a zero-basis flex-1 held
    // at its label's width, never the fill layout's truncation. `fit`, not
    // `max`: a label longer than the row ("3–12 months ago" at 2x text on
    // the smallest phone) ran out of the track.
    const part = screen.getByRole("radio", { name: "3" }).className.split(" ");
    expect(part).toEqual(expect.arrayContaining(["flex-1", "min-w-fit"]));
    expect(part).not.toContain("truncate");
    expect(part).not.toContain("min-w-0");
    // Unselected parts stay transparent on the shared track.
    expect(part).not.toContain("bg-muted");
    const selectedEl = screen.getByRole("radio", { name: "4" });
    expect(
      selectedEl.className.includes("bg-segment-thumb") ||
        selectedEl.querySelector(".bg-segment-thumb") !== null
    ).toBe(true);
  });

  it("the plain fill layout still truncates and never wraps", () => {
    render(
      <SegmentedControl
        options={DAYS}
        value={4}
        onChange={() => {}}
        ariaLabel="Lift days"
      />
    );
    expect(
      screen.getByRole("radiogroup", { name: "Lift days" }).className
    ).not.toContain("flex-wrap");
    // The label is what is cut, so the picked plate's shadow is not.
    const option = screen.getByRole("radio", { name: "3" });
    expect(option.className).not.toContain("truncate");
    expect(option.querySelector(".truncate")).toHaveTextContent("3");
  });

  /* A second level under a track control is text on a hairline: the
     selected tab is underlined, and none of the tabs is a filled pill. */
  it("the tabs emphasis underlines the selected tab and fills none", () => {
    const { rerender } = render(
      <SegmentedControl
        options={DAYS}
        value={4}
        onChange={() => {}}
        ariaLabel="Feed source"
        emphasis="tabs"
        layout="fill-wrap"
      />
    );
    const group = screen.getByRole("radiogroup", { name: "Feed source" });
    expect(group.className).toContain("border-b");
    expect(group.className).not.toContain("bg-muted");
    const selectedEl = screen.getByRole("radio", { name: "4" });
    expect(
      selectedEl.className.includes("hsl(var(--primary))") ||
        selectedEl.querySelector("[data-tab-underline]") !== null
    ).toBe(true);
    expect(selectedEl.className).not.toContain("bg-segment-thumb");
    const otherEl = screen.getByRole("radio", { name: "3" });
    expect(otherEl.className).toContain("text-muted-foreground");
    expect(otherEl.className).not.toContain("hsl(var(--primary))");
    expect(otherEl.querySelector("[data-tab-underline]")).toBeNull();

    // Switching value moves the underline to the newly selected tab.
    rerender(
      <SegmentedControl
        options={DAYS}
        value={5}
        onChange={() => {}}
        ariaLabel="Feed source"
        emphasis="tabs"
        layout="fill-wrap"
      />
    );
    const nextEl = screen.getByRole("radio", { name: "5" });
    expect(
      nextEl.className.includes("hsl(var(--primary))") ||
        nextEl.querySelector("[data-tab-underline]") !== null
    ).toBe(true);
    expect(selectedEl.querySelector("[data-tab-underline]")).toBeNull();
  });

  it("eases the press rather than snapping it", () => {
    render(
      <SegmentedControl
        options={DAYS}
        value={4}
        onChange={() => {}}
        ariaLabel="Lift days"
      />
    );
    const classes = screen
      .getByRole("radio", { name: "3" })
      .className.split(" ");
    expect(classes).toContain("active:scale-[0.97]");
    // The press sets `scale`: the transition has to list it, which
    // transition-colors (and a list naming only `transform`) does not.
    const transition = classes.find((c) =>
      /^(motion-safe:)?transition/.test(c)
    );
    expect(transition).toMatch(
      /^(motion-safe:)?transition(-all|-transform|-\[[^\]]*\bscale\b[^\]]*\])?$/
    );
  });

  it("uses the archived press timing only where opted in", () => {
    render(
      <SegmentedControl options={DAYS} value={4} onChange={() => {}} ariaLabel="Lift days" refinedPress />
    );
    expect(screen.getByRole("radio", { name: "3" })).toHaveClass(
      "motion-safe:active:scale-[0.985]",
      "motion-safe:active:duration-[80ms]",
      "motion-safe:duration-150"
    );
  });

  it("fills the selected segment with the one neutral selected state (DS10)", () => {
    render(
      <SegmentedControl
        options={[
          { value: "lift", label: "Lift" },
          { value: "run", label: "Run" },
        ]}
        value="run"
        onChange={() => {}}
        ariaLabel="Sport"
      />
    );
    // Selected stays neutral on every control, the Lift/Run
    // switch included: purple and coral mean sports, not "selected".
    const selectedEl = screen.getByRole("radio", { name: "Run" });
    const selected = selectedEl.className;
    expect(selected.split(" ")).toContain("text-segment-thumb-foreground");
    expect(
      selected.includes("bg-segment-thumb") ||
        selectedEl.querySelector(".bg-segment-thumb") !== null
    ).toBe(true);
    expect(selected).not.toMatch(/\bbg-(running|lifting|primary)/);
  });
});

describe("SegmentedControl — the 42pt track (size sm)", () => {
  function renderSlim() {
    render(
      <SegmentedControl
        ariaLabel="Train mode"
        value="lift"
        onChange={() => {}}
        size="sm"
        options={[
          { value: "lift", label: "Lift" },
          { value: "run", label: "Run" },
        ]}
      />
    );
    return {
      group: screen.getByRole("radiogroup", { name: "Train mode" }),
      lift: screen.getByRole("radio", { name: "Lift" }),
      run: screen.getByRole("radio", { name: "Run" }),
    };
  }

  it("keeps each option's 44pt hit area and draws a 42pt track inside it", () => {
    const { group, lift } = renderSlim();
    expect(lift.className).toMatch(/min-h-\[44px\]/);
    // The track is the group's backdrop, 1pt in from the 44pt row.
    expect(group.className).toContain("before:inset-y-[1px]");
    expect(group.className).not.toMatch(/(^|\s)bg-muted(\s|$)/);
  });

  it("puts the selected fill on a 36pt pill inside the option, in the neutral fill", () => {
    const { lift, run } = renderSlim();
    const pill = lift.firstElementChild as HTMLElement;
    expect(pill.className.split(" ")).toContain("min-h-[36px]");
    expect(
      pill.className.includes("bg-segment-thumb") ||
        pill.querySelector(".bg-segment-thumb") !== null
    ).toBe(true);
    expect(lift.className).not.toContain("bg-segment-thumb");
    expect((run.firstElementChild as HTMLElement).className).not.toMatch(
      /bg-(lifting|running)-fill/
    );
  });

  /* At 1.35 times text the pill stood out above and below its track: the
     pill and the track's inset grew with the text and the row did not. */
  it("draws the pill and the track in one unit, and the row grows with the pill", () => {
    const { group, lift } = renderSlim();
    const pill = lift.firstElementChild as HTMLElement;
    expect(group.className).not.toMatch(/before:inset-y-\d/);
    expect(pill.className).not.toMatch(/(^|\s)(min-)?h-\d/);
    // 36 + 2 × 4 is the 44pt row; the track is 1 in from it, the pill 4.
    expect(lift.className.split(" ")).toContain("py-[4px]");
  });

  it("takes a soft pill for a page's second track, told by its label", () => {
    render(
      <SegmentedControl
        ariaLabel="Range"
        value="1M"
        onChange={() => {}}
        size="sm"
        pill="quiet"
        options={[
          { value: "1M", label: "1M" },
          { value: "3M", label: "3M" },
        ]}
      />
    );
    const picked = screen.getByRole("radio", { name: "1M" });
    expect(picked.className.split(" ")).toContain("text-foreground");
    expect(picked.querySelector(".bg-segment-thumb")).toBeNull();
    expect(picked.querySelector(".bg-segment-thumb-quiet")).not.toBeNull();
    expect(
      screen.getByRole("radio", { name: "3M" }).className.split(" ")
    ).toContain("text-muted-foreground");
  });

  /* An exercise's page read "Leaderbo…" at 320px, and at 393px with larger
     text. jsdom lays nothing out, so the words themselves are measured in
     largeText.capture.spec.ts (`cutChoices`). */
  it("holds each part at its label's width, and wraps a row too short for them", () => {
    const { group, lift, run } = renderSlim();
    expect(group.className.split(" ")).toContain("flex-wrap");
    for (const part of [lift, run]) {
      const classes = part.className.split(" ");
      expect(classes).toEqual(expect.arrayContaining(["flex-1", "min-w-fit"]));
      expect(classes).not.toContain("min-w-0");
    }
  });

  it("scrubs to the part under the finger when a longer label is wider", () => {
    const onChange = vi.fn();
    render(
      <SegmentedControl
        ariaLabel="Exercise view"
        value="progress"
        onChange={onChange}
        size="sm"
        options={[
          { value: "progress", label: "Progress" },
          { value: "form", label: "Form" },
          { value: "board", label: "Leaderboard" },
        ]}
      />
    );
    const box = (left: number, top: number, width: number) =>
      ({
        left,
        top,
        width,
        height: 44,
        right: left + width,
        bottom: top + 44,
      }) as DOMRect;
    const group = screen.getByRole("radiogroup", { name: "Exercise view" });
    const lay = (name: string, rect: DOMRect) =>
      vi
        .spyOn(screen.getByRole("radio", { name }), "getBoundingClientRect")
        .mockReturnValue(rect);
    vi.spyOn(group, "getBoundingClientRect").mockReturnValue(box(0, 0, 300));
    lay("Progress", box(0, 0, 80));
    lay("Form", box(80, 0, 80));
    lay("Leaderboard", box(160, 0, 140));

    // 170 is in the middle third, and already on Leaderboard.
    const drag = (clientX: number, clientY: number) => {
      fireEvent.pointerDown(group, {
        pointerId: 1,
        button: 0,
        clientX: 20,
        clientY: 22,
      });
      fireEvent.pointerMove(group, { pointerId: 1, clientX, clientY });
      fireEvent.pointerUp(group, { pointerId: 1, clientX, clientY });
    };
    drag(170, 22);
    expect(onChange).toHaveBeenLastCalledWith("board");

    // Past the end of the track, the last part of the row the finger is on.
    onChange.mockClear();
    drag(400, 22);
    expect(onChange).toHaveBeenLastCalledWith("board");

    // Wrapped, the long label has a row of its own.
    lay("Progress", box(0, 0, 150));
    lay("Form", box(150, 0, 150));
    lay("Leaderboard", box(0, 46, 300));
    onChange.mockClear();
    drag(170, 22);
    expect(onChange).toHaveBeenLastCalledWith("form");
  });

  it("is the md track for anything but a filled track row", () => {
    render(
      <SegmentedControl
        ariaLabel="Meal"
        value="a"
        onChange={() => {}}
        size="sm"
        layout="wrap"
        options={[
          { value: "a", label: "A" },
          { value: "b", label: "B" },
        ]}
      />
    );
    const a = screen.getByRole("radio", { name: "A" });
    expect(a.firstElementChild).toBeNull();
  });

  it("supports horizontal thumb drag-to-scrub across filled tracks without firing trailing reselect", () => {
    const onChange = vi.fn();
    const onReselect = vi.fn();
    render(
      <SegmentedControl
        ariaLabel="Range"
        value={3}
        onChange={onChange}
        onReselect={onReselect}
        options={DAYS}
      />
    );
    const group = screen.getByRole("radiogroup", { name: "Range" });
    vi.spyOn(group, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 300,
      bottom: 44,
      width: 300,
      height: 44,
      toJSON: () => ({}),
    });

    fireEvent.pointerDown(group, {
      pointerId: 1,
      button: 0,
      clientX: 40,
      clientY: 22,
    });
    fireEvent.pointerMove(group, { pointerId: 1, clientX: 150, clientY: 22 });
    expect(onChange).toHaveBeenCalledWith(4);

    fireEvent.pointerMove(group, { pointerId: 1, clientX: 250, clientY: 22 });
    expect(onChange).toHaveBeenLastCalledWith(5);

    fireEvent.pointerUp(group, { pointerId: 1, clientX: 250, clientY: 22 });
    // Trailing synthetic click after drag does not trigger onReselect
    fireEvent.click(screen.getByRole("radio", { name: "3" }));
    expect(onReselect).not.toHaveBeenCalled();
  });
});
