/**
 * Admin moderation queue page.
 *
 * Hidden behind `VITE_ADMIN_UIDS` (client-side gate) — non-admin
 * users get a 403 placeholder. The actual report fetch goes
 * through the `listPendingReports` callable which re-checks
 * admin via `ADMIN_UIDS` on the server, so a curl-wielding
 * non-admin can't bypass.
 *
 * v1 surface:
 *   - List of pending reports, newest first, capped at 50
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
 *     it reads "Remove segment": the segment goes as its maker's Delete
 *     takes it, with every time anyone has on it. A segment's card names
 *     its maker and links to its page.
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
 *     `listRestrictedUsers` and `liftRestriction` callables, which re-check
 *     admin like the queue's.
 *
 * Out of v1: pagination beyond 50, status filters
 * (pending/resolved), ban-user flow. Each is a small follow-up.
 */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useUid } from "@/lib/auth";
import { goBackOr } from "@/lib/backNavigation";
import { isAdminUid } from "@/lib/adminAuth";
import { activityMediaRef } from "@/lib/activityMedia";
import { getFirebaseFunctions } from "@/lib/firebaseFunctions";
import { useActivityMedia } from "@/hooks/useActivityMedia";
import { httpsCallable } from "firebase/functions";
import { toast } from "@/lib/toast";
import type { ReportCategory, ReportTargetType } from "@/lib/socialApi";
import { REPORT_CATEGORY_OPTIONS } from "@/lib/reportCategories";
import { formatDayMonthYear } from "@/utils/formatters";
import { BackButton } from "@/components/ui/BackButton";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import SectionHeading from "@/components/ui/SectionHeading";
import {
  Loader2,
  ShieldAlert,
  EyeOff,
  Check,
  ImageOff,
  UserX,
} from "lucide-react";

interface ReportTarget {
  authorId?: string;
  authorName?: string | null;
  type?: string;
  caption?: string | null;
  workoutName?: string | null;
  runName?: string | null;
  text?: string | null;
  uid?: string;
  displayName?: string | null;
  activityId?: string;
  visibility?: string | null;
  flagged?: boolean;
  title?: string | null;
  body?: string | null;
  spaceId?: string;
  postId?: string;
  /** A reported segment's name, and its id for the link to its page. */
  name?: string | null;
  segmentId?: string;
  /** A reported post's photos (Soc15 call 2): the addresses of its own
   *  uploads only, resolved by the server (functions/lib/postPhotos.js, and
   *  for a Space post functions/lib/spacePostPhoto.js). A reported
   *  profile's photo, when it has one. */
  photos?: string[];
}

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
  /** A comment deleted since it was reported: `target` holds its words. */
  targetRemoved?: boolean;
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
  /** A Space post reworded since it was reported: what it said then. */
  reportedBody?: string | null;
}

const REASON_LABEL: Record<Report["reason"], string> = {
  spam: "Spam",
  harassment: "Harassment",
  inappropriate: "Inappropriate",
  other: "Other",
};

/** What was reported, for the card header. The target type is a storage
 *  key, not a label. */
const TARGET_LABEL: Record<ReportTargetType, string> = {
  activity: "Activity",
  comment: "Comment",
  user: "Profile",
  space_post: "Space post",
  space_post_comment: "Space comment",
  segment: "Segment",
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
    !!report.targetUid &&
    (!!report.target?.displayName ||
      targetPhotos(report).length > 0 ||
      report.identityUnfinished === true)
  );
}

/** Whose photo and name to remove, and the report it is for, if one. */
interface IdentityTarget {
  uid: string;
  reportId?: string;
}

/** An account under a restriction, as `listRestrictedUsers` returns it. */
interface RestrictedAccount {
  uid: string;
  displayName: string | null;
  hasPhoto: boolean;
  /** A removal of its photo and name stopped part way. */
  identityUnfinished: boolean;
  restrictedAt: number | null;
  lastActionedReport: string | null;
}

/** One read of the restricted accounts through the admin-gated callable. */
async function readRestrictedAccounts(): Promise<RestrictedAccount[]> {
  const callable = httpsCallable<unknown, { restricted: RestrictedAccount[] }>(
    getFirebaseFunctions(),
    "listRestrictedUsers"
  );
  const result = await callable({});
  return result.data.restricted;
}

/** One read of the pending queue through the admin-gated callable. */
async function readPendingReports(): Promise<Report[]> {
  const callable = httpsCallable<unknown, { reports: Report[] }>(
    getFirebaseFunctions(),
    "listPendingReports"
  );
  const result = await callable({});
  return result.data.reports;
}

/** The reported post's photos the page shows: strings from the server's
 *  own list, which takes only the post's own uploads, at most four. */
function targetPhotos(report: Report): string[] {
  const photos = report.target?.photos;
  if (!Array.isArray(photos)) return [];
  return photos
    .filter(
      (url): url is string =>
        typeof url === "string" && url.startsWith("https://")
    )
    .slice(0, 4);
}

/** One of them, opening whole in a new tab. A session post's photo is read
 *  through the report (`readReportedActivityMedia`); a Space post's is a
 *  link that shows itself. */
function ReportedPhoto({
  url,
  reportId,
  alt,
}: {
  url: string;
  reportId: string;
  alt: string;
}) {
  const checked = activityMediaRef(url) !== null;
  const { ref, onError, failed, ...read } = useActivityMedia(
    checked ? url : null,
    reportId
  );
  const src = checked ? read.src : url;
  return (
    <span
      ref={ref}
      role={src ? undefined : "img"}
      aria-label={src ? undefined : alt}
      className="grid aspect-square place-items-center overflow-hidden rounded-lg bg-muted"
    >
      {src ? (
        <a href={src} target="_blank" rel="noreferrer" className="size-full">
          <img
            src={src}
            alt={alt}
            loading="lazy"
            decoding="async"
            onError={onError}
            className="size-full object-cover"
          />
        </a>
      ) : (
        failed && (
          <ImageOff
            aria-hidden="true"
            className="size-5 text-muted-foreground"
          />
        )
      )}
    </span>
  );
}

function targetPreview(report: Report): ReactNode {
  const t = report.target;
  if (!t) return "(target unavailable)";
  if (
    report.targetType === "comment" ||
    report.targetType === "space_post_comment"
  )
    return t.text || "(empty comment)";
  if (report.targetType === "user") return t.displayName || "(user)";
  // A Space post can have both, and the body is what was written: the
  // moderator reads the post as its readers did.
  if (report.targetType === "space_post") {
    if (!t.title || !t.body) return t.title || t.body || "(empty post)";
    return (
      <>
        <span className="block font-medium">{t.title}</span>
        <span className="block">{t.body}</span>
      </>
    );
  }
  if (report.targetType === "segment") return t.name || "(segment)";
  return (
    t.caption ||
    t.workoutName ||
    t.runName ||
    `(${t.type || "activity"} with no caption)`
  );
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
  const [error, setError] = useState<string | null>(null);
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

  const isAdmin = isAdminUid(uid);

  // Commits only when the read settles. The mount needs nothing cleared
  // first: `reports` starts null and `error` empty, which is the loading
  // state. Refresh clears them itself before calling this.
  const loadReports = useCallback(
    () =>
      readPendingReports().then(setReports, (err: unknown) => {
        const message =
          err instanceof Error ? err.message : "Failed to load reports.";
        setError(message);
      }),
    []
  );

  const refreshReports = () => {
    setError(null);
    setReports(null);
    void loadReports();
  };

  useEffect(() => {
    if (!isAdmin) return;
    void loadReports();
  }, [isAdmin, loadReports]);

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
            err instanceof Error
              ? err.message
              : "Failed to load restricted accounts."
          );
        }
      ),
    []
  );

  useEffect(() => {
    if (!isAdmin) return;
    void loadRestricted();
  }, [isAdmin, loadRestricted]);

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
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Lift failed.");
    } finally {
      setLiftingUid(null);
    }
  };

  const removeIdentity = async (target: IdentityTarget) => {
    setIdentityTarget(null);
    setRemovingUid(target.uid);
    try {
      const callable = httpsCallable<
        IdentityTarget,
        { ok: boolean; removed: boolean; finished: boolean }
      >(getFirebaseFunctions(), "removeProfileIdentity");
      const { data } = await callable(target);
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
      toast.error(err instanceof Error ? err.message : "Removal failed.");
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
      const msg = restrictUser
        ? hideActivity
          ? `${hidden}, user restricted, and resolved.`
          : "User restricted and resolved."
        : hideActivity
          ? `${hidden} and resolved.`
          : "Resolved.";
      toast.success(msg);
      // Optimistic: drop the report from the visible list rather
      // than re-fetching every time — the user can tap Refresh
      // for a clean re-read.
      setReports((prev) =>
        prev ? prev.filter((r) => r.reportId !== reportId) : prev
      );
      if (restrictUser) void loadRestricted();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Action failed.";
      toast.error(message);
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
  if (!isAdmin) {
    return (
      <Frame className="pb-8 max-w-md md:max-w-lg space-y-2">
        <div className="rounded-2xl border border-border bg-card p-4 text-center">
          <ShieldAlert className="size-8 text-muted-foreground mx-auto mb-3" />
          <h1 className="text-h1 font-extrabold">Not authorised</h1>
          <p className="text-sm text-muted-foreground mt-2">
            This page is for Tropos moderators only.
          </p>
        </div>
      </Frame>
    );
  }

  return (
    <Frame className="pb-6 max-w-2xl space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-h1 font-extrabold">Moderation queue</h1>
        <Button variant="secondary" onClick={refreshReports}>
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

      {reports && reports.length === 0 && (
        <div className="rounded-2xl border border-border bg-card p-4 text-center">
          <Check className="size-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-sm font-semibold">All clear.</p>
          <p className="text-xs text-muted-foreground mt-1">
            No pending reports.
          </p>
        </div>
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
                      {report.createdAt
                        ? new Date(report.createdAt).toISOString()
                        : "(unknown date)"}
                    </p>
                  </div>
                </header>

                <div className="rounded-lg bg-muted/40 px-3 py-2.5">
                  <p className="text-xs text-muted-foreground mb-1">Target</p>
                  <p className="text-sm text-foreground break-words">
                    {targetPreview(report)}
                  </p>
                  {report.reportedBody && (
                    <>
                      <p className="text-xs text-muted-foreground mt-2 mb-1">
                        When it was reported
                      </p>
                      <p className="text-sm text-foreground break-words">
                        {report.reportedBody}
                      </p>
                    </>
                  )}
                  {targetPhotos(report).length > 0 && (
                    <ul
                      aria-label={
                        report.targetType === "user"
                          ? "The reported profile’s photo"
                          : "Photos on the reported post"
                      }
                      className="mt-2 grid grid-cols-4 gap-2"
                    >
                      {targetPhotos(report).map((url, i, all) => (
                        <li key={url}>
                          <ReportedPhoto
                            url={url}
                            reportId={report.reportId}
                            alt={
                              report.targetType === "user"
                                ? "Reported profile photo"
                                : `Reported post, ${i + 1} of ${all.length}`
                            }
                          />
                        </li>
                      ))}
                    </ul>
                  )}
                  {report.target?.flagged === true && (
                    <p className="text-micro text-warning-strong mt-1.5 font-medium">
                      Already flagged by auto-filter
                    </p>
                  )}
                  {report.targetRemoved && (
                    <p className="text-xs text-muted-foreground mt-1.5">
                      This comment has been deleted. These are the words it was
                      reported for.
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
                  {report.targetActionable && report.targetUid && (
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
                  {canHide(report) && report.targetType === "segment" && (
                    <p className="text-micro text-muted-foreground basis-full">
                      Remove segment deletes it for everyone, with every time
                      anyone has on it, as its maker’s Delete does.
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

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
                    onClick={() => setIdentityTarget({ uid: account.uid })}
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

      <ConfirmDialog
        open={liftTarget !== null}
        title="Lift this restriction?"
        description="They can post, comment, give props and follow people again straight away."
        confirmLabel="Lift"
        onConfirm={() => {
          if (liftTarget) void lift(liftTarget);
        }}
        onCancel={() => setLiftTarget(null)}
      />
      <ConfirmDialog
        open={identityTarget !== null}
        title="Remove photo and name?"
        description="Their photo is deleted. Their profile, posts and comments show “Athlete” instead of the name. They can choose new ones."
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
