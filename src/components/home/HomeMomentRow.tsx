import WeekCovers from "@/components/review/WeekCovers";
import { rememberReviewStack } from "@/lib/reviewCovers";
import type { CSSProperties, ReactNode } from "react";
import FirstLiftMedal from "@/components/workout/FirstLiftMedal";
import { Link } from "react-router-dom";
import { ChevronRight, ShieldCheck } from "lucide-react";
import { LiftIcon } from "@/components/icons/TroposIcons";
import { PRESS_CARD } from "@/components/ui/buttonClasses";
import InlineNumerals from "@/components/ui/InlineNumerals";
import { formatKitLoad } from "@/features/program/loadSteps";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { isCustomExerciseId } from "@/lib/customExercises";
import { formArtCutoutUrl, getFormArtCutout } from "@/lib/formArtCutouts";
import { haptic } from "@/lib/haptic";
import { track as trackHomeEvent } from "@/lib/homeAnalytics";
import { momentWords, type HomeMoment } from "@/lib/homeMoment";
import type { LastReward } from "@/lib/lastReward";
import { liftUnitLabel, liftVolumeIn } from "@/lib/liftLoad";
import { reviewPhoto } from "@/lib/reviewPhoto";
import { runPoseUrl } from "@/lib/runPoses";
import { cn } from "@/lib/utils";
import { keepHyphens } from "@/utils/formatters";
import "@/styles/archivo-cover.css";

/** A mark in the sport's tint, where there is no drawing to show. */
function Disc({ children }: { children: ReactNode }) {
  return (
    <span className="flex size-[60px] items-center justify-center rounded-full bg-lifting/15 text-lifting-strong">
      {children}
    </span>
  );
}

function RewardPicture({ reward }: { reward: LastReward }) {
  if (reward.first && reward.sport === "lift") return <FirstLiftMedal />;
  const cutout = reward.exerciseId ? getFormArtCutout(reward.exerciseId) : null;
  const src =
    reward.sport === "run"
      ? runPoseUrl(
          reward.best?.kind === "fastestEffort" ? "run-fast" : "run-easy"
        )
      : cutout && formArtCutoutUrl(cutout);
  return src ? (
    <img
      src={src}
      alt=""
      draggable={false}
      className="exercise-drawing max-h-[80px] w-auto max-w-[84px] object-contain"
    />
  ) : (
    <Disc>
      <LiftIcon className="size-8" />
    </Disc>
  );
}

const ROW = cn(
  /* It ends on the card's own edges, so the whole width takes the tap. */
  "@container -mx-4 -mt-1.5 flex min-h-[84px] flex-wrap items-center gap-y-1 rounded-t-xl px-4 pb-3 text-left",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary",
  PRESS_CARD
);

/**
 * The line at the head of Home's week card on a day with something to say
 * about the person (`homeMoment`): one picture, one fact, and a tap to what
 * it is about. The shield opens the streak's days, last week its review, and
 * a first or a best the session it was in.
 */
export default function HomeMomentRow({
  moment,
  onOpenStreak,
}: {
  moment: HomeMoment;
  onOpenStreak: () => void;
}) {
  const distanceUnit = useDistanceUnit();
  const liftUnit = useLiftUnit();
  const reward = moment.kind === "reward" ? moment.reward : null;
  const { kicker, title, line } = momentWords(
    moment,
    {
      distanceUnit,
      load: (kg, exerciseId) => formatKitLoad(kg, liftUnit, exerciseId),
      volume: (kg) =>
        `${Math.round(liftVolumeIn(kg, liftUnit)).toLocaleString("en-GB")} ${liftUnitLabel(liftUnit)}`,
    },
    isCustomExerciseId(reward?.exerciseId)
  );
  /* The label wears the sport's colour, as the picture beside it does. */
  const ofRuns =
    moment.kind === "review"
      ? !moment.lifts && moment.runs > 0
      : reward?.sport === "run";
  const opened = () => {
    haptic("light");
    trackHomeEvent("home_card_tapped", { card: "moment", action: "details" });
  };

  const words = (
    <>
      <span
        aria-hidden="true"
        className="relative flex h-[72px] w-[76px] shrink-0 items-center justify-center"
      >
        {moment.kind === "streak" ? (
          <Disc>
            <ShieldCheck className="size-8" />
          </Disc>
        ) : moment.kind === "review" ? (
          moment.covers?.length ? (
            <WeekCovers covers={moment.covers} mini />
          ) : (
            <img
              src={reviewPhoto(moment.weekKey, moment)}
              alt=""
              draggable={false}
              className="size-[72px] rounded-lg object-cover object-[50%_20%]"
            />
          )
        ) : (
          <RewardPicture reward={moment.reward} />
        )}
      </span>
      {/* At large text the picture and arrow share the top line. The
          words use the full width below, with no stray arrow after them. */}
      <span className="min-w-0 flex-1 px-3 [overflow-wrap:anywhere] @max-[18em]:px-2 @max-[14em]:order-last @max-[14em]:basis-full @max-[14em]:px-0">
        {kicker && (
          <span
            className={cn(
              "block text-xs font-semibold",
              ofRuns ? "text-running-strong" : "text-lifting-strong"
            )}
          >
            {kicker}
          </span>
        )}
        {moment.kind === "review" ? (
          <span
            className="photo-hero__title block py-[3px] text-foreground"
            style={
              {
                "--title-size": "1.5rem",
                "--title-cap": "34px",
                "--title-fit": "1.5rem",
              } as CSSProperties
            }
          >
            {title}
          </span>
        ) : (
          <span className="block text-base font-bold leading-snug text-foreground text-balance [overflow-wrap:anywhere]">
            <InlineNumerals>{keepHyphens(title)}</InlineNumerals>
          </span>
        )}
        <span className="block text-sm text-muted-foreground text-pretty">
          <InlineNumerals>{line}</InlineNumerals>
        </span>
      </span>
      <ChevronRight
        aria-hidden="true"
        className="ml-auto size-4 shrink-0 text-muted-foreground"
      />
    </>
  );

  return (
    <div className="border-b border-border" data-home-moment={moment.kind}>
      {moment.kind === "streak" ? (
        <button
          type="button"
          aria-haspopup="dialog"
          className={cn(ROW, "w-[calc(100%+2rem)]")}
          onClick={() => {
            opened();
            onOpenStreak();
          }}
        >
          {words}
        </button>
      ) : (
        <Link
          to={
            moment.kind === "review"
              ? "/review"
              : `/${moment.reward.sport === "run" ? "run" : "workout"}/${moment.reward.id}`
          }
          className={ROW}
          onClick={(event) => {
            if (
              moment.kind === "review" &&
              moment.covers?.length &&
              !event.ctrlKey &&
              !event.metaKey &&
              !event.shiftKey
            )
              rememberReviewStack(event.currentTarget, moment.covers);
            opened();
          }}
        >
          {words}
        </Link>
      )}
    </div>
  );
}
