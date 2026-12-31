import { useEffect, useRef, useState } from "react";
import { Bell, BellOff, CalendarDays, Medal, Trophy } from "lucide-react";
import { FoodIcon, LiftIcon, StreakIcon } from "@/components/icons/TroposIcons";
import AttentionCard from "@/components/ui/AttentionCard";
import { Banner } from "@/components/ui/Banner";
import { Toggle } from "@/components/ui/Toggle";
import { haptic } from "@/lib/haptic";
import { track as trackSettingsEvent } from "@/lib/settingsAnalytics";
import AccordionSection from "@/components/AccordionSection";
import {
  requestNotificationPermission,
  type PendingNotification,
} from "@/lib/notifications";
import { toast } from "@/lib/toast";
import type { MealReminders } from "@/hooks/useMealReminders";
import type { WorkoutReminders } from "@/hooks/useWorkoutReminders";
import {
  type ReminderDelivery,
  type ReviewReminderChoice,
  type StreakReminderChoice,
} from "@/lib/reminderChoices";
import { OFF_KEPT_HERE } from "@/lib/localReminderChoice";
import { pushTurnedOn, type PushOnlyType } from "@/lib/pushConsent";
import { useUid } from "@/lib/auth";
import { useNextReminder } from "@/hooks/useNextReminder";
import { useNotificationPermission } from "@/hooks/useNotificationPermission";
import { usePushSettings } from "@/hooks/usePushSettings";
import {
  isPushSupported,
  isRemotePushOffered,
  requestRemotePushPermission,
  registerDeviceToken,
} from "@/lib/pushNotifications";
import { logger } from "@/lib/logger";
import { Button } from "@/components/ui/Button";
import { SettingsGroup, SettingsRow } from "@/components/settings/SettingsList";
import {
  MealTimesSheet,
  StreakTimeSheet,
  WorkoutTimeSheet,
} from "@/components/settings/ReminderTimesSheet";
import HeldNote from "@/components/settings/HeldNote";
import { isNativePlatform } from "@/lib/platform";

/** The kinds only the server can send, each with no time and no phone
 *  copy, so each is one switch that needs push. */
const PUSH_ONLY_ROWS: readonly {
  type: PushOnlyType;
  icon: typeof Bell;
  label: string;
  description: string;
}[] = [
  {
    type: "badge",
    icon: Medal,
    label: "Badge unlocked",
    description: "As you earn one",
  },
  {
    type: "challenges",
    icon: Trophy,
    label: "Monthly challenges",
    description: "Near the start of each month",
  },
  {
    type: "challengeReminders",
    icon: Bell,
    label: "Challenge reminders",
    description: "In the last three days of one you joined",
  },
];

/** "08:00, 12:30, 18:30": the meals that have a reminder, in the day's
 *  order. */
function mealTimes({ breakfast, lunch, dinner }: MealReminders): string {
  const times = [breakfast, lunch, dinner]
    .filter((meal) => meal.enabled)
    .map((meal) => meal.time);
  return times.length > 0 ? times.join(", ") : "No meal chosen";
}

interface ReminderStatus {
  loading: boolean;
  failed: boolean;
  saving: boolean;
  retry: () => void;
}

interface NotificationsSectionProps {
  mealStatus?: ReminderStatus;
  workoutStatus?: ReminderStatus;
  mealReminders: MealReminders;
  updateMealReminders: (data: Partial<MealReminders>) => Promise<void>;
  workoutReminders: WorkoutReminders;
  updateWorkoutReminders: (data: Partial<WorkoutReminders>) => Promise<void>;
  /** The evening reminder's one switch and time (`streakReminderChoice`). */
  streakReminder: StreakReminderChoice;
  updateStreakReminder: (data: Partial<StreakReminderChoice>) => Promise<void>;
  /** The streak's and review's choices are still being read. */
  remindersLoading?: boolean;
  /** Monday's "Your week, reviewed" (useReviewReminder). */
  reviewReminder?: ReviewReminderChoice;
  updateReviewReminder?: (data: Partial<ReviewReminderChoice>) => Promise<void>;
  inline?: boolean;
}

/**
 * Settings → Notifications: one switch and one time per reminder (App1
 * Q26). Which channel a reminder goes by is the app's call
 * (`reminderDelivery`, `lib/reminderChoices.ts`), so there is no push
 * switch: turning on a reminder push can carry, on a device that can take
 * push, sets push up (`setUpPush`), and the server then sends it at the
 * same time instead of the phone. The kinds only the server can send
 * (badges, monthly challenges) keep a switch each.
 *
 * A reminder is one row: its times under its name, a tap to change them,
 * and its switch (§14ba). While the phone will not let Tropos notify and a
 * reminder is on, one card at the top says so and how to put it right, and
 * the switches keep their place and go quiet: a switch that looked on said
 * something would arrive.
 */
export default function NotificationsSection({
  mealStatus,
  workoutStatus,
  mealReminders,
  updateMealReminders,
  workoutReminders,
  updateWorkoutReminders,
  streakReminder,
  updateStreakReminder,
  remindersLoading = false,
  reviewReminder,
  updateReviewReminder,
  inline = false,
}: NotificationsSectionProps) {
  // The push settings at `users/{uid}/settings/push` (#969): whether push
  // carries the streak and review reminders (`enabled`), and the push-only
  // kinds' switches, which each server sender reads through
  // `mayTargetUserConsent` (functions/lib/pushConsent.js).
  const uid = useUid();
  const {
    consent: pushConsent,
    update: updatePushConsent,
    loading: pushLoading,
  } = usePushSettings();
  const [pushBusy, setPushBusy] = useState(false);
  const pushBusyRef = useRef(false);
  // Old native binaries without FirebaseMessaging keep every reminder on
  // the phone; push is set up only where the delivery channel exists.
  const pushOffered = isRemotePushOffered();

  // Push is set up through iOS's sheet and a registration, and a switch can
  // be turned in the meantime: what is saved then is how they stand then.
  const latest = useRef({ streakReminder, reviewReminder });
  useEffect(() => {
    latest.current = { streakReminder, reviewReminder };
  }, [streakReminder, reviewReminder]);

  /** "refused" is the phone's own answer, put right in its settings; with
   *  no signal the phone's settings have nothing to put right. */
  const setUpPush = async (
    asked: Partial<Record<PushOnlyType, boolean>> = {}
  ): Promise<"saved" | "refused" | "failed"> => {
    if (!uid || !pushOffered || pushLoading) return "failed";
    try {
      if (pushConsent.enabled) {
        if (Object.keys(asked).length === 0) return "saved";
        return (await updatePushConsent(asked)) ? "saved" : "failed";
      }
      if (!(await isPushSupported())) return "failed";
      if (!(await requestRemotePushPermission())) return "refused";
      const registered = await registerDeviceToken(uid);
      if (!registered.ok) {
        logger.warn("[Notifications] push could not be set up", registered);
        return registered.reason === "no-permission" ? "refused" : "failed";
      }
      await updateStreakReminder({
        enabled: latest.current.streakReminder.enabled,
        time: latest.current.streakReminder.time,
      });
      if (latest.current.reviewReminder && updateReviewReminder)
        await updateReviewReminder({
          enabled: latest.current.reviewReminder.enabled,
        });
      return (await updatePushConsent(pushTurnedOn(asked)))
        ? "saved"
        : "failed";
    } catch (err) {
      logger.warn("[Notifications] push could not be set up", err);
      return "failed";
    }
  };

  const { permission, refresh: refreshPermission } =
    useNotificationPermission();
  const nextReminder = useNextReminder(permission);
  /** The reminder whose times are open. */
  const [editing, setEditing] = useState<"meals" | "workout" | "streak" | null>(
    null
  );
  const closeTimes = () => setEditing(null);

  const saveMeal = async (update: Partial<MealReminders>) => {
    try {
      await updateMealReminders(update);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Couldn’t save reminder settings. Try again."
      );
    }
  };
  const saveWorkoutReminders = async (update: Partial<WorkoutReminders>) => {
    try {
      await updateWorkoutReminders(update);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Couldn’t save reminder settings. Try again."
      );
    }
  };
  /** Why a switch did not save: said as it is when Off holds here. */
  const switchFailed = (error: unknown) =>
    toast.error(
      error instanceof Error && error.message === OFF_KEPT_HERE
        ? OFF_KEPT_HERE
        : "Couldn’t save reminder settings. Try again."
    );
  const mealUnread = !!(mealStatus?.loading || mealStatus?.failed);
  const workoutUnread = !!(workoutStatus?.loading || workoutStatus?.failed);

  const streakReminderOn = streakReminder.enabled;
  const anyReminderOn =
    mealReminders.enabled || workoutReminders.enabled || streakReminderOn;
  const held = permission === "denied" && anyReminderOn;
  /* The review's notification is on by default for anyone who has allowed
     notifications (Mob2 call 10), so its switch reads on only once they
     have, or while it is held with the rest: a switch never looks on while
     nothing can arrive. It does not raise the card by itself, which is for
     reminders the person turned on. */
  const reviewReminderOn =
    !!reviewReminder?.enabled && (permission === "granted" || held);

  return (
    <AccordionSection
      inline={inline}
      icon={<Bell className="size-5 text-primary" />}
      title="Notifications"
      subtitle="Meal, workout, review and streak reminders"
    >
      {(mealStatus?.failed || workoutStatus?.failed) && (
        <Banner
          variant="neutral"
          title="Reminder settings unavailable"
          description="Try again to change meal or workout reminders."
          action={
            <Button
              variant="ghost"
              onClick={() => {
                if (mealStatus?.failed) mealStatus.retry();
                if (workoutStatus?.failed) workoutStatus.retry();
              }}
            >
              Try again
            </Button>
          }
        />
      )}
      {/* Here only while a reminder is on and the phone is stopping it, and
          for the moment it comes right: a switch that says on while nothing
          arrives fails in silence. */}
      <AttentionCard
        state={
          held
            ? "waiting"
            : permission === "granted" && anyReminderOn
              ? "done"
              : "none"
        }
        icon={BellOff}
        title="Reminders on hold"
        detail="Your reminder times are saved."
        doneTitle="Reminders are back on"
        doneDetail={nextReminder ?? "They’ll arrive at the times you set."}
        actions={
          isNativePlatform() && (
            <Button
              onClick={() => {
                haptic("light");
                void import("@/lib/healthKit").then((mod) =>
                  mod.openHealthSettings()
                );
              }}
            >
              Open iPhone Settings
            </Button>
          )
        }
      >
        {isNativePlatform()
          ? "Notifications are off for Tropos on this iPhone."
          : "Notifications are off for Tropos in this browser. You can allow them in its settings for this site."}
      </AttentionCard>

      {/* One Reminders group: a row each, with its times under its name. A
          heading over each one repeated its only switch. */}
      <SettingsGroup title="Reminders" action={<HeldNote held={held} />}>
        <SettingsRow
          icon={FoodIcon}
          tone="nutrition"
          label="Meals"
          description={
            mealReminders.enabled
              ? mealTimes(mealReminders)
              : "Breakfast, lunch and dinner"
          }
          disabled={mealUnread}
          onClick={
            mealReminders.enabled ? () => setEditing("meals") : undefined
          }
          trailing={
            <Toggle
              held={held}
              checked={mealReminders.enabled}
              label="Toggle meal reminders"
              disabled={
                mealStatus?.loading ||
                mealStatus?.failed ||
                (mealStatus?.saving && !mealReminders.enabled)
              }
              onChange={async () => {
                haptic("light");
                const next = !mealReminders.enabled;
                trackSettingsEvent("settings_toggle_changed", {
                  toggle: "meal_reminders",
                  value: next,
                });
                if (next) {
                  /* Route via lib/notifications.requestNotificationPermission
                   so iOS Capacitor triggers a native LocalNotifications
                   prompt rather than the WebView Notification API
                   (which doesn't surface an iOS system prompt). */
                  const granted = await requestNotificationPermission();
                  refreshPermission();
                  if (!granted) {
                    toast.error(
                      "Allow notifications in your device settings to turn this on."
                    );
                    return;
                  }
                }
                await saveMeal({ enabled: next });
              }}
            />
          }
        />

        <SettingsRow
          icon={LiftIcon}
          tone="lifting"
          label="Workouts"
          description={
            workoutReminders.enabled
              ? `${workoutReminders.time} on training days`
              : "On training days"
          }
          disabled={workoutUnread}
          onClick={
            workoutReminders.enabled ? () => setEditing("workout") : undefined
          }
          trailing={
            <Toggle
              held={held}
              checked={workoutReminders.enabled}
              label="Toggle workout reminders"
              disabled={
                workoutStatus?.loading ||
                workoutStatus?.failed ||
                (workoutStatus?.saving && !workoutReminders.enabled)
              }
              onChange={async () => {
                haptic("light");
                const next = !workoutReminders.enabled;
                trackSettingsEvent("settings_toggle_changed", {
                  toggle: "workout_reminders",
                  value: next,
                });
                if (next) {
                  /* Route via lib/notifications.requestNotificationPermission
                   so iOS Capacitor triggers a native LocalNotifications
                   prompt rather than the WebView Notification API
                   (which doesn't surface an iOS system prompt). */
                  const granted = await requestNotificationPermission();
                  refreshPermission();
                  if (!granted) {
                    toast.error(
                      "Allow notifications in your device settings to turn this on."
                    );
                    return;
                  }
                }
                await saveWorkoutReminders({ enabled: next });
              }}
            />
          }
        />

        {/* Streak: one switch and one time (App1 Q26). From the phone, or by
          push when push carries it, at the same hour. */}
        <SettingsRow
          icon={StreakIcon}
          tone="lifting"
          label="Streak"
          description={
            streakReminderOn
              ? `${streakReminder.time} if you haven’t logged`
              : "If you haven’t logged today"
          }
          disabled={remindersLoading}
          onClick={streakReminderOn ? () => setEditing("streak") : undefined}
          trailing={
            <Toggle
              held={held}
              checked={streakReminderOn}
              label="Toggle streak reminder"
              disabled={remindersLoading}
              onChange={async () => {
                haptic("light");
                const next = !streakReminderOn;
                try {
                  if (next) {
                    /* The native LocalNotifications permission is the one
                     an iPhone also uses for push. Never show an enabled
                     switch after a denied system request. */
                    const granted = await requestNotificationPermission();
                    refreshPermission();
                    if (!granted) {
                      toast.error(
                        "Allow notifications in your device settings to turn this on."
                      );
                      return;
                    }
                    // Push carries it where this device can take push.
                    await setUpPush();
                  }
                  await updateStreakReminder({ enabled: next });
                  trackSettingsEvent("settings_toggle_changed", {
                    toggle: "streak_reminder",
                    value: next,
                  });
                } catch (error) {
                  switchFailed(error);
                }
              }}
            />
          }
        />

        {/* The Monday review (Mob2 call 10): on unless turned off, and
          only sent when a review is waiting. One switch: from the phone,
          or by push when push carries it, at the same 09:00 (App1 Q26). */}
        {reviewReminder && updateReviewReminder && (
          <SettingsRow
            icon={CalendarDays}
            label="Weekly review"
            description="Monday at 09:00"
            trailing={
              <Toggle
                held={held}
                checked={reviewReminderOn}
                label="Toggle weekly review notification"
                disabled={remindersLoading}
                onChange={async () => {
                  haptic("light");
                  const next = !reviewReminderOn;
                  try {
                    if (next) {
                      // As the streak's switch: never on after a refusal.
                      const granted = await requestNotificationPermission();
                      refreshPermission();
                      if (!granted) {
                        toast.error(
                          "Allow notifications in your device settings to turn this on."
                        );
                        return;
                      }
                      // Push carries it where this device can take push.
                      await setUpPush();
                    }
                    await updateReviewReminder({ enabled: next });
                    trackSettingsEvent("settings_toggle_changed", {
                      toggle: "review_reminder",
                      value: next,
                    });
                  } catch (error) {
                    switchFailed(error);
                  }
                }}
              />
            }
          />
        )}
      </SettingsGroup>

      {/* The kinds only the server can send (#969): a switch each, shown
          where this device can take push. Turning one on sets push up;
          each sender checks its flag (mayTargetUserConsent in
          functions/lib/pushConsent.js). */}
      {pushOffered && (
        <SettingsGroup
          title="Badges and challenges"
          action={<HeldNote held={held} />}
          footer={
            !isNativePlatform()
              ? "On iPhone, add Tropos to your Home Screen in Safari, then open it from that icon to get these."
              : undefined
          }
        >
          {PUSH_ONLY_ROWS.map(({ type, icon, label, description }) => (
            <SettingsRow
              key={type}
              icon={icon}
              label={label}
              description={description}
              trailing={
                <Toggle
                  held={held}
                  checked={pushConsent.enabled && pushConsent[type]}
                  label={`Toggle ${label} push`}
                  disabled={pushLoading || pushBusy || remindersLoading}
                  onChange={async () => {
                    if (pushBusyRef.current || pushBusy || pushLoading) return;
                    pushBusyRef.current = true;
                    haptic("light");
                    setPushBusy(true);
                    const next = !(pushConsent.enabled && pushConsent[type]);
                    try {
                      const outcome = await setUpPush({ [type]: next });
                      if (outcome === "saved") {
                        trackSettingsEvent("settings_toggle_changed", {
                          toggle: `push_${type}`,
                          value: next,
                        });
                        return;
                      }
                      refreshPermission();
                      toast.error(
                        outcome === "refused"
                          ? "Allow notifications for Tropos in your device settings, then try again."
                          : "Couldn’t save notification settings. Try again when you’re online."
                      );
                    } finally {
                      pushBusyRef.current = false;
                      setPushBusy(false);
                    }
                  }}
                />
              }
            />
          ))}
        </SettingsGroup>
      )}

      <MealTimesSheet
        open={editing === "meals"}
        meals={mealReminders}
        disabled={mealUnread || !!mealStatus?.saving}
        onChange={(meal, change) => void saveMeal({ [meal]: change })}
        onClose={closeTimes}
      />
      <WorkoutTimeSheet
        open={editing === "workout"}
        time={workoutReminders.time}
        disabled={workoutUnread || !!workoutStatus?.saving}
        onChange={(time) => void saveWorkoutReminders({ time })}
        onClose={closeTimes}
      />
      <StreakTimeSheet
        open={editing === "streak"}
        time={streakReminder.time}
        disabled={remindersLoading}
        onChange={(time) => {
          void updateStreakReminder({ time }).catch(() => {
            toast.error("Couldn’t save reminder time. Try again.");
          });
        }}
        onClose={closeTimes}
      />
    </AccordionSection>
  );
}

/**
 * Per-reminder diagnostics strip. Surfaces:
 *   - "Next: <relative time>" when an OS-scheduled notification
 *     matches the category (or a tab-open caveat when on web).
 *   - For a reminder push carries (`delivery` "push"), that it arrives
 *     with the app closed: the server sends it, so the phone holds no
 *     schedule to show, and "No reminder is scheduled" would be false.
 *   - "Send test" button — fires a notification in +3s with stable
 *     ID per category so repeated taps replace rather than queue (a test
 *     push, for a reminder push carries).
 *
 * Lives at the top of each enabled-reminder block so users can
 * verify their device-level setup without waiting for the real
 * reminder fire-time.
 */
export function ReminderDiagnostics({
  next,
  formatNextFire,
  onTest,
  delivery = "local",
}: {
  next: PendingNotification | null;
  formatNextFire: (iso: string | null) => string | null;
  onTest: () => void;
  delivery?: ReminderDelivery;
}) {
  const relative =
    delivery === "local" && next ? formatNextFire(next.scheduleAt) : null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3 rounded-xl bg-card surface-flat">
      <div
        className={"min-w-[min(100%,8em)] flex-1 text-xs text-muted-foreground"}
      >
        {delivery === "push" ? (
          <span>Arrives even with the app closed.</span>
        ) : relative ? (
          <>
            Next:{" "}
            <span className="font-medium text-foreground">{relative}</span>
          </>
        ) : (
          // Empty pending list on web is the default state — explain
          // the actual behaviour so users don't think the reminder
          // is broken.
          <span>
            {isNativePlatform()
              ? "No reminder is scheduled."
              : "Reminders fire while this tab is open."}
          </span>
        )}
      </div>
      <Button variant="ghost" onClick={onTest} className="ml-auto shrink-0">
        Send test
      </Button>
    </div>
  );
}
