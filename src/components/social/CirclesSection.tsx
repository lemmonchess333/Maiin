/**
 * Circles (GOALS-CORE-01, slice 4): the Goal Space surface at the top
 * of Social → Together's You section, with no heading of its own.
 *
 * v1 scope (GsPb1 lock): invite-only via a paste code (spaceId.code —
 * shared out-of-band, no public discovery) and the three launch
 * templates. What a Circle shows is its week: which days each member ran
 * or lifted and how many sessions they had planned, counted by the server
 * from what they save, so nobody has to post for it to fill in
 * (`circleWeek.ts`). Never a weight, a distance or a time. Cheers, how a
 * week is going and the switch that hides someone's days all go through
 * the `circleWeek` callable.
 *
 * Each Circle is a compact row with its one next step (`CircleRow`):
 * Invite someone while the owner is its only member, a cheer once someone
 * has trained today or asked for a push. The first ROWS_READ_MAX live
 * Circles are read in full (`useCircleDetails`), for the faces, the day's
 * line and the week's bar; any past those stay summary rows until they are
 * opened. Start a circle and Join with code are one quiet line under the
 * rows. A failed list read renders a retry block; a genuinely-empty list
 * renders the start-or-join card, whose Start a circle is the page's one
 * filled button.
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
import { Check, ChevronDown, Copy, UserPlus, Users } from "lucide-react";
import { PropsIcon } from "@/components/icons/TroposIcons";
import { toast } from "@/lib/toast";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { cardClasses } from "@/components/ui/cardClasses";
import { Toggle } from "@/components/ui/Toggle";
import CircleFaces from "./CircleFaces";
import CircleRecent from "./CircleRecent";
import CircleRow from "./CircleRow";
import CircleRemoveMember from "./CircleRemoveMember";
import CircleSheetRow from "./CircleSheetRow";
import CircleStatusPicker from "./CircleStatusPicker";
import CircleWeekBar from "./CircleWeekBar";
import CircleWeekCard from "./CircleWeekCard";
import {
  PRESS_BUTTON,
  SECONDARY_ON_CARD_WHITE,
  optionTile,
} from "@/components/ui/buttonClasses";
import { ErrorState } from "@/components/ui/ErrorState";
import { OptionMark } from "@/components/ui/OptionMark";
import type { DistanceUnit } from "@/lib/distanceUnits";
import { Spinner } from "@/components/ui/Spinner";
import { useRememberedHeight } from "@/hooks/useRememberedHeight";
import CirclesCardHeld, { CIRCLES_CARD_HEIGHT } from "./CirclesCardHeld";
import { formatDayMonth } from "@/utils/formatters";
import { localDateString, localWeekKey } from "@/lib/dateHelpers";
import {
  CIRCLE_PURPOSE,
  LAUNCH_TEMPLATES,
  type CircleStatus,
  type GoalSpaceMember,
  type GoalSpaceType,
} from "@/features/goalSpace/goalSpaceTypes";
import {
  circleRecent,
  circleWeekView,
  withCheers,
  withoutCheers,
  type CircleWeekView,
} from "@/features/goalSpace/circleWeek";
import {
  useGoalSpaces,
  type CircleDetail,
  type CircleSummary,
} from "@/features/goalSpace/useGoalSpaces";
import { useCircleDetails } from "@/features/goalSpace/useCircleDetails";
import { useOwnCircleWeek } from "@/features/goalSpace/useOwnCircleWeek";
import { isFull, leadsWithInvite } from "@/features/goalSpace/circleCapacity";
import {
  inviteCodeExpiryLine,
  isInviteCodeExpired,
} from "@/features/goalSpace/inviteCode";
import { lazyRetry } from "@/lib/lazyRetry";
import { useLoadAhead } from "@/hooks/useLoadAhead";
import {
  defaultMeetupSport,
  meetupIsSoon,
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

/** How many live Circles are read in full for their rows. A Tropos
 *  heuristic: most people are in one or two, and each costs three queries. */
const ROWS_READ_MAX = 3;

/** How many friends' places a Circle of one draws: enough to show that it
 *  is for more than you. */
const FRIENDS_DRAWN = 2;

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

/** What a Circle is for and until when, under its name in its sheet. */
function circleAbout(space: CircleSummary["space"]): string {
  const purpose = CIRCLE_PURPOSE[space.type];
  if (!space.active)
    return space.targetDate
      ? `Ended ${formatTargetDate(space.targetDate)}`
      : "Ended";
  return space.targetDate && space.targetDate >= localTodayKey()
    ? `${purpose} · until ${formatTargetDate(space.targetDate)}`
    : purpose;
}

/** What someone says of this week, as the server will have it. */
const saidNow = (value: CircleStatus) => ({
  weekKey: localWeekKey(),
  value,
  at: Date.now(),
});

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
    refreshWeeks,
    cheer,
    setStatus,
    setSharesWeek,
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
     start, join, cheer or say how their week is going (S4e). The section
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
  /** The open Circle could not be read: the sheet says so and offers to try
   *  again, and nothing that needs its members. */
  const [detailFailed, setDetailFailed] = useState(false);
  /* Run26 call 4: the plan sheet, and which meet-up an answer or a
     call-off is in flight for. */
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
     live Circle leads the page. */
  const featured =
    circles.find((c) => c.space.active && c.space.memberCount >= 2) ??
    circles.find((c) => c.space.active) ??
    circles[0] ??
    null;
  const rows = featured
    ? [featured, ...circles.filter((c) => c !== featured)]
    : circles;
  const liveRows = rows.filter((c) => c.space.active);
  const endedRows = rows.filter((c) => !c.space.active);
  const listRows = showEnded ? [...liveRows, ...endedRows] : liveRows;
  const readRows = liveRows.slice(0, ROWS_READ_MAX).map((c) => c.space.id);
  const { read, reread, patch, today } = useCircleDetails({
    uid,
    eager: readRows,
    loadDetail,
    refreshWeeks,
  });
  const rowsSettled = readRows.every((id) => read(id) !== undefined);
  const [round, setRound] = useState(0);
  const ownWeek = useOwnCircleWeek({
    uid: liveRows.length > 0 ? uid : undefined,
    today,
    round,
  });

  /* SOC-P1d: the shell's pull-to-refresh awaits this section's real reads
     (effect-time sync, latest-ref pattern): the list, each Circle on show,
     and the person's own week. `reload` carries its own generation guard
     (CIRCLE-INDEX-TRUST-01), so an overlapping pull can't overwrite newer
     state. */
  useEffect(() => {
    if (!refreshRef) return;
    refreshRef.current = async () => {
      setRound((n) => n + 1);
      await Promise.all([reload(), ...readRows.map((id) => reread(id))]);
    };
  });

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

  /** A Circle as this person sees it: nobody from either side of a block,
   *  in its people, its figures or its cheers. */
  const seen = (detail: CircleDetail) => {
    const members = detail.members.filter((m) => !isBlockedOther(m.uid));
    const events = detail.events.filter((e) => !isBlockedOther(e.uid));
    const uids = new Set(members.map((m) => m.uid));
    return { members, events, uids };
  };
  const weekOf = (detail: CircleDetail): CircleWeekView =>
    circleWeekView({ ...seen(detail), viewerUid: uid, ownWeek, today });

  const detailSpaceIdRef = useRef<string | null>(null);
  useEffect(() => {
    detailSpaceIdRef.current = detailOf?.space.id ?? null;
  }, [detailOf?.space.id]);

  const detailGenRef = useRef(0);
  /** Opens a Circle's sheet, on what is already read of it, and reads it
   *  again. */
  const openDetail = async (c: CircleSummary): Promise<void> => {
    haptic("light");
    const gen = ++detailGenRef.current;
    setDetailOf(c);
    setDetailSeenAt(Date.now());
    setDetailFailed(false);
    setRenameDraft(null);
    setConfirmingLeave(false);
    const found = await reread(c.space.id);
    if (gen !== detailGenRef.current) return;
    if (found === "left") {
      // Its owner took them out since the list was read, and the list no
      // longer has it.
      setDetailOf(null);
      toast.error("You’re no longer in this circle.");
      return;
    }
    setDetailFailed(found === null);
  };

  const openRead = detailOf ? read(detailOf.space.id) : undefined;
  const open = openRead?.detail ?? null;
  const openSeen = open && seen(open);
  const openView = open && weekOf(open);

  const patchMeetups = (
    spaceId: string,
    change: (prev: CircleMeetup[]) => CircleMeetup[]
  ) => patch(spaceId, (d) => ({ ...d, meetups: change(d.meetups) }));

  /* Each of the three below is shown at once, and taken back if the server
     would not have it. Once saved it is put back: a read of the Circle that
     began while it was being sent can land without it. */

  /** Cheer everyone in `to`, each once a day. */
  const sendCheers = async (spaceId: string, to: string[]) => {
    if (refused()) return;
    haptic("light");
    const day = localDateString();
    patch(spaceId, (d) => ({
      ...d,
      events: withCheers(d.events, to, uid, day, Date.now()),
    }));
    const cheered = (await cheer(spaceId, to)) ?? [];
    const missed = to.filter((u) => !cheered.includes(u));
    patch(spaceId, (d) => ({
      ...d,
      events: withoutCheers(
        withCheers(d.events, cheered, uid, day, Date.now()),
        missed,
        uid,
        day
      ),
    }));
    if (cheered.length === 0) toast.error("Couldn’t send it. Try again.");
  };

  /** A row's Cheer: everyone in it there is a cheer to give. */
  const cheerAll = (c: CircleSummary) => {
    const detail = read(c.space.id)?.detail;
    if (detail) void sendCheers(c.space.id, weekOf(detail).cheerable);
  };

  const patchOwn = (spaceId: string, own: Partial<GoalSpaceMember>) =>
    patch(spaceId, (d) => ({
      ...d,
      members: d.members.map((m) => (m.uid === uid ? { ...m, ...own } : m)),
    }));
  const openOwn = open?.members.find((m) => m.uid === uid);
  /** Who its owner is, for everyone else in a live one. */
  const openLead =
    detailOf?.space.active && detailOf.space.ownerId !== uid
      ? openSeen?.members.find((m) => m.uid === detailOf.space.ownerId)
      : undefined;
  const openStatus =
    openOwn?.status?.weekKey === localWeekKey() ? openOwn.status : null;

  /* What someone says of themselves is sent one at a time, so two quick
     taps reach the server in the order they were made: days switched on and
     off again must end off. `saved` is what the server last took, which is
     what a refusal goes back to. */
  const ownSaves = useRef(
    new Map<string, { turn: Promise<unknown>; saved: unknown }>()
  );
  const saveOwn = async <K extends "status" | "sharesWeek">(
    spaceId: string,
    field: K,
    value: GoalSpaceMember[K],
    send: () => Promise<boolean>
  ) => {
    const key = `${spaceId}:${field}`;
    const save = ownSaves.current.get(key) ?? {
      turn: Promise.resolve(),
      saved: openOwn?.[field],
    };
    ownSaves.current.set(key, save);
    patchOwn(spaceId, { [field]: value });
    const turn = save.turn.then(send);
    save.turn = turn;
    const taken = await turn;
    if (taken) save.saved = value;
    else toast.error("Couldn’t save that. Try again.");
    // A later tap is already on show, and answers for itself.
    if (save.turn !== turn) return;
    patchOwn(spaceId, { [field]: save.saved });
    ownSaves.current.delete(key);
  };

  const pickStatus = (value: CircleStatus | null) => {
    if (!detailOf || refused()) return;
    haptic("light");
    const spaceId = detailOf.space.id;
    void saveOwn(spaceId, "status", value && saidNow(value), () =>
      setStatus(spaceId, value)
    );
  };

  const showDays = (spaceId: string, shares: boolean) =>
    void saveOwn(spaceId, "sharesWeek", shares, () =>
      setSharesWeek(spaceId, shares)
    );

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
    confirmingLeave && open ? ownerLeaveLines(open.members, uid) : null;

  /* The owner takes someone out of the open Circle, with the new invite
     code and count carried into the open sheet, as a renewed code is. */
  const removeFromCircle = async (m: GoalSpaceMember): Promise<boolean> => {
    if (!detailOf) return false;
    const spaceId = detailOf.space.id;
    const res = await removeMember(spaceId, m.uid);
    if (!res.ok) {
      toast.error("Couldn’t remove them. Try again.");
      return false;
    }
    patch(spaceId, (d) => ({
      ...d,
      members: d.members.filter((x) => x.uid !== m.uid),
    }));
    if (detailSpaceIdRef.current === spaceId) {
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
    toast.success(`Removed ${m.displayName}.`);
    return true;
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
                See which days each of you trained, cheer each other on and plan
                a session together. Never your numbers or photos.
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
          Start a circle and Join with code as one quiet line under them. */}
      {!loading && !loadFailed && circles.length > 0 && (
        <div
          ref={measureCard}
          className={cardClasses({
            size: "compact",
            tone: "flat",
            padded: false,
            className: "overflow-hidden",
          })}
          /* Each Circle's line and its week are read after the list. Until
             they are in, the card keeps the height it last had, so what
             they add to a row lands in room already there. */
          style={
            !rowsSettled && lastCardHeight !== null
              ? { minHeight: lastCardHeight }
              : undefined
          }
        >
          {listRows.length > 0 && (
            <ul aria-label="Your circles" className="divide-y divide-border/40">
              {listRows.map((c) => {
                const { active } = c.space;
                const inFull = active ? read(c.space.id) : undefined;
                const detail = inFull?.detail ?? null;
                const view = detail && weekOf(detail);
                const others = view?.rows.filter((row) => !row.isYou) ?? null;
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
                /* What the Circle has for them today: a meet-up today or
                 tomorrow, who has trained or wants a push, the next
                 meet-up, or its size and date. */
                const nextMeetup = detail
                  ? (upcomingMeetups(
                      detail.meetups,
                      seen(detail).uids,
                      inFull?.at ?? 0
                    )[0] ?? null)
                  : null;
                const meetupLine = nextMeetup && (
                  <>
                    {nextMeetup.title}
                    {"\u00A0· "}
                    {meetupWhen(nextMeetup.startsAt)}
                  </>
                );
                const meta =
                  (nextMeetup &&
                    meetupIsSoon(nextMeetup.startsAt, today) &&
                    meetupLine) ||
                  view?.headline ||
                  meetupLine ||
                  circleMeta(c.space.memberCount, c.space.targetDate, active);
                /* The one next step: a Circle of one that its owner can
                 invite to asks for someone to invite; any other live one
                 offers a cheer once there is someone to cheer. */
                const step =
                  !active || targetReached
                    ? null
                    : leadsWithInvite(c)
                      ? "invite"
                      : view && view.cheerable.length > 0
                        ? "cheer"
                        : view?.allCheered
                          ? "cheered"
                          : null;
                return (
                  <CircleRow
                    key={c.space.id}
                    title={title}
                    meta={meta}
                    circle={c}
                    onOpen={openDetail}
                    faces={
                      c.space.memberCount > 1 && active ? (
                        <CircleFaces
                          people={others}
                          count={c.space.memberCount - 1}
                        />
                      ) : undefined
                    }
                    week={
                      view &&
                      others &&
                      others.length > 0 &&
                      view.planned > 0 ? (
                        <>
                          <CircleWeekBar bar={view.bar} thin />
                          <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                            {view.done} of {view.planned} this week
                          </span>
                        </>
                      ) : undefined
                    }
                    action={
                      step === "invite"
                        ? {
                            label: "Invite someone",
                            icon: <UserPlus className="size-4" aria-hidden />,
                          }
                        : step === "cheer"
                          ? {
                              label: "Cheer",
                              icon: <PropsIcon className="size-4" />,
                            }
                          : step === "cheered"
                            ? {
                                label: "Sent",
                                icon: <Check className="size-4" aria-hidden />,
                                done: true,
                              }
                            : undefined
                    }
                    onAction={step === "invite" ? openInvite : cheerAll}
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
        description="A circle is up to eight people you invite, around one shared goal. You see which days each of you trained, never anyone’s numbers."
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
        description="Invite-only, up to 8 people. The circle sees which days you trained, never your numbers, meals or photos."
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
        description="Paste the invite code a friend shared with you. They’ll see which days you trained, never your numbers, meals or photos."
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
          }
        }}
        title={detailOf ? circleTitle(detailOf.space, wordFilter) : ""}
        description={detailOf ? circleAbout(detailOf.space) : undefined}
      >
        {detailOf && (
          <div className="overflow-y-auto min-h-0 px-[16px] space-y-4 pb-2">
            {(!open || !openView || !openSeen) &&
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

            {open && openView && openSeen && (
              <>
                <CircleWeekCard
                  view={openView}
                  showDays={detailOf.space.active}
                  friends={leadsWithInvite(detailOf) ? FRIENDS_DRAWN : 0}
                  onCheer={(to) => void sendCheers(detailOf.space.id, [to])}
                  onOpenProfile={() => setDetailOf(null)}
                />

                {/* A circle of one leads with Invite someone, which opens the
                    hand-off to share its code. */}
                {leadsWithInvite(detailOf) && !detailCodeExpired && (
                  <div className="space-y-2">
                    <Button
                      fullWidth
                      leftIcon={<UserPlus className="size-4" aria-hidden />}
                      onClick={() => openInvite(detailOf)}
                    >
                      Invite someone
                    </Button>
                    <p className="text-center text-xs text-muted-foreground">
                      Friends see which days you trained, never your numbers.
                    </p>
                  </div>
                )}

                {/* Not in a circle of one the owner can invite to: what
                    they say there reaches nobody until someone joins. */}
                {detailOf.space.active && !leadsWithInvite(detailOf) && (
                  <CircleStatusPicker
                    value={openStatus?.value ?? null}
                    onPick={pickStatus}
                  />
                )}

                <Suspense fallback={null}>
                  <CircleMeetupList
                    meetups={upcomingMeetups(
                      open.meetups,
                      openSeen.uids,
                      detailSeenAt
                    )}
                    members={openSeen.members}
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

                {!leadsWithInvite(detailOf) && (
                  <CircleRecent
                    lines={circleRecent({
                      ...openSeen,
                      viewerUid: uid,
                      today,
                    })}
                  />
                )}

                {/* The circle's own upkeep, as rows on one plate at the foot:
                    five buttons of one size and width gave leaving the same
                    call as the circle's own week. */}
                <div className="rounded-2xl bg-card px-4 surface-flat">
                  {detailOf.space.active && (
                    <div className="row-divider flex min-h-[56px] items-center gap-3 py-2 [--row-end:0px]">
                      <p className="min-w-0 flex-1 text-sm font-medium text-foreground">
                        Show my training days
                        <span className="block text-xs font-normal text-muted-foreground">
                          The days you ran or lifted, never your numbers
                        </span>
                      </p>
                      <Toggle
                        checked={openOwn?.sharesWeek !== false}
                        onChange={() =>
                          showDays(
                            detailOf.space.id,
                            openOwn?.sharesWeek === false
                          )
                        }
                        label="Show my training days"
                      />
                    </div>
                  )}
                  {openLead && (
                    <p className="row-divider py-3 text-sm break-words text-muted-foreground [--row-end:0px]">
                      {openLead.displayName} looks after this circle
                    </p>
                  )}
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
                  {detailOf.space.ownerId === uid && (
                    <CircleRemoveMember
                      members={open.members.filter((m) => m.uid !== uid)}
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
        description="Invite up to 7 people. The circle sees which days you trained, never your numbers, meals or photos."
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

      {/* ── Plan a meet-up (Run26 call 4) ── over the detail sheet. */}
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
    </div>
  );
}
