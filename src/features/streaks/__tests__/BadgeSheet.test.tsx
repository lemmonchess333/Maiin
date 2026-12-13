import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BADGE_DEFINITIONS, type EarnedBadge } from "../badges";
import BadgeSheet from "../BadgeSheet";

vi.mock("@/hooks/useLiftUnit", () => ({ useLiftUnit: () => "kg" }));

const stageSpy = vi.fn();
vi.mock("../InteractiveMedalStage", () => ({
  default: (props: {
    enabled: boolean;
    spec: { shape: string; tier: string; title: string };
    children: React.ReactNode;
  }) => {
    stageSpy(props);
    return (
      <div
        data-testid="interactive-medal-stage"
        data-shape={props.spec.shape}
        data-tier={props.spec.tier}
        data-enabled={String(props.enabled)}
      >
        {props.children}
      </div>
    );
  },
}));

afterEach(() => {
  cleanup();
  stageSpy.mockClear();
});

const SAMPLE_BADGE: EarnedBadge = {
  ...BADGE_DEFINITIONS.find((b) => b.id === "week_warrior")!,
  earnedAt: "2026-10-12T08:00:00Z",
};

describe("BadgeSheet", () => {
  it("renders nothing when badge is null", () => {
    render(<BadgeSheet badge={null} onClose={vi.fn()} />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("mounts the 3D hex InteractiveMedalStage with tier, description, and earned date", async () => {
    render(<BadgeSheet badge={SAMPLE_BADGE} onClose={vi.fn()} />);
    const dialog = await screen.findByRole("dialog");
    const stage = within(dialog).getByTestId("interactive-medal-stage");
    expect(stage).toHaveAttribute("data-shape", "hex");
    expect(stage).toHaveAttribute("data-tier", SAMPLE_BADGE.tier);
    expect(stage).toHaveAttribute("data-enabled", "true");
    expect(within(dialog).getByText(SAMPLE_BADGE.name)).toBeInTheDocument();
    // Once: the date line used to read "Earned Earned 12 Oct 2026".
    expect(
      within(dialog).getByText(/^Earned \d{1,2} \w{3} \d{4}$/)
    ).toBeInTheDocument();
    expect(within(dialog).queryByText(/Earned Earned/)).toBeNull();
  });
});
