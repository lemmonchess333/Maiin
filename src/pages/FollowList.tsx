import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { QueryDocumentSnapshot } from "firebase/firestore";
import { Search, UserMinus, Users } from "lucide-react";
import { useUid } from "@/lib/auth";
import { useBlockedUsers } from "@/hooks/useBlockedUsers";
import { noteFollowState } from "@/hooks/useFollowState";
import {
  getFollowListPage,
  removeFollower,
  type FollowListKind,
  type FollowListPage,
  type FollowListPerson,
} from "@/lib/followLists";
import { logger } from "@/lib/logger";
import { toast } from "@/lib/toast";
import { haptic } from "@/lib/haptic";
import { goBackOr } from "@/lib/backNavigation";
import BlockAwareAvatar from "@/components/social/BlockAwareAvatar";
import FollowButton from "@/components/social/FollowButton";
import { BackButton } from "@/components/ui/BackButton";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Spinner } from "@/components/ui/Spinner";
import { Skeleton } from "@/components/LoadingSkeleton";

/** What the page says while a list is empty, for each list. */
const EMPTY: Record<FollowListKind, { headline: string; sub: string }> = {
  followers: {
    headline: "No followers yet",
    sub: "People who follow you show here.",
  },
  following: {
    headline: "You don’t follow anyone yet",
    sub: "People you follow show here, and their sessions in your feed.",
  },
};

type Status = "loading" | "ready" | "failed";

/** How many people a search reads down the list before it asks to go on.
 *  Each is two reads, so a list of thousands is not read for one name. */
const SEARCH_STRETCH = 300;

/** A page of the list. Everyone on the Following list is followed, so their
 *  buttons needn't each ask. */
async function readPage(
  uid: string,
  kind: FollowListKind,
  after: QueryDocumentSnapshot | null = null
) {
  const page = await getFollowListPage(uid, kind, after);
  if (kind === "following")
    for (const p of page.people) noteFollowState(uid, p.uid, true);
  return page;
}

/**
 * Your own followers and following (Mob2 call 7), opened from the counts on
 * your profile: a row for each person, newest first, with Follow, and on
 * your followers Remove follower. Someone blocked either way is left out,
 * as on every social surface. A search looks through the whole list, not
 * just the pages on screen. Anyone else's lists are not shown: their
 * profile keeps its counts as plain text.
 */
export default function FollowList({ kind }: { kind: FollowListKind }) {
  const uid = useUid();
  const navigate = useNavigate();
  const { blocked } = useBlockedUsers();
  const [people, setPeople] = useState<FollowListPerson[]>([]);
  const [next, setNext] = useState<QueryDocumentSnapshot | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [more, setMore] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [removing, setRemoving] = useState<FollowListPerson | null>(null);
  const [query, setQuery] = useState("");
  /** How many people the search reads up to on its own. */
  const [searchTo, setSearchTo] = useState(SEARCH_STRETCH);
  const [searchFailed, setSearchFailed] = useState(false);
  const [prevKind, setPrevKind] = useState<FollowListKind>(kind);

  if (kind !== prevKind) {
    setPrevKind(kind);
    setPeople([]);
    setNext(null);
    setStatus("loading");
    setMore(false);
    setRemoving(null);
    setQuery("");
    setSearchTo(SEARCH_STRETCH);
    setSearchFailed(false);
  }

  useEffect(() => {
    if (!uid) return;
    let live = true;
    readPage(uid, kind)
      .then((page) => {
        if (!live) return;
        setPeople(page.people);
        setNext(page.next);
        setStatus("ready");
      })
      .catch((err) => {
        if (!live) return;
        logger.error("[followList] load failed", err);
        setStatus("failed");
      });
    return () => {
      live = false;
    };
  }, [uid, kind, attempt]);

  const addPage = useCallback((page: FollowListPage) => {
    setPeople((list) => [
      ...list,
      ...page.people.filter((p) => !list.some((q) => q.uid === p.uid)),
    ]);
    setNext(page.next);
  }, []);

  const loadMore = useCallback(async () => {
    if (!uid || !next || more) return;
    setMore(true);
    try {
      addPage(await readPage(uid, kind, next));
    } catch (err) {
      logger.error("[followList] next page failed", err);
      toast.error("Couldn’t load more. Try again.");
    } finally {
      setMore(false);
    }
  }, [uid, kind, next, more, addPage]);

  const trimmedQuery = query.trim().toLowerCase();
  /** A search reads on down the list while there is more of it. */
  const searching =
    trimmedQuery.length > 0 &&
    next !== null &&
    !searchFailed &&
    people.length < searchTo;

  useEffect(() => {
    if (!searching || !uid) return;
    let live = true;
    readPage(uid, kind, next).then(
      (page) => {
        if (live) addPage(page);
      },
      (err: unknown) => {
        if (!live) return;
        logger.error("[followList] search could not read on", err);
        toast.error("Couldn’t search the rest. Try again.");
        setSearchFailed(true);
      }
    );
    return () => {
      live = false;
    };
  }, [searching, uid, kind, next, addPage]);

  const searchOn = () => {
    setSearchFailed(false);
    setSearchTo(people.length + SEARCH_STRETCH);
  };

  const confirmRemove = async () => {
    const person = removing;
    setRemoving(null);
    if (!person) return;
    const before = people;
    setPeople((list) => list.filter((p) => p.uid !== person.uid));
    haptic("light");
    try {
      await removeFollower(person.uid);
      toast.success(`Removed ${person.displayName}`);
    } catch (err) {
      logger.error("[followList] remove failed", err);
      setPeople(before);
      toast.error("Couldn’t remove the follower. Try again.");
    }
  };

  const unblocked = useMemo(
    () => people.filter((p) => !blocked.has(p.uid)),
    [people, blocked]
  );
  const shown = useMemo(
    () =>
      trimmedQuery
        ? unblocked.filter((p) =>
            p.displayName.toLowerCase().includes(trimmedQuery)
          )
        : unblocked,
    [unblocked, trimmedQuery]
  );
  const showSearch = unblocked.length >= 6 || trimmedQuery.length > 0;
  const title = kind === "followers" ? "Followers" : "Following";

  return (
    <div className="space-y-4">
      <div className="flex min-w-0 items-center gap-1">
        <BackButton
          onClick={() => {
            haptic("light");
            goBackOr(navigate, "/social");
          }}
        />
        <h1 className="min-w-0 text-h1 font-extrabold break-words">{title}</h1>
      </div>
      <SegmentedControl
        ariaLabel="Followers or following"
        size="sm"
        options={[
          { value: "followers", label: "Followers" },
          { value: "following", label: "Following" },
        ]}
        value={kind}
        onChange={(value) => {
          if (value !== kind) navigate(`/${value}`, { replace: true });
        }}
      />
      {status === "ready" && showSearch && (
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (!e.target.value.trim()) setSearchFailed(false);
            }}
            aria-label={`Search ${title.toLowerCase()}`}
            placeholder={`Search ${title.toLowerCase()}`}
            className="ds-input pl-9 text-sm"
          />
        </div>
      )}

      {status === "failed" ? (
        <ErrorState
          title={`Couldn’t load your ${kind === "followers" ? "followers" : "following list"}`}
          description="Check your connection and try again."
          retry={{
            onClick: () => {
              setStatus("loading");
              setAttempt((n) => n + 1);
            },
          }}
        />
      ) : status === "loading" ? (
        <ul
          aria-label={`Loading ${title.toLowerCase()}`}
          className="rounded-2xl bg-card px-[16px] surface-flat"
        >
          {[0, 1, 2].map((i) => (
            <li
              key={i}
              className="row-divider flex min-h-[68px] items-center gap-3 py-3 [--row-start:56px] [--row-end:0px]"
            >
              <Skeleton className="size-11 rounded-full" />
              <Skeleton className="h-4 w-32 rounded" />
            </li>
          ))}
        </ul>
      ) : unblocked.length === 0 && !next ? (
        <EmptyState
          icon={Users}
          headline={EMPTY[kind].headline}
          sub={EMPTY[kind].sub}
        />
      ) : shown.length === 0 && searching ? (
        <div className="flex justify-center py-8">
          <Spinner size="sm" variant="muted" label="Searching" />
        </div>
      ) : shown.length === 0 && trimmedQuery && next ? (
        <EmptyState
          compact
          icon={Search}
          headline="No match so far"
          sub={
            kind === "followers"
              ? `Searched your newest ${people.length.toLocaleString()} followers.`
              : `Searched the last ${people.length.toLocaleString()} people you followed.`
          }
          action={{
            label: "Keep searching",
            variant: "secondary",
            onClick: searchOn,
          }}
        />
      ) : shown.length === 0 ? (
        <EmptyState
          compact
          icon={Search}
          headline="No matching people"
          sub="Try another name or clear your search."
          action={{
            label: "Clear search",
            variant: "secondary",
            onClick: () => setQuery(""),
          }}
        />
      ) : (
        <>
          {/* Gutters in px: at the largest text size on a 320 px screen
              they grew with the words and left a name of seven letters
              too narrow a line to stay whole. */}
          <ul
            aria-label={title}
            className="rounded-2xl bg-card px-[16px] surface-flat"
          >
            {shown.map((person) => (
              <li
                key={person.uid}
                className="row-divider flex flex-wrap items-center gap-3 py-3 [--row-start:56px] [--row-end:0px]"
              >
                <Link
                  to={`/user/${person.uid}`}
                  className="flex min-h-[44px] min-w-0 flex-1 basis-40 items-center gap-[12px]"
                >
                  <BlockAwareAvatar
                    uid={person.uid}
                    photoURL={person.photoURL}
                    displayName={person.displayName}
                    size="lg"
                  />
                  <span
                    dir="auto"
                    className="min-w-0 flex-1 break-words text-base font-semibold text-foreground"
                  >
                    {person.displayName}
                  </span>
                </Link>
                <div className="ml-auto flex items-center gap-1">
                  <FollowButton targetUid={person.uid} />
                  {kind === "followers" && (
                    <IconButton
                      variant="ghost"
                      aria-label={`Remove ${person.displayName} as a follower`}
                      icon={<UserMinus aria-hidden="true" />}
                      className="size-[44px] text-muted-foreground"
                      onClick={() => setRemoving(person)}
                    />
                  )}
                </div>
              </li>
            ))}
          </ul>
          {next && (
            <Button
              variant="secondary"
              fullWidth
              loading={more || searching}
              onClick={trimmedQuery ? searchOn : () => void loadMore()}
            >
              {trimmedQuery ? "Keep searching" : "Show more"}
            </Button>
          )}
        </>
      )}

      <ConfirmDialog
        open={removing !== null}
        title={
          removing ? `Remove ${removing.displayName}?` : "Remove follower?"
        }
        description="They won’t be told. They stop seeing the sessions you share with followers."
        confirmLabel="Remove"
        destructive
        onConfirm={() => void confirmRemove()}
        onCancel={() => setRemoving(null)}
      />
    </div>
  );
}
