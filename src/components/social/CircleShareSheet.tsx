/**
 * CIRCLE-SESSION-01 — explicit, summary-only session share into a
 * Circle, offered AFTER a planned session is saved (the lift's finish
 * screen and the run's, under the share card; App1 Q30) and from a saved
 * workout's page. Never auto-posted.
 *
 * Privacy contract (the whole point): the ONLY thing published is the
 * existing `session_completed` Goal Space event via
 * useGoalSpaces().publishEvent — whose checkEventPayload fence +
 * Firestore rules structurally forbid any other fields. No distance,
 * pace, route, volume, exercises, sets, duration, calories or
 * recovery data can ride along; the optional note is user-typed and
 * bounded (≤200 chars).
 *
 * Read cost: callers mount this component CONDITIONALLY
 * (`{shareOpen && <CircleShareSheet …/>}`), so the useGoalSpaces
 * journeys/spaces reads only ever fire when the user explicitly
 * enters the share flow — zero Firestore reads on the completion
 * screens themselves.
 */

import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronDown, Lock, Pencil, Users } from "lucide-react";
import Avatar from "@/components/Avatar";
import { useAuth } from "@/lib/auth";
import { toast } from "@/lib/toast";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import { optionTile, PRESS_BUTTON } from "@/components/ui/buttonClasses";
import { OptionMark } from "@/components/ui/OptionMark";
import { Button } from "@/components/ui/Button";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Spinner } from "@/components/ui/Spinner";
import { EmptyState } from "@/components/ui/EmptyState";
import { GOAL_SPACE_TEXT_MAX } from "@/features/goalSpace/goalSpaceTypes";
import { useGoalSpaces } from "@/features/goalSpace/useGoalSpaces";
import { useRestrictedStatus } from "@/hooks/useRestrictedStatus";
import { loadWordFilter } from "@/lib/wordFilter";
import { useWordFilter } from "@/hooks/useWordFilter";
import { circleTitle } from "@/features/goalSpace/circleTitle";
import RestrictedNotice from "./RestrictedNotice";

interface CircleShareSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  uid: string;
}

export default function CircleShareSheet(props: CircleShareSheetProps) {
  return <CircleShareDraft key={props.uid} {...props} />;
}

function CircleShareDraft({ open, onOpenChange, uid }: CircleShareSheetProps) {
  const {
    loading: circlesLoading,
    circles,
    loadFailed,
    reload,
    publishEvent,
  } = useGoalSpaces(uid);
  /* The names go through the word filter (circleTitle), and so does the
     note: it loads as the sheet opens, and the list waits for it. */
  const wordFilter = useWordFilter(open);
  const loading = circlesLoading || !wordFilter;
  // A restricted account shares nothing with a Circle (S4e).
  const { isRestricted } = useRestrictedStatus(uid);
  const navigate = useNavigate();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [editingNote, setEditingNote] = useState(false);
  const { profile } = useAuth();
  const author = profile?.uid === uid ? profile : null;
  const selected = circles.find((c) => c.space.id === selectedId)?.space;
  const title = selected ? circleTitle(selected, wordFilter) : "";

  // Preselect the first ACTIVE circle once the list resolves (same
  // preference order as the featured-circle pick on Social), falling
  // back to the first. Never overrides an explicit selection, and once
  // made it stays put: a later change to the list never moves the circle
  // the user is looking at. Set during render, so the list's first frame
  // already shows it checked.
  if (!loading && selectedId === null) {
    const preferred = circles.find((c) => c.space.active) ?? circles[0];
    if (preferred) setSelectedId(preferred.space.id);
  }

  const share = async () => {
    if (!selected?.active || !selectedId || busy || isRestricted || loading)
      return;
    // The server takes a refused note back out (onGoalSpaceEventCreated);
    // saying so here keeps the person's words in the box to reword.
    const filter = wordFilter ?? (await loadWordFilter().catch(() => null));
    if (!filter) {
      toast.error("Couldn’t share. Try again.");
      return;
    }
    if (filter.containsProfanity(note)) {
      toast.error(
        "This note contains objectionable language. Reword it and try again."
      );
      return;
    }
    haptic("light");
    setBusy(true);
    const ok = await publishEvent(
      selectedId,
      "session_completed",
      note.trim() || undefined
    );
    setBusy(false);
    if (ok) {
      toast.success("Shared with your circle.");
      onOpenChange(false);
    } else {
      // Stays open — the user keeps their note and selection.
      toast.error("Couldn’t share. Try again.");
    }
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Share to circle"
      /* Lifted above the default stack, as the workout's own sheets are:
         it opens over the lift's finish screen, a full-screen layer at
         z-50 that would cover the default z-40 dimming. */
      className="z-[70]"
      overlayClassName="z-[60]"
    >
      <div className="overflow-y-auto min-h-0 px-[16px] pt-3 pb-6 space-y-3">
        {loading && (
          <div className="flex justify-center py-8">
            <Spinner size="md" label="Loading circles" />
          </div>
        )}

        {/* A failed read is not having no Circles. */}
        {!loading && loadFailed && circles.length === 0 && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-xl bg-card p-3 surface-flat"
          >
            <p className="text-small text-muted-foreground">
              Couldn&rsquo;t load your circles.
            </p>
            <Button variant="secondary" onClick={() => void reload()}>
              Try again
            </Button>
          </div>
        )}

        {!loading && !loadFailed && circles.length === 0 && (
          <>
            <EmptyState
              compact
              icon={Users}
              headline="No circles yet"
              sub="Circles are small, invite-only groups around one shared goal."
            />
            <Button
              variant="ghost"
              className="w-full"
              onClick={() => {
                haptic("light");
                onOpenChange(false);
                navigate("/social?tab=together");
              }}
            >
              Open Together
            </Button>
          </>
        )}

        {!loading && circles.length > 0 && (
          <>
            {selected && (
              <div className="flex items-center gap-[12px] border-b border-border/50 pb-3">
                <span className="flex size-10 shrink-0 rounded-full items-center justify-center bg-lifting/10 text-lifting">
                  <Users className="size-5" aria-hidden />
                </span>
                <div className="flex-1 min-w-0 break-words">
                  <p className="font-semibold text-body">
                    {title}
                    {!selected.active && (
                      <span className="text-muted-foreground"> · ended</span>
                    )}
                  </p>
                  <p className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Lock className="size-3 shrink-0" aria-label="Private" />
                    {selected.memberCount}{" "}
                    {selected.memberCount === 1 ? "member" : "members"}
                  </p>
                </div>
                {circles.length > 1 && (
                  <button
                    type="button"
                    className={cn(
                      "flex items-center gap-1 text-sm text-muted-foreground min-h-[44px]",
                      PRESS_BUTTON
                    )}
                    disabled={busy}
                    aria-expanded={choosing}
                    onClick={() => setChoosing((v) => !v)}
                  >
                    Change <ChevronDown className="size-4" aria-hidden />
                  </button>
                )}
              </div>
            )}
            {!selected && (
              <p role="status" className="text-sm">
                Choose a circle to share with.
              </p>
            )}
            {(!selected || (choosing && circles.length > 1)) && (
              <div
                className="space-y-2"
                role="radiogroup"
                aria-label="Choose a circle"
              >
                {circles.map((c) => (
                  <button
                    key={c.space.id}
                    type="button"
                    role="radio"
                    disabled={busy || !c.space.active}
                    aria-checked={selectedId === c.space.id}
                    onClick={() => {
                      haptic("light");
                      setSelectedId(c.space.id);
                      setChoosing(false);
                    }}
                    className={cn(
                      "flex w-full min-h-[48px] items-center justify-between gap-3 p-3 rounded-xl text-left",
                      PRESS_BUTTON,
                      optionTile(selectedId === c.space.id, "sheet")
                    )}
                  >
                    <span className="min-w-0">
                      <p className="text-sm font-semibold text-foreground break-words">
                        {circleTitle(c.space, wordFilter)}
                        {!c.space.active && (
                          <span className="font-normal text-muted-foreground">
                            {" "}
                            · ended
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {c.space.memberCount}{" "}
                        <span className="font-sans">
                          {c.space.memberCount === 1 ? "member" : "members"}
                        </span>
                      </p>
                    </span>
                    <OptionMark picked={selectedId === c.space.id} />
                  </button>
                ))}
              </div>
            )}
            {selected && !selected.active && (
              <p role="status" className="text-sm text-muted-foreground">
                This circle has ended and can’t receive new posts.
              </p>
            )}
            {selected?.active && (
              <div className="pt-1">
                <p className="mb-2 text-sm text-muted-foreground break-words">
                  What {title} will see
                </p>
                <div className="flex items-start gap-[12px] p-[16px] bg-card rounded-2xl surface-flat">
                  <span aria-hidden>
                    <Avatar
                      displayName={author?.displayName || "You"}
                      photoURL={author?.photoURL}
                    />
                  </span>
                  <div className="min-w-0 break-words">
                    <p className="text-body">
                      <strong className="font-semibold">
                        {author?.displayName || "You"}
                      </strong>{" "}
                      completed a session.
                    </p>
                    {note.trim() && (
                      <p className="mt-1 text-sm">{note.trim()}</p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  aria-expanded={editingNote}
                  onClick={() => setEditingNote((v) => !v)}
                  className={cn(
                    "flex items-center gap-1.5 min-h-[44px] text-sm font-medium",
                    PRESS_BUTTON
                  )}
                >
                  <Pencil className="size-4" aria-hidden />
                  {editingNote
                    ? "Done"
                    : note.trim()
                      ? "Edit note"
                      : "Add a note"}
                </button>
                {editingNote && (
                  <input
                    type="text"
                    disabled={busy}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    maxLength={GOAL_SPACE_TEXT_MAX}
                    placeholder="Add a note (optional)"
                    aria-label="Note"
                    className="ds-input text-sm"
                  />
                )}
                <p className="mt-2 text-sm text-muted-foreground">
                  Your workout stats stay private.
                </p>
              </div>
            )}

            {isRestricted && <RestrictedNotice />}

            <Button
              className="w-full [overflow-wrap:anywhere]"
              loading={busy}
              disabled={!selected?.active || isRestricted || busy}
              onClick={() => void share()}
            >
              {selected ? `Share with ${title}` : "Share to circle"}
            </Button>

            <Button
              variant="ghost"
              className="w-full"
              disabled={busy}
              onClick={() => onOpenChange(false)}
            >
              Not now
            </Button>
          </>
        )}
      </div>
    </BottomSheet>
  );
}
