import { afterEach, describe, expect, it, vi } from "vitest";
import { drawPostSheet, POST_WIDTH } from "../postSheet";

/** A canvas that writes down each word drawn, its colour and its middle. */
function writtenCanvas(can = ["rect", "roundRect"]) {
  const said: { text: string; ink: unknown; x: number }[] = [];
  let left = 0;
  const ctx: Record<string, unknown> = {
    setTransform: (...m: number[]) => (left = m[4]),
    createLinearGradient: () => ({ addColorStop: vi.fn() }),
    fillText: (text: string, x: number) =>
      said.push({ text, ink: ctx.fillStyle, x: left + x * 2 }),
  };
  for (const name of ["fillRect", "beginPath", "fill", "stroke", ...can])
    ctx[name] = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    ctx as never
  );
  return said;
}

afterEach(() => vi.restoreAllMocks());

const INK = { edge: "#FFFFFF", best: "#FFC44D" };
const POSTS = [
  { distM: 1_000, text: "1", best: false, rests: true },
  { distM: 2_000, text: "2", best: true, rests: true },
];

describe("the posts' pictures", () => {
  it("are side by side, each number in the middle of its own", async () => {
    const said = writtenCanvas();
    const sheet = await drawPostSheet(POSTS, INK, 2);
    expect(sheet!.width).toBe(2 * 2 * POST_WIDTH);
    expect(said).toEqual([
      { text: "1", ink: INK.edge, x: POST_WIDTH },
      { text: "2", ink: INK.best, x: 3 * POST_WIDTH },
    ]);
  });

  it("are drawn square on a phone whose canvas has no round corners", async () => {
    const said = writtenCanvas(["rect"]);
    await drawPostSheet(POSTS, INK, 2);
    expect(said.map(({ text }) => text)).toEqual(["1", "2"]);
  });

  it("are none where there is no canvas to draw on", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    expect(await drawPostSheet(POSTS, INK, 2)).toBeNull();
  });
});
