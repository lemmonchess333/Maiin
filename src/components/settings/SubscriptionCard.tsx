import { useNavigate } from "react-router-dom";
import { Crown } from "lucide-react";
import { useSubscription } from "@/lib/subscription";
import { useAuth } from "@/lib/auth";
import { runningTrial, trialEndDayText } from "@/lib/subscriptionTrial";
import { storePlanLine } from "@/lib/storeSubscription";
import { SettingsGroup, SettingsRow } from "./SettingsList";

/**
 * The plan and its status, on Account, opening the Pro page.
 *
 * It was the one button on Settings → Subscription, a page whose two rows
 * both opened the Pro page for a free account. Trim1 call 7 (the owner, 11
 * November 2026: "streamline all") put it on Account; the Settings list's
 * Account row carries the plan as its value, as the Subscription row did.
 */
export default function SubscriptionCard() {
  const navigate = useNavigate();
  const { isInTrial, trialDaysLeft, tier } = useSubscription();
  const { profile } = useAuth();
  // A store trial in progress (Sub1, STATUS 2026-10-06): say when it ends.
  const storeTrial =
    tier === "pro"
      ? runningTrial(profile?.subscriptionTrial, new Date())
      : null;
  const trialEnds = storeTrial ? trialEndDayText(storeTrial) : null;

  const statusLabel =
    tier === "pro"
      ? trialEnds
        ? storeTrial?.willRenew
          ? `Free until ${trialEnds}`
          : `Pro until ${trialEnds}`
        : (storePlanLine(profile, new Date()) ?? "All Pro features")
      : isInTrial
        ? `${trialDaysLeft} day${trialDaysLeft !== 1 ? "s" : ""} left`
        : "See what Pro adds";

  return (
    <SettingsGroup>
      <SettingsRow
        icon={Crown}
        label={
          tier === "pro"
            ? trialEnds
              ? "Pro trial"
              : "Pro"
            : isInTrial
              ? "Pro trial"
              : "Upgrade to Pro"
        }
        description={statusLabel}
        onClick={() => navigate("/upgrade?from=settings")}
      />
    </SettingsGroup>
  );
}
