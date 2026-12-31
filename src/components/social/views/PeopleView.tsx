import { useSuggestedPeople } from "@/hooks/useSuggestedPeople";
import SectionHeading from "@/components/ui/SectionHeading";
import { useSpacesDirectory } from "@/features/spaces/useSpacesDirectory";
import { ALL_RACE_FILTERS } from "@/features/spaces/raceBrowse";
import { suggestionReason } from "@/components/social/suggestionReason";
import { useRestrictedStatus } from "@/hooks/useRestrictedStatus";
import RestrictedNotice from "../RestrictedNotice";
import { useState, useRef, useCallback, useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import { useUid } from "@/lib/auth";
import { searchUsers } from "@/lib/socialApi";
import BlockAwareAvatar from "@/components/social/BlockAwareAvatar";
import FollowButton from "@/components/social/FollowButton";
import FollowRequestsSection from "@/components/social/FollowRequestsSection";
import FollowsYouBadge from "@/components/social/FollowsYouBadge";
import { Users, X, Search } from "lucide-react";
import { Skeleton } from "@/components/LoadingSkeleton";
import { Spinner } from "@/components/ui/Spinner";
import { EmptyState as HexEmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { track as trackSocialEvent } from "@/lib/socialAnalytics";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import InviteFriendCard from "@/components/social/InviteFriendCard";
import InviteCodeEntry from "@/components/social/InviteCodeEntry";

export interface PeopleViewProps {
  /** True when the People (find) tab is the active top-level tab.
   *  Gates the useSuggestedPeople fetch, the restricted-gate
   *  telemetry effect, and the section render. The view itself stays
   *  mounted across tab switches (SOCIAL-HOME-01 Stage A) so search
   *  state survives exactly as it did pre-extraction. */
  active: boolean;
  blockedUsers: Set<string>;
  /** SOCIAL-PRIVACY-01: true once the block list has loaded. The
   *  suggested-people fetch waits on this so a blocked user can't
   *  surface as a suggestion before the exclude set is known. */
  blockedReady: boolean;
  /** Close the overlay and land on Together. */
  openTogether: () => void;
}

/* People as one list on one card, with the line between two of them
   starting at the name, past the face. */
const PEOPLE_LIST = "rounded-2xl bg-card px-4 surface-flat";
const PERSON_ROW =
  "row-divider flex min-h-[68px] items-center gap-3 py-3 [--row-start:56px] [--row-end:0px]";

export default function PeopleView({
  active,
  blockedUsers,
  blockedReady,
  openTogether,
}: PeopleViewProps) {
  const uid = useUid();

  // Suggested People — fetches lazily only when the Discover tab is shown.
  // SOCIAL-PRIVACY-01: also wait for the block list so a blocked user
  // can't appear as a suggestion in the load window.
  /* SOC-P2e — joined spaces feed the shared-space suggestion source.
     The directory hook reads member counts once per overlay open
     (bounded, tap-gated surface). The suggestion hook compares these
     ids by value, so a rebuilt array does not start another fetch, and
     it waits for the directory: asked before the joined spaces were
     known, it read once without them and again with them, and the list
     reshuffled under a thumb about to tap Follow. */
  const {
    entries: spaceEntries,
    ready: spacesReady,
    failed: spacesFailed,
    refresh: refreshSpaces,
  } = useSpacesDirectory(true, ALL_RACE_FILTERS, {
    skipCounts: true,
    enabled: active,
  });
  const joinedSpaceIds = useMemo(
    () => spaceEntries.filter((e) => e.joined).map((e) => e.def.id),
    [spaceEntries]
  );

  const {
    people: suggestedPeople,
    loading: suggestedLoading,
    error: suggestedError,
    refresh: refreshList,
    remove: removeSuggestion,
  } = useSuggestedPeople(
    active && blockedReady && spacesReady,
    blockedUsers,
    joinedSpaceIds
  );
  // The fetch waits for the block list and the spaces, so until both
  // land the list is still loading: "No suggestions yet" would be a
  // false empty state.
  const suggestionsPending = suggestedLoading || !blockedReady || !spacesReady;
  // Read again, the spaces bring the list with them.
  const refreshSuggestions = spacesFailed ? refreshSpaces : refreshList;

  /* S4e-MVP — restricted-user gate on the Find tab. Hook subscribes
     to the user's own `globalRestrictedUids/{uid}` doc; doc existence
     = restricted. Search input + FollowButton + invite-share are
     gated below when isRestricted. Loading state is treated as not-
     restricted so we don't flash the gate on slow networks for the
     vast majority of users who aren't restricted. */
  const { isRestricted } = useRestrictedStatus(
    active ? (uid ?? undefined) : undefined
  );

  /* S4e-P13: fire social_restricted_gate_shown once per Find-tab
     mount where the gate actually renders. Guard with a ref so
     remount (tab change → back) gets a fresh event but a re-render
     inside the same tab visit does not. */
  const restrictedGateShownRef = useRef(false);
  useEffect(() => {
    if (!active) {
      restrictedGateShownRef.current = false;
      return;
    }
    if (isRestricted && !restrictedGateShownRef.current) {
      restrictedGateShownRef.current = true;
      trackSocialEvent("social_restricted_gate_shown");
    }
  }, [active, isRestricted]);

  // Find tab state
  const [searchQuery, setSearchQuery] = useState("");
  const [searchedQuery, setSearchedQuery] = useState("");
  const [searchResults, setSearchResults] = useState<
    { uid: string; displayName?: string; photoURL?: string }[]
  >([]);
  const [searching, setSearching] = useState(false);
  /* Distinct error state lets the empty-results UI distinguish "no
     match for this query" (legitimate empty state) from "the network
     ate the request" (retryable). Previously failures collapsed into
     setSearchResults([]) which surfaced the same "No users found"
     copy as a real empty result, which lied to the user. */
  const [searchError, setSearchError] = useState<string | null>(null);
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout>>(null);
  /* Sequencing guard: a slow request followed by a faster one could
     otherwise have its stale results overwrite the fresh ones. Each
     handleSearch invocation increments this counter; the resolution
     handler only writes results when the counter is still equal to
     the value captured at start. */
  const searchSeqRef = useRef(0);

  const MIN_SEARCH_LEN = 2;

  const handleSearch = useCallback(
    async (q?: string) => {
      const query = (q ?? searchQuery).trim();
      /* Min-length gate: 1-char queries hit the index hard and rarely
       produce useful results. Anything shorter just clears stale UI. */
      if (query.length < MIN_SEARCH_LEN) {
        setSearchResults([]);
        setSearchedQuery("");
        setSearchError(null);
        setSearching(false);
        return;
      }
      const seq = ++searchSeqRef.current;
      setSearching(true);
      setSearchError(null);
      try {
        const results = await searchUsers(query);
        if (seq !== searchSeqRef.current) return; // stale, newer search in flight
        const filtered = results
          .filter((u) => u.uid !== uid)
          // Don't surface blocked users in search hits — same shared cache
          // the feed filters use, so a block from one surface flows here.
          .filter((u) => !blockedUsers.has(u.uid));
        setSearchResults(filtered);
        setSearchedQuery(query);
      } catch {
        if (seq !== searchSeqRef.current) return;
        setSearchResults([]);
        setSearchedQuery("");
        setSearchError("Couldn’t search right now");
      }
      if (seq === searchSeqRef.current) setSearching(false);
    },
    [searchQuery, uid, blockedUsers]
  );

  const handleSearchInputChange = (value: string) => {
    setSearchQuery(value);
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    if (value.trim().length >= MIN_SEARCH_LEN) {
      searchDebounceRef.current = setTimeout(() => handleSearch(value), 300);
    } else {
      /* Empty or 1-char input → clear results immediately without flashing
         a false "No matches" message before a search can run. */
      setSearchResults([]);
      setSearchedQuery("");
      setSearchError(null);
    }
  };

  /* Clean up any pending debounced search on unmount so a tab change
     mid-typing doesn't fire setState on an unmounted component. */
  useEffect(() => {
    return () => {
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    };
  }, []);

  if (!active) return null;

  const visibleSearchResults = blockedReady
    ? searchResults.filter((u) => !blockedUsers.has(u.uid))
    : [];

  return (
    <section aria-label="People">
      <div className="space-y-6">
        {/* S4e — the restricted-user notice, ABOVE all Find-tab
            content when useRestrictedStatus reports the current user
            is restricted. Search input + FollowButtons + invite-share
            below are disabled. The shared notice (Soc5 #15's "Your
            account is restricted · Contact support"), whose Contact
            support now opens a mail to support. */}
        {isRestricted && <RestrictedNotice />}
        {/* Search is the first thing on the page, above requests and codes:
      it's the highest-intent task on this surface. Suggested
      people next (most relevant social action). Invite
      third — always shown so the page never dead-ends when
      suggestions are empty (the previous IA left a mostly-
      blank page on cold-start users). Invite is the last
      section: still accessible, but no longer the dominant
      visual element. */}

        {/* Search.
      Single field with an embedded search icon prefix and an
      inline clear/spinner affordance on the right. The
      previously-separate "Go" submit button was redundant —
      the input auto-searches after 300ms of typing and Enter
      still fires immediately — so it's been folded into the
      field instead of competing for visual weight beside it. */}
        <div className="space-y-3">
          <h2 className="sr-only">Find someone</h2>
          <div className="relative">
            <Search
              className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              placeholder="Search people"
              value={searchQuery}
              onChange={(e) => handleSearchInputChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  if (searchDebounceRef.current)
                    clearTimeout(searchDebounceRef.current);
                  handleSearch();
                }
              }}
              aria-label={
                isRestricted
                  ? "Search is unavailable while your account is restricted"
                  : "Search people"
              }
              disabled={isRestricted}
              className="ds-input h-[48px] pl-10 pr-11 text-base disabled:opacity-50 disabled:cursor-not-allowed"
            />
            {searching ? (
              <div
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              >
                {/* aria-hidden parent suppresses Spinner's role=status —
              the input itself announces searching state. */}
                <Spinner size="sm" variant="muted" />
              </div>
            ) : searchQuery.length > 0 ? (
              /* Inline clear affordance — quicker than holding
           backspace on mobile and clears results in one tap
           via the empty-input branch of handleSearchInputChange. */
              <IconButton
                onClick={() => handleSearchInputChange("")}
                aria-label="Clear search"
                icon={<X />}
                className="absolute right-0.5 top-0.5 text-muted-foreground hover:text-foreground"
              />
            ) : null}
          </div>
          {visibleSearchResults.length > 0 && (
            <div className={PEOPLE_LIST}>
              {visibleSearchResults.map((u) => (
                /* Tap-through to profile: avatar + name link to the
             user's profile so search becomes the start of a
             real social action, not just "see name → follow".
             FollowButton stays a sibling so its click doesn't
             bubble through the Link. The "Follows you" badge
             surfaces a real social signal — the candidate
             already engaged with the current user — that
             materially improves follow-back conversion. */
                <div key={u.uid} className={PERSON_ROW}>
                  <Link
                    to={`/user/${u.uid}`}
                    className="flex items-center gap-3 flex-1 min-w-0"
                  >
                    <BlockAwareAvatar
                      uid={u.uid}
                      photoURL={u.photoURL}
                      displayName={u.displayName || "Athlete"}
                      size="lg"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <p className="text-base font-semibold text-foreground truncate">
                          {u.displayName || "Athlete"}
                        </p>
                        <FollowsYouBadge uid={u.uid} />
                      </div>
                    </div>
                  </Link>
                  <FollowButton targetUid={u.uid} disabled={isRestricted} />
                </div>
              ))}
            </div>
          )}
          {searchQuery.trim().length >= MIN_SEARCH_LEN &&
            searchedQuery === searchQuery.trim() &&
            !searching &&
            blockedReady &&
            visibleSearchResults.length === 0 &&
            !searchError && (
              <div className="py-4 text-center space-y-1" aria-live="polite">
                <p className="text-small text-foreground">
                  No matches for &ldquo;{searchQuery.trim()}&rdquo;
                </p>
                <p className="text-xs text-muted-foreground">
                  Search starts from the first name. Try their full name.
                </p>
              </div>
            )}
          {searchError && (
            <ErrorState
              title={searchError}
              description="Check your connection and try again."
              retry={{ label: "Retry", onClick: () => void handleSearch() }}
            />
          )}
        </div>

        {/* Polish2: requests to follow you, answered here whether or not
            their notifications are on. Nothing while there are none. */}
        <FollowRequestsSection active={active} />
        {/* Soc15: a new account that arrived with a friend's invite code,
            or was given one, uses it here if setup did not. Nothing for an
            older account or one that already joined from an invite. */}
        <InviteCodeEntry disabled={isRestricted} />
        {/* Contact Sync section was removed: it rendered a "Sync
      Contacts" button on native platforms that opened a modal
      saying "available in the Tropos iOS app — download it,"
      which is circular when the user is already IN the iOS
      app. No real Capacitor contacts plugin flow existed
      behind it. Per the audit, hide until properly
      implemented; surfaces (and the modal + state) re-add
      cleanly when there's a real flow to attach. */}

        {(() => {
          const suggestionsEmpty =
            !suggestionsPending &&
            !suggestedError &&
            suggestedPeople.length === 0;
          const bringAFriendSection = (
            <div key="bring-a-friend" className="space-y-3">
              <SectionHeading>Bring a friend</SectionHeading>
              {/* The link carries the person's invite code, and the code is
                  shown to read out or type (Soc15). A brand-new account got a
                  coach mark here, "Share your profile link to get started"
                  (Soc5c). It drew behind this overlay and saved itself as seen
                  after six seconds, so nobody ever saw it, and the card already
                  says it. Removed with the coach-mark component (FV2). */}
              <InviteFriendCard active={active} disabled={isRestricted} />
            </div>
          );
          const suggestedSection = (
            <div key="suggested-people" className="space-y-3">
              <div className="flex items-center justify-between">
                <SectionHeading>Suggested people</SectionHeading>
                {suggestedPeople.length > 0 && !suggestionsPending && (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={refreshSuggestions}
                    className="min-h-[44px] -mr-3 px-3 text-sm text-muted-foreground hover:text-foreground"
                    aria-label="Refresh suggestions"
                  >
                    Refresh
                  </Button>
                )}
              </div>
              {suggestionsPending && suggestedPeople.length === 0 ? (
                <div
                  role="status"
                  aria-label="Loading suggested people"
                  className={PEOPLE_LIST}
                >
                  {[0, 1].map((i) => (
                    <div key={i} className={PERSON_ROW}>
                      <Skeleton className="size-11 rounded-full shrink-0" />
                      <div className="flex-1 space-y-2">
                        <Skeleton className="h-3.5 w-28 rounded" />
                        <Skeleton className="h-3 w-20 rounded" />
                      </div>
                      <Skeleton className="h-9 w-20 rounded-full shrink-0" />
                    </div>
                  ))}
                </div>
              ) : (suggestedError || spacesFailed) &&
                suggestedPeople.length === 0 ? (
                <ErrorState
                  title="Couldn’t load suggestions"
                  description="Check your connection and try again."
                  retry={{ label: "Retry", onClick: refreshSuggestions }}
                />
              ) : suggestedPeople.length === 0 ? (
                /* Wave3 F — designed hexagon empty state, complementing
                   (not replacing) the "Invite a training partner" card.
                   Action routes to Together, where Circles and Spaces are
                   the joinable groups (crews retired 2026-07-20). */
                <div className="rounded-2xl bg-card surface-flat">
                  <HexEmptyState
                    icon={Users}
                    headline="No suggestions yet"
                    sub={
                      /* Someone already in a space has done what the first
                         line asks; tell them where suggestions come from. */
                      joinedSpaceIds.length > 0
                        ? "Suggestions come from your spaces and the people you follow."
                        : "Follow people or join a space to start seeing suggestions."
                    }
                    action={{
                      label: "Browse spaces",
                      onClick: openTogether,
                    }}
                  />
                </div>
              ) : (
                <div className={PEOPLE_LIST}>
                  {suggestedPeople.map((p) => (
                    <div key={p.uid} className={PERSON_ROW}>
                      <Link
                        to={`/user/${p.uid}`}
                        className="flex items-center gap-3 flex-1 min-w-0"
                      >
                        <BlockAwareAvatar
                          uid={p.uid}
                          photoURL={p.photoURL}
                          displayName={p.displayName}
                          size="lg"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <p className="text-base font-semibold text-foreground truncate">
                              {p.displayName}
                            </p>
                            <FollowsYouBadge uid={p.uid} />
                          </div>
                          {/* No reason, no line: the name sits alone. */}
                          {suggestionReason(p) && (
                            <p className="text-sm text-muted-foreground">
                              {suggestionReason(p)}
                            </p>
                          )}
                        </div>
                      </Link>
                      <FollowButton
                        targetUid={p.uid}
                        disabled={isRestricted}
                        onFollowChange={(now) => {
                          // Followed, or asked to: off the suggestion list at
                          // once.
                          if (now !== "not-following") removeSuggestion(p.uid);
                        }}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
          // On cold start with zero suggestions, lead with the actionable
          // invite link + code rather than a dead-end empty box.
          return suggestionsEmpty ? (
            <>
              {bringAFriendSection}
              {suggestedSection}
            </>
          ) : (
            <>
              {suggestedSection}
              {bringAFriendSection}
            </>
          );
        })()}
      </div>
    </section>
  );
}
