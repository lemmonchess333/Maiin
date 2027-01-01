/**
 * Space post composer (Spc1 PR3) — title + body + optional attached
 * logged session, in the shared BottomSheet. Members only (the rules
 * enforce membership server-side; the entry button is join-gated).
 *
 * The attachment is a DENORMALISED SNAPSHOT captured at post time
 * (feed idiom — render without follow-up reads): a workout carries
 * volume/exercise-count/muscle categories, a run carries
 * distance/pace/route (route downsampled to bound doc size). Photo
 * attach arrives with the PR4 storage slice.
 *
 * The word filter here says so before the tap; the server reads the words
 * again and writes the post only if they pass (`publishSpacePost`). So a
 * post needs a connection, and the draft stays in the sheet until it is up.
 *
 * Given `editing`, the sheet edits a post instead (the card's Edit post):
 * its words and nothing else, so the title, photo and session are not
 * offered.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, ChevronDown, Globe, Users, X } from "lucide-react";
import { AccountChangedError, isAccount } from "@/lib/accountCall";
import { LiftIcon, RunIcon } from "@/components/icons/TroposIcons";
import { useAuth } from "@/lib/auth";
import { haptic } from "@/lib/haptic";
import { toast } from "@/lib/toast";
import { logger } from "@/lib/logger";
import { OBJECTIONABLE_POST_MESSAGE } from "@/lib/objectionableMessages";
import { useWordFilter } from "@/hooks/useWordFilter";
import { uploadSpacePostPhoto } from "@/lib/spacePhotoUpload";
import { PhotoRefusedError } from "@/lib/photoScreen";
import { BottomSheet } from "@/components/ui/BottomSheet";
import SustainedOfflineBanner from "@/components/ui/SustainedOfflineBanner";
import { Button } from "@/components/ui/Button";
import { spaceEditorialImage } from "@/lib/editorialImages";
import { spaceDef } from "./spaceDefs";
import SpaceWorkoutSummary from "./SpaceWorkoutSummary";
import { useEmailVerificationGate } from "@/hooks/useEmailVerificationGate";
import {
  isRestrictedRefusal,
  showRestrictedToast,
} from "@/lib/accountRestriction";
import VerifyEmailNotice from "@/components/social/VerifyEmailNotice";
import RestrictedNotice from "@/components/social/RestrictedNotice";
import { useRestrictedStatus } from "@/hooks/useRestrictedStatus";
import { usePrivacyZones } from "@/hooks/usePrivacyZones";
import { ROUTE_WITHHELD_NOTE } from "@/lib/privacyZones";
import { recentSessionDay, type RecentSession } from "./useRecentSessions";
import { spacePostSnapshot } from "./spacePostSnapshot";
import {
  editSpacePost,
  isSpacePostStale,
  newSpacePostId,
  publishSpacePost,
  spacePostFailure,
  type SpacePostEdited,
} from "./publishSpacePost";
import { workoutCircuit } from "@/features/circuit/savedCircuit";
import { distanceLabel } from "@/lib/runLabels";
import type { DistanceUnit } from "@/lib/distanceUnits";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { IconButton } from "@/components/ui/IconButton";

const TITLE_MAX = 120;
const BODY_MAX = 4000;
const SESSIONS_PREVIEW_LIMIT = 3;
const NO_SESSIONS: RecentSession[] = [];

/** The post being edited, and what the page does about it. */
export interface SpacePostEditing {
  postId: string;
  /** Its words as the page shows them. */
  body: string;
  onEdited: (now: SpacePostEdited) => void;
  /** It was changed or deleted elsewhere: read it again. */
  onStale: () => void;
}

function attachableLabel(a: RecentSession, unit: DistanceUnit): string {
  if (a.kind === "run") {
    return `${distanceLabel(a.run.distance, unit)} run`;
  }
  // A circuit (Circ1) has no exercises: its name says what it was.
  const circuit = workoutCircuit(a.workout);
  if (circuit) return circuit.name;
  const names = a.workout.exercises
    .slice(0, 2)
    .map((e) => e.exerciseName)
    .join(", ");
  return `${names}${a.workout.exercises.length > 2 ? "…" : ""}`;
}

function PhotoPreview({ file }: { file: File }) {
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    if (ref.current) ref.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return (
    <img
      ref={ref}
      className="w-full max-h-64 object-cover"
      alt="Attachment preview"
    />
  );
}

export default function SpacePostComposer({
  spaceId,
  open,
  onOpenChange,
  onPosted,
  destinations,
  onChooseSpace,
  initialPhoto,
  showSessions = false,
  sessions = NO_SESSIONS,
  attachLatest = false,
  editing,
}: {
  spaceId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPosted?: () => void;
  /** Only the joined feed offers a choice. A Space's own composer stays pinned. */
  destinations?: string[];
  onChooseSpace?: (id: string) => void;
  initialPhoto?: File;
  showSessions?: boolean;
  /** The caller's recent sessions, newest first (`useRecentSessions`). */
  sessions?: RecentSession[];
  /** Start with the newest of `sessions` attached — the empty space's
   *  "Share your last session" opens the composer this way. The user can
   *  remove it or pick another; either choice sticks for this draft. */
  attachLatest?: boolean;
  /** Edit this post rather than write a new one. */
  editing?: SpacePostEditing;
}) {
  const { user, profile } = useAuth();
  const gate = useEmailVerificationGate(user);
  const { isRestricted } = useRestrictedStatus(user?.uid);
  const unit = useDistanceUnit();
  const privacy = usePrivacyZones();
  // A run's route goes up only once the privacy zones are known: while they
  // load, or after they fail, the post goes without it, as a run shared to
  // the feed does.
  const routeWithheld = privacy.loading || privacy.error;
  const [title, setTitle] = useState("");
  const [body, setBody] = useState(editing?.body ?? "");
  /* The words the editor opened with. The page may read the post again
     behind the sheet, and an edit is made to what the author saw. */
  const [openedWith] = useState(body);
  const [picked, setPicked] = useState<RecentSession | null>(null);
  /* Set once the user removes the session attachLatest put there, so the
     latest does not reattach itself on the next render. */
  const [latestRemoved, setLatestRemoved] = useState(false);
  const [showAllSessions, setShowAllSessions] = useState(false);
  const [busy, setBusy] = useState(false);
  const [photoFile, pickPhoto] = useState<File | null>(initialPhoto ?? null);
  const [choosingSession, setChoosingSession] = useState(showSessions);
  const postRef = useRef<{
    draft: string;
    postId: string;
    photo: File | null;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const destination = spaceDef(spaceId);
  const image = spaceEditorialImage(spaceId);
  const canChoose =
    destinations && onChooseSpace && (destinations.length > 1 || !spaceId);
  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setLatestRemoved(false);
      setShowAllSessions(false);
    }
    onOpenChange(next);
  };

  /* Derived rather than copied into state: the sessions load after the
     sheet opens, and the latest one should appear when they arrive. */
  const attached =
    picked ?? (attachLatest && !latestRemoved ? (sessions[0] ?? null) : null);

  const workoutPreview = useMemo(
    () =>
      attached?.kind === "workout"
        ? spacePostSnapshot(attached, { keepRouteEnds: false, zones: null })
        : null,
    [attached]
  );
  const removeSession = () => {
    setPicked(null);
    setLatestRemoved(true);
    setChoosingSession(true);
  };

  // The word filter loads as the sheet opens; posting waits for it.
  const wordFilter = useWordFilter(open);
  const profane =
    !!wordFilter &&
    (wordFilter.containsProfanity(title) || wordFilter.containsProfanity(body));
  // Space posts are public content: the rules refuse an unverified email
  // and a restricted account (S4e), so the action is held here and the
  // notice below says why.
  const canPost =
    !!spaceId &&
    (!destinations || destinations.includes(spaceId)) &&
    body.trim().length > 0 &&
    !(editing && body.trim() === openedWith.trim()) &&
    !!wordFilter &&
    !profane &&
    !busy &&
    !gate.needsVerification &&
    !isRestricted;

  const submit = async () => {
    if (!user || !canPost) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      haptic("error");
      toast.error(
        "Posts need a connection. Try again when you’re back online."
      );
      return;
    }
    setBusy(true);
    if (editing) {
      try {
        const now = await editSpacePost(user.uid, {
          spaceId,
          postId: editing.postId,
          body: body.trim(),
          previousBody: openedWith,
        });
        haptic("light");
        toast.success("Post updated");
        onOpenChange(false);
        editing.onEdited(now);
      } catch (err) {
        if (err instanceof AccountChangedError) return;
        haptic("error");
        logger.warn("[SpacePostComposer] edit not saved", err);
        if (isRestrictedRefusal(err)) showRestrictedToast();
        else
          toast.error(
            spacePostFailure(err, "Couldn’t save your changes. Try again.")
          );
        if (isSpacePostStale(err)) editing.onStale();
      } finally {
        setBusy(false);
      }
      return;
    }
    /* Photo uploads FIRST — it's core post content (unlike the diary's
       enhancement posture), so a failed upload keeps the sheet open
       with the draft intact instead of posting half a post. */
    let photoUrl: string | null = null;
    if (photoFile) {
      try {
        photoUrl = await uploadSpacePostPhoto(user.uid, photoFile);
      } catch (error) {
        setBusy(false);
        if (!isAccount(user.uid)) return;
        haptic("error");
        toast.error(
          error instanceof PhotoRefusedError
            ? error.message
            : "Couldn’t upload the photo. Try again, or remove it to post without it."
        );
        return;
      }
    }
    const words = {
      ...(title.trim() ? { title: title.trim() } : {}),
      body: body.trim(),
      ...(attached
        ? {
            activity: spacePostSnapshot(attached, {
              keepRouteEnds: profile?.hideSharedRouteEnds === false,
              zones: routeWithheld ? null : privacy.zones,
            }),
          }
        : {}),
    };
    // The session by its name, not by what is sent of it: a zone's cut
    // falls a little differently each time it is made (`applyPrivacyZones`),
    // and the same post sent again must be the same post.
    const session =
      attached &&
      (attached.kind === "run" ? attached.run.id : attached.workout.id);
    const draft = JSON.stringify([spaceId, words.title, words.body, session]);
    if (
      postRef.current?.draft !== draft ||
      postRef.current.photo !== photoFile
    ) {
      postRef.current = {
        draft,
        photo: photoFile,
        postId: newSpacePostId(spaceId),
      };
    }
    try {
      await publishSpacePost(user.uid, {
        spaceId,
        postId: postRef.current.postId,
        ...words,
        ...(photoUrl ? { photoUrl } : {}),
      });
      haptic("light");
      toast.success("Posted");
      postRef.current = null;
      setTitle("");
      setBody("");
      setPicked(null);
      setLatestRemoved(false);
      pickPhoto(null);
      onOpenChange(false);
      onPosted?.();
    } catch (err) {
      if (err instanceof AccountChangedError) return;
      haptic("error");
      logger.warn("[SpacePostComposer] post not made", err);
      if (isRestrictedRefusal(err)) showRestrictedToast();
      else toast.error(spacePostFailure(err, "Couldn’t post. Try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={handleOpenChange}
      title={editing ? "Edit post" : "New post"}
    >
      {/* Scrollable form body above a sticky submit footer so "Post to space"
          is always visible regardless of photo previews or session rows. */}
      <div className="px-[16px] pb-4 space-y-4 overflow-y-auto min-h-0 flex-1">
        {/* A composer opened while already offline gets no 30s grace: its
            own mount is the first chance to say what will happen. */}
        <SustainedOfflineBanner thresholdMs={0} bannerKey="space-post-offline">
          Posts need a connection. Try again when you’re back online.
        </SustainedOfflineBanner>
        {!editing && (
          <>
            <div className="flex items-center gap-[12px] border-b border-border/50 pb-3">
              {image ? (
                <img
                  alt=""
                  className="size-12 shrink-0 rounded-xl object-cover"
                  src={image}
                />
              ) : (
                <Users
                  aria-hidden
                  className="size-7 shrink-0 text-muted-foreground"
                />
              )}
              <div className="min-w-0">
                <div className="relative flex items-center gap-1 font-semibold text-body rounded-lg focus-within:ring-2 focus-within:ring-primary">
                  <span className="break-words min-w-0">
                    {destination?.name ??
                      (spaceId ? "Space" : "Choose a Space")}
                  </span>
                  {canChoose && (
                    <>
                      <ChevronDown className="size-4 shrink-0" aria-hidden />
                      <select
                        aria-label="Post destination"
                        className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-full min-h-[44px] w-full opacity-0"
                        value={spaceId}
                        disabled={busy}
                        onChange={(event) => onChooseSpace(event.target.value)}
                      >
                        <option value="" disabled>
                          Choose a Space
                        </option>
                        {destinations.map((id) => (
                          <option key={id} value={id}>
                            {spaceDef(id)?.name ?? id}
                          </option>
                        ))}
                      </select>
                    </>
                  )}
                </div>
                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Globe className="size-3.5 shrink-0" aria-hidden />
                  Visible to everyone on Tropos
                </p>
              </div>
            </div>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value.slice(0, TITLE_MAX))}
              placeholder="Title (optional)"
              aria-label="Post title"
              className="block w-full bg-transparent text-h3 font-bold placeholder:text-muted-foreground rounded-md focus-visible:ring-2 focus-visible:ring-primary"
              disabled={busy}
            />
          </>
        )}
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value.slice(0, BODY_MAX))}
          placeholder="Write a post…"
          disabled={busy}
          aria-label="Post body"
          rows={4}
          className="block w-full resize-none bg-transparent text-body placeholder:text-muted-foreground rounded-md focus-visible:ring-2 focus-visible:ring-primary"
        />
        {profane && (
          <p
            className="text-xs"
            style={{ color: "hsl(var(--warning-strong))" }}
          >
            {OBJECTIONABLE_POST_MESSAGE}
          </p>
        )}

        {/* Photo attach — hidden input, Button trigger, preview with
            remove. accept="image/*" surfaces camera + library on iOS. */}
        {!editing && (
          <fieldset disabled={busy} className="min-w-0 space-y-3">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              aria-hidden
              tabIndex={-1}
              onChange={(e) => {
                pickPhoto(e.target.files?.[0] ?? null);
                e.target.value = "";
              }}
            />
            {photoFile && (
              <div className="relative rounded-xl overflow-hidden">
                <PhotoPreview file={photoFile} />
                <IconButton
                  onClick={() => pickPhoto(null)}
                  aria-label="Remove photo"
                  icon={<X />}
                  className="absolute top-2 right-2 rounded-full bg-card/90 hover:bg-card"
                />
              </div>
            )}
            {attached &&
              (workoutPreview ? (
                <SpaceWorkoutSummary
                  activity={workoutPreview}
                  label={attachableLabel(attached, unit)}
                  day={recentSessionDay(attached)}
                  onRemove={removeSession}
                />
              ) : (
                <div className="flex items-center gap-2 p-3 rounded-xl bg-card surface-flat">
                  <RunIcon className="size-5 shrink-0 text-running" />
                  <span className="flex-1 text-sm font-medium break-words min-w-0">
                    {attachableLabel(attached, unit)}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {recentSessionDay(attached)}
                  </span>
                  <IconButton
                    onClick={removeSession}
                    aria-label="Remove attached session"
                    icon={<X />}
                    className="-m-2"
                  />
                </div>
              ))}
            {attached?.kind === "run" &&
              !!attached.run.routePreview?.length &&
              routeWithheld && (
                <p className="text-xs text-muted-foreground">
                  {ROUTE_WITHHELD_NOTE}
                </p>
              )}
            <div className="flex flex-wrap items-center gap-x-[24px] border-t border-border/50 pt-2">
              {!photoFile && (
                <button
                  type="button"
                  className="inline-flex min-h-[44px] items-center gap-2 text-sm font-medium"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Camera className="size-4" aria-hidden />
                  Add a photo
                </button>
              )}
              {sessions.length > 0 && (
                <button
                  type="button"
                  className="inline-flex min-h-[44px] items-center gap-2 text-sm font-medium"
                  aria-expanded={choosingSession}
                  onClick={() => setChoosingSession((value) => !value)}
                >
                  <LiftIcon className="size-4 text-lifting" aria-hidden />
                  {attached ? "Change session" : "Attach a session"}
                </button>
              )}
            </div>
            {choosingSession && (
              <div className="space-y-2">
                {!sessions.length && (
                  <p className="text-sm text-muted-foreground">
                    No recent sessions to attach.
                  </p>
                )}
                {(showAllSessions
                  ? sessions
                  : sessions.slice(0, SESSIONS_PREVIEW_LIMIT)
                ).map((a, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setPicked(a);
                      setChoosingSession(false);
                    }}
                    className="w-full min-h-[44px] flex items-center gap-2 p-3 rounded-xl bg-muted/40 hover:bg-muted/70 text-left transition-colors"
                  >
                    {a.kind === "run" ? (
                      <RunIcon className="size-5 shrink-0 text-running" />
                    ) : (
                      <LiftIcon className="size-5 shrink-0 text-lifting" />
                    )}
                    <span className="flex-1 text-sm text-foreground truncate">
                      {attachableLabel(a, unit)}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {recentSessionDay(a)}
                    </span>
                  </button>
                ))}
                {sessions.length > SESSIONS_PREVIEW_LIMIT && (
                  <Button
                    variant="ghost"
                    fullWidth
                    className="text-xs text-muted-foreground"
                    onClick={() => setShowAllSessions((v) => !v)}
                  >
                    {showAllSessions
                      ? "Show fewer sessions"
                      : `Show ${sessions.length - SESSIONS_PREVIEW_LIMIT} more ${
                          sessions.length - SESSIONS_PREVIEW_LIMIT === 1
                            ? "session"
                            : "sessions"
                        }`}
                  </Button>
                )}
              </div>
            )}
          </fieldset>
        )}

        {isRestricted ? (
          <RestrictedNotice />
        ) : (
          gate.needsVerification && (
            <VerifyEmailNotice onRecheck={gate.recheck} />
          )
        )}
      </div>
      <div className="shrink-0 border-t border-border/40 px-4 pt-3 pb-5 bg-background">
        <Button
          variant="primary"
          fullWidth
          onClick={submit}
          loading={busy}
          disabled={!canPost}
        >
          {editing
            ? "Save"
            : !spaceId
              ? "Choose a Space"
              : destination
                ? `Post to ${destination.name}`
                : "Post to space"}
        </Button>
      </div>
    </BottomSheet>
  );
}
