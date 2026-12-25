import { useEffect, useState } from "react";
import { Share } from "lucide-react";
import BottomSheet from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import RangeInput from "@/components/ui/RangeInput";
import SegmentedControl from "@/components/ui/SegmentedControl";
import SectionLabel from "@/components/ui/SectionLabel";
import Select from "@/components/ui/Select";
import ProgressPhotoThumb from "./ProgressPhotoThumb";
import {
  POSES,
  POSE_LABELS,
  sharedPoses,
  type Pose,
  type ProgressDay,
  type ProgressPhoto,
} from "@/lib/progressPhotos";
import { parseLocalDate } from "@/lib/dateHelpers";
import { formatDayMonthYear } from "@/utils/formatters";
import {
  formatBodyWeight,
  formatBodyWeightDelta,
  type BodyWeightUnit,
} from "@/lib/weightUnits";

const dayLabel = (date: string) => formatDayMonthYear(parseLocalDate(date));

function nearestWeightKg(
  date: string,
  points: readonly { date: string; trend: number; actual: number }[] | undefined
): number | null {
  if (!points || points.length === 0) return null;
  const targetMs = parseLocalDate(date).getTime();
  let bestKg: number | null = null;
  let bestDiff = 8 * 86_400_000;
  for (const p of points) {
    const diff = Math.abs(parseLocalDate(p.date).getTime() - targetMs);
    if (diff < bestDiff) {
      const value =
        Number.isFinite(p.trend) && p.trend > 0 ? p.trend : p.actual;
      if (Number.isFinite(value) && value > 0) {
        bestDiff = diff;
        bestKg = value;
      }
    }
  }
  return bestKg;
}

/**
 * Two days compared pose against pose, either side by side or with an
 * interactive before/after curtain slider. Shows nearest 7-day trend
 * weight and delta when body weight is visible.
 */
export default function ProgressPhotoCompareSheet({
  open,
  days,
  initial,
  urls,
  decrypting,
  ensureDecrypted,
  onClose,
  onShare,
  weightPoints,
  weightUnit = "kg",
  hideWeightNumber = false,
}: {
  open: boolean;
  days: readonly ProgressDay[];
  initial: { before: string; after: string };
  urls: Readonly<Record<string, string>>;
  decrypting: ReadonlySet<string>;
  ensureDecrypted: (photos: readonly ProgressPhoto[]) => void;
  onClose: () => void;
  /** Null where this device cannot hand an image on. */
  onShare:
    ((before: ProgressPhoto, after: ProgressPhoto) => Promise<void>) | null;
  weightPoints?: readonly { date: string; trend: number; actual: number }[];
  weightUnit?: BodyWeightUnit;
  hideWeightNumber?: boolean;
}) {
  const [before, setBefore] = useState(initial.before);
  const [after, setAfter] = useState(initial.after);
  const [pose, setPose] = useState<Pose | null>(null);
  const [viewMode, setViewMode] = useState<"side" | "slider">("side");
  const [splitPct, setSplitPct] = useState(50);
  const [sharing, setSharing] = useState(false);

  const beforeDay = days.find((d) => d.date === before);
  const afterDay = days.find((d) => d.date === after);
  const poses =
    beforeDay && afterDay && before !== after
      ? sharedPoses(beforeDay, afterDay)
      : [];
  const activePose = pose && poses.includes(pose) ? pose : (poses[0] ?? null);
  const left = activePose ? beforeDay?.byPose[activePose] : undefined;
  const right = activePose ? afterDay?.byPose[activePose] : undefined;

  useEffect(() => {
    if (open) {
      ensureDecrypted([left, right].filter((p): p is ProgressPhoto => !!p));
    }
  }, [open, left, right, ensureDecrypted]);

  const leftUrl = left ? urls[left.id] : undefined;
  const rightUrl = right ? urls[right.id] : undefined;
  const canSlide = Boolean(leftUrl && rightUrl);

  const beforeKg = !hideWeightNumber
    ? nearestWeightKg(before, weightPoints)
    : null;
  const afterKg = !hideWeightNumber
    ? nearestWeightKg(after, weightPoints)
    : null;
  const weightDeltaLabel = (() => {
    if (beforeKg == null || afterKg == null) return null;
    const diff = afterKg - beforeKg;
    if (Math.abs(diff) < 0.05) return "No weight change";
    const sign = diff > 0 ? "+" : "−";
    return `${sign}${formatBodyWeightDelta(Math.abs(diff), weightUnit, 1)}`;
  })();

  const daySelect = (
    label: string,
    value: string,
    onChange: (date: string) => void
  ) => (
    <label className="block space-y-2">
      <SectionLabel as="span">{label}</SectionLabel>
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        {days.map((d) => (
          <option key={d.date} value={d.date}>
            {dayLabel(d.date)}
          </option>
        ))}
      </Select>
    </label>
  );

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => {
        if (!next && !sharing) onClose();
      }}
      dismissible={!sharing}
      title="Compare"
      description="Two days side by side, pose against pose."
    >
      <div className="min-h-0 flex-1 overflow-y-auto space-y-4 px-5 pb-5 pt-3">
        <div className="grid grid-cols-2 gap-2">
          {daySelect("Before", before, setBefore)}
          {daySelect("After", after, setAfter)}
        </div>

        <SegmentedControl
          ariaLabel="Pose"
          size="sm"
          options={POSES.map((p) => ({
            value: p,
            label: POSE_LABELS[p],
            disabled: !poses.includes(p),
          }))}
          value={activePose}
          onChange={setPose}
        />

        {canSlide && before !== after && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SegmentedControl
              ariaLabel="Comparison view"
              size="sm"
              options={[
                { value: "side", label: "Side by side" },
                { value: "slider", label: "Slider" },
              ]}
              value={viewMode}
              onChange={setViewMode}
            />
            {weightDeltaLabel && (
              <span className="text-xs font-semibold font-mono tabular-nums text-muted-foreground">
                {weightDeltaLabel}
              </span>
            )}
          </div>
        )}

        {!canSlide && weightDeltaLabel && before !== after && (
          <p className="text-center text-xs font-semibold font-mono tabular-nums text-muted-foreground">
            {weightDeltaLabel}
          </p>
        )}

        {before === after ? (
          <p className="text-sm text-muted-foreground">
            Pick two different days.
          </p>
        ) : !activePose || !left || !right ? (
          <p className="text-sm text-muted-foreground">
            These two days have no pose in common.
          </p>
        ) : viewMode === "slider" && leftUrl && rightUrl ? (
          <div className="space-y-2">
            {/* The split is dragged, not the sheet: without the opt-out a
                drag that starts a little downward moved both, as the weight
                dial's would. */}
            <div
              data-vaul-no-drag
              className="relative aspect-[3/4] w-full overflow-hidden rounded-xl bg-muted select-none touch-none cursor-ew-resize"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                const rect = e.currentTarget.getBoundingClientRect();
                if (rect.width > 0) {
                  const pct = ((e.clientX - rect.left) / rect.width) * 100;
                  setSplitPct(Math.round(Math.min(95, Math.max(5, pct))));
                }
              }}
              onPointerMove={(e) => {
                if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                const rect = e.currentTarget.getBoundingClientRect();
                if (rect.width > 0) {
                  const pct = ((e.clientX - rect.left) / rect.width) * 100;
                  setSplitPct(Math.round(Math.min(95, Math.max(5, pct))));
                }
              }}
            >
              <img
                src={rightUrl}
                alt={`After, ${dayLabel(after)}`}
                className="h-full w-full object-cover pointer-events-none"
              />
              <div
                className="absolute inset-0 overflow-hidden pointer-events-none"
                style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
              >
                <img
                  src={leftUrl}
                  alt={`Before, ${dayLabel(before)}`}
                  className="h-full w-full object-cover"
                />
              </div>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 w-0.5 bg-card shadow"
                style={{ left: `${splitPct}%` }}
              >
                <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 size-8 rounded-full bg-card text-foreground border border-border shadow flex items-center justify-center text-xs font-bold">
                  ↔
                </div>
              </div>
            </div>
            <RangeInput
              min={5}
              max={95}
              value={splitPct}
              aria-label="Compare before and after slider"
              onChange={(e) => setSplitPct(Number(e.target.value))}
            />
            <div className="flex items-center justify-between text-xs font-mono tabular-nums text-muted-foreground">
              <span>
                {dayLabel(before)}
                {beforeKg != null
                  ? ` · ${formatBodyWeight(beforeKg, weightUnit)}`
                  : ""}
              </span>
              <span>
                {dayLabel(after)}
                {afterKg != null
                  ? ` · ${formatBodyWeight(afterKg, weightUnit)}`
                  : ""}
              </span>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                [before, left, beforeKg],
                [after, right, afterKg],
              ] as const
            ).map(([date, photo, kg]) => (
              <figure key={date} className="space-y-1">
                <ProgressPhotoThumb
                  url={urls[photo.id]}
                  decrypting={decrypting.has(photo.id)}
                  label={POSE_LABELS[photo.pose]}
                />
                <figcaption className="text-center font-mono text-xs tabular-nums text-muted-foreground">
                  {dayLabel(date)}
                  {kg != null ? ` · ${formatBodyWeight(kg, weightUnit)}` : ""}
                </figcaption>
              </figure>
            ))}
          </div>
        )}

        {onShare && left && right && before !== after && (
          <Button
            fullWidth
            leftIcon={<Share className="size-4" />}
            loading={sharing}
            onClick={async () => {
              setSharing(true);
              try {
                await onShare(left, right);
              } finally {
                setSharing(false);
              }
            }}
          >
            Share before and after
          </Button>
        )}
      </div>
    </BottomSheet>
  );
}
