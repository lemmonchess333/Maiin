/**
 * HiddenContent — what is out of the app for now, under the moderation
 * queue: the posts the word filter is holding, with Put back and Keep
 * hidden, and what a moderator hid in the last 30 days, with Put back. What
 * was taken down for child safety is listed apart: its words, how many
 * pictures are locked and until when, and never a picture. Only the owner
 * can put its words back (functions/lib/keptReports.js).
 *
 * Read and decided through the `listHiddenContent` and
 * `decideHiddenContent` callables, which re-check admin
 * (functions/lib/moderationHold.js). The server says what can go back; the
 * page shows its answer.
 */
import { useCallback, useEffect, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { Loader2 } from "lucide-react";
import { getFirebaseFunctions } from "@/lib/firebaseFunctions";
import {
  moderationError,
  TARGET_LABEL,
  type ReportTarget,
} from "@/lib/moderation";
import type { ReportTargetType } from "@/lib/socialApi";
import { getTimeAgo } from "@/lib/timeAgo";
import { toast } from "@/lib/toast";
import { formatDayMonth, formatDayMonthYear } from "@/utils/formatters";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import SectionHeading from "@/components/ui/SectionHeading";
import TargetPhotos from "./TargetPhotos";
import TargetWords from "./TargetWords";

/** One row, as `listHiddenContent` returns it. */
interface HiddenItem {
  id: string;
  targetType: ReportTargetType;
  targetUid: string;
  target: ReportTarget;
  /** Who took it out: the word filter, or a moderator. */
  by: "filter" | "admin";
  /** The words the filter refused. */
  refused: string[];
  hiddenAt: number;
  expiresAt: number;
  /** A Space post's photo, which nobody can open while the post is down. */
  photo: "kept" | "deleted" | null;
  /** It was never up, and its writer is restricted. */
  needsLift: boolean;
  /** Whether its writer hears of the next decision about it: Keep hidden on
   *  what the filter holds, Put back on the rest. */
  writerTold?: boolean;
  /** Taken down for child safety: locked until `expiresAt`. */
  kept?: Kept;
}

interface Kept {
  /** How many pictures are locked with it, or null while they are being
   *  locked. */
  pictures: number | null;
  /** Who can put its words back, when there is something to put back. */
  putBack: "owner" | null;
  /** When the owner did. */
  putBackAt: number | null;
  /** Where its files are, for the owner alone. */
  folder?: string;
}

type Decision = "put-back" | "keep-hidden";

async function readHidden(): Promise<HiddenItem[]> {
  const callable = httpsCallable<unknown, { hidden: HiddenItem[] }>(
    getFirebaseFunctions(),
    "listHiddenContent"
  );
  return (await callable({})).data.hidden;
}

function HiddenCard({
  item,
  busy,
  onPutBack,
  onKeepHidden,
}: {
  item: HiddenItem;
  busy: boolean;
  onPutBack: () => void;
  onKeepHidden: () => void;
}) {
  const { targetType, target } = item;
  const held = item.by === "filter";
  return (
    <li className="space-y-3 rounded-2xl border border-border bg-card p-4">
      <div>
        <p className="text-xs font-semibold text-muted-foreground">
          {TARGET_LABEL[targetType]}
          {target.authorName ? ` · ${target.authorName}` : ""}
        </p>
        <p className="mt-0.5 font-mono text-caption tabular-nums text-muted-foreground">
          {held ? "Held" : "Hidden"} {getTimeAgo(new Date(item.hiddenAt))} ·
          until {formatDayMonth(new Date(item.expiresAt))}
        </p>
      </div>
      <div className="rounded-lg bg-muted/40 px-3 py-2.5">
        <p className="break-words text-sm text-foreground">
          <TargetWords type={targetType} target={target} />
        </p>
        <TargetPhotos
          target={target}
          reportId={item.id}
          label="Photos on the hidden post"
        />
        {item.refused.length > 0 && (
          <p className="mt-1.5 break-words text-xs text-muted-foreground">
            Held for: {item.refused.join(" · ")}
          </p>
        )}
        {item.photo && (
          <p className="mt-1.5 text-xs text-muted-foreground">
            {item.photo === "kept"
              ? "It has a photo, which goes back with it."
              : "Its photo was deleted and won’t go back."}
          </p>
        )}
      </div>
      {item.needsLift && (
        <p className="text-xs text-muted-foreground">
          This account is restricted. Lift the restriction to put this back.
        </p>
      )}
      {held && (
        <p className="text-xs text-muted-foreground">
          {item.writerTold
            ? "They are told if you keep it hidden."
            : "They are not told if you keep it hidden."}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {held && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={onKeepHidden}
            className="min-w-[6rem] flex-1"
          >
            Keep hidden
          </Button>
        )}
        <Button
          variant="outline"
          disabled={busy || item.needsLift}
          onClick={onPutBack}
          className="min-w-[6rem] flex-1"
        >
          Put back
        </Button>
      </div>
    </li>
  );
}

/** What a kept row says of its pictures. */
function picturesLine(pictures: number | null): string | null {
  if (pictures === null)
    return "Its pictures are being locked. That finishes by itself within the hour.";
  if (pictures === 0) return null;
  return pictures === 1
    ? "Its picture is locked, so nobody can open it in the app."
    : `Its ${pictures} pictures are locked, so nobody can open them in the app.`;
}

function KeptCard({
  item,
  kept,
  busy,
  onPutBack,
}: {
  item: HiddenItem;
  kept: Kept;
  busy: boolean;
  onPutBack: () => void;
}) {
  const { targetType, target } = item;
  const lines = [
    picturesLine(kept.pictures),
    kept.putBackAt !== null &&
      `Its words were put back on ${formatDayMonth(new Date(kept.putBackAt))}.`,
    kept.putBack === "owner" &&
      !kept.folder &&
      "Only the owner can put it back.",
  ].filter(Boolean);
  return (
    <li className="space-y-3 rounded-2xl border border-border bg-card p-4">
      <div>
        <p className="text-xs font-semibold text-muted-foreground">
          {TARGET_LABEL[targetType]}
          {target.authorName ? ` · ${target.authorName}` : ""}
        </p>
        <p className="mt-0.5 font-mono text-caption tabular-nums text-muted-foreground">
          Taken down {getTimeAgo(new Date(item.hiddenAt))} · kept until{" "}
          {formatDayMonthYear(new Date(item.expiresAt))}
        </p>
      </div>
      <div className="rounded-lg bg-muted/40 px-3 py-2.5">
        <p className="break-words text-sm text-foreground">
          <TargetWords type={targetType} target={target} />
        </p>
        {lines.map((line) => (
          <p
            key={String(line)}
            className="mt-1.5 text-xs text-muted-foreground"
          >
            {line}
          </p>
        ))}
        {kept.folder && (
          <p className="mt-1.5 break-all font-mono text-xs text-muted-foreground">
            {kept.folder}
          </p>
        )}
      </div>
      {kept.putBack === "owner" && kept.folder && (
        <Button
          variant="outline"
          disabled={busy}
          onClick={onPutBack}
          className="w-full"
        >
          Put back
        </Button>
      )}
    </li>
  );
}

/** What the question before Put back says will happen. */
function putBackWords(item: HiddenItem | null): string {
  if (item?.kept && item.kept.pictures !== 0)
    return `Its words go back where they were. Its pictures stay locked until ${formatDayMonthYear(new Date(item.expiresAt))}. Nobody gets a notice about it.`;
  if (item?.by === "filter")
    return "It’s shared with the people its writer chose. Nobody gets a notice about it.";
  return item?.writerTold
    ? "It goes back as it was. Its writer is told, and nobody else gets a notice."
    : "It goes back as it was. Nobody gets a notice about it.";
}

/** `version` changes when the page has hidden something, or was asked to
 *  read everything again. */
export default function HiddenContent({ version }: { version: number }) {
  const [items, setItems] = useState<HiddenItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [asked, setAsked] = useState<HiddenItem | null>(null);

  const load = useCallback(
    () =>
      readHidden().then(
        (rows) => {
          setError(null);
          setItems(rows);
        },
        (err: unknown) =>
          setError(moderationError(err, "Failed to load hidden posts."))
      ),
    []
  );
  useEffect(() => {
    void load();
  }, [load, version]);

  const decide = async (item: HiddenItem, decision: Decision) => {
    setAsked(null);
    setBusyId(item.id);
    try {
      const callable = httpsCallable<
        { id: string; decision: Decision },
        { ok: boolean }
      >(getFirebaseFunctions(), "decideHiddenContent");
      await callable({ id: item.id, decision });
      if (decision === "put-back") {
        toast.success("Put back.");
        // A kept one stays listed until its time is up.
        if (item.kept) void load();
        else
          setItems((prev) => prev && prev.filter((row) => row.id !== item.id));
      } else {
        toast.success("Kept hidden. You can put it back for 30 days.");
        void load();
      }
    } catch (err: unknown) {
      toast.error(moderationError(err, "Action failed."));
    } finally {
      setBusyId(null);
    }
  };

  const list = (rows: HiddenItem[], nothing: string) =>
    rows.length === 0 ? (
      <p className="text-sm text-muted-foreground">{nothing}</p>
    ) : (
      <ul className="space-y-3">
        {rows.map((item) =>
          item.kept ? (
            <KeptCard
              key={item.id}
              item={item}
              kept={item.kept}
              busy={busyId === item.id}
              onPutBack={() => setAsked(item)}
            />
          ) : (
            <HiddenCard
              key={item.id}
              item={item}
              busy={busyId === item.id}
              onPutBack={() => setAsked(item)}
              onKeepHidden={() => void decide(item, "keep-hidden")}
            />
          )
        )}
      </ul>
    );

  return (
    <>
      {error && (
        <div
          role="alert"
          className="pt-4 text-sm font-medium text-destructive-strong"
        >
          {error}
        </div>
      )}
      {!items && !error && (
        <div className="flex items-center gap-2 pt-4 text-sm text-muted-foreground">
          <Loader2
            className="size-4 motion-safe:animate-spin"
            aria-hidden="true"
          />
          <span>Loading hidden posts…</span>
        </div>
      )}
      {items && (
        <>
          <section aria-labelledby="held-heading" className="space-y-3 pt-4">
            <SectionHeading id="held-heading">
              Held by the word filter
            </SectionHeading>
            {list(
              items.filter((item) => item.by === "filter"),
              "The filter is holding nothing."
            )}
          </section>
          <section aria-labelledby="hidden-heading" className="space-y-3 pt-4">
            <SectionHeading id="hidden-heading">
              Hidden in the last 30 days
            </SectionHeading>
            {list(
              items.filter((item) => item.by !== "filter" && !item.kept),
              "Nothing is hidden."
            )}
          </section>
          {items.some((item) => item.kept) && (
            <section aria-labelledby="kept-heading" className="space-y-3 pt-4">
              <SectionHeading id="kept-heading">
                Locked for child safety
              </SectionHeading>
              {list(
                items.filter((item) => item.kept),
                ""
              )}
            </section>
          )}
        </>
      )}
      <ConfirmDialog
        open={asked !== null}
        title="Put this back?"
        description={putBackWords(asked)}
        confirmLabel="Put back"
        onConfirm={() => {
          if (asked) void decide(asked, "put-back");
        }}
        onCancel={() => setAsked(null)}
      />
    </>
  );
}
