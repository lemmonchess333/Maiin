import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

const h = vi.hoisted(() => ({
  profile: null as { preferredDistanceUnit?: unknown } | null,
}));
vi.mock("@/lib/auth", () => ({
  useProfileSelector: (
    sel: (p: { preferredDistanceUnit?: unknown } | null) => unknown
  ) => sel(h.profile),
}));

import { DistanceUnitProvider, useDistanceUnit } from "../useDistanceUnit";

function Unit() {
  return <span>{useDistanceUnit()}</span>;
}

afterEach(() => {
  cleanup();
  h.profile = null;
});

describe("useDistanceUnit", () => {
  it("defaults to km outside DistanceUnitProvider", () => {
    render(<Unit />);
    expect(screen.getByText("km")).toBeInTheDocument();
  });

  it("reads preferredDistanceUnit via useProfileSelector inside DistanceUnitProvider", () => {
    h.profile = { preferredDistanceUnit: "mi" };
    const { unmount } = render(
      <DistanceUnitProvider>
        <Unit />
      </DistanceUnitProvider>
    );
    expect(screen.getByText("mi")).toBeInTheDocument();
    unmount();

    h.profile = { preferredDistanceUnit: undefined };
    render(
      <DistanceUnitProvider>
        <Unit />
      </DistanceUnitProvider>
    );
    expect(screen.getByText("km")).toBeInTheDocument();
  });
});
