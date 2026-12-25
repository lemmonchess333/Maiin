/** Train's placeholder: the week, then a block as dark and as tall as the
 *  photograph that lands on it, so the page arriving flashes nothing. */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { PageContentSkeleton } from "@/components/LoadingSkeleton";

afterEach(() => cleanup());

const session = (pathname: string) =>
  render(<PageContentSkeleton pathname={pathname} />).container.querySelector(
    '[data-skeleton-for="session"]'
  );

describe("Train's placeholder", () => {
  it("holds the session card's own box", () => {
    for (const path of ["/program", "/program/"])
      expect(session(path)).toHaveClass(
        "photo-hero",
        "photo-hero--card",
        "photo-hero--brief"
      );
  });

  it("is Train's alone: the plan page opens on no photograph", () => {
    expect(session("/program/plan")).toBeNull();
  });
});
