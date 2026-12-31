import type { CSSProperties, ReactNode } from "react";
import type { Transition } from "framer-motion";
import { Play, X } from "lucide-react";
import { PhotoHeroFrame } from "@/components/home/SessionHero";
import MotionMaxRoot from "@/components/MotionMaxRoot";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import InlineNumerals from "@/components/ui/InlineNumerals";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import { returnGap } from "@/features/program/runReturn";
import returnTrail from "@/assets/plan/return-mottolone.webp";

/** The welcome takes the run's place on Home. The week and navigation
 * remain available, and any plan choices scroll with the rest of Home. */
export default function RunReturnFrame({
  firstName,
  daysAway,
  lastRunTemplateId,
  duration,
  preview,
  children,
  action,
}: {
  firstName?: string;
  daysAway: number;
  lastRunTemplateId?: string;
  duration?: number;
  preview?: {
    name: string;
    detail: string;
    photo: string;
    layoutId?: string;
    transition: Transition;
    onClose: () => void;
  };
  children?: ReactNode;
  action?: {
    label: string;
    isPreview?: boolean;
    onPress: () => void;
    onSecondary: () => void;
  };
}) {
  const last = RUN_TEMPLATES.find((run) => run.id === lastRunTemplateId);
  const title = firstName ? (
    <>
      Welcome back, <span className="block">{firstName}</span>
    </>
  ) : (
    "Welcome back"
  );
  return (
    <section aria-label="Welcome back" data-run-return="">
      <MotionMaxRoot>
        <PhotoHeroFrame
          photo={preview?.photo ?? returnTrail}
          sharedCrop={preview ? "50% 30%" : "51% 45%"}
          photoMotion={
            preview && {
              layoutId: preview.layoutId,
              transition: preview.transition,
            }
          }
          data-hero=""
          data-hero-sport="run"
        >
          {preview && (
            <div className="mb-2 flex justify-end">
              <IconButton
                aria-label="Close"
                variant="secondary"
                icon={<X className="size-[18px]" />}
                className="pointer-events-auto hero-look"
                onClick={preview.onClose}
              />
            </div>
          )}
          <div aria-live="polite" aria-atomic="true">
            <h2
              className="photo-hero__title text-foreground wrap-anywhere"
              style={
                {
                  "--title-size": "2.5rem",
                  "--title-cap": "3.5rem",
                  "--title-fit": "10.3cqi",
                  lineHeight: 1.02,
                } as CSSProperties
              }
            >
              {preview?.name ?? title}
            </h2>
            <div className="mt-2">
              {duration != null && (
                <p className="text-base font-bold leading-snug text-foreground">
                  <InlineNumerals>{`${duration} min · Conversational pace`}</InlineNumerals>
                </p>
              )}
              <p className="mt-0.5 text-sm font-medium text-foreground">
                <InlineNumerals>
                  {preview
                    ? preview.detail
                    : last
                      ? `Your last run was ${last.name}, ${returnGap(daysAway)} ago.`
                      : `It’s been ${returnGap(daysAway)} since your last run.`}
                </InlineNumerals>
              </p>
            </div>
          </div>
          {children && (
            <div className="pointer-events-auto mt-4 space-y-3">{children}</div>
          )}
          {action && (
            <div className="pointer-events-auto mt-4 flex flex-wrap items-center justify-center gap-x-[10px] gap-y-1">
              <Button
                variant="neutral"
                className="min-w-0 basis-[10.5rem] grow gap-[8px] py-2 text-base"
                onClick={action.onPress}
              >
                {!action.isPreview && (
                  <Play
                    aria-hidden="true"
                    className="size-[16px] shrink-0 fill-current"
                  />
                )}
                {action.label}
              </Button>
              <Button
                variant="ghost"
                className="shrink-0 px-3 @[16rem]:-mr-[8px]"
                onClick={action.onSecondary}
              >
                {preview ? "Back to choices" : "Not now"}
              </Button>
            </div>
          )}
        </PhotoHeroFrame>
      </MotionMaxRoot>
    </section>
  );
}
