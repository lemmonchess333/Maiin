vi.mock("@/hooks/useAccountDeletionStatus", () => ({
  useAccountDeletionStatus: () => ({ pending: false, completed: false }),
}));
/**
 * AccountSection — P0b Sub1 R1A pin (b) Apple-sub warning.
 *
 * Apple was verified 2026-05-24 to have NO admin-cancellation API
 * for standard IAP subscriptions. Apple's official "Offering
 * account deletion in your app" guidance requires the app to
 * detect active iOS subscriptions, warn the user, and deep-link
 * to App Store subscription settings — the user must cancel
 * themselves before deletion will stop billing.
 *
 * Detection signal: `profile.appleOriginalTransactionId` set =
 * user purchased Pro via IAP at some point. Pre-deletion we treat
 * this as "active" (false positive better than false negative;
 * the App Store will show "no active subs" if they already
 * cancelled and that's a benign UX outcome). A future enhancement
 * could read live Apple Server API status via a callable — the
 * presence-based check satisfies App Store review today.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  cleanup,
  fireEvent,
  waitFor,
  within,
  act,
  renderHook,
} from "@testing-library/react";

vi.mock("@/lib/accountDeletionClient", () => ({
  deleteAccount: vi.fn(),
}));
import { deleteAccount } from "@/lib/accountDeletionClient";

vi.mock("@/lib/reauth", () => ({
  reauthWithPassword: vi.fn(),
  reauthWithGoogle: vi.fn(),
  reauthWithApple: vi.fn(),
  isSupportedReauthProvider: () => true,
}));

vi.mock("@/lib/export", () => ({
  exportWorkoutsCSV: vi.fn(),
  exportRunsCSV: vi.fn(),
  exportMealsCSV: vi.fn(),
  exportBodyweightCSV: vi.fn(),
  exportBackupJson: vi.fn(),
  csvFile: vi.fn(),
  jsonFile: vi.fn(),
}));

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

const useAuthMock = vi.fn();
vi.mock("@/lib/auth", () => ({
  useAuth: () => useAuthMock(),
  useUid: () => useAuthMock().user?.uid ?? null,
}));

import AccountSection from "../AccountSection";
import { useWorkoutDraft } from "@/hooks/useWorkoutDraft";
import {
  RUN_RESUME_SCHEMA_VERSION,
  writeStoredRun,
} from "@/lib/runResumeStorage";
import {
  reauthWithPassword,
  reauthWithGoogle,
  reauthWithApple,
} from "@/lib/reauth";
import { toast } from "sonner";
import { purgeFoodPhotos } from "@/lib/foodPhotoStore";
import { discardDeletedAccountPushState } from "@/lib/pushNotifications";
vi.mock("@/lib/purchaseProvider", () => ({
  openWebSubscription: vi.fn(async () => ({ ok: true })),
}));
vi.mock("@/lib/foodPhotoStore", () => ({ purgeFoodPhotos: vi.fn() }));
vi.mock("@/lib/pushNotifications", () => ({
  discardDeletedAccountPushState: vi.fn(),
}));

function makeUser(overrides: Record<string, unknown> = {}) {
  return {
    uid: "user-abc",
    email: "test@example.com",
    providerData: [{ providerId: "password" }],
    ...overrides,
  } as never;
}

function renderSection() {
  return render(<AccountSection user={makeUser()} signOut={vi.fn()} />);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(deleteAccount).mockReset().mockResolvedValue("completed");
  vi.mocked(reauthWithPassword).mockReset().mockResolvedValue(undefined);
  vi.mocked(reauthWithGoogle).mockReset().mockResolvedValue(undefined);
  vi.mocked(reauthWithApple).mockReset().mockResolvedValue(undefined);
  vi.mocked(purgeFoodPhotos).mockReset().mockResolvedValue(undefined);
  vi.mocked(discardDeletedAccountPushState)
    .mockReset()
    .mockResolvedValue(undefined);
  useAuthMock.mockReset();
  useAuthMock.mockReturnValue({ user: makeUser(), profile: {} });
});

afterEach(cleanup);

describe("AccountSection — sign out", () => {
  it("says a connection is needed when sign-out fails offline", async () => {
    const signOut = vi.fn().mockRejectedValue(new Error("unavailable"));
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    render(<AccountSection inline user={makeUser()} signOut={signOut} />);
    fireEvent.click(screen.getByText("Sign out"));
    // Asked first: it stops the phone's reminders.
    expect(signOut).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog")).toHaveTextContent(
      /Reminders stop on this phone/
    );
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Sign out",
      })
    );
    await waitFor(() =>
      expect(vi.mocked(toast.error).mock.calls[0]?.[0]).toBe(
        "Signing out needs a connection, so this phone stops getting this account’s notifications. Try again when you’re online."
      )
    );
    online.mockRestore();
  });

  /* Signing out clears the phone's unsaved run and workout, and the
     question said only that the data stays in the account. */
  describe("with something unsaved on this phone", () => {
    const UID = "user-abc";
    const question = () => {
      render(<AccountSection inline user={makeUser()} signOut={vi.fn()} />);
      fireEvent.click(screen.getByText("Sign out"));
      return screen.getByRole("alertdialog");
    };
    const saveRun = (phase: "paused" | "finished") =>
      writeStoredRun(UID, {
        v: RUN_RESUME_SCHEMA_VERSION,
        config: {} as never,
        startedAt: Date.now() - 600_000,
        accumulatedSeconds: 540,
        isRunning: false,
        points: [],
        lastWriteAt: Date.now(),
        phase,
        ...(phase === "finished"
          ? {
              finish: {
                finishedAt: Date.now(),
                distance: 1500,
                elapsed: 540,
                splits: [],
                mileSplits: [],
                elevationGain: 0,
                routeQuality: null,
                workPortion: null,
              },
            }
          : {}),
      });
    const saveDraft = (dayIndex: number, completed: boolean) => {
      const { result } = renderHook(() =>
        useWorkoutDraft(UID, dayIndex, `v1|programme|e1|d${dayIndex}|Push`)
      );
      act(() =>
        result.current.save({
          dayIndex,
          dayName: "Push",
          setLogs: [[{ reps: 5, weight: 60, completed, type: "working" }]],
          exerciseNotes: {},
          elapsedSeconds: 300,
          currentExIndex: 0,
          completionId: `c${dayIndex}`,
          completionCommandId: `c${dayIndex}`,
        })
      );
    };

    afterEach(() => localStorage.clear());

    it("says a run waiting to be saved will be deleted", () => {
      saveRun("finished");
      expect(question()).toHaveTextContent(
        "Your unsaved run will be deleted. The rest of your data stays in your account."
      );
    });

    it("says a workout with a set done will be deleted, beside the run", () => {
      saveRun("paused");
      saveDraft(0, true);
      expect(question()).toHaveTextContent(
        "Your unsaved run and workout will be deleted."
      );
    });

    it("says nothing of a workout with no set done", () => {
      saveDraft(0, false);
      const dialog = question();
      expect(dialog).toHaveTextContent("Your data stays in your account.");
      expect(dialog).not.toHaveTextContent("deleted");
    });
  });
});

/* A subscription bought on the website (RevenueCat Billing) is not
   cancelled by deleting the account, and the app cannot cancel it, so it
   kept renewing (security audit O3). The person is told first and handed
   the billing page, as for the App Store. */
describe("AccountSection: a website subscription's warning", () => {
  const webRecord = {
    entitlementActive: true,
    store: "rc_billing",
    period: "month",
    willRenew: true,
  };
  const webPro = {
    subscriptionSource: "stripe",
    subscriptionTier: "pro",
    revenueCat: webRecord,
  };

  function openDelete(profile: Record<string, unknown>) {
    useAuthMock.mockReturnValue({ user: makeUser(), profile, loading: false });
    renderSection();
    fireEvent.click(screen.getByText(/Sign out or delete/i));
    fireEvent.click(screen.getByRole("button", { name: /^Delete account$/i }));
  }

  it("shows before deletion for a website Pro subscription, and opens it to be managed", async () => {
    const { openWebSubscription } = await import("@/lib/purchaseProvider");
    openDelete(webPro);
    expect(
      screen.getByText(/Cancel your website subscription first/i)
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("alertdialog", { name: "Delete account" })
    ).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: /Manage subscription/i })
    );
    await waitFor(() => expect(openWebSubscription).toHaveBeenCalledTimes(1));
  });

  it("goes on to the deletion when the person taps Delete anyway", async () => {
    openDelete(webPro);
    fireEvent.click(screen.getByRole("button", { name: /Delete anyway/i }));
    await waitFor(() =>
      expect(
        screen.queryByText(/Cancel your website subscription first/i)
      ).not.toBeInTheDocument()
    );
    expect(
      screen.getByRole("alertdialog", { name: "Delete account" })
    ).toBeInTheDocument();
  });

  it("goes on to the App Store warning when an older App Store purchase is there too", async () => {
    openDelete({ ...webPro, appleOriginalTransactionId: "1000000000000001" });
    fireEvent.click(screen.getByRole("button", { name: /Delete anyway/i }));
    await waitFor(() =>
      expect(
        screen.getByText(/Cancel your App Store subscription first/i)
      ).toBeInTheDocument()
    );
  });

  it.each([
    ["a free account", { ...webPro, subscriptionTier: "free" }],
    [
      "a legacy Stripe Checkout subscription, which the deletion cancels",
      { ...webPro, stripeSubscriptionId: "sub_123" },
    ],
    [
      "a website subscription already cancelled, which renews no more",
      { ...webPro, revenueCat: { ...webRecord, willRenew: false } },
    ],
    [
      "a lifetime purchase, which never renews",
      { ...webPro, revenueCat: { ...webRecord, period: null } },
    ],
    [
      "an App Store subscription",
      { ...webPro, revenueCat: { ...webRecord, store: "app_store" } },
    ],
    [
      "a lifetime from the old Stripe checkout, with no RevenueCat record",
      { subscriptionSource: "stripe", subscriptionTier: "pro" },
    ],
  ])("does not show for %s", (_label, profile) => {
    openDelete(profile);
    expect(
      screen.queryByText(/Cancel your website subscription first/i)
    ).not.toBeInTheDocument();
  });
});

describe("AccountSection — P0b Apple subscription warning", () => {
  const appleRecord = {
    entitlementActive: true,
    store: "app_store",
    period: "month",
    willRenew: true,
  };
  const openDelete = (revenueCat: Record<string, unknown> | undefined) => {
    useAuthMock.mockReturnValue({
      user: makeUser(),
      profile: {
        subscriptionTier: "pro",
        subscriptionSource: "ios_iap",
        revenueCat,
      },
      loading: false,
    });
    renderSection();
    fireEvent.click(screen.getByText(/Sign out or delete/i));
    fireEvent.click(screen.getByRole("button", { name: /^Delete account$/i }));
  };
  const warning = () =>
    screen.queryByText(/Cancel your App Store subscription first/i);

  /* The account keeps its App Store source until the paid time ends, so
     someone who had cancelled was told they would go on being charged. */
  it.each(["app_store", "mac_app_store"])(
    "says nothing of a subscription already cancelled in %s",
    (store) => {
      openDelete({ ...appleRecord, store, willRenew: false });
      expect(warning()).not.toBeInTheDocument();
      expect(
        screen.getByRole("alertdialog", { name: "Delete account" })
      ).toBeInTheDocument();
    }
  );

  it.each([
    ["one that renews", appleRecord],
    ["one whose renewal isn't known", { ...appleRecord, willRenew: null }],
    ["one with no record", undefined],
    [
      "one whose record is another store's",
      { ...appleRecord, store: "rc_billing", willRenew: false },
    ],
  ])("still warns of %s", (_label, record) => {
    openDelete(record);
    expect(warning()).toBeInTheDocument();
    expect(
      screen.getByText(/If you’ve already cancelled, you won’t be charged/)
    ).toBeInTheDocument();
  });

  it("goes straight to the DELETE-typing modal for users without an Apple subscription", () => {
    // Free user or web-only (Stripe) Pro user. No Apple warning
    // should appear; the existing typed-DELETE confirmation is
    // the only gate. This is the regression guard for the
    // non-iOS path.
    useAuthMock.mockReturnValue({
      user: makeUser(),
      profile: {},
      loading: false,
    });
    renderSection();

    fireEvent.click(screen.getByText(/Sign out or delete/i));
    fireEvent.click(screen.getByRole("button", { name: /^Delete account$/i }));

    expect(
      screen.getByRole("alertdialog", { name: "Delete account" })
    ).toBeInTheDocument();
    expect(
      screen.queryByPlaceholderText("Type DELETE")
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Cancel your App Store subscription first/i)
    ).not.toBeInTheDocument();
  });

  it("names the export that keeps their history, and what it does not hold, before anything goes", () => {
    useAuthMock.mockReturnValue({
      user: makeUser(),
      profile: {},
      loading: false,
    });
    renderSection();
    fireEvent.click(screen.getByText(/Sign out or delete/i));
    fireEvent.click(screen.getByRole("button", { name: /^Delete account$/i }));
    const dialog = screen.getByRole("alertdialog", { name: "Delete account" });
    expect(dialog).toHaveTextContent(
      "To keep your history, export a Tropos backup first. It doesn’t hold your photos, goals, plan or posts, so save any progress photos you want to your phone."
    );
    expect(dialog).not.toHaveTextContent(/anything you want/);
  });

  it("progresses to the DELETE-typing confirmation when the user taps 'Delete anyway'", async () => {
    useAuthMock.mockReturnValue({
      user: makeUser(),
      profile: { appleOriginalTransactionId: "1000000000000001" },
      loading: false,
    });
    renderSection();

    fireEvent.click(screen.getByText(/Sign out or delete/i));
    fireEvent.click(screen.getByRole("button", { name: /^Delete account$/i }));

    // Apple warning shown first.
    expect(
      screen.getByText(/Cancel your App Store subscription first/i)
    ).toBeInTheDocument();
    expect(
      screen.queryByPlaceholderText("Type DELETE")
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Delete anyway/i }));

    // Apple warning gone, typed-DELETE modal now visible. User
    // proceeded despite the active iOS subscription (still has to
    // type DELETE to confirm). The warning is now a Dialog primitive,
    // so it fades out via AnimatePresence — await its removal.
    await waitFor(() =>
      expect(
        screen.queryByText(/Cancel your App Store subscription first/i)
      ).not.toBeInTheDocument()
    );
    expect(
      screen.getByRole("alertdialog", { name: "Delete account" })
    ).toBeInTheDocument();
    expect(
      screen.queryByPlaceholderText("Type DELETE")
    ).not.toBeInTheDocument();
  });

  it("opens the App Store subscription deep-link when the user taps 'Open subscription settings'", () => {
    useAuthMock.mockReturnValue({
      user: makeUser(),
      profile: { appleOriginalTransactionId: "1000000000000001" },
      loading: false,
    });
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    renderSection();

    fireEvent.click(screen.getByText(/Sign out or delete/i));
    fireEvent.click(screen.getByRole("button", { name: /^Delete account$/i }));
    fireEvent.click(
      screen.getByRole("button", { name: /Open subscription settings/i })
    );

    // Apple's canonical universal deep-link (works iOS + web).
    expect(openSpy).toHaveBeenCalledWith(
      "https://apps.apple.com/account/subscriptions",
      "_blank",
      "noopener,noreferrer"
    );

    openSpy.mockRestore();
  });

  it("shows the Apple-cancel warning (not the DELETE input) when an active iOS subscription is detected", () => {
    // `appleOriginalTransactionId` on the profile = user purchased
    // Pro via IAP at some point. Pre-deletion we warn them to
    // cancel via App Store first since Apple's APIs won't let us
    // do it server-side.
    useAuthMock.mockReturnValue({
      user: makeUser(),
      profile: { appleOriginalTransactionId: "1000000000000001" },
      loading: false,
    });
    renderSection();

    // Open the AccordionSection so the Delete button is reachable.
    fireEvent.click(screen.getByText(/Sign out or delete/i));
    fireEvent.click(screen.getByRole("button", { name: /^Delete account$/i }));

    // Apple-cancel warning surface is visible.
    expect(
      screen.getByText(/Cancel your App Store subscription first/i)
    ).toBeInTheDocument();

    // The regular DELETE-typing flow has NOT been opened yet.
    expect(
      screen.queryByPlaceholderText("Type DELETE")
    ).not.toBeInTheDocument();
  });

  /* Found live 2026-07-27 (test account b6768357): the server recent-auth
     gate throws message "Recent reauthentication required: ..." with
     details.errorCode "requires-recent-auth" — but the client branch only
     matched the CLIENT-SDK token "requires-recent-login", so the raw
     server message was dumped in a toast and the reauth prompt never
     opened. This pins the server error SHAPE (accountDeletionAuth.js +
     the index.js HttpsError wrapper) to the reauth flow. */
  it("opens the reauth prompt when the SERVER recent-auth gate rejects", async () => {
    useAuthMock.mockReturnValue({
      user: makeUser(),
      profile: {},
      loading: false,
    });
    const serverErr = Object.assign(
      new Error(
        "Recent reauthentication required: session is 2158s old, max 300s."
      ),
      {
        code: "functions/failed-precondition",
        details: { errorCode: "requires-recent-auth" },
      }
    );
    vi.mocked(deleteAccount).mockRejectedValueOnce(serverErr);

    renderSection();
    fireEvent.click(screen.getByText(/Sign out or delete/i));
    fireEvent.click(screen.getByRole("button", { name: /^Delete account$/i }));
    // Confirm button inside the modal shares the "Delete account" name
    // with the opener — it is the last one rendered.
    const confirmButtons = screen.getAllByRole("button", {
      name: /^Delete account$/i,
    });
    fireEvent.click(confirmButtons[confirmButtons.length - 1]);

    // The reauth prompt must open — NOT a raw toast of the server message.
    await waitFor(() =>
      expect(screen.getByText(/Confirm it’s you/i)).toBeInTheDocument()
    );
  });
});

const recentAuthError = Object.assign(new Error("Reauthentication required"), {
  code: "functions/failed-precondition",
  details: { errorCode: "requires-recent-auth" },
});

function openConfirm(
  user = makeUser(),
  signOut = vi.fn().mockResolvedValue(undefined)
) {
  const view = render(<AccountSection inline user={user} signOut={signOut} />);
  fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
  return { ...view, signOut };
}
function submitDeletion() {
  fireEvent.click(
    within(
      screen.getByRole("alertdialog", { name: "Delete account" })
    ).getByRole("button", { name: "Delete account" })
  );
}

describe("AccountSection shared queues on this phone", () => {
  const queues = [
    "tropos_offline_queue",
    "tropos.share.queue",
    "tropos.program.commandOutbox",
  ];
  const mine = { uid: "user-abc", id: "same", data: { note: "mine" } };
  const other = { uid: "user-abc-2", id: "same", data: { note: "keep" } };
  const both = JSON.stringify([mine, other, { ...mine, id: "later" }]);
  beforeEach(() => {
    for (const key of queues) localStorage.setItem(key, both);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it.each(queues)("removes only the deleted account from %s", async (key) => {
    const { signOut } = openConfirm();
    submitDeletion();
    await waitFor(() => expect(signOut).toHaveBeenCalledOnce());
    expect(localStorage.getItem(key)).toBe(JSON.stringify([other]));
  });

  it("removes a last item, leaves other owners alone and warns about unreadable data", async () => {
    localStorage.setItem(queues[0], JSON.stringify([mine]));
    localStorage.setItem(queues[1], "{incomplete");
    const another = JSON.stringify([other], null, 2);
    localStorage.setItem(queues[2], another);
    const { signOut } = openConfirm();
    submitDeletion();
    await waitFor(() => expect(signOut).toHaveBeenCalledOnce());
    expect(localStorage.getItem(queues[0])).toBeNull();
    expect(localStorage.getItem(queues[1])).toBe("{incomplete");
    expect(localStorage.getItem(queues[2])).toBe(another);
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining("couldn’t be cleared"),
      expect.anything()
    );
    expect(deleteAccount).toHaveBeenCalledOnce();
  });

  it("a refused queue rewrite still clears the others and never repeats the deletion", async () => {
    const original = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
      this: Storage,
      key,
      value
    ) {
      if (key === queues[0])
        throw new DOMException("Read only", "SecurityError");
      original.call(this, key, value);
    });
    const { signOut } = openConfirm();
    submitDeletion();
    await waitFor(() => expect(signOut).toHaveBeenCalledOnce());
    expect(localStorage.getItem(queues[0])).toBe(both);
    expect(localStorage.getItem(queues[1])).toBe(JSON.stringify([other]));
    expect(localStorage.getItem(queues[2])).toBe(JSON.stringify([other]));
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining("couldn’t be cleared"),
      expect.anything()
    );
    expect(deleteAccount).toHaveBeenCalledOnce();
  });

  it("retains the queues on ordinary sign-out", async () => {
    const signOut = vi.fn().mockResolvedValue(undefined);
    render(<AccountSection inline user={makeUser()} signOut={signOut} />);
    fireEvent.click(screen.getByText("Sign out"));
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Sign out",
      })
    );
    await waitFor(() => expect(signOut).toHaveBeenCalledOnce());
    for (const key of queues) expect(localStorage.getItem(key)).toBe(both);
    expect(deleteAccount).not.toHaveBeenCalled();
  });

  it("does not purge queues for an unconfirmed deletion", async () => {
    vi.mocked(deleteAccount).mockRejectedValueOnce(new Error("unavailable"));
    openConfirm();
    submitDeletion();
    await screen.findByRole("alert");
    for (const key of queues) expect(localStorage.getItem(key)).toBe(both);
  });
});

describe("AccountSection deletion recovery", () => {
  it("reopens with an enabled confirmation after a cleanup failure and cancel", async () => {
    vi.mocked(deleteAccount).mockRejectedValueOnce(
      new Error("internal diagnostics")
    );
    const { signOut } = openConfirm();
    submitDeletion();
    await screen.findByRole("alert");
    expect(screen.getByRole("alert")).not.toHaveTextContent(
      "internal diagnostics"
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
    submitDeletion();
    await waitFor(() => expect(signOut).toHaveBeenCalledOnce());
    expect(deleteAccount).toHaveBeenCalledTimes(2);
  });

  it("cannot dismiss or start another deletion while cleanup runs", async () => {
    let resolve!: (value: "completed") => void;
    vi.mocked(deleteAccount).mockReturnValue(
      new Promise<"completed" | "pending">((done) => {
        resolve = done;
      })
    );
    openConfirm();
    submitDeletion();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    fireEvent.submit(
      screen
        .getByRole("alertdialog", { name: "Delete account" })
        .querySelector("form")!
    );
    expect(deleteAccount).toHaveBeenCalledOnce();
    await act(async () => {
      resolve("completed");
    });
  });

  it("still signs out after successful server deletion if device cleanup fails", async () => {
    vi.mocked(purgeFoodPhotos).mockRejectedValueOnce(
      new Error("device unavailable")
    );
    const { signOut } = openConfirm();
    submitDeletion();
    await waitFor(() => expect(signOut).toHaveBeenCalledOnce());
    expect(discardDeletedAccountPushState).toHaveBeenCalledWith("user-abc");
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining("Account deleted"),
      expect.anything()
    );
    expect(deleteAccount).toHaveBeenCalledOnce();
  });

  it("retries sign-out without repeating deletion", async () => {
    const signOut = vi
      .fn()
      .mockRejectedValueOnce(new Error("sign-out failed"))
      .mockResolvedValue(undefined);
    openConfirm(makeUser(), signOut);
    submitDeletion();
    fireEvent.click(
      await screen.findByRole("button", { name: "Try signing out again" })
    );
    await waitFor(() => expect(signOut).toHaveBeenCalledTimes(2));
    expect(deleteAccount).toHaveBeenCalledOnce();
  });

  it("does not sign out a replacement account when an old request completes", async () => {
    let resolve!: (value: "completed") => void;
    vi.mocked(deleteAccount).mockReturnValue(
      new Promise<"completed" | "pending">((done) => {
        resolve = done;
      })
    );
    const { rerender, signOut } = openConfirm();
    submitDeletion();
    rerender(
      <AccountSection
        inline
        user={makeUser({ uid: "new-user" })}
        signOut={signOut}
      />
    );
    await act(async () => {
      resolve("completed");
    });
    expect(signOut).not.toHaveBeenCalled();
    expect(purgeFoodPhotos).not.toHaveBeenCalled();
  });

  it("does not carry a pending deletion or device cleanup over to a replacement account", async () => {
    vi.mocked(deleteAccount).mockResolvedValueOnce("pending");
    const { rerender, signOut } = openConfirm();
    submitDeletion();
    await screen.findByRole("alertdialog", {
      name: "Account deletion in progress",
    });
    await waitFor(() =>
      expect(purgeFoodPhotos).toHaveBeenCalledWith("user-abc")
    );
    rerender(
      <AccountSection
        inline
        user={makeUser({ uid: "new-user" })}
        signOut={signOut}
      />
    );
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    await act(async () => {});
    expect(purgeFoodPhotos).not.toHaveBeenCalledWith("new-user");
    expect(signOut).not.toHaveBeenCalled();
  });

  it("offers sign-in recovery after three failed password attempts", async () => {
    vi.mocked(deleteAccount).mockRejectedValueOnce(recentAuthError);
    vi.mocked(reauthWithPassword).mockRejectedValue(
      Object.assign(new Error("wrong password"), {
        code: "auth/invalid-credential",
      })
    );
    openConfirm();
    submitDeletion();
    fireEvent.change(await screen.findByLabelText("Current password"), {
      target: { value: "wrong" },
    });
    for (let attempt = 1; attempt <= 3; attempt++) {
      fireEvent.click(
        screen.getByRole("button", { name: "Confirm with password" })
      );
      await waitFor(() =>
        expect(reauthWithPassword).toHaveBeenCalledTimes(attempt)
      );
      if (attempt < 3)
        await screen.findByRole("button", { name: "Confirm with password" });
    }
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        expect.stringContaining("Couldn’t verify your identity"),
        expect.anything()
      )
    );
    expect(deleteAccount).toHaveBeenCalledOnce();
  });

  it("a cancelled provider sheet does not consume failed attempts", async () => {
    vi.mocked(deleteAccount).mockRejectedValueOnce(recentAuthError);
    vi.mocked(reauthWithGoogle).mockRejectedValue(
      Object.assign(new Error("Cancelled"), { code: "ERR_CANCELED" })
    );
    openConfirm(makeUser({ providerData: [{ providerId: "google.com" }] }));
    submitDeletion();
    for (let attempt = 1; attempt <= 3; attempt++) {
      fireEvent.click(
        await screen.findByRole("button", { name: "Confirm with Google" })
      );
      await waitFor(() =>
        expect(reauthWithGoogle).toHaveBeenCalledTimes(attempt)
      );
    }
    await screen.findByRole("button", { name: "Confirm with Google" });
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("requires Apple revocation even for a fresh session linked to another provider", async () => {
    openConfirm(
      makeUser({
        providerData: [{ providerId: "password" }, { providerId: "apple.com" }],
      })
    );
    submitDeletion();
    expect(deleteAccount).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("Current password")).not.toBeInTheDocument();
    fireEvent.click(
      await screen.findByRole("button", { name: "Confirm with Apple" })
    );
    await waitFor(() => expect(deleteAccount).toHaveBeenCalledOnce());
    expect(reauthWithApple).toHaveBeenCalledWith(
      expect.objectContaining({ uid: "user-abc" }),
      { forDeletion: true }
    );
    expect(vi.mocked(reauthWithApple).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(deleteAccount).mock.invocationCallOrder[0]
    );
  });

  it("does not delete if Apple revocation fails", async () => {
    vi.mocked(reauthWithApple).mockRejectedValueOnce(
      new Error("revoke failed")
    );
    openConfirm(makeUser({ providerData: [{ providerId: "apple.com" }] }));
    submitDeletion();
    fireEvent.click(
      await screen.findByRole("button", { name: "Confirm with Apple" })
    );
    await screen.findByRole("alert");
    expect(deleteAccount).not.toHaveBeenCalled();
  });

  it("warns RevenueCat iOS subscribers even without a legacy Apple transaction ID", () => {
    useAuthMock.mockReturnValue({
      user: makeUser(),
      profile: { subscriptionSource: "ios_iap" },
    });
    openConfirm();
    expect(
      screen.getByRole("alertdialog", {
        name: "Cancel your App Store subscription first",
      })
    ).toBeInTheDocument();
  });
});
