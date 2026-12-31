/**
 * SettingsIndex — top-level Settings page (Set1.1).
 *
 * iOS-style nested-page IA: the top page only navigates. You sit at the
 * top (photo, name, email; the photo changes in place, the rest opens your
 * profile), then the sections in three groups. Each row routes to a
 * dedicated sub-page through `SettingsSection`.
 *
 * Grouped because Set1 grouped it: fifteen identical rows in one card was
 * drift, and it read as a list to search rather than a place to look. Lift
 * plan and Run plan are not rows here: Programme opens on where each part
 * is set, and Train opens each editor directly.
 * A row is one line: its name, and what is set at the right. Each had a line
 * of 12px under it listing what the page holds, eleven of them, and the
 * list read as a wall of small print.
 * Recently deleted meals and the exports moved into one "Your data" page,
 * the Data & Storage section Set1 and Home2/Food6 put them in.
 */
import { lazyRetry } from "@/lib/lazyRetry";
import {
  Suspense,
  useEffect,
  useState,
  type ComponentType,
  type ReactNode,
  type SVGProps,
} from "react";
import { Link } from "react-router-dom";
import { m } from "framer-motion";
import {
  ChevronRight,
  AudioLines,
  Palette,
  Lock,
  Bell,
  CircleUserRound,
  HeartPulse,
  LayoutGrid,
  HelpCircle,
} from "lucide-react";
import {
  FoodIcon,
  LiftIcon,
  RunIcon,
  ShoeIcon,
} from "@/components/icons/TroposIcons";
import { useAuth } from "@/lib/auth";
import { useSubscription } from "@/lib/subscription";
import { appliedLearnedTarget } from "@/lib/adaptiveTarget";
import {
  useMealReminders,
  useReviewReminder,
  useStreakReminder,
  useWorkoutReminders,
} from "@/hooks/RemindersProvider";
import { usePushSettings } from "@/hooks/usePushSettings";
import { useShoes } from "@/hooks/useShoes";
import { useSteps } from "@/hooks/useSteps";
import {
  getNotificationPermissionState,
  type NotificationPermissionState,
} from "@/lib/notifications";
import PageShell from "@/components/ui/PageShell";
import { pageItemVariant } from "@/components/ui/pageMotion";
import SettingsAvatar from "@/components/settings/SettingsAvatar";
import SettingsOfflineBanner from "@/components/settings/SettingsOfflineBanner";
import { SettingsGroup, SettingsRow } from "@/components/settings/SettingsList";
import type { IconTone } from "@/components/ui/TintedIcon";
import {
  NOTIFICATION_CATEGORIES,
  notificationEnabled,
} from "@/lib/notificationPreferences";
import { COACHES, coachVoiceOf } from "@/lib/coachVoice";
import { haptic } from "@/lib/haptic";
import { liftUnitLabel, resolveLiftUnit } from "@/lib/liftLoad";
import { resolveDistanceUnit } from "@/lib/distanceUnits";
import { joinFacts } from "@/utils/formatters";
import { formatCalories, CALORIE_UNIT } from "@/utils/formatNutrition";

const TourEntry = import.meta.env.TROPOS_NATIVE_REVISION
  ? lazyRetry(() => import("@/features/designTour/TourEntry"))
  : null;

declare const __APP_VERSION__: string;

interface SectionRow {
  /** Slug-route segment under /settings. */
  slug: string;
  label: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  /** For a row that belongs to a sport or to food: its disc's tint. */
  tone?: IconTone;
  /** Historical migration flag — every section is now migrated
   *  (all true). Kept so any future un-nested section is forced to
   *  make an explicit routing decision rather than silently 404ing. */
  migrated: boolean;
}

interface SectionGroup {
  title: string;
  rows: SectionRow[];
}

/** Section catalogue, grouped: what you train and eat, how the app
 *  behaves, then the account. Profile is the card above the groups. */
const GROUPS: SectionGroup[] = [
  {
    title: "Your plan",
    rows: [
      {
        slug: "lift-plan",
        label: "Lift plan",
        icon: LiftIcon,
        tone: "lifting",
        migrated: true,
      },
      {
        slug: "run-plan",
        label: "Run plan",
        icon: RunIcon,
        tone: "running",
        migrated: true,
      },
      {
        slug: "nutrition",
        label: "Nutrition",
        icon: FoodIcon,
        tone: "nutrition",
        migrated: true,
      },
      {
        slug: "shoes",
        label: "Shoes",
        icon: ShoeIcon,
        migrated: true,
      },
    ],
  },
  {
    title: "App",
    rows: [
      {
        slug: "notifications",
        label: "Notifications",
        icon: Bell,
        migrated: true,
      },
      {
        slug: "coach-voice",
        label: "Coach voice",
        icon: AudioLines,
        migrated: true,
      },
      {
        slug: "units-appearance",
        label: "Units & appearance",
        icon: Palette,
        migrated: true,
      },
      {
        slug: "privacy",
        label: "Social & privacy",
        icon: Lock,
        migrated: true,
      },
      {
        slug: "health",
        label: "Apple Health",
        icon: HeartPulse,
        migrated: true,
      },
      {
        slug: "widgets",
        label: "Widgets",
        icon: LayoutGrid,
        migrated: true,
      },
    ],
  },
  {
    title: "Account",
    rows: [
      {
        slug: "account",
        label: "Account",
        icon: CircleUserRound,
        migrated: true,
      },
      {
        slug: "support-legal",
        label: "Support & legal",
        icon: HelpCircle,
        migrated: true,
      },
    ],
  },
];

/** Whether any notification can arrive: a reminder is on, or push is and one
 *  of the kinds it carries is, and the phone lets it through. Someone with
 *  only the monthly challenges on read "Off" while props, comments and
 *  results still reached them. Nothing until the phone and the push settings
 *  have answered. */
function NotificationsValue() {
  const meal = useMealReminders();
  const workout = useWorkoutReminders();
  const streak = useStreakReminder();
  const review = useReviewReminder();
  const push = usePushSettings();
  const { profile } = useAuth();
  const [permission, setPermission] =
    useState<NotificationPermissionState | null>(null);
  useEffect(() => {
    let live = true;
    void getNotificationPermissionState().then((state) => {
      if (live) setPermission(state);
    });
    return () => {
      live = false;
    };
  }, []);
  if (permission === null) return null;
  const reminderOn =
    meal.reminders.enabled ||
    workout.reminders.enabled ||
    streak.prefs.enabled ||
    review.prefs.enabled;
  if (!reminderOn && (push.loading || push.failed)) return null;
  const pushOn =
    push.consent.enabled &&
    (push.consent.badge ||
      push.consent.challenges ||
      push.consent.challengeReminders ||
      NOTIFICATION_CATEGORIES.some((kind) =>
        notificationEnabled(profile?.notificationPreferences, kind)
      ));
  return (reminderOn || pushOn) && permission === "granted" ? "On" : "Off";
}

function ShoesValue() {
  const { shoes, loading, error } = useShoes();
  if (loading || error) return null;
  const inUse = shoes.filter((shoe) => !shoe.retired).length;
  if (inUse === 0) return "None";
  return `${inUse} ${inUse === 1 ? "pair" : "pairs"}`;
}

/** Steps are the first thing the page connects. The web has no Apple Health
 *  to read, and its row says where it does. */
function HealthValue() {
  const { status, pending } = useSteps();
  if (pending) return null;
  if (status === "unavailable") return "On iPhone";
  return status === "unprompted" ? "Not set up" : "Connected";
}

export default function SettingsIndex() {
  const { user, profile } = useAuth();
  const { isInTrial, isPro, trialDaysLeft, tier } = useSubscription();

  const plan =
    tier === "pro" ? (
      "Pro"
    ) : isInTrial ? (
      <>
        Trial, {trialDaysLeft} {trialDaysLeft === 1 ? "day" : "days"} left
      </>
    ) : (
      "Free"
    );

  const rowValues: Record<string, ReactNode> = {
    account: plan,
    shoes: <ShoesValue />,
    notifications: <NotificationsValue />,
    health: <HealthValue />,
  };
  if (profile) {
    const voice = coachVoiceOf(profile.coachVoice);
    rowValues["coach-voice"] =
      COACHES.find((c) => c.id === voice)?.name ?? "Phone’s";
    const liftDays = profile.weekSchedule
      ? profile.weekSchedule.filter(
          (d) => d.type === "lift" || d.type === "both"
        ).length
      : (profile.daysPerWeek ?? 0);
    rowValues["lift-plan"] =
      liftDays > 0
        ? `${liftDays} ${liftDays === 1 ? "day" : "days"} a week`
        : "Not set up";
    const runDays = profile.weekSchedule
      ? profile.weekSchedule.filter(
          (d) => d.type === "run" || d.type === "both"
        ).length
      : (profile.weeklyRunDaysTarget ?? 0);
    if (profile.runMode === "race_prep" && profile.raceGoal?.distance) {
      const dist = profile.raceGoal.distance;
      rowValues["run-plan"] =
        dist === "half"
          ? "Half"
          : dist === "marathon"
            ? "Marathon"
            : dist === "50mi"
              ? "50 mi"
              : dist.toUpperCase();
    } else if (runDays > 0) {
      rowValues["run-plan"] =
        `${runDays} ${runDays === 1 ? "day" : "days"} a week`;
    } else if (profile.runMode === "freeform") {
      rowValues["run-plan"] = "Just log runs";
    } else {
      rowValues["run-plan"] = "Not set up";
    }
    const customKcal =
      typeof profile.customCalorieTarget === "number" &&
      profile.customCalorieTarget > 0
        ? profile.customCalorieTarget
        : null;
    // A free account's target is the formula's, whatever Pro left behind.
    const adaptedKcal =
      !customKcal && isPro
        ? appliedLearnedTarget(profile.adaptiveCapState)
        : null;
    const displayKcal =
      customKcal ??
      adaptedKcal ??
      (typeof profile.targetCalories === "number" && profile.targetCalories > 0
        ? profile.targetCalories
        : null);
    rowValues["nutrition"] =
      displayKcal !== null
        ? `${formatCalories(displayKcal)} ${CALORIE_UNIT}`
        : "Not set up";
    // Who can follow. Absent is approved only, as the rules read it.
    rowValues["privacy"] =
      profile.approveFollowers === false ? "Open to all" : "Approved only";
    const weightU = resolveLiftUnit(profile.liftingWeightUnit);
    const distU = resolveDistanceUnit(profile.preferredDistanceUnit);
    rowValues["units-appearance"] = joinFacts([liftUnitLabel(weightU), distU]);
  }

  return (
    <PageShell
      title="Settings"
      banner={<SettingsOfflineBanner />}
      className="space-y-6"
    >
      {/* You. The photo is its own button (it opens the photo sheet);
          the rest of the card links to Profile without nesting the controls. */}
      <m.div
        variants={pageItemVariant}
        className="rounded-xl bg-card flex flex-wrap items-center gap-x-3 pl-3 surface-flat"
      >
        {profile ? <SettingsAvatar profile={profile} /> : null}
        <Link
          to="/settings/profile"
          state={{ fromSettings: true }}
          onClick={() => haptic()}
          className="flex-1 min-w-[min(100%,9em)] min-h-[80px] pr-4 py-3 flex items-center gap-3 text-left rounded-r-xl hover:bg-muted/30 motion-safe:transition-colors"
        >
          {/* Two lines each before they cut, and under the photo when
              9em will not fit beside it: at larger text one line beside
              the photo read "E2…" and "e2e-…". */}
          <span className="flex-1 min-w-0">
            <span className="block text-base font-semibold text-foreground line-clamp-2 break-words">
              {profile?.displayName || "Your profile"}
            </span>
            <span className="block text-xs text-muted-foreground line-clamp-2 [overflow-wrap:anywhere]">
              {user?.email ?? "Name, photo, body metrics"}
            </span>
          </span>
          <ChevronRight
            className="size-[16px] text-muted-foreground shrink-0"
            aria-hidden="true"
          />
        </Link>
      </m.div>

      {TourEntry && (
        <Suspense fallback={null}>
          <TourEntry revision={import.meta.env.TROPOS_NATIVE_REVISION} />
        </Suspense>
      )}

      {GROUPS.map((group) => (
        <m.div key={group.title} variants={pageItemVariant}>
          <SettingsGroup title={group.title}>
            {group.rows.map((row) => (
              <SettingsRow
                key={row.slug}
                label={row.label}
                icon={row.icon}
                tone={row.tone}
                value={rowValues[row.slug]}
                to={`/settings/${row.slug}`}
                fromSettings
              />
            ))}
          </SettingsGroup>
        </m.div>
      ))}

      <p className="text-center text-xs text-muted-foreground pt-2 pb-8">
        Tropos {__APP_VERSION__}
      </p>
    </PageShell>
  );
}
