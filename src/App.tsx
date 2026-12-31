import { useAccountDeletionStatus } from "@/hooks/useAccountDeletionStatus";
import { useEmailVerificationGate } from "@/hooks/useEmailVerificationGate";
import { Suspense, useEffect, type ReactNode } from "react";
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  useLocation,
} from "react-router-dom";
import {
  AuthProvider,
  hasSignedInOnThisDevice,
  useAuthActions,
  useAuthIdentity,
  useProfileSelector,
  useUid,
} from "@/lib/auth";
import { logger } from "@/lib/logger";
import { holdForFirstScreen } from "@/lib/firstScreen";
import { initialPathIsHome } from "@/lib/perfTelemetry";
import { flushOnAppResume } from "@/lib/flushOnAppResume";
import { PLAN_MOVED_EVENT } from "@/lib/deficitStopped";
import { CONNECTED_TRAINING_RELEASED } from "@/lib/connectedTrainingRelease";
import { DistanceUnitProvider } from "@/hooks/useDistanceUnit";
import { LiftUnitProvider } from "@/hooks/useLiftUnit";
import { usePushTokenRefresh } from "@/hooks/usePushTokenRefresh";
import { useNativePushNavigation } from "@/hooks/useNativePushNavigation";
import { useNativeInviteNavigation } from "@/hooks/useNativeInviteNavigation";
import { useNativePostNavigation } from "@/hooks/useNativePostNavigation";
import { useLocalNotificationNavigation } from "@/hooks/useLocalNotificationNavigation";
import { useWidgetLinkNavigation } from "@/hooks/useWidgetLinkNavigation";
import { useWidgetDrinkReplay } from "@/hooks/useWidgetDrinkReplay";
import { isNativePlatform } from "@/lib/platform";
import { RevenueCatIdentity } from "@/hooks/useRevenueCatIdentity";
import { ToastProvider } from "@/components/ToastProvider";
import RouteErrorBoundary from "@/components/RouteErrorBoundary";
import AuthSessionBoundary from "@/components/AuthSessionBoundary";
import HealthRunsRoot from "@/components/health/HealthRunsRoot";
import { SurfaceCoordinatorProvider } from "@/components/SurfaceCoordinatorProvider";
import { BackDismissProvider } from "@/lib/BackDismissProvider";
import { EducationLaneProvider } from "@/components/EducationLaneProvider";
import { Spinner } from "@/components/ui/Spinner";
import BootStallNotice from "@/components/BootStallNotice";
import ProfileUnavailable from "@/components/ProfileUnavailable";
import { hasCurrentHealthConsent } from "@/lib/healthConsent";
import { Button } from "@/components/ui/Button";
import LaunchSplash from "@/components/LaunchSplash";
import RouteFocusWait from "@/components/RouteFocusWait";
import RoutePlaceholder from "@/components/RoutePlaceholder";
import { pageCode, preloadPressedLinks, settingsCode } from "@/lib/preloadTab";
import { ErrorBoundary } from "@/components/AppErrorBoundary";
/* Chunk-error-recovering lazy wrapper. Extracted to src/lib/lazyRetry
   so sub-component lazy loads (Soc5 item 10) can share it. */
import { lazyRetry } from "@/lib/lazyRetry";
import MinVersionGate from "@/components/MinVersionGate";
import {
  KEPT_PLAN_NOTICE,
  accountAppeared,
  keepExistingPlan,
} from "@/lib/setupSave";
import { toast } from "@/lib/toast";
import { useReportReceipt } from "@/lib/reportReceipt";

/* Two root-mounted components that render null until something happens.
   A static import is unconditional, so theirs were the entire reason a
   SIGNED-OUT visitor downloaded the programme engine, the exercise
   database, the run scheduler and 81 KB of French profanity before the
   login form painted — they were the only two static chains reaching any
   of it. `eagerGraph.test.ts` fails if either comes back.

   Neither can miss work by arriving late, which is the thing to check
   before deferring a subscriber. DailyNutritionSnapshot is a writer keyed
   off the current day, and subscribeShareComposer replays current state
   to a new listener, so a share opened before the chunk lands is
   delivered the moment it mounts. */
/* The authenticated-only providers, deferred for the same reason as the two
   above: each pulls Firestore, and a static import is unconditional, so
   AuthProvider's own module graph put the 369 KB firebase-db chunk ahead of
   the LOGIN screen's first paint — for stores a signed-out visitor never
   reads. They render only inside the authenticated branch, already behind
   its Suspense, so the bytes now load alongside the page chunks instead of
   before anything paints. */
const OneTimeMaintenance = lazyRetry(
  () => import("@/components/OneTimeMaintenance")
);
/* The signed-in shell, outermost first: the motion root, three providers,
   the layout, Home. They nest, and React starts a lazy component's import
   only when it renders, so left to that, each would wait for the one above
   it to load: six round trips in series before Home paints. The account's
   lists sit beside them and hold the first screen too.
   `prefetchSignedInShell` starts all seven once the session is known, and
   the module map hands each lazy() below the same promise. Not `loadAhead`,
   as the tabs use: all of them drawn in one render is a block of work two and a
   half times as long, for a launch measured no faster. */
const loadMotionRoot = () => import("@/components/MotionRoot");
const loadStreaks = () =>
  import("@/features/streaks/useStreaks").then((m) => ({
    default: m.StreaksProvider,
  }));
const loadReminders = () =>
  import("@/hooks/RemindersProvider").then((m) => ({
    default: m.RemindersProvider,
  }));
const loadDailyLogs = () =>
  import("@/hooks/DailyLogsProvider").then((m) => ({
    default: m.DailyLogsProvider,
  }));
const loadAccountLists = () => import("@/components/AccountListsRoot");
const loadLayout = () => import("@/components/Layout");

function prefetchSignedInShell(): void {
  // A failed prefetch is the lazy import's to retry when it renders.
  for (const load of [
    loadMotionRoot,
    loadStreaks,
    loadAccountLists,
    loadReminders,
    loadDailyLogs,
    loadLayout,
    pageCode.Home,
  ])
    void load().catch(() => {});
}

/* A device that has had an account almost always restores it, so the shell
   starts loading with the app's own code rather than once Auth has read
   the session back. A first visit starts none of it, and gets it when
   someone signs in (the effect in AppRoutes). */
if (hasSignedInOnThisDevice()) {
  prefetchSignedInShell();
  if (initialPathIsHome()) holdForFirstScreen();
}

/* framer's MotionConfig, around the signed-in branches only: nothing
   signed out animates with framer, so Login paints without it. */
const MotionRoot = lazyRetry(loadMotionRoot);
const StreaksProvider = lazyRetry(loadStreaks);
const AccountListsRoot = lazyRetry(loadAccountLists);
const RemindersProvider = lazyRetry(loadReminders);
const DailyLogsProvider = lazyRetry(loadDailyLogs);

// Lazy-loaded pages & layout for code splitting
/* Focus moves at the first change of page, so it stays out of the code the
   first screen waits for. RouteFocusWait keeps what it misses until then. */
const RouteFocus = lazyRetry(() => import("@/components/RouteFocus"));
const ShareComposerSheet = lazyRetry(
  () => import("@/components/social/ShareComposerSheet")
);
const ReportReceivedDialog = lazyRetry(
  () => import("@/components/social/ReportReceivedDialog")
);
const DailyNutritionSnapshot = lazyRetry(() =>
  import("@/hooks/useDailyNutritionSnapshot").then((m) => ({
    default: m.DailyNutritionSnapshot,
  }))
);
/* The Home Screen widgets' water (Wid1), kept on today's water log above
   the routes. On the phone only: there are no widgets on the web, and it
   is one more water listener. It cannot miss a drink by arriving late:
   it writes the day's total as it stands when it mounts. */
const WidgetWaterSync = lazyRetry(() => import("@/components/WidgetWaterSync"));

const Layout = lazyRetry(loadLayout);
const Login = lazyRetry(() => import("@/pages/Login"));
const Onboarding = lazyRetry(() => import("@/pages/Onboarding"));
/* Priv1 call 1: an account set up before setup asked for the agreement to
   store health details meets it once, before the app. Its own chunk: most
   opens never load it. */
const HealthConsentRoutes = lazyRetry(
  () => import("@/components/healthConsent/HealthConsentRoutes")
);
const PrivacyPolicy = lazyRetry(() => import("@/pages/PrivacyPolicy"));
const TermsOfService = lazyRetry(() => import("@/pages/TermsOfService"));
const Support = lazyRetry(() => import("@/pages/Support"));
const PublicPost = lazyRetry(() => import("@/pages/PublicPost"));
const WeeklyReviewPage = lazyRetry(pageCode.WeeklyReview);
const Home = lazyRetry(pageCode.Home);
const Food = lazyRetry(pageCode.Food);
const History = lazyRetry(pageCode.History);
const TrainingHistory = lazyRetry(pageCode.TrainingHistory);
const YourRoutes = lazyRetry(pageCode.YourRoutes);
const SettingsIndex = lazyRetry(pageCode.SettingsIndex);
const SettingsProfile = lazyRetry(settingsCode["profile"]);
const SettingsRunPlan = lazyRetry(settingsCode["run-plan"]);
const SettingsLiftPlan = lazyRetry(settingsCode["lift-plan"]);
const SettingsNutrition = lazyRetry(settingsCode["nutrition"]);
const SettingsCoachVoice = lazyRetry(settingsCode["coach-voice"]);
const SettingsUnitsAppearance = lazyRetry(settingsCode["units-appearance"]);
const SettingsPrivacy = lazyRetry(settingsCode["privacy"]);
const SettingsShoes = lazyRetry(settingsCode["shoes"]);
const SettingsNotifications = lazyRetry(settingsCode["notifications"]);
const SettingsHealth = lazyRetry(settingsCode["health"]);
const SettingsSupportLegal = lazyRetry(settingsCode["support-legal"]);
const SettingsCredits = lazyRetry(settingsCode["credits"]);
const SettingsAccount = lazyRetry(settingsCode["account"]);
const SettingsRecentlyDeleted = lazyRetry(
  settingsCode["recently-deleted-meals"]
);
const SettingsPantry = lazyRetry(settingsCode["pantry"]);
const SettingsWidgets = lazyRetry(settingsCode["widgets"]);
const SettingsHiddenPosts = lazyRetry(settingsCode["hidden-posts"]);
const Upgrade = lazyRetry(pageCode.Upgrade);
// The trial offer that ends setup (Biz1 call 3, A6 call 2).
const TrialOffer = lazyRetry(() => import("@/pages/TrialOffer"));
// Train and the session pages under it share one programme engine, held
// by this route (TrainWk1 call 2).
const ProgramEngineRoute = lazyRetry(pageCode.ProgramEngineRoute);
const Program = lazyRetry(pageCode.Program);
const LiftSession = lazyRetry(pageCode.LiftSession);
const RunSession = lazyRetry(pageCode.RunSession);
const TrainingPlan = lazyRetry(pageCode.TrainingPlan);
const Run = lazyRetry(() => import("@/pages/Run"));
const RunSummary = lazyRetry(() => import("@/pages/RunSummary"));
const RunDetail = lazyRetry(pageCode.RunDetail);
const WorkoutDetail = lazyRetry(pageCode.WorkoutDetail);
const Space = lazyRetry(pageCode.Space);
const SpacePost = lazyRetry(() => import("@/pages/SpacePost"));
const ActivityPost = lazyRetry(() => import("@/pages/ActivityPost"));
const Social = lazyRetry(pageCode.Social);
const Routine = lazyRetry(() => import("@/pages/Routine"));
const EmptyWorkout = lazyRetry(() => import("@/pages/EmptyWorkout"));
const Circuit = lazyRetry(() => import("@/pages/Circuit"));
const UserProfile = lazyRetry(pageCode.UserProfile);
const FollowList = lazyRetry(() => import("@/pages/FollowList"));
// Soc15 call 3: the weekly league, opened from its card on Social.
const League = lazyRetry(pageCode.League);
// Run26 call 3: a segment's page, your efforts and the board of who you follow.
const Segment = lazyRetry(() => import("@/pages/Segment"));
const ExerciseHistory = lazyRetry(pageCode.ExerciseHistory);
// PR N (audit P2 #17): hidden operator-diagnostics route. Lazy-loaded
// like every other page; not wired into any nav. Reachable only by
// direct URL (/diagnostics) so the support flow is "open this URL
// and screenshot it" without exposing it to the average user.
const Diagnostics = lazyRetry(() => import("@/pages/Diagnostics"));
// The moderation page, for the owner and the moderators the owner adds
// (useModeratorAccess). Anyone else is told it is not theirs; its
// callables check again on the server, so this gate is UX only, not a
// trust boundary.
const AdminModeration = lazyRetry(() => import("@/pages/AdminModeration"));

// Dev-only brand bake-off comparison route. `import.meta.env.MODE` is
// statically replaced at build time, so in the real production build
// (`npm run build`, mode "production") this is null and the dynamic import —
// plus the candidate-font chunk it pulls in — is dead-code-eliminated. It is
// present in `vite dev` and the e2e/test build (mode "test") so the Playwright
// rig can capture it. Nothing here ever ships to users.
const BrandBakeoff =
  import.meta.env.MODE !== "production"
    ? lazyRetry(() => import("@/pages/dev/BrandBakeoff"))
    : null;

// Dev-only Form Motion Lab (Motion Rig V2 Phase 1) — force-renders every
// registered body demo, including production-gated ones, for frame-by-frame
// visual review. Same build-time stripping as BrandBakeoff.
const FormMotionLab =
  import.meta.env.MODE !== "production"
    ? lazyRetry(() => import("@/pages/dev/FormMotionLab"))
    : null;

const WeightPickerLab =
  import.meta.env.MODE !== "production"
    ? lazyRetry(() => import("@/pages/dev/WeightPickerLab"))
    : null;

// Dev-only Badge seal lab — the badge-earned ceremony per tier, so the seal
// can be reviewed and filmed without earning a badge. Same build-time
// stripping as BrandBakeoff.
const BadgeSealLab =
  import.meta.env.MODE !== "production"
    ? lazyRetry(() => import("@/pages/dev/BadgeSealLab"))
    : null;

// Dev-only break-social lab: the activity card and leaderboard row with
// worst-case data behind a toggle. Same build-time stripping.
const BreakSocialLab =
  import.meta.env.MODE !== "production"
    ? lazyRetry(() => import("@/pages/dev/BreakSocialLab"))
    : null;

// Dev-only break-food lab: the food diary with worst-case data behind a
// toggle. Same build-time stripping.
const BreakFoodLab =
  import.meta.env.MODE !== "production"
    ? lazyRetry(() => import("@/pages/dev/BreakFoodLab"))
    : null;

// Dev-only finish lab: the lift's finish screen as a reward and as a
// summary, and the share card, with fixtures. Same build-time stripping.
const FinishLab =
  import.meta.env.MODE !== "production"
    ? lazyRetry(() => import("@/pages/dev/FinishLab"))
    : null;

// Dev-only launch lab: the mark forming from dots, for the owner to judge
// before it goes near the real launch. Same build-time stripping.
const LaunchDotsLab =
  import.meta.env.MODE !== "production"
    ? lazyRetry(() => import("@/pages/dev/LaunchDotsLab"))
    : null;

// Dev-only design system gallery (`/dev/ui`): tokens, core stateful primitives,
// overlays, and food art in live light/dark + Dynamic Type. Same build-time
// stripping as BrandBakeoff.
const DesignSystemLab =
  import.meta.env.MODE !== "production"
    ? lazyRetry(() => import("@/pages/dev/DesignSystemLab"))
    : null;

// The ambient-emission bake-off (#1252) shipped a single brand-purple
// glow behind every signed-in page as <AmbientGlow>. DS3 (2026-09-27)
// retired it: the page is a plain canvas and colour belongs to content.
// The bake-off's contact sheet is in docs/visual-audit/ambient/.

function PageLoader() {
  // Route-aware skeleton instead of a bare centered spinner. This is the
  // app-root Suspense fallback — under BrowserRouter it's the boundary that
  // reliably catches a page chunk that isn't cached yet, so shaping it per
  // route turns the lone-spinner "loading…" into a placeholder that mirrors
  // the page about to mount (no full-screen spinner, no layout jump). The
  // in-Layout <Suspense> handles the nav-persistent case; this covers the
  // first paint of an un-cached chunk. Padding matches Layout's <main>,
  // and so does the width a placeholder in two panes is given (§14aa).
  const { pathname } = useLocation();
  return (
    <div className="max-w-md md:max-w-lg lg:max-w-2xl mx-auto px-[16px] py-6 sm:py-7 split:has-[[data-two-panes]]:max-w-[60rem]">
      <RoutePlaceholder pathname={pathname} />
    </div>
  );
}

/* ================================
   ROUTES
================================ */

function AppRoutes() {
  const { user, profileLoad, loading, watchAccountCleanup } = useAuthIdentity();
  const { refreshProfile, signOut } = useAuthActions();
  const hasProfile = useProfileSelector((p) => p !== null);
  const onboardingComplete = useProfileSelector((p) => !!p?.onboardingComplete);
  const hasHealthConsent = useProfileSelector((p) =>
    hasCurrentHealthConsent(p?.healthDataConsent)
  );
  const targetWaterGlasses = useProfileSelector((p) => p?.targetWaterGlasses);
  const uid = user?.uid ?? null;
  const deletion = useAccountDeletionStatus(user?.uid);
  /* Email accounts verify after the plan, not before it: onboarding opens
     straight after sign-up, the link is already in the inbox, and Home
     asks. Posts and comments still need the
     verified claim (firestore.rules, the comment callables). Rechecking on
     every return to the app is what lets a tap on the link in Mail land
     without the person doing anything else. */
  useEmailVerificationGate(user, true);
  // Packet 17 — non-prompting FCM token refresh on sign-in + foreground.
  usePushTokenRefresh();
  const signedInClear =
    !loading &&
    !!user &&
    !deletion.pending &&
    !deletion.completed &&
    profileLoad !== "failed";
  const appReady = signedInClear && onboardingComplete && hasHealthConsent;
  const inSetup = signedInClear && !onboardingComplete;
  useNativePushNavigation(uid, appReady);
  // A tapped local notification (the Monday review) opens its page.
  useLocalNotificationNavigation(appReady);
  useNativeInviteNavigation(appReady, inSetup);
  // A shared post's link opens the post in the app (App1 Q51).
  useNativePostNavigation(appReady);
  // The Home Screen widgets (Wid1): a tap opens the page it names, and a
  // drink the food widget's "+" queued is saved once, against the
  // person's own water target, so it waits for the profile.
  useWidgetLinkNavigation(appReady, uid);
  useWidgetDrinkReplay(hasProfile ? uid : null, targetWaterGlasses);
  // Signed in: fetch the shell's chunks side by side, while the profile
  // loads, instead of one after another as each layer renders. A device
  // that has signed in before started them at module load already; this
  // covers the first sign-in, and the module map makes a repeat free.
  useEffect(() => {
    if (uid) prefetchSignedInShell();
  }, [uid]);
  /* And start what Home reads first (`warmHomeData`), so its answers are on
     their way while its code runs. A failed import leaves Home to ask, as
     it does for anything not here. */
  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    void import("@/lib/warmHomeData")
      .then(({ warmHomeData }) => {
        if (!cancelled) warmHomeData(uid);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [uid]);
  /* A6: an account on the phone that did not come from Save your plan
     takes none of the answers given signed out, which are another
     person's, their agreement to store health details among them. */
  useEffect(() => {
    if (uid) accountAppeared();
  }, [uid]);
  /* A6: a sign-in from Save your plan that reached an account with a plan.
     The plan stays, the answers given signed out are dropped, and Home
     says so in one line. Read once the profile is here, so an account
     whose profile could not be read keeps both until it can. */
  const hasPlan = onboardingComplete;
  useEffect(() => {
    if (uid && hasPlan && keepExistingPlan()) toast.success(KEPT_PLAN_NOTICE);
  }, [uid, hasPlan]);
  /* App1 Q17: the launch numbers the server keeps (the first session, the
     week-4 return, the first trial and payment) are sent once per account
     by whichever of its devices is open (lib/launchEvents). Loaded once
     setup is finished, with Firestore, which Login never reads. */
  const setUp = onboardingComplete;
  useEffect(() => {
    if (!uid || !setUp) return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    void import("@/lib/launchEvents")
      .then(({ startLaunchEvents }) => {
        if (!cancelled) stop = startLaunchEvents(uid);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [uid, setUp]);

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    let stopForegroundPush = () => {};
    const tryFlush = () => {
      if (!navigator.onLine) return;
      // Lazy-load so this only ships when the user is signed in. Each
      // queue keeps what it could not send, so a chunk that failed to load
      // (offline, a stale deploy) leaves it for the next flush; it is
      // logged rather than left as an unhandled rejection.
      const skipped = (queue: string) => (err: unknown) =>
        logger.warn(`[App] ${queue} flush skipped`, err);
      void import("@/lib/weightQueue")
        .then(({ flushQueuedWeights }) => flushQueuedWeights(uid))
        .catch(skipped("weight"));
      import("@/lib/offlineQueue")
        .then(({ flushQueue }) =>
          import("@/lib/firebase").then(({ db }) => {
            flushQueue(db, uid).catch(() => {});
          })
        )
        .catch(skipped("write"));
      import("@/lib/waterActions")
        .then(({ flushWater }) => {
          if (!cancelled) void flushWater(uid);
        })
        .catch(skipped("water"));
      // P6 — programme COMMANDS are a separate queue from the Firestore write
      // queue above, and cannot share it: that one replays `setDoc` calls,
      // while these are callable invocations. Replay is safe because the
      // server dedupes on `commandId` inside its transaction.
      import("@/features/program/programCommandClient")
        .then(({ flushProgramCommands }) => {
          flushProgramCommands(uid).catch(() => {});
        })
        .catch(skipped("programme command"));
    };
    // Initial flush on sign-in (covers the resumed-session case
    // where writes were queued in a prior tab / session).
    tryFlush();
    // Render foreground FCM pushes — when the app is open, the message goes
    // to onMessage (not the SW), so without this a push that arrives while
    // the tab is focused is silently dropped. Idempotent + guarded.
    void import("@/lib/pushNotifications")
      .then(({ listenForForegroundPush }) => listenForForegroundPush())
      .then((stop) => {
        if (cancelled) {
          stop();
          return;
        }
        stopForegroundPush = stop;
      })
      .catch(() => {});
    // Re-flush whenever the browser regains connectivity. Listener
    // captures `uid` in closure so it can never flush under a
    // different user — the cleanup removes it on auth change.
    const resumeWater = () => {
      if (!cancelled && navigator.onLine)
        void import("@/lib/waterActions").then(({ flushWater }) => {
          if (!cancelled) void flushWater(uid);
        });
    };
    document.addEventListener("visibilitychange", resumeWater);
    window.addEventListener("focus", resumeWater);
    window.addEventListener("storage", resumeWater);
    window.addEventListener("online", tryFlush);
    // And when the person comes back to the app: `online` does not fire for
    // a flush that failed while connected (flushOnAppResume.ts).
    const stopResumeFlush = flushOnAppResume(tryFlush);
    return () => {
      cancelled = true;
      stopForegroundPush();
      stopResumeFlush();
      window.removeEventListener("online", tryFlush);
      document.removeEventListener("visibilitychange", resumeWater);
      window.removeEventListener("focus", resumeWater);
      window.removeEventListener("storage", resumeWater);
    };
  }, [uid]);

  // A weigh-in that ends a loss writes the new plan on the server, not in
  // the app's copy, so the copy is read again (`deficitStopped.ts`).
  useEffect(() => {
    const readAgain = () => {
      refreshProfile().catch((err: unknown) =>
        logger.warn("[App] profile refresh after a weigh-in failed", err)
      );
    };
    window.addEventListener(PLAN_MOVED_EVENT, readAgain);
    return () => window.removeEventListener(PLAN_MOVED_EVENT, readAgain);
  }, [refreshProfile]);

  // Keep one splash mounted across the three branches. Only look for
  // Home if the router can actually show it. A consent or deletion
  // screen at "/" has no Home header and must never wait for one.
  const withLaunch = (page: ReactNode) => (
    <>
      <LaunchSplash loading={loading} homeEligible={appReady} />
      {page}
    </>
  );

  if (loading) {
    return withLaunch(
      <div className="min-h-screen bg-background flex items-center justify-center">
        {CONNECTED_TRAINING_RELEASED && watchAccountCleanup ? (
          /* AuthProvider holds the next account back until the last one's
             Watch run is cleared from this iPhone. Only a build with the
             Watch released can fail that, so only it carries this. */
          <div role="alert" className="max-w-sm space-y-3 px-4 text-center">
            <p className="text-sm font-semibold">
              Couldn&apos;t clear Watch runs
            </p>
            <p className="text-xs text-muted-foreground">
              Tropos clears the last account&apos;s Watch run from this iPhone
              before opening another, and that didn&apos;t finish.
            </p>
            <Button variant="secondary" onClick={watchAccountCleanup.retry}>
              Try again
            </Button>
          </div>
        ) : (
          <div className="flex flex-col items-center">
            <Spinner size="lg" label="Loading Tropos" />
            <BootStallNotice />
          </div>
        )}
      </div>
    );
  }

  if (!user) {
    return withLaunch(
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/privacy" element={<PrivacyPolicy />} />
          <Route path="/terms" element={<TermsOfService />} />
          <Route path="/support" element={<Support />} />
          {/* A shared post's public page (App1 Q51); signed in, the same
              address is the post in the app. */}
          <Route path="/activity/:activityId" element={<PublicPost />} />
          {/* Setup comes before the account (A6): its answers wait on the
              phone, and Save your plan at its end makes the account. */}
          <Route
            path="/setup"
            element={
              <MotionRoot>
                <Onboarding />
              </MotionRoot>
            }
          />
          {DesignSystemLab && (
            <Route
              path="/dev/ui"
              element={
                <MotionRoot>
                  <RouteErrorBoundary>
                    <DesignSystemLab />
                  </RouteErrorBoundary>
                </MotionRoot>
              }
            />
          )}
          <Route path="*" element={<Login />} />
        </Routes>
      </Suspense>
    );
  }

  return withLaunch(
    <Suspense fallback={<PageLoader />}>
      <MotionRoot>
        <SignedInRoutes
          user={user}
          onboardingComplete={onboardingComplete}
          hasHealthConsent={hasHealthConsent}
          profileUnreadable={profileLoad === "failed"}
          onRetryProfile={refreshProfile}
          onSignOut={signOut}
          deletion={deletion}
        />
        <ReportConfirmation uid={user.uid} />
      </MotionRoot>
    </Suspense>
  );
}

/** Says a report arrived, over whichever page it was sent from: the post it
 *  was about may have gone from there (lib/reportReceipt). */
export function ReportConfirmation({ uid }: { uid: string }) {
  const receipt = useReportReceipt(uid);
  if (!receipt) return null;
  return (
    <Suspense fallback={null}>
      <ReportReceivedDialog receipt={receipt} />
    </Suspense>
  );
}

type AuthIdentityState = ReturnType<typeof useAuthIdentity>;

/** Everything a signed-in person can reach: a pending deletion, setup, or
 *  the app. Rendered under the motion root, which signed-out pages skip. */
function SignedInRoutes({
  user,
  onboardingComplete,
  hasHealthConsent,
  profileUnreadable,
  onRetryProfile,
  onSignOut,
  deletion,
}: {
  user: NonNullable<AuthIdentityState["user"]>;
  onboardingComplete: boolean;
  hasHealthConsent: boolean;
  /** The profile could not be read and the device holds no copy. */
  profileUnreadable: boolean;
  onRetryProfile: () => Promise<void>;
  onSignOut: () => Promise<void>;
  deletion: ReturnType<typeof useAccountDeletionStatus>;
}) {
  if (deletion.pending || deletion.completed) {
    return (
      <Suspense fallback={<PageLoader />}>
        <main
          id="main-content"
          className="min-h-dvh bg-background text-foreground px-4 py-6 max-w-lg mx-auto"
          style={{
            paddingTop: "max(1.5rem, env(safe-area-inset-top))",
            // Clear of the iPhone Duo's side column (0 on a portrait iPhone).
            paddingLeft: "calc(var(--safe-left) + 1rem)",
            paddingRight: "calc(var(--safe-right) + 1rem)",
          }}
        >
          <SettingsAccount duringSetup />
        </main>
      </Suspense>
    );
  }

  // Before setup: no profile here means one of two things, and only an
  // account that has none yet belongs in setup (`ProfileLoad`, auth.tsx).
  if (profileUnreadable) {
    return (
      <ProfileUnavailable onRetry={onRetryProfile} onSignOut={onSignOut} />
    );
  }

  if (!onboardingComplete) {
    return (
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/privacy" element={<PrivacyPolicy />} />
          <Route path="/terms" element={<TermsOfService />} />
          <Route path="/support" element={<Support />} />
          <Route
            path="/settings/account"
            element={
              <RouteErrorBoundary>
                <main
                  id="main-content"
                  key={user.uid}
                  className="min-h-dvh bg-background text-foreground px-4 py-6 max-w-lg mx-auto"
                  style={{
                    paddingTop: "max(1.5rem, env(safe-area-inset-top))",
                    paddingBottom: "max(1.5rem, env(safe-area-inset-bottom))",
                    // Clear of the iPhone Duo's side column (0 on a
                    // portrait iPhone).
                    paddingLeft: "calc(var(--safe-left) + 1rem)",
                    paddingRight: "calc(var(--safe-right) + 1rem)",
                  }}
                >
                  <SettingsAccount duringSetup />
                </main>
              </RouteErrorBoundary>
            }
          />
          <Route path="*" element={<Onboarding key={user.uid} />} />
        </Routes>
      </Suspense>
    );
  }

  /* Set up, but without the agreement to store health details: an account
     from before setup asked (Priv1 call 1). It agrees once, on this open,
     before the app; HealthConsentRoutes reads the account again first, so
     an agreement given on another device never flashes the question. */
  if (!hasHealthConsent) {
    return (
      <Suspense fallback={<PageLoader />}>
        <HealthConsentRoutes key={user.uid} />
      </Suspense>
    );
  }

  return (
    /* HOME-ACCOUNT-01: remount the entire authenticated subtree when the
       account changes, so no provider's cached Firestore state or page-local
       React state can cross from account A to account B on a shared browser
       (an account switch doesn't reload the WebView on native). */
    <AuthSessionBoundary uid={user.uid}>
      <DistanceUnitProvider>
        <LiftUnitProvider>
          <Suspense fallback={<PageLoader />}>
            {/* One <StreaksProvider> per authenticated session — consumers
          (Home, BadgeGrid, useStreakReminder, priming modal) all read
          from context instead of each spawning their own 4 Firestore
          subscriptions. */}
            <StreaksProvider>
              {/* The exercises the person made, known before a screen below
            names one: first, and with no Suspense of its own, so the
            screens wait for it. Draws nothing. */}
              <AccountListsRoot />
              {/* Single session-wide writer for the per-day macro-target snapshot
            (users/{uid}/dailyNutrition/{date}) the nutrition badges read. */}
              <Suspense fallback={null}>
                <DailyNutritionSnapshot />
              </Suspense>
              {/* Runs from Apple Health (Run31): where the person stands
            is set before the first paint, then Health is looked at on
            open and on each return to the app. Draws nothing. */}
              <HealthRunsRoot />
              {isNativePlatform() && (
                <Suspense fallback={null}>
                  <WidgetWaterSync />
                </Suspense>
              )}
              {/* RemindersProvider runs the three reminder hooks once at the
            authenticated root so scheduling doesn't drift whenever the
            user skips the Settings page. Must sit inside StreaksProvider
            because useStreakReminderInternal reads useStreaks(). */}
              <RemindersProvider>
                {/* DailyLogsProvider owns the single `users/{uid}/logs` live
            subscription — useDailyLogs and useWeeklyDayMap both read from
            it, one listener for the two. */}
                <DailyLogsProvider>
                  {/* #995: app-global tier-4 coordinator. Wraps the routes, so at
                most one blocking surface shows per app-open. It was made
                app-wide for a globally mounted streak-reminder prompt,
                removed in FV2: nothing ever sent the events it opened on,
                and the finish screen and Settings ask the same thing. */}
                  <SurfaceCoordinatorProvider>
                    {/* #995 tier-3: ≤1 inline education card at a time. */}
                    <EducationLaneProvider>
                      <Routes>
                        <Route path="/privacy" element={<PrivacyPolicy />} />
                        <Route path="/terms" element={<TermsOfService />} />
                        <Route path="/support" element={<Support />} />
                        <Route path="/review" element={<WeeklyReviewPage />} />
                        {/* Where setup ends for an account that can take a
                          trial: full screen, as setup is (A6 call 2). */}
                        <Route
                          path="/trial-offer"
                          element={
                            <RouteErrorBoundary>
                              <TrialOffer />
                            </RouteErrorBoundary>
                          }
                        />
                        <Route element={<Layout />}>
                          <Route
                            path="/"
                            element={
                              <RouteErrorBoundary>
                                <Home />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/food"
                            element={
                              <RouteErrorBoundary>
                                <Food />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/history"
                            element={
                              <RouteErrorBoundary>
                                <History />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/history/sessions"
                            element={
                              <RouteErrorBoundary>
                                <TrainingHistory />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/history/routes"
                            element={
                              <RouteErrorBoundary>
                                <YourRoutes />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/history/exercise/:name"
                            element={
                              <RouteErrorBoundary>
                                <ExerciseHistory />
                              </RouteErrorBoundary>
                            }
                          />
                          {/* Set1.1: nested-page Settings IA. /settings is the index;
              each section gets its own route. The old flat page and its
              /settings/legacy redirect are gone (App1, grill Q28). */}
                          <Route
                            path="/settings"
                            element={
                              <RouteErrorBoundary>
                                <SettingsIndex />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/settings/profile"
                            element={
                              <RouteErrorBoundary>
                                <SettingsProfile />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/settings/run-plan"
                            element={
                              <RouteErrorBoundary>
                                <SettingsRunPlan />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/settings/lift-plan"
                            element={
                              <RouteErrorBoundary>
                                <SettingsLiftPlan />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/settings/nutrition"
                            element={
                              <RouteErrorBoundary>
                                <SettingsNutrition />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/settings/coach-voice"
                            element={
                              <RouteErrorBoundary>
                                <SettingsCoachVoice />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/settings/units-appearance"
                            element={
                              <RouteErrorBoundary>
                                <SettingsUnitsAppearance />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/settings/privacy"
                            element={
                              <RouteErrorBoundary>
                                <SettingsPrivacy />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/settings/shoes"
                            element={
                              <RouteErrorBoundary>
                                <SettingsShoes />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/settings/notifications"
                            element={
                              <RouteErrorBoundary>
                                <SettingsNotifications />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/settings/health"
                            element={
                              <RouteErrorBoundary>
                                <SettingsHealth />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/settings/support-legal"
                            element={
                              <RouteErrorBoundary>
                                <SettingsSupportLegal />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/settings/credits"
                            element={
                              <RouteErrorBoundary>
                                <SettingsCredits />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/settings/account"
                            element={
                              <RouteErrorBoundary>
                                <SettingsAccount />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/settings/recently-deleted-meals"
                            element={
                              <RouteErrorBoundary>
                                <SettingsRecentlyDeleted />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/settings/pantry"
                            element={
                              <RouteErrorBoundary>
                                <SettingsPantry />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/settings/widgets"
                            element={
                              <RouteErrorBoundary>
                                <SettingsWidgets />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/settings/hidden-posts"
                            element={
                              <RouteErrorBoundary>
                                <SettingsHiddenPosts />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/upgrade"
                            element={
                              <RouteErrorBoundary>
                                <Upgrade />
                              </RouteErrorBoundary>
                            }
                          />
                          {/* Train, a lift's page and a run's page, under the
                            one engine they share (TrainWk1 call 2). Layout
                            keys the three alike (`layoutKey`), so the engine
                            stays mounted between them. */}
                          <Route
                            path="/program"
                            element={
                              <RouteErrorBoundary>
                                <ProgramEngineRoute />
                              </RouteErrorBoundary>
                            }
                          >
                            <Route
                              index
                              element={
                                <RouteErrorBoundary>
                                  <Program />
                                </RouteErrorBoundary>
                              }
                            />
                            <Route
                              path="/program/lift/:day"
                              element={
                                <RouteErrorBoundary>
                                  <LiftSession />
                                </RouteErrorBoundary>
                              }
                            />
                            <Route
                              path="/program/run/:date"
                              element={
                                <RouteErrorBoundary>
                                  <RunSession />
                                </RouteErrorBoundary>
                              }
                            />
                            {/* An exercise opened from Train: its page, with
                              Train's tab lit and the engine kept, so Back
                              finds the plan on screen. */}
                            <Route
                              path="/program/exercise/:name"
                              element={
                                <RouteErrorBoundary>
                                  <ExerciseHistory />
                                </RouteErrorBoundary>
                              }
                            />
                          </Route>
                          <Route
                            path="/program/plan"
                            element={
                              <RouteErrorBoundary>
                                <TrainingPlan />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/social"
                            element={
                              <RouteErrorBoundary>
                                <Social />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/user/:uid"
                            element={
                              <RouteErrorBoundary>
                                <UserProfile />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/followers"
                            element={
                              <RouteErrorBoundary>
                                <FollowList kind="followers" />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/league"
                            element={
                              <RouteErrorBoundary>
                                <League />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/segment/:segmentId"
                            element={
                              <RouteErrorBoundary>
                                <Segment />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/following"
                            element={
                              <RouteErrorBoundary>
                                <FollowList kind="following" />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/routine/:routineId"
                            element={
                              <RouteErrorBoundary>
                                <Routine />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/empty-workout"
                            element={
                              <RouteErrorBoundary>
                                <EmptyWorkout />
                              </RouteErrorBoundary>
                            }
                          />

                          <Route
                            path="/run/:runId"
                            element={
                              <RouteErrorBoundary>
                                <RunDetail />
                              </RouteErrorBoundary>
                            }
                          />
                          {/* The lift peer of /run/:runId. Lifts had no detail
                          surface at all until this landed — History is
                          aggregates only and its per-entry list was removed
                          by product call (2026-07-04), which left saved
                          sessions unviewable and unshareable after the
                          completion screen unmounted. */}
                          <Route
                            path="/workout/:workoutId"
                            element={
                              <RouteErrorBoundary>
                                <WorkoutDetail />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/space/:spaceId"
                            element={
                              <RouteErrorBoundary>
                                <Space />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/space/:spaceId/post/:postId"
                            element={
                              <RouteErrorBoundary>
                                <SpacePost />
                              </RouteErrorBoundary>
                            }
                          />
                          <Route
                            path="/activity/:activityId"
                            element={
                              <RouteErrorBoundary>
                                <ActivityPost />
                              </RouteErrorBoundary>
                            }
                          />
                        </Route>
                        <Route
                          path="/run"
                          element={
                            <RouteErrorBoundary>
                              <Run />
                            </RouteErrorBoundary>
                          }
                        />
                        {/* Circuit mode (Circ1): full screen, as a run is. */}
                        <Route
                          path="/circuit"
                          element={
                            <RouteErrorBoundary>
                              <Circuit />
                            </RouteErrorBoundary>
                          }
                        />
                        <Route
                          path="/run-summary"
                          element={
                            <RouteErrorBoundary>
                              <RunSummary />
                            </RouteErrorBoundary>
                          }
                        />
                        {/* Hidden operator diagnostics — not in Layout so it doesn't
            render the nav, full-screen surface for screenshotting. */}
                        <Route
                          path="/diagnostics"
                          element={
                            <RouteErrorBoundary>
                              <Diagnostics />
                            </RouteErrorBoundary>
                          }
                        />
                        {/* The moderation page says itself whom it is for
            (useModeratorAccess), and its callables check again. */}
                        <Route
                          path="/admin/moderation"
                          element={
                            <RouteErrorBoundary>
                              <AdminModeration />
                            </RouteErrorBoundary>
                          }
                        />
                        {/* Dev/test-only brand bake-off — absent from production
                      builds (BrandBakeoff is null there). Standalone (no
                      Layout nav) for clean full-page captures. */}
                        {BrandBakeoff && (
                          <Route
                            path="/dev/brand-bakeoff"
                            element={
                              <RouteErrorBoundary>
                                <BrandBakeoff />
                              </RouteErrorBoundary>
                            }
                          />
                        )}
                        {/* Dev/test-only Form Motion Lab — absent from production
                      builds (FormMotionLab is null there). */}
                        {FormMotionLab && (
                          <Route
                            path="/dev/form-motion-lab"
                            element={
                              <RouteErrorBoundary>
                                <FormMotionLab />
                              </RouteErrorBoundary>
                            }
                          />
                        )}
                        {WeightPickerLab && (
                          <Route
                            path="/dev/weight-picker"
                            element={
                              <RouteErrorBoundary>
                                <WeightPickerLab />
                              </RouteErrorBoundary>
                            }
                          />
                        )}
                        {BadgeSealLab && (
                          <Route
                            path="/dev/badge-seal"
                            element={
                              <RouteErrorBoundary>
                                <BadgeSealLab />
                              </RouteErrorBoundary>
                            }
                          />
                        )}
                        {BreakSocialLab && (
                          <Route
                            path="/dev/break-social"
                            element={
                              <RouteErrorBoundary>
                                <BreakSocialLab />
                              </RouteErrorBoundary>
                            }
                          />
                        )}
                        {BreakFoodLab && (
                          <Route
                            path="/dev/break-food"
                            element={
                              <RouteErrorBoundary>
                                <BreakFoodLab />
                              </RouteErrorBoundary>
                            }
                          />
                        )}
                        {FinishLab && (
                          <Route
                            path="/dev/finish"
                            element={
                              <RouteErrorBoundary>
                                <FinishLab />
                              </RouteErrorBoundary>
                            }
                          />
                        )}
                        {LaunchDotsLab && (
                          <Route
                            path="/dev/launch-dots"
                            element={
                              <RouteErrorBoundary>
                                <LaunchDotsLab />
                              </RouteErrorBoundary>
                            }
                          />
                        )}
                        {DesignSystemLab && (
                          <Route
                            path="/dev/ui"
                            element={
                              <RouteErrorBoundary>
                                <DesignSystemLab />
                              </RouteErrorBoundary>
                            }
                          />
                        )}
                        <Route path="*" element={<Navigate to="/" replace />} />
                      </Routes>
                    </EducationLaneProvider>
                  </SurfaceCoordinatorProvider>
                </DailyLogsProvider>
              </RemindersProvider>
            </StreaksProvider>
          </Suspense>
        </LiftUnitProvider>
      </DistanceUnitProvider>
    </AuthSessionBoundary>
  );
}

/* ================================
   APP
================================ */

/** The root-level pieces only a signed-in person uses: the share sheet a
 *  finish screen opens, and the account's one-time maintenance. Both import
 *  Firestore, which a signed-out visit's Login never reads, so they mount
 *  once someone is signed in. A share opened before the sheet mounts is
 *  replayed to it (subscribeShareComposer). */
export function SignedInRootOverlays() {
  const uid = useUid();
  if (!uid) return null;
  return (
    <>
      <Suspense fallback={null}>
        <ShareComposerSheet key={uid} />
      </Suspense>
      <Suspense fallback={null}>
        <OneTimeMaintenance />
      </Suspense>
    </>
  );
}

function App() {
  // A page's code starts on its way as a finger lands on the link to it.
  useEffect(preloadPressedLinks, []);
  return (
    <ErrorBoundary>
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        <MinVersionGate>
          <AuthProvider>
            {/* Global back-to-dismiss registry: device/browser BACK closes
                the topmost open overlay (native interceptor wired; web is a
                fast-follow). Wraps the root-level overlays + all routes. */}
            <BackDismissProvider>
              <ToastProvider />
              <SignedInRootOverlays />
              <RevenueCatIdentity />
              <AppRoutes />
              <Suspense fallback={<RouteFocusWait />}>
                <RouteFocus />
              </Suspense>
            </BackDismissProvider>
          </AuthProvider>
        </MinVersionGate>
      </BrowserRouter>
    </ErrorBoundary>
  );
}

export default App;
