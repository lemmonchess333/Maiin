/**
 * Settings > Widgets: the three widgets the iPhone app ships, drawn from
 * the person's own day, and how to add one. Nothing in the app said they
 * exist, and iOS has no way for an app to add a widget itself.
 *
 * The names are the widget gallery's (`configurationDisplayName` in
 * ios/App/LiveActivities), so what is read here is what is found there.
 */
import { useState, type ReactNode } from "react";
import SettingsSection from "@/components/settings/SettingsSection";
import { SettingsGroup, SettingsRow } from "@/components/settings/SettingsList";
import SectionHeading from "@/components/ui/SectionHeading";
import ExerciseThumb from "@/components/program/ExerciseThumb";
import { RunIcon, StreakIcon } from "@/components/icons/TroposIcons";
import { useUid } from "@/lib/auth";
import { localDateString } from "@/lib/dateHelpers";
import type {
  HomeWidgetSnapshot,
  WidgetDay,
  WidgetSegment,
} from "@/lib/homeWidgetContract";
import { homeWidgetSnapshot } from "@/lib/homeWidgetSnapshot";
import { isNativePlatform } from "@/lib/platform";
import { dataColour } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { widgetInputFor } from "@/lib/widgetPreview";
import { CALORIE_UNIT, formatCalories } from "@/utils/formatNutrition";

export default function SettingsWidgets() {
  const uid = useUid();
  const [snapshot] = useState<HomeWidgetSnapshot | null>(() => {
    const input = widgetInputFor(uid, localDateString());
    return input ? homeWidgetSnapshot({ ...input, nowMs: Date.now() }) : null;
  });
  return (
    <SettingsSection
      title="Widgets"
      subtitle={
        isNativePlatform()
          ? "Your day on your Home Screen and Lock Screen"
          : "Your day on your iPhone’s Home Screen and Lock Screen"
      }
    >
      <section className="space-y-2">
        <SectionHeading>Three to choose from</SectionHeading>
        <div className="grid grid-cols-2 gap-3">
          <Widget
            name="Today"
            about="Today’s session and your week. It fits the Lock Screen too."
            wide
          >
            <Today day={snapshot?.days[0] ?? null} week={snapshot?.week} />
          </Widget>
          <Widget name="Streak" about="Your days in a row.">
            <Streak days={snapshot?.streak?.days ?? null} />
          </Widget>
          <Widget name="Today’s food" about="Calories left, protein and water.">
            <Food food={snapshot?.food ?? null} />
          </Widget>
        </div>
      </section>
      <SettingsGroup
        title="Add one"
        footer={
          isNativePlatform()
            ? "A widget updates as you log, and turns over at midnight."
            : "Widgets are part of the iPhone app."
        }
      >
        {[
          "Hold an empty part of your Home Screen",
          "Tap Edit, then Add Widget",
          "Search for Tropos",
        ].map((step, i) => (
          <SettingsRow
            key={step}
            label={
              <span className="flex gap-3">
                <span
                  aria-hidden="true"
                  className="w-3 shrink-0 text-muted-foreground"
                >
                  {i + 1}
                </span>
                <span className="min-w-0">{step}</span>
              </span>
            }
          />
        ))}
      </SettingsGroup>
    </SettingsSection>
  );
}

/** One widget as the Home Screen shows it, its gallery name under it. */
function Widget({
  name,
  about,
  wide = false,
  children,
}: {
  name: string;
  about: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <figure className={cn("min-w-0", wide && "col-span-2")}>
      <div
        className={cn(
          "overflow-hidden rounded-2xl bg-card p-[16px] surface-flat",
          wide ? "min-h-[148px]" : "flex min-h-[158px] flex-col justify-between"
        )}
      >
        {children}
      </div>
      <figcaption className="mt-2">
        <span className="block text-base font-medium text-foreground">
          {name}
        </span>
        <span className="block text-xs text-muted-foreground">{about}</span>
      </figcaption>
    </figure>
  );
}

/** What a widget says before the app has written it a day. */
function Unwritten({ what }: { what: string }) {
  return (
    <p className="text-sm text-muted-foreground">
      Open Home once and {what} shows here.
    </p>
  );
}

/* A segment's colour: a session done in full, one still planned in its
   sport's colour at a third. A style, not a class: the tints with classes
   are the ones words sit on, and are held to a contrast this has no words
   for. */
const PLANNED = 0.3;
const SEGMENT: Record<WidgetSegment, string> = {
  "lift-done": dataColour("lifting"),
  "run-done": dataColour("running"),
  "both-done": dataColour("lifting"),
  "planned-lift": dataColour("lifting", PLANNED),
  "planned-run": dataColour("running", PLANNED),
  "planned-both": dataColour("lifting", PLANNED),
  missed: "hsl(var(--track-fill))",
  rest: "hsl(var(--track-fill))",
  before: "hsl(var(--track-fill))",
};

function Today({
  day,
  week,
}: {
  day: WidgetDay | null;
  week: HomeWidgetSnapshot["week"] | undefined;
}) {
  if (!day) return <Unwritten what="today’s session" />;
  const running = day.sport === "run";
  // A drawing's name is its movement and a pose ("deadlift-pose-1").
  const drawing = day.art.replace(/-pose-\d+$/, "");
  const detail = [day.focus, day.minutes].filter(Boolean).join(" · ");
  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p
            className={cn(
              "text-xs font-semibold",
              running ? "text-running" : "text-lifting"
            )}
          >
            {day.kicker}
          </p>
          <p className="text-xl font-semibold text-foreground">{day.title}</p>
          <p className="text-xs text-muted-foreground">
            {day.state === "planned" ? detail : day.next}
          </p>
        </div>
        {drawing && drawing !== "run-easy" ? (
          <ExerciseThumb
            exerciseId={drawing}
            className="size-[72px] bg-transparent"
          />
        ) : drawing ? (
          <RunIcon aria-hidden="true" className="size-[56px] text-running" />
        ) : null}
      </div>
      {week && (
        <div className="space-y-1">
          <div aria-hidden="true" className="flex gap-1">
            {week.segments.map((segment, i) => (
              <span
                key={i}
                className="h-1.5 flex-1 rounded-full"
                style={{ background: SEGMENT[segment] }}
              />
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{week.summary}</p>
        </div>
      )}
    </div>
  );
}

function Streak({ days }: { days: number | null }) {
  if (days === null) return <Unwritten what="your streak" />;
  return (
    <>
      <StreakIcon
        filled={days > 0}
        aria-hidden="true"
        className={cn(
          "size-[48px]",
          days > 0 ? "text-lifting" : "text-muted-foreground"
        )}
      />
      <p>
        <span className="block text-hero font-figure font-bold text-foreground">
          {days}
        </span>
        <span className="text-xs text-muted-foreground">
          {days > 0 ? "day streak" : "No streak yet"}
        </span>
      </p>
    </>
  );
}

function Food({ food }: { food: HomeWidgetSnapshot["food"] }) {
  if (!food) return <Unwritten what="your food" />;
  const left = food.target - food.eaten;
  const share =
    food.target > 0 ? Math.min(1, Math.max(0, food.eaten / food.target)) : 0;
  return (
    <>
      <svg
        aria-hidden="true"
        viewBox="0 0 48 48"
        className="size-[48px] -rotate-90"
      >
        <circle
          cx="24"
          cy="24"
          r="20"
          fill="none"
          strokeWidth="6"
          className="stroke-track"
        />
        <circle
          cx="24"
          cy="24"
          r="20"
          fill="none"
          strokeWidth="6"
          strokeLinecap="round"
          pathLength={1}
          strokeDasharray={`${share} 1`}
          className={share > 0 ? "stroke-nutrition" : "stroke-transparent"}
        />
      </svg>
      <p>
        <span className="block text-hero font-figure font-bold text-foreground">
          {formatCalories(Math.abs(left))}
        </span>
        <span className="text-xs text-muted-foreground">
          {CALORIE_UNIT} {left < 0 ? "over" : "left"}
        </span>
      </p>
    </>
  );
}
