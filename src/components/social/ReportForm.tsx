/**
 * ReportForm — S4 two-tier picker + three-checkbox submission.
 *
 * Locked decision (S4b + S4c):
 *   - Five top-level categories (Harassment / Spam / Inappropriate /
 *     Impersonation / Other), each but Other with its sub-reasons
 *     (src/lib/reportCategories.ts). Single screen, no modal stacking.
 *   - Three checkboxes at submit: Report (default-ON), Hide from feed
 *     (default-ON), Block author (default-OFF).
 *     Submit disabled only if all three are unchecked.
 *   - 500-char freeform note with live counter.
 *   - Hide + Block take effect on Submit, in the same commit as the
 *     report (functions/lib/reportFiling.js); an admin reviews it later.
 *
 * Block author is opt-in (default off) because it's heavier than
 * Report — the reporter has to explicitly opt in to severing the
 * relationship.
 *
 * Once the report is in, ReportReceived says so: here, in place of the
 * form, or wherever `onReceived` takes it.
 *
 * The form is the whole of the report UI, without a frame: ReportModal
 * puts it in a centred dialog, and the comment sheets put it in place of
 * their list (a dialog cannot be layered over a sheet: the sheet takes the
 * first tap as a tap outside itself and closes).
 */
import { useState } from "react";
import { PRESS_CARD, optionTile } from "@/components/ui/buttonClasses";
import { OptionMark } from "@/components/ui/OptionMark";
import SectionLabel from "@/components/ui/SectionLabel";
import {
  blockUser,
  reportContent,
  reportRefusal,
  type ReportCategory,
  type ReportTargetType,
} from "../../lib/socialApi";
import { useUid } from "../../lib/auth";
import { useHiddenActivities } from "@/hooks/useHiddenActivities";
import { useBlockedUsers } from "@/hooks/useBlockedUsers";
import { toast } from "@/lib/toast";
import { REPORT_CATEGORY_OPTIONS as CATEGORIES } from "@/lib/reportCategories";
import type { ReportReceipt } from "@/lib/reportReceipt";
import { Flag } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import ReportReceived from "./ReportReceived";

const FREEFORM_MAX = 500;

/** "User blocked · hidden from your feed." */
function sentence(parts: string[]): string {
  const line = parts.join(" · ");
  return `${line.charAt(0).toUpperCase()}${line.slice(1)}.`;
}

/** What the form calls the thing being reported. The target type is a
 *  storage key, not copy: "space_post" read as "Report space_post". */
const TARGET_NOUN: Record<ReportTargetType, string> = {
  activity: "activity",
  comment: "comment",
  user: "user",
  space_post: "post",
  space_post_comment: "comment",
  segment: "segment",
};

export interface ReportFormProps {
  targetType: ReportTargetType;
  targetId: string;
  /** Author of the reported content. Required if Block author should
   *  do anything; UserProfile passes the same uid as targetId since
   *  the profile IS the user. ActivityCard / comment surfaces pass
   *  the content author's uid. */
  targetAuthorUid?: string;
  /** Called on Cancel, on Done, and after a submit with no report in it. */
  onClose: () => void;
  /** Shows the confirmation somewhere that outlives this form. Without it
   *  the confirmation takes the form's place. */
  onReceived?: (uid: string, receipt: ReportReceipt) => void;
  /** Id for the heading, so a frame can name itself by it. */
  headingId?: string;
}

export default function ReportForm({
  targetType,
  targetId,
  targetAuthorUid,
  onClose,
  onReceived,
  headingId,
}: ReportFormProps) {
  const uid = useUid();
  const { hide } = useHiddenActivities();
  const { addBlocked } = useBlockedUsers();
  const noun = TARGET_NOUN[targetType];

  const [category, setCategory] = useState<ReportCategory | null>(null);
  const [subReason, setSubReason] = useState<string | null>(null);
  const [freeform, setFreeform] = useState("");
  const [doReport, setDoReport] = useState(true);
  const [doHide, setDoHide] = useState(true);
  const [doBlock, setDoBlock] = useState(false);
  const [sending, setSending] = useState(false);
  const [received, setReceived] = useState<ReportReceipt | null>(null);

  const activeCategory = CATEGORIES.find((c) => c.value === category) ?? null;
  // Submit disabled if no category picked OR nothing checked OR
  // (when Report is checked) no sub-reason selected for categories
  // that have sub-reasons. "Other" has no sub-reasons, so it skips.
  const subReasonRequired =
    !!activeCategory && activeCategory.subReasons.length > 0 && doReport;
  const subReasonMissing = subReasonRequired && !subReason;
  const effectiveHide = targetType === "activity" && doHide;
  const nothingChecked = !doReport && !effectiveHide && !doBlock;
  const canSubmit = !!category && !subReasonMissing && !nothingChecked;
  // Block requires knowing the author uid. Hide that checkbox if we
  // don't know who to block (e.g. legacy callsite that hasn't passed
  // targetAuthorUid through yet).
  const blockAvailable = !!targetAuthorUid && targetAuthorUid !== uid;

  async function handleSubmit() {
    if (!uid || !category) return;
    const wantsBlock = doBlock && blockAvailable;
    const done: string[] = [];
    // Why the report was not filed, when sending it again would not help.
    let refused: string | null = null;
    let filed = false;
    let blocked = false;
    let hidden = false;
    setSending(true);
    try {
      if (doReport) {
        // Packet 14: callable-only; the server resolves the target author.
        // targetAuthorUid stays a prop for the local block action, but is
        // NEVER sent to the report — the server derives it. It hides and
        // blocks in the same commit, so a report that did not get through
        // left neither behind, and sending it again is always safe.
        try {
          ({ blocked, hidden } = await reportContent({
            targetType,
            targetId,
            category,
            subReason: subReason ?? undefined,
            freeformNote: freeform.trim() || undefined,
            hideFromFeed: effectiveHide,
            blockAuthor: wantsBlock,
          }));
          filed = true;
        } catch (e) {
          refused = reportRefusal(e);
          if (!refused) throw e;
        }
      }
      // What was asked for without a report, or beside one the server
      // refused: neither waits on it.
      if (wantsBlock && targetAuthorUid) {
        if (!blocked) await blockUser(uid, targetAuthorUid);
        // Every surface reading the block list drops them now, not on
        // the next load (S4a pin 5: a block takes effect on next render).
        addBlocked(targetAuthorUid);
        done.push("user blocked");
      }
      if (effectiveHide) {
        // Kept in the account, so it stays hidden on every device and
        // Settings → Social & privacy → Hidden posts can show it again.
        if (!hidden) hide(targetId, targetAuthorUid);
        done.push("hidden from your feed");
      }
      if (refused) {
        haptic("error");
        toast.error(done.length > 0 ? `${sentence(done)} ${refused}` : refused);
      } else {
        haptic("success");
        if (filed) {
          const receipt = {
            targetType,
            category,
            subReason,
            alsoDone: done.length > 0 ? sentence(done) : null,
          };
          if (!onReceived) {
            setReceived(receipt);
            return;
          }
          onReceived(uid, receipt);
        } else toast.success(sentence(done));
      }
      onClose();
    } catch {
      haptic("error");
      toast.error("Couldn’t complete that. Try again.");
    } finally {
      setSending(false);
    }
  }

  if (received)
    return (
      <ReportReceived
        receipt={received}
        onClose={onClose}
        headingId={headingId}
      />
    );

  return (
    <div>
      <div className="flex items-center gap-2 pr-6">
        <Flag className="size-4 text-destructive-strong" aria-hidden="true" />
        <h3
          id={headingId}
          className="text-base font-semibold text-foreground"
          tabIndex={-1}
        >
          Report {noun}
        </h3>
      </div>

      {/* Category picker (top-level). A fieldset is as wide as its longest
          word unless told otherwise, and large text cut it off. */}
      <fieldset className="mt-4 min-w-0 space-y-2">
        <legend className="text-sm text-muted-foreground">
          Why are you reporting this {noun}?
        </legend>
        <div
          role="radiogroup"
          aria-label="Report category"
          className="space-y-2"
        >
          {CATEGORIES.map((c) => {
            const isSelected = category === c.value;
            return (
              <button
                key={c.value}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => {
                  haptic("select");
                  setCategory(c.value);
                  setSubReason(null);
                }}
                className={cn(
                  optionTile(isSelected, "card"),
                  "flex w-full min-h-[48px] items-center justify-between gap-[12px] text-left px-[14px] py-2.5 rounded-xl text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                  "motion-safe:transition-colors"
                )}
              >
                <span className="min-w-0 hyphens-auto break-words">
                  {c.label}
                </span>
                <OptionMark picked={isSelected} />
              </button>
            );
          })}
        </div>
      </fieldset>

      {/* Sub-reason picker (second tier). Only renders for categories
          that have sub-reasons. "Other" deliberately has none — the
          freeform note covers the unstructured case. */}
      {activeCategory && activeCategory.subReasons.length > 0 ? (
        <fieldset className="mt-3 min-w-0 space-y-2">
          <SectionLabel as="legend">More specifically</SectionLabel>
          <div
            role="radiogroup"
            aria-label="Sub-reason"
            className="flex flex-wrap gap-1.5"
          >
            {activeCategory.subReasons.map((sr) => {
              const isSelected = subReason === sr;
              return (
                <button
                  key={sr}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => {
                    haptic("select");
                    setSubReason(sr);
                  }}
                  className={cn(
                    "min-h-11 px-3 py-2 rounded-lg text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                    "motion-safe:transition-colors",
                    isSelected
                      ? "bg-primary-strong text-primary-foreground"
                      : "bg-muted chip-edge text-foreground"
                  )}
                >
                  {sr}
                </button>
              );
            })}
          </div>
        </fieldset>
      ) : null}

      {/* Freeform note — always available, max 500 chars. */}
      {category ? (
        <div className="mt-3">
          <label
            htmlFor="report-freeform"
            className="text-xs text-muted-foreground"
          >
            Anything else? (optional)
          </label>
          <textarea
            id="report-freeform"
            value={freeform}
            onChange={(e) => setFreeform(e.target.value.slice(0, FREEFORM_MAX))}
            placeholder="Add context for the review team…"
            className="ds-input mt-1 resize-none text-sm"
            rows={3}
            maxLength={FREEFORM_MAX}
          />
          <p className="text-caption font-mono text-muted-foreground text-right mt-0.5">
            {freeform.length} / {FREEFORM_MAX}
          </p>
        </div>
      ) : null}

      {/* Action checkboxes — what to do with this report. */}
      {category ? (
        <div className="mt-3 space-y-2">
          <ActionCheckbox
            label="Send to review team"
            description="Admins review and may hide, restrict, or remove."
            checked={doReport}
            onChange={setDoReport}
          />
          {targetType === "activity" ? (
            <ActionCheckbox
              label="Hide from my feed"
              description="You won’t see it in your feed. Undo it in Settings."
              checked={doHide}
              onChange={setDoHide}
            />
          ) : null}
          {blockAvailable ? (
            <ActionCheckbox
              label="Block this user"
              description="Hide their activities everywhere. Reversible from Settings."
              checked={doBlock}
              onChange={setDoBlock}
            />
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2 mt-4">
        <Button onClick={onClose} variant="secondary" className="flex-1">
          Cancel
        </Button>
        <Button
          onClick={handleSubmit}
          disabled={!canSubmit}
          loading={sending}
          variant="destructive"
          className="flex-1"
        >
          Submit
        </Button>
      </div>
    </div>
  );
}

interface ActionCheckboxProps {
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}

function ActionCheckbox({
  label,
  description,
  checked,
  onChange,
}: ActionCheckboxProps) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={() => {
        haptic("select");
        onChange(!checked);
      }}
      className={cn(
        "w-full min-h-[48px] flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
        PRESS_CARD,
        optionTile(checked, "card")
      )}
    >
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-medium text-foreground">
          {label}
        </span>
        <span className="block text-xs text-muted-foreground">
          {description}
        </span>
      </span>
      <OptionMark picked={checked} />
    </button>
  );
}
