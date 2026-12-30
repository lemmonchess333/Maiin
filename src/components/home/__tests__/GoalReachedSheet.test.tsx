/**
 * GoalReachedSheet contract tests.
 *
 * The prompt half of the goal-crossed fix (probe sweep 2026-08-05): a cutter
 * who arrives is ASKED about maintenance — never silently flipped, never
 * silently kept cutting. "Switch to maintenance" must write exactly what the
 * Settings surface would (shared buildGoalWeightPersistPayload recipe) plus
 * the same programState.goal mirror; "Keep my current plan" must write
 * NOTHING and still resolve the ask.
 *
 * ADR-0009: bare vi.mock("firebase/firestore") + seedFirestore for the
 * programState mirror's read-then-merge.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() },
}));

import {
  seedFirestore,
  resetFirestore,
  writeLog,
} from "@/test/firestoreHarness";
import { toast } from "sonner";
import { groupText } from "@/test/localeGrouping";
import GoalReachedSheet from "../GoalReachedSheet";
import type { UserProfile, UpdateProfileResult } from "@/lib/auth";

const UID = "u1";
const PROGRAM = `users/${UID}/programState/current`;

function cutterProfile(): UserProfile {
  return {
    uid: UID,
    weightKg: 76.5,
    heightCm: 180,
    age: 30,
    activityLevel: "moderate",
    sex: "male",
    goalWeightKg: 78,
    weeklyRateKg: -0.5,
    program: { goal: "cut", currentPhase: "build" },
  } as unknown as UserProfile;
}

function setup(
  programGoal: string | null = "cut",
  profile: UserProfile = cutterProfile()
) {
  resetFirestore();
  if (programGoal !== null) {
    seedFirestore({ [PROGRAM]: { goal: programGoal } });
  }
  const updateProfile = vi.fn(
    async (_patch: Partial<UserProfile>) =>
      ({ ok: true }) as UpdateProfileResult
  );
  const onResolved = vi.fn();
  render(
    <GoalReachedSheet
      open={true}
      offer={{ storedDirection: "lose", goalWeightKg: 78, currentKg: 76.5 }}
      profile={profile}
      uid={UID}
      updateProfile={updateProfile}
      onResolved={onResolved}
    />
  );
  return { updateProfile, onResolved };
}

describe("GoalReachedSheet", () => {
  beforeEach(() => resetFirestore());

  it("switch-to-maintenance moves a learned target to maintenance in the same write", async () => {
    // Learned maintenance 2500 with the cut's -550 applied: Home and Food
    // show 1950, and maintenance is 2500 the moment the toast says so.
    const appliedAt = "2026-05-18T12:00:00.000Z";
    const { updateProfile, onResolved } = setup("cut", {
      ...cutterProfile(),
      adaptiveCapState: { lastApplied: 1950, lastAppliedAt: appliedAt },
    } as UserProfile);
    fireEvent.click(
      screen.getByRole("button", { name: /Switch to maintenance/i })
    );
    await waitFor(() => expect(onResolved).toHaveBeenCalled());
    expect(updateProfile).toHaveBeenCalledTimes(1);
    const patch = updateProfile.mock.calls[0][0] as Record<string, unknown>;
    expect(patch.adaptiveCapState).toEqual({
      lastApplied: 2500,
      lastAppliedAt: appliedAt,
    });
  });

  it("asks nobody to keep losing where no lower goal could be set", () => {
    // 53.6 kg at 170 cm is a BMI of 18.5, so 54 kg is about the lowest goal.
    resetFirestore();
    const sheet = (goalWeightKg: number) => (
      <GoalReachedSheet
        open={true}
        offer={{ storedDirection: "lose", goalWeightKg, currentKg: 54.5 }}
        profile={{ ...cutterProfile(), heightCm: 170 }}
        uid={UID}
        updateProfile={vi.fn()}
        onResolved={vi.fn()}
      />
    );
    const { rerender } = render(sheet(54));
    expect(screen.queryByText(/Keep pushing/)).toBeNull();
    expect(
      screen.getByText(
        "You set 54 kg and you’re there. Maintenance calories hold you steady."
      )
    ).toBeTruthy();
    rerender(sheet(58));
    expect(screen.getByText(/Keep pushing down/)).toBeTruthy();
  });

  it("switch-to-maintenance writes the shared recipe and mirrors programState", async () => {
    const { updateProfile, onResolved } = setup("cut");
    fireEvent.click(
      screen.getByRole("button", { name: /Switch to maintenance/i })
    );
    await waitFor(() => expect(onResolved).toHaveBeenCalled());

    expect(updateProfile).toHaveBeenCalledTimes(1);
    const patch = updateProfile.mock.calls[0][0] as Record<string, unknown>;
    // Maintain AT today's weight: goal re-anchored so the reactive Settings
    // surface cannot resolve "gain" against the old 78 and silently undo
    // this choice on its next visit.
    expect(patch.goalWeightKg).toBe(76.5);
    expect(patch.weeklyRateKg).toBe(0);
    // The phase is carried, not re-seeded.
    expect(patch.program).toEqual({ goal: "recomp", currentPhase: "build" });
    // The stored targets come with it — this is the Settings recipe, not
    // a partial write that leaves them pointing at the old deficit.
    expect(typeof patch.targetCalories).toBe("number");
    expect(typeof patch.targetProtein).toBe("number");

    // programState.goal mirror — same read-then-merge as SettingsNutrition.
    await waitFor(() => {
      const mirror = writeLog().find(
        (w) => w.path === PROGRAM && w.op.startsWith("set")
      );
      expect(mirror).toBeTruthy();
      expect((mirror!.data as { goal: string }).goal).toBe("recomp");
    });
  });

  it("says a target they typed stays, which the switch does not touch", async () => {
    const own = { ...cutterProfile(), customCalorieTarget: 1900 };
    const { updateProfile, onResolved } = setup("cut", own);
    vi.mocked(toast.success).mockClear();
    fireEvent.click(
      screen.getByRole("button", { name: /Switch to maintenance/i })
    );
    await waitFor(() => expect(onResolved).toHaveBeenCalled());
    expect(updateProfile.mock.calls[0][0]).toMatchObject({
      targetCalories: 1900,
      weeklyRateKg: 0,
    });
    expect(vi.mocked(toast.success).mock.calls).toEqual([
      [
        `Your plan is at maintenance. The ${groupText(1900)} kcal target you set stays until you change it in Settings.`,
        expect.objectContaining({ duration: 6000 }),
      ],
    ]);
  });

  it("keep-my-current-plan writes nothing and still resolves the ask", async () => {
    const { updateProfile, onResolved } = setup("cut");
    fireEvent.click(
      screen.getByRole("button", { name: /Keep my current plan/i })
    );
    await waitFor(() => expect(onResolved).toHaveBeenCalled());
    expect(updateProfile).not.toHaveBeenCalled();
    expect(
      writeLog().filter((w) => w.path === PROGRAM && w.op.startsWith("set"))
    ).toEqual([]);
  });

  it("skips the programState mirror when the stored goal already matches", async () => {
    const { onResolved } = setup("recomp");
    fireEvent.click(
      screen.getByRole("button", { name: /Switch to maintenance/i })
    );
    await waitFor(() => expect(onResolved).toHaveBeenCalled());
    expect(
      writeLog().filter((w) => w.path === PROGRAM && w.op.startsWith("set"))
    ).toEqual([]);
  });
  /* updateProfile is asked with throwOnError, which silences auth's own
     toast, and the sheet's only catch logged. A failed switch reset the
     row and said nothing: the person's macros were unchanged and they
     were not told. */
  it("a failed switch says so, keeps the sheet open and resolves nothing", async () => {
    const { updateProfile, onResolved } = setup("cut");
    updateProfile.mockRejectedValueOnce(new Error("permission-denied"));
    vi.mocked(toast.error).mockClear();
    fireEvent.click(
      screen.getByRole("button", { name: /Switch to maintenance/i })
    );
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Couldn’t switch to maintenance. Try again.",
        expect.anything()
      )
    );
    expect(onResolved).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalledWith(
      "Maintenance calories set.",
      expect.anything()
    );
    expect(
      screen.getByRole("button", { name: /Switch to maintenance/i })
    ).toBeEnabled();
  });
});
