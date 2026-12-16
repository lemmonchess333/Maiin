// @vitest-environment jsdom
/**
 * AuthProvider context split regression suite.
 *
 * Verifies that `updateProfile()` mutations:
 * - DO re-render full `useAuth()` consumers and matching `useProfileSelector()` slices
 * - DO NOT re-render `useAuthIdentity()`, `useAuthUser()`, `useAuthActions()`,
 *   or non-matching `useProfileSelector()` slices.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act, cleanup, waitFor } from "@testing-library/react";
import type { User } from "firebase/auth";
import { resetFirestore, seedFirestore } from "@/test/firestoreHarness";

const { authState, onAuthStateChangedMock, setDocGuardedMock } = vi.hoisted(
  () => ({
    authState: {
      currentUser: null as User | null,
      listener: null as ((u: User | null) => void) | null,
    },
    onAuthStateChangedMock: vi.fn(),
    setDocGuardedMock: vi.fn().mockResolvedValue(undefined),
  })
);

vi.mock("firebase/auth", () => ({
  onAuthStateChanged: (_auth: unknown, cb: (u: User | null) => void) => {
    authState.listener = cb;
    onAuthStateChangedMock(cb);
    return () => {
      authState.listener = null;
    };
  },
  signInWithEmailAndPassword: vi.fn(),
  createUserWithEmailAndPassword: vi.fn(),
  signOut: vi.fn(),
  GoogleAuthProvider: class {},
  OAuthProvider: class {},
  signInWithPopup: vi.fn(),
  signInWithRedirect: vi.fn(),
  getRedirectResult: vi.fn().mockResolvedValue(null),
  signInWithCredential: vi.fn(),
  fetchSignInMethodsForEmail: vi.fn(),
  updateProfile: vi.fn(),
}));

// Shared Firestore fake (ADR-0009).
vi.mock("firebase/firestore");

vi.mock("../firebaseApp", () => ({
  auth: {
    get currentUser() {
      return authState.currentUser;
    },
  },
}));

vi.mock("../firebase", () => ({
  db: {},
}));

vi.mock("../firestoreWrite", () => ({
  setDocGuarded: setDocGuardedMock,
  updateDocGuarded: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../settleWrite", () => ({
  settleWrite: (p: Promise<unknown>) => p,
}));

vi.mock("../errorReporting", () => ({
  setErrorReportingUid: vi.fn(),
}));

vi.mock("@/hooks/useAccountUsageAnalytics", () => ({
  useAccountUsageAnalytics: vi.fn(),
}));

import {
  AuthProvider,
  useAuth,
  useAuthActions,
  useAuthIdentity,
  useAuthUser,
  useProfileSelector,
  type UpdateProfileResult,
} from "../auth";

describe("AuthProvider context split", () => {
  beforeEach(() => {
    resetFirestore();
    authState.currentUser = null;
    authState.listener = null;
    seedFirestore({
      "users/u-split": {
        displayName: "Alex",
        preferredWeightUnit: "kg",
        distanceUnit: "km",
        targetCalories: 2200,
      },
    });
    setDocGuardedMock.mockClear();
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("keeps identity, actions, and unrelated profile-selector consumers idle across updateProfile writes", async () => {
    const counts = {
      fullAuth: 0,
      identity: 0,
      userOnly: 0,
      actions: 0,
      weightUnit: 0,
      calories: 0,
    };
    let triggerUpdate:
      | ((data: { targetCalories: number }) => Promise<UpdateProfileResult>)
      | null = null;
    let latestCalories: number | undefined;
    let latestWeightUnit: string | undefined;

    function FullAuthConsumer() {
      counts.fullAuth += 1;
      const { profile } = useAuth();
      return <span data-testid="full">{profile?.targetCalories ?? 0}</span>;
    }

    function IdentityConsumer() {
      counts.identity += 1;
      const { user, loading, profileLoad } = useAuthIdentity();
      return (
        <span data-testid="identity">
          {loading ? "loading" : `${user?.uid ?? "none"}:${profileLoad}`}
        </span>
      );
    }

    function UserOnlyConsumer() {
      counts.userOnly += 1;
      const user = useAuthUser();
      return <span data-testid="user">{user?.uid ?? "none"}</span>;
    }

    function ActionsConsumer() {
      counts.actions += 1;
      const { updateProfile } = useAuthActions();
      triggerUpdate = (data) => updateProfile(data);
      return null;
    }

    function WeightUnitSlice() {
      counts.weightUnit += 1;
      latestWeightUnit = useProfileSelector((p) => p?.preferredWeightUnit);
      return null;
    }

    function CaloriesSlice() {
      counts.calories += 1;
      latestCalories = useProfileSelector((p) => p?.targetCalories);
      return null;
    }

    render(
      <AuthProvider>
        <FullAuthConsumer />
        <IdentityConsumer />
        <UserOnlyConsumer />
        <ActionsConsumer />
        <WeightUnitSlice />
        <CaloriesSlice />
      </AuthProvider>
    );

    const fakeUser = {
      uid: "u-split",
      email: "alex@example.com",
      displayName: "Alex",
      emailVerified: true,
    } as User;

    await act(async () => {
      authState.currentUser = fakeUser;
      authState.listener?.(fakeUser);
    });

    await waitFor(() => {
      expect(latestCalories).toBe(2200);
      expect(latestWeightUnit).toBe("kg");
    });

    const before = { ...counts };

    await act(async () => {
      const res = await triggerUpdate!({ targetCalories: 2450 });
      expect(res).toEqual({ ok: true });
    });

    await waitFor(() => {
      expect(latestCalories).toBe(2450);
    });

    // Full useAuth() and the matching calories selector re-rendered.
    expect(counts.fullAuth).toBeGreaterThan(before.fullAuth);
    expect(counts.calories).toBeGreaterThan(before.calories);

    // Identity, user-only, actions, and unrelated weight-unit selector did NOT re-render!
    expect(counts.identity).toBe(before.identity);
    expect(counts.userOnly).toBe(before.userOnly);
    expect(counts.actions).toBe(before.actions);
    expect(counts.weightUnit).toBe(before.weightUnit);
  });
});
