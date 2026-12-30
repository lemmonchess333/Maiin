/**
 * Setup's last tap, with someone else signing in on the phone before it is
 * finished. The answers and the agreements in them are one person's: once
 * the account has changed nothing more is sent, and nothing about them is
 * shown, kept or used for the next person (src/lib/accountCall.ts).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";

const h = vi.hoisted(() => ({
  auth: { currentUser: null as { uid: string } | null },
  sent: [] as { name: string; data: Record<string, unknown> }[],
  answer: vi.fn(),
  refresh: vi.fn(),
  seed: vi.fn(),
  track: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { uid: "sam", email: "sam@example.com" },
    profile: null,
    refreshProfile: h.refresh,
  }),
}));
vi.mock("@/lib/firebase", () => ({ db: {}, functions: {}, auth: h.auth }));
vi.mock("firebase/firestore");
vi.mock("firebase/functions", () => ({
  httpsCallable: (_: unknown, name: string) => (data: never) => {
    h.sent.push({ name, data });
    return h.answer(name);
  },
}));
vi.mock("@/lib/firestoreWrite", () => ({ setDocGuarded: h.seed }));
vi.mock("@/lib/lifecycleAnalytics", () => ({ track: h.track }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/toast", () => ({ toast: h.toast }));

import Onboarding from "../Onboarding";
import {
  loadOnboardingDraft,
  saveOnboardingDraft,
  type OnboardingDraft,
} from "@/lib/onboardingDraft";
import { HEALTH_DATA_CONSENT_VERSION } from "@/lib/healthConsent";
import { readPendingInvite, savePendingInvite } from "@/lib/pendingInvite";
import { forgetSetupSent } from "@/lib/setupSave";
import { restoreRealTimers } from "@/test/fakeTimers";
import {
  deferReads,
  pendingReads,
  rejectRead,
  releaseRead,
  resetFirestore,
  resumeReads,
} from "@/test/firestoreHarness";

/** A lifter at the review, agreed to storing health details. */
const draft: OnboardingDraft = {
  step: 7,
  primaryGoal: "strength",
  daysPerWeek: 3,
  equipment: "full_gym",
  runFrequency: "none",
  runMode: "freeform",
  weeklyRunDays: 2,
  raceDistance: "10k",
  raceTargetDate: "",
  injuries: ["none"],
  gender: "male",
  birthYearText: "1995",
  heightCm: 175,
  weightKg: 81.5,
  heightUnit: "cm",
  weightUnit: "kg",
  trainingWhy: "",
  experience: "beginner",
  goalConfirmed: true,
  runConfirmed: true,
  trainingActivity: "lifting",
  displayName: "Sam Lee",
  healthConsentVersion: HEALTH_DATA_CONSENT_VERSION,
};

const Where = () => <output>{useLocation().pathname}</output>;
const open = () =>
  render(
    <MemoryRouter initialEntries={["/onboarding"]}>
      <Onboarding />
      <Where />
    </MemoryRouter>
  );
const alexSignsIn = () => {
  h.auth.currentUser = { uid: "alex" };
};
/** The last tap, once the name check it waits for has loaded. */
const start = async () => {
  const button = screen.getByRole("button", { name: "Start my plan" });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
};
const sentTo = (name: string) => h.sent.filter((call) => call.name === name);
/** The last tap, stopped where it reads the account before it sends. */
const startAndReadAccount = async () => {
  await screen.findByRole("button", { name: "Start my plan" });
  deferReads();
  await start();
  await waitFor(() => expect(pendingReads()).toEqual(["users/sam"]));
};
/** Everything waiting has run, the retry's pause included. */
const settle = () => act(() => vi.advanceTimersByTimeAsync(3000));

const nothingForTheNextPerson = () => {
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(h.toast.error).not.toHaveBeenCalled();
  expect(h.track).not.toHaveBeenCalledWith(
    "onboarding_completed",
    expect.anything()
  );
  expect(h.seed).not.toHaveBeenCalled();
  expect(sentTo("redeemInvite")).toEqual([]);
  expect(screen.getByRole("status")).toHaveTextContent("/onboarding");
};

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.clear();
  vi.clearAllMocks();
  h.sent.length = 0;
  forgetSetupSent("sam");
  h.auth.currentUser = { uid: "sam" };
  resetFirestore();
  h.answer.mockResolvedValue({ data: {} });
  h.refresh.mockResolvedValue(undefined);
  h.seed.mockResolvedValue(undefined);
  saveOnboardingDraft("sam", draft);
  savePendingInvite("K7P49M2H");
});
afterEach(async () => {
  resumeReads();
  cleanup();
  await restoreRealTimers();
});

describe("setup finished while the account changes", () => {
  it("sends the answers for the account that gave them", async () => {
    open();
    await start();
    await settle();
    expect(sentTo("redeemInvite")).toHaveLength(1);
    for (const { data } of h.sent) expect(data.expectedUid).toBe("sam");
    expect(sentTo("completeOnboarding")).toHaveLength(1);
  });

  it("sends nothing if it changes while the account is being read", async () => {
    open();
    await startAndReadAccount();
    alexSignsIn();
    releaseRead();
    await settle();
    expect(h.sent).toEqual([]);
    nothingForTheNextPerson();
    // Sam's answers wait for Sam.
    expect(loadOnboardingDraft("sam", 7)).not.toBeNull();
  });

  it("says nothing if reading the account fails because it signed out", async () => {
    open();
    await startAndReadAccount();
    alexSignsIn();
    rejectRead(0, "permission-denied");
    await settle();
    expect(h.sent).toEqual([]);
    nothingForTheNextPerson();
    expect(screen.queryByText(/Couldn’t save your plan/)).toBeNull();
  });

  it("does not try again under the next account", async () => {
    h.answer.mockImplementation(async () => {
      setTimeout(alexSignsIn, 600);
      throw Object.assign(new Error("INTERNAL"), {
        code: "functions/internal",
      });
    });
    open();
    await start();
    await settle();
    expect(sentTo("completeOnboarding")).toHaveLength(1);
    nothingForTheNextPerson();
  });

  it("finishes nothing on the next person's screen once the plan is saved", async () => {
    h.answer.mockImplementation(async () => {
      alexSignsIn();
      return { data: {} };
    });
    open();
    await start();
    await settle();
    expect(sentTo("completeOnboarding")).toHaveLength(1);
    nothingForTheNextPerson();
    // Saved, so Sam's answers do not wait on the phone.
    expect(loadOnboardingDraft("sam", 7)).toBeNull();
  });

  it("uses no invite if it changes while the new plan is read back", async () => {
    h.refresh.mockImplementation(async () => alexSignsIn());
    open();
    await start();
    await settle();
    expect(sentTo("completeOnboarding")).toHaveLength(1);
    expect(sentTo("redeemInvite")).toEqual([]);
    expect(readPendingInvite()).toBe("K7P49M2H");
  });
});
