/**
 * HeartRateZonesSection — the max-HR capture, now that something renders it.
 *
 * This component shipped built, tested by nothing, and reached by nothing
 * (#1921). That mattered more than a usual orphan: it is the ONLY writer of
 * `profile.maxHeartRate`, and three surfaces read that field —
 * `DayActionSheet`, `ProgrammeRunSection` and `useHeartRate`. Unrendered, the
 * field could never be set, so all three fell back to the Tanaka age estimate
 * for every user, permanently, with nothing anywhere reporting a problem.
 *
 * So the assertions here are about the WRITE actually happening and being
 * correct, not about markup: an override that silently failed to persist
 * would restore the original bug exactly, and would look identical on screen.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const mockHeartRate = {
  maxHr: 190,
  maxHrSource: "estimate" as "estimate" | "measured" | "unknown",
  zones: [] as unknown[],
};
vi.mock("@/hooks/useHeartRate", () => ({
  useHeartRate: () => mockHeartRate,
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

import HeartRateZonesSection from "../HeartRateZonesSection";

function renderSection(updateProfile = vi.fn().mockResolvedValue(undefined)) {
  render(<HeartRateZonesSection updateProfile={updateProfile} />);
  return updateProfile;
}

/**
 * Open the inline editor and type a value.
 *
 * `getByRole("textbox")`, not `spinbutton`: the field is `type="text"` with
 * `inputMode="numeric"` — the iOS-friendly shape that gets the numeric keypad
 * without the desktop spinner arrows or `type="number"`'s scroll-to-change
 * hazard. Worth stating, because the obvious query is the wrong one here.
 */
function typeMaxHr(v: string) {
  fireEvent.click(screen.getByRole("button", { name: /set|edit|override/i }));
  const input = screen.getByRole("textbox");
  fireEvent.change(input, { target: { value: v } });
  return input;
}

beforeEach(() => {
  mockHeartRate.maxHr = 190;
  mockHeartRate.maxHrSource = "estimate";
});

describe("HeartRateZonesSection", () => {
  it("renders, and says the max is an estimate until one is measured", () => {
    // The estimated/measured distinction is the whole reason the override
    // exists — a user with no way to tell which they are looking at has no
    // reason to set it.
    renderSection();
    expect(screen.getByText(/190/)).toBeInTheDocument();
    expect(screen.getByText(/an estimate from your age/i)).toBeInTheDocument();
  });

  it("suggests the estimate it shows, not a number of its own", () => {
    // A fixed "188" sat under "Max heart rate 207 bpm" (owner, 23 Nov 2026).
    mockHeartRate.maxHr = 183;
    renderSection();
    expect(screen.getByText("183")).toBeInTheDocument();
    const input = typeMaxHr("");
    expect(input).toHaveAttribute("placeholder", "183");
  });

  it("suggests no number when the max is unknown", () => {
    mockHeartRate.maxHr = 0;
    mockHeartRate.maxHrSource = "unknown";
    renderSection();
    fireEvent.click(screen.getByRole("button", { name: /set max hr/i }));
    expect(screen.getByRole("textbox")).not.toHaveAttribute("placeholder");
  });

  it("labels a measured max as measured", () => {
    mockHeartRate.maxHrSource = "measured";
    mockHeartRate.maxHr = 186;
    renderSection();
    expect(screen.getByText(/your measured max/i)).toBeInTheDocument();
    expect(screen.queryByText(/estimated from your age/i)).toBeNull();
  });

  it("PERSISTS the override — the write nothing could reach before", async () => {
    const updateProfile = renderSection();
    typeMaxHr("186");
    fireEvent.click(screen.getByRole("button", { name: /save/i }));

    await waitFor(() =>
      expect(updateProfile).toHaveBeenCalledWith(
        { maxHeartRate: 186 },
        expect.objectContaining({ throwOnError: true })
      )
    );
  });

  it("refuses a physiologically impossible value without writing", async () => {
    // 100–240 bpm. A bad value reaching the profile would poison every zone
    // calculation downstream, and the three readers have no validation of
    // their own.
    const updateProfile = renderSection();
    typeMaxHr("42");
    fireEvent.click(screen.getByRole("button", { name: /save/i }));

    expect(await screen.findByText(/between 100 and 240/i)).toBeInTheDocument();
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it("says that some medicines lower heart rate (F1)", () => {
    renderSection();
    expect(
      screen.getByText(/^Some medicines, such as beta blockers, lower/)
    ).toBeInTheDocument();
  });

  it("says where the zones come from, and promises no live heart rate", () => {
    /* It said "Live heart rate streams in the app during runs (Apple
       Watch / HealthKit)", and no heart-rate source exists on any
       platform (heartRateSource.ts). */
    /* The line under the max says it, once, and the rest of it runs the
       width of the card under the row. A footer under the zones,
       "Zones come from your age, or from the max heart rate you enter.",
       said the same thing again and went. */
    renderSection();
    expect(screen.getByText("An estimate from your age")).toBeInTheDocument();
    expect(
      screen.getByText(
        "The ranges on your runs use it. With a measured max, a run can also tell you when an easy run is too hard."
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/^Zones come from/)).toBeNull();
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/live heart rate|streams|apple watch|healthkit/i);
  });

  /* Heart-rate zones are running physiology on the run plan page, so its
     buttons take the run coral, as "Save fitness" above them does. They
     were the purple brand button, "Set max HR" at the 36px small size. */
  /* "Set" beside the estimated max was bare ghost text at 36px, which
     read as a label. It is a real button at the 44px size. */
  it("offers Set as a secondary button at full size", () => {
    renderSection();
    const set = screen.getByRole("button", { name: "Set" });
    expect(set.className).toContain("min-h-[44px]");
    expect(set.className).toContain("bg-[var(--quiet-fill)]");
  });

  it("draws Set max HR and its Save in the run coral at full size", () => {
    mockHeartRate.maxHr = 0;
    renderSection();
    const set = screen.getByRole("button", { name: "Set max HR" });
    expect(set.className).toContain("bg-running-fill");
    expect(set.className).toContain("min-h-[44px]");
    fireEvent.click(set);
    const save = screen.getByRole("button", { name: "Save max HR" });
    expect(save.className).toContain("bg-running-fill");
  });

  it("surfaces a failed save instead of pretending it worked", async () => {
    // `throwOnError: true` is passed precisely so this branch exists; a
    // silent failure here is the original bug wearing a different hat.
    const updateProfile = vi.fn().mockRejectedValue(new Error("offline"));
    renderSection(updateProfile);
    typeMaxHr("186");
    fireEvent.click(screen.getByRole("button", { name: /save/i }));

    expect(await screen.findByText(/couldn’t save/i)).toBeInTheDocument();
  });
});
