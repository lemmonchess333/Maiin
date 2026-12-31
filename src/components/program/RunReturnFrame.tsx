import type { CSSProperties, ReactNode } from "react";
import { m, type Transition } from "framer-motion";
import { ChevronLeft, X } from "lucide-react";
import MotionMaxRoot from "@/components/MotionMaxRoot";
import BottomSheet, { SheetDisc } from "@/components/ui/BottomSheet";
import InlineNumerals from "@/components/ui/InlineNumerals";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import { returnGap } from "@/features/program/runReturn";
import returnTrail from "@/assets/plan/return-mottolone.webp";

/** The same welcome for a runner picking a session or resuming a stage.
 * Long choices scroll with their question. Only short actions sit below it. */
export default function RunReturnFrame({
  open,
  onClose,
  description,
  firstName,
  daysAway,
  lastRunTemplateId,
  saving = false,
  preview,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  description: string;
  firstName?: string;
  daysAway: number;
  lastRunTemplateId?: string;
  saving?: boolean;
  preview?: {
    name: string;
    detail: string;
    photo: string;
    layoutId?: string;
    transition: Transition;
    back: () => void;
  };
  children: ReactNode;
  footer?: ReactNode;
}) {
  const last = RUN_TEMPLATES.find((run) => run.id === lastRunTemplateId);
  return (
    <BottomSheet
      open={open}
      onOpenChange={(v) => {
        if (!v && !saving) onClose();
      }}
      dismissible={!saving}
      onBack={preview?.back}
      title="Welcome back"
      description={description}
      hideHeader
      maxHeight="max-h-[95dvh]"
      className="overflow-hidden"
    >
      <MotionMaxRoot>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-4">
          <div className="relative isolate -mx-4 flex min-h-[clamp(205px,38svh,385px)] flex-col justify-between overflow-hidden bg-black p-4 text-white">
            {preview ? (
              <m.img
                src={preview.photo}
                alt=""
                layoutId={preview.layoutId}
                transition={preview.transition}
                className="absolute inset-0 size-full object-cover object-[50%_30%]"
              />
            ) : (
              <img
                src={returnTrail}
                className="absolute inset-0 size-full object-cover object-[50%_38%]"
                alt=""
              />
            )}
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-linear-to-t from-black/90 via-black/10 to-transparent"
            />
            <div className="relative dark on-photo flex items-center justify-between">
              {preview ? (
                <SheetDisc
                  label="Back"
                  icon={ChevronLeft}
                  onClick={preview.back}
                />
              ) : (
                <span />
              )}
              {!saving && (
                <SheetDisc label="Close" icon={X} onClick={onClose} />
              )}
            </div>
            <div
              className="relative mt-14"
              aria-live="polite"
              aria-atomic="true"
            >
              <h2
                className="photo-hero__title text-white text-pretty wrap-anywhere"
                style={
                  {
                    "--title-size": "2.5rem",
                    "--title-cap": "3.5rem",
                    "--title-fit": "11vw",
                  } as CSSProperties
                }
              >
                {preview
                  ? preview.name
                  : firstName
                    ? `Welcome back, ${firstName}`
                    : "Welcome back"}
              </h2>
              <p className="mt-2 text-sm text-white">
                <InlineNumerals>
                  {preview
                    ? preview.detail
                    : last
                      ? `Your last run was ${last.name}, ${returnGap(daysAway)} ago.`
                      : `It’s been ${returnGap(daysAway)} since your last run`}
                </InlineNumerals>
              </p>
            </div>
          </div>
          <div className="space-y-3 py-4">{children}</div>
        </div>
        {footer && <div className="space-y-1 px-4 pb-2 pt-2">{footer}</div>}
      </MotionMaxRoot>
    </BottomSheet>
  );
}
