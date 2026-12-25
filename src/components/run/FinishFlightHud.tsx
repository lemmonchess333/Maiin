import type { ReactNode } from "react";
import { Share2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import FlightFoot from "@/components/run/FlightFoot";
import FlightHead from "@/components/run/FlightHead";
import FlightVideoMaking from "@/components/run/FlightVideoMaking";
import type { FlightVideo, VideoButtons } from "@/hooks/useFlightVideo";
import type { FlightClock } from "@/lib/flyover/clock";
import type { FlightPlace, RunTotals } from "@/lib/flyover/figures";
import type { FlightCaption } from "@/lib/flyover/moments";
import { cn } from "@/lib/utils";

interface FinishFlightHudProps {
  title: string;
  when: string | null;
  run: RunTotals;
  /** The figures follow these, not a render: see `FlightText`. */
  clock: FlightClock;
  now: () => FlightPlace;
  caption: FlightCaption | null;
  /** The run's shape filling in. Not there before there is a flight. */
  shape: ReactNode;
  /** The flight has landed: Skip gives way to what comes next. */
  landed: boolean;
  video: FlightVideo;
  shareRef?: VideoButtons["shareRef"];
  cancelRef?: VideoButtons["cancelRef"];
  onVideo: () => void;
  onCancelVideo: () => void;
  /** To the finish screen: skipping the flight, or after it. */
  onLeave: () => void;
  onSave: () => void;
}

/**
 * What stands over the flight that opens a run's finish: the run's name and
 * a way out at the top, and at the foot the distance counting up as the
 * screen's one figure. Landed, the run's shape gives its place to the two
 * things to do next, so nothing above it moves.
 */
export default function FinishFlightHud({
  title,
  when,
  run,
  clock,
  now,
  caption,
  shape,
  landed,
  video,
  shareRef,
  cancelRef,
  onVideo,
  onCancelVideo,
  onLeave,
  onSave,
}: FinishFlightHudProps) {
  const ready = video.state === "ready";
  return (
    <>
      <FlightHead title={title} when={when}>
        <Button
          variant="ghost"
          onClick={onLeave}
          className="bg-stage/65 text-stage-foreground hover:bg-stage/80"
        >
          {landed ? "Details" : "Skip"}
        </Button>
      </FlightHead>

      <FlightFoot
        run={run}
        clock={clock}
        now={now}
        caption={caption}
        pace="average"
        givesWay="[@container_flight_(max-height:20rem)]:hidden"
      >
        {/* Room for the shape, and for the two buttons after it: one over
            the other where the text is that large. */}
        <div className="mt-[8px] flex min-h-[60px] flex-wrap items-end gap-[12px] [@container_flight_(max-width:14rem)]:min-h-[108px]">
          {video.state === "making" ? (
            <FlightVideoMaking
              percent={video.percent}
              cancelRef={cancelRef}
              onCancel={onCancelVideo}
            />
          ) : landed ? (
            <>
              {/* On an iPhone the making outlasts the tap that asked for
                  it, so the share sheet waits for another: without a word
                  the count went to 100% and nothing happened. */}
              <p
                role="status"
                className={
                  ready
                    ? "-mb-[4px] w-full text-sm/[16px] font-medium"
                    : "sr-only"
                }
              >
                {ready ? "Your video is ready to share." : ""}
              </p>
              {video.state !== "none" && (
                <Button
                  ref={shareRef}
                  variant="ghost"
                  leftIcon={<Share2 className="size-4" aria-hidden="true" />}
                  onClick={onVideo}
                  className={cn(
                    "pointer-events-auto min-w-fit flex-1",
                    ready
                      ? "bg-stage-foreground text-stage hover:bg-stage-foreground/90"
                      : "bg-stage-foreground/15 text-stage-foreground hover:bg-stage-foreground/25"
                  )}
                >
                  Share video
                </Button>
              )}
              <Button
                variant="neutral"
                onClick={onSave}
                className="pointer-events-auto min-w-fit flex-1 bg-stage-foreground text-stage hover:bg-stage-foreground/90"
              >
                Save run
              </Button>
            </>
          ) : (
            shape
          )}
        </div>
      </FlightFoot>
    </>
  );
}
