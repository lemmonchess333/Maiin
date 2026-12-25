import { useState } from "react";
import { KeyRound, CheckCircle2, MailWarning } from "lucide-react";
import type { User } from "firebase/auth";
import AccordionSection from "@/components/AccordionSection";
import { SettingsGroup, SettingsRow } from "./SettingsList";
import { Dialog } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { toast } from "@/lib/toast";
import { logger } from "@/lib/logger";
import { friendlyAuthError } from "@/lib/authErrors";
import { useEmailVerificationGate } from "@/hooks/useEmailVerificationGate";
import {
  sendVerificationEmail,
  resendVerificationErrorMessage,
  changePassword,
  requestEmailChange,
} from "@/lib/accountSecurity";

interface SecuritySectionProps {
  user: User | null;
  inline?: boolean;
}

const INPUT_CLASS = "ds-input text-base";

function oauthLabel(user: User): string | null {
  if (user.providerData.some((p) => p.providerId === "google.com"))
    return "Google";
  if (user.providerData.some((p) => p.providerId === "apple.com"))
    return "Apple";
  return null;
}

/**
 * Sign-in & security (account table-stakes pass, 2026-07): email
 * verification status + resend, change password, change email.
 *
 * Password/email changes are offered only to accounts with the "password"
 * provider — both reauth with the CURRENT password first (accountSecurity),
 * so `requires-recent-login` can't surface. OAuth-only users get a pointer
 * to the forgot-password flow, which mints a set-password link for any
 * account (adding the password provider).
 */
export default function SecuritySection({
  user,
  inline,
}: SecuritySectionProps) {
  const [dialog, setDialog] = useState<null | "password" | "email">(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sendingVerify, setSendingVerify] = useState(false);
  const [checkingVerify, setCheckingVerify] = useState(false);
  const { emailVerified, unchecked, recheck } = useEmailVerificationGate(user);
  // Until the launch has checked the stored account, "not verified" may only
  // be out of date, so neither is said.
  const unverified = !emailVerified && !unchecked;

  if (!user) return null;

  const hasPassword = user.providerData.some(
    (p) => p.providerId === "password"
  );
  const provider = oauthLabel(user);

  const closeDialog = () => {
    setDialog(null);
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setNewEmail("");
    setFormError("");
  };

  const handleResendVerification = async () => {
    setSendingVerify(true);
    try {
      await sendVerificationEmail();
      toast.success("Verification email sent. Check your inbox");
    } catch (err) {
      logger.error("[SecuritySection] resend verification failed", err);
      toast.error(resendVerificationErrorMessage(err));
    } finally {
      setSendingVerify(false);
    }
  };

  const handleVerifiedRefresh = async () => {
    setCheckingVerify(true);
    try {
      if (await recheck()) toast.success("Email verified");
      else toast.error("Not verified yet. Tap the link in the email first");
    } catch (err) {
      logger.error("[SecuritySection] verification check failed", err);
      toast.error(
        "Couldn’t check verification. Check your connection and try again."
      );
    } finally {
      setCheckingVerify(false);
    }
  };

  const handleChangePassword = async () => {
    setFormError("");
    if (newPassword.length < 6) {
      setFormError("New password must be at least 6 characters");
      return;
    }
    if (newPassword !== confirmPassword) {
      setFormError("New passwords don’t match");
      return;
    }
    setBusy(true);
    try {
      await changePassword(user, currentPassword, newPassword);
      toast.success("Password updated");
      closeDialog();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Something went wrong";
      setFormError(
        friendlyAuthError(msg, "Couldn’t change your password. Try again.")
      );
    } finally {
      setBusy(false);
    }
  };

  const handleChangeEmail = async () => {
    setFormError("");
    const email = newEmail.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      setFormError("Enter a valid email address");
      return;
    }
    if (email.toLowerCase() === (user.email ?? "").toLowerCase()) {
      setFormError("That’s already your email");
      return;
    }
    setBusy(true);
    try {
      await requestEmailChange(user, currentPassword, email);
      toast.success(`Confirmation sent to ${email}`);
      closeDialog();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Something went wrong";
      setFormError(
        friendlyAuthError(msg, "Couldn’t change your email. Try again.")
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <AccordionSection
        inline={inline}
        icon={<KeyRound className="size-5 text-primary" />}
        title="Sign-in & security"
        subtitle="Email, password"
      >
        {/* One group, the rows Set1 lists under Account & Security: the
            address with its verification state, then the two changes. */}
        <SettingsGroup title="Sign-in">
          {user.email && (
            <SettingsRow
              label="Email"
              /* An address has no break of its own: it wraps anywhere
                 rather than running past the card at larger text. */
              description={
                <span className="block [overflow-wrap:anywhere]">
                  {user.email}
                </span>
              }
              trailing={
                emailVerified ? (
                  <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-foreground">
                    <CheckCircle2
                      className="size-3.5 text-success-strong"
                      aria-hidden="true"
                    />
                    Verified
                  </span>
                ) : unverified ? (
                  <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-muted-foreground">
                    <MailWarning className="size-3.5" aria-hidden="true" />
                    Not verified
                  </span>
                ) : undefined
              }
            />
          )}
          {hasPassword && (
            <>
              <SettingsRow
                label="Change password"
                onClick={() => setDialog("password")}
              />
              <SettingsRow
                label="Change email"
                onClick={() => setDialog("email")}
              />
            </>
          )}
        </SettingsGroup>

        {user.email && unverified && (
          <div className="rounded-xl bg-card p-3 space-y-2 surface-flat">
            <p className="text-sm text-muted-foreground">
              Verify your email to post or comment. You can keep logging
              workouts and meals, and manage or delete your account while
              unverified.
            </p>
            <div className="flex gap-2">
              <Button
                variant="outline"
                className="flex-1"
                loading={sendingVerify}
                onClick={handleResendVerification}
              >
                Resend email
              </Button>
              <Button
                variant="ghost"
                className="flex-1"
                loading={checkingVerify}
                onClick={handleVerifiedRefresh}
              >
                I’ve verified
              </Button>
            </div>
          </div>
        )}

        {!hasPassword && (
          <p className="text-xs text-muted-foreground leading-relaxed px-1">
            You sign in with {provider ?? "an external provider"}. To add a
            password, use "Forgot password" on the sign-in screen and a
            set-password link arrives by email.
          </p>
        )}
      </AccordionSection>

      {/* Change password */}
      <Dialog
        open={dialog === "password"}
        onClose={busy ? () => {} : closeDialog}
        title="Change password"
        description="Enter your current password, then choose a new one."
      >
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy && currentPassword && newPassword && confirmPassword) {
              void handleChangePassword();
            }
          }}
        >
          <input
            type="password"
            autoComplete="current-password"
            placeholder="Current password"
            aria-label="Current password"
            disabled={busy}
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className={INPUT_CLASS}
          />
          <input
            type="password"
            autoComplete="new-password"
            placeholder="New password (min 6 characters)"
            aria-label="New password"
            disabled={busy}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className={INPUT_CLASS}
          />
          <input
            type="password"
            autoComplete="new-password"
            placeholder="Confirm new password"
            aria-label="Confirm new password"
            disabled={busy}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className={INPUT_CLASS}
          />
          {formError && (
            <p className="text-sm text-destructive-strong" role="alert">
              {formError}
            </p>
          )}
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              disabled={busy}
              onClick={closeDialog}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              className="flex-1"
              loading={busy}
              disabled={!currentPassword || !newPassword || !confirmPassword}
            >
              Update
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Change email */}
      <Dialog
        open={dialog === "email"}
        onClose={busy ? () => {} : closeDialog}
        title="Change email"
        description="We’ll send a link to the new address. Your sign-in email changes once you tap it."
      >
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy && newEmail && currentPassword) {
              void handleChangeEmail();
            }
          }}
        >
          <input
            type="email"
            autoComplete="email"
            placeholder="New email address"
            aria-label="New email address"
            disabled={busy}
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            className={INPUT_CLASS}
          />
          <input
            type="password"
            autoComplete="current-password"
            placeholder="Current password"
            aria-label="Current password"
            disabled={busy}
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className={INPUT_CLASS}
          />
          {formError && (
            <p className="text-sm text-destructive-strong" role="alert">
              {formError}
            </p>
          )}
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              disabled={busy}
              onClick={closeDialog}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              className="flex-1"
              loading={busy}
              disabled={!newEmail || !currentPassword}
            >
              Send confirmation
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
