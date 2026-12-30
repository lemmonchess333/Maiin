/**
 * HiddenContent — what is out of the app for now, under the moderation
 * queue: the posts the word filter is holding, with Put back and Keep
 * hidden, and what a moderator hid in the last 30 days, with Put back.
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
import { formatDayMonth } from "@/utils/formatters";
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
        {rows.map((item) => (
          <HiddenCard
            key={item.id}
            item={item}
            busy={busyId === item.id}
            onPutBack={() => setAsked(item)}
            onKeepHidden={() => void decide(item, "keep-hidden")}
          />
        ))}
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
              items.filter((item) => item.by !== "filter"),
              "Nothing is hidden."
            )}
          </section>
        </>
      )}
      <ConfirmDialog
        open={asked !== null}
        title="Put this back?"
        description={
          asked?.by === "filter"
            ? "It’s shared with the people its writer chose. Nobody gets a notice about it."
            : "It goes back as it was. Nobody gets a notice about it."
        }
        confirmLabel="Put back"
        onConfirm={() => {
          if (asked) void decide(asked, "put-back");
        }}
        onCancel={() => setAsked(null)}
      />
    </>
  );
}
