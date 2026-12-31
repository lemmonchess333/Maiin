import { useAccountDeletionStatus } from "@/hooks/useAccountDeletionStatus";
import { useEffect, useReducer, useRef, useState } from "react";
import { haptic } from "@/lib/haptic";
import { removeKeysForUid, writeString } from "@/lib/localStore";
import { LogOut } from "lucide-react";
import { SettingsGroup, SettingsRow } from "./SettingsList";
import { toast } from "@/lib/toast";
import { logger } from "@/lib/logger";
import { deleteAccount } from "@/lib/accountDeletionClient";
import { purgeFoodPhotos } from "@/lib/foodPhotoStore";
import {
  reauthWithPassword,
  reauthWithGoogle,
  reauthWithApple,
  isSupportedReauthProvider,
  type SupportedReauthProviderId,
} from "@/lib/reauth";
import { friendlyAuthError, isSignInCancelled } from "@/lib/authErrors";
import { modalReducer, initialModalState } from "./accountDeletionReducer";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import AccordionSection from "@/components/AccordionSection";
import type { User } from "firebase/auth";
import { Spinner } from "@/components/ui/Spinner";
import { Dialog } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/lib/auth";
import { isAppleRelayEmail } from "@/lib/appleRelay";
import { DELETE_ACCOUNT_ANCHOR } from "@/lib/healthConsent";
import { signOutDescription } from "@/lib/unsavedOnSignOut";

/** Apple manage-subscriptions deep-link. Works on iOS (opens
 *  Settings → Apple ID → Subscriptions) and on web (opens the
 *  App Store account page). Per Apple's official account-
 *  deletion guidance. */
const APPLE_MANAGE_SUBSCRIPTIONS_URL =
  "https://apps.apple.com/account/subscriptions";

/** RevenueCat's stores for a purchase made on the website (RevenueCat
 *  Billing, Paddle, a Stripe purchase sent to RevenueCat), as
 *  functions/lib/revenueCatEntitlement.js maps them to "stripe". */
const WEB_STORES = ["rc_billing", "paddle", "stripe"];
/** And for one made in the App Store. */
const APPLE_STORES = ["app_store", "mac_app_store"];

interface AccountSectionProps {
  user: User | null;
  signOut: () => Promise<void>;
  inline?: boolean;
}

/**
 * Return the list of providers we can reauth this user with —
 * intersection of `user.providerData` and our supported set.
 * Deduped by providerId so a user with multiple linked accounts
 * of the same type doesn't see duplicate buttons.
 */
function listSupportedProviders(user: User): SupportedReauthProviderId[] {
  const seen = new Set<string>();
  const out: SupportedReauthProviderId[] = [];
  for (const p of user.providerData) {
    if (!isSupportedReauthProvider(p.providerId)) continue;
    if (seen.has(p.providerId)) continue;
    seen.add(p.providerId);
    out.push(p.providerId);
  }
  return out;
}

/** A relay address in the "Re-enter password for <email>" line would be
 *  confusing (`appleRelay.ts`); a generic fallback shows instead. */
function displayEmail(user: User): string | null {
  const email = user.email;
  if (!email || isAppleRelayEmail(email)) return null;
  return email;
}

function providerLabel(providerId: SupportedReauthProviderId): string {
  switch (providerId) {
    case "password":
      return "Confirm with password";
    case "google.com":
      return "Confirm with Google";
    case "apple.com":
      return "Confirm with Apple";
  }
}

export default function AccountSection(props: AccountSectionProps) {
  // A second account must never inherit an accepted request, password, or
  // device-cleanup state from the previous account in this mounted route.
  return (
    <AccountSectionContent key={props.user?.uid ?? "signed-out"} {...props} />
  );
}

function AccountSectionContent({
  user,
  signOut,
  inline = false,
}: AccountSectionProps) {
  const { profile } = useAuth();
  const deletion = useAccountDeletionStatus(user?.uid);
  const [requestPending, setPending] = useState(false);
  const pending = !deletion.completed && (deletion.pending || requestPending);
  const completedFlight = useRef(false);
  const deviceCleanupStarted = useRef(false);
  // Sub1 R1A pin (b) P0b — presence of appleOriginalTransactionId
  // means the user purchased Pro via IAP at some point. Since
  // Apple has no admin-cancellation API, we surface a pre-deletion
  // warning + deep-link so the user knows billing continues until
  // they cancel via App Store settings.
  // One already cancelled there (the App Store's own record says it won't
  // renew) charges nothing more, so there is nothing to warn of. A record
  // that is missing or can't say still warns.
  const hasAppleSubscription =
    (!!profile?.appleOriginalTransactionId ||
      profile?.subscriptionSource === "ios_iap") &&
    !(
      APPLE_STORES.includes(profile?.revenueCat?.store ?? "") &&
      profile?.revenueCat?.willRenew === false
    );
  const [showAppleWarning, setShowAppleWarning] = useState(false);
  // A subscription bought on the website (RevenueCat Billing): deleting the
  // account does not cancel it, and Tropos has no way to from here, so it
  // kept renewing on a card for an account that no longer existed
  // (November 2026 security audit, item O3, in PR #3411). A legacy
  // Stripe Checkout subscription carries its own id and is cancelled by
  // the deletion itself (functions/lib/accountDeletionRetry.js).
  // Read from the RevenueCat record the server keeps: a website store, the
  // entitlement active and renewal on. A subscription already cancelled
  // (renewal off) renews no more, and a lifetime purchase never did, so
  // neither is warned about.
  const revenueCat = profile?.revenueCat;
  const hasWebSubscription =
    profile?.subscriptionTier === "pro" &&
    !profile?.stripeSubscriptionId &&
    revenueCat?.entitlementActive === true &&
    typeof revenueCat.store === "string" &&
    WEB_STORES.includes(revenueCat.store) &&
    revenueCat.willRenew !== false &&
    revenueCat.period !== null;
  const [showWebWarning, setShowWebWarning] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [password, setPassword] = useState("");
  const [reauthError, setReauthError] = useState<string | null>(null);
  const [modalState, dispatchModal] = useReducer(
    modalReducer,
    initialModalState
  );

  const inFlight = useRef(false);
  const signingOutRef = useRef(false);
  const openingPortalRef = useRef(false);
  const activeUser = useRef(user);
  useEffect(() => {
    activeUser.current = user;
    return () => {
      activeUser.current = null;
    };
  }, [user]);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [accountDeleted, setAccountDeleted] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [openingPortal, setOpeningPortal] = useState(false);
  const linkedProviders = user ? listSupportedProviders(user) : [];
  // Even a fresh session must obtain Apple's revocation credential. Linked
  // Apple accounts use Apple here so another provider cannot skip revocation.
  const usesApple = linkedProviders.includes("apple.com");
  const providers = usesApple ? ["apple.com" as const] : linkedProviders;
  const displayedEmail = user ? displayEmail(user) : null;
  const inReauthFlight = modalState.phase === "reauthenticating";
  const busy =
    inReauthFlight ||
    modalState.phase === "deleting" ||
    modalState.phase === "retrying" ||
    finishing ||
    signingOut;
  const showPasswordInput = providers.includes("password");

  const closeAndReset = () => {
    setShowDeleteModal(false);
    setPassword("");
    setReauthError(null);
    setDeleteError(null);
    dispatchModal({ type: "CANCEL_REAUTH" });
  };
  const dismiss = () => {
    if (!inFlight.current && !accountDeleted) closeAndReset();
  };
  const openDeletion = () => {
    dispatchModal({ type: "CANCEL_REAUTH" });
    setDeleteError(null);
    setShowDeleteModal(true);
  };
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);
  // Read as the question opens: what signing out deletes from this phone.
  const [signOutNote, setSignOutNote] = useState("");
  const safeSignOut = async () => {
    if (signingOutRef.current) return;
    if (user && activeUser.current?.uid !== user.uid) return;
    signingOutRef.current = true;
    setSigningOut(true);
    try {
      await signOut();
    } catch (error) {
      logger.error("AccountSection sign-out failed", error);
      // Offline is the usual reason: signing out first stops this phone
      // getting the account's notifications, which needs the server.
      toast.error(
        navigator.onLine === false
          ? "Signing out needs a connection, so this phone stops getting this account’s notifications. Try again when you’re online."
          : "Couldn’t sign out. Try again."
      );
    } finally {
      signingOutRef.current = false;
      setSigningOut(false);
    }
  };

  // Server deletion and device cleanup have different outcomes. A device
  // error must never turn a confirmed server deletion into a failure/retry
  // of the destructive call. Always attempt sign-out and await its result.
  const finishDeletion = async () => {
    if (!user || activeUser.current?.uid !== user.uid) return;
    setAccountDeleted(true);
    setPending(false);
    setFinishing(true);
    const cleanup = await Promise.allSettled([
      import("@/lib/pushNotifications").then((m) =>
        m.discardDeletedAccountPushState(user.uid)
      ),
      purgeFoodPhotos(user.uid),
      Promise.resolve().then(() => {
        // These three queues store the account ID on each row, not in
        // the key. Other accounts may still have unsynced work here.
        const cleared = removeKeysForUid(user.uid, [
          "tropos_offline_queue",
          "tropos.share.queue",
          "tropos.program.commandOutbox",
        ]);
        if (!cleared) throw new Error("Incomplete local account cleanup");
      }),
    ]);
    cleanup.forEach((result) => {
      if (result.status === "rejected") {
        logger.error("Deleted-account device cleanup failed", result.reason);
      }
    });
    if (activeUser.current?.uid !== user.uid) return;
    writeString("tropos.account_deleted", "1");
    if (cleanup.some((result) => result.status === "rejected")) {
      toast.error(
        "Account deleted. Some saved data on this device couldn’t be cleared.",
        {
          duration: 10000,
        }
      );
    } else {
      toast.success("Account deleted. Signing you out…", { duration: 4000 });
    }
    try {
      await signOut();
      closeAndReset();
    } catch (error) {
      logger.error("Deleted-account sign-out failed", error);
      setDeleteError(
        "Your account has been deleted. Sign-out didn’t finish. Try again."
      );
    } finally {
      setFinishing(false);
    }
  };

  const runDeleteAccount = async (isRetry: boolean): Promise<void> => {
    if (!user || activeUser.current?.uid !== user.uid) return;
    try {
      const result = await deleteAccount(user.uid);
      if (activeUser.current?.uid !== user.uid) return;
      if (result === "pending") {
        setPending(true);
        dispatchModal({ type: "CANCEL_REAUTH" });
        return;
      }
    } catch (err) {
      if (activeUser.current?.uid !== user.uid) return;
      const fe = err as {
        code?: string;
        details?: { reason?: string; errorCode?: string };
      } | null;
      const msg = err instanceof Error ? err.message : "";
      if (
        fe?.details?.reason === "executor-disabled" ||
        msg.includes("executor-disabled")
      ) {
        toast.error("Account deletion is temporarily paused. Try again later.");
        closeAndReset();
      } else if (
        fe?.details?.errorCode === "requires-recent-auth" ||
        msg.includes("Recent reauthentication required") ||
        msg.includes("requires-recent-login")
      ) {
        if (isRetry) {
          toast.error("Sign in again to delete your account.", {
            action: {
              label: "Sign out",
              onClick: () => {
                void safeSignOut();
              },
            },
            duration: 10000,
          });
          closeAndReset();
        } else {
          dispatchModal({ type: "REQUIRE_REAUTH" });
        }
      } else {
        logger.error("Account deletion failed", err);
        const message =
          fe?.details?.reason === "deletion-in-progress"
            ? "Deletion is already under way. You can close the app and check back later."
            : fe?.details?.errorCode === "token-revoked" ||
                fe?.code === "functions/unauthenticated"
              ? "Your session has expired. Sign out and back in, then retry account deletion."
              : fe?.code === "functions/deadline-exceeded" ||
                  fe?.code === "functions/unavailable"
                ? "Couldn’t confirm the deletion. Check your connection and retry. If it already started, it will finish in the background."
                : "Account cleanup couldn’t finish. Try deleting your account again. Your sign-in is kept until cleanup succeeds.";
        setDeleteError(message);
        dispatchModal({ type: "CANCEL_REAUTH" });
      }
      return;
    }
    await finishDeletion();
  };

  const handleReauth = async (
    provider: SupportedReauthProviderId
  ): Promise<void> => {
    if (!user || inFlight.current || modalState.phase !== "needs-reauth")
      return;
    inFlight.current = true;
    const failedAttempts = modalState.failedAttempts;
    setReauthError(null);
    dispatchModal({ type: "REAUTH_START", provider });
    try {
      if (provider === "password") await reauthWithPassword(user, password);
      else if (provider === "google.com") await reauthWithGoogle(user);
      else await reauthWithApple(user, { forDeletion: true });
      if (activeUser.current?.uid !== user.uid) return;
      setPassword("");
      dispatchModal({ type: "REAUTH_SUCCESS" });
      await runDeleteAccount(true);
    } catch (err) {
      if (activeUser.current?.uid !== user.uid) return;
      const code = String((err as { code?: string } | null)?.code ?? "");
      const msg = err instanceof Error ? err.message : "";
      if (isSignInCancelled(err)) {
        dispatchModal({ type: "REAUTH_CANCEL" });
        return;
      }
      logger.error("AccountSection reauth failed", err);
      if (failedAttempts + 1 >= 3) {
        toast.error(
          "Couldn’t verify your identity. Sign out and back in, then try again.",
          {
            action: {
              label: "Sign out",
              onClick: () => {
                void safeSignOut();
              },
            },
            duration: 10000,
          }
        );
        closeAndReset();
        return;
      }
      setReauthError(
        friendlyAuthError(
          code || msg,
          "Couldn’t confirm your identity. Use the same sign-in account and try again."
        )
      );
      dispatchModal({ type: "REAUTH_FAIL" });
    } finally {
      inFlight.current = false;
    }
  };

  const handleSubmitDelete = async () => {
    if (!user || inFlight.current || accountDeleted) return;
    haptic("heavy");
    inFlight.current = true;
    setDeleteError(null);
    if (usesApple) {
      dispatchModal({ type: "REQUIRE_REAUTH" });
      inFlight.current = false;
      return;
    }
    dispatchModal({ type: "DELETE_START" });
    try {
      await runDeleteAccount(false);
    } finally {
      inFlight.current = false;
    }
  };

  useEffect(() => {
    if (
      !user ||
      deviceCleanupStarted.current ||
      !(requestPending || (deletion.pending && deletion.confirmed))
    )
      return;
    deviceCleanupStarted.current = true;
    // The request is durably accepted and cannot be undone. Clear this
    // phone's private photos even if it closes before cloud cleanup finishes.
    void Promise.allSettled([
      import("@/lib/pushNotifications").then((m) =>
        m.discardDeletedAccountPushState(user.uid)
      ),
      purgeFoodPhotos(user.uid),
    ]).then((results) => {
      if (
        results.some((result) => result.status === "rejected") &&
        activeUser.current?.uid === user.uid
      ) {
        setDeleteError(
          "Your account is still being deleted. Some offline data couldn’t be cleared here. Removing the app will clear the rest."
        );
      }
    });
  }, [user, requestPending, deletion.pending, deletion.confirmed]);
  useEffect(() => {
    if (!deletion.completed || completedFlight.current || inFlight.current)
      return;
    completedFlight.current = true;
    void finishDeletion();
  });

  return (
    <>
      <AccordionSection
        inline={inline}
        icon={<LogOut className="size-5 text-primary" />}
        title="Sign out or delete"
        subtitle="Sign out, delete account"
      >
        <SettingsGroup>
          <SettingsRow
            icon={LogOut}
            label="Sign out"
            chevron={false}
            disabled={busy}
            onClick={() => {
              haptic("light");
              setSignOutNote(user ? signOutDescription(user.uid) : "");
              setConfirmingSignOut(true);
            }}
          />
        </SettingsGroup>

        {/* Set1: account deletion sits at the very bottom, muted-red text
            only, with no chevron or description and a bigger gap above.
            It had become a filled red button, the boldest thing on the
            page; the confirm steps behind it are unchanged. (Account
            Deletion: App Store Guideline 5.1.1(v).) */}
        <div id={DELETE_ACCOUNT_ANCHOR} className="pt-6">
          <SettingsGroup>
            <SettingsRow
              destructive
              label="Delete account"
              disabled={busy || accountDeleted}
              onClick={() => {
                haptic("warning");
                // P0b: route through the Apple-cancel warning when the
                // user has an IAP-originated subscription. Apple's API
                // doesn't expose admin cancellation; we must hand them
                // off to the App Store before purge.
                if (hasWebSubscription) {
                  setShowWebWarning(true);
                } else if (hasAppleSubscription) {
                  setShowAppleWarning(true);
                } else {
                  openDeletion();
                }
              }}
            />
          </SettingsGroup>
        </div>
      </AccordionSection>

      <ConfirmDialog
        open={confirmingSignOut}
        title="Sign out?"
        description={signOutNote}
        confirmLabel="Sign out"
        onConfirm={() => {
          setConfirmingSignOut(false);
          void safeSignOut();
        }}
        onCancel={() => setConfirmingSignOut(false)}
      />

      {/* P0b — Apple-subscription pre-deletion warning. Surfaces
          only when the profile carries `appleOriginalTransactionId`.
          Required by Apple's "Offering account deletion" guidance
          since standard IAP subs can't be cancelled via the
          App Store Server API. */}
      <Dialog
        open={showAppleWarning}
        onClose={() => setShowAppleWarning(false)}
        title="Cancel your App Store subscription first"
        description="Tropos can’t cancel your iOS subscription for you, because Apple bills your account directly. Open subscription settings to cancel before deleting your account, or delete anyway and continue to be charged until you cancel. If you’ve already cancelled, you won’t be charged again."
        role="alertdialog"
      >
        {/* All three on the primitive. They were three bespoke class
            strings landing at 44px, 42px and 36px — two of them under the
            floor, in a dialog whose whole job is to make the user pause and
            choose deliberately. `destructive-tinted` for "Delete anyway"
            rather than filled red: it does not delete, it advances to the
            final confirmation, which is precisely the gated-danger case
            that variant documents. */}
        <div className="space-y-2">
          <Button
            variant="primary"
            fullWidth
            onClick={() => {
              window.open(
                APPLE_MANAGE_SUBSCRIPTIONS_URL,
                "_blank",
                "noopener,noreferrer"
              );
            }}
          >
            Open subscription settings
          </Button>
          <Button
            variant="destructive-tinted"
            fullWidth
            onClick={() => {
              setShowAppleWarning(false);
              openDeletion();
            }}
          >
            Delete anyway
          </Button>
          <Button
            variant="ghost"
            fullWidth
            onClick={() => setShowAppleWarning(false)}
          >
            Cancel
          </Button>
        </div>
      </Dialog>

      {/* A website subscription's warning, as the Apple one above: deleting
          the account leaves it renewing until the person cancels it. */}
      <Dialog
        open={showWebWarning}
        onClose={() => setShowWebWarning(false)}
        title="Cancel your website subscription first"
        description="Deleting your account doesn’t cancel the subscription you bought on the website. Cancel it first, or it keeps renewing."
        role="alertdialog"
      >
        <div className="space-y-2">
          <Button
            variant="primary"
            fullWidth
            loading={openingPortal}
            onClick={async () => {
              if (openingPortalRef.current) return;
              openingPortalRef.current = true;
              setOpeningPortal(true);
              try {
                const { openWebSubscription } =
                  await import("@/lib/purchaseProvider");
                const result = await openWebSubscription();
                if (!result.ok) toast.error(result.error);
              } catch (err) {
                logger.error("AccountSection openWebSubscription failed", err);
                toast.error(
                  "Couldn’t open subscription management. Try again."
                );
              } finally {
                openingPortalRef.current = false;
                setOpeningPortal(false);
              }
            }}
          >
            Manage subscription
          </Button>
          <Button
            variant="destructive-tinted"
            fullWidth
            onClick={() => {
              setShowWebWarning(false);
              // An older App Store purchase on the same account has its
              // own warning, which still applies.
              if (hasAppleSubscription) setShowAppleWarning(true);
              else openDeletion();
            }}
          >
            Delete anyway
          </Button>
          <Button
            variant="ghost"
            fullWidth
            onClick={() => setShowWebWarning(false)}
          >
            Cancel
          </Button>
        </div>
      </Dialog>

      <Dialog
        open={showDeleteModal || pending || deletion.completed}
        onClose={dismiss}
        closeOnBackdrop={!busy && !accountDeleted}
        closeOnEscape={!busy && !accountDeleted}
        title={
          accountDeleted
            ? "Account deleted"
            : pending
              ? "Account deletion in progress"
              : inReauthFlight || modalState.phase === "needs-reauth"
                ? "Confirm it’s you"
                : "Delete account"
        }
        size="md"
        role="alertdialog"
      >
        <div className="space-y-4" aria-busy={busy}>
          {deleteError && (
            <p role="alert" className="text-sm text-destructive-strong">
              {deleteError}
            </p>
          )}
          {accountDeleted ? (
            <Button fullWidth loading={finishing} onClick={finishDeletion}>
              {finishing ? "Signing out…" : "Try signing out again"}
            </Button>
          ) : pending ? (
            <div className="space-y-4">
              <p role="status" className="text-sm text-muted-foreground">
                Your deletion request has been saved. Cleanup continues on the
                server, including automatic retries if a service is unavailable.
                You can close the app. Your sign-in is removed after cleanup
                completes.
              </p>
              {deletion.supportCode && (
                <p className="text-sm text-muted-foreground">
                  Support reference: {deletion.supportCode}
                </p>
              )}
              <Button variant="outline" fullWidth onClick={safeSignOut}>
                Sign out
              </Button>
              <a
                href="mailto:support@troposfit.com"
                className="min-h-11 flex items-center justify-center text-sm underline"
              >
                Contact support
              </a>
            </div>
          ) : modalState.phase === "confirm" ||
            modalState.phase === "deleting" ? (
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                void handleSubmitDelete();
              }}
            >
              <p className="text-sm text-muted-foreground">
                This permanently deletes your account, workouts, meals, runs,
                photos, and public social content. Limited billing and safety
                records are retained for their stated periods in our privacy
                policy. This cannot be undone. To keep your history, export a
                Tropos backup first. It doesn’t hold your photos, goals, plan or
                posts, so save any progress photos you want to your phone.
              </p>
              {busy && (
                <p role="status" className="text-sm text-muted-foreground">
                  Removing your data. Larger accounts can take several minutes.
                  You can close the app while this finishes.
                </p>
              )}
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  className="flex-1"
                  onClick={dismiss}
                  disabled={busy}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="destructive"
                  className="flex-1"
                  loading={busy}
                >
                  {busy ? "Deleting…" : "Delete account"}
                </Button>
              </div>
            </form>
          ) : modalState.phase === "needs-reauth" || inReauthFlight ? (
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (showPasswordInput) void handleReauth("password");
              }}
            >
              <p className="text-sm text-muted-foreground">
                Confirm your identity{" "}
                {displayedEmail ? `for ${displayedEmail}` : "for this account"}{" "}
                to finish deleting your account.
              </p>
              {usesApple && (
                <p className="text-sm text-muted-foreground">
                  This also disconnects Sign in with Apple from Tropos.
                </p>
              )}
              {reauthError && (
                <p role="alert" className="text-sm text-destructive-strong">
                  {reauthError}
                </p>
              )}
              {showPasswordInput && (
                <input
                  type="password"
                  autoComplete="current-password"
                  aria-label="Current password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Password"
                  disabled={busy}
                  className="ds-input text-base"
                />
              )}
              <div className="space-y-2">
                {providers.map((provider) => (
                  <Button
                    key={provider}
                    fullWidth
                    type={provider === "password" ? "submit" : "button"}
                    onClick={
                      provider === "password"
                        ? undefined
                        : () => {
                            void handleReauth(provider);
                          }
                    }
                    disabled={busy || (provider === "password" && !password)}
                    loading={inReauthFlight && modalState.provider === provider}
                  >
                    {inReauthFlight && modalState.provider === provider
                      ? "Confirming…"
                      : providerLabel(provider)}
                  </Button>
                ))}
                {providers.length === 0 && (
                  <>
                    <p className="text-sm text-muted-foreground">
                      Sign out, then sign in with your usual provider and return
                      here to delete your account.
                    </p>
                    <Button fullWidth onClick={safeSignOut}>
                      Sign out to confirm
                    </Button>
                  </>
                )}
              </div>
              <Button
                variant="outline"
                fullWidth
                onClick={dismiss}
                disabled={busy}
              >
                Cancel
              </Button>
            </form>
          ) : (
            <div role="status" className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Identity confirmed. Removing your data. Larger accounts can take
                several minutes. You can close the app; cleanup continues on the
                server.
              </p>
              <div className="flex justify-center py-3">
                <Spinner size="md" label="Deleting account" />
              </div>
            </div>
          )}
        </div>
      </Dialog>
    </>
  );
}
