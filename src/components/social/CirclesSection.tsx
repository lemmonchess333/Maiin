/**
 * Circles (GOALS-CORE-01, slice 4): the Goal Space surface at the top
 * of Social → Together's You section, with no heading of its own.
 *
 * v1 scope (GsPb1 lock): invite-only via a paste code (spaceId.code —
 * shared out-of-band, no public discovery), the three launch
 * templates, member row + summary-only event feed, and three explicit
 * publish actions (set weekly focus / milestone / need a nudge).
 * Milestone/nudge events pass the checkEventPayload privacy fence
 * client-side AND the rules allowlist server-side; the weekly
 * check-in (SOCIAL-FOCUS-01) is SERVER-owned via the
 * goalSpaceWeeklyCheckIn callable — deterministic one-per-week event,
 * optional closed-enum focus, "Cheer on" response loop — so
 * raw health data structurally cannot enter either path.
 *
 * Each Circle is a compact row with its one next step (`CircleRow`):
 * Invite someone while the owner is its only member, the check-in
 * otherwise. The first active Circle is the featured one, read in detail
 * by an eager one-shot loadDetail for AT MOST that circle (its focus
 * count, whether you have checked in); the others stay summary rows (no
 * extra reads). Start a circle and Join with code are one quiet line
 * under the rows. A failed list read renders a retry block; a
 * genuinely-empty list renders the start-or-join card, whose Start a
 * circle is the page's one filled button.
 *
 * PROGRAM-CIRCLE-01 (slice 4a): the "Train together" hand-off — the
 * Programme surfaces deep-link here with ?circleCreate/&circleTitle/
 * &circleDate (consumed once, stripped {replace:true}). Only a
 * GoalSpaceType, a title string and a target date ever travel; a
 * compatible active circle offers open-existing vs start-new, else the
 * create sheet opens prefilled.
 */

import { track as trackSocialEvent } from "@/lib/socialAnalytics";
import {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ChevronDown, Copy, UserPlus, Users } from "lucide-react";
import { toast } from "@/lib/toast";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import { FocusCheer } from "./FocusCheer";
import { Button } from "@/components/ui/Button";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { cardClasses } from "@/components/ui/cardClasses";
import CircleRow from "./CircleRow";
import CircleRemoveMember from "./CircleRemoveMember";
import CircleSheetRow from "./CircleSheetRow";
import ProfileLink from "./ProfileLink";
import Avatar from "@/components/Avatar";
import {
  PRESS_CARD,
  PRESS_BUTTON,
  SECONDARY_ON_CARD_WHITE,
  optionTile,
} from "@/components/ui/buttonClasses";
import { ErrorState } from "@/components/ui/ErrorState";
import { OptionMark } from "@/components/ui/OptionMark";
import type { DistanceUnit } from "@/lib/distanceUnits";
import SectionHeading from "@/components/ui/SectionHeading";
import { Spinner } from "@/components/ui/Spinner";
import { useRememberedHeight } from "@/hooks/useRememberedHeight";
import CirclesCardHeld, { CIRCLES_CARD_HEIGHT } from "./CirclesCardHeld";
import { getTimeAgo } from "@/lib/timeAgo";
import { formatDayMonth } from "@/utils/formatters";
import { localWeekKey, localDateString } from "@/lib/dateHelpers";
import {
  LAUNCH_TEMPLATES,
  type GoalSpaceEvent,
  type GoalSpaceMember,
  type GoalSpaceType,
  type WeeklyFocus,
} from "@/features/goalSpace/goalSpaceTypes";
import {
  checkInTimelineCopy,
  countWeeklyFocusSet,
} from "@/features/goalSpace/weeklyFocus";
import {
  useGoalSpaces,
  type CircleDetail,
  type CircleSummary,
} from "@/features/goalSpace/useGoalSpaces";
import {
  isFull,
  leadsWithInvite,
  memberLine,
} from "@/features/goalSpace/circleCapacity";
import {
  inviteCodeExpiryLine,
  isInviteCodeExpired,
} from "@/features/goalSpace/inviteCode";
import CircleWeeklyFocusSheet from "./CircleWeeklyFocusSheet";
import { lazyRetry } from "@/lib/lazyRetry";
import { useLoadAhead } from "@/hooks/useLoadAhead";
import {
  defaultMeetupSport,
  meetupTypedWords,
  meetupWhen,
  upcomingMeetups,
  type CircleMeetup,
  type MeetupPlan,
} from "@/features/goalSpace/circleMeetups";
import RestrictedNotice from "./RestrictedNotice";
import { useRestrictedStatus } from "@/hooks/useRestrictedStatus";
import { showRestrictedToast } from "@/lib/accountRestriction";
import { OBJECTIONABLE_NAME_MESSAGE } from "@/lib/objectionableMessages";
import { loadWordFilter } from "@/lib/wordFilter";
import { useWordFilter } from "@/hooks/useWordFilter";
import { CIRCLE_NAME_MAX, circleTitle } from "@/features/goalSpace/circleTitle";
import { ownerLeaveLines } from "@/features/goalSpace/circleHeir";
import { appInviteUrl } from "@/lib/publicLinks";

/* A Circle's meet-ups (Run26 call 4) are not in Social's own code. They are
   fetched once the page has settled, so a Circle opens with its list in
   place. */
const loadMeetupList = () => import("./CircleMeetupList");
const CircleMeetupList = lazyRetry(loadMeetupList);
const loadMeetupSheet = () => import("./CircleMeetupSheet");
const CircleMeetupSheet = lazyRetry(loadMeetupSheet);
const SHEETS_AHEAD = [loadMeetupList, loadMeetupSheet];

const MEETUP_OBJECTIONABLE_MESSAGE =
  "This meet-up contains objectionable language. Reword it and try again.";

// weekly_check_in copy is dynamic (checkInTimelineCopy — the focus
// changes the sentence); the static map covers every other kind.
const EVENT_COPY: Record<
  Exclude<GoalSpaceEvent["kind"], "weekly_check_in">,
  string
> = {
  joined: "joined the circle",
  session_completed: "completed a session",
  milestone: "hit a milestone",
  needs_support: "would appreciate a nudge",
  routine_shared: "shared a routine",
};

// A short invite code is our 8-char base32 token (no dashes stored);
// legacy codes are UUIDs (36 chars, dashed). Only short codes can be
// shared bare — legacy circles predate the server lookup, so they still
// need the spaceId.token form for the server's legacy join path.
function isShortInviteCode(code: string): boolean {
  return !code.includes("-") && code.length <= 12;
}

// Display a short code grouped for readability: K7P49M2H → K7P4-9M2H.
function formatInviteCode(code: string): string {
  const c = code.toUpperCase();
  return c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
}

function inviteString(spaceId: string, code: string): string {
  return isShortInviteCode(code)
    ? formatInviteCode(code)
    : `${spaceId}.${code}`;
}

/* LAUNCH_TEMPLATES is lock-pinned to three entries (GsPb1) — "hybrid"
   is reachable only via the cold-start selector, so the create sheet
   appends this fourth RENDERED option when it's the current selection,
   keeping the choice visible and re-selectable inside the sheet
   without touching the locked constant. */
const HYBRID_TEMPLATE: {
  type: GoalSpaceType;
  label: string;
  description: string;
  namePlaceholder: string;
} = {
  type: "hybrid",
  label: "Hybrid",
  description: "Lifting and running together, one shared push.",
  namePlaceholder: "e.g. Winter hybrid push",
};

/* SOCIAL-HOME-01 — cold-start goal selector options. The first three
   ARE the lock-pinned launch templates, plus the hybrid the create
   sheet appends; "Private progress" (its own button below) routes to
   the private Momentum check-in page and NEVER creates a circle.

   DERIVED, not re-listed. This used to be a second hand-written copy
   of the same catalogue, and the two had drifted on both fields: you
   picked "Race" and the very next screen called it "Race Journey";
   you picked "Nutrition Consistency" and confirmed "Consistency
   Reset". A chooser that renames your choice one tap later is the
   worst place for a copy to drift, and a second literal list is how
   it drifted. `LAUNCH_TEMPLATES` is the lock-pinned source, so it
   wins; the chooser now reads from it. */
const COLD_START_OPTIONS: Array<{
  type: GoalSpaceType;
  label: string;
  description: string;
  namePlaceholder: string;
}> = [...LAUNCH_TEMPLATES, HYBRID_TEMPLATE];

/** "YYYY-MM-DD" → "12 Sep" via the canonical helper. The previous inline
 *  toLocaleDateString passed an ABSENT locale, so it followed the device
 *  and rendered "Sep 12" on a US phone while its own comment claimed the
 *  app idiom. */
function formatTargetDate(iso: string): string {
  const d = new Date(iso + "T00:00:00");
  if (Number.isNaN(d.getTime())) return iso;
  return formatDayMonth(d);
}

/** The smallest Circle whose size its row says (Soc16): a Circle of one
 *  is the person alone, and "1 member" only says the room is empty. */
const CIRCLE_SIZE_MIN_VISIBLE = 2;

/** A Circle row's line under its name: "4 members · until 12 Sep", the
 *  size only from a pair, the date when it has one, or nothing. Ended
 *  circles read "ended" rather than "until". */
function circleMeta(
  memberCount: number,
  targetDate: string | null | undefined,
  active = true
): ReactNode {
  const size =
    memberCount >= CIRCLE_SIZE_MIN_VISIBLE ? <>{memberCount} members</> : null;
  const until = targetDate ? formatTargetDate(targetDate) : null;
  const preposition = active ? "until" : "ended";
  const lead = active ? "Until" : "Ended";
  if (size && until)
    return (
      <>
        {size}
        {"\u00A0· "}
        {preposition} {until}
      </>
    );
  if (size) return size;
  if (until)
    return (
      <>
        {lead} {until}
      </>
    );
  return null;
}

/** Today's local calendar day as YYYY-MM-DD — the same string basis the
 *  targetDate is stored in, so the comparison is a plain string compare
 *  with no timezone drift. */
function localTodayKey(): string {
  return localDateString(new Date());
}

/** Tomorrow (local) as YYYY-MM-DD — the `min` for the extend date input
 *  so the picker can't offer a date the server would reject as not in
 *  the future. */
function localTomorrowKey(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return localDateString(d);
}

/** CIRCLE-TARGET-LIFECYCLE — the owner of a still-active Circle whose
 *  target date has arrived (or passed) gets the continue/wrap prompt.
 *  Detection is purely client-side from the targetDate already loaded;
 *  only the resolution needs the server. */
function isTargetReached(
  space: { ownerId: string; active: boolean; targetDate: string | null },
  viewerUid: string
): boolean {
  return (
    space.ownerId === viewerUid &&
    space.active &&
    space.targetDate !== null &&
    space.targetDate <= localTodayKey()
  );
}

/* PROGRAM-CIRCLE-01 (slice 4a) — the "Train together" hand-off. The
   Programme surfaces (TrainingBlockCard, RaceCockpitCard) deep-link to
   `/social?circleCreate=<type>&circleTitle=<title>&circleDate=<YYYY-MM-DD>`.
   Privacy fence (hard rule): ONLY a GoalSpaceType, a title string and a
   target date may travel — never exercises, loads, routes, GPS, weight,
   calories, macros, photos, or plan internals.

   circleCreate is validated against the types the create sheet can
   actually RENDER: the three lock-pinned LAUNCH_TEMPLATES plus the
   selector-only "hybrid" (its option renders whenever template ===
   "hybrid"). body_composition stays schema-only (GsPb1: private-first
   until a dedicated privacy review), so a URL can't prefill it. */
const CREATABLE_TEMPLATE_TYPES: ReadonlySet<GoalSpaceType> =
  new Set<GoalSpaceType>([
    ...LAUNCH_TEMPLATES.map((t) => t.type),
    HYBRID_TEMPLATE.type,
  ]);

interface TrainTogetherPrefill {
  type: GoalSpaceType;
  title: string;
  targetDate: string | null;
}

/** The Train-together prefill a URL carries, or null when there is none —
 *  including an invalid circleCreate, which ignores the whole hand-off. */
function parseTrainTogetherParams(
  params: URLSearchParams
): TrainTogetherPrefill | null {
  const rawType = params.get("circleCreate");
  if (rawType === null) return null;
  if (!CREATABLE_TEMPLATE_TYPES.has(rawType as GoalSpaceType)) return null;
  const rawTitle = params.get("circleTitle");
  const rawDate = params.get("circleDate");
  return {
    type: rawType as GoalSpaceType,
    // Cap to the create input's maxLength.
    title: (rawTitle ?? "").slice(0, 60),
    // Malformed date → dropped, the rest of the prefill survives.
    targetDate:
      rawDate !== null && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null,
  };
}

/** The Circle state CommunityView reads: which card holds the filled button. */
export type CirclesSectionState = "loading" | "none" | "solo" | "live";

export default function CirclesSection({
  uid,
  blockedUsers,
  distanceUnit,
  onStateChange,
  refreshRef,
}: {
  uid: string;
  /** Bidirectional block set so Circle members, timeline, and meet-ups
   *  hide blocked co-members. Optional so isolated mounts stay decoupled
   *  from AuthProvider. */
  blockedUsers?: ReadonlySet<string>;
  /** Reader's preferred distance unit for Circle meet-up placeholders. */
  distanceUnit?: DistanceUnit;
  /** Reports whether the user has a LIVE (multi-member) circle, a solo
   *  1-member circle, or none. With none, this section's start-or-join
   *  card carries the page's one filled button, so the weekly challenge's
   *  steps down. A failed load reports "live": the retry card has no
   *  filled button of its own. */
  onStateChange?: (state: CirclesSectionState) => void;
  /** SOC-P1d: CommunityView's pull-to-refresh awaits this section's real
   *  reload (published effect-time, same latest-ref pattern as the feed).
   *  Optional so other mounts don't need to care. */
  refreshRef?: MutableRefObject<(() => Promise<void>) | null>;
}) {
  useLoadAhead(SHEETS_AHEAD);
  const {
    loading: circlesLoading,
    circles,
    loadFailed,
    reload,
    createCircle,
    renewInviteCode,
    renameCircle,
    joinCircle,
    leaveCircle,
    removeMember,
    loadDetail,
    publishEvent,
    setWeeklyFocus,
    backCheckIn,
    resolveTarget,
    planMeetup,
    setMeetupGoing,
    cancelMeetup,
  } = useGoalSpaces(uid);
  /* Circle names go through the word filter (circleTitle), so a list with
     Circles in it waits for it as it waits for the Circles: no name is
     drawn unseen. A list with none has no name to draw, so the empty card
     shows as soon as the list lands. */
  const wordFilter = useWordFilter();
  const loading = circlesLoading || (circles.length > 0 && !wordFilter);
  /* The card's height, kept for the account: the start-or-join card or
     the list, whichever was drawn. Its placeholder is that tall the next
     time (`CirclesCardHeld`). The line for a list that could not be read
     is not measured: the place held is the card's. */
  const { measure: measureCard, height: lastCardHeight } = useRememberedHeight(
    CIRCLES_CARD_HEIGHT,
    { keepFor: uid }
  );

  /* A restricted account can read its Circles and leave them, but not
     start, join, check in, back a check-in or share (S4e). The section
     says so once, at the top; each of those taps says why. */
  const { isRestricted } = useRestrictedStatus(uid);
  const refused = (): boolean => {
    if (!isRestricted) return false;
    haptic("error");
    showRestrictedToast();
    return true;
  };

  /* Report the state upward (effect-time, latest values). */
  useEffect(() => {
    if (!onStateChange) return;
    if (loading) onStateChange("loading");
    else if (loadFailed) onStateChange("live");
    else if (circles.length === 0) onStateChange("none");
    else if (circles.some((c) => c.space.memberCount >= 2))
      onStateChange("live");
    else onStateChange("solo");
  }, [onStateChange, loading, loadFailed, circles]);

  /* SOC-P1d: publish the real reload for the shell's pull-to-refresh
     (effect-time sync — latest-ref pattern). reload carries its own
     generation guard (CIRCLE-INDEX-TRUST-01), so an overlapping pull
     can't overwrite newer state. */
  useEffect(() => {
    if (!refreshRef) return;
    refreshRef.current = reload;
  }, [refreshRef, reload]);

  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [showCreate, setShowCreate] = useState(false);
  /* The goal chooser behind "Start a circle" when there is no circle. */
  const [chooserOpen, setChooserOpen] = useState(false);
  const [showJoin, setShowJoin] = useState(false);
  const [detailOf, setDetailOf] = useState<CircleSummary | null>(null);
  /* Ended Circles fold under one row at the foot of the list (Soc16). */
  const [showEnded, setShowEnded] = useState(false);
  /* When the detail sheet was opened (or its code last replaced): the
     moment its invite code's expiry is read against. */
  const [detailSeenAt, setDetailSeenAt] = useState(0);
  const [members, setMembers] = useState<GoalSpaceMember[] | null>(null);
  /** The open Circle could not be read: the sheet says so and offers to try
   *  again, and nothing that needs its members. */
  const [detailFailed, setDetailFailed] = useState(false);
  const [events, setEvents] = useState<GoalSpaceEvent[]>([]);
  /* Run26 call 4: the open Circle's meet-ups, the plan sheet, and which
     meet-up an answer or a call-off is in flight for. */
  const [meetups, setMeetups] = useState<CircleMeetup[]>([]);
  const [meetupSheetOpen, setMeetupSheetOpen] = useState(false);
  /* The plan sheet mounts the first time it is asked for, and stays, so it
     can animate closed. */
  const [meetupSheetMounted, setMeetupSheetMounted] = useState(false);
  const [meetupBusy, setMeetupBusy] = useState(false);
  const [meetupBusyId, setMeetupBusyId] = useState<string | null>(null);
  /* Run27 call 11: the owner's new name for the open Circle, while the
     field is open (null when it is not), and whether it is being saved. */
  const [renameDraft, setRenameDraft] = useState<string | null>(null);
  /** The owner's Leave, opened in place: who will look after the circle,
   *  then Leave circle to confirm. */
  const [confirmingLeave, setConfirmingLeave] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [template, setTemplate] = useState<GoalSpaceType>("strength_block");
  // When the create sheet is opened with a goal already chosen (cold-start
  // tap or a race-plan hand-off), the full goal picker is redundant — the
  // user just picked. Collapse it to a compact "chosen goal + Change" header
  // and go straight to naming. False for the manual "Start a circle" button,
  // where the user still needs to pick.
  const [goalPrechosen, setGoalPrechosen] = useState(false);
  const [title, setTitle] = useState("");
  /* PROGRAM-CIRCLE-01 — a hand-off target date shown in the create
     sheet ("Runs until …") and passed to createCircle. Only ever set
     by the Train-together prefill; cleared when the sheet closes. */
  const [pendingTargetDate, setPendingTargetDate] = useState<string | null>(
    null
  );
  /* Consumed-once URL prefill, stashed until circles finish loading —
     the compatible-vs-create decision needs the real list. Seeded from
     the URL the section mounts with; a later arrival is read below. */
  const [handoffPrefill, setHandoffPrefill] =
    useState<TrainTogetherPrefill | null>(() =>
      parseTrainTogetherParams(searchParams)
    );
  /* "You already have a matching circle" chooser. Carries the prefill
     so "Start a new circle" can still reach the prefilled sheet. */
  const [trainTogether, setTrainTogether] = useState<{
    existing: CircleSummary;
    prefill: TrainTogetherPrefill;
  } | null>(null);
  const [joinInput, setJoinInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [focusSheetOpen, setFocusSheetOpen] = useState(false);
  /* SOCIAL-HOME-01 — the ONE CircleWeeklyFocusSheet instance serves two
     opening surfaces; this records which one opened it so the sheet's
     circleType/currentFocus/hasCheckedIn come from the right state. */
  const [focusSource, setFocusSource] = useState<"featured" | "detail">(
    "detail"
  );
  const [focusBusy, setFocusBusy] = useState(false);
  const [publishBusy, setPublishBusy] = useState(false);
  const publishBusyRef = useRef(false);
  /* CIRCLE-TARGET-LIFECYCLE — the reached-target prompt on the featured
     hero. `extendOpen` reveals the date input; `newTargetDate` holds it;
     `targetBusy` guards the in-flight callable (continue OR wrap). */
  const [extendForId, setExtendForId] = useState<string | null>(null);
  const [newTargetDate, setNewTargetDate] = useState("");
  const [targetBusy, setTargetBusy] = useState(false);

  const handleContinueTarget = useCallback(
    async (spaceId: string) => {
      if (!newTargetDate || targetBusy) return;
      setTargetBusy(true);
      const ok = await resolveTarget(spaceId, "continue", newTargetDate);
      setTargetBusy(false);
      if (ok) {
        haptic("light");
        toast.success("Target extended. Keep it going.");
        setExtendForId(null);
        setNewTargetDate("");
      } else {
        toast.error("Couldn’t update the target. Try again.");
      }
    },
    [newTargetDate, targetBusy, resolveTarget]
  );

  const handleWrapTarget = useCallback(
    async (spaceId: string) => {
      if (targetBusy) return;
      setTargetBusy(true);
      const ok = await resolveTarget(spaceId, "wrap");
      setTargetBusy(false);
      if (ok) {
        haptic("light");
        toast.success("Circle wrapped.");
      } else {
        toast.error("Couldn’t wrap the circle. Try again.");
      }
    },
    [targetBusy, resolveTarget]
  );

  /* The featured circle: the first active one with someone else in it,
     else the first active one, else the first. It is the first row, so a
     live Circle leads the page. Only THIS circle gets an eager detail
     read; the remaining circles stay summary rows (no extra reads). */
  const featured =
    circles.find((c) => c.space.active && c.space.memberCount >= 2) ??
    circles.find((c) => c.space.active) ??
    circles[0] ??
    null;
  const featuredId = featured?.space.id ?? null;
  const rows = featured
    ? [featured, ...circles.filter((c) => c !== featured)]
    : circles;
  const liveRows = rows.filter((c) => c.space.active);
  const endedRows = rows.filter((c) => !c.space.active);
  const listRows = showEnded ? [...liveRows, ...endedRows] : liveRows;
  /* Deliberately separate from the detail-sheet's members/events state —
     the sheet keeps its own load flow when opened. One-shot reads only;
     loadDetail never opens a listener. Stamped with the viewer and the
     circle it was read for, so a different featured circle (or account)
     reads as not loaded yet from its first render — never with the
     previous circle's members and focus. */
  const featuredKey = featuredId ? `${uid}:${featuredId}` : null;
  const [featuredRead, setFeaturedRead] = useState<{
    key: string;
    /** Null when it could not be read: the row is then its summary. */
    detail: CircleDetail | null;
    /** When it landed: the moment its meet-ups are read as over or not. */
    at: number;
  } | null>(null);
  const featuredSettled =
    featuredRead !== null && featuredRead.key === featuredKey;
  const featuredDetail = featuredSettled ? featuredRead.detail : null;
  useEffect(() => {
    if (!featuredKey || !featuredId) return;
    let cancelled = false;
    void loadDetail(featuredId).then((detail) => {
      if (!cancelled)
        setFeaturedRead({
          key: featuredKey,
          // Taken out of it: the list has been read again without it.
          detail: detail === "left" ? null : detail,
          at: Date.now(),
        });
    });
    return () => {
      cancelled = true;
    };
  }, [featuredKey, featuredId, loadDetail]);

  /* PROGRAM-CIRCLE-01 — consume the Train-together params ONCE on
     arrival. A hand-off that arrives while the section is mounted is read
     during render, once per query string (React's "adjust state during
     render" idiom), so the prefill is stashed in the render that first
     sees the URL. Acting waits for the circle list below. */
  const query = searchParams.toString();
  const [queryRead, setQueryRead] = useState(query);
  if (queryRead !== query) {
    setQueryRead(query);
    const prefill = parseTrainTogetherParams(searchParams);
    if (prefill) setHandoffPrefill(prefill);
  }
  /* Stripping them is a navigation, so it stays an effect: straight away
     ({replace:true}, same idiom as Social.tsx's ?tab=find effect),
     and for an invalid type too — that hand-off is ignored whole. */
  useEffect(() => {
    if (searchParams.get("circleCreate") === null) return;
    setSearchParams(
      (params) => {
        const updated = new URLSearchParams(params);
        updated.delete("circleCreate");
        updated.delete("circleTitle");
        updated.delete("circleDate");
        return updated;
      },
      { replace: true }
    );
  }, [searchParams, setSearchParams]);

  /* Setter-only (all stable): called while rendering by the hand-off
     below, and by the chooser's "Start a new circle". */
  const openPrefilledCreate = useCallback((prefill: TrainTogetherPrefill) => {
    setTemplate(prefill.type);
    setTitle(prefill.title);
    setPendingTargetDate(prefill.targetDate);
    setGoalPrechosen(true); // goal (+ name) came from the hand-off
    setShowCreate(true);
  }, []);

  /* Act once the list has settled: a COMPATIBLE circle (same type,
     active) → chooser; otherwise (including a failed list read) →
     the prefilled create sheet. Decided while rendering, like the read
     above, so the sheet opens in the commit the list settles in;
     clearing the stash in the same pass is what makes it act once. */
  if (handoffPrefill && !loading) {
    setHandoffPrefill(null);
    const compatible = loadFailed
      ? null
      : (circles.find(
          (c) => c.space.active && c.space.type === handoffPrefill.type
        ) ?? null);
    if (compatible) {
      setTrainTogether({ existing: compatible, prefill: handoffPrefill });
    } else {
      openPrefilledCreate(handoffPrefill);
    }
  }

  const isBlockedOther = (otherUid: string) =>
    otherUid !== uid && !!blockedUsers?.has(otherUid);

  // SOCIAL-FOCUS-01 — this LOCAL week's state, derived from the loaded
  // events (one-shot reads; deliberately no listeners). Departed
  // members' events survive leaving (only account deletion sweeps
  // them), so the pulse count and the backable rows filter to CURRENT
  // members — otherwise "3 of 2 focusing" and permanently-erroring
  // Back buttons appear after a mid-week departure.
  const thisWeek = localWeekKey();
  const visibleMembers =
    members === null ? null : members.filter((m) => !isBlockedOther(m.uid));
  const visibleEvents = events.filter((e) => !isBlockedOther(e.uid));
  const memberUids = new Set((visibleMembers ?? []).map((m) => m.uid));
  const myCheckIn =
    events.find(
      (e) =>
        e.kind === "weekly_check_in" && e.uid === uid && e.weekKey === thisWeek
    ) ?? null;
  const focusSetCount = countWeeklyFocusSet(
    visibleEvents,
    thisWeek,
    memberUids
  );

  /* Featured-card equivalents of the sheet derivations above, from the
     eager featuredDetail (member-filtered for the same mid-week-
     departure reason). */
  const featuredVisibleMembers = (featuredDetail?.members ?? []).filter(
    (m) => !isBlockedOther(m.uid)
  );
  const featuredMemberUids = new Set(featuredVisibleMembers.map((m) => m.uid));
  const featuredMyCheckIn =
    featuredDetail?.events.find(
      (e) =>
        e.kind === "weekly_check_in" && e.uid === uid && e.weekKey === thisWeek
    ) ?? null;
  const featuredFocusCount = featuredDetail
    ? countWeeklyFocusSet(
        featuredDetail.events.filter((e) => !isBlockedOther(e.uid)),
        thisWeek,
        featuredMemberUids
      )
    : 0;

  const detailSpaceIdRef = useRef<string | null>(null);
  useEffect(() => {
    detailSpaceIdRef.current = detailOf?.space.id ?? null;
  }, [detailOf?.space.id]);

  const detailGenRef = useRef(0);
  /** Opens a Circle's sheet and reads it. False when it could not be read,
   *  or another opened meanwhile. */
  const openDetail = async (c: CircleSummary): Promise<boolean> => {
    haptic("light");
    const gen = ++detailGenRef.current;
    setDetailOf(c);
    setDetailSeenAt(Date.now());
    setMembers(null);
    setDetailFailed(false);
    setRenameDraft(null);
    setConfirmingLeave(false);
    const detail = await loadDetail(c.space.id);
    if (gen !== detailGenRef.current) return false;
    if (detail === "left") {
      // Its owner took them out since the list was read, and the list no
      // longer has it.
      setDetailOf(null);
      toast.error("You’re no longer in this circle.");
      return false;
    }
    if (!detail) {
      setDetailFailed(true);
      return false;
    }
    setMembers(detail.members);
    setEvents(detail.events);
    setMeetups(detail.meetups);
    // The row's own read may have failed: it draws from this one then.
    if (featuredKey && c.space.id === featuredId)
      setFeaturedRead({ key: featuredKey, detail, at: Date.now() });
    return true;
  };

  /* Meet-ups change in two copies, as check-ins do: the open sheet's and
     the featured row's, so the row's next meet-up and the sheet agree. */
  const patchMeetups = (
    spaceId: string,
    patch: (prev: CircleMeetup[]) => CircleMeetup[]
  ) => {
    if (detailOf?.space.id === spaceId) setMeetups(patch);
    if (spaceId === featuredId) {
      setFeaturedRead((prev) =>
        prev?.detail && prev.key === featuredKey
          ? {
              ...prev,
              detail: { ...prev.detail, meetups: patch(prev.detail.meetups) },
            }
          : prev
      );
    }
  };

  const submitMeetup = async (plan: MeetupPlan): Promise<boolean> => {
    if (!detailOf || refused()) return false;
    const filter = wordFilter ?? (await loadWordFilter().catch(() => null));
    if (!filter) {
      toast.error("Couldn’t plan it. Try again.");
      return false;
    }
    if (meetupTypedWords(plan).some((text) => filter.containsProfanity(text))) {
      toast.error(MEETUP_OBJECTIONABLE_MESSAGE);
      return false;
    }
    const spaceId = detailOf.space.id;
    setMeetupBusy(true);
    const res = await planMeetup(spaceId, plan);
    setMeetupBusy(false);
    if (!res.ok) {
      toast.error(res.reason);
      return false;
    }
    const planned: CircleMeetup = {
      id: res.meetupId,
      organiserUid: uid,
      ...plan,
      going: [uid],
      createdAt: Date.now(),
    };
    patchMeetups(spaceId, (prev) =>
      [...prev.filter((m) => m.id !== planned.id), planned].sort(
        (a, b) => a.startsAt - b.startsAt
      )
    );
    setMeetupSheetOpen(false);
    toast.success("Meet-up planned.");
    return true;
  };

  const answerMeetup = async (m: CircleMeetup, going: boolean) => {
    if (!detailOf) return;
    // Saying you're in reaches the others; saying you can't stays open.
    if (going && refused()) return;
    haptic("light");
    const spaceId = detailOf.space.id;
    setMeetupBusyId(m.id);
    const res = await setMeetupGoing(spaceId, m.id, going);
    setMeetupBusyId(null);
    if (!res.ok) {
      toast.error(res.reason);
      return;
    }
    patchMeetups(spaceId, (prev) =>
      prev.map((x) => (x.id === m.id ? { ...x, going: res.going } : x))
    );
  };

  const callOffMeetup = async (m: CircleMeetup) => {
    if (!detailOf) return;
    const spaceId = detailOf.space.id;
    setMeetupBusyId(m.id);
    const ok = await cancelMeetup(spaceId, m.id);
    setMeetupBusyId(null);
    if (!ok) {
      toast.error("Couldn’t call it off. Try again.");
      return;
    }
    patchMeetups(spaceId, (prev) => prev.filter((x) => x.id !== m.id));
    toast.success("Called off.");
  };

  /* Run27 call 11: the owner renames the open Circle. The name meets the
     word filter here, and the server's after it, with the sentence a
     display name gets; the list reloads with it, and the open sheet takes
     it at once. */
  const saveRename = async () => {
    if (!detailOf || renameDraft === null || refused()) return;
    const trimmed = renameDraft.trim();
    if (!trimmed) {
      toast.error("Give the circle a name.");
      return;
    }
    const filter = wordFilter ?? (await loadWordFilter().catch(() => null));
    if (!filter) {
      toast.error("Couldn’t rename it. Try again.");
      return;
    }
    if (filter.containsProfanity(trimmed)) {
      toast.error(OBJECTIONABLE_NAME_MESSAGE);
      return;
    }
    const spaceId = detailOf.space.id;
    setRenaming(true);
    const res = await renameCircle(spaceId, trimmed);
    setRenaming(false);
    if (!res.ok) {
      toast.error(res.reason);
      return;
    }
    setDetailOf((d) =>
      d && d.space.id === spaceId
        ? { ...d, space: { ...d.space, title: res.title } }
        : d
    );
    setRenameDraft(null);
    toast.success("Circle renamed.");
  };

  const leave = async (spaceId: string) => {
    setLeaving(true);
    const ok = await leaveCircle(spaceId);
    setLeaving(false);
    if (ok) {
      setConfirmingLeave(false);
      setDetailOf(null);
      toast.success("You left the circle.");
    } else toast.error("Couldn’t leave. Try again.");
  };
  const leaveLines =
    confirmingLeave && uid && members ? ownerLeaveLines(members, uid) : null;

  /* The owner takes someone out of the open Circle: out of both copies of
     its members, with the new invite code and count carried into the open
     sheet, as a renewed code is. */
  const removeFromCircle = async (m: GoalSpaceMember): Promise<boolean> => {
    if (!detailOf) return false;
    const spaceId = detailOf.space.id;
    const res = await removeMember(spaceId, m.uid);
    if (!res.ok) {
      toast.error("Couldn’t remove them. Try again.");
      return false;
    }
    const without = (list: GoalSpaceMember[]) =>
      list.filter((x) => x.uid !== m.uid);
    if (detailSpaceIdRef.current === spaceId) {
      setMembers((prev) => prev && without(prev));
      // The old code has stopped working, so it is not offered again even
      // when the new one could not be read.
      setDetailOf(
        res.circle ?? {
          space: {
            ...detailOf.space,
            memberCount: detailOf.space.memberCount - 1,
          },
          inviteCode: null,
          inviteCodeExpiresAt: null,
        }
      );
      setDetailSeenAt(Date.now());
    }
    setFeaturedRead((prev) =>
      prev?.detail && prev.key === `${uid}:${spaceId}`
        ? {
            ...prev,
            detail: { ...prev.detail, members: without(prev.detail.members) },
          }
        : prev
    );
    toast.success(`Removed ${m.displayName}.`);
    return true;
  };

  /* A row's check-in: the weekly focus sheet, for the Circle it is on.
     The featured Circle's own check-in is already read; any other opens
     its sheet first, which reads it, and the focus sheet over that. So
     does the featured one when it could not be read: the focus sheet has
     to know whether this week's is already set. */
  const checkIn = async (c: CircleSummary) => {
    haptic("light");
    if (c.space.id === featuredId && !(featuredSettled && !featuredDetail)) {
      setFocusSource("featured");
      setFocusSheetOpen(true);
      return;
    }
    if (!(await openDetail(c))) return;
    setFocusSource("detail");
    setFocusSheetOpen(true);
  };

  /* CIRCLE-INVITE-ACTIVATION-01 — the moment a circle exists, the ONE
     thing that makes it useful is another member. Creation hands off
     straight into sharing the invite; a still-solo circle leads with
     the same action from its featured card. */
  const [inviteHandoff, setInviteHandoff] = useState<{
    title: string;
    spaceId: string;
    inviteCode: string;
    inviteCodeExpiresAt: number;
    /** When the sheet was opened: the moment the expiry is read against. */
    seenAt: number;
  } | null>(null);

  /* The owner's new code, at any time: the old one stops working at once.
     Carried into whichever sheet is showing this Circle's code. */
  const [renewing, setRenewing] = useState(false);
  const renewCode = async (spaceId: string) => {
    if (refused()) return;
    setRenewing(true);
    const invite = await renewInviteCode(spaceId);
    setRenewing(false);
    if (!invite) {
      toast.error("Couldn’t make a new code. Try again.");
      return;
    }
    const seenAt = Date.now();
    setDetailOf((d) => (d && d.space.id === spaceId ? { ...d, ...invite } : d));
    setDetailSeenAt(seenAt);
    setInviteHandoff((h) =>
      h && h.spaceId === spaceId ? { ...h, ...invite, seenAt } : h
    );
    toast.success("New invite code. The old one no longer works.");
  };
  const detailCodeExpiresAt = detailOf?.inviteCodeExpiresAt ?? 0;
  const detailCodeExpired = isInviteCodeExpired(
    detailCodeExpiresAt,
    detailSeenAt
  );
  const handoffCodeExpired =
    inviteHandoff !== null &&
    isInviteCodeExpired(
      inviteHandoff.inviteCodeExpiresAt,
      inviteHandoff.seenAt
    );

  const shareInvite = async (h: {
    title: string;
    spaceId: string;
    inviteCode: string;
  }) => {
    const code = inviteString(h.spaceId, h.inviteCode);
    const text = `Join my Tropos circle "${h.title}". Invite code: ${code}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: "Join my circle on Tropos",
          text,
          url: appInviteUrl(),
        });
        trackSocialEvent("circle_invite_sent", { inviteMethod: "share" });
      } catch {
        /* user cancelled */
      }
    } else {
      try {
        await navigator.clipboard.writeText(`${text} ${appInviteUrl()}`);
        toast.success("Invite copied.");
        trackSocialEvent("circle_invite_sent", { inviteMethod: "copy" });
      } catch {
        toast.error("Couldn’t copy. Long-press the code to select it.");
      }
    }
  };

  /* Opens the invite hand-off (Share invite, Copy code) for one of the
     owner's circles, from its card or from its sheet. */
  const openInvite = (c: CircleSummary) => {
    if (!c.inviteCode) return;
    haptic("light");
    setDetailOf(null);
    setInviteHandoff({
      title: circleTitle(c.space, wordFilter),
      spaceId: c.space.id,
      inviteCode: c.inviteCode,
      inviteCodeExpiresAt: c.inviteCodeExpiresAt ?? 0,
      seenAt: Date.now(),
    });
  };

  const copyInviteCode = async (h: { spaceId: string; inviteCode: string }) => {
    try {
      await navigator.clipboard.writeText(
        inviteString(h.spaceId, h.inviteCode)
      );
      toast.success("Invite code copied.");
      trackSocialEvent("circle_invite_sent", { inviteMethod: "copy" });
    } catch {
      toast.error("Couldn’t copy. Long-press the code to select it.");
    }
  };

  const create = async () => {
    if (refused()) return;
    const trimmed = title.trim();
    // Everyone invited reads the name, so it meets the word filter a
    // display name does; the server refuses it with the same sentence.
    const filter = wordFilter ?? (await loadWordFilter().catch(() => null));
    if (!filter) {
      toast.error("Couldn’t start the circle. Try again.");
      return;
    }
    if (filter.containsProfanity(trimmed)) {
      toast.error(OBJECTIONABLE_NAME_MESSAGE);
      return;
    }
    setBusy(true);
    const res = await createCircle({
      type: template,
      title: trimmed,
      // PROGRAM-CIRCLE-01 — the Train-together prefill's finish line.
      ...(pendingTargetDate ? { targetDate: pendingTargetDate } : {}),
    });
    setBusy(false);
    if (res) {
      setShowCreate(false);
      setTitle("");
      setPendingTargetDate(null);
      trackSocialEvent("circle_created", { circleType: template });
      // Straight into the invite hand-off — a circle of one isn't done.
      setInviteHandoff({ title: trimmed, ...res, seenAt: Date.now() });
    } else {
      toast.error("Couldn’t start the circle. Check the title and try again.");
    }
  };

  const join = async () => {
    if (refused()) return;
    const raw = joinInput.trim();
    if (!raw) {
      toast.error("Enter your invite code.");
      return;
    }
    setBusy(true);
    // Format-agnostic: the server resolves a short code or a legacy
    // spaceId.token string, so pass the raw input straight through.
    const outcome = await joinCircle(raw);
    setBusy(false);
    if (outcome.ok) {
      setShowJoin(false);
      setJoinInput("");
      toast.success("You’re in.");
      trackSocialEvent("circle_joined");
    } else {
      // The server distinguishes a full circle, a closed one, a wrong code
      // and a tripped limiter; `describeJoinRejection` turns each into a
      // sentence. The line this replaced named two of those causes and
      // guessed between them, which was wrong outright for the other two.
      toast.error(outcome.reason);
    }
  };

  const publish = async (kind: "milestone" | "needs_support") => {
    if (!detailOf || publishBusyRef.current || refused()) return;
    const spaceId = detailOf.space.id;
    const gen = detailGenRef.current;
    publishBusyRef.current = true;
    setPublishBusy(true);
    haptic("light");
    try {
      const ok = await publishEvent(spaceId, kind);
      if (ok) {
        const detail = await loadDetail(spaceId);
        if (
          gen === detailGenRef.current &&
          detailSpaceIdRef.current === spaceId &&
          detail &&
          detail !== "left"
        ) {
          setEvents(detail.events);
        }
        toast.success("Shared with your circle.");
      } else {
        toast.error("Couldn’t share. Try again.");
      }
    } finally {
      publishBusyRef.current = false;
      setPublishBusy(false);
    }
  };

  // Mutations patch the events state LOCALLY from the callable's
  // result instead of refetching the whole detail: the callable told
  // us exactly what changed, and a refetch costs a full members+events
  // round trip.
  //
  // SOCIAL-HOME-01: the submit targets whichever surface opened the
  // sheet (featured card or detail sheet) and refreshes BOTH copies of
  // that circle's events — the featured read whenever the submitted
  // circle IS the featured one, and the detail-sheet state
  // whenever that surface is open on it — so the card label/pulse and
  // the sheet timeline can never disagree.
  const submitFocus = async (focus: WeeklyFocus | null) => {
    const target = focusSource === "featured" ? featured : detailOf;
    if (!target || refused()) return;
    const spaceId = target.space.id;
    setFocusBusy(true);
    const res = await setWeeklyFocus(spaceId, focus);
    setFocusBusy(false);
    if (!res) {
      toast.error("Couldn’t update your focus. Try again.");
      return;
    }
    setFocusSheetOpen(false);
    if (res.duplicate) {
      toast.success("Already set for this week.");
      return; // nothing changed server-side
    }
    const patch = (prev: GoalSpaceEvent[]): GoalSpaceEvent[] => {
      const existing = prev.find((e) => e.id === res.eventId);
      if (existing) {
        return prev.map((e) =>
          e.id === res.eventId ? { ...e, weeklyFocus: focus } : e
        );
      }
      const created: GoalSpaceEvent = {
        id: res.eventId,
        uid,
        kind: "weekly_check_in",
        text: null,
        weekKey: thisWeek,
        weeklyFocus: focus,
        supporterIds: [],
        createdAt: Date.now(),
      };
      return [created, ...prev];
    };
    if (spaceId === featuredId) {
      setFeaturedRead((prev) =>
        prev?.detail && prev.key === featuredKey
          ? {
              ...prev,
              detail: { ...prev.detail, events: patch(prev.detail.events) },
            }
          : prev
      );
    }
    if (detailOf?.space.id === spaceId) {
      setEvents(patch);
    }
    if (res.updated) toast.success("Focus updated.");
    else toast.success("Shared with your circle.");
  };

  const cheer = async (eventId: string) => {
    if (!detailOf || refused()) return null;
    const spaceId = detailOf.space.id;
    haptic("light");
    const res = await backCheckIn(spaceId, eventId);
    if (!res?.ok) return false;
    // A member can post a focus in multiple circles with the same event id.
    if (detailSpaceIdRef.current === spaceId) {
      setEvents((prev) =>
        prev.map((e) =>
          e.id === eventId && !e.supporterIds.includes(uid)
            ? { ...e, supporterIds: [...e.supporterIds, uid] }
            : e
        )
      );
    }
    return true;
  };

  return (
    <div className="space-y-3">
      {isRestricted && <RestrictedNotice />}

      {/* The card's shape while the list loads, not a bare block: on a
          phone the list lands seconds after the heading, and a grey box
          with nothing in it reads as broken. As tall as the card was the
          last time, so the list landing moves nothing under it. */}
      {loading && <CirclesCardHeld uid={uid} />}

      {/* SOCIAL-HOME-01 — a failed list read is NOT an empty list: the
          retry block replaces the list/empty state so a network blip
          never funnels an existing member into the cold-start selector. */}
      {!loading && loadFailed && (
        <div className="p-3 rounded-xl bg-card flex items-center justify-between gap-3 surface-flat">
          <p className="text-sm text-muted-foreground">
            Couldn’t load your circles.
          </p>
          <Button
            variant="secondary"
            size="sm"
            className="shrink-0"
            onClick={() => void reload()}
          >
            Retry
          </Button>
        </div>
      )}

      {/* With no circle yet: one short card (the Social pass). The goal
          choices (SOCIAL-HOME-01's cold-start selector) open from Start
          a circle, in the sheet below, rather than filling the tab as a
          list before anyone has decided to start one. Genuinely-empty
          only (!loadFailed). "Join with code" sits beside Start so an
          invited user isn't funneled into creating. */}
      {!loading && !loadFailed && circles.length === 0 && (
        <div
          ref={measureCard}
          className="rounded-2xl bg-card p-4 space-y-3 surface-flat"
        >
          <div className="flex items-start gap-2.5">
            <Users
              className="mt-0.5 size-4 shrink-0 text-muted-foreground"
              aria-hidden
            />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground">
                Train with a few friends
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                A small, invite-only group around one goal. Numbers and photos
                stay private.
              </p>
            </div>
          </div>
          {/* Side by side while both labels fit on one line, stacked on
              a narrow card or at larger text, where each wrapped inside
              its pill. */}
          <div className="@container">
            <div className="flex gap-2 @max-[18em]:flex-col">
              <Button
                variant="secondary"
                className="flex-1"
                onClick={() => {
                  if (refused()) return;
                  haptic("light");
                  setChooserOpen(true);
                }}
              >
                Start a circle
              </Button>
              <Button
                variant="secondary"
                className="flex-1"
                onClick={() => {
                  if (refused()) return;
                  haptic("light");
                  setShowJoin(true);
                }}
              >
                Join with code
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* The Circles as compact rows, each with its one next step, and
          Start a circle and Join with code as one quiet line under them.
          The featured circle (the first active one) is the only one read
          in detail, for its focus count and whether the person has
          checked in this week; the rest stay summary rows. */}
      {!loading && !loadFailed && circles.length > 0 && (
        <div
          ref={measureCard}
          className={cardClasses({
            size: "compact",
            tone: "flat",
            padded: false,
            className: "overflow-hidden",
          })}
          /* The first Circle's line (its next meet-up, who is focusing)
             is read after the list. Until it is in, the card keeps the
             height it last had, so a line that adds to the row lands in
             room already there. */
          style={
            featuredId !== null && !featuredSettled && lastCardHeight !== null
              ? { minHeight: lastCardHeight }
              : undefined
          }
        >
          {listRows.length > 0 && (
            <ul aria-label="Your circles" className="divide-y divide-border/40">
              {listRows.map((c) => {
                const isFeatured = c.space.id === featuredId;
                const targetReached = isTargetReached(c.space, uid);
                const title = (
                  <>
                    {circleTitle(c.space, wordFilter)}
                    {!c.space.active && (
                      <span className="font-normal text-muted-foreground">
                        {" "}
                        · ended
                      </span>
                    )}
                  </>
                );
                /* Chosen-focus pulse, a count and never a ranking, in place
                 of the member count once anyone has set a focus. Not in a
                 Circle of one, where "1 of 1 focusing" says nothing. */
                const pulse =
                  isFeatured &&
                  featuredDetail &&
                  featuredVisibleMembers.length >= 2 &&
                  featuredFocusCount > 0;
                /* The featured Circle's next meet-up, when it has one,
                 is its line: the most useful thing to know about it this
                 week (Run26 call 4). */
                const nextMeetup =
                  isFeatured && featuredDetail
                    ? (upcomingMeetups(
                        featuredDetail.meetups,
                        featuredMemberUids,
                        featuredRead?.at ?? 0
                      )[0] ?? null)
                    : null;
                const meta = nextMeetup ? (
                  <>
                    {nextMeetup.title}
                    {"\u00A0· "}
                    {meetupWhen(nextMeetup.startsAt)}
                  </>
                ) : pulse ? (
                  <>
                    {featuredFocusCount} of {featuredVisibleMembers.length}{" "}
                    focusing this week
                  </>
                ) : (
                  circleMeta(
                    c.space.memberCount,
                    c.space.targetDate,
                    c.space.active
                  )
                );
                /* The one next step: a Circle of one that its owner can
                 invite to asks for someone to invite; any other active
                 Circle asks for this week's check-in. An ended Circle,
                 or one whose target date has passed, has none here. */
                const step =
                  !c.space.active || targetReached
                    ? null
                    : leadsWithInvite(c)
                      ? "invite"
                      : "check-in";
                return (
                  <CircleRow
                    key={c.space.id}
                    title={title}
                    meta={meta}
                    circle={c}
                    onOpen={openDetail}
                    actionLabel={
                      step === "invite"
                        ? "Invite someone"
                        : step === "check-in"
                          ? isFeatured && featuredMyCheckIn
                            ? "Change focus"
                            : "Check in"
                          : undefined
                    }
                    actionIcon={
                      step === "invite" ? (
                        <UserPlus className="size-4" aria-hidden />
                      ) : undefined
                    }
                    onAction={step === "invite" ? openInvite : checkIn}
                  >
                    {targetReached && (
                      /* CIRCLE-TARGET-LIFECYCLE: the deadline arrived. The
                       owner continues (a new future date) or wraps up;
                       a reached target is the most decision-worthy state
                       a Circle has, so it takes the step's place. */
                      <div className="space-y-2">
                        <p className="text-xs text-muted-foreground">
                          You’ve reached your target date. Keep training
                          together, or wrap this circle up.
                        </p>
                        {extendForId === c.space.id ? (
                          <div className="space-y-2">
                            {/* An empty date field draws as a blank bar on
                              the iPhone, and its intrinsic width runs past
                              the card: a visible label says what it is,
                              and the field takes the card's width. */}
                            <label className="block space-y-1">
                              <span className="text-xs font-semibold text-foreground">
                                New target date
                              </span>
                              <input
                                type="date"
                                value={newTargetDate}
                                min={localTomorrowKey()}
                                onChange={(e) =>
                                  setNewTargetDate(e.target.value)
                                }
                                className="ds-input block w-full min-w-0 max-w-full appearance-none text-sm"
                              />
                            </label>
                            <div className="flex gap-2">
                              <Button
                                variant="secondary"
                                className={cn(
                                  "flex-1",
                                  SECONDARY_ON_CARD_WHITE
                                )}
                                loading={targetBusy}
                                disabled={!newTargetDate}
                                onClick={() =>
                                  void handleContinueTarget(c.space.id)
                                }
                              >
                                Set new date
                              </Button>
                              <Button
                                variant="ghost"
                                onClick={() => {
                                  setExtendForId(null);
                                  setNewTargetDate("");
                                }}
                              >
                                Cancel
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex gap-2">
                            <Button
                              variant="secondary"
                              className={cn("flex-1", SECONDARY_ON_CARD_WHITE)}
                              disabled={targetBusy}
                              onClick={() => {
                                haptic("light");
                                setExtendForId(c.space.id);
                              }}
                            >
                              Continue
                            </Button>
                            <Button
                              variant="ghost"
                              className="flex-1"
                              loading={targetBusy}
                              onClick={() => void handleWrapTarget(c.space.id)}
                            >
                              Wrap up
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                  </CircleRow>
                );
              })}
            </ul>
          )}
          {endedRows.length > 0 && (
            <button
              type="button"
              aria-expanded={showEnded}
              onClick={() => setShowEnded((open) => !open)}
              className={cn(
                "flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-sm text-muted-foreground active:bg-muted/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary",
                listRows.length > 0 && "border-t border-border/40"
              )}
            >
              <span>
                {showEnded ? "Hide ended circles" : "Ended circles"}
                {!showEnded && (
                  <span className="font-mono tabular-nums">
                    {" "}
                    · {endedRows.length}
                  </span>
                )}
              </span>
              <ChevronDown
                className={cn(
                  "size-4 shrink-0 transition-transform",
                  showEnded && "rotate-180"
                )}
                aria-hidden
              />
            </button>
          )}
          <div className="flex flex-wrap items-center justify-center gap-x-1 border-t border-border/40 px-2">
            <Button
              variant="ghost"
              className="px-[12px] text-primary-strong"
              onClick={() => {
                if (refused()) return;
                haptic("light");
                setGoalPrechosen(false); // manual entry: the person still picks a goal
                setShowCreate(true);
              }}
            >
              Start a circle
            </Button>
            <span aria-hidden className="text-muted-foreground">
              ·
            </span>
            <Button
              variant="ghost"
              className="px-[12px] text-primary-strong"
              onClick={() => {
                if (refused()) return;
                haptic("light");
                setShowJoin(true);
              }}
            >
              Join with code
            </Button>
          </div>
        </div>
      )}

      {/* ── Goal chooser (SOCIAL-HOME-01's cold-start selector) ──
          Four options preselect a create-sheet template and hand off to
          it with the goal confirmed; "Private progress" routes to the
          private Momentum check-in page and never creates a circle. */}
      <BottomSheet
        open={chooserOpen}
        onOpenChange={setChooserOpen}
        title="What support would help?"
        description="Circles are small, invite-only groups around one shared goal. Numbers and photos stay private."
      >
        <div className="overflow-y-auto min-h-0 px-[16px] space-y-2 pb-2">
          {COLD_START_OPTIONS.map((t) => (
            <button
              key={t.type}
              type="button"
              onClick={() => {
                haptic("light");
                setChooserOpen(false);
                setTemplate(t.type);
                setGoalPrechosen(true); // goal chosen here — skip the re-pick
                setShowCreate(true);
              }}
              className={cn(
                "w-full min-h-[44px] p-3 rounded-xl text-left bg-card surface-flat dark:bg-muted dark:chip-edge",
                PRESS_BUTTON
              )}
            >
              <p className="text-sm font-semibold text-foreground">{t.label}</p>
              <p className="text-xs text-muted-foreground">{t.description}</p>
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              haptic("light");
              setChooserOpen(false);
              navigate("/review");
            }}
            className={cn(
              "w-full min-h-[44px] p-3 rounded-xl text-left bg-card surface-flat dark:bg-muted dark:chip-edge",
              PRESS_BUTTON
            )}
          >
            <p className="text-sm font-semibold text-foreground">
              Private progress
            </p>
            <p className="text-xs text-muted-foreground">
              Just for you, never shared.
            </p>
          </button>
        </div>
      </BottomSheet>

      {/* ── Create sheet ── */}
      <BottomSheet
        open={showCreate}
        onOpenChange={(open) => {
          setShowCreate(open);
          // The hand-off date belongs to ONE prefilled visit — a later
          // manual "Start a circle" must not inherit it.
          if (!open) {
            setPendingTargetDate(null);
            setGoalPrechosen(false);
          }
        }}
        title="Start a circle"
        description="Invite-only, 2–8 people. The circle sees check-ins and meet-ups, never your numbers, meals or photos."
      >
        <div className="overflow-y-auto min-h-0 px-[16px] space-y-3 pb-2">
          {goalPrechosen ? (
            /* Goal already chosen (cold-start / hand-off) — show it as a
               compact confirmed header instead of re-showing the full
               picker, and let the user name it straight away. "Change"
               reveals the full list without leaving the sheet. */
            (() => {
              const chosen = [...LAUNCH_TEMPLATES, HYBRID_TEMPLATE].find(
                (t) => t.type === template
              );
              return (
                <div className="flex items-start justify-between gap-2 p-3 rounded-xl border border-primary ring-1 ring-primary">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground">
                      {chosen?.label}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {chosen?.description}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      haptic("light");
                      setGoalPrechosen(false);
                    }}
                    className="shrink-0 min-h-[44px] flex items-center px-1 text-xs font-medium text-primary-strong"
                  >
                    Change
                  </button>
                </div>
              );
            })()
          ) : (
            <div
              className="space-y-2"
              role="group"
              aria-label="Circle template"
            >
              {/* SOCIAL-HOME-01: "hybrid" is only reachable via the
                  cold-start selector — append it to the RENDERED list
                  while selected so the choice stays visible and
                  re-selectable. LAUNCH_TEMPLATES itself is lock-pinned
                  to three entries and must not change. */}
              {(template === "hybrid"
                ? [...LAUNCH_TEMPLATES, HYBRID_TEMPLATE]
                : LAUNCH_TEMPLATES
              ).map((t) => {
                const selected = template === t.type;
                return (
                  <button
                    key={t.type}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      haptic("light");
                      setTemplate(t.type);
                    }}
                    className={cn(
                      "flex w-full min-h-[48px] items-center justify-between gap-3 p-3 rounded-xl text-left",
                      PRESS_BUTTON,
                      optionTile(selected, "sheet")
                    )}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground">
                        {t.label}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {t.description}
                      </p>
                    </div>
                    <OptionMark picked={selected} />
                  </button>
                );
              })}
            </div>
          )}
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={CIRCLE_NAME_MAX}
            placeholder={`Name it (${
              COLD_START_OPTIONS.find((t) => t.type === template)
                ?.namePlaceholder ?? "e.g. Autumn strength block"
            })`}
            aria-label="Circle name"
            className="ds-input text-sm"
          />
          {/* PROGRAM-CIRCLE-01 — the hand-off's finish line, saved as
              the circle's targetDate on create. */}
          {pendingTargetDate && (
            <p className="text-xs text-muted-foreground">
              Runs until {formatTargetDate(pendingTargetDate)}
            </p>
          )}
        </div>
        <div className="shrink-0 border-t border-border/40 bg-background px-[16px] py-3">
          <Button
            className="w-full"
            loading={busy}
            disabled={title.trim().length === 0}
            onClick={() => void create()}
          >
            Start circle
          </Button>
        </div>
      </BottomSheet>

      {/* ── Train-together chooser (PROGRAM-CIRCLE-01) — the hand-off
          found a compatible active circle; joining forces beats
          fragmenting into a duplicate. ── */}
      <BottomSheet
        open={trainTogether !== null}
        onOpenChange={(o) => {
          if (!o) setTrainTogether(null);
        }}
        title="Train together"
        description="You already have a matching circle."
      >
        {trainTogether && (
          <div className="px-[16px] space-y-2 pb-2">
            <Button
              className="w-full"
              onClick={() => {
                haptic("light");
                const existing = trainTogether.existing;
                setTrainTogether(null);
                void openDetail(existing);
              }}
            >
              Open {circleTitle(trainTogether.existing.space, wordFilter)}
            </Button>
            <Button
              variant="secondary"
              className="w-full"
              onClick={() => {
                haptic("light");
                const prefill = trainTogether.prefill;
                setTrainTogether(null);
                openPrefilledCreate(prefill);
              }}
            >
              Start a new circle
            </Button>
            <Button
              variant="ghost"
              className="w-full"
              onClick={() => setTrainTogether(null)}
            >
              Not now
            </Button>
          </div>
        )}
      </BottomSheet>

      {/* ── Join sheet ── */}
      <BottomSheet
        open={showJoin}
        onOpenChange={setShowJoin}
        title="Join a circle"
        description="Paste the invite code a friend shared with you."
      >
        <div className="overflow-y-auto min-h-0 px-[16px] space-y-3 pb-3">
          <input
            type="text"
            value={joinInput}
            onChange={(e) => setJoinInput(e.target.value)}
            placeholder="Invite code"
            aria-label="Invite code"
            className="ds-input text-sm font-mono"
          />
        </div>
        <div className="shrink-0 border-t border-border/40 bg-background px-[16px] py-3">
          <Button
            variant="neutral"
            className="w-full"
            loading={busy}
            disabled={joinInput.trim().length === 0}
            onClick={() => void join()}
          >
            Join
          </Button>
        </div>
      </BottomSheet>

      {/* ── Detail sheet ── */}
      <BottomSheet
        open={detailOf !== null}
        onOpenChange={(open) => {
          if (!open) {
            detailGenRef.current += 1;
            setDetailOf(null);
            setFocusSheetOpen(false);
          }
        }}
        title={detailOf ? circleTitle(detailOf.space, wordFilter) : ""}
        description={detailOf ? memberLine(detailOf.space) : undefined}
      >
        {detailOf && (
          <div className="overflow-y-auto min-h-0 px-[16px] space-y-4 pb-2">
            {visibleMembers === null &&
              (detailFailed ? (
                <ErrorState
                  title="Couldn’t load this circle"
                  description="Check your connection and try again."
                  retry={{ onClick: () => void openDetail(detailOf) }}
                />
              ) : (
                <div className="flex justify-center py-6">
                  <Spinner label="Loading circle" />
                </div>
              ))}

            {visibleMembers !== null && (
              <>
                {/* Who is in it, as faces: a Circle is its people, and a
                    row of name chips read as a row of filters. Someone
                    blocked is already out of `visibleMembers`. */}
                <ul
                  aria-label="Members"
                  className="flex flex-wrap gap-x-2 gap-y-3 pt-3"
                >
                  {visibleMembers.map((m) => (
                    <li key={m.uid} className="w-[max(76px,4rem)]">
                      <ProfileLink
                        uid={m.uid}
                        onClick={() => setDetailOf(null)}
                        className={cn(
                          "flex flex-col items-center gap-1.5 text-center",
                          PRESS_CARD
                        )}
                      >
                        <Avatar
                          photoURL={m.photoURL}
                          displayName={m.displayName}
                          size="xl"
                        />
                        <span className="w-full">
                          <span
                            dir="auto"
                            className="line-clamp-2 text-xs font-semibold break-words text-foreground"
                          >
                            {m.displayName}
                          </span>
                          {m.role === "owner" && (
                            <>
                              {" "}
                              <span className="block text-xs text-muted-foreground">
                                Owner
                              </span>
                            </>
                          )}
                        </span>
                      </ProfileLink>
                    </li>
                  ))}
                </ul>

                {/* A circle of one leads with Invite someone, which opens the
                    hand-off to share its code. */}
                {leadsWithInvite(detailOf) && !detailCodeExpired && (
                  <Button
                    fullWidth
                    leftIcon={<UserPlus className="size-4" aria-hidden />}
                    onClick={() => openInvite(detailOf)}
                  >
                    Invite someone
                  </Button>
                )}

                {/* The week's focus is the sheet's one filled button; the two
                    quick posts stand under it as a pair, and wrap when a
                    label does not fit on one line (`min-w-fit`), so at
                    large text "Need a nudge" takes a row of its own instead
                    of running off the sheet. Not in a circle of one the owner can invite
                    to: a check-in there reaches nobody, so Invite someone
                    is the sheet's one action until someone joins. */}
                {!leadsWithInvite(detailOf) && (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="lg"
                      className="min-w-fit basis-full"
                      onClick={() => {
                        haptic("light");
                        setFocusSource("detail");
                        setFocusSheetOpen(true);
                      }}
                    >
                      Weekly focus
                    </Button>
                    <Button
                      variant="secondary"
                      size="md"
                      className="min-w-fit flex-1"
                      disabled={publishBusy}
                      onClick={() => void publish("milestone")}
                    >
                      Milestone
                    </Button>
                    <Button
                      variant="secondary"
                      size="md"
                      className="min-w-fit flex-1"
                      disabled={publishBusy}
                      onClick={() => void publish("needs_support")}
                    >
                      Need a nudge
                    </Button>
                  </div>
                )}

                <Suspense fallback={null}>
                  <CircleMeetupList
                    meetups={upcomingMeetups(meetups, memberUids, detailSeenAt)}
                    members={visibleMembers}
                    viewerUid={uid}
                    ownerUid={detailOf.space.ownerId}
                    canPlan={
                      detailOf.space.active && !leadsWithInvite(detailOf)
                    }
                    busyId={meetupBusyId}
                    onPlan={() => {
                      if (refused()) return;
                      haptic("light");
                      setMeetupSheetMounted(true);
                      setMeetupSheetOpen(true);
                    }}
                    onAnswer={(m, going) => void answerMeetup(m, going)}
                    onCancel={(m) => void callOffMeetup(m)}
                  />
                </Suspense>

                <div className="space-y-2">
                  <SectionHeading size="compact" as="h3">
                    Recent
                  </SectionHeading>
                  {/* Chosen-focus pulse — a count, never a ranking. */}
                  {focusSetCount > 0 && (
                    <p className="text-xs text-muted-foreground">
                      {focusSetCount} of {visibleMembers.length} focusing this
                      week
                    </p>
                  )}
                  {visibleEvents.length === 0 && (
                    <p className="text-xs text-muted-foreground">
                      {leadsWithInvite(detailOf)
                        ? "Nothing yet. Check-ins start once someone joins."
                        : "Quiet so far. Setting a weekly focus gets things moving."}
                    </p>
                  )}
                  {visibleEvents.length > 0 && (
                    <div className="rounded-2xl bg-card px-4 surface-flat">
                      {visibleEvents.map((e) => {
                        const author = visibleMembers.find(
                          (m) => m.uid === e.uid
                        );
                        const name = author?.displayName ?? "Someone";
                        const copy =
                          e.kind === "weekly_check_in"
                            ? checkInTimelineCopy(e.weeklyFocus)
                            : EVENT_COPY[e.kind];
                        const backable =
                          e.kind === "weekly_check_in" &&
                          e.weeklyFocus !== null &&
                          e.uid !== uid &&
                          // Departed author → the server rejects the back;
                          // don't render a button that can only error.
                          memberUids.has(e.uid);
                        const backed = backable && e.supporterIds.includes(uid);
                        return (
                          <div
                            key={e.id}
                            className="row-divider flex min-h-[60px] flex-wrap items-center gap-x-3 gap-y-1 py-2.5 [--row-start:48px] [--row-end:0px]"
                          >
                            <Avatar
                              photoURL={author?.photoURL}
                              displayName={name}
                              size="md"
                            />
                            <p className="min-w-0 flex-1 basis-[9em] text-sm text-foreground">
                              <span className="font-semibold">{name}</span>{" "}
                              <span className="text-muted-foreground">
                                {copy}
                                {e.text ? `: “${e.text}”` : ""} ·{" "}
                                {getTimeAgo(new Date(e.createdAt))}
                              </span>
                            </p>
                            {backable && (
                              <FocusCheer
                                key={detailOf.space.id}
                                name={name}
                                cheered={backed}
                                onCheer={() => cheer(e.id)}
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* The circle's own upkeep, as rows on one plate at the foot:
                    five buttons of one size and width gave leaving the same
                    call as setting the week's focus. */}
                <div className="rounded-2xl bg-card px-4 surface-flat">
                  {/* A full circle cannot take another member — the server
                      refuses the join with "circle full" — so the code is
                      not worth sending. The button used to sit here at 8 of
                      8, and the refusal landed on the INVITEE, who had done
                      nothing wrong and could not see the cause. */}
                  {detailOf.inviteCode && isFull(detailOf.space) && (
                    <p className="row-divider py-3 text-sm text-muted-foreground [--row-end:0px]">
                      Nobody else can join until someone leaves. Invite again
                      when there is room.
                    </p>
                  )}
                  {/* A code works for seven days. An expired one is not
                      offered for copying, only replaced. A live one can be
                      replaced at any time, which stops it working at once. */}
                  {detailOf.inviteCode && !isFull(detailOf.space) && (
                    <div className="row-divider flex flex-wrap items-center gap-x-3 py-1 [--row-end:0px]">
                      <span className="min-w-0 flex-1 basis-[9em]">
                        {!detailCodeExpired && !leadsWithInvite(detailOf) && (
                          <CircleSheetRow
                            className="gap-2"
                            onClick={() => {
                              void navigator.clipboard
                                ?.writeText(
                                  inviteString(
                                    detailOf.space.id,
                                    detailOf.inviteCode!
                                  )
                                )
                                .then(() => {
                                  toast.success("Invite code copied.");
                                  trackSocialEvent("circle_invite_sent", {
                                    inviteMethod: "copy",
                                  });
                                })
                                .catch(() =>
                                  toast.error(
                                    "Couldn’t copy. Long-press to select it."
                                  )
                                );
                            }}
                          >
                            <Copy className="size-4" aria-hidden="true" />
                            Copy invite code
                          </CircleSheetRow>
                        )}
                        <span className="block pb-2 text-xs text-muted-foreground first:pt-2">
                          {inviteCodeExpiryLine(
                            detailCodeExpiresAt,
                            detailSeenAt
                          )}
                        </span>
                      </span>
                      <Button
                        variant="secondary"
                        size="sm"
                        className="min-h-[44px]"
                        loading={renewing}
                        onClick={() => void renewCode(detailOf.space.id)}
                      >
                        {detailCodeExpired ? "Make a new code" : "New code"}
                      </Button>
                    </div>
                  )}
                  {/* Run27 call 11: the owner renames a live Circle, in the
                    sheet itself, as a meet-up is called off: a dialog over
                    the sheet would sit outside its focus trap. */}
                  {detailOf.space.ownerId === uid &&
                    detailOf.space.active &&
                    (renameDraft === null ? (
                      <CircleSheetRow
                        className="row-divider [--row-end:0px]"
                        onClick={() => {
                          if (refused()) return;
                          haptic("light");
                          setRenameDraft(
                            circleTitle(detailOf.space, wordFilter)
                          );
                        }}
                      >
                        Rename circle
                      </CircleSheetRow>
                    ) : (
                      <div
                        className="row-divider space-y-2 py-3 [--row-end:0px]"
                        role="group"
                        aria-label="Rename circle"
                      >
                        <input
                          type="text"
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          maxLength={CIRCLE_NAME_MAX}
                          aria-label="Circle name"
                          className="ds-input text-sm"
                        />
                        <p className="text-xs text-muted-foreground">
                          Everyone in the circle sees the new name.
                        </p>
                        <div className="flex flex-wrap justify-end gap-2">
                          <Button
                            variant="ghost"
                            size="md"
                            onClick={() => setRenameDraft(null)}
                          >
                            Cancel
                          </Button>
                          <Button
                            variant="neutral"
                            size="md"
                            loading={renaming}
                            disabled={renameDraft.trim().length === 0}
                            onClick={() => void saveRename()}
                          >
                            Save name
                          </Button>
                        </div>
                      </div>
                    ))}

                  {/* Everyone but the owner. Someone either side of a
                    block is out of the rest of the sheet and still in the
                    circle, so leaving them out here would leave them in it
                    for good: blocking the owner would be enough. */}
                  {detailOf.space.ownerId === uid && members && (
                    <CircleRemoveMember
                      members={members.filter((m) => m.uid !== uid)}
                      active={detailOf.space.active}
                      onRemove={removeFromCircle}
                    />
                  )}

                  {/* The owner's Leave says what happens to the circle
                    first: it passes to whoever joined earliest, which the
                    server decides (leaveGoalSpace) and this reads the same
                    way from the members loaded. In place, as rename is. */}
                  {leaveLines ? (
                    <div
                      className="space-y-2 py-3"
                      role="group"
                      aria-label="Leave circle"
                    >
                      <p className="text-sm text-foreground">
                        {leaveLines.lead}
                      </p>
                      {leaveLines.detail && (
                        <p className="text-xs text-muted-foreground">
                          {leaveLines.detail}
                        </p>
                      )}
                      <div className="flex flex-wrap justify-end gap-2">
                        <Button
                          variant="ghost"
                          size="md"
                          onClick={() => setConfirmingLeave(false)}
                        >
                          Cancel
                        </Button>
                        <Button
                          variant="secondary"
                          size="md"
                          loading={leaving}
                          onClick={() => {
                            haptic("warning");
                            void leave(detailOf.space.id);
                          }}
                        >
                          Leave circle
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <CircleSheetRow
                      onClick={() => {
                        if (
                          detailOf.space.ownerId === uid &&
                          detailOf.space.active
                        ) {
                          haptic("light");
                          setConfirmingLeave(true);
                          return;
                        }
                        haptic("warning");
                        void leave(detailOf.space.id);
                      }}
                    >
                      Leave circle
                    </CircleSheetRow>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </BottomSheet>

      {/* ── Invite hand-off (CIRCLE-INVITE-ACTIVATION-01) ── */}
      <BottomSheet
        open={inviteHandoff !== null}
        onOpenChange={(o) => {
          if (!o) setInviteHandoff(null);
        }}
        title="Your circle is ready"
        description="Invite 1–7 people. The circle sees check-ins and meet-ups, never your numbers, meals or photos."
      >
        {inviteHandoff && (
          <div className="px-[16px] space-y-3 pb-2">
            {/* An expired code is not shown or offered; the one way on is
                a new code, which this sheet then shows. */}
            {!handoffCodeExpired && (
              <p className="w-full px-3 py-2.5 rounded-xl bg-muted text-sm text-foreground font-mono break-all select-all chip-edge">
                {inviteString(inviteHandoff.spaceId, inviteHandoff.inviteCode)}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              {inviteCodeExpiryLine(
                inviteHandoff.inviteCodeExpiresAt,
                inviteHandoff.seenAt
              )}
            </p>
            {handoffCodeExpired ? (
              <Button
                className="w-full"
                loading={renewing}
                onClick={() => void renewCode(inviteHandoff.spaceId)}
              >
                Make a new code
              </Button>
            ) : (
              <>
                <Button
                  className="w-full"
                  onClick={() => void shareInvite(inviteHandoff)}
                >
                  Share invite
                </Button>
                <Button
                  variant="secondary"
                  className="w-full"
                  onClick={() => void copyInviteCode(inviteHandoff)}
                >
                  Copy code
                </Button>
              </>
            )}
            <Button
              variant="ghost"
              className="w-full"
              onClick={() => setInviteHandoff(null)}
            >
              Not now
            </Button>
          </div>
        )}
      </BottomSheet>

      {/* ── Plan a meet-up (Run26 call 4) ── over the detail sheet, as
          the weekly focus sheet is. */}
      {meetupSheetMounted && (
        <Suspense fallback={null}>
          <CircleMeetupSheet
            open={meetupSheetOpen}
            onOpenChange={setMeetupSheetOpen}
            defaultSport={defaultMeetupSport(detailOf?.space.type ?? "race")}
            unit={distanceUnit}
            busy={meetupBusy}
            onSubmit={submitMeetup}
          />
        </Suspense>
      )}

      {/* ── Weekly focus sheet (SOCIAL-FOCUS-01) ──
          Exactly ONE instance; its inputs come from whichever surface
          opened it (SOCIAL-HOME-01: featured card or detail sheet). */}
      {(() => {
        const focusCircle = focusSource === "featured" ? featured : detailOf;
        const focusOwnCheckIn =
          focusSource === "featured" ? featuredMyCheckIn : myCheckIn;
        if (!focusCircle) return null;
        return (
          <CircleWeeklyFocusSheet
            open={focusSheetOpen}
            onOpenChange={setFocusSheetOpen}
            circleType={focusCircle.space.type}
            currentFocus={focusOwnCheckIn?.weeklyFocus ?? null}
            hasCheckedIn={focusOwnCheckIn !== null}
            busy={focusBusy}
            onSubmit={(focus) => void submitFocus(focus)}
          />
        );
      })()}
    </div>
  );
}
