/**
 * Settings pills cohesion (Set-cohesion PR series). Pins that the Profile
 * sex picker renders through the shared SegmentedControl primitive
 * (radiogroup a11y) — NOT the old bespoke purple-outline pill buttons — and
 * that selecting an option writes the right profile field. The year of
 * birth that replaced the age range (App1, Q57) is pinned below it.
 *
 * These are render-level (jsdom) so they verify the migration without the
 * Firebase emulator.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  act,
  waitFor,
} from "@testing-library/react";
import { afterEach } from "vitest";
import { useState } from "react";
import ProfileInfoSection from "../ProfileInfoSection";
import type {
  UserProfile,
  UpdateProfileOptions,
  UpdateProfileResult,
} from "@/lib/auth";
import * as profanityFilter from "@/lib/profanityFilter";
import { OBJECTIONABLE_NAME_MESSAGE } from "@/lib/profanityFilter";
import * as wordFilter from "@/lib/wordFilter";
import { toast } from "@/lib/toast";
import { DISPLAY_NAME_LENGTH_MESSAGE } from "@/lib/displayName";
import { localDateString } from "@/lib/dateHelpers";
import {
  buildGoalWeightPersistPayload,
  buildMaintenancePayload,
} from "@/lib/goalWeightPlan";
import { mirrorProgramGoal } from "@/lib/resolveProgramGoalMirror";

afterEach(() => cleanup());

const { queueWeightEntry, flushQueuedWeights } = vi.hoisted(() => ({
  queueWeightEntry: vi.fn(),
  flushQueuedWeights: vi.fn(async () => {}),
}));
// The real filter, unless a test holds its load.
vi.mock("@/lib/wordFilter", { spy: true });
vi.mock("@/lib/weightQueue", () => ({ queueWeightEntry, flushQueuedWeights }));
vi.mock("@/lib/resolveProgramGoalMirror", () => ({
  mirrorProgramGoal: vi.fn(async () => {}),
}));
beforeEach(() => {
  queueWeightEntry.mockClear();
  flushQueuedWeights.mockClear();
});

function makeProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    uid: "u-1",
    displayName: "Test",
    email: "t@example.com",
    gender: "male",
    weightKg: 75,
    heightCm: 175,
    ...overrides,
  } as UserProfile;
}

function pendingProfileSave() {
  let resolve!: (result: UpdateProfileResult) => void;
  const promise = new Promise<UpdateProfileResult>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function renderSection(
  profile: UserProfile,
  refreshProfile?: () => Promise<void>
) {
  const updateProfile = vi.fn(
    async (_patch: Partial<UserProfile>, _options?: UpdateProfileOptions) =>
      ({ ok: true }) as UpdateProfileResult
  );
  render(
    <ProfileInfoSection
      profile={profile}
      name={profile.displayName ?? ""}
      setName={vi.fn()}
      updateProfile={updateProfile}
      refreshProfile={refreshProfile}
      inline
    />
  );
  return { updateProfile };
}

describe("ProfileInfoSection — pills use SegmentedControl", () => {
  beforeEach(() => vi.clearAllMocks());

  it("renders the sex for calories as a labelled radiogroup, and no age range", () => {
    renderSection(makeProfile());
    expect(
      screen.getByRole("radiogroup", {
        name: "Sex",
      })
    ).toBeTruthy();
    expect(screen.queryByRole("radiogroup", { name: "Age range" })).toBeNull();
    expect(screen.queryByRole("radiogroup", { name: "Gender" })).toBeNull();
  });

  it("shows the sex the calorie maths reads", () => {
    renderSection(makeProfile({ sex: "female", gender: "male" }));
    const group = screen.getByRole("radiogroup", {
      name: "Sex",
    });
    const female = screen.getByRole("radio", { name: "Female" });
    expect(female.getAttribute("aria-checked")).toBe("true");
    // exactly one selected
    const checked = Array.from(group.querySelectorAll('[role="radio"]')).filter(
      (r) => r.getAttribute("aria-checked") === "true"
    );
    expect(checked).toHaveLength(1);
  });

  /* With no `sex` the maths take the midpoint of the male and female
     figures (owner, 22 November 2026), so the control says Not set. It
     showed an older `gender` here while the maths read male. */
  const NOT_SET_LINE =
    "Not set. Your targets and first weights sit halfway between the two.";
  const checked = (name: string) =>
    screen.getByRole("radio", { name }).getAttribute("aria-checked");

  it("an account with no `sex` shows Not set, whatever its old `gender`", () => {
    for (const gender of ["female", "male", "unspecified"] as const) {
      const { updateProfile } = renderSection(
        makeProfile({ sex: undefined, gender })
      );
      expect(checked("Male")).toBe("false");
      expect(checked("Female")).toBe("false");
      expect(checked("Not set")).toBe("true");
      expect(screen.getByText(NOT_SET_LINE)).toBeInTheDocument();
      expect(updateProfile).not.toHaveBeenCalled();
      cleanup();
    }
  });

  /* Not set is a choice, as in Apple Health (owner, 22 November 2026), so
     an answer can be taken back: one write takes `sex` off and puts setup's
     "Prefer not to say" in `gender`. */
  function StatefulSection({ initial }: { initial: UserProfile }) {
    const [profile, setProfile] = useState(initial);
    return (
      <ProfileInfoSection
        profile={profile}
        name={profile.displayName ?? ""}
        setName={vi.fn()}
        updateProfile={async (patch, options) => {
          stateful.calls.push([patch, options]);
          setProfile((prev) => {
            const next = { ...prev, ...patch };
            for (const key of options?.remove ?? []) delete next[key];
            return next;
          });
          return { ok: true } as UpdateProfileResult;
        }}
        inline
      />
    );
  }
  const stateful = {
    calls: [] as [Partial<UserProfile>, UpdateProfileOptions | undefined][],
  };
  beforeEach(() => {
    stateful.calls = [];
  });

  it("choosing Not set takes `sex` off, stores Prefer not to say, and shows the line", async () => {
    render(
      <StatefulSection
        initial={makeProfile({
          sex: "female",
          gender: "female",
          goalWeightKg: undefined,
        })}
      />
    );
    expect(screen.queryByText(NOT_SET_LINE)).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Not set" }));
    await waitFor(() =>
      expect(screen.getByText(NOT_SET_LINE)).toBeInTheDocument()
    );
    expect(stateful.calls).toEqual([
      [{ gender: "unspecified" }, { remove: ["sex"] }],
    ]);
    expect(checked("Not set")).toBe("true");
    expect(checked("Female")).toBe("false");
  });

  it("choosing Not set works the targets out again at the midpoint", async () => {
    const answered = makeProfile({
      sex: "male",
      gender: "male",
      age: 30,
      activityLevel: "moderate",
      goalWeightKg: 75,
      weeklyRateKg: 0,
    });
    render(<StatefulSection initial={answered} />);
    fireEvent.click(screen.getByRole("radio", { name: "Not set" }));
    await waitFor(() => expect(stateful.calls).toHaveLength(1));
    const [patch, options] = stateful.calls[0];
    expect(options).toEqual({ remove: ["sex"] });
    expect(patch).not.toHaveProperty("sex");
    expect(patch.gender).toBe("unspecified");
    const midpoint = buildGoalWeightPersistPayload({
      profile: { ...answered, sex: undefined },
      currentKg: 75,
      targetKg: 75,
      rateKgPerWeek: 0.5,
    }).payload.targetCalories;
    const male = buildGoalWeightPersistPayload({
      profile: answered,
      currentKg: 75,
      targetKg: 75,
      rateKgPerWeek: 0.5,
    }).payload.targetCalories;
    expect(patch.targetCalories).toBe(midpoint);
    expect(patch.targetCalories).toBeLessThan(male);
  });

  it("choosing Not set when none is stored writes nothing", () => {
    const { updateProfile } = renderSection(
      makeProfile({ sex: undefined, gender: "unspecified" })
    );
    fireEvent.click(screen.getByRole("radio", { name: "Not set" }));
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it("an account with a `sex` does not say Not set", () => {
    renderSection(makeProfile({ sex: "female", gender: "unspecified" }));
    expect(screen.queryByText(NOT_SET_LINE)).toBeNull();
    expect(
      screen.getByText(
        "Sets your calories, nutrition goals and first weights. Your runs are the same either way."
      )
    ).toBeInTheDocument();
  });

  it("choosing a sex where none was set writes `sex` and `gender` together", async () => {
    const { updateProfile } = renderSection(
      makeProfile({
        sex: undefined,
        gender: "unspecified",
        goalWeightKg: undefined,
      })
    );
    fireEvent.click(screen.getByRole("radio", { name: "Female" }));
    await waitFor(() =>
      expect(updateProfile).toHaveBeenCalledWith({
        sex: "female",
        gender: "female",
      })
    );
  });

  it("choosing a sex writes `sex` and the targets worked out with it", async () => {
    const { updateProfile } = renderSection(
      makeProfile({
        sex: "male",
        age: 30,
        activityLevel: "moderate",
        goalWeightKg: 70,
        weeklyRateKg: -0.5,
      })
    );
    fireEvent.click(screen.getByRole("radio", { name: "Female" }));
    await waitFor(() => expect(updateProfile).toHaveBeenCalledTimes(1));
    const patch = updateProfile.mock.calls[0][0];
    expect(patch.sex).toBe("female");
    // Setup's answer moves with it, so the two never disagree.
    expect(patch.gender).toBe("female");
    expect(typeof patch.targetCalories).toBe("number");
    expect(patch.goalWeightKg).toBe(70);
  });

  it("the targets follow the sex: a woman's are lower than a man's", async () => {
    const base = {
      age: 30,
      activityLevel: "moderate" as const,
      goalWeightKg: 75,
      weeklyRateKg: 0,
    };
    const asMale = renderSection(makeProfile({ ...base, sex: "female" }));
    fireEvent.click(screen.getByRole("radio", { name: "Male" }));
    await waitFor(() => expect(asMale.updateProfile).toHaveBeenCalled());
    const male = asMale.updateProfile.mock.calls[0][0].targetCalories;
    cleanup();
    const asFemale = renderSection(makeProfile({ ...base, sex: "male" }));
    fireEvent.click(screen.getByRole("radio", { name: "Female" }));
    await waitFor(() => expect(asFemale.updateProfile).toHaveBeenCalled());
    const female = asFemale.updateProfile.mock.calls[0][0].targetCalories;
    expect(female ?? Infinity).toBeLessThan(male ?? 0);
  });

  it("with no goal weight, writes only `sex` and `gender` and leaves the targets", async () => {
    const { updateProfile } = renderSection(
      makeProfile({ sex: "male", goalWeightKg: undefined })
    );
    fireEvent.click(screen.getByRole("radio", { name: "Female" }));
    await waitFor(() =>
      expect(updateProfile).toHaveBeenCalledWith({
        sex: "female",
        gender: "female",
      })
    );
  });

  it("choosing the sex already saved writes nothing", () => {
    const { updateProfile } = renderSection(makeProfile({ sex: "male" }));
    fireEvent.click(screen.getByRole("radio", { name: "Male" }));
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it("handles an unset sex (Not set the one radio checked) without crashing", () => {
    renderSection(makeProfile({ sex: undefined, gender: "unspecified" }));
    const group = screen.getByRole("radiogroup", {
      name: "Sex",
    });
    const on = group.querySelectorAll('[role="radio"][aria-checked="true"]');
    expect(on).toHaveLength(1);
    expect(on[0].textContent).toBe("Not set");
  });
});

/* App1 (grill Q57, Q22; the owner chose a year of birth, 13 November
   2026): the year of birth replaces the age range, which wrote `ageRange`,
   read by nothing. The age the calorie maths and the heart-rate zones use
   is worked out from it, and a new one re-works the stored targets, as the
   sex does. The years come from the clock. */
describe("ProfileInfoSection — year of birth", () => {
  beforeEach(() => vi.clearAllMocks());
  const year = Number(localDateString().slice(0, 4));
  const field = () =>
    screen.getByRole("textbox", { name: "Year of birth" }) as HTMLInputElement;
  function enter(value: string) {
    fireEvent.change(field(), { target: { value } });
    fireEvent.blur(field());
  }

  it("shows the stored year, what it is for, and that it is never shown", () => {
    renderSection(makeProfile({ birthYear: year - 30 }));
    expect(field()).toHaveAttribute("inputmode", "numeric");
    expect(field().value).toBe(String(year - 30));
    expect(
      screen.getByText(/heart-rate zones are worked out from it/)
    ).toHaveTextContent("It’s never shown on your profile.");
  });

  it("an older account shows the field empty, and the age it uses until then", () => {
    const { updateProfile } = renderSection(makeProfile({ age: 30 }));
    expect(field().value).toBe("");
    expect(
      screen.getByText(/heart-rate zones are worked out from it/)
    ).toHaveTextContent("Until you add it, they use an age of 30.");
    fireEvent.blur(field());
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it("names no age from a stored number it does not use as one", () => {
    // The old TDEE field could leave a 2 (owner's recording, 23 Nov 2026).
    renderSection(makeProfile({ age: 2 }));
    const why = screen.getByText(/heart-rate zones are worked out from it/);
    expect(why).toHaveTextContent("It’s never shown on your profile.");
    expect(why).not.toHaveTextContent(/use an age of/);
  });

  it("writes the year and the targets re-worked with the new age", async () => {
    const profile = makeProfile({
      age: 30,
      sex: "male",
      activityLevel: "moderate",
      goalWeightKg: 70,
      weeklyRateKg: -0.5,
    });
    const { updateProfile } = renderSection(profile);
    enter(` ${year - 60} `);
    await waitFor(() => expect(updateProfile).toHaveBeenCalledTimes(1));
    const patch = updateProfile.mock.calls[0][0];
    expect(patch.birthYear).toBe(year - 60);
    // The one stored copy of the age is the year (Q21).
    expect(patch).not.toHaveProperty("age");
    expect(patch).not.toHaveProperty("ageRange");
    const recipe = (p: Partial<UserProfile>) =>
      buildGoalWeightPersistPayload({
        profile: p,
        currentKg: 75,
        targetKg: 70,
        rateKgPerWeek: 0.5,
      }).payload;
    expect(patch).toMatchObject(recipe({ ...profile, birthYear: year - 60 }));
    // Sixty burns less than thirty, so the target is lower.
    expect(patch.targetCalories).toBeLessThan(recipe(profile).targetCalories);
  });

  it("with no goal weight, writes only the year and leaves the targets", async () => {
    const { updateProfile } = renderSection(
      makeProfile({ goalWeightKg: undefined })
    );
    enter(String(year - 40));
    await waitFor(() =>
      expect(updateProfile).toHaveBeenCalledWith({ birthYear: year - 40 })
    );
  });

  it("takes this year less 18, setup's limit", async () => {
    const { updateProfile } = renderSection(
      makeProfile({ goalWeightKg: undefined })
    );
    enter(String(year - 18));
    await waitFor(() =>
      expect(updateProfile).toHaveBeenCalledWith({ birthYear: year - 18 })
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    [
      "under 18",
      String(year - 17),
      "You need to be at least 18 to use Tropos.",
    ],
    ["over 120", String(year - 121), "Check the year you were born."],
    ["in the future", String(year + 1), "Check the year you were born."],
    ["not a year", "19", "Check the year you were born."],
  ])(
    "refuses a year %s, says why and writes nothing",
    async (_case, typed, message) => {
      const { updateProfile } = renderSection(
        makeProfile({ birthYear: year - 30, goalWeightKg: 70 })
      );
      enter(typed);
      expect(await screen.findByRole("alert")).toHaveTextContent(message);
      expect(field()).toHaveAttribute("aria-invalid", "true");
      expect(updateProfile).not.toHaveBeenCalled();
      // The field keeps what was typed, so it can be corrected, and the
      // message goes once it is.
      expect(field().value).toBe(typed);
      fireEvent.change(field(), { target: { value: String(year - 31) } });
      expect(screen.queryByRole("alert")).toBeNull();
    }
  );

  it("writes nothing when the year is left as it was", () => {
    const { updateProfile } = renderSection(
      makeProfile({ birthYear: year - 30 })
    );
    fireEvent.blur(field());
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it("puts the saved year back when the field is cleared", () => {
    const { updateProfile } = renderSection(
      makeProfile({ birthYear: year - 30 })
    );
    enter("");
    expect(updateProfile).not.toHaveBeenCalled();
    expect(field().value).toBe(String(year - 30));
  });

  it("puts the saved year back when the save fails", async () => {
    const { updateProfile } = renderSection(
      makeProfile({ birthYear: year - 30, goalWeightKg: undefined })
    );
    const pending = pendingProfileSave();
    updateProfile.mockReturnValueOnce(pending.promise);
    enter(String(year - 40));
    await act(async () => {
      pending.resolve({ ok: false, error: new Error("offline") });
      await pending.promise;
    });
    expect(field().value).toBe(String(year - 30));
  });
});

describe("ProfileInfoSection — D16 training why", () => {
  beforeEach(() => vi.clearAllMocks());

  it("seeds the Your why field from profile.trainingWhy", () => {
    renderSection(makeProfile({ trainingWhy: "Feel stronger" }));
    const input = screen.getByLabelText("Why you train") as HTMLInputElement;
    expect(input.value).toBe("Feel stronger");
  });

  it("persists a trimmed, capped why on blur", () => {
    const { updateProfile } = renderSection(makeProfile());
    const input = screen.getByLabelText("Why you train");
    fireEvent.change(input, { target: { value: "  More energy  " } });
    fireEvent.blur(input);
    expect(updateProfile).toHaveBeenCalledWith({ trainingWhy: "More energy" });
  });

  it("does not write when the value is unchanged", () => {
    const { updateProfile } = renderSection(
      makeProfile({ trainingWhy: "Longevity" })
    );
    fireEvent.blur(screen.getByLabelText("Why you train"));
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it("clearing the field writes an empty string (removes the why)", () => {
    const { updateProfile } = renderSection(
      makeProfile({ trainingWhy: "Run a race" })
    );
    const input = screen.getByLabelText("Why you train");
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.blur(input);
    expect(updateProfile).toHaveBeenCalledWith({ trainingWhy: "" });
  });

  it.each([true, false])(
    "keeps a newer why draft when the pending save finishes with ok=%s",
    async (ok) => {
      const { updateProfile } = renderSection(
        makeProfile({ trainingWhy: "Feel stronger" })
      );
      const pending = pendingProfileSave();
      updateProfile.mockReturnValueOnce(pending.promise);
      const input = screen.getByLabelText("Why you train");
      fireEvent.change(input, { target: { value: "  More energy  " } });
      fireEvent.blur(input);
      expect(updateProfile).toHaveBeenCalledWith({
        trainingWhy: "More energy",
      });
      fireEvent.change(input, { target: { value: "  Run a marathon  " } });

      await act(async () => {
        pending.resolve(
          ok ? { ok: true } : { ok: false, error: new Error("offline") }
        );
        await pending.promise;
      });
      expect(input).toHaveValue("  Run a marathon  ");

      // The text kept on screen is also what the next blur persists.
      await act(async () => fireEvent.blur(input));
      expect(updateProfile).toHaveBeenLastCalledWith({
        trainingWhy: "Run a marathon",
      });
      expect(input).toHaveValue("Run a marathon");
    }
  );

  it("still restores the saved why when a failed save has no newer edit", async () => {
    const { updateProfile } = renderSection(
      makeProfile({ trainingWhy: "Feel stronger" })
    );
    const pending = pendingProfileSave();
    updateProfile.mockReturnValueOnce(pending.promise);
    const input = screen.getByLabelText("Why you train");
    fireEvent.change(input, { target: { value: "More energy" } });
    fireEvent.blur(input);
    await act(async () => {
      pending.resolve({ ok: false, error: new Error("offline") });
      await pending.promise;
    });
    expect(input).toHaveValue("Feel stronger");
    await act(async () => fireEvent.blur(input));
    expect(updateProfile).toHaveBeenCalledOnce();
  });

  it("persists a return to the original why while another save is pending", async () => {
    const { updateProfile } = renderSection(
      makeProfile({ trainingWhy: "Feel stronger" })
    );
    const first = pendingProfileSave();
    const second = pendingProfileSave();
    updateProfile
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const input = screen.getByLabelText("Why you train");
    fireEvent.change(input, { target: { value: "More energy" } });
    fireEvent.blur(input);
    fireEvent.change(input, { target: { value: "Feel stronger" } });
    fireEvent.blur(input);
    await act(async () => {
      first.resolve({ ok: true });
      await first.promise;
      second.resolve({ ok: true });
      await second.promise;
    });
    expect(updateProfile).toHaveBeenNthCalledWith(2, {
      trainingWhy: "Feel stronger",
    });
    expect(input).toHaveValue("Feel stronger");
  });
});

describe("ProfileInfoSection — cleared-field guards on weight/height blur", () => {
  // A cleared number input blurs as Number("") = 0, and 0 used to be
  // WRITTEN: firestore.rules bounds field names, not values, so the
  // profile carried weightKg: 0 and the nutrition pipeline split —
  // calculateTDEE stored a 0g protein target while getAdjustedTargets
  // silently rebases to 70kg. The blur now rejects out-of-range values
  // and restores the previous one instead of persisting garbage.
  function type(label: RegExp | string, value: string) {
    const input = screen.getByLabelText(label) as HTMLInputElement;
    fireEvent.change(input, { target: { value } });
    fireEvent.blur(input);
    return input;
  }

  it("rejects a cleared (0) weight: no write, value restored", async () => {
    const { updateProfile } = renderSection(makeProfile());
    const input = type(/^weight/i, "0");
    await Promise.resolve();
    expect(updateProfile).not.toHaveBeenCalled();
    expect(queueWeightEntry).not.toHaveBeenCalled();
    expect(input.value).toBe("75"); // profile.weightKg
  });

  it("rejects an implausible weight (>350), restores previous", async () => {
    const { updateProfile } = renderSection(makeProfile());
    const input = type(/^weight/i, "999");
    await Promise.resolve();
    expect(updateProfile).not.toHaveBeenCalled();
    expect(queueWeightEntry).not.toHaveBeenCalled();
    expect(input.value).toBe("75");
  });

  it("logs a plausible changed weight as today's weigh-in", async () => {
    const { updateProfile } = renderSection(makeProfile());
    type(/^weight/i, "82");
    await Promise.resolve();
    // Through the weigh-in queue, which writes the log row and the
    // profile's weight and macros together, as a weigh-in from Home does.
    expect(queueWeightEntry).toHaveBeenCalledWith("u-1", localDateString(), 82);
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it("putting a mistaken weight back saves it: it compares against what was just saved", async () => {
    // The queue writes the profile on the server, not the one this screen
    // holds, which still says 75: putting 82 back to 75 matched it and
    // saved nothing, leaving 82 stored and 75 on screen.
    renderSection(makeProfile());
    type(/^weight/i, "82");
    type(/^weight/i, "75");
    await Promise.resolve();
    expect(queueWeightEntry).toHaveBeenNthCalledWith(
      2,
      "u-1",
      localDateString(),
      75
    );
  });

  it("re-reads the profile once the weight is written", async () => {
    const refreshProfile = vi.fn(async () => {});
    renderSection(makeProfile(), refreshProfile);
    type(/^weight/i, "82");
    await vi.waitFor(() => expect(refreshProfile).toHaveBeenCalledTimes(1));
    expect(flushQueuedWeights).toHaveBeenCalledWith("u-1");
  });

  it("rejects a cleared (0) height: no write, value restored", async () => {
    const { updateProfile } = renderSection(makeProfile());
    const input = type(/height/i, "0");
    await Promise.resolve();
    expect(updateProfile).not.toHaveBeenCalled();
    expect(input.value).toBe("175"); // profile.heightCm
  });

  it("still writes a plausible changed height", async () => {
    const { updateProfile } = renderSection(makeProfile());
    type(/height/i, "180");
    await Promise.resolve();
    expect(updateProfile).toHaveBeenCalledWith({ heightCm: 180 });
  });

  it("recomputes stored calorie and protein targets when height changes on a profile with a goal weight", async () => {
    const initial = makeProfile({
      sex: "male",
      birthYear: 1995,
      activityLevel: "moderate",
      weightKg: 80,
      heightCm: 175,
      goalWeightKg: 75,
      weeklyRateKg: -0.5,
    });
    const { updateProfile } = renderSection(initial);
    type("Height (cm)", "185");
    await Promise.resolve();
    const expected = buildGoalWeightPersistPayload({
      profile: { ...initial, heightCm: 185 },
      currentKg: 80,
      targetKg: 75,
      rateKgPerWeek: 0.5,
    }).payload;
    expect(updateProfile).toHaveBeenCalledWith({
      ...expected,
      heightCm: 185,
    });
  });

  it("keeps a newer centimetre draft when an earlier height save fails", async () => {
    const { updateProfile } = renderSection(makeProfile());
    const pending = pendingProfileSave();
    updateProfile.mockReturnValueOnce(pending.promise);
    const input = type("Height (cm)", "180");
    expect(updateProfile).toHaveBeenCalledWith({ heightCm: 180 });
    fireEvent.change(input, { target: { value: "181" } });
    await act(async () => {
      pending.resolve({ ok: false, error: new Error("offline") });
      await pending.promise;
    });
    expect(input).toHaveValue("181");
    await act(async () => fireEvent.blur(input));
    expect(updateProfile).toHaveBeenLastCalledWith({ heightCm: 181 });
  });

  it("still restores the saved height after failure without a newer edit", async () => {
    const { updateProfile } = renderSection(makeProfile());
    const pending = pendingProfileSave();
    updateProfile.mockReturnValueOnce(pending.promise);
    const input = type("Height (cm)", "180");
    await act(async () => {
      pending.resolve({ ok: false, error: new Error("offline") });
      await pending.promise;
    });
    expect(input).toHaveValue("175");
    await act(async () => fireEvent.blur(input));
    expect(updateProfile).toHaveBeenCalledOnce();
  });

  it("persists a return to the original centimetres while a save is pending", async () => {
    const { updateProfile } = renderSection(makeProfile());
    const first = pendingProfileSave();
    const second = pendingProfileSave();
    updateProfile
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const input = type("Height (cm)", "180");
    fireEvent.change(input, { target: { value: "175" } });
    fireEvent.blur(input);
    await act(async () => {
      first.resolve({ ok: true });
      await first.promise;
      second.resolve({ ok: true });
      await second.promise;
    });
    expect(updateProfile).toHaveBeenNthCalledWith(2, { heightCm: 175 });
    expect(input).toHaveValue("175");
  });

  it("writes nothing when a field is left as it was", async () => {
    const { updateProfile } = renderSection(makeProfile());
    fireEvent.blur(screen.getByLabelText(/^weight/i));
    fireEvent.blur(screen.getByLabelText(/height/i));
    await Promise.resolve();
    expect(updateProfile).not.toHaveBeenCalled();
    expect(queueWeightEntry).not.toHaveBeenCalled();
  });
});

/**
 * Body metrics are stored in kg and cm and shown in the unit chosen under
 * Units & appearance. These fields showed kg and cm whatever was chosen, so
 * someone who weighs themselves in pounds read a number they did not know.
 */
describe("ProfileInfoSection — weight and height in the chosen units", () => {
  it("shows pounds, and saves what is typed in pounds as kg", async () => {
    renderSection(makeProfile({ preferredWeightUnit: "lbs", weightKg: 75 }));
    const input = screen.getByLabelText("Weight (lb)") as HTMLInputElement;
    expect(input.value).toBe("165.3");
    fireEvent.change(input, { target: { value: "160" } });
    fireEvent.blur(input);
    await Promise.resolve();
    expect(queueWeightEntry.mock.calls[0][2]).toBeCloseTo(72.57, 2);
  });

  it.each([
    ["kg", "Weight (kg)", "72,5", 72.5],
    ["lbs", "Weight (lb)", "160,5", 72.8],
  ] as const)(
    "reads a decimal comma typed in %s",
    async (preferredWeightUnit, label, typed, kg) => {
      renderSection(makeProfile({ preferredWeightUnit, weightKg: 75 }));
      const input = screen.getByLabelText(label) as HTMLInputElement;
      // A number box drops the comma on a phone in English: 72,5 became 725.
      expect(input).toHaveAttribute("type", "text");
      fireEvent.change(input, { target: { value: typed } });
      fireEvent.blur(input);
      await Promise.resolve();
      expect(queueWeightEntry.mock.calls[0][2]).toBeCloseTo(kg, 2);
    }
  );

  it("reads a decimal comma in the pounds beside stone, and in centimetres", async () => {
    const { updateProfile } = renderSection(
      makeProfile({ preferredWeightUnit: "st", weightKg: 75 })
    );
    const pounds = screen.getByLabelText("Weight, pounds");
    expect(pounds).toHaveAttribute("type", "text");
    fireEvent.change(pounds, { target: { value: "3,5" } });
    fireEvent.blur(pounds);
    const height = screen.getByLabelText("Height (cm)");
    expect(height).toHaveAttribute("type", "text");
    fireEvent.change(height, { target: { value: "180,5" } });
    fireEvent.blur(height);
    await Promise.resolve();
    // 11 st 3.5 lb.
    expect(queueWeightEntry.mock.calls[0][2]).toBeCloseTo(71.44, 2);
    expect(updateProfile).toHaveBeenCalledWith({ heightCm: 180.5 });
  });

  it("does not write back a rounded conversion when pounds are left alone", async () => {
    // 75 kg shows as 165.3 lb; reading that back would store 74.98 kg.
    const { updateProfile } = renderSection(
      makeProfile({ preferredWeightUnit: "lbs", weightKg: 75 })
    );
    fireEvent.blur(screen.getByLabelText("Weight (lb)"));
    await Promise.resolve();
    expect(updateProfile).not.toHaveBeenCalled();
    expect(queueWeightEntry).not.toHaveBeenCalled();
  });

  it("applies the kg range to a weight typed in pounds", async () => {
    const { updateProfile } = renderSection(
      makeProfile({ preferredWeightUnit: "lbs", weightKg: 75 })
    );
    const input = screen.getByLabelText("Weight (lb)") as HTMLInputElement;
    // 30 lb is 13.6 kg, under the 20 kg floor.
    fireEvent.change(input, { target: { value: "30" } });
    fireEvent.blur(input);
    await Promise.resolve();
    expect(updateProfile).not.toHaveBeenCalled();
    expect(queueWeightEntry).not.toHaveBeenCalled();
    expect(input.value).toBe("165.3");
  });

  it("shows stone and pounds, and saves whole stone with blank pounds as kg", async () => {
    renderSection(makeProfile({ preferredWeightUnit: "st", weightKg: 75 }));
    const stoneInput = screen.getByLabelText(
      "Weight, stone"
    ) as HTMLInputElement;
    const lbInput = screen.getByLabelText("Weight, pounds") as HTMLInputElement;
    expect(stoneInput.value).toBe("11");
    expect(lbInput.value).toBe("11.3");
    fireEvent.change(stoneInput, { target: { value: "12" } });
    fireEvent.change(lbInput, { target: { value: "" } });
    fireEvent.blur(lbInput);
    await Promise.resolve();
    expect(queueWeightEntry.mock.calls[0][2]).toBeCloseTo(168 / 2.20462, 2);
  });

  it("shows feet and inches, and saves them as cm", async () => {
    const { updateProfile } = renderSection(
      makeProfile({ preferredHeightUnit: "ft", heightCm: 175 })
    );
    const feet = screen.getByLabelText("Height, feet") as HTMLInputElement;
    const inches = screen.getByLabelText("Height, inches") as HTMLInputElement;
    expect([feet.value, inches.value]).toEqual(["5", "9"]);

    fireEvent.change(feet, { target: { value: "6" } });
    fireEvent.change(inches, { target: { value: "0" } });
    fireEvent.blur(inches);
    await Promise.resolve();
    expect(updateProfile).toHaveBeenCalledWith({ heightCm: 182.9 });
  });

  it("waits until focus leaves both boxes before saving a height", async () => {
    const { updateProfile } = renderSection(
      makeProfile({ preferredHeightUnit: "ft", heightCm: 175 })
    );
    const feet = screen.getByLabelText("Height, feet");
    const inches = screen.getByLabelText("Height, inches");
    fireEvent.change(feet, { target: { value: "6" } });
    // Tabbing from feet to inches is still editing one height.
    fireEvent.blur(feet, { relatedTarget: inches });
    await Promise.resolve();
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it("refuses inches of 12 or more, and puts the height back", async () => {
    const { updateProfile } = renderSection(
      makeProfile({ preferredHeightUnit: "ft", heightCm: 175 })
    );
    const inches = screen.getByLabelText("Height, inches") as HTMLInputElement;
    fireEvent.change(inches, { target: { value: "14" } });
    fireEvent.blur(inches);
    await Promise.resolve();
    expect(updateProfile).not.toHaveBeenCalled();
    expect(inches.value).toBe("9");
  });

  it("treats feet and inches as one draft while a height save is pending", async () => {
    const { updateProfile } = renderSection(
      makeProfile({ preferredHeightUnit: "ft", heightCm: 175 })
    );
    const pending = pendingProfileSave();
    updateProfile.mockReturnValueOnce(pending.promise);
    const feet = screen.getByLabelText("Height, feet");
    const inches = screen.getByLabelText("Height, inches");
    fireEvent.change(feet, { target: { value: "6" } });
    fireEvent.change(inches, { target: { value: "0" } });
    fireEvent.blur(inches);
    expect(updateProfile).toHaveBeenCalledWith({ heightCm: 182.9 });
    fireEvent.change(inches, { target: { value: "2" } });
    await act(async () => {
      pending.resolve({ ok: false, error: new Error("offline") });
      await pending.promise;
    });
    expect(feet).toHaveValue(6);
    expect(inches).toHaveValue(2);
    await act(async () => fireEvent.blur(inches));
    expect(updateProfile).toHaveBeenLastCalledWith({ heightCm: 188 });
  });

  it("persists a return to the original feet and inches while a save is pending", async () => {
    const { updateProfile } = renderSection(
      makeProfile({ preferredHeightUnit: "ft", heightCm: 175 })
    );
    const first = pendingProfileSave();
    const second = pendingProfileSave();
    updateProfile
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const inches = screen.getByLabelText("Height, inches");
    fireEvent.change(inches, { target: { value: "10" } });
    fireEvent.blur(inches);
    fireEvent.change(inches, { target: { value: "9" } });
    fireEvent.blur(inches);
    await act(async () => {
      first.resolve({ ok: true });
      await first.promise;
      second.resolve({ ok: true });
      await second.promise;
    });
    // Returning to the original display must retain its precise stored cm,
    // rather than writing the rounded feet/inches conversion back.
    expect(updateProfile).toHaveBeenNthCalledWith(2, { heightCm: 175 });
    expect(inches).toHaveValue(9);
  });
});

/* The name is public and this field writes the profile directly, so it
   meets Onboarding's rules here: 2 to 50 characters, and nothing the word
   filter flags (App Review 1.2). The name lives in the page's state, so
   the field is rendered with a real one. */
describe("ProfileInfoSection — the display name", () => {
  const toastError = vi.spyOn(toast, "error");
  beforeEach(() => toastError.mockClear());
  afterEach(() => vi.mocked(wordFilter.loadWordFilter).mockReset());

  /** The word filter not loaded yet, as on the first use after the app
   *  opens; `load` finishes it. */
  function pendingFilter() {
    let load!: () => void;
    const filter = new Promise<typeof profanityFilter>((resolve) => {
      load = () => resolve(profanityFilter);
    });
    vi.mocked(wordFilter.loadWordFilter).mockReturnValue(filter);
    vi.mocked(wordFilter.loadedWordFilter).mockReturnValueOnce(null);
    return { load };
  }

  function NameHarness({
    profile,
    updateProfile,
  }: {
    profile: UserProfile;
    updateProfile: (p: Partial<UserProfile>) => Promise<UpdateProfileResult>;
  }) {
    const [name, setName] = useState(profile.displayName ?? "");
    return (
      <ProfileInfoSection
        profile={profile}
        name={name}
        setName={setName}
        updateProfile={updateProfile}
        inline
      />
    );
  }

  function renderName(profile = makeProfile({ displayName: "Test" })) {
    const updateProfile = vi.fn(
      async (_patch: Partial<UserProfile>) =>
        ({ ok: true }) as UpdateProfileResult
    );
    render(<NameHarness profile={profile} updateProfile={updateProfile} />);
    return { updateProfile, input: screen.getByLabelText("Name") };
  }

  it("saves a clean name, trimmed", async () => {
    const { updateProfile, input } = renderName();
    fireEvent.change(input, { target: { value: "  Sam Kerr  " } });
    fireEvent.blur(input);
    // The word filter loads on the first check.
    await waitFor(() =>
      expect(updateProfile).toHaveBeenCalledWith({ displayName: "Sam Kerr" })
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("refuses a name the word filter flags, says why, and saves nothing", async () => {
    const { updateProfile, input } = renderName();
    fireEvent.change(input, { target: { value: "shit head" } });
    fireEvent.blur(input);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      OBJECTIONABLE_NAME_MESSAGE
    );
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(updateProfile).not.toHaveBeenCalled();
    // The field keeps what was typed, so it can be corrected.
    expect((input as HTMLInputElement).value).toBe("shit head");
  });

  it("refuses a name shorter than two characters", async () => {
    const { updateProfile, input } = renderName();
    fireEvent.change(input, { target: { value: "S" } });
    fireEvent.blur(input);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      DISPLAY_NAME_LENGTH_MESSAGE
    );
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it("drops the message once the name is edited again", async () => {
    const { input } = renderName();
    fireEvent.change(input, { target: { value: "shit head" } });
    fireEvent.blur(input);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    fireEvent.change(input, { target: { value: "Sam" } });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps a newer name draft when the previous save fails", async () => {
    const { updateProfile, input } = renderName();
    const pending = pendingProfileSave();
    updateProfile.mockReturnValueOnce(pending.promise);
    fireEvent.change(input, { target: { value: "Sam Kerr" } });
    fireEvent.blur(input);
    await waitFor(() =>
      expect(updateProfile).toHaveBeenCalledWith({ displayName: "Sam Kerr" })
    );
    fireEvent.change(input, { target: { value: "Alex Smith" } });
    await act(async () => {
      pending.resolve({ ok: false, error: new Error("offline") });
      await pending.promise;
    });
    expect(input).toHaveValue("Alex Smith");
    fireEvent.blur(input);
    await waitFor(() =>
      expect(updateProfile).toHaveBeenLastCalledWith({
        displayName: "Alex Smith",
      })
    );
  });

  it("still restores the saved name after failure without a newer edit", async () => {
    const { updateProfile, input } = renderName();
    const pending = pendingProfileSave();
    updateProfile.mockReturnValueOnce(pending.promise);
    fireEvent.change(input, { target: { value: "Sam Kerr" } });
    fireEvent.blur(input);
    await waitFor(() => expect(updateProfile).toHaveBeenCalledOnce());
    await act(async () => {
      pending.resolve({ ok: false, error: new Error("offline") });
      await pending.promise;
    });
    expect(input).toHaveValue("Test");
    await act(async () => fireEvent.blur(input));
    expect(updateProfile).toHaveBeenCalledOnce();
  });

  it("does not save a draft edited again while the word filter loads", async () => {
    const { updateProfile, input } = renderName();
    fireEvent.change(input, { target: { value: "Sam Kerr" } });
    fireEvent.blur(input);
    fireEvent.change(input, { target: { value: "Alex Smith" } });
    fireEvent.blur(input);
    await waitFor(() =>
      expect(updateProfile).toHaveBeenCalledWith({ displayName: "Alex Smith" })
    );
    expect(updateProfile).toHaveBeenCalledOnce();
    expect(input).toHaveValue("Alex Smith");
  });

  it("persists a return to the original name while another save is pending", async () => {
    const { updateProfile, input } = renderName();
    const first = pendingProfileSave();
    const second = pendingProfileSave();
    updateProfile
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    fireEvent.change(input, { target: { value: "Sam Kerr" } });
    fireEvent.blur(input);
    await waitFor(() => expect(updateProfile).toHaveBeenCalledOnce());
    fireEvent.change(input, { target: { value: "Test" } });
    fireEvent.blur(input);
    await waitFor(() => expect(updateProfile).toHaveBeenCalledTimes(2));
    await act(async () => {
      first.resolve({ ok: true });
      await first.promise;
      second.resolve({ ok: true });
      await second.promise;
    });
    expect(updateProfile).toHaveBeenNthCalledWith(2, { displayName: "Test" });
    expect(input).toHaveValue("Test");
  });

  it("saves a name left a moment before the page closes, the filter still loading", async () => {
    const pending = pendingFilter();
    const updateProfile = vi.fn(async () => ({ ok: true }) as const);
    const { unmount } = render(
      <NameHarness profile={makeProfile()} updateProfile={updateProfile} />
    );
    const input = screen.getByLabelText("Name");
    fireEvent.change(input, { target: { value: "  Sam Kerr " } });
    fireEvent.blur(input);
    unmount();
    await act(async () => pending.load());
    expect(updateProfile).toHaveBeenCalledExactlyOnceWith({
      displayName: "Sam Kerr",
    });
    expect(toastError).not.toHaveBeenCalled();
  });

  it("says a name was refused when the page had already closed", async () => {
    const pending = pendingFilter();
    const updateProfile = vi.fn(async () => ({ ok: true }) as const);
    const { unmount } = render(
      <NameHarness profile={makeProfile()} updateProfile={updateProfile} />
    );
    const input = screen.getByLabelText("Name");
    fireEvent.change(input, { target: { value: "shit head" } });
    fireEvent.blur(input);
    unmount();
    await act(async () => pending.load());
    expect(updateProfile).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledExactlyOnceWith(
      `Your name wasn’t changed. ${OBJECTIONABLE_NAME_MESSAGE}`
    );
  });

  it("says a name was refused when the page closes on the line that said so", async () => {
    const updateProfile = vi.fn(async () => ({ ok: true }) as const);
    const { unmount } = render(
      <NameHarness profile={makeProfile()} updateProfile={updateProfile} />
    );
    const input = screen.getByLabelText("Name");
    fireEvent.change(input, { target: { value: "shit head" } });
    fireEvent.blur(input);
    await screen.findByRole("alert");
    expect(toastError).not.toHaveBeenCalled();
    unmount();
    expect(toastError).toHaveBeenCalledExactlyOnceWith(
      `Your name wasn’t changed. ${OBJECTIONABLE_NAME_MESSAGE}`
    );
  });

  it("says nothing on closing once a refused name has been put right", async () => {
    const updateProfile = vi.fn(async () => ({ ok: true }) as const);
    const { unmount } = render(
      <NameHarness profile={makeProfile()} updateProfile={updateProfile} />
    );
    const input = screen.getByLabelText("Name");
    fireEvent.change(input, { target: { value: "shit head" } });
    fireEvent.blur(input);
    await screen.findByRole("alert");
    fireEvent.change(input, { target: { value: "Sam Kerr" } });
    fireEvent.blur(input);
    await waitFor(() => expect(updateProfile).toHaveBeenCalledOnce());
    unmount();
    expect(toastError).not.toHaveBeenCalled();
  });

  it("starts loading the word filter as the page opens", () => {
    pendingFilter();
    renderName();
    expect(wordFilter.loadWordFilter).toHaveBeenCalledOnce();
  });

  it("does not call the parent name setter after the form unmounts", async () => {
    const pending = pendingProfileSave();
    const updateProfile = vi.fn(() => pending.promise);
    const setName = vi.fn();
    const { unmount } = render(
      <ProfileInfoSection
        profile={makeProfile()}
        name="Sam Kerr"
        setName={setName}
        updateProfile={updateProfile}
        inline
      />
    );
    fireEvent.blur(screen.getByLabelText("Name"));
    await waitFor(() =>
      expect(updateProfile).toHaveBeenCalledWith({ displayName: "Sam Kerr" })
    );
    unmount();
    setName.mockClear();
    await act(async () => {
      pending.resolve({ ok: false, error: new Error("offline") });
      await pending.promise;
    });
    expect(setName).not.toHaveBeenCalled();
  });
});

describe("ProfileInfoSection — a weight past the goal", () => {
  /** Set out to lose to 70 kg, and 1.2 kg past it. */
  const past = makeProfile({
    weightKg: 68.8,
    heightCm: 178,
    birthYear: 1996,
    sex: "male",
    activityLevel: "moderate",
    goalWeightKg: 70,
    weeklyRateKg: -0.5,
    program: { goal: "cut", currentPhase: "base" },
  } as Partial<UserProfile>);
  const field = (name: RegExp | string, value: string) => {
    const input = screen.getByLabelText(name);
    fireEvent.change(input, { target: { value } });
    fireEvent.blur(input);
  };

  it.each<[string, () => void, Partial<UserProfile>]>([
    ["a height", () => field("Height (cm)", "180"), { heightCm: 180 }],
    [
      "a year of birth",
      () => field(/year of birth/i, "1980"),
      { birthYear: 1980 },
    ],
    [
      "a sex",
      () => fireEvent.click(screen.getByRole("radio", { name: "Female" })),
      { sex: "female", gender: "female" },
    ],
  ])(
    "%s corrected gives maintenance, not a surplus",
    async (_n, act, change) => {
      vi.mocked(mirrorProgramGoal).mockClear();
      const { updateProfile } = renderSection(past);
      act();
      await waitFor(() => expect(updateProfile).toHaveBeenCalledTimes(1));
      expect(updateProfile.mock.calls[0][0]).toEqual({
        ...buildMaintenancePayload({ ...past, ...change } as never),
        ...change,
      });
      // The lifting plan's copy of the goal goes with it.
      await waitFor(() =>
        expect(mirrorProgramGoal).toHaveBeenCalledWith("u-1", "recomp")
      );
    }
  );

  it("leaves the lifting plan alone while the plan is still theirs", async () => {
    vi.mocked(mirrorProgramGoal).mockClear();
    const { updateProfile } = renderSection({ ...past, weightKg: 76 });
    field("Height (cm)", "180");
    await waitFor(() => expect(updateProfile).toHaveBeenCalledTimes(1));
    expect(updateProfile.mock.calls[0][0].program?.goal).toBe("cut");
    await Promise.resolve();
    expect(mirrorProgramGoal).not.toHaveBeenCalled();
  });
});
