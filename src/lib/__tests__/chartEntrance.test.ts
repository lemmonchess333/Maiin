// @vitest-environment jsdom
/**
 * How a chart comes in (owner, 29 November 2026): bars rise from the
 * baseline one after another, lines draw after them, horizontal bars fill
 * from their start with their marks landing after, through the Web
 * Animations API and nothing else. jsdom has no `Element.animate`, so it
 * is stubbed here to record what was asked of it.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  BAR_GAP_MS,
  BAR_MS,
  BAR_SPREAD_MS,
  ENTRANCE_EASE,
  FILL_GAP_MS,
  LINE_MS,
  MARK_AFTER_FILL_MS,
  barGapMs,
  entranceTimeline,
  hasChartMarks,
  playChartEntrance,
} from "../chartEntrance";

interface Asked {
  el: Element;
  keyframes: Keyframe[];
  options: KeyframeAnimationOptions;
}
let asked: Asked[] = [];
const originalAnimate = Element.prototype.animate;

beforeEach(() => {
  asked = [];
  Element.prototype.animate = function (
    this: Element,
    keyframes: Keyframe[],
    options: KeyframeAnimationOptions
  ) {
    asked.push({ el: this, keyframes, options });
    return {} as Animation;
  } as typeof Element.prototype.animate;
});

afterEach(() => {
  Element.prototype.animate = originalAnimate;
  document.body.innerHTML = "";
});

function mount(html: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = html;
  document.body.appendChild(root);
  return root;
}

const of = (el: Element | null) => asked.filter((a) => a.el === el);
const delayOf = (el: Element | null) => of(el)[0]?.options.delay;

describe("the timeline", () => {
  it("spaces a few bars a gap apart and caps the spread of many", () => {
    expect(barGapMs(1)).toBe(0);
    expect(barGapMs(5)).toBe(BAR_GAP_MS);
    // Six weeks of days: the last bar starts at the cap, not 2.5 s in.
    expect(barGapMs(42) * 41).toBeCloseTo(BAR_SPREAD_MS);
  });

  it("draws the lines once the last bar is halfway up", () => {
    const t = entranceTimeline({ bars: 5, delay: 300 });
    expect(t.bar(0)).toBe(300);
    expect(t.bar(4)).toBe(300 + 4 * BAR_GAP_MS);
    expect(t.line).toBe(t.bar(4) + BAR_MS / 2);
    expect(entranceTimeline({ delay: 120 }).line).toBe(120);
  });

  it("lands a horizontal bar's mark as the bar settles", () => {
    const t = entranceTimeline({ delay: 150 });
    expect(t.fill(0)).toBe(150);
    expect(t.fill(1)).toBe(150 + FILL_GAP_MS);
    expect(t.marker(1)).toBe(t.fill(1) + MARK_AFTER_FILL_MS);
  });
});

describe("playChartEntrance", () => {
  it("raises each column from its baseline, the halves of a stack together", () => {
    const root = mount(`
      <svg>
        <g data-chart-bar data-chart-i="0"><rect height="10"/><rect height="5"/></g>
        <g data-chart-bar data-chart-i="1"><rect height="12"/></g>
        <rect data-chart-fade height="20"/>
      </svg>`);
    const [first, second] = root.querySelectorAll("[data-chart-bar]");
    playChartEntrance(root, 300);

    expect(of(first)[0].keyframes).toEqual([
      { transform: "scaleY(0)" },
      { transform: "scaleY(1)" },
    ]);
    expect(of(first)[0].options).toMatchObject({
      duration: BAR_MS,
      delay: 300,
      easing: ENTRANCE_EASE,
      fill: "backwards",
    });
    expect(delayOf(second)).toBe(300 + BAR_GAP_MS);
    expect((first as SVGElement).style.transformOrigin).toBe("50% 100%");
    // The plan's outline fades in once the bars have risen.
    const fade = root.querySelector("[data-chart-fade]");
    expect(of(fade)[0].keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    expect(delayOf(fade)).toBe(300 + BAR_GAP_MS + BAR_MS / 2);
  });

  it("stacks Recharts' series by column, and grows a bar below zero down", () => {
    const root = mount(`
      <svg>
        <g class="recharts-bar-rectangles">
          <g class="recharts-bar-rectangle"><path class="recharts-rectangle" height="30"/></g>
          <g class="recharts-bar-rectangle"><path class="recharts-rectangle" height="-12"/></g>
        </g>
        <g class="recharts-bar-rectangles">
          <g class="recharts-bar-rectangle"><path class="recharts-rectangle" height="8"/></g>
        </g>
      </svg>`);
    const bars = root.querySelectorAll(".recharts-bar-rectangle");
    playChartEntrance(root);
    expect(delayOf(bars[0])).toBe(0);
    expect(delayOf(bars[1])).toBe(BAR_GAP_MS);
    // The second series' first bar rises with the first column.
    expect(delayOf(bars[2])).toBe(0);
    expect((bars[0] as SVGElement).style.transformOrigin).toBe("50% 100%");
    expect((bars[1] as SVGElement).style.transformOrigin).toBe("50% 0%");
  });

  it("draws a solid line by its length after the bars, and fades a dashed one", () => {
    const root = mount(`
      <svg>
        <g data-chart-bar data-chart-i="0"><rect height="4"/></g>
        <path class="recharts-line-curve" d="M0 0 L100 0"/>
        <path class="recharts-line-curve" stroke-dasharray="4 3" d="M0 0 L100 0"/>
        <path class="recharts-area-area" d="M0 0 L100 0 Z"/>
        <g class="recharts-line-dots"></g>
      </svg>`);
    const [solid, dashed] = root.querySelectorAll(".recharts-line-curve");
    Object.assign(solid, { getTotalLength: () => 120 });
    Object.assign(dashed, { getTotalLength: () => 120 });
    playChartEntrance(root);

    const line = BAR_MS / 2;
    expect(of(solid)[0].keyframes).toEqual([
      { strokeDasharray: "120 120", strokeDashoffset: "120" },
      { strokeDasharray: "120 120", strokeDashoffset: "0" },
    ]);
    expect(of(solid)[0].options).toMatchObject({
      delay: line,
      duration: LINE_MS,
    });
    expect(of(dashed)[0].keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    expect(delayOf(root.querySelector(".recharts-area-area"))).toBe(line);
    // The dots land as the line reaches its end.
    expect(delayOf(root.querySelector(".recharts-line-dots"))).toBeGreaterThan(
      line
    );
  });

  it("fills horizontal bars from their start and lands each mark after its bar", () => {
    const root = mount(`
      <ul>
        <li><div data-chart-fill></div><div data-chart-marker></div></li>
        <li><div data-chart-fill></div><div data-chart-marker></div></li>
      </ul>`);
    const fills = root.querySelectorAll("[data-chart-fill]");
    const marks = root.querySelectorAll("[data-chart-marker]");
    playChartEntrance(root, 150);
    expect(of(fills[1])[0].keyframes).toEqual([
      { transform: "scaleX(0)" },
      { transform: "scaleX(1)" },
    ]);
    expect((fills[0] as HTMLElement).style.transformOrigin).toBe("0% 50%");
    expect(delayOf(fills[1])).toBe(150 + FILL_GAP_MS);
    expect(delayOf(marks[1])).toBe(150 + FILL_GAP_MS + MARK_AFTER_FILL_MS);
  });

  it("moves only transform, opacity and a stroke's dashes", () => {
    const root = mount(`
      <svg>
        <g data-chart-bar><rect height="4"/></g>
        <polyline data-chart-line points="0,0 10,10"/>
        <g class="recharts-pie-sector"></g>
        <rect data-chart-fade/>
      </svg>
      <div data-chart-fill></div><div data-chart-marker></div>`);
    Object.assign(root.querySelector("polyline")!, { getTotalLength: () => 9 });
    playChartEntrance(root);
    const moved = new Set(
      asked.flatMap((a) => a.keyframes.flatMap((k) => Object.keys(k)))
    );
    expect([...moved].sort()).toEqual(
      ["opacity", "strokeDasharray", "strokeDashoffset", "transform"].sort()
    );
  });

  it("asks nothing of a browser without the Web Animations API", () => {
    Element.prototype.animate =
      undefined as unknown as typeof Element.prototype.animate;
    const root = mount(`<svg><g data-chart-bar><rect height="4"/></g></svg>`);
    expect(playChartEntrance(root)).toEqual([]);
  });

  it("knows whether a chart has drawn anything yet", () => {
    expect(hasChartMarks(mount(`<div class="recharts-wrapper"></div>`))).toBe(
      false
    );
    expect(
      hasChartMarks(mount(`<svg><path class="recharts-area-curve"/></svg>`))
    ).toBe(true);
  });
});
