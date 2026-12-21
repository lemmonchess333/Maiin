import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Bell } from "lucide-react";
import { Banner } from "@/components/ui/Banner";
import { Toggle } from "@/components/ui/Toggle";
import Select from "@/components/ui/Select";
import { haptic } from "@/lib/haptic";
import { track as trackSettingsEvent } from "@/lib/settingsAnalytics";
import AccordionSection from "@/components/AccordionSection";
import SectionHeading from "@/components/ui/SectionHeading";
import {
  getNotificationPermissionState,
  requestNotificationPermission,
  type NotificationPermissionState,
  type PendingNotification,
} from "@/lib/notifications";
import { toast } from "@/lib/toast";
import type { MealReminders } from "@/hooks/useMealReminders";
import type { WorkoutReminders } from "@/hooks/useWorkoutReminders";
import {
  STREAK_REMINDER_HOURS,
  type ReminderDelivery,
  type ReviewReminderChoice,
  type StreakReminderChoice,
} from "@/lib/reminderChoices";
import { pushTurnedOn, type PushOnlyType } from "@/lib/pushConsent";
import { useUid } from "@/lib/auth";
import { usePushSettings } from "@/hooks/usePushSettings";
import {
  isPushSupported,
  isRemotePushOffered,
  requestRemotePushPermission,
  registerDeviceToken,
} from "@/lib/pushNotifications";
import { logger } from "@/lib/logger";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import { isNativePlatform } from "@/lib/platform";

/* A row's control (switch, time field, button) drops under its label,
   at the right, once the label would be narrower than 8em: at double
   text on a 320px phone a switch beside it left a column too narrow for
   one word, and a time field ran off the screen. At the designed size
   every row is one line, as before. The rows are `SettingsRow`'s own
   measure in one card with hairlines between them (`GROUP`), as Activity
   under them and every other Settings page are (Set1); each was a card of
   its own until 21 December 2026, seven of them at two different gaps. */
const ROW =
  "flex min-h-[52px] flex-wrap items-center gap-x-3 gap-y-2 px-[16px] py-3";
const GROUP =
  "overflow-hidden rounded-xl bg-card surface-flat divide-y divide-border/40";
/** A reminder and, once it is on, its times: one run of rows. */
const RUN = "divide-y divide-border/40";
const LABEL = "min-w-[min(100%,8em)] flex-1";

/** The kinds only the server can send, each with no time and no phone
 *  copy, so each is one switch that needs push. */
const PUSH_ONLY_ROWS: readonly [PushOnlyType, string, string | null][] = [
  ["badge", "Badge unlocked", null],
  ["challenges", "Monthly challenges", "Near the start of each month"],
  [
    "challengeReminders",
    "Monthly challenge reminders",
    "In the last three days of one you joined",
  ],
];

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

  const setUpPush = async (
    asked: Partial<Record<PushOnlyType, boolean>> = {}
  ): Promise<boolean> => {
    if (!uid || !pushOffered || pushLoading) return false;
    if (pushConsent.enabled) {
      if (Object.keys(asked).length === 0) return true;
      return await updatePushConsent(asked);
    }
    try {
      if (!(await isPushSupported())) return false;
      if (!(await requestRemotePushPermission())) return false;
      const registered = await registerDeviceToken(uid);
      if (!registered.ok) {
        logger.warn("[Notifications] push could not be set up", registered);
        return false;
      }
      await updateStreakReminder({
        enabled: streakReminder.enabled,
        time: streakReminder.time,
      });
      if (reviewReminder && updateReviewReminder)
        await updateReviewReminder({ enabled: reviewReminder.enabled });
      return await updatePushConsent(pushTurnedOn(asked));
    } catch (err) {
      logger.warn("[Notifications] push could not be set up", err);
      return false;
    }
  };

  const [permission, setPermission] =
    useState<NotificationPermissionState>("default");
  const active = useRef(false);
  const permissionRead = useRef(0);
  const refreshPermission = useCallback(() => {
    const mine = ++permissionRead.current;
    void getNotificationPermissionState().then((next) => {
      if (active.current && mine === permissionRead.current)
        setPermission(next);
    });
  }, []);
  useEffect(() => {
    active.current = true;
    const visible = () => {
      if (document.visibilityState === "visible") refreshPermission();
    };
    refreshPermission();
    window.addEventListener("focus", refreshPermission);
    document.addEventListener("visibilitychange", visible);
    return () => {
      active.current = false;
      window.removeEventListener("focus", refreshPermission);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [refreshPermission]);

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
  const mealDisabled = !!(
    mealStatus?.loading ||
    mealStatus?.failed ||
    mealStatus?.saving
  );
  const workoutDisabled = !!(
    workoutStatus?.loading ||
    workoutStatus?.failed ||
    workoutStatus?.saving
  );

  const streakReminderOn = streakReminder.enabled;
  const anyReminderOn =
    mealReminders.enabled || workoutReminders.enabled || streakReminderOn;
  /* The review's notification is on by default for anyone who has allowed
     notifications (Mob2 call 10), so its switch reads on only once they
     have: a switch never shows on while nothing can arrive. It stays out
     of the blocked banner, which is for reminders the person turned on. */
  const reviewReminderOn =
    !!reviewReminder?.enabled && permission === "granted";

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
      {/* Permission-denied banner — only shown when the user has at least one
          reminder turned on AND the OS is blocking delivery. Silent failure
          is confusing: the toggle says "on" but nothing fires. Surfacing the
          root cause with a direct fix path is the minimum UX. */}
      {permission === "denied" && anyReminderOn && (
        <div
          role="alert"
          className="flex items-start gap-3 p-3 rounded-lg border border-border bg-muted"
        >
          <AlertTriangle className="size-4 mt-[2px] shrink-0 text-warning-strong" />
          <div className="space-y-1">
            <p className="text-sm font-medium text-foreground">
              Notifications are blocked
            </p>
            <p className="text-xs leading-snug text-muted-foreground">
              Reminders won’t fire until you enable notifications for Tropos in
              your device settings.
            </p>
          </div>
        </div>
      )}

      {/* One Reminders group: a row each for meals, workouts and the
          streak, each with its times under it once it is on. A heading
          over each one repeated its only switch. */}
      <SectionHeading size="compact" className="px-1">
        Reminders
      </SectionHeading>

      <div className={GROUP}>
        {/* Meals */}
        <div className={RUN}>
          <div className={ROW}>
            <div className={LABEL}>
              <p className="text-sm font-medium text-foreground">Meals</p>
            </div>
            <Toggle
              className="ml-auto"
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
          </div>

          {mealReminders.enabled && (
            <>
              {(["breakfast", "lunch", "dinner"] as const).map((meal) => (
                <div key={meal} className={ROW}>
                  {/* Wraps too: at double text on a 320px phone the switch
                    and "Breakfast" together are wider than the row. */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <Toggle
                      checked={mealReminders[meal].enabled}
                      label={`${meal} reminder`}
                      disabled={mealDisabled}
                      onChange={() => {
                        haptic("light");
                        saveMeal({
                          [meal]: {
                            ...mealReminders[meal],
                            enabled: !mealReminders[meal].enabled,
                          },
                        });
                      }}
                    />
                    <span className="text-sm text-foreground capitalize">
                      {meal}
                    </span>
                  </div>
                  <input
                    type="time"
                    aria-label={`${meal} reminder time`}
                    value={mealReminders[meal].time}
                    onChange={(e) =>
                      saveMeal({
                        [meal]: {
                          ...mealReminders[meal],
                          time: e.target.value,
                        },
                      })
                    }
                    className="ds-input ml-auto w-auto min-w-0 max-w-full text-sm"
                    disabled={mealDisabled || !mealReminders[meal].enabled}
                  />
                </div>
              ))}
            </>
          )}
        </div>

        {/* Workouts */}
        <div className={RUN}>
          <div className={ROW}>
            <div className={LABEL}>
              <p className="text-sm font-medium text-foreground">Workouts</p>
            </div>
            <Toggle
              className="ml-auto"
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
          </div>

          {workoutReminders.enabled && (
            <div className={ROW}>
              <span className="text-sm text-foreground">Reminder time</span>
              <input
                type="time"
                aria-label="Workout reminder time"
                disabled={workoutDisabled}
                value={workoutReminders.time}
                onChange={(e) => saveWorkoutReminders({ time: e.target.value })}
                className="ds-input ml-auto w-auto min-w-0 max-w-full text-sm"
              />
            </div>
          )}
        </div>

        {/* The Monday review (Mob2 call 10): on unless turned off, and
          only sent when a review is waiting. One switch: from the phone,
          or by push when push carries it, at the same 09:00 (App1 Q26). */}
        {reviewReminder && updateReviewReminder && (
          <div className={RUN}>
            <div className={ROW}>
              <div className={LABEL}>
                <p className="text-sm font-medium text-foreground">
                  Weekly review
                </p>
                <p className="text-xs text-muted-foreground">Monday at 09:00</p>
              </div>
              <Toggle
                className="ml-auto"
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
                  } catch {
                    toast.error("Couldn’t save reminder settings. Try again.");
                  }
                }}
              />
            </div>
          </div>
        )}

        {/* Streak: one switch and one time (App1 Q26). From the phone, or by
          push when push carries it, at the same hour. */}
        <div className={RUN}>
          <div className={ROW}>
            <div className={LABEL}>
              <p className="text-sm font-medium text-foreground">Streak</p>
              <p className="text-xs text-muted-foreground">
                If you haven’t logged today
              </p>
            </div>
            <Toggle
              className="ml-auto"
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
                } catch {
                  toast.error("Couldn’t save reminder settings. Try again.");
                }
              }}
            />
          </div>

          {streakReminderOn && (
            <div className={ROW}>
              <span className="text-sm text-foreground">Reminder time</span>
              {/* Whole hours, 08:00 to 21:00: the same time by either
                channel (STREAK_REMINDER_HOURS). */}
              <Select
                aria-label="Streak reminder time"
                value={streakReminder.time}
                disabled={remindersLoading}
                onChange={(e) => {
                  void updateStreakReminder({ time: e.target.value }).catch(
                    () => {
                      toast.error("Couldn’t save reminder time. Try again.");
                    }
                  );
                }}
                className="ml-auto w-auto min-w-0 max-w-full"
                fieldClassName="text-sm font-mono tabular-nums"
              >
                {STREAK_REMINDER_HOURS.map((hour) => {
                  const time = `${String(hour).padStart(2, "0")}:00`;
                  return (
                    <option key={time} value={time}>
                      {time}
                    </option>
                  );
                })}
              </Select>
            </div>
          )}
        </div>
      </div>

      {/* The kinds only the server can send (#969): a switch each, shown
          where this device can take push. Turning one on sets push up;
          each sender checks its flag (mayTargetUserConsent in
          functions/lib/pushConsent.js). */}
      {pushOffered && (
        <div className="space-y-2">
          <SectionHeading size="compact" className="px-1">
            Badges and challenges
          </SectionHeading>
          <div className={GROUP}>
            {PUSH_ONLY_ROWS.map(([type, label, description]) => (
              <div key={type} className={ROW}>
                <div className={LABEL}>
                  <p className="text-sm font-medium text-foreground">{label}</p>
                  {description && (
                    <p className="text-xs text-muted-foreground">
                      {description}
                    </p>
                  )}
                </div>
                <Toggle
                  className="ml-auto"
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
                      const saved = pushConsent.enabled
                        ? await updatePushConsent({ [type]: next })
                        : await setUpPush({ [type]: true });
                      if (saved) {
                        trackSettingsEvent("settings_toggle_changed", {
                          toggle: `push_${type}`,
                          value: next,
                        });
                      } else if (!pushConsent.enabled) {
                        refreshPermission();
                        toast.error(
                          "Allow notifications for Tropos in your device settings, then try again."
                        );
                      }
                    } catch {
                      toast.error(
                        "Couldn’t save notification settings. Try again when you’re online."
                      );
                    } finally {
                      pushBusyRef.current = false;
                      setPushBusy(false);
                    }
                  }}
                />
              </div>
            ))}
          </div>
          {!isNativePlatform() && (
            <p className="px-1 text-xs text-muted-foreground">
              On iPhone, add Tropos to your Home Screen in Safari, then open it
              from that icon to get these.
            </p>
          )}
        </div>
      )}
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
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3 rounded-lg bg-muted/60 border border-border/40">
      <div className={cn(LABEL, "text-xs text-muted-foreground")}>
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
