import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { LineBar, WordBar } from "../LoadingSkeleton";

/**
 * A placeholder line's bar is sized in rem, so at 2× text it is twice as
 * wide. In a row beside something else its line would not shrink under
 * the bar's width, and the weekly challenge's loading card ran 80 px off
 * a 320 px screen (the large-text capture spec found it only on a run
 * that caught Social mid-load). The line may be narrower than its bar,
 * and the bar is never wider than its line. jsdom lays nothing out, so
 * this holds the two classes that make it so; the capture spec measures.
 */
describe("LineBar gives way", () => {
  it("lets its line shrink in a row, as a paragraph or a span", () => {
    for (const as of ["p", "span"] as const) {
      const { container, unmount } = render(
        <div className="flex">
          <LineBar as={as} text="text-sm" className="w-44" />
        </div>
      );
      const line = container.querySelector(as) as HTMLElement;
      expect(line.classList.contains("min-w-0")).toBe(true);
      expect(line.classList.contains("text-sm")).toBe(true);
      unmount();
    }
  });

  it("keeps its bar inside the line", () => {
    const { container } = render(<WordBar className="w-44" />);
    const bar = container.firstElementChild as HTMLElement;
    expect(bar.classList.contains("max-w-full")).toBe(true);
    expect(bar.classList.contains("w-44")).toBe(true);
  });
});
