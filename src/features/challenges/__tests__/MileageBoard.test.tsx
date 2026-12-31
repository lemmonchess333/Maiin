import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Timestamp } from "firebase/firestore";
import { ChallengeCard } from "../ChallengeCard";
import type { Challenge, ChallengeParticipant } from "../useChallenges";

const view = vi.hoisted(() => ({ unit: "km", reduce: true }));
vi.mock("firebase/firestore");
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => view.unit,
}));
vi.mock("@/hooks/useReducedMotion", () => ({
  useReducedMotion: () => view.reduce,
}));
vi.mock("../useChallengePercentile", () => ({
  useChallengePercentile: () => null,
}));
vi.mock("@/components/social/BlockAwareAvatar", () => ({
  default: () => null,
}));

afterEach(() => {
  cleanup();
  view.unit = "km";
  view.reduce = true;
});

const challenge: Challenge = {
  id: "monthly-2026-12-01",
  name: "December Mileage",
  metric: "total_km",
  type: "monthly",
  icon: "footprints",
  description: "Every run this month adds up.",
  tiers: { bronze: 10, silver: 25, gold: 50 },
  participantCount: 5,
  startDate: Timestamp.fromDate(new Date("2026-12-01T00:00:00Z")),
  endDate: Timestamp.fromDate(new Date("2027-01-01T00:00:00Z")),
};

function participant(
  currentValue: number,
  tierAchieved: ChallengeParticipant["tierAchieved"],
  uid = "me"
): ChallengeParticipant {
  return {
    uid,
    currentValue,
    tierAchieved,
    joinedAt: challenge.startDate,
    displayName: uid,
  };
}
function board(me?: ChallengeParticipant, rows?: ChallengeParticipant[]) {
  return (
    <MemoryRouter>
      <ChallengeCard
        challenge={challenge}
        joined={!!me}
        selfUid={me?.uid}
        myProgress={me}
        leaderboard={rows}
        onJoin={vi.fn()}
        onLeave={vi.fn()}
      />
    </MemoryRouter>
  );
}

const inspect = () => screen.getByRole("button", { name: /View medals/ });

describe("Monthly mileage board", () => {
  it("opens on the held medal and keeps the board independent of previews", async () => {
    render(board(participant(28.4, "silver")));
    const trigger = inspect();
    expect(trigger).toHaveAccessibleName(/Silver won, 25 km, Dec 2026/);
    expect(screen.getByText("21.6 km to gold")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute(
      "aria-valuetext",
      "28.4 km of 50 km"
    );
    fireEvent.click(trigger);
    const sheet = within(
      await screen.findByRole("dialog", { name: "December Mileage" })
    );
    expect(sheet.getByText("Silver earned")).toBeInTheDocument();
    expect(
      sheet.getByRole("button", { name: "Silver, 25 km, current medal" })
    ).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(sheet.getByRole("button", { name: "Gold, 50 km, locked" }));
    expect(sheet.getByText("Gold medal")).toBeInTheDocument();
    expect(sheet.getByText(/21.6 km to go/)).toBeInTheDocument();
    expect(trigger).toHaveAccessibleName(/Silver won/);
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(sheet.getByRole("button", { name: /Silver, 25 km/ })).toHaveFocus();
    expect(sheet.getByText("Silver earned")).toBeInTheDocument();
    const medal = sheet.getByRole("img", { name: /Silver medal/ });
    fireEvent.touchStart(medal, {
      touches: [{ clientX: 20, clientY: 100 }],
      changedTouches: [{ clientX: 20, clientY: 100 }],
    });
    fireEvent.touchEnd(medal, {
      changedTouches: [{ clientX: 120, clientY: 108 }],
    });
    expect(sheet.getByText("Bronze earned")).toBeInTheDocument();
    expect(
      sheet.getByRole("link", { name: "View run history" })
    ).toHaveAttribute("href", "/history?view=running");
  });

  it("previews bronze before joining and never offers unearned medals as won", async () => {
    render(board());
    expect(inspect()).toHaveAccessibleName(/Bronze preview/);
    expect(
      screen.getByRole("button", { name: "Join challenge" })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "How to earn medals" }));
    const sheet = within(await screen.findByRole("dialog"));
    expect(sheet.getAllByRole("button", { name: /locked/ })).toHaveLength(3);
    expect(sheet.queryByRole("link")).not.toBeInTheDocument();
  });

  it("keeps the last few metres visible and waits for a confirmed award", () => {
    const { rerender } = render(board(participant(9.98, null)));
    expect(screen.getByText("20 m to bronze")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute(
      "aria-valuetext",
      "9.98 km of 50 km"
    );
    rerender(board(participant(10, null)));
    expect(inspect()).toHaveAccessibleName(/Bronze preview/);
    expect(screen.getByText("Awaiting confirmation")).toBeInTheDocument();
    rerender(board(participant(10, "bronze")));
    expect(inspect()).toHaveAccessibleName(/Bronze won/);
  });

  it("keeps short gaps above zero in the reader's unit", () => {
    const { rerender } = render(board(participant(9.999, null)));
    expect(screen.getByText("1 m to bronze")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute(
      "aria-valuetext",
      "9.999 km of 50 km"
    );
    view.unit = "mi";
    rerender(board(participant(9.999, null)));
    expect(screen.getByText("3 ft to bronze")).toBeInTheDocument();
    rerender(board(participant(9.99999, null)));
    expect(screen.getByText("1 ft to bronze")).toBeInTheDocument();
  });

  it("handles a delayed confirmation without replaying the distance", () => {
    view.reduce = false;
    const { rerender } = render(board(participant(25, null)));
    expect(inspect()).toHaveAccessibleName(/Bronze preview/);
    rerender(board(participant(25, "silver")));
    expect(inspect()).toHaveAccessibleName(/Silver won/);
    rerender(board(participant(18, "bronze")));
    expect(inspect()).toHaveAccessibleName(/Bronze won/);
  });

  it("reaches gold in miles and immediately reflects corrections with reduced motion", () => {
    view.unit = "mi";
    const { rerender } = render(board(participant(28.4, "silver")));
    expect(inspect()).toHaveAccessibleName(/Silver won, 15.5 mi/);
    expect(screen.getByText("13.4 mi to gold")).toBeInTheDocument();
    rerender(board(participant(55, "gold")));
    expect(inspect()).toHaveAccessibleName(/Gold won, 31.1 mi/);
    expect(screen.getByText("Set complete")).toBeInTheDocument();
    rerender(board(participant(8, null)));
    expect(inspect()).toHaveAccessibleName(/Bronze preview/);
    expect(screen.getByText("1.2 mi to bronze")).toBeInTheDocument();
  });

  it("uses supplied standings and links without granting a medal based on a rival's distance", () => {
    const me = participant(7, null);
    render(
      board(me, [
        { ...participant(55, "gold", "Rival"), rank: 1 },
        { ...me, rank: 2 },
      ])
    );
    expect(inspect()).toHaveAccessibleName(/Bronze preview/);
    expect(screen.getByRole("link", { name: "Rival" })).toHaveAttribute(
      "href",
      "/user/Rival"
    );
    expect(screen.getByRole("link", { name: "You" })).toHaveAttribute(
      "href",
      "/user/me"
    );
  });
});
