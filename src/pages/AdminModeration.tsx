/**
 * The moderation page, for the owner and the moderators the owner added.
 *
 * `useModeratorAccess` decides what is shown: anyone else is told the page is
 * not theirs, and a moderator removed with it open that they are one no
 * longer. Everything on it goes through callables that check the same on the
 * server (functions/adminAuth.js), so calling them directly gets nobody in.
 *
 * v1 surface:
 *   - List of pending reports, the urgent ones first and then the oldest,
 *     each with how long it has waited, capped at 50
 *   - Per-report card showing reason, reporter, target preview
 *     (joined server-side so the page doesn't need read access
 *     to /reports/ or to other users' activities), with a reported
 *     post's photos as thumbnails (Soc15 call 2), so the moderator sees
 *     the post as its readers did, and a reported profile's photo with a
 *     link to the profile
 *   - "Dismiss" — mark resolved, leave target alone
 *   - "Hide content" — mark resolved AND take the reported content out
 *     of the app: an activity is flagged and made private; a comment
 *     (activity or Space post) or a Space post is deleted. The server
 *     says which reports it can act on (`targetHideable`). On a segment
 *     it reads "Remove segment": the segment goes with every time anyone
 *     has on it. A segment's card names its maker and links to its page.
 *     Each can be put back for 30 days.
 *   - On something reported for child safety, whoever reported it so, the
 *     card says first what to do. Either action takes it down, and it is
 *     locked and kept, not deleted (functions/lib/keptReports.js).
 *   - The words and the number of photos a thing had when it was reported,
 *     when it says something else now or is gone
 *   - What the word filter holds and what a moderator hid lately, each with
 *     Put back (HiddenContent)
 *   - "Remove photo and name", on a profile — both go from the profile and
 *     from what the person wrote (`removeProfileIdentity`). The report stays
 *     open after it: the person may still be restricted for it. On someone
 *     who wrote a great deal the server stops for time: the button then stays
 *     and says what is left, until a press finishes it.
 *   - "Restrict user" — mark resolved AND restrict the target's author
 *   - Restricted accounts, each with Lift (S4e, STATUS 2026-10-06). Once a
 *     restriction stops posts, comments, props and follows, a mistaken one
 *     needs an undo that is not the Firebase console. Restricting settles
 *     the report and leaves the photo and name up, so each links to its
 *     profile and offers to remove them too. Through the
 *     `listRestrictedUsers` and `liftRestriction` callables, which check who
 *     asks as the queue's does.
 *   - A report about the owner's account offers Dismiss alone
 *     (`targetOwner`): the server refuses the rest.
 *   - For the owner, who the moderators are (Moderators)
 *
 * Out of v1: pagination beyond 50, status filters
 * (pending/resolved), ban-user flow. Each is a small follow-up.
 */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useUid } from "@/lib/auth";
import { goBackOr } from "@/lib/backNavigation";
import { canModerate, useModeratorAccess } from "@/hooks/useModeratorAccess";
import { getFirebaseFunctions } from "@/lib/firebaseFunctions";
import { httpsCallable } from "firebase/functions";
import { toast } from "@/lib/toast";
import type { ReportCategory, ReportTargetType } from "@/lib/socialApi";
import { REPORT_CATEGORY_OPTIONS } from "@/lib/reportCategories";
import {
  moderationError,
  photoCount,
  TARGET_LABEL,
  targetPhotos,
  type ReportTarget,
} from "@/lib/moderation";
import { getTimeAgo } from "@/lib/timeAgo";
import { formatDayMonthYear, formatTimeOfDay } from "@/utils/formatters";
import HiddenContent from "@/components/moderation/HiddenContent";
import Moderators from "@/components/moderation/Moderators";
import TargetPhotos from "@/components/moderation/TargetPhotos";
import TargetWords from "@/components/moderation/TargetWords";
import { BackButton } from "@/components/ui/BackButton";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import SectionHeading from "@/components/ui/SectionHeading";
import { Loader2, ShieldAlert, EyeOff, Check, UserX } from "lucide-react";

interface Report {
  reportId: string;
  reporterId: string | null;
  /** Packet 14 — CANONICAL type, server-resolved from the authority marker.
   *  null for a legacy / non-actionable report (see targetActionable). */
  targetType: ReportTargetType | null;
  targetId: string | null;
  targetUid: string | null;
  /** True iff the server re-resolved a live target from a valid authority
   *  marker — the ONLY reports on which hide/restrict may be applied. */
  targetActionable: boolean;
  /** True iff Hide content can act on it: a live activity, comment, Space
   *  post or Space comment (reportTargets.HIDEABLE_TARGET_TYPES). Absent
   *  from a server older than the field. */
  targetHideable?: boolean;
  /** The owner's own: it can be dismissed and nothing else. */
  targetOwner?: boolean;
  /** Gone since it was reported: `target` holds the words kept. */
  targetRemoved?: boolean;
  /** Reported as a danger to a child, in this report or another of the same
   *  thing. */
  childSafety?: boolean;
  /** Whether the person it is about hears what is done about it. Not for a
   *  reason that may mean someone is being hurt. */
  writerTold?: boolean;
  /** Display-only diagnostics from the stored (untrusted) report doc. They
   *  never select a target for an action. */
  reportedTargetType: string | null;
  reportedTargetId: string | null;
  reason: "spam" | "harassment" | "inappropriate" | "other";
  /** What the reporter picked, from a server that sends it: the form's
   *  category and its sub-reason ("Child safety"). */
  category?: ReportCategory | null;
  subReason?: string | null;
  details: string | null;
  createdAt: number | null;
  target: ReportTarget | null;
  /** On a profile: a removal of its photo and name stopped part way. */
  identityUnfinished?: boolean;
  /** What it said when it was reported, when it says something else now. */
  reportedWords?: ReportTarget | null;
  /** How many photos it had then. */
  reportedPhotos?: number;
}

const REASON_LABEL: Record<Report["reason"], string> = {
  spam: "Spam",
  harassment: "Harassment",
  inappropriate: "Inappropriate",
  other: "Other",
};

/** The reason as the reporter picked it, as the alert email words it
 *  ("Inappropriate content: Child safety"), or the legacy reason from a
 *  report or server without the category. */
function reasonText(report: Report): string {
  const label =
    REPORT_CATEGORY_OPTIONS.find((c) => c.value === report.category)?.label ??
    REASON_LABEL[report.reason];
  return report.subReason ? `${label}: ${report.subReason}` : label;
}

/** A card's way to what was reported. */
const OPEN_LINK =
  "mt-1.5 inline-flex min-h-[44px] items-center text-sm font-semibold text-primary-strong underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded";

/** Whether Hide content applies. The server decides; a server older than
 *  `targetHideable` could hide activities only. */
function canHide(report: Report): boolean {
  if (!report.targetActionable) return false;
  return report.targetHideable ?? report.targetType === "activity";
}

/** Whether a reported profile, or something its person wrote, still has a
 *  photo or a name to take down. */
function hasIdentity(report: Report): boolean {
  return (
    report.targetType === "user" &&
    report.targetActionable &&
    !report.targetOwner &&
    !!report.targetUid &&
    (!!report.target?.displayName ||
      targetPhotos(report.target).length > 0 ||
      report.identityUnfinished === true)
  );
}

/** Whose photo and name to remove, and the report it is for, if one. */
interface IdentityTarget {
  uid: string;
  reportId?: string;
  /** Whether they hear that it was done. */
  told: boolean;
}

/** An account under a restriction, as `listRestrictedUsers` returns it. */
interface RestrictedAccount {
  uid: string;
  displayName: string | null;
  hasPhoto: boolean;
  /** A removal of its photo and name stopped part way. */
  identityUnfinished: boolean;
  /** Whether they hear of losing their photo and name. */
  identityTold?: boolean;
  /** Whether they were told of the restriction, and so of its end. */
  restrictionTold?: boolean;
  restrictedAt: number | null;
  lastActionedReport: string | null;
}

/** One read of the restricted accounts through their callable. */
async function readRestrictedAccounts(): Promise<RestrictedAccount[]> {
  const callable = httpsCallable<unknown, { restricted: RestrictedAccount[] }>(
    getFirebaseFunctions(),
    "listRestrictedUsers"
  );
  const result = await callable({});
  return result.data.restricted;
}

/** One read of the pending queue through its callable: the reports it
 *  shows, and how many are waiting in all. */
async function readPendingReports() {
  const callable = httpsCallable<
    unknown,
    { reports: Report[]; waiting?: number }
  >(getFirebaseFunctions(), "listPendingReports");
  const { reports, waiting = reports.length } = (await callable({})).data;
  return { reports, waiting };
}

/** The Terms say a report is looked at within a day. */
const LATE_MS = 24 * 60 * 60 * 1000;

/** How long a report has waited, and when it was made. */
function ReportAge({ createdAt }: { createdAt: number | null }) {
  const [now] = useState(Date.now);
  if (!createdAt) return "(unknown date)";
  const at = new Date(createdAt);
  return (
    <>
      {now - createdAt > LATE_MS && (
        <span className="font-semibold text-warning-strong">
          Over 24 hours ·{" "}
        </span>
      )}
      {getTimeAgo(at)} · {formatDayMonthYear(at)}, {formatTimeOfDay(at)}
    </>
  );
}

/** What a question says of the person it is about, before it is answered. */
const toldLine = (told: boolean | undefined) =>
  told ? "They are told." : "They are not told.";

/** What is no longer up, in a sentence: "This Space post isn’t up…". */
function goneLine(report: Report): string {
  const label = report.targetType ? TARGET_LABEL[report.targetType] : "post";
  const noun = label.startsWith("Space") ? label : label.toLowerCase();
  return `This ${noun} isn’t up any more. This is what it was reported for.`;
}

/** The page's frame, with the way back to Support & legal, which links here.
 *  It stands outside the tab bar, so every state of it needs one. */
function Frame({
  className,
  children,
}: {
  className: string;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  return (
    <div
      id="main-content"
      className={`pl-[calc(var(--safe-left)+1rem)] pr-[calc(var(--safe-right)+1rem)] pt-[calc(var(--safe-top)+0.75rem)] mx-auto ${className}`}
    >
      <BackButton
        label="Support & legal"
        quiet
        onClick={() => goBackOr(navigate, "/settings/support-legal")}
      />
      {children}
    </div>
  );
}

/** Why there is no page for this account, in place of it. It can come up with
 *  the page open, so it is said aloud. */
function Closed({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Frame className="pb-8 max-w-md md:max-w-lg space-y-2">
      <div
        role="alert"
        className="rounded-2xl border border-border bg-card p-[16px] text-center"
      >
        <ShieldAlert
          className="size-8 text-muted-foreground mx-auto mb-3"
          aria-hidden="true"
        />
        <h1 className="text-h1 font-extrabold break-words hyphens-auto">
          {title}
        </h1>
        <p className="text-sm text-muted-foreground mt-2">{children}</p>
      </div>
    </Frame>
  );
}

/** Said beside the button while a removal has more to do. */
function RemovalUnfinished() {
  return (
    <p className="text-xs text-muted-foreground basis-full">
      Some of their older posts and comments still show the photo or name.
      Remove again to finish.
    </p>
  );
}

export default function AdminModeration() {
  const uid = useUid();
  const [reports, setReports] = useState<Report[] | null>(null);
  /** Every report waiting, the ones past the first 50 included. */
  const [waiting, setWaiting] = useState(0);
  const [error, setError] = useState<string | null>(null);
  /** Moves on to have the lists below read again: what is hidden and
   *  whether its writer is restricted, and who the moderators are, since a
   *  restriction ends the role. */
  const [listsVersion, setListsVersion] = useState(0);
  const [busyReportId, setBusyReportId] = useState<string | null>(null);
  const [restricted, setRestricted] = useState<RestrictedAccount[] | null>(
    null
  );
  const [restrictedError, setRestrictedError] = useState<string | null>(null);
  const [liftTarget, setLiftTarget] = useState<RestrictedAccount | null>(null);
  const [liftingUid, setLiftingUid] = useState<string | null>(null);
  const [identityTarget, setIdentityTarget] = useState<IdentityTarget | null>(
    null
  );
  /** The account whose photo and name are being removed. */
  const [removingUid, setRemovingUid] = useState<string | null>(null);

  const access = useModeratorAccess(uid);
  const allowed = canModerate(access);

  // Commits only when the read settles. The mount needs nothing cleared
  // first: `reports` starts null and `error` empty, which is the loading
  // state. Refresh clears them itself before calling this.
  const loadReports = useCallback(
    () =>
      readPendingReports().then(
        (answer) => {
          setReports(answer.reports);
          setWaiting(answer.waiting);
        },
        (err: unknown) =>
          setError(moderationError(err, "Failed to load reports."))
      ),
    []
  );

  useEffect(() => {
    if (!allowed) return;
    void loadReports();
  }, [allowed, loadReports]);

  // Same shape as the queue's read: commits when it settles.
  const loadRestricted = useCallback(
    () =>
      readRestrictedAccounts().then(
        (rows) => {
          setRestrictedError(null);
          setRestricted(rows);
        },
        (err: unknown) => {
          setRestrictedError(
            moderationError(err, "Failed to load restricted accounts.")
          );
        }
      ),
    []
  );

  useEffect(() => {
    if (!allowed) return;
    void loadRestricted();
  }, [allowed, loadRestricted]);

  const refresh = () => {
    setError(null);
    setReports(null);
    void loadReports();
    void loadRestricted();
    setListsVersion((v) => v + 1);
  };

  const lift = async (account: RestrictedAccount) => {
    setLiftTarget(null);
    setLiftingUid(account.uid);
    try {
      const callable = httpsCallable<
        { uid: string },
        { ok: boolean; lifted: boolean }
      >(getFirebaseFunctions(), "liftRestriction");
      await callable({ uid: account.uid });
      toast.success("Restriction lifted.");
      setRestricted((prev) =>
        prev ? prev.filter((r) => r.uid !== account.uid) : prev
      );
      setListsVersion((v) => v + 1);
    } catch (err: unknown) {
      toast.error(moderationError(err, "Lift failed."));
    } finally {
      setLiftingUid(null);
    }
  };

  const removeIdentity = async (target: IdentityTarget) => {
    setIdentityTarget(null);
    setRemovingUid(target.uid);
    try {
      const callable = httpsCallable<
        { uid: string; reportId?: string },
        { ok: boolean; removed: boolean; finished: boolean }
      >(getFirebaseFunctions(), "removeProfileIdentity");
      const { data } = await callable({
        uid: target.uid,
        ...(target.reportId ? { reportId: target.reportId } : {}),
      });
      if (!data.removed) {
        toast.error("Nothing was removed. The account may have been deleted.");
        return;
      }
      if (data.finished) toast.success("Photo and name removed.");
      else
        toast.error(
          "Removed from their profile, but not from all their posts and comments yet. Remove again to finish."
        );
      // Wherever the page shows them: they may be reported more than once,
      // and restricted as well.
      const identityUnfinished = !data.finished;
      setReports(
        (prev) =>
          prev?.map((r) =>
            r.targetType === "user" && r.targetUid === target.uid
              ? {
                  ...r,
                  identityUnfinished,
                  target: { ...r.target, displayName: null, photos: [] },
                }
              : r
          ) ?? prev
      );
      setRestricted(
        (prev) =>
          prev?.map((r) =>
            r.uid === target.uid
              ? {
                  ...r,
                  identityUnfinished,
                  displayName: null,
                  hasPhoto: false,
                }
              : r
          ) ?? prev
      );
    } catch (err: unknown) {
      toast.error(moderationError(err, "Removal failed."));
    } finally {
      setRemovingUid(null);
    }
  };

  /* S4e (PR #722): resolveReport callable gains optional `restrictUser`
     param. Admin queue UI gets a third button (Restrict user) alongside
     Dismiss + Hide content. Restricting writes to globalRestrictedUids/
     {targetUid} atomically with the report resolution. */
  const resolveReport = async (
    report: Report,
    hideActivity: boolean,
    restrictUser: boolean = false
  ) => {
    const { reportId } = report;
    // A segment is removed, not hidden: it goes for everyone.
    const hidden = report.targetType === "segment" ? "Removed" : "Hidden";
    setBusyReportId(reportId);
    try {
      const callable = httpsCallable<
        { reportId: string; hideActivity: boolean; restrictUser?: boolean },
        { ok: boolean }
      >(getFirebaseFunctions(), "resolveReport");
      await callable({ reportId, hideActivity, restrictUser });
      const msg =
        report.childSafety && (hideActivity || restrictUser)
          ? `${restrictUser ? "User restricted, and this taken down." : "Taken down."} It’s locked and kept for at least a year.`
          : restrictUser
            ? hideActivity
              ? `${hidden}, user restricted, and resolved.`
              : "User restricted and resolved."
            : hideActivity
              ? `${hidden} and resolved. You can put it back for 30 days.`
              : "Resolved.";
      toast.success(msg);
      // Optimistic: drop the report from the visible list rather
      // than re-fetching every time — the user can tap Refresh
      // for a clean re-read.
      setReports((prev) =>
        prev ? prev.filter((r) => r.reportId !== reportId) : prev
      );
      setWaiting((n) => n - 1);
      if (hideActivity || restrictUser) setListsVersion((v) => v + 1);
      if (restrictUser) void loadRestricted();
    } catch (err: unknown) {
      toast.error(moderationError(err, "Action failed."));
    } finally {
      setBusyReportId(null);
    }
  };

  if (!uid) {
    return (
      <Frame className="pb-8 max-w-md md:max-w-lg">
        <h1 className="text-h1 font-extrabold mb-2">Moderation</h1>
        <p className="text-sm text-muted-foreground">Sign in to continue.</p>
      </Frame>
    );
  }
  if (access === "checking") {
    return (
      <Frame className="pb-8 max-w-md md:max-w-lg">
        <h1 className="text-h1 font-extrabold mb-2">Moderation</h1>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2
            className="size-4 motion-safe:animate-spin"
            aria-hidden="true"
          />
          <span>Checking your account…</span>
        </div>
      </Frame>
    );
  }
  if (access === "unread") {
    return (
      <Closed title="Couldn’t open this page">
        It’s for moderators, and your account couldn’t be checked. Check your
        connection and open it again.
      </Closed>
    );
  }
  if (access === "removed") {
    return (
      <Closed title="You’re no longer a moderator">
        You can’t read reports or act on them any more.
      </Closed>
    );
  }
  if (!allowed) {
    return (
      <Closed title="Not authorised">
        This page is for Tropos moderators only.
      </Closed>
    );
  }

  return (
    <Frame className="pb-[calc(var(--safe-bottom)+1.5rem)] max-w-2xl space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-h1 font-extrabold">Moderation queue</h1>
        <Button variant="secondary" onClick={refresh}>
          Refresh
        </Button>
      </header>

      {error && (
        <div
          role="alert"
          className="text-sm text-destructive-strong font-medium"
        >
          {error}
        </div>
      )}

      {reports === null && !error && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2
            className="size-4 motion-safe:animate-spin"
            aria-hidden="true"
          />
          <span>Loading pending reports…</span>
        </div>
      )}

      {reports && reports.length === 0 && waiting <= 0 && (
        <div className="rounded-2xl border border-border bg-card p-4 text-center">
          <Check className="size-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-sm font-semibold">All clear.</p>
          <p className="text-xs text-muted-foreground mt-1">
            No pending reports.
          </p>
        </div>
      )}

      {reports && waiting > reports.length && (
        <p className="text-sm text-muted-foreground">
          Showing{" "}
          <span className="font-mono tabular-nums">{reports.length}</span> of{" "}
          <span className="font-mono tabular-nums">{waiting}</span> reports, the
          most urgent and the oldest first. Refresh for more.
        </p>
      )}

      {reports && reports.length > 0 && (
        <ul className="space-y-3">
          {reports.map((report) => {
            const busy =
              busyReportId === report.reportId ||
              (removingUid !== null && removingUid === report.targetUid);
            return (
              <li
                key={report.reportId}
                className="rounded-2xl border border-border bg-card p-4 space-y-3"
              >
                <header className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs text-muted-foreground font-semibold">
                      {report.targetType
                        ? TARGET_LABEL[report.targetType]
                        : (report.reportedTargetType ?? "unknown")}{" "}
                      · {reasonText(report)}
                    </p>
                    <p className="text-caption font-mono tabular-nums text-muted-foreground mt-0.5">
                      <ReportAge createdAt={report.createdAt} />
                    </p>
                  </div>
                </header>

                {report.childSafety && (
                  <p className="text-sm font-medium text-warning-strong">
                    {report.subReason !== "Child safety" &&
                      "Someone else reported this for child safety. "}
                    Don’t download or share it. Report it to the National Crime
                    Agency, and take it down here: it’s locked and kept for at
                    least a year, not deleted.
                  </p>
                )}

                <div className="rounded-lg bg-muted/40 px-3 py-2.5">
                  <p className="text-xs text-muted-foreground mb-1">Target</p>
                  <p className="text-sm text-foreground break-words">
                    <TargetWords
                      type={report.targetType}
                      target={report.target}
                    />
                  </p>
                  {report.reportedWords && (
                    <>
                      <p className="text-xs text-muted-foreground mt-2 mb-1">
                        When it was reported
                      </p>
                      <p className="text-sm text-foreground break-words">
                        <TargetWords
                          type={report.targetType}
                          target={report.reportedWords}
                        />
                      </p>
                    </>
                  )}
                  <TargetPhotos
                    target={report.target}
                    reportId={report.reportId}
                    profile={report.targetType === "user"}
                    label={
                      report.targetType === "user"
                        ? "The reported profile’s photo"
                        : "Photos on the reported post"
                    }
                  />
                  {(report.reportedPhotos ?? 0) >
                    targetPhotos(report.target).length && (
                    <p className="text-xs text-muted-foreground mt-1.5">
                      It had {photoCount(report.reportedPhotos!)} when it was
                      reported.
                    </p>
                  )}
                  {report.target?.flagged === true && (
                    <p className="text-micro text-warning-strong mt-1.5 font-medium">
                      Already hidden from everyone but its author
                    </p>
                  )}
                  {report.targetRemoved && (
                    <p className="text-xs text-muted-foreground mt-1.5">
                      {goneLine(report)}
                    </p>
                  )}
                  {report.targetType === "user" && report.targetUid && (
                    <>
                      <p className="mt-1.5 break-all font-mono text-xs text-muted-foreground">
                        {report.targetUid}
                      </p>
                      <Link
                        to={`/user/${report.targetUid}`}
                        className={OPEN_LINK}
                      >
                        Open profile
                      </Link>
                    </>
                  )}
                  {report.targetType === "segment" && report.target && (
                    <>
                      <p className="text-xs text-muted-foreground mt-1.5 break-words">
                        Made by {report.target.authorName ?? "(no name)"}{" "}
                        <span className="font-mono break-all">
                          {report.target.authorId}
                        </span>
                      </p>
                      {report.target.segmentId && (
                        <Link
                          to={`/segment/${report.target.segmentId}`}
                          className={OPEN_LINK}
                        >
                          Open segment
                        </Link>
                      )}
                    </>
                  )}
                </div>

                {report.details && (
                  <div className="rounded-lg bg-muted/40 px-3 py-2.5">
                    <p className="text-xs text-muted-foreground mb-1">
                      Reporter note
                    </p>
                    <p className="text-sm text-foreground break-words">
                      {report.details}
                    </p>
                  </div>
                )}

                {report.targetActionable && !report.targetOwner && (
                  <p className="text-xs text-muted-foreground">
                    {report.writerTold
                      ? "They are told if you act: what you did and why, never who reported it."
                      : "They are not told if you act."}
                  </p>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void resolveReport(report, false)}
                    className="flex-1 min-w-[6rem]"
                  >
                    Dismiss
                  </Button>
                  {!report.targetActionable && (
                    <p className="text-micro text-muted-foreground mt-1.5 basis-full">
                      Target could not be revalidated. Dismiss only; no content
                      action can be applied.
                    </p>
                  )}
                  {report.targetOwner && (
                    <p className="text-micro text-muted-foreground mt-1.5 basis-full">
                      This is the owner’s account. It can’t be restricted, and
                      only the owner can take down what’s on it.
                    </p>
                  )}
                  {canHide(report) && (
                    <Button
                      variant="destructive"
                      disabled={busy}
                      onClick={() => void resolveReport(report, true)}
                      leftIcon={
                        <EyeOff className="size-3.5" aria-hidden="true" />
                      }
                      className="flex-1 min-w-[6rem]"
                    >
                      {report.targetType === "segment"
                        ? "Remove segment"
                        : "Hide content"}
                    </Button>
                  )}
                  {hasIdentity(report) && report.targetUid && (
                    <Button
                      variant="destructive"
                      disabled={busy}
                      onClick={() =>
                        setIdentityTarget({
                          uid: report.targetUid!,
                          reportId: report.reportId,
                          told: report.writerTold === true,
                        })
                      }
                      className="flex-1 min-w-fit px-[16px]"
                    >
                      Remove photo and name
                    </Button>
                  )}
                  {/* Restrict user — writes globalRestrictedUids/{targetUid}
                      atomically with resolution. Gated on targetActionable so
                      a non-revalidated report can never restrict a user. */}
                  {report.targetActionable &&
                    report.targetUid &&
                    !report.targetOwner && (
                      <Button
                        variant="destructive-tinted"
                        disabled={busy}
                        onClick={() => void resolveReport(report, false, true)}
                        aria-label="Restrict user. They can’t post, comment or follow anyone until the restriction is lifted."
                        leftIcon={
                          <UserX className="size-3.5" aria-hidden="true" />
                        }
                        className="flex-1 min-w-[6rem]"
                      >
                        Restrict user
                      </Button>
                    )}
                  {report.identityUnfinished && <RemovalUnfinished />}
                  {report.childSafety &&
                    (canHide(report) || hasIdentity(report)) && (
                      <p className="text-micro text-muted-foreground basis-full">
                        Restrict user takes{" "}
                        {report.targetType === "user" ? "their photo" : "it"}{" "}
                        down too.
                      </p>
                    )}
                  {canHide(report) && report.targetType === "segment" && (
                    <p className="text-micro text-muted-foreground basis-full">
                      Remove segment takes it away for everyone, with every time
                      anyone has on it.
                      {!report.childSafety &&
                        " It can be put back for 30 days."}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <HiddenContent version={listsVersion} />

      <section aria-labelledby="restricted-heading" className="space-y-3 pt-4">
        <SectionHeading id="restricted-heading">
          Restricted accounts
        </SectionHeading>
        {restrictedError && (
          <div
            role="alert"
            className="text-sm text-destructive-strong font-medium"
          >
            {restrictedError}
          </div>
        )}
        {restricted === null && !restrictedError && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2
              className="size-4 motion-safe:animate-spin"
              aria-hidden="true"
            />
            <span>Loading restricted accounts…</span>
          </div>
        )}
        {restricted && restricted.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No account is restricted.
          </p>
        )}
        {restricted && restricted.length > 0 && (
          <ul className="space-y-2">
            {restricted.map((account) => (
              <li
                key={account.uid}
                className="rounded-2xl border border-border bg-card p-4 flex flex-wrap items-center gap-3"
              >
                <div className="flex-1 basis-[12em] min-w-0">
                  <p className="text-sm font-semibold text-foreground break-words">
                    {account.displayName ?? "(no name)"}
                  </p>
                  <p className="text-caption font-mono text-muted-foreground break-all">
                    {account.uid}
                  </p>
                  {account.restrictedAt !== null && (
                    <p className="text-micro text-muted-foreground mt-0.5">
                      Restricted{" "}
                      {formatDayMonthYear(new Date(account.restrictedAt))}
                    </p>
                  )}
                  <Link to={`/user/${account.uid}`} className={OPEN_LINK}>
                    Open profile
                  </Link>
                </div>
                <Button
                  variant="outline"
                  loading={liftingUid === account.uid}
                  onClick={() => setLiftTarget(account)}
                  aria-label={`Lift the restriction on ${account.displayName ?? account.uid}`}
                >
                  Lift
                </Button>
                {(account.displayName ||
                  account.hasPhoto ||
                  account.identityUnfinished) && (
                  <Button
                    variant="destructive-tinted"
                    loading={removingUid === account.uid}
                    onClick={() =>
                      setIdentityTarget({
                        uid: account.uid,
                        told: account.identityTold === true,
                      })
                    }
                    aria-label={`Remove photo and name from ${account.displayName ?? account.uid}`}
                    className="basis-full min-w-fit px-[16px]"
                  >
                    Remove photo and name
                  </Button>
                )}
                {account.identityUnfinished && <RemovalUnfinished />}
              </li>
            ))}
          </ul>
        )}
      </section>

      {access === "owner" && <Moderators version={listsVersion} />}

      <ConfirmDialog
        open={liftTarget !== null}
        title="Lift this restriction?"
        description={`They can post, comment, give props and follow people again straight away. ${toldLine(liftTarget?.restrictionTold)}`}
        confirmLabel="Lift"
        onConfirm={() => {
          if (liftTarget) void lift(liftTarget);
        }}
        onCancel={() => setLiftTarget(null)}
      />
      <ConfirmDialog
        open={identityTarget !== null}
        title="Remove photo and name?"
        description={`Their photo goes, and their profile, posts and comments show “Athlete” instead of the name. They can choose new ones. ${toldLine(identityTarget?.told)}`}
        confirmLabel="Remove"
        destructive
        onConfirm={() => {
          if (identityTarget) void removeIdentity(identityTarget);
        }}
        onCancel={() => setIdentityTarget(null)}
      />
    </Frame>
  );
}
