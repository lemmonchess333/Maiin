/**
 * ActivityNotificationsGroup — a switch per kind of activity notification
 * (S3: props and comments on, new followers off, no prompt to turn more
 * on).
 *
 * The server reads the same map (createNotification) and writes nothing for
 * a kind that is off, so a switch here stops the notification itself, not
 * just its row in the list. This replaced a list of every type under
 * "Individual controls are not available yet".
 *
 * The same switches decide the pushes from people (App1 Q18,
 * functions/lib/socialPush.js): a comment, a follow request, an invite
 * joined, a league result and a meet-up's reminder (Run27 call 10, under
 * Circles) also come to the phone when the account takes push, and props
 * once a day at 19:00, as its row says. On a phone that will not let
 * Tropos notify they all still show under the bell, so these switches stay
 * bright and the heading says where they show.
 */
import { useRef, useState } from "react";
import { useNotificationPermission } from "@/hooks/useNotificationPermission";
import { useAuth } from "@/lib/auth";
import { Toggle } from "@/components/ui/Toggle";
import HeldNote from "@/components/settings/HeldNote";
import { SettingsGroup, SettingsRow } from "@/components/settings/SettingsList";
import {
  resolvedNotificationPreferences,
  type NotificationCategory,
} from "@/lib/notificationPreferences";
import { track as trackSettingsEvent } from "@/lib/settingsAnalytics";
import { haptic } from "@/lib/haptic";

const ROWS: {
  category: NotificationCategory;
  label: string;
  description?: string;
}[] = [
  {
    category: "kudos",
    label: "Props",
    description: "On your shared sessions. To your phone once a day, at 19:00",
  },
  { category: "comments", label: "Comments" },
  {
    category: "follows",
    label: "New followers",
    description: "When anyone can follow you",
  },
  {
    category: "followRequests",
    label: "Follow requests",
    description: "When someone asks to follow you, or accepts your request",
  },
  {
    category: "circles",
    label: "Circles",
    description: "Meet-ups, cheers, milestones and new members",
  },
  {
    category: "spaces",
    label: "Spaces",
    description: "Props and comments on your posts",
  },
  {
    category: "invites",
    label: "Invites",
    description: "When someone joins from it",
  },
  {
    category: "leagues",
    label: "Leagues",
    description: "Your result each Monday",
  },
];

export default function ActivityNotificationsGroup() {
  const { profile, updateProfile } = useAuth();
  const { permission } = useNotificationPermission();
  const bellOnly = permission === "denied";
  /* What the switches show while a save is in flight. Cleared when the
     latest save settles: on success the profile holds the same map, on a
     failure the profile still holds the old one (and updateProfile says
     it could not save). */
  const [pending, setPending] = useState<Record<
    NotificationCategory,
    boolean
  > | null>(null);
  const latest = useRef(0);

  if (!profile) return null;
  const current =
    pending ?? resolvedNotificationPreferences(profile.notificationPreferences);

  async function flip(category: NotificationCategory) {
    // The whole map, defaults filled in, so what is stored is what the
    // person saw.
    const next = { ...current, [category]: !current[category] };
    const mine = ++latest.current;
    setPending(next);
    haptic("light");
    trackSettingsEvent("settings_toggle_changed", {
      toggle: "activity_notification",
      value: `${category}:${next[category] ? "on" : "off"}`,
    });
    await updateProfile({ notificationPreferences: next });
    if (latest.current === mine) setPending(null);
  }

  return (
    <SettingsGroup
      title="Activity"
      action={<HeldNote held={bellOnly}>Under the bell only</HeldNote>}
      footer={
        bellOnly
          ? "These still show under the bell on Social."
          : "These show under the bell on Social. With notifications on, comments, follow requests, invites, league results and meet-up reminders also come to your phone."
      }
    >
      {ROWS.map((row) => (
        <SettingsRow
          key={row.category}
          label={row.label}
          description={
            bellOnly && row.category === "kudos"
              ? "On your shared sessions"
              : row.description
          }
          trailing={
            <Toggle
              label={row.label}
              checked={current[row.category]}
              onChange={() => void flip(row.category)}
            />
          }
        />
      ))}
    </SettingsGroup>
  );
}
