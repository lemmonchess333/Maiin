/**
 * Moderators — who else may use the moderation page, at its end, for the
 * owner alone. Each has Remove, and "Add a moderator" takes an email address
 * or a link to their profile, says whose it is and asks before it saves.
 *
 * Read and changed through the `listModerators` and `setModerator` callables,
 * which the server answers for the owner only (functions/lib/moderators.js).
 * Either works at once: the other person's app shows the page, or closes it,
 * with no new build.
 */
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { httpsCallable } from "firebase/functions";
import { Loader2 } from "lucide-react";
import BlockAwareAvatar from "@/components/social/BlockAwareAvatar";
import { Button } from "@/components/ui/Button";
import {
  ConfirmDialog,
  ConfirmDialogActions,
} from "@/components/ui/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import SectionHeading from "@/components/ui/SectionHeading";
import { getFirebaseFunctions } from "@/lib/firebaseFunctions";
import { moderationError } from "@/lib/moderation";
import { toast } from "@/lib/toast";
import { formatDayMonthYear } from "@/utils/formatters";

/** An account as others see it, which is all the server says of it. */
interface Person {
  uid: string;
  displayName: string | null;
  photoURL: string | null;
}

/** One row, as `listModerators` returns it. */
interface Moderator extends Person {
  addedAt: number | null;
}

async function readModerators(): Promise<Moderator[]> {
  const callable = httpsCallable<unknown, { moderators: Moderator[] }>(
    getFirebaseFunctions(),
    "listModerators"
  );
  return (await callable({})).data.moderators;
}

async function setModerator<Answer>(
  request:
    { action: "find"; who: string } | { action: "add" | "remove"; uid: string }
): Promise<Answer> {
  const callable = httpsCallable<typeof request, Answer>(
    getFirebaseFunctions(),
    "setModerator"
  );
  return (await callable(request)).data;
}

/** `version` changes when the page has restricted someone, which ends the
 *  role, or was asked to read everything again. */
export default function Moderators({ version }: { version: number }) {
  const [moderators, setModerators] = useState<Moderator[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [who, setWho] = useState("");
  const [whoError, setWhoError] = useState<string | null>(null);
  /** Whose account it is, while the page asks whether to add them. */
  const [found, setFound] = useState<Person | null>(null);
  const [asked, setAsked] = useState<Moderator | null>(null);
  /** What is on its way: a new moderator, or the uid being removed. */
  const [busy, setBusy] = useState<string | null>(null);
  /** Holds a second tap on a question that is still closing. */
  const sending = useRef(false);
  const heading = useRef<HTMLDivElement>(null);
  const id = useId();

  const load = useCallback(
    () =>
      readModerators().then(
        (rows) => {
          setError(null);
          setModerators(rows);
        },
        (err: unknown) =>
          setError(moderationError(err, "Failed to load moderators."))
      ),
    []
  );
  useEffect(() => {
    void load();
  }, [load, version]);

  const send = async (what: string, step: () => Promise<void>) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(what);
    try {
      await step();
    } finally {
      sending.current = false;
      setBusy(null);
    }
  };

  const find = (event: FormEvent) => {
    event.preventDefault();
    setWhoError(null);
    void send("new", async () => {
      try {
        const answer = await setModerator<{ person: Person }>({
          action: "find",
          who,
        });
        setFound(answer.person);
      } catch (err: unknown) {
        setWhoError(moderationError(err, "Failed to find that account."));
      }
    });
  };

  const add = (person: Person) => {
    setFound(null);
    void send("new", async () => {
      try {
        const { moderator } = await setModerator<{ moderator: Moderator }>({
          action: "add",
          uid: person.uid,
        });
        setModerators((prev) => [
          moderator,
          ...(prev ?? []).filter((row) => row.uid !== moderator.uid),
        ]);
        setWho("");
        toast.success(`${person.displayName ?? "They"} can moderate now.`);
        heading.current?.focus();
      } catch (err: unknown) {
        setWhoError(moderationError(err, "Failed to add them."));
      }
    });
  };

  const remove = (person: Moderator) => {
    setAsked(null);
    void send(person.uid, async () => {
      try {
        await setModerator({ action: "remove", uid: person.uid });
        setModerators(
          (prev) => prev && prev.filter((row) => row.uid !== person.uid)
        );
        toast.success(`${person.displayName ?? "They"} can’t moderate now.`);
        // Their Remove button has gone, and the focus with it.
        heading.current?.focus();
      } catch (err: unknown) {
        toast.error(moderationError(err, "Removal failed."));
      }
    });
  };

  return (
    <section aria-labelledby={`${id}-heading`} className="space-y-3 pt-4">
      <div ref={heading} tabIndex={-1} className="outline-none">
        <SectionHeading id={`${id}-heading`}>Moderators</SectionHeading>
      </div>
      {error && (
        <div
          role="alert"
          className="text-sm font-medium text-destructive-strong"
        >
          {error}
        </div>
      )}
      {!moderators && !error && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2
            className="size-4 motion-safe:animate-spin"
            aria-hidden="true"
          />
          <span>Loading moderators…</span>
        </div>
      )}
      {moderators?.length === 0 && (
        <p className="text-sm text-muted-foreground">
          There are no moderators yet.
        </p>
      )}
      {moderators && moderators.length > 0 && (
        <ul className="space-y-2">
          {moderators.map((person) => (
            <li
              key={person.uid}
              className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-4"
            >
              <BlockAwareAvatar
                uid={person.uid}
                photoURL={person.photoURL}
                displayName={person.displayName}
                size="md"
              />
              <div className="min-w-0 flex-1 basis-[8em]">
                <p className="break-words text-sm font-semibold text-foreground">
                  {person.displayName ?? "(no name)"}
                </p>
                {!person.displayName && (
                  <p className="break-all font-mono text-caption text-muted-foreground">
                    {person.uid}
                  </p>
                )}
                {person.addedAt !== null && (
                  <p className="mt-0.5 text-micro text-muted-foreground">
                    Added {formatDayMonthYear(new Date(person.addedAt))}
                  </p>
                )}
              </div>
              <Button
                variant="outline"
                loading={busy === person.uid}
                onClick={() => setAsked(person)}
                aria-label={`Remove ${person.displayName ?? person.uid} as a moderator`}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={find} className="space-y-2 pt-1" noValidate>
        <SectionHeading size="compact" as="h3">
          Add a moderator
        </SectionHeading>
        <p id={`${id}-help`} className="text-sm text-muted-foreground">
          They can do everything on this page except see or change this list. It
          opens for them straight away, in Settings under Support &amp; legal.
        </p>
        <label
          htmlFor={`${id}-who`}
          className="block text-sm font-medium text-foreground"
        >
          Email or profile link
        </label>
        <div className="flex flex-wrap gap-2">
          <input
            id={`${id}-who`}
            className="ds-input min-h-11 min-w-[min(100%,10em)] flex-1"
            value={who}
            onChange={(e) => {
              setWho(e.target.value);
              setWhoError(null);
            }}
            readOnly={busy === "new"}
            inputMode="email"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-invalid={whoError !== null}
            aria-describedby={
              whoError ? `${id}-error ${id}-help` : `${id}-help`
            }
          />
          <Button type="submit" loading={busy === "new"} className="shrink-0">
            Find account
          </Button>
        </div>
        {whoError && (
          <p
            id={`${id}-error`}
            role="alert"
            className="text-sm text-destructive-strong"
          >
            {whoError}
          </p>
        )}
      </form>

      <Dialog
        open={found !== null}
        onClose={() => setFound(null)}
        role="alertdialog"
        title={`Make ${found?.displayName ?? "this person"} a moderator?`}
        description="They can read reports, take down posts and restrict accounts until you remove them."
        className="[overflow-wrap:anywhere]"
      >
        <div className="flex justify-center py-3">
          <BlockAwareAvatar
            uid={found?.uid}
            photoURL={found?.photoURL}
            displayName={found?.displayName}
            size="xl"
          />
        </div>
        <ConfirmDialogActions
          confirmLabel="Make moderator"
          onConfirm={() => {
            if (found) add(found);
          }}
          onCancel={() => setFound(null)}
        />
      </Dialog>
      <ConfirmDialog
        open={asked !== null}
        title={`Remove ${asked?.displayName ?? "this person"} as a moderator?`}
        description="The moderation page closes for them straight away. Their account stays as it is."
        confirmLabel="Remove"
        destructive
        onConfirm={() => {
          if (asked) remove(asked);
        }}
        onCancel={() => setAsked(null)}
      />
    </section>
  );
}
