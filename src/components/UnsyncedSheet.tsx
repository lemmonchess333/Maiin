import { useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  Check,
  CloudAlert,
  CloudUpload,
  RefreshCw,
  Settings,
  Share,
} from "lucide-react";
import {
  BodyWeightIcon,
  LiftIcon,
  RunIcon,
  WaterIcon,
} from "@/components/icons/TroposIcons";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import SectionHeading from "@/components/ui/SectionHeading";
import TintedIcon from "@/components/ui/TintedIcon";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { useUnsyncedVersion } from "@/hooks/useUnsynced";
import { useProfileSelector } from "@/lib/auth";
import { foodArtUrl } from "@/lib/foodArt";
import { haptic } from "@/lib/haptic";
import { discardPhoneHold, phoneHolds, sendPhoneHolds } from "@/lib/phoneHolds";
import { toast } from "@/lib/toast";
import { unsyncedChanges, type UnsyncedChange } from "@/lib/unsynced";
import { cn } from "@/lib/utils";
import { resolveBodyWeightUnit } from "@/lib/weightUnits";

/** A change this visit has seen, and whether it has landed since. */
type Held = UnsyncedChange & { landed?: boolean };

/** What the sheet showed, brought up to date: what has gone from the phone
 *  is in the account now, and stays with its tick. */
function follow(held: readonly Held[], now: readonly UnsyncedChange[]): Held[] {
  const still = new Map(now.map((c) => [c.key, c]));
  const known = new Set(held.map((c) => c.key));
  return [
    ...now.filter((c) => !known.has(c.key)),
    ...held.map((c) => still.get(c.key) ?? { ...c, landed: true }),
  ];
}

function Lead({ change }: { change: Held }) {
  if (change.art)
    return (
      <img
        src={foodArtUrl(change.art)}
        alt=""
        decoding="async"
        className="size-[46px] shrink-0 rounded-lg bg-muted object-contain p-0.5"
      />
    );
  const [icon, tone] = (
    {
      run: [RunIcon, "running"],
      workout: [LiftIcon, "lifting"],
      meal: [RefreshCw, "plain"],
      weight: [BodyWeightIcon, "body"],
      water: [WaterIcon, "body"],
      post: [Share, "plain"],
      plan: [CalendarDays, "plain"],
      other: [Settings, "plain"],
    } as const
  )[change.kind];
  return (
    <span className="flex w-[46px] shrink-0 justify-center">
      <TintedIcon icon={icon} tone={tone} />
    </span>
  );
}

function Row({
  change,
  onDiscard,
}: {
  change: Held;
  onDiscard: (change: Held) => void;
}) {
  return (
    <li className="group/row flex items-center gap-3 pl-[14px]">
      <Lead change={change} />
      <div className="flex min-h-[64px] min-w-0 flex-1 flex-wrap items-center gap-x-3 border-b border-border py-2 pr-[14px] group-last/row:border-b-0">
        <div className="min-w-0 max-w-full grow basis-[min-content]">
          <p className="text-base font-semibold leading-snug break-words">
            {change.title}
          </p>
          <p className="text-sm leading-snug text-muted-foreground">
            {change.landed ? "Synced" : change.detail}
          </p>
        </div>
        {change.landed ? (
          <TintedIcon
            icon={Check}
            tone="done"
            size="small"
            className="tick-in"
          />
        ) : change.state === "refused" ? (
          <Button
            variant="ghost"
            className="-mr-3 px-3 text-destructive-strong"
            aria-label={`Discard ${change.title}`}
            onClick={() => onDiscard(change)}
          >
            Discard…
          </Button>
        ) : change.state === "failed" ? (
          <CloudAlert
            aria-hidden="true"
            className="size-[21px] shrink-0 text-warning-strong"
          />
        ) : (
          <CloudUpload
            aria-hidden="true"
            className="size-[21px] shrink-0 text-muted-foreground"
          />
        )}
      </div>
    </li>
  );
}

function Group({
  title,
  note,
  changes,
  onDiscard,
}: {
  title: string;
  note?: string;
  changes: readonly Held[];
  onDiscard: (change: Held) => void;
}) {
  if (changes.length === 0) return null;
  // Once every one of them has landed, that is what the heading says.
  const landed = changes.every((c) => c.landed);
  return (
    <section aria-label={landed ? "Synced" : title} className="pt-4">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3">
        <SectionHeading size="compact">
          {landed ? "Synced" : title}
        </SectionHeading>
        {note && !landed && (
          <p className="text-sm text-muted-foreground">{note}</p>
        )}
      </div>
      <Card tone="flat" padded={false} className="overflow-hidden">
        <ul>
          {changes.map((c) => (
            <Row key={c.key} change={c} onDiscard={onDiscard} />
          ))}
        </ul>
      </Card>
    </section>
  );
}

const ORDER = { failed: 0, refused: 1, waiting: 2 };
const changesWords = (n: number) => `${n} ${n === 1 ? "change" : "changes"}`;
const total = (list: readonly Held[]) =>
  list.reduce((sum, c) => sum + c.count, 0);

/**
 * What the line at the top counts, each by the name its owner knows it by:
 * what could not sync, what no retry can save, and what is waiting its turn.
 * Try again sends them all, and each one ticks off as it lands. One the
 * server will never take has its own words, and a way to let it go.
 */
export default function UnsyncedSheet({
  uid,
  onClose,
}: {
  uid: string;
  onClose: () => void;
}) {
  const distance = useDistanceUnit();
  const weight = useProfileSelector((profile) =>
    resolveBodyWeightUnit(profile?.preferredWeightUnit)
  );
  const { isOnline } = useOnlineStatus();
  const version = useUnsyncedVersion();
  const now = useMemo(() => {
    void version;
    return unsyncedChanges(phoneHolds(uid), { distance, weight });
  }, [uid, distance, weight, version]);
  const [held, setHeld] = useState<{ version: string; list: Held[] }>({
    version,
    list: now,
  });
  if (held.version !== version)
    setHeld({ version, list: follow(held.list, now) });
  const { list } = held;

  const [trying, setTrying] = useState(false);
  const [discarding, setDiscarding] = useState<Held | null>(null);

  const left = list.filter((c) => !c.landed);
  const refused = left.filter((c) => c.state === "refused");
  const failed = left.filter((c) => c.state === "failed");
  const done = left.length === 0;
  useEffect(() => {
    if (done) haptic("success");
  }, [done]);

  const retry = async () => {
    haptic("light");
    setTrying(true);
    // What does not go stays queued and its row stays here: a failed retry
    // must never read as one that was saved.
    await sendPhoneHolds(uid);
    setTrying(false);
  };

  const discard = async (change: Held) => {
    setDiscarding(null);
    haptic("light");
    try {
      await discardPhoneHold(uid, change.key);
      // Let go, not synced: no tick for it.
      setHeld((was) => ({
        ...was,
        list: was.list.filter((c) => c.key !== change.key),
      }));
      if (list.length === 1) onClose();
    } catch {
      haptic("error");
      toast.error("Couldn’t discard on this phone. Try again.");
    }
  };

  const onlyRefused = refused.length > 0 && refused.length === left.length;
  const one = total(left) === 1;
  const [title, sub] = done
    ? ["Everything’s synced", "Safe in your account"]
    : onlyRefused
      ? [
          `${changesWords(total(refused))} can’t be saved`,
          `Trying again won’t help ${one ? "this one" : "these"}`,
        ]
      : failed.length > 0
        ? [
            // As many as the line over it says: those in both groups.
            `${changesWords(total([...failed, ...refused]))} couldn’t sync`,
            `${one ? "It’s" : "They’re"} saved on this phone`,
          ]
        : isOnline
          ? [
              `Syncing ${changesWords(total(left))}`,
              `${one ? "It’s" : "They’re"} saved on this phone`,
            ]
          : [
              `${changesWords(total(left))} saved on this phone`,
              `${one ? "It syncs" : "They sync"} when you’re back online`,
            ];

  // With nothing left they are one list, in the order they were read in.
  const group = (state: UnsyncedChange["state"]) => ({
    changes: done
      ? state === "failed"
        ? [...list].sort((a, b) => ORDER[a.state] - ORDER[b.state])
        : []
      : list.filter((c) => c.state === state),
    onDiscard: setDiscarding,
  });

  return (
    <BottomSheet
      open
      onOpenChange={(open) => !open && onClose()}
      title={title}
      description={sub}
    >
      <div className="min-h-0 overflow-y-auto px-[16px] pb-6">
        <Group title="Couldn’t sync" {...group("failed")} />
        <Group title="Can’t be saved" {...group("refused")} />
        {refused.length > 0 && (
          <p className="mt-3 text-sm text-muted-foreground">
            Discarding removes it from this phone for good.
          </p>
        )}
        <Group title="Waiting" note="Goes by itself" {...group("waiting")} />
        <div className={cn("pt-5", !done && !isOnline && "pt-1")}>
          {done ? (
            <Button variant="neutral" size="lg" fullWidth onClick={onClose}>
              Done
            </Button>
          ) : onlyRefused ? (
            <Button variant="neutral" size="lg" fullWidth onClick={onClose}>
              Keep {one ? "it" : "them"} for now
            </Button>
          ) : (
            isOnline &&
            failed.length > 0 && (
              <Button
                variant="neutral"
                size="lg"
                fullWidth
                aria-busy={trying || undefined}
                leftIcon={
                  <RefreshCw
                    className={cn(
                      "size-[18px]",
                      trying && "motion-safe:animate-spin"
                    )}
                  />
                }
                onClick={() => {
                  if (!trying) void retry();
                }}
              >
                {trying ? "Trying…" : "Try again"}
              </Button>
            )
          )}
          {!done && !onlyRefused && (
            <p className="mt-3 text-center text-sm text-muted-foreground">
              Keep Tropos installed until {one ? "it syncs" : "these sync"}.
            </p>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={discarding !== null}
        title={`Discard ${discarding?.title ?? ""}?`}
        description={`Trying again won’t save it. Discarding removes it from this phone for good.${discarding?.kind === "meal" ? " You can log the meal again." : ""}`}
        confirmLabel="Discard"
        destructive
        onConfirm={() => {
          if (discarding) void discard(discarding);
        }}
        onCancel={() => setDiscarding(null)}
      />
    </BottomSheet>
  );
}
