import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import DotPair from "../DotPair";

afterEach(cleanup);

const dot = (box: HTMLElement) => box.querySelector("[aria-hidden]");

describe("DotPair", () => {
  it("reads as two facts, its dot for the eye only", () => {
    const { container } = render(
      <DotPair first="Bench Press" second="60 kg × 8" />
    );
    expect(dot(container)).toHaveTextContent("·");
    dot(container)!.remove();
    expect(container.textContent).toBe("Bench Press 60 kg × 8");
  });

  it("has no dot with one fact", () => {
    for (const second of [undefined, null, ""]) {
      const { container } = render(
        <DotPair first="Sun 27 Dec" second={second} />
      );
      expect(container.textContent).toBe("Sun 27 Dec");
      cleanup();
    }
  });

  /* The dot ended a line on a small phone: "Sun 27 Dec ·" over "Run when it
     suits you". It hangs left of the second fact, so on a new line it falls
     outside the box, whose left edge clips. */
  it("hangs its dot in the clipped strip before the second fact", () => {
    const { container } = render(<DotPair first="Name" second="Load" />);
    expect(dot(container)).toHaveClass("absolute", "right-full");
    expect((container.firstChild as HTMLElement).className).toMatch(
      /\[clip-path:inset\(-0\.5em_-0\.5em_-0\.5em_0\)\]/
    );
  });
});
