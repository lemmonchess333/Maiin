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
 * Recently deleted meals and the exports moved into one "Your data" page,
 * the Data & Storage section Set1 and Home2/Food6 put them in.
 */
import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { m } from "framer-motion";
import {
  ChevronRight,
  Apple,
  AudioLines,
  Dumbbell,
  Palette,
  Lock,
  Footprints,
  Bell,
  HeartPulse,
  HelpCircle,
  Settings as Cog,
  Route,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { useSubscription } from "@/lib/subscription";
import { CONNECTED_TRAINING_RELEASED } from "@/lib/connectedTrainingRelease";
import PageShell from "@/components/ui/PageShell";
import { pageItemVariant } from "@/components/ui/pageMotion";
import SettingsAvatar from "@/components/settings/SettingsAvatar";
import SettingsOfflineBanner from "@/components/settings/SettingsOfflineBanner";
import { SettingsGroup, SettingsRow } from "@/components/settings/SettingsList";
import { COACHES, coachVoiceOf } from "@/lib/coachVoice";
import { haptic } from "@/lib/haptic";
import { liftUnitLabel, resolveLiftUnit } from "@/lib/liftLoad";
import { resolveDistanceUnit } from "@/lib/distanceUnits";
import { formatCalories, CALORIE_UNIT } from "@/utils/formatNutrition";

declare const __APP_VERSION__: string;

interface SectionRow {
  /** Slug-route segment under /settings. */
  slug: string;
  label: string;
  description: string;
  icon: LucideIcon;
  /** Icon colour for a row that belongs to a sport or to food. */
  tint?: string;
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
        description: "Focus, lift days, rest timer",
        icon: Dumbbell,
        tint: "text-lifting",
        migrated: true,
      },
      {
        slug: "run-plan",
        label: "Run plan",
        description: "Goal, run days, zones",
        icon: Route,
        tint: "text-running",
        migrated: true,
      },
      {
        slug: "nutrition",
        label: "Nutrition",
        description: "Calorie target, goal weight",
        icon: Apple,
        tint: "text-nutrition-strong",
        migrated: true,
      },
      {
        slug: "shoes",
        label: "Shoes",
        description: "Mileage per pair",
        icon: Footprints,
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
        // No push switch to name: the app picks how each reminder goes
        // (App1 Q26).
        description: "Reminders, activity",
        icon: Bell,
        migrated: true,
      },
      {
        slug: "coach-voice",
        label: "Coach voice",
        description: "Runs, workouts, circuits",
        icon: AudioLines,
        migrated: true,
      },
      {
        slug: "units-appearance",
        label: "Units & appearance",
        description: "kg or lb, km or mi, theme",
        icon: Palette,
        migrated: true,
      },
      {
        slug: "privacy",
        label: "Social & privacy",
        description: "Sharing, route privacy, blocks",
        icon: Lock,
        migrated: true,
      },
      {
        slug: "health",
        label: "Apple Health",
        description: CONNECTED_TRAINING_RELEASED
          ? "Steps, runs, Apple Watch, workouts"
          : "Steps, and runs from Apple Health",
        icon: HeartPulse,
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
        description: "Plan, sign-in, your data",
        icon: Cog,
        migrated: true,
      },
      {
        slug: "support-legal",
        label: "Support & legal",
        description: "Support, privacy, terms",
        icon: HelpCircle,
        migrated: true,
      },
    ],
  },
];

export default function SettingsIndex() {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const { isInTrial, trialDaysLeft, tier } = useSubscription();

  const plan =
    tier === "pro" ? (
      "Pro"
    ) : isInTrial ? (
      <>
        Trial · <span className="font-mono tabular-nums">{trialDaysLeft}</span>{" "}
        {trialDaysLeft === 1 ? "day" : "days"} left
      </>
    ) : (
      "Free"
    );

  const rowValues: Record<string, ReactNode> = {
    account: plan,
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
    if (liftDays > 0) {
      rowValues["lift-plan"] = (
        <span className="font-mono tabular-nums">
          {liftDays} {liftDays === 1 ? "day" : "days"} a week
        </span>
      );
    }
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
      rowValues["run-plan"] = (
        <span className="font-mono tabular-nums">
          {runDays} {runDays === 1 ? "day" : "days"} a week
        </span>
      );
    } else if (profile.runMode === "freeform") {
      rowValues["run-plan"] = "Just log runs";
    }
    const customKcal =
      typeof profile.customCalorieTarget === "number" &&
      profile.customCalorieTarget > 0
        ? profile.customCalorieTarget
        : null;
    const adaptedKcal =
      !customKcal &&
      typeof profile.adaptiveCapState?.lastApplied === "number" &&
      profile.adaptiveCapState.lastApplied > 0
        ? profile.adaptiveCapState.lastApplied
        : null;
    const displayKcal =
      customKcal ??
      adaptedKcal ??
      (typeof profile.targetCalories === "number" && profile.targetCalories > 0
        ? profile.targetCalories
        : null);
    if (displayKcal !== null) {
      rowValues["nutrition"] = (
        <span className="font-mono tabular-nums">
          {formatCalories(displayKcal)} {CALORIE_UNIT}
          {customKcal !== null
            ? " · Custom"
            : adaptedKcal !== null
              ? " · Adapting"
              : ""}
        </span>
      );
    }
    const weightU = resolveLiftUnit(profile.liftingWeightUnit);
    const distU = resolveDistanceUnit(profile.preferredDistanceUnit);
    rowValues["units-appearance"] = `${liftUnitLabel(weightU)} · ${distU}`;
  }

  return (
    <PageShell title="Settings" banner={<SettingsOfflineBanner />}>
      {/* You. The photo is its own button (it opens the photo sheet);
          the rest of the card is a sibling button that opens Profile —
          a button cannot sit inside a button. */}
      <m.div
        variants={pageItemVariant}
        className="rounded-xl bg-card flex flex-wrap items-center gap-x-3 pl-3 surface-flat"
      >
        {profile ? <SettingsAvatar profile={profile} /> : null}
        <button
          type="button"
          onClick={() => {
            haptic();
            navigate("/settings/profile");
          }}
          className="flex-1 min-w-[min(100%,9em)] min-h-[80px] pr-4 py-3 flex items-center gap-3 text-left rounded-r-xl hover:bg-muted/30 motion-safe:transition-colors"
        >
          {/* Two lines each before they cut, and under the photo when
              9em will not fit beside it: at larger text one line beside
              the photo read "E2…" and "e2e-…". */}
          <span className="flex-1 min-w-0">
            <span className="block text-body font-bold text-foreground line-clamp-2 break-words">
              {profile?.displayName || "Your profile"}
            </span>
            <span className="block text-xs text-muted-foreground line-clamp-2 [overflow-wrap:anywhere]">
              {user?.email ?? "Name, photo, body metrics"}
            </span>
          </span>
          <ChevronRight
            className="size-4 text-muted-foreground shrink-0"
            aria-hidden="true"
          />
        </button>
      </m.div>

      {GROUPS.map((group) => (
        <m.div key={group.title} variants={pageItemVariant}>
          <SettingsGroup title={group.title}>
            {group.rows.map((row) => (
              <SettingsRow
                key={row.slug}
                label={row.label}
                description={row.description}
                icon={row.icon}
                iconClassName={row.tint}
                value={rowValues[row.slug]}
                onClick={() => navigate(`/settings/${row.slug}`)}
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
