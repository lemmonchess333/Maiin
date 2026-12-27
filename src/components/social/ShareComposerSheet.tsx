import { useEffect, useState } from "react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { haptic } from "@/lib/haptic";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { useEmailVerificationGate } from "@/hooks/useEmailVerificationGate";
import { useAuthActions, useAuthUser, useUid } from "@/lib/auth";
import { postActivity } from "@/lib/socialApi";
import { recordSharedActivity } from "@/lib/sessionDelete";
import { useWordFilter } from "@/hooks/useWordFilter";
import ShareSheetBody from "./ShareSheetBody";
import { AUDIENCE_ANSWERS, DONT_SHARE } from "./shareAnswers";
import { useRestrictedStatus } from "@/hooks/useRestrictedStatus";
import {
  closeCompose,
  drainQueue,
  resolveCompose,
  shareComposerState,
  subscribeShareComposer,
  type ShareType,
  type ShareVisibility,
} from "@/lib/shareComposer";
import type { ShareDefault } from "@/lib/shareDefaults";

const TITLE: Record<ShareType, string> = {
  workout: "Share this workout?",
  run: "Share this run?",
};

/** How long the tick is seen before the sheet goes, and how long a slow
 *  post is waited for before it goes without one. */
const TICK_MS = 450;
const WAIT_MS = 1500;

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
  const [state, setState] = useState(shareComposerState);
  const [caption, setCaption] = useState("");
  /* "Every run from now on". Always opens on just this one: a choice for
     every session is only ever made on purpose. */
  const [every, setEvery] = useState(false);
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

  /* What the singleton last opened with stays drawn while the sheet slides
     away, its tick included; only `open` follows the close. */
  useEffect(
    () =>
      subscribeShareComposer((s) => {
        setState((was) => (s.open ? s : { ...was, open: false }));
        // A new session, not the same one's post on its way.
        if (s.open && !s.sending) {
          setCaption("");
          setEvery(false);
        }
      }),
    []
  );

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

  /* The answer is ticked once the post is in, and the sheet goes. A slow
     one is not waited on: the finish screen says "Sharing…" and then what
     came of it. */
  const { open, sending, sent } = state;
  useEffect(() => {
    if (!sending || !open) return;
    if (sent) haptic("success");
    const id = window.setTimeout(closeCompose, sent ? TICK_MS : WAIT_MS);
    return () => window.clearTimeout(id);
  }, [open, sending, sent]);

  if (!state.preview || !state.type || (state.uid && state.uid !== uid)) {
    return null;
  }

  // App Store Guideline 1.2 — block objectionable captions before
  // the post is created. The server-side onActivityCreated trigger
  // auto-flags the same content; surfacing the rejection here saves
  // the user a confusing "my post became invisible" surprise.
  const captionIsProfane = !!wordFilter?.containsProfanity(caption);
  const unchecked = !wordFilter;
  const { type } = state;
  const blocked = captionIsProfane || held || unchecked;

  /* "Every run from now on": saved on the account, for this type only, and
     only while the account that opened the sheet is the one signed in. */
  const rememberAs = (answer: ShareDefault) => {
    if (!every || !state.type || !state.uid || state.uid !== uid) return;
    void updateShareDefaults({ [state.type]: answer });
  };
  const choose = (visibility: ShareVisibility) => {
    // The answers are disabled while gated; this keeps a stale click or a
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
  const dismiss = (next: boolean) => {
    if (!next && open) {
      haptic("light");
      // Its post is on its way: closing the sheet does not stop it.
      if (sending) closeCompose();
      // Closing is not an explicit decision about future sessions, even
      // if "every" was picked first.
      else resolveCompose(null);
    }
  };

  return (
    // Sprint 3: vaul boilerplate replaced with the shared <BottomSheet>
    // primitive. The bespoke text-lg-bold title styling pre-Sprint-3
    // was design-system drift — the standard sheet title is
    // text-base-semibold and that's what we render now, matching
    // every other sheet in the app.
    <BottomSheet
      open={open}
      onOpenChange={dismiss}
      title={TITLE[type]}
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
      <ShareSheetBody
        type={type}
        preview={state.preview}
        caption={caption}
        onCaption={setCaption}
        profane={captionIsProfane}
        hold={
          isRestricted
            ? { kind: "restricted" }
            : gate.needsVerification
              ? { kind: "verify", recheck: gate.recheck }
              : null
        }
        offline={
          isOnline ? null : "You’re offline. It posts when you’re back online."
        }
        scope={
          <div className="@container space-y-2">
            <SegmentedControl
              size="sm"
              ariaLabel="Which sessions this is for"
              value={every ? "every" : "one"}
              onChange={(value) => setEvery(value === "every")}
              options={[
                { value: "one", label: `Just this ${type}` },
                {
                  value: "every",
                  label: (
                    <>
                      Every {type}{" "}
                      {/* Large text on a narrow phone has no room for it,
                          and the line under says it. */}
                      <span className="@max-[11em]:hidden">from now on</span>
                    </>
                  ),
                },
              ]}
            />
            {every && (
              <p className="px-1 text-xs text-muted-foreground">
                Your {type}s will do this by themselves. Change it in Settings,
                under Social & privacy.
              </p>
            )}
          </div>
        }
        answers={[
          { ...AUDIENCE_ANSWERS.followers, disabled: blocked },
          { ...AUDIENCE_ANSWERS.public, disabled: blocked },
          // Open while the others are held: keeping it needs no email.
          {
            ...DONT_SHARE,
            sub: every
              ? `Your ${type}s stay private from now on`
              : "It stays in your history",
          },
        ]}
        picked={sending}
        done={sent}
        onPick={(id) =>
          id === DONT_SHARE.id ? skip() : choose(id as ShareVisibility)
        }
      />
    </BottomSheet>
  );
}
