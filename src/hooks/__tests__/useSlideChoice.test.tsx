import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const haptic = vi.hoisted(() => vi.fn());
vi.mock("@/lib/haptic", () => ({ haptic }));

import { useSlideChoice } from "../useSlideChoice";

const onChoose = vi.fn();

/** Five things across 120px, 20 of them the left margin. */
function Row({ cells, chosen = 4 }: { cells?: boolean; chosen?: number }) {
  const { surface, finger } = useSlideChoice({
    count: 5,
    chosen,
    onChoose,
    left: 20,
    cells,
  });
  return (
    <div
      data-testid="row"
      data-finger={finger ?? ""}
      ref={(el) => {
        if (el)
          el.getBoundingClientRect = () => ({ left: 0, width: 120 }) as DOMRect;
      }}
      {...surface}
    />
  );
}

const row = () => screen.getByTestId("row");
const touch = (
  type: "pointerDown" | "pointerMove" | "pointerUp" | "pointerCancel",
  clientX = 0,
  more = {}
) =>
  fireEvent[type](row(), { pointerId: 1, isPrimary: true, clientX, ...more });

beforeEach(() => {
  onChoose.mockClear();
  haptic.mockClear();
});

describe("useSlideChoice", () => {
  it("a tap chooses the cell under it, with one tick", () => {
    render(<Row cells />);
    touch("pointerDown", 65);
    expect(onChoose).not.toHaveBeenCalled();
    touch("pointerUp", 65);
    expect(onChoose).toHaveBeenCalledExactlyOnceWith(2);
    expect(haptic).toHaveBeenCalledExactlyOnceWith("select");
  });

  it("as points on a line, chooses the nearest: the ends are the margins", () => {
    render(<Row />);
    touch("pointerDown", 20);
    touch("pointerUp", 20);
    expect(onChoose).toHaveBeenLastCalledWith(0);
    // 25px apart: 20, 45, 70, 95, 120.
    touch("pointerDown", 57);
    touch("pointerUp", 57);
    expect(onChoose).toHaveBeenLastCalledWith(1);
  });

  it("a finger along it chooses each it crosses, once, and what it leaves on stays", () => {
    render(<Row cells />);
    touch("pointerDown", 110);
    for (const x of [108, 100, 95, 85, 82, 65, 45]) touch("pointerMove", x);
    expect(onChoose.mock.calls.map(([i]) => i)).toEqual([3, 2, 1]);
    expect(row()).toHaveAttribute("data-finger", "45");
    touch("pointerUp", 45);
    expect(row()).toHaveAttribute("data-finger", "");
    expect(onChoose).toHaveBeenCalledTimes(3);
  });

  it("past either end chooses the last there is", () => {
    render(<Row cells chosen={2} />);
    touch("pointerDown", 60);
    touch("pointerMove", 400);
    expect(onChoose).toHaveBeenLastCalledWith(4);
    touch("pointerMove", -400);
    expect(onChoose).toHaveBeenLastCalledWith(0);
  });

  it("a touch that turns into a scroll chooses nothing", () => {
    render(<Row cells />);
    touch("pointerDown", 30);
    touch("pointerMove", 33);
    touch("pointerCancel");
    touch("pointerMove", 80);
    expect(onChoose).not.toHaveBeenCalled();
    expect(haptic).not.toHaveBeenCalled();
  });

  it("leaves a second finger and a right click alone", () => {
    render(<Row cells />);
    touch("pointerDown", 30, { isPrimary: false });
    touch("pointerUp", 30, { isPrimary: false });
    touch("pointerDown", 30, { button: 2 });
    touch("pointerUp", 30, { button: 2 });
    expect(onChoose).not.toHaveBeenCalled();
  });
});
