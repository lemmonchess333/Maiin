import InlineNumerals from "@/components/ui/InlineNumerals";
/**
 * SessionCommandCard — the Programme Run cockpit's "what do I do next"
 * command surface.
 *
 * Training-plan primitive (see CLAUDE.md → "Training plan primitives").
 * Replaces the old "Next · Pending" status row with a proper command
 * card: a clear title + meta, a single primary action (Start), and a
 * separate overflow that opens the DayCommandSheet. The whole card is
 * NOT the Start button — the primary action is its own control so the
 * overflow can live beside it without a nested-button violation.
 *
 * Sport-coded on its wash, eyebrow and picture: coral for running, purple
 * for lifting. Start is the `neutral` button, Home's (DS4). Tinted surface
 * only — no gradients, no new colours. 44px+ touch targets via the
 * Button/IconButton primitives.
 *
 * DS3: the sport wash is 12%, the Home Today card's, and the halo that sat
 * behind the icon corner is gone with the app's other glows. The title is
 * the card's one big line (the H2 step). A lift day passes `figure`, the
 * drawing of its main lift, which stands at the right. A run passes its
 * runner, the one Home's run card draws, so the two Today cards and
 * Train's two tabs share one layout.
 */

import type { ReactNode } from "react";
import {
  ChevronRight,
  MoreHorizontal,
  Play,
  Footprints,
  Dumbbell,
} from "lucide-react";
import MetaLine from "@/components/ui/MetaLine";
import { cn } from "@/lib/utils";
import { Button, type ButtonVariant } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { HeroLineRow } from "@/components/home/SessionHero";
import type { HeroLine } from "@/lib/homeHero";
import type { CoverPhoto } from "@/lib/planPhotos";

interface SessionCommandCardProps {
  /** Temporal status label — "Up next", "Due today", "Tomorrow", "Pending". */
  eyebrow: string;
  title: string;
  description?: string;
  meta: string[];
  sport: "run" | "lift";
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
  /** A picture of the session, drawn at the right of the title in place
   *  of the sport icon tile (or beside the prescription line under the
   *  photo cover when `coverPhoto` is supplied). */
  figure?: ReactNode;
  /** Makes the picture a button that opens a guide to the session, as a
   *  lift row's drawing opens its form pictures; it is then named for
   *  screen readers by `figureLabel`. */
  onFigurePress?: () => void;
  figureLabel?: string;
  /** Drawn in the primary action's place: the day card carries the In
   *  progress strip there while its workout is under way. */
  action?: ReactNode;
  /** Keep the command prominent while leaving more room for a surrounding agenda. */
  compact?: boolean;
  /** Home's numbers line for the same session (`liftHeroLine`,
   *  `runHeroLine`): the lead lift's weight and reps against last time,
   *  or a first session's step. */
  line?: HeroLine | null;
  /** Editorial plan/focus photograph across the card's top band; when set
   *  on a full-size card, the anatomical `figure` steps down into the
   *  prescription row right below it. */
  coverPhoto?: CoverPhoto | null;
}

export default function SessionCommandCard({
  eyebrow,
  title,
  description,
  meta,
  sport,
  primaryActionLabel,
  onPrimaryAction,
  primaryActionIcon,
  primaryActionVariant,
  primaryActionDisabled = false,
  onManage,
  figure,
  onFigurePress,
  figureLabel,
  action,
  compact = false,
  line,
  coverPhoto = null,
}: SessionCommandCardProps) {
  const isRun = sport === "run";
  const Icon = isRun ? Footprints : Dumbbell;
  // Single-hue directional colour bleed matching Home's SessionHero.
  const surfaceClass = isRun
    ? "session-bleed-card session-bleed-card--run"
    : "session-bleed-card session-bleed-card--lift";
  const tileClass = isRun ? "bg-running/12" : "bg-lifting/12";
  const accentText = isRun ? "text-running-strong" : "text-lifting-strong";
  const hasPhotoCover = Boolean(coverPhoto && !compact);

  const actionButton =
    action ??
    (primaryActionLabel && onPrimaryAction && (
      <Button
        /* The screen's one full-width filled button is neutral, as
           Home's Start is (DS4, DESIGN_GUIDE §14i, §14m rule 12):
           the sport keeps its colour on the card's wash, its eyebrow
           and its picture, not on the button. */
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

  return (
    <section
      aria-label={`${eyebrow}: ${title}`}
      className={cn(
        "relative overflow-hidden card-shadow",
        hasPhotoCover
          ? "rounded-2xl bg-card"
          : cn(compact ? "rounded-xl" : "rounded-2xl", surfaceClass)
      )}
    >
      {hasPhotoCover && coverPhoto ? (
        <>
          <div className="@container relative isolate flex min-h-[152px] flex-col justify-end px-4 pb-3.5 pt-10 text-stage-foreground">
            <img
              src={coverPhoto.src}
              alt=""
              aria-hidden="true"
              decoding="async"
              draggable={false}
              className="absolute inset-0 -z-10 size-full object-cover"
              style={{ objectPosition: coverPhoto.focus ?? "center" }}
            />
            <span aria-hidden="true" className="photo-hero-scrim -z-10" />
            {onManage && (
              <IconButton
                aria-label="Manage session"
                variant="ghost"
                icon={<MoreHorizontal />}
                onClick={onManage}
                className="absolute right-2 top-2 bg-black/35 text-stage-foreground backdrop-blur-sm hover:bg-black/50 focus-visible:ring-stage-foreground focus-visible:ring-offset-stage"
              />
            )}
            <div className={cn("min-w-0", onManage && "pr-[44px]")}>
              <p className="inline-flex items-center gap-1.5 text-sm font-bold text-stage-foreground/90">
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-2 rounded-full",
                    isRun ? "bg-running" : "bg-lifting"
                  )}
                />
                {eyebrow}
              </p>
              <h3 className="mt-1 font-extrabold tracking-tight text-stage-foreground text-balance text-hero leading-[1.05]">
                {title}
              </h3>
              {description && (
                <p className="mt-1.5 text-sm font-medium text-stage-foreground/90">
                  <InlineNumerals>{description}</InlineNumerals>
                </p>
              )}
              {meta.length > 0 && (
                <div className="mt-1.5">
                  <MetaLine
                    items={meta}
                    className="font-medium text-stage-foreground/85"
                  />
                </div>
              )}
              {figure && onFigurePress && figureLabel && (
                <Button
                  variant="ghost"
                  className="mt-1 -ml-4 hidden @max-[14em]:inline-flex text-stage-foreground hover:bg-white/10"
                  onClick={onFigurePress}
                >
                  {figureLabel}
                </Button>
              )}
            </div>
          </div>
          {(figure || line || actionButton) && (
            <div className="@container space-y-3 p-4">
              {/* Under a photograph the small drawing rides beside the
                  line. A drawing that opens a guide and has no line to
                  ride beside (a run's card) says what it opens, across
                  the row: alone, it read as a picture left behind and
                  nothing showed it could be tapped. One that opens
                  nothing and has no line is left out, since the
                  photograph is the card's picture. */}
              {(line || (figure && onFigurePress)) && (
                <div className="flex items-center gap-3">
                  {figure && onFigurePress ? (
                    <Button
                      variant="ghost"
                      className={cn(
                        "h-auto rounded-xl p-0 @max-[14em]:hidden",
                        line
                          ? "shrink-0"
                          : "min-w-0 flex-1 justify-start gap-3 text-left"
                      )}
                      aria-label={figureLabel}
                      onClick={onFigurePress}
                    >
                      <span
                        aria-hidden="true"
                        className="flex size-16 shrink-0 items-center justify-center overflow-hidden [&_img]:max-h-16 [&_img]:w-auto [&_svg]:max-h-16"
                      >
                        {figure}
                      </span>
                      {!line && figureLabel && (
                        <>
                          <span
                            data-figure-label=""
                            className="min-w-0 flex-1 text-base font-bold text-foreground"
                          >
                            {figureLabel}
                          </span>
                          <ChevronRight
                            className="mr-1 size-4 shrink-0 text-muted-foreground"
                            aria-hidden="true"
                          />
                        </>
                      )}
                    </Button>
                  ) : figure ? (
                    <div
                      className="flex size-16 shrink-0 items-center justify-center overflow-hidden @max-[14em]:hidden [&_img]:max-h-16 [&_img]:w-auto [&_svg]:max-h-16"
                      aria-hidden="true"
                    >
                      {figure}
                    </div>
                  ) : null}
                  {line && (
                    <HeroLineRow
                      line={line}
                      sport={sport}
                      className="min-w-0 flex-1"
                    />
                  )}
                </div>
              )}
              {actionButton}
            </div>
          )}
        </>
      ) : (
        <div
          className={cn(
            "@container relative",
            compact ? "space-y-3 p-3" : "space-y-3 p-4"
          )}
        >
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
              {/* The name at Home's hero size, 36px (DS4 §14m rule 2: the
                hero holds the screen's largest text), so one session has
                one size on Home and on Train. The plan page's compact
                card keeps the H2 step. */}
              <h3
                className={cn(
                  "mt-1 font-extrabold tracking-tight text-foreground text-balance",
                  compact ? "text-h2 leading-tight" : "text-hero leading-[1.05]"
                )}
              >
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
                    items={meta}
                    className="font-medium text-foreground"
                  />
                </div>
              )}
              {figure && onFigurePress && figureLabel && (
                <Button
                  variant="ghost"
                  className={cn(
                    "mt-1 -ml-4 hidden @max-[14em]:inline-flex",
                    accentText
                  )}
                  onClick={onFigurePress}
                >
                  {figureLabel}
                </Button>
              )}
            </div>
            {figure && onFigurePress ? (
              <Button
                variant="ghost"
                className="h-auto shrink-0 -my-1 p-0 @max-[14em]:hidden"
                aria-label={figureLabel}
                onClick={onFigurePress}
              >
                <span
                  aria-hidden="true"
                  className="inline-flex bleed-figure-host"
                >
                  {figure}
                </span>
              </Button>
            ) : figure ? (
              <div
                className="shrink-0 -my-1 @max-[14em]:hidden bleed-figure-host"
                aria-hidden="true"
              >
                {figure}
              </div>
            ) : (
              <div
                className={cn(
                  compact
                    ? "size-10 rounded-xl flex @max-[14em]:hidden items-center justify-center shrink-0"
                    : "size-12 rounded-lg flex @max-[14em]:hidden items-center justify-center shrink-0",
                  tileClass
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
      )}
    </section>
  );
}
