import { describe, it, expect, vi } from "vitest";
import {
  cleanup,
  render,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import RunFitnessSection from "../RunFitnessSection";
import type { UserProfile } from "@/lib/auth";

/* These components read the display unit, which resolves from the auth
   profile — and `useAuth` throws outside an AuthProvider, which none of
   these render inside. Mocking the one-export hook rather than `@/lib/auth`
   keeps the blast radius at one symbol: a bare factory mock of `auth` would
   leave its other exports undefined and fail at some unrelated call site.
   Metric is the app default, so the existing assertions are unaffected. */
vi.mock("@/hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => "km" as const,
}));

// Pace Insights pulls in auth/subscription/running-stats hooks; this render
// test covers RunFitnessSection's own UI, so stub the insight hook (its logic
// is unit-tested via resolvePaceInsight).
vi.mock("@/hooks/usePaceInsight", () => ({
  usePaceInsight: () => ({ insight: null, accept: vi.fn(), dismiss: vi.fn() }),
}));

function renderWith(
  profile: Partial<UserProfile>,
  updateProfile = vi.fn().mockResolvedValue(undefined)
) {
  render(
    <MemoryRouter>
      <RunFitnessSection
        profile={profile as UserProfile}
        updateProfile={updateProfile}
      />
    </MemoryRouter>
  );
  return updateProfile;
}

describe("RunFitnessSection", () => {
  it("prompts to set fitness when no benchmark", () => {
    renderWith({ runFitness: null });
    expect(screen.getByText("Set your fitness")).toBeInTheDocument();
    // One short line, under 60 characters, as the page's other helpers.
    // It promised to "personalise every run pace to you" in 61.
    expect(
      screen.getByText("Add a recent race to set your paces.")
    ).toBeInTheDocument();
  });

  /* Setting run paces is a running action, so its button is the coral
     run CTA at the full 44px. It was the purple brand button at the 36px
     small size, purple in a page of coral controls. */
  it("offers Add as the coral run button at full size", () => {
    renderWith({ runFitness: null });
    const add = screen.getByRole("button", { name: "Add" });
    expect(add.className).toContain("bg-running-fill");
    expect(add.className).toContain("min-h-[44px]");
    expect(add.className).not.toContain("bg-primary");
  });

  it("shows VDOT + personalised paces when a benchmark exists", () => {
    renderWith({
      runFitness: {
        benchmark: { distanceM: 5000, timeS: 1200 },
        vdot: 49.8,
        source: "manual",
        updatedAt: "2026-06-11T00:00:00.000Z",
      },
    });
    expect(screen.getByText("Personalised paces")).toBeInTheDocument();
    // Named for the sessions run at them (Run21 (2)).
    expect(screen.getByText("Tempo")).toBeInTheDocument();
    expect(screen.getByText("Intervals")).toBeInTheDocument();
    expect(screen.queryByText("Threshold")).toBeNull();
    expect(screen.getByText(/VDOT/)).toBeInTheDocument();
  });
});

describe("RunFitnessSection — a race time typed in", () => {
  const enter = (time: string) => {
    fireEvent.change(screen.getByLabelText("Finish time"), {
      target: { value: time },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save fitness" }));
  };

  it("saves it as the person's own benchmark, never pending", async () => {
    const updateProfile = renderWith({ runFitness: null });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    // C2: an old time never sets today's paces unasked.
    enter("22:30");
    expect(screen.getByRole("alert")).toHaveTextContent(/Say when it was/);
    expect(updateProfile).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("radio", { name: "Last 3 months" }));
    enter("22:30");
    await waitFor(() => expect(updateProfile).toHaveBeenCalledTimes(1));
    expect(updateProfile.mock.calls[0][0]).toEqual({
      runFitness: {
        benchmark: { distanceM: 5000, timeS: 1350 },
        vdot: 43.4,
        source: "manual",
        updatedAt: expect.any(String),
        pendingConfirmation: false,
      },
    });
  });

  it("keeps an old race's paces waiting, and says why", async () => {
    const updateProfile = renderWith({ runFitness: null });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    fireEvent.click(screen.getByRole("radio", { name: "Longer ago" }));
    expect(screen.getByRole("status")).toHaveTextContent(
      "We’ll set your paces from your next race, time trial or tempo."
    );
    enter("22:30");
    await waitFor(() => expect(updateProfile).toHaveBeenCalledTimes(1));
    const { runFitness } = updateProfile.mock.calls[0][0];
    expect(runFitness).toMatchObject({
      source: "manual",
      pendingConfirmation: true,
    });
    cleanup();
    renderWith({ runFitness });
    expect(screen.getByText(/From your past race/)).toBeInTheDocument();
    expect(screen.getByText(/From over three months ago/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Use for pace targets" })
    ).toBeInTheDocument();
  });

  it("refuses a time faster than anyone has raced", () => {
    const updateProfile = renderWith({ runFitness: null });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    enter("12:00");
    expect(
      screen.getByText("That time doesn’t look right. Check it and try again.")
    ).toBeInTheDocument();
    expect(updateProfile).not.toHaveBeenCalled();
  });
});

describe("RunFitnessSection — pending auto-derive (RUN-EV-08)", () => {
  const pending = {
    benchmark: { distanceM: 5000, timeS: 1200 },
    vdot: 49.8,
    source: "derived" as const,
    updatedAt: "2026-08-08T00:00:00.000Z",
    sourceRunId: "run-1",
    sourceRunAt: "2026-08-07T08:00:00.000Z",
    pendingConfirmation: true,
  };

  it("shows the consent callout only while pending", () => {
    renderWith({ runFitness: pending });
    expect(
      screen.getByRole("button", { name: /Use for pace targets/i })
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Remove/i })).toBeInTheDocument();
  });

  it("no callout once confirmed", () => {
    renderWith({
      runFitness: { ...pending, pendingConfirmation: false },
    });
    expect(
      screen.queryByRole("button", { name: /Use for pace targets/i })
    ).toBeNull();
  });

  it("accept writes the FULL object with pendingConfirmation false", async () => {
    const updateProfile = renderWith({ runFitness: pending });
    fireEvent.click(
      screen.getByRole("button", { name: /Use for pace targets/i })
    );
    await waitFor(() => expect(updateProfile).toHaveBeenCalledTimes(1));
    expect(updateProfile.mock.calls[0][0]).toEqual({
      runFitness: { ...pending, pendingConfirmation: false },
    });
  });

  it("remove clears the benchmark entirely (template-pace fallback)", async () => {
    const updateProfile = renderWith({ runFitness: pending });
    fireEvent.click(screen.getByRole("button", { name: /^Remove$/i }));
    await waitFor(() => expect(updateProfile).toHaveBeenCalledTimes(1));
    expect(updateProfile.mock.calls[0][0]).toEqual({ runFitness: null });
  });

  it("names the source run's date in the provenance line", () => {
    renderWith({ runFitness: pending });
    expect(screen.getByText(/From your run on/i)).toBeInTheDocument();
  });

  /* Pgm8 R1: the app derives a benchmark from efforts only. */
  it("says the benchmark came from a race, time trial or tempo", () => {
    renderWith({ runFitness: pending });
    expect(
      screen.getByText(/from a race, time trial or tempo you ran/i)
    ).toBeInTheDocument();
  });

  it("shows paces for one derived from a tempo, which stores no race result", () => {
    renderWith({ runFitness: { ...pending, benchmark: null, vdot: 41.4 } });
    expect(screen.getByText("41.4")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Use for pace targets/i })
    ).toBeInTheDocument();
  });

  it("shows an accessible alert when confirming or removing a pending benchmark fails", async () => {
    const updateProfile = renderWith({ runFitness: pending });
    updateProfile.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(screen.getByRole("button", { name: /^Remove$/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /Couldn’t remove/i
    );
  });
});
