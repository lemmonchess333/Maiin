/**
 * Home's ask to verify an email account's address.
 *
 * Email sign-ups verify after the plan, not before it: the link goes out
 * at sign-up, onboarding does not wait for it, and posts and comments open
 * once it is used (firestore.rules and the comment callables check the
 * claim; the compose sheets say so with VerifyEmailNotice). This is the one
 * place that asks without being asked.
 *
 * Shown only while the account needs it. It goes when the app sees the
 * address verified, which the App-level gate rechecks on every return to
 * the app, so tapping the link in Mail and coming back is enough. "Not now"
 * hides it for this account on this device; the compose sheets still ask.
 *
 * Whether to ask is settled before Home is drawn, once for each visit. While
 * the launch's check of the stored account is still on its way the answer may
 * be out of date, so that visit does not ask: a banner that arrived with the
 * check would push the cards under it down as a finger reached for them, and
 * one drawn before it asked people who had verified with the app closed.
 */
import { useLayoutEffect, useState } from "react";
import { Link } from "react-router-dom";
import { MailWarning } from "lucide-react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/lib/auth";
import { uncheckedSession } from "@/lib/authLaunch";
import { useEmailVerificationGate } from "@/hooks/useEmailVerificationGate";
import { useDismissOnce } from "@/hooks/useDismissOnce";
import {
  resendVerificationErrorMessage,
  sendVerificationEmail,
  verificationSendFailed,
} from "@/lib/accountSecurity";
import { toast } from "@/lib/toast";
import { logger } from "@/lib/logger";

const VERIFY_EMAIL_DISMISS_KEY = "home-verify-email-v1";

export default function VerifyEmailBanner() {
  const { user } = useAuth();
  const gate = useEmailVerificationGate(user);
  const uid = user?.uid ?? null;
  const mayBeOutOfDate = () => uid !== null && uncheckedSession() === uid;
  const [nextVisit, setNextVisit] = useState(mayBeOutOfDate);
  // Again each time Home comes back from behind another tab, before it paints,
  // and as the app is left, so it is in place for someone who only looks at
  // Home.
  useLayoutEffect(() => {
    const settle = () =>
      setNextVisit(uid !== null && uncheckedSession() === uid);
    settle();
    const onLeave = () => {
      if (document.visibilityState === "hidden") settle();
    };
    document.addEventListener("visibilitychange", onLeave);
    return () => document.removeEventListener("visibilitychange", onLeave);
  }, [uid]);
  const { dismissed, dismiss } = useDismissOnce(VERIFY_EMAIL_DISMISS_KEY);
  const [sending, setSending] = useState(false);
  const [checking, setChecking] = useState(false);
  // The link sign-up sent may not have gone; the banner said it had.
  const [unsent, setUnsent] = useState(() =>
    user ? verificationSendFailed(user.uid) : false
  );

  if (!gate.needsVerification || nextVisit || dismissed || !user?.email)
    return null;

  const resend = async () => {
    setSending(true);
    try {
      await sendVerificationEmail();
      setUnsent(false);
      toast.success("Verification email sent");
    } catch (err) {
      logger.error("[VerifyEmailBanner] resend failed", err);
      toast.error(resendVerificationErrorMessage(err));
    } finally {
      setSending(false);
    }
  };

  const confirm = async () => {
    setChecking(true);
    try {
      const verified = await gate.recheck();
      if (verified) toast.success("Email verified");
      else toast.error("Not verified yet. Open the link in the email first.");
    } catch (err) {
      logger.error("[VerifyEmailBanner] verification check failed", err);
      toast.error(
        "Couldn’t check verification. Check your connection and try again."
      );
    } finally {
      setChecking(false);
    }
  };

  return (
    <Banner
      variant="neutral"
      icon={<MailWarning className="size-4" />}
      title="Verify your email to post and comment"
      description={
        <>
          {unsent ? "Couldn’t send the link to " : "We sent a link to "}
          <strong className="font-medium text-foreground break-all">
            {user.email}
          </strong>
          {unsent ? ". Send it again below. " : ". "}
          Wrong address?{" "}
          <Link
            to="/settings/account"
            className="underline underline-offset-2 text-foreground"
          >
            Change your email
          </Link>
          .
        </>
      }
      action={
        <div className="flex flex-wrap gap-2">
          <Button
            size="md"
            variant="outline"
            loading={sending}
            onClick={resend}
          >
            {unsent ? "Send link" : "Resend link"}
          </Button>
          <Button
            size="md"
            variant="ghost"
            loading={checking}
            onClick={confirm}
          >
            I’ve verified
          </Button>
        </div>
      }
      onDismiss={dismiss}
      dismissLabel="Not now"
    />
  );
}
