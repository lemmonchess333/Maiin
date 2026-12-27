/**
 * Momentum Check-in card (CHECKIN-01) — the Weekly Review's decision
 * moment. Two bounded questions (plan feel + one next-week focus), a
 * single contextual next action, and a dismiss that won't re-nag for
 * the same review week. The review stays fully useful if this is
 * ignored — the card is additive, never a gate.
 *
 * Every response maps to NAVIGATION only (see momentumCheckin.ts):
 * no answer auto-changes programme volume, calorie targets or goals.
 * Answers are owner-only (`users/{uid}/checkins/{weekKey}`, rules
 * enforced) and are never copied to any social surface.
 */

import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { doc, getDoc } from "firebase/firestore";
import { X, CheckCircle2, CalendarCheck } from "lucide-react";
import { db } from "@/lib/firebase";
import { setDocGuarded } from "@/lib/firestoreWrite";
import { logger } from "@/lib/logger";
import { settleWrite } from "@/lib/settleWrite";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptic";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import SectionLabel from "@/components/ui/SectionLabel";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import {
  FEEL_OPTIONS,
  FOCUS_OPTIONS,
  resolveReviewNextAction,
  parseCheckin,
  type MomentumCheckin,
  type MomentumFocus,
  type PlanFeel,
  checkinDocPath,
} from "@/lib/momentumCheckin";
import { PRESS_BUTTON } from "@/components/ui/buttonClasses";

interface Props {
  uid: string;
  /** Reviewed week key — also the doc id (idempotent per week). */
  weekKey: string;
}

function checkinRef(uid: string, weekKey: string) {
  return doc(db, checkinDocPath(uid, weekKey));
}

function pillClass(selected: boolean): string {
  return cn(
    "min-h-[44px] px-3 rounded-xl text-xs font-semibold ",
    PRESS_BUTTON,
    selected
      ? "bg-primary-strong text-primary-foreground"
      : "bg-muted chip-edge text-foreground"
  );
}

export default function MomentumCheckinCard({ uid, weekKey }: Props) {
  const navigate = useNavigate();
  // undefined = loading, null = no doc yet (show the questions)
  const [existing, setExisting] = useState<MomentumCheckin | null | undefined>(
    undefined
  );
  const [feel, setFeel] = useState<PlanFeel | null>(null);
  const [focus, setFocus] = useState<MomentumFocus | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const snap = await getDoc(checkinRef(uid, weekKey));
        if (cancelled) return;
        setExisting(snap.exists() ? parseCheckin(snap.data()) : null);
      } catch (err) {
        logger.error("momentumCheckin: load failed", err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [uid, weekKey]);

  const save = async (record: MomentumCheckin) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      await settleWrite(setDocGuarded(checkinRef(uid, weekKey), record), {
        label: "momentumCheckin",
        onLateFailure: () =>
          toast.error("Your check-in from offline couldn’t be saved."),
      });
      setExisting(record);
    } catch (err) {
      logger.error("momentumCheckin: save failed", err);
      toast.error(
        record.dismissed
          ? "Couldn’t hide the check-in. Try again."
          : "Couldn’t save your check-in. Try again."
      );
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const submit = () => {
    if (!feel || savingRef.current) return;
    haptic("light");
    void save({
      weekKey,
      feel,
      focus,
      createdAt: Date.now(),
    });
  };

  const dismiss = () => {
    if (savingRef.current) return;
    haptic("light");
    void save({
      weekKey,
      feel: "good_fit",
      focus: null,
      dismissed: true,
      createdAt: Date.now(),
    });
  };

  // Loading, load-failed, or dismissed — render nothing.
  if (existing === undefined || existing?.dismissed) return null;

  // Read-back state: answered this week already.
  if (existing) {
    const action = resolveReviewNextAction(existing.feel, existing.focus);
    const feelLabel = FEEL_OPTIONS.find(
      (o) => o.value === existing.feel
    )?.label;
    const focusLabel = existing.focus
      ? FOCUS_OPTIONS.find((o) => o.value === existing.focus)?.label
      : null;
    return (
      <div className="p-4 rounded-2xl bg-card space-y-2 surface-flat">
        <SectionLabel as="h2">Momentum check-in</SectionLabel>
        <div className="flex items-start gap-2.5">
          <CheckCircle2
            className="mt-0.5 size-4 shrink-0 text-foreground"
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-foreground">
              Checked in: {feelLabel}
            </p>
            {focusLabel && (
              <p className="text-xs text-muted-foreground mt-0.5">
                Next week: {focusLabel}
              </p>
            )}
          </div>
        </div>
        <Button
          variant="secondary"
          size="md"
          onClick={() => {
            haptic("light");
            navigate(action.to, {
              state: action.to.startsWith("/program/plan")
                ? { returnTo: "/review", resetFeel: existing.feel }
                : undefined,
            });
          }}
        >
          {action.label}
        </Button>
      </div>
    );
  }

  // Question state.
  return (
    <div className="p-4 rounded-2xl bg-card space-y-3 surface-flat">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <CalendarCheck
            className="mt-0.5 size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <div>
            <SectionLabel as="h2">Momentum check-in</SectionLabel>
            <p className="text-sm font-semibold text-foreground">
              How did this week’s plan feel?
            </p>
          </div>
        </div>
        <IconButton
          aria-label="Dismiss check-in"
          icon={<X className="size-4" aria-hidden="true" />}
          disabled={saving}
          onClick={dismiss}
        />
      </div>

      <SegmentedControl
        layout="fill-wrap"
        options={FEEL_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
        value={feel}
        onChange={(v) => {
          haptic("light");
          setFeel(v);
        }}
        ariaLabel="Plan feel"
      />

      {feel && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">
            One focus for next week (optional).
          </p>
          <div
            className="grid grid-cols-2 gap-2"
            role="group"
            aria-label="Next week focus"
          >
            {FOCUS_OPTIONS.map((o) => (
              <button
                key={o.value}
                type="button"
                aria-pressed={focus === o.value}
                className={pillClass(focus === o.value)}
                onClick={() => {
                  haptic("light");
                  setFocus((prev) => (prev === o.value ? null : o.value));
                }}
              >
                {o.label}
              </button>
            ))}
          </div>
          <Button
            variant="neutral"
            onClick={submit}
            loading={saving}
            className="w-full"
          >
            Save check-in
          </Button>
        </div>
      )}
    </div>
  );
}
