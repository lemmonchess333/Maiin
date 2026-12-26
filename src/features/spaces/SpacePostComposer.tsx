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
 * Profanity check is client-side UX only, same posture as CommentSheet;
 * report/block + official moderation delete are the real teeth.
 */
import { useEffect, useRef, useState } from "react";
import { collection, serverTimestamp } from "firebase/firestore";
import { Camera, Dumbbell, Footprints, X } from "lucide-react";
import { db } from "@/lib/firebase";
import { addDocGuarded } from "@/lib/firestoreWrite";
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
import SectionLabel from "@/components/ui/SectionLabel";
import { THEME } from "@/lib/theme";
import { useEmailVerificationGate } from "@/hooks/useEmailVerificationGate";
import { needsEmailVerification } from "@/lib/emailVerificationGate";
import VerifyEmailNotice from "@/components/social/VerifyEmailNotice";
import RestrictedNotice from "@/components/social/RestrictedNotice";
import { useRestrictedStatus } from "@/hooks/useRestrictedStatus";
import { usePrivacyZones } from "@/hooks/usePrivacyZones";
import { ROUTE_WITHHELD_NOTE } from "@/lib/privacyZones";
import { recentSessionDay, type RecentSession } from "./useRecentSessions";
import { spacePostSnapshot } from "./spacePostSnapshot";
import { workoutCircuit } from "@/features/circuit/savedCircuit";
import { distanceLabel } from "@/lib/runLabels";
import type { DistanceUnit } from "@/lib/distanceUnits";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { IconButton } from "@/components/ui/IconButton";

const TITLE_MAX = 120;
const BODY_MAX = 4000;
const SESSIONS_PREVIEW_LIMIT = 3;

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

export default function SpacePostComposer({
  spaceId,
  open,
  onOpenChange,
  onPosted,
  sessions,
  attachLatest = false,
}: {
  spaceId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPosted: () => void;
  /** The caller's recent sessions, newest first (`useRecentSessions`). */
  sessions: RecentSession[];
  /** Start with the newest of `sessions` attached — the empty space's
   *  "Share your last session" opens the composer this way. The user can
   *  remove it or pick another; either choice sticks for this draft. */
  attachLatest?: boolean;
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
  const [body, setBody] = useState("");
  const [picked, setPicked] = useState<RecentSession | null>(null);
  /* Set once the user removes the session attachLatest put there, so the
     latest does not reattach itself on the next render. */
  const [latestRemoved, setLatestRemoved] = useState(false);
  const [showAllSessions, setShowAllSessions] = useState(false);
  const [busy, setBusy] = useState(false);
  /* Photo attach (Spc1 PR4 — the operator's Runna-parity amendment).
     Preview via object URL, revoked on remove/replace/unmount. */
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const photoPreviewRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const pickPhoto = (file: File | null) => {
    setPhotoPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      const next = file ? URL.createObjectURL(file) : null;
      photoPreviewRef.current = next;
      return next;
    });
    setPhotoFile(file);
    if (!file && fileInputRef.current) fileInputRef.current.value = "";
  };

  useEffect(
    () => () => {
      if (photoPreviewRef.current) URL.revokeObjectURL(photoPreviewRef.current);
    },
    []
  );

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

  // The word filter loads as the sheet opens; posting waits for it.
  const wordFilter = useWordFilter(open);
  const profane =
    !!wordFilter &&
    (wordFilter.containsProfanity(title) || wordFilter.containsProfanity(body));
  // Space posts are public content: the rules refuse an unverified email
  // and a restricted account (S4e), so the action is held here and the
  // notice below says why.
  const canPost =
    body.trim().length > 0 &&
    !!wordFilter &&
    !profane &&
    !busy &&
    !gate.needsVerification &&
    !isRestricted;

  const submit = async () => {
    if (!user || !canPost) return;
    // Offline, an awaited Firestore write never settles (the SDK parks it
    // until the server answers) and a photo cannot upload at all. A
    // text-only post is committed to the local cache at call time and
    // replays on reconnect, so it counts as posted; a photo post is held
    // with the draft intact.
    const offline =
      typeof navigator !== "undefined" && navigator.onLine === false;
    if (offline && photoFile) {
      haptic("error");
      toast.error(
        "Photos need a connection. Remove the photo to post now, or try again when you’re back online."
      );
      return;
    }
    setBusy(true);
    /* Photo uploads FIRST — it's core post content (unlike the diary's
       enhancement posture), so a failed upload keeps the sheet open
       with the draft intact instead of posting half a post. */
    let photoUrl: string | null = null;
    if (photoFile) {
      try {
        photoUrl = await uploadSpacePostPhoto(user.uid, photoFile);
      } catch (error) {
        haptic("error");
        toast.error(
          error instanceof PhotoRefusedError
            ? error.message
            : "Couldn’t upload the photo. Try again, or remove it to post without it."
        );
        setBusy(false);
        return;
      }
    }
    const write = addDocGuarded(collection(db, "spaces", spaceId, "posts"), {
      authorId: user.uid,
      authorName: profile?.displayName || "Athlete",
      /* Only include when it's a real URL — a null photoURL (profile
         without an avatar) fails the rules' `is string` check;
         stripUndefined only strips undefined, not null. */
      ...(profile?.photoURL ? { authorPhotoURL: profile.photoURL } : {}),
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
      ...(photoUrl ? { photoUrl } : {}),
      likeCount: 0,
      commentCount: 0,
      createdAt: serverTimestamp(),
    });
    const finish = (message: string) => {
      haptic("light");
      toast.success(message);
      setTitle("");
      setBody("");
      setPicked(null);
      setLatestRemoved(false);
      pickPhoto(null);
      onOpenChange(false);
      onPosted();
    };
    if (offline) {
      write.catch((err) =>
        logger.warn("[SpacePostComposer] queued post rejected", err)
      );
      finish("Post saved. It will go up when you reconnect.");
      setBusy(false);
      return;
    }
    try {
      await write;
      finish("Posted");
    } catch (err) {
      haptic("error");
      // The rules refuse someone who has not joined and someone unverified
      // alike, and the gate lets the second through while the launch is still
      // checking the account. Anything else is not about the Space.
      const notJoined =
        (err as { code?: unknown } | null)?.code === "permission-denied" &&
        !needsEmailVerification(user);
      toast.error(
        notJoined
          ? "Couldn’t post. Check you’ve joined the space."
          : "Couldn’t post. Try again."
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet open={open} onOpenChange={handleOpenChange} title="New post">
      {/* Scrollable form body above a sticky submit footer so "Post to space"
          is always visible regardless of photo previews or session rows. */}
      <div className="px-4 pb-4 space-y-4 overflow-y-auto min-h-0 flex-1">
        {/* A composer opened while already offline gets no 30s grace: its
            own mount is the first chance to say what will happen. */}
        <SustainedOfflineBanner thresholdMs={0} bannerKey="space-post-offline">
          Text posts save offline and go up when you reconnect. Photos need a
          connection.
        </SustainedOfflineBanner>
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value.slice(0, TITLE_MAX))}
          placeholder="Title (optional)"
          aria-label="Post title"
          className="ds-input text-sm font-semibold"
        />
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value.slice(0, BODY_MAX))}
          placeholder="Share something with the space…"
          aria-label="Post body"
          rows={4}
          className="ds-input resize-none text-sm leading-snug"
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
        <div className="space-y-2">
          <SectionLabel>Photo</SectionLabel>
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
          {photoPreview ? (
            <div className="relative rounded-xl overflow-hidden">
              <img
                src={photoPreview}
                alt="Attachment preview"
                className="w-full max-h-64 object-cover"
              />
              <IconButton
                onClick={() => pickPhoto(null)}
                aria-label="Remove photo"
                icon={<X />}
                className="absolute top-2 right-2 rounded-full bg-card/90 hover:bg-card"
              />
            </div>
          ) : (
            <Button
              variant="secondary"
              fullWidth
              leftIcon={<Camera className="size-4" />}
              onClick={() => fileInputRef.current?.click()}
            >
              Add a photo
            </Button>
          )}
        </div>

        {/* Attach a recent session */}
        {sessions.length > 0 && (
          <div className="space-y-2">
            <SectionLabel>Attach a session</SectionLabel>
            {attached ? (
              <div className="flex items-center gap-2 p-3 rounded-xl bg-muted/60">
                {attached.kind === "run" ? (
                  <Footprints
                    className="size-4 shrink-0"
                    style={{ color: THEME.running }}
                  />
                ) : (
                  <Dumbbell
                    className="size-4 shrink-0"
                    style={{ color: THEME.lifting }}
                  />
                )}
                <span className="flex-1 text-sm font-medium text-foreground truncate">
                  {attachableLabel(attached, unit)}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {recentSessionDay(attached)}
                </span>
                <IconButton
                  onClick={() => {
                    setPicked(null);
                    setLatestRemoved(true);
                  }}
                  aria-label="Remove attached session"
                  icon={<X />}
                  className="-m-2 text-muted-foreground hover:text-foreground"
                />
              </div>
            ) : (
              <div className="space-y-2">
                {(showAllSessions
                  ? sessions
                  : sessions.slice(0, SESSIONS_PREVIEW_LIMIT)
                ).map((a, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setPicked(a)}
                    className="w-full min-h-[44px] flex items-center gap-2 p-3 rounded-xl bg-muted/40 hover:bg-muted/70 text-left transition-colors"
                  >
                    {a.kind === "run" ? (
                      <Footprints
                        className="size-4 shrink-0"
                        style={{ color: THEME.running }}
                      />
                    ) : (
                      <Dumbbell
                        className="size-4 shrink-0"
                        style={{ color: THEME.lifting }}
                      />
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
            {attached?.kind === "run" &&
              !!attached.run.routePreview?.length &&
              routeWithheld && (
                <p className="text-xs text-muted-foreground">
                  {ROUTE_WITHHELD_NOTE}
                </p>
              )}
          </div>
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
          Post to space
        </Button>
      </div>
    </BottomSheet>
  );
}
