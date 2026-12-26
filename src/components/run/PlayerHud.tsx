import { X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import FlightFoot from "@/components/run/FlightFoot";
import FlightHead from "@/components/run/FlightHead";
import FlightText from "@/components/run/FlightText";
import FlightTimeline from "@/components/run/FlightTimeline";
import FlightVideoMaking from "@/components/run/FlightVideoMaking";
import type { FlightPlayer } from "@/hooks/useFlightPlayer";
import type { FlightVideo, VideoButtons } from "@/hooks/useFlightVideo";
import type { PlannedFlight } from "@/lib/flyover/flight";
import type { FlightCaption } from "@/lib/flyover/moments";
import { gapWords, type GhostChoice, type GhostRace } from "@/lib/runGhost";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";

/** The ghost in the flyover (Run32): a past run of yours on this route
 *  or an earlier edition of the same catalogue race. */
export interface FlyoverGhost {
  race: Pick<GhostRace, "at">;
  choice: GhostChoice;
  /** Switches between your best and last time; absent when they are the
   *  same run. */
  onSwitch?: () => void;
}

interface PlayerHudProps {
  title: string;
  when: string | null;
  flight: PlannedFlight;
  player: FlightPlayer;
  caption: FlightCaption | null;
  ghost: FlyoverGhost | null;
  /** Reduce Motion: nothing plays. */
  still: boolean;
  video: FlightVideo;
  shareRef: VideoButtons["shareRef"];
  cancelRef: VideoButtons["cancelRef"];
  onVideo: () => void;
  onCancelVideo: () => void;
  onClose: () => void;
}

/** The figure gives most of its size up to the picture: this one is looked
 *  round, and has a dock under it. */
const FIGURE_SCALE = 0.62;

const OVER_MAP = "bg-stage/65 text-stage-foreground hover:bg-stage/80";
/** Three in a row on any phone, so their words stop growing where one would
 *  push another off it. */
const DOCK_TEXT = "whitespace-nowrap text-[length:min(0.9375rem,22px)]";
const IN_DOCK = cn(
  DOCK_TEXT,
  "px-[12px] text-stage-foreground hover:bg-stage-foreground/10"
);

/** What stands over the flyover of a saved run: its name, the video and the
 *  way out at the top; at the foot the same words as the finish's flight,
 *  the timeline to move it by, and the dock. */
export default function PlayerHud({
  title,
  when,
  flight,
  player,
  caption,
  ghost,
  still,
  video,
  shareRef,
  cancelRef,
  onVideo,
  onCancelVideo,
  onClose,
}: PlayerHudProps) {
  const { clock, now, run, track, best, shape } = flight;
  const { phase, camera, speed } = player;
  const making = video.state === "making";
  const landed = phase === "landed";
  const playing = phase === "flying" || phase === "loading";
  /** The camera's button says what it does. */
  const goesUp = still || landed || camera === "follow";

  return (
    <>
      <FlightHead title={title} when={when}>
        <span role="status" className="sr-only">
          {video.state === "ready" ? "Your video is ready to share." : ""}
        </span>
        {(video.state === "offered" || video.state === "ready") && (
          <Button
            ref={shareRef}
            variant="ghost"
            disabled={phase === "loading"}
            onClick={onVideo}
            className={cn(
              "whitespace-nowrap",
              video.state === "ready"
                ? "bg-stage-foreground text-stage hover:bg-stage-foreground/90"
                : OVER_MAP
            )}
          >
            Share video
          </Button>
        )}
        <IconButton
          aria-label="Close flyover"
          variant="ghost"
          icon={<X className="size-5" />}
          onClick={onClose}
          className={cn("shrink-0", OVER_MAP)}
        />
      </FlightHead>

      <FlightFoot
        run={run}
        clock={clock}
        now={now}
        caption={caption}
        // At the end there is no pace there and then: the run's own.
        pace={landed ? "average" : "now"}
        scale={FIGURE_SCALE}
        givesWay="[@container_flight_(max-height:26.5rem)]:hidden"
        // The gap to the ghost is a time too.
        stays={ghost ? 0 : 1}
        above={
          /* The ghost (Run32): how far apart you were, and the switch
             between your best and last time. */
          ghost &&
          !making && (
            <div
              data-testid="flyover-ghost"
              className="mb-[4px] flex flex-wrap items-center justify-between gap-x-[8px] gap-y-[4px]"
            >
              <p className="inline-flex min-w-0 items-center gap-[8px] text-[length:min(0.9375rem,22px)] font-semibold text-stage-foreground">
                <span
                  aria-hidden="true"
                  className="size-2.5 shrink-0 rounded-full bg-running/45 ring-1 ring-stage-foreground/60"
                />
                <FlightText
                  clock={clock}
                  say={() =>
                    gapWords(ghost.race.at(now().clockMs).gapSec, ghost.choice)
                  }
                  className="font-mono tabular-nums"
                />
              </p>
              {ghost.onSwitch && (
                <Button
                  variant="ghost"
                  onClick={() => {
                    haptic("select");
                    ghost.onSwitch?.();
                  }}
                  className={cn(
                    "pointer-events-auto px-[12px] text-[length:min(0.9375rem,22px)]",
                    OVER_MAP
                  )}
                >
                  {ghost.choice === "best"
                    ? "Race last time"
                    : "Race your best"}
                </Button>
              )}
            </div>
          )
        }
      >
        <div className="pointer-events-auto mt-[8px]">
          <FlightTimeline
            run={run}
            shape={shape}
            best={best}
            totalDistM={track.totalDistM}
            clock={clock}
            now={now}
            disabled={making}
            onHold={player.pause}
            onSeek={player.seek}
          />
        </div>

        {/* Under Reduce Motion nothing plays, and the one camera there is
            brings back the whole route. */}
        {making ? (
          <div className="mt-[12px]">
            <FlightVideoMaking
              percent={video.percent}
              cancelRef={cancelRef}
              onCancel={onCancelVideo}
            />
          </div>
        ) : (
          <div className="pointer-events-auto mt-[12px] grid grid-cols-[1fr_auto_1fr] items-center gap-[8px]">
            <Button
              variant="ghost"
              onClick={() => {
                haptic("select");
                player.toggleCamera();
              }}
              className={cn(IN_DOCK, "-ml-[12px] justify-self-start")}
            >
              {goesUp ? "Overview" : "Follow"}
            </Button>
            {!still && (
              <>
                <Button
                  variant="neutral"
                  onClick={() => {
                    haptic("select");
                    player.togglePlay();
                  }}
                  className={cn(
                    DOCK_TEXT,
                    "min-w-[112px] bg-stage-foreground text-stage hover:bg-stage-foreground/90"
                  )}
                >
                  {landed ? "Replay" : playing ? "Pause" : "Play"}
                </Button>
                <Button
                  variant="ghost"
                  aria-label={`Playback speed ${speed}x`}
                  onClick={() => {
                    haptic("select");
                    player.changeSpeed();
                  }}
                  className={cn(
                    IN_DOCK,
                    "-mr-[12px] min-w-[52px] justify-self-end font-mono tabular-nums"
                  )}
                >
                  {speed}×
                </Button>
              </>
            )}
          </div>
        )}
      </FlightFoot>
    </>
  );
}
