import RouteScene from "./RouteScene";
import { useEffect, useState } from "react";
import { Users, Globe, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { haptic } from "@/lib/haptic";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { useEmailVerificationGate } from "@/hooks/useEmailVerificationGate";
import { useAuthActions, useAuthUser, useUid } from "@/lib/auth";
import { postActivity } from "@/lib/socialApi";
import { CAPTION_MAX } from "@/lib/activityPost";
import { recordSharedActivity } from "@/lib/sessionDelete";
import { useWordFilter } from "@/hooks/useWordFilter";
import VerifyEmailNotice from "./VerifyEmailNotice";
import RestrictedNotice from "./RestrictedNotice";
import { useRestrictedStatus } from "@/hooks/useRestrictedStatus";
import {
  subscribeShareComposer,
  resolveCompose,
  drainQueue,
  type ShareType,
  type ShareVisibility,
  type ActivityPreview,
} from "@/lib/shareComposer";
import type { ShareDefault } from "@/lib/shareDefaults";
import { joinFacts } from "@/utils/formatters";

const TITLE: Record<ShareType, string> = {
  workout: "Share this workout?",
  run: "Share this run?",
};

const REMEMBER_LABEL: Record<ShareType, string> = {
  workout: "Make this my default for workouts",
  run: "Make this my default for runs",
};

/** Explain the scope before the user chooses an audience. */
const REMEMBER_HINT: Record<ShareType, string> = {
  workout:
    "Your choice will apply automatically to future workouts. Change it any time in Settings → Social & privacy.",
  run: "Your choice will apply automatically to future runs. Change it any time in Settings → Social & privacy.",
};

/**
 * App-level share composer. Mounted once (App.tsx) and listens to the
 * shareComposer singleton — opens when a finish screen's "Share this
 * session" calls `compose()` for a one-off post. Automatic sharing never
 * opens it: the finish screen posts with the saved default directly.
 *
 * Doubles as the place where the offline share queue is drained: when
 * the user comes back online, any postActivity calls that were queued
 * while offline replay here.
 */
export default function ShareComposerSheet() {
  const [state, setState] = useState({
    open: false as boolean,
    type: null as ShareType | null,
    preview: null as ActivityPreview | null,
    uid: null as string | null,
  });
  const [caption, setCaption] = useState("");
  const [remember, setRemember] = useState(false);
  const { isOnline } = useOnlineStatus();
  const uid = useUid();
  const user = useAuthUser();
  const { updateShareDefaults } = useAuthActions();
  const gate = useEmailVerificationGate(user);
  // A restricted account cannot share to the feed (S4e).
  const { isRestricted } = useRestrictedStatus(user?.uid);
  const held = gate.needsVerification || isRestricted;
  // The word filter loads as the sheet opens; sharing waits for it.
  const wordFilter = useWordFilter(state.open);

  // Subscribe to singleton state changes.
  useEffect(() => {
    return subscribeShareComposer((s) => {
      setState(s);
      if (s.open) {
        setCaption("");
        // Each session is a one-off unless the user explicitly opts in.
        setRemember(false);
      }
    });
  }, []);

  // Drain the offline share queue when we come back online.
  // Scoped to the current user — items queued under a different
  // uid stay in the queue for that user's next sign-in.
  useEffect(() => {
    if (!isOnline || !uid) return;
    let cancelled = false;
    void (async () => {
      try {
        await drainQueue(uid, async (payload, source) => {
          const activityId = await postActivity(
            payload as Parameters<typeof postActivity>[0]
          );
          /* Queued items carry their source since the delete-link fix; a
             drained post records the same marker an online post would, so
             an offline share is deletable later exactly like an online
             one. Legacy items without a source drain as before and simply
             leave no link. recordSharedActivity is best-effort inside —
             a failed marker must NOT re-queue an already-successful post,
             which is also why it sits after postActivity resolves. */
          if (source) {
            await recordSharedActivity(uid, source, activityId);
          }
          // Passed back so an Undo can delete this post by its id, without
          // depending on the link above having been written.
          return activityId;
        });
        if (cancelled) return;
      } catch {
        /* swallow — anything that fails stays queued for next drain */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isOnline, uid]);

  useEffect(() => {
    if (state.open && state.uid && state.uid !== uid) {
      resolveCompose(null);
    }
  }, [state.open, state.uid, uid]);

  if (!state.preview || !state.type || (state.uid && state.uid !== uid)) {
    return null;
  }

  // App Store Guideline 1.2 — block objectionable captions before
  // the post is created. The server-side onActivityCreated trigger
  // auto-flags the same content; surfacing the rejection here saves
  // the user a confusing "my post became invisible" surprise.
  const captionIsProfane = !!wordFilter?.containsProfanity(caption);
  const unchecked = !wordFilter;

  /* "Make this my default": saved on the account, for this type only, and
     only while the account that opened the sheet is the one signed in. */
  const rememberAs = (answer: ShareDefault) => {
    if (!remember || !state.type || !state.uid || state.uid !== uid) return;
    void updateShareDefaults({ [state.type]: answer });
  };
  const choose = (visibility: ShareVisibility) => {
    // The buttons are disabled while gated; this keeps a stale click or a
    // keyboard activation from resolving a post the rules will refuse.
    if (held || unchecked) return;
    if (state.uid && state.uid !== uid) {
      resolveCompose(null);
      return;
    }
    if (captionIsProfane) {
      haptic("error");
      return;
    }
    haptic("light");
    rememberAs(visibility);
    resolveCompose({ visibility, caption: caption.trim() });
  };
  const skip = () => {
    haptic("light");
    rememberAs("never");
    resolveCompose(null);
  };
  const dismiss = (open: boolean) => {
    if (!open && state.open) {
      // Closing is not an explicit decision about future sessions, even
      // if the user ticked remember before changing their mind.
      haptic("light");
      resolveCompose(null);
    }
  };

  return (
    // Sprint 3: vaul boilerplate replaced with the shared <BottomSheet>
    // primitive. The bespoke text-lg-bold title styling pre-Sprint-3
    // was design-system drift — the standard sheet title is
    // text-base-semibold and that's what we render now, matching
    // every other sheet in the app.
    <BottomSheet
      open={state.open}
      onOpenChange={dismiss}
      title={TITLE[state.type]}
      // Lifted above the default sheet stack. This is an APP-LEVEL sheet
      // (mounted once in App.tsx) that is opened from inside full-screen
      // route overlays — most visibly the post-save prompt, which fires while
      // `SessionCompleteScreen` is still mounted at `fixed inset-0 z-50` and
      // OPAQUE. At the defaults the scrim (z-40) was painted over by that
      // screen and the content (z-50) tied with it, winning on DOM order
      // alone: the sheet floated on an undimmed, full-brightness screen with
      // no layering cue at all. That is the "it looks weird" in the operator's
      // report — the sheet did not read as a layer because it was not being
      // drawn as one.
      overlayClassName="z-[60]"
      className="z-[70]"
    >
      <div className="overflow-y-auto min-h-0 px-[16px] pb-5 pt-3 space-y-4">
        {/* Activity preview */}
        <div className="rounded-xl bg-card px-3.5 py-3 surface-flat dark:bg-muted/50 dark:shadow-none">
          <p className="text-sm font-semibold text-foreground truncate">
            {state.preview.title}
          </p>
          {state.preview.meta.length > 0 && (
            <p className="text-xs text-muted-foreground mt-0.5">
              {joinFacts(state.preview.meta)}
            </p>
          )}
        </div>

        {state.preview.routePreview &&
          state.preview.routePreview.length > 1 && (
            <div className="h-32 overflow-hidden rounded-xl bg-card surface-flat dark:bg-muted/50 dark:shadow-none">
              <RouteScene preview={state.preview.routePreview} />
            </div>
          )}
        {state.preview.routePrivacyNote && (
          <p className="text-xs text-muted-foreground">
            {state.preview.routePrivacyNote}
          </p>
        )}

        {/* Optional caption */}
        <div className="relative">
          <textarea
            value={caption}
            onChange={(e) => setCaption(e.target.value.slice(0, CAPTION_MAX))}
            placeholder="Add a note about this session…"
            rows={2}
            aria-label="Add a note (optional)"
            aria-invalid={captionIsProfane}
            className="ds-input resize-none text-base"
          />
          {caption.length > 0 && (
            <span className="absolute bottom-2 right-3 text-caption font-mono text-muted-foreground">
              {caption.length}/{CAPTION_MAX}
            </span>
          )}
        </div>
        {captionIsProfane && (
          <p
            role="alert"
            className="text-xs text-destructive-strong font-medium px-1"
          >
            Remove objectionable language before sharing.
          </p>
        )}

        {/* Public posts need a verified email (rules + callables). The two
            share actions are held while it is missing; declining stays open
            because a "never" default needs no email. */}
        {isRestricted ? (
          <RestrictedNotice />
        ) : (
          gate.needsVerification && (
            <VerifyEmailNotice onRecheck={gate.recheck} />
          )
        )}

        {/* Visibility actions — three EQUAL rows, deliberately (operator,
            2026-08-05: the primary/tile/ghost ladder "just looks weird").
            This is a privacy choice the sheet remembers as a default, and
            none of the three answers is recommended over the others — a
            filled purple "Share to followers" was the UI nudging the user
            toward publishing training data, which is the one outcome the
            remember-toggle comment above says must never happen without an
            explicit choice. Same variant, same size, same alignment;
            the icons carry the difference. */}
        <div className="space-y-2">
          <Button
            fullWidth
            variant="secondary"
            on="page"
            onClick={() => choose("followers")}
            disabled={captionIsProfane || held || unchecked}
            leftIcon={<Users className="size-4 shrink-0" aria-hidden="true" />}
          >
            Share to followers
          </Button>
          <Button
            fullWidth
            variant="secondary"
            on="page"
            onClick={() => choose("public")}
            disabled={captionIsProfane || held || unchecked}
            leftIcon={<Globe className="size-4 shrink-0" aria-hidden="true" />}
          >
            Make public
          </Button>
          <Button
            fullWidth
            variant="secondary"
            on="page"
            onClick={skip}
            leftIcon={<EyeOff className="size-4 shrink-0" aria-hidden="true" />}
          >
            {remember
              ? `Don’t share future ${state.type === "workout" ? "workouts" : "runs"}`
              : "Don’t share this one"}
          </Button>
        </div>

        {/* Remember toggle */}
        <label className="flex min-h-11 items-center gap-3 px-1 py-2 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
            className="size-4 rounded border-border accent-primary"
          />
          <span className="text-xs text-muted-foreground">
            {REMEMBER_LABEL[state.type]}
          </span>
        </label>
        <p className="text-micro text-muted-foreground px-1 -mt-1">
          {remember
            ? REMEMBER_HINT[state.type]
            : "Applies to this session only. Set a default in Settings → Social & privacy."}
        </p>

        {!isOnline && (
          <p className="text-micro text-muted-foreground text-center">
            You’re offline. Your post shares when you’re back online.
          </p>
        )}
      </div>
    </BottomSheet>
  );
}
