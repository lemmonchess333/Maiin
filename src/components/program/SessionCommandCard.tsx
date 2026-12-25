import type { ReactNode } from "react";
import { MoreHorizontal, Play } from "lucide-react";
import { LiftIcon, RunIcon } from "@/components/icons/TroposIcons";
import InlineNumerals from "@/components/ui/InlineNumerals";
import MetaLine from "@/components/ui/MetaLine";
import { cn } from "@/lib/utils";
import { Button, type ButtonVariant } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { HeroLineRow } from "@/components/home/SessionHero";
import SessionPhotoCard from "@/components/program/SessionPhotoCard";
import type { HeroLine } from "@/lib/homeHero";

/**
 * A session of the plan and its one next step: a title, its dose, a single
 * primary action (Start), and a separate button for the day's options. The
 * card itself is NOT the Start button, so the two can stand side by side
 * without a button inside a button.
 *
 * With a `photo` it is Train's day, on Home's photograph for the same
 * session (`SessionPhotoCard`). Without one it is the small card: the
 * second session of a day with two, and the plan page's next lift. That
 * one is coded by its sport on its wash, its eyebrow and its drawing.
 *
 * Start is the `neutral` button, Home's (DS4).
 */
interface SessionCommandCardProps {
  /** Temporal status label — "Up next", "Due today", "Tomorrow", "Pending". */
  eyebrow: string;
  title: string;
  description?: string;
  meta: string[];
  sport: "run" | "lift";
  /** The photograph Home shows for this session (`homePhotos.ts`). Leave it
   *  out for the small card. */
  photo?: string | null;
  /** Optional primary action. Omit for terminal / non-startable sessions
   *  (e.g. a completed or skipped lift day) — the card then shows the
   *  eyebrow + title + meta with no Start button. Run always passes both. */
  primaryActionLabel?: string;
  onPrimaryAction?: () => void;
  /**
   * The primary action's icon and weight, when the action is not a start.
   *
   * The Lift card's slot carries "Start workout" on the startable day and
   * "Make this next" on an upcoming one — a cursor move, not a session
   * launch, so it takes its own icon and the `secondary` weight the row
   * already gave it rather than the filled Play CTA. Omitted, both fall
   * back to what Start has always used, which is what Run passes.
   */
  primaryActionIcon?: ReactNode;
  primaryActionVariant?: ButtonVariant;
  /** The action is drawn but cannot be taken yet: the plan it would start
   *  is still being checked. Pass this rather than leaving the label out
   *  until then. The button is a row of the card, so one that turned up
   *  late made the card 56 px taller and pushed the page under it down. */
  primaryActionDisabled?: boolean;
  onManage?: () => void;
  /** The small card's picture of the session, drawn at the right of the
   *  title in place of the sport's icon tile. */
  figure?: ReactNode;
  /** Drawn in the primary action's place: the day card carries the In
   *  progress strip there while its workout is under way. */
  action?: ReactNode;
  /** Home's numbers line for the same session (`liftHeroLine`,
   *  `runHeroLine`): the lead lift's weight and reps against last time,
   *  or a first session's step. */
  line?: HeroLine | null;
  /** Another day's card on the photograph (`SessionPhotoCard`). */
  turn?: { day: string; direction: number };
}

export default function SessionCommandCard({
  eyebrow,
  title,
  description,
  meta,
  sport,
  photo = null,
  primaryActionLabel,
  onPrimaryAction,
  primaryActionIcon,
  primaryActionVariant,
  primaryActionDisabled = false,
  onManage,
  figure,
  action,
  line,
  turn,
}: SessionCommandCardProps) {
  const actionButton =
    action ??
    (primaryActionLabel && onPrimaryAction && (
      <Button
        /* The screen's one full-width filled button is neutral, as
           Home's Start is (DS4, DESIGN_GUIDE §14i, §14m rule 12). */
        variant={primaryActionVariant ?? "neutral"}
        /* Home's height, 44: about 45 pt is the reference (§14m
           rule 21), and Train's 52 was the one Start that differed. */
        size="md"
        className="text-base"
        fullWidth
        disabled={primaryActionDisabled}
        leftIcon={
          primaryActionIcon ?? <Play className="size-4" fill="currentColor" />
        }
        onClick={onPrimaryAction}
      >
        {primaryActionLabel}
      </Button>
    ));

  if (photo)
    return (
      <SessionPhotoCard
        brief={sport === "lift"}
        label={`${eyebrow}: ${title}`}
        sport={sport}
        photo={photo}
        facts={[eyebrow, ...meta]}
        title={title}
        description={description}
        line={line}
        action={actionButton}
        onManage={onManage}
        turn={turn}
      />
    );

  const isRun = sport === "run";
  const Icon = isRun ? RunIcon : LiftIcon;
  const accentText = isRun ? "text-running-strong" : "text-lifting-strong";

  return (
    <section
      aria-label={`${eyebrow}: ${title}`}
      className={cn(
        "relative overflow-hidden rounded-xl card-shadow session-bleed-card",
        isRun ? "session-bleed-card--run" : "session-bleed-card--lift"
      )}
    >
      <div className="@container relative space-y-3 p-4">
        {/* The picture gives its room to the title under 14em of card
            (larger text on the phone), where beside it "Lat focus" ran
            past the card. */}
        <div className="flex items-start gap-3">
          {/* The description and the dose sit under the title, beside the
              picture: below it, a lift day's figure (taller than two lines
              of heading) left an empty band between the title and
              "~57 min". */}
          <div className="flex-1 min-w-0">
            <p
              className={cn(
                "inline-flex items-center gap-1.5 text-sm font-bold",
                accentText
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "size-2 shrink-0 rounded-full",
                  isRun ? "bg-running" : "bg-lifting"
                )}
              />
              {eyebrow}
            </p>
            <h3 className="mt-1 text-h2 font-extrabold text-foreground text-balance">
              {title}
            </h3>
            {/* The description and the dose take the foreground: on the
                sport wash the grey misses AA. */}
            {description && (
              <p className="mt-2 text-sm font-medium text-foreground">
                <InlineNumerals>{description}</InlineNumerals>
              </p>
            )}
            {meta.length > 0 && (
              <div className="mt-2">
                <MetaLine
                  className="font-medium text-foreground"
                  // The line opens here, where "about 55 min" follows a
                  // status on the photograph's.
                  items={meta.map((fact, i) =>
                    i === 0
                      ? fact.charAt(0).toUpperCase() + fact.slice(1)
                      : fact
                  )}
                />
              </div>
            )}
          </div>
          {figure ? (
            <div
              className="shrink-0 -my-1 @max-[14em]:hidden bleed-figure-host"
              aria-hidden="true"
            >
              {figure}
            </div>
          ) : (
            <div
              className={cn(
                "size-10 rounded-xl flex @max-[14em]:hidden items-center justify-center shrink-0",
                isRun ? "bg-running/12" : "bg-lifting/12"
              )}
            >
              <Icon className={cn("size-6", accentText)} aria-hidden="true" />
            </div>
          )}
          {onManage && (
            <IconButton
              aria-label="Manage session"
              variant="ghost"
              icon={<MoreHorizontal />}
              onClick={onManage}
              className="-mt-1 -mr-1"
            />
          )}
        </div>

        {line && (
          <HeroLineRow
            line={line}
            sport={sport}
            onWash
            className="border-t border-border/60 pt-3"
          />
        )}

        {actionButton}
      </div>
    </section>
  );
}
