/**
 * A chart comes in once per visit to a page, when it has something to
 * draw and is on the screen, and never under Reduce Motion (owner,
 * 29 November 2026). jsdom has no `Element.animate` or
 * `IntersectionObserver`; both are stubbed here to record what was asked.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup, act } from "@testing-library/react";
import { useState } from "react";
import { useChartEntrance } from "../useChartEntrance";
import ChartEntranceScope from "@/components/ui/ChartEntranceScope";

let reduced = false;
vi.mock("@/hooks/useReducedMotion", () => ({
  useReducedMotion: () => reduced,
}));

let animated: Element[] = [];
const originalAnimate = Element.prototype.animate;
let ioCallbacks: ((entries: { isIntersecting: boolean }[]) => void)[] = [];

beforeEach(() => {
  reduced = false;
  animated = [];
  ioCallbacks = [];
  Element.prototype.animate = function (this: Element) {
    animated.push(this);
    return {} as Animation;
  } as typeof Element.prototype.animate;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Element.prototype.animate = originalAnimate;
});

/** jsdom lays nothing out, so every element reads as off the screen;
 *  this one says it is on it. */
function onScreen() {
  return {
    x: 0,
    y: 100,
    top: 100,
    bottom: 140,
    left: 0,
    right: 300,
    width: 300,
    height: 40,
    toJSON: () => ({}),
  } as DOMRect;
}

function Bars({
  heights,
  ready = true,
  id = "bars",
  seen = true,
}: {
  heights: number[];
  ready?: boolean;
  id?: string;
  seen?: boolean;
}) {
  const ref = useChartEntrance<SVGSVGElement>(id, { ready });
  return (
    <svg
      ref={(el) => {
        ref.current = el;
        if (el && seen) el.getBoundingClientRect = onScreen;
      }}
    >
      {heights.map((h, i) => (
        <rect key={i} data-chart-bar="" data-chart-i={i} height={h} />
      ))}
    </svg>
  );
}

describe("useChartEntrance", () => {
  it("brings the bars in once, not again when the data changes", () => {
    const { rerender } = render(<Bars heights={[3, 5, 2]} />);
    expect(animated).toHaveLength(3);
    rerender(<Bars heights={[4, 6, 1, 7]} />);
    expect(animated).toHaveLength(3);
  });

  it("waits until the chart has something to draw", () => {
    const { rerender } = render(<Bars heights={[3]} ready={false} />);
    expect(animated).toHaveLength(0);
    rerender(<Bars heights={[3, 5]} ready />);
    expect(animated).toHaveLength(2);
  });

  it("draws the chart as it stands under Reduce Motion, and later too", () => {
    reduced = true;
    const { rerender } = render(<Bars heights={[3, 5]} />);
    expect(animated).toHaveLength(0);
    reduced = false;
    rerender(<Bars heights={[3, 5, 8]} />);
    expect(animated).toHaveLength(0);
  });

  it("plays once a visit: a chart brought back by a view switch stands", () => {
    function Page() {
      const [view, setView] = useState<"overview" | "lifting">("overview");
      return (
        <>
          <button
            onClick={() =>
              setView(view === "overview" ? "lifting" : "overview")
            }
          >
            switch
          </button>
          {view === "overview" ? <Bars heights={[3, 5]} /> : <p>lifting</p>}
        </>
      );
    }
    const { getByText } = render(
      <ChartEntranceScope>
        <Page />
      </ChartEntranceScope>
    );
    expect(animated).toHaveLength(2);
    act(() => getByText("switch").click());
    act(() => getByText("switch").click());
    expect(animated).toHaveLength(2);
  });

  it("plays again on a new visit, and per mount with no page around it", () => {
    const first = render(
      <ChartEntranceScope>
        <Bars heights={[3, 5]} />
      </ChartEntranceScope>
    );
    first.unmount();
    render(
      <ChartEntranceScope>
        <Bars heights={[3, 5]} />
      </ChartEntranceScope>
    );
    expect(animated).toHaveLength(4);
    render(<Bars heights={[1]} id="loose" />).unmount();
    render(<Bars heights={[1]} id="loose" />);
    expect(animated).toHaveLength(6);
  });

  it("waits for a chart below the screen to scroll into view", () => {
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(cb: (entries: { isIntersecting: boolean }[]) => void) {
          ioCallbacks.push(cb);
        }
        observe() {}
        disconnect() {}
      }
    );
    render(<Bars heights={[3, 5]} seen={false} />);
    expect(animated).toHaveLength(0);
    act(() => ioCallbacks[0]([{ isIntersecting: false }]));
    expect(animated).toHaveLength(0);
    act(() => ioCallbacks[0]([{ isIntersecting: true }]));
    expect(animated).toHaveLength(2);
  });

  it("waits for Recharts to draw its marks once it has measured", async () => {
    function Late() {
      const ref = useChartEntrance<HTMLDivElement>("late");
      return (
        <div
          ref={(el) => {
            ref.current = el;
            if (el) el.getBoundingClientRect = onScreen;
          }}
        />
      );
    }
    const { container } = render(<Late />);
    expect(animated).toHaveLength(0);
    const bar = document.createElement("g");
    bar.setAttribute("class", "recharts-bar-rectangle");
    await act(async () => {
      container.firstElementChild!.appendChild(bar);
      // A MutationObserver answers at the end of the task's microtasks.
      await Promise.resolve();
    });
    expect(animated).toEqual([bar]);
  });

  it("asks nothing where the Web Animations API is missing", () => {
    Element.prototype.animate =
      undefined as unknown as typeof Element.prototype.animate;
    expect(() => render(<Bars heights={[3, 5]} />)).not.toThrow();
  });
});
