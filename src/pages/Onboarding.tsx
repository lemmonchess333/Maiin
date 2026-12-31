import { useState, useMemo, useEffect, useRef, Suspense } from "react";
import { plannedIntervalPaceSPerKm } from "@/lib/intervalRest";
import {
  newRunnerRunDays,
  STARTER_MOST_RUNS_A_WEEK,
} from "@/features/program/starterPlan";
import { STARTER_GOAL_NAME } from "@/features/program/starterProgress";
import { setStarterGoalPatch } from "@/features/program/runModeResolution";
import { Toggle } from "@/components/ui/Toggle";
import { useNavigate } from "react-router-dom";
import { useAuth, type UserProfile } from "@/lib/auth";
import { useSubscription } from "@/lib/subscription";
import { doc, getDocFromServer, serverTimestamp } from "firebase/firestore";
import { setDocGuarded } from "@/lib/firestoreWrite";
import { db } from "@/lib/firebase";
import {
  AccountChangedError,
  assertAccount,
  callForAccount,
  isAccount,
} from "@/lib/accountCall";
import { calculateTDEE } from "@/lib/tdee";
import { SEX_USE_LINE, sexFromAnswer } from "@/lib/sex";
import {
  MAINTAIN_DEADBAND_KG,
  isBelowDeficitBmi,
  resolveGoalWeightPlan,
} from "@/lib/goalWeightPlan";
import {
  flooredPaceLabel,
  flooredPaceLine,
  paceAtFloor,
} from "@/lib/paceAtFloor";
import DeficitBmiNotice from "@/components/nutrition/DeficitBmiNotice";
import {
  HEIGHT_CM,
  WEIGHT_KG,
  formatHeight,
  weightRange,
} from "@/lib/bodyMetrics";
import { logger } from "@/lib/logger";
import {
  readSessionJson,
  removeSessionKey,
  writeSessionJson,
} from "@/lib/sessionStore";
import Button from "@/components/ui/Button";
import SegmentedControl from "@/components/ui/SegmentedControl";
import RacePlanProNote from "@/components/program/RacePlanProNote";
import { IconButton } from "@/components/ui/IconButton";
import BackButton from "@/components/ui/BackButton";
import DisclosureSummary from "@/components/ui/DisclosureSummary";
import ChoiceRadioGroup, {
  type ChoiceRadioOption,
} from "@/components/onboarding/ChoiceRadioGroup";
import { resolvePlanRevealCover } from "@/lib/planPhotos";
import SetupCover from "@/components/onboarding/SetupCover";
import SetupTheme from "@/components/onboarding/SetupTheme";
import { openingDay } from "@/lib/weekPreviewDay";
import { useScrollerCover } from "@/hooks/useScrollerCover";
import { useKeyboardInset } from "@/hooks/useKeyboardInset";
import "@/components/onboarding/setup.css";
import { spaceEditorialImage } from "@/lib/editorialImages";
import RollingGoalPicker from "@/components/run/RollingGoalPicker";
import {
  ROLLING_GOAL_NAMES,
  type RollingGoal,
} from "@/features/program/rollingPlan";
import { rollingSetupWeeks } from "@/features/program/rollingWeek";
import AccountFormLead, {
  type AccountFormMessage,
} from "@/components/auth/AccountFormLead";
import BodyInputs from "@/components/onboarding/BodyInputs";
import { advanceAnswer } from "@/components/onboarding/advanceAnswer";
import WeekPreview from "@/components/onboarding/WeekPreview";
import FirstLiftPreview from "@/components/onboarding/FirstLiftPreview";
import InjuryChangesList from "@/components/onboarding/InjuryChangesList";
import DailyTarget from "@/components/onboarding/DailyTarget";
import ExerciseWarning from "@/components/legal/ExerciseWarning";
import { lazyRetry } from "@/lib/lazyRetry";
import { settleWrite } from "@/lib/settleWrite";
import { injuryChanges } from "@/features/program/injuryChanges";
import {
  equipmentLabel,
  experienceLabel,
  goalLabel,
  takesBarbellAtHome,
  takesSmallPlates,
  takesPullUpBar,
  asksPullUps,
  pullUpBarWhenChosen,
} from "@/features/program/programLabels";
import { localDateString, parseLocalDate } from "@/lib/dateHelpers";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import {
  ageFromBirthYear,
  BIRTH_YEAR_MESSAGES,
  birthYearProblem,
  parseBirthYear,
} from "@/lib/age";
import {
  getRaceGoalPlannerState,
  undatedRaceLine,
  MIN_RACE_RUN_DAYS,
  raceRunDaysNote,
} from "@/lib/raceGoalPlanner";
import {
  layoutThePlanRuns,
  newRunnerDaysLine,
  newRunnerWeek,
  runDaysForNowLine,
  runsAWeekLine,
} from "@/lib/runDaysForNow";
import {
  adoptSignedOutDraft,
  clearSignedOutDraft,
  loadOnboardingDraft,
  loadSignedOutDraft,
  saveOnboardingDraft,
  saveSignedOutDraft,
  clearOnboardingDraft,
  HEALTH_CONSENT_STEP,
  RUN_PLAN_STEP,
  SPORT_STEP,
  ONBOARDING_MAX_STEP,
  ONBOARDING_STEP_IDS,
  type OnboardingDraft,
  type OnboardingActivity,
} from "@/lib/onboardingDraft";
import {
  DELETE_ACCOUNT_ANCHOR,
  HEALTH_CONSENT_COPY,
  HEALTH_CONSENT_DECLINED_COPY,
  HEALTH_CONSENT_DECLINED_SIGNED_OUT_COPY,
  HEALTH_DATA_CONSENT_VERSION,
  SIGN_OUT_FAILED,
  hasCurrentHealthConsent,
  setupHealthConsent,
} from "@/lib/healthConsent";
import HealthConsentDeclineActions from "@/components/healthConsent/HealthConsentDeclineActions";
import HealthConsentPolicyLink from "@/components/healthConsent/HealthConsentPolicyLink";
import AnalyticsNotice from "@/components/healthConsent/AnalyticsNotice";
import {
  noteAnalyticsNoticeShown,
  setUsageAnalytics,
} from "@/lib/analyticsProvider";
import { usageAnalyticsOnThisDevice } from "@/lib/usageAnalytics";
import {
  buildOnboardingPlan,
  onboardingActivity,
  onboardingFlow,
  resumeStepIn,
  savedPastStep,
} from "@/lib/onboardingPlan";
import InlineNumerals from "@/components/ui/InlineNumerals";
import SectionLabel from "@/components/ui/SectionLabel";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import {
  benchmarkFromRaceTime,
  manualRunFitness,
  predictedRaceTimesFromFitness,
} from "@/lib/runPaces";
import {
  legTrimLine,
  predictionLine,
  raceWord,
  revealHero,
  startingLifts,
  type RevealRace,
} from "@/lib/planReveal";
import {
  climbSummary,
  liftRulesContext,
  lighterWeeksLine,
} from "@/lib/liftRules";
import { lighterWeeksScheduled } from "@/features/program/weekPrescription";
import RevealLifting from "@/components/onboarding/RevealLifting";
import { finishTimeLabel, runTemplateName } from "@/lib/runLabels";
import { formatDayMonth, formatDayMonthYear } from "@/utils/formatters";
import { Check, ChevronRight, UserRound, X } from "lucide-react";
import { cn } from "@/lib/utils";
import LiftWeekQuestion from "@/components/onboarding/LiftWeekQuestion";
import LiftKitQuestion from "@/components/onboarding/LiftKitQuestion";
import LiftLimitsQuestion from "@/components/onboarding/LiftLimitsQuestion";
import RunLevelQuestion from "@/components/onboarding/RunLevelQuestion";
import {
  LIFT_KIT_QUESTION,
  LIFT_LIMITS_QUESTION,
} from "@/lib/liftingQuestions";
import { toast } from "@/lib/toast";
import { track as trackLifecycle } from "@/lib/lifecycleAnalytics";
import { DISPLAY_NAME_MAX, validateDisplayName } from "@/lib/displayName";
import { useWordFilter } from "@/hooks/useWordFilter";
import { describeRejection } from "@/lib/callableErrors";
import {
  bodyWeightRateUnit,
  formatWeightInUnit,
  formatStonePounds,
  kgToLb,
  lbToKg,
  weeklyPaceText,
} from "@/lib/weightUnits";
import { newRunnerUntil } from "@/features/program/newRunner";
import type {
  PrimaryGoal,
  RaceDistance,
  RoadRaceDistance,
} from "@/features/program/programTypes";
import { isRoadDistance } from "@/features/program/runPlanTiming";
import UltraDistanceChoice from "@/components/program/UltraDistanceChoice";
import RaceClimbField from "@/components/program/RaceClimbField";
import { climbFieldText, parseClimbField } from "@/lib/raceClimb";
import { deviceDistanceUnit, type DistanceUnit } from "@/lib/distanceUnits";
import {
  LONGEST_RUN_KM_HELP,
  LONGEST_RUN_KM_OFF,
  LONGEST_RUN_MINUTES_LABEL,
  longestRunDistanceLabel,
  longestRunKmFromText,
  longestRunKmText,
  longRunPaceSPerKm,
} from "@/lib/sizingPace";
import {
  isRunningBaseline,
  longestRunKmIsOff,
  type RunningBaseline,
} from "@/features/program/runningBaseline";
import { setupActivityLevel } from "@/features/program/setupActivityLevel";
import { runDoseLine } from "@/lib/runDose";
import { liftUnitForBodyWeight } from "@/lib/liftLoad";
import { planningEasyPaceSPerKm } from "@/lib/runPaces";
import {
  oldRacePacesLine,
  RACE_AGE_OPTIONS,
  raceIsOld,
  type RaceAge,
} from "@/lib/raceAge";
import NewAccountMethodNote from "@/components/onboarding/NewAccountMethodNote";
import { chosenDraftName, startingDisplayName } from "@/lib/onboardingName";
import {
  RACE_GOAL_ENTRY_OPTIONS,
  type RaceGoalEntry,
} from "@/lib/raceGoalEntry";
import { signInMethodOf } from "@/lib/signInMethod";
import { Capacitor } from "@capacitor/core";
import InviteCodeField from "@/components/onboarding/InviteCodeField";
import {
  CURRENT_EMAIL_CONSENT_WORDING,
  EMAIL_CONSENT_COPY,
  EMAIL_UPDATES_LIVE,
  emailConsentAnswered,
} from "@/lib/emailConsent";
import { normaliseInviteCode } from "@/lib/inviteCode";
import { useInviteCodeInput } from "@/hooks/usePendingInvite";
import { raceLegTrimCut } from "@/features/program/programEngine";
import { legTrimEffect } from "@/lib/legTrimEffect";
import UsualDaysQuestion, {
  type UsualDays,
} from "@/components/onboarding/UsualDaysQuestion";
import { fewestDaysFor, liftIndexForDayOfWeek } from "@/lib/scheduleUtils";
import {
  clearPendingInvite,
  pendingInviteUnchanged,
  snapshotPendingInvite,
} from "@/lib/pendingInvite";
import { ENTER_CODE_LATER, redeemInviteAfterSetup } from "@/lib/invites";
import {
  KEPT_PLAN_NOTICE,
  SAVE_PLAN_COPY,
  forgetSetupSent,
  noteSetupSent,
  noteSignedOutAgreement,
  onSignedOutAgreementLapsed,
  setupSentThisVisitFor,
  signedOutAgreementThisVisit,
  cancelSetupSave,
  finishSetupSave,
  keepExistingPlan,
  readSetupSave,
  refusedBeforeWriting,
  refusedForExistingPlan,
  startSetupSave,
} from "@/lib/setupSave";
import { restartApp } from "@/lib/restartApp";
import { pathAfterSetup } from "@/lib/trialOffer";
import { trackSetupStarted } from "@/lib/firstRunEvents";
import type { PickedRace } from "@/components/onboarding/SetupRacePicker";

/* The review's reminder row is its own chunk, fetched once setup has
   drawn, so the questions before it do not carry it. */
/* The list of upcoming races is its own chunk as well, fetched once someone
   says they have entered a race. */
const loadSetupRacePicker = () =>
  import("@/components/onboarding/SetupRacePicker");
const SetupRacePicker = lazyRetry(loadSetupRacePicker);
/* Save your plan (A6) is drawn only signed out, at setup's end, so the
   ways in are fetched when the review's button is pressed, not by every
   signed-in setup. */
const loadSaveYourPlan = () => import("@/components/onboarding/SaveYourPlan");
const SaveYourPlan = lazyRetry(loadSaveYourPlan);
/* DS12 call 3: a race plan's season on the plan reveal, loaded on its own
   since only a race plan draws it. */
const RevealSeason = lazyRetry(
  () => import("@/components/onboarding/RevealSeason")
);

const STEP_IDS = ONBOARDING_STEP_IDS;
/* The first chapter asks the sport, then the goal: "Your training" names
   both, where "Your aim" stood over "How do you want to train?". */
const CHAPTERS = [
  "Your training",
  "Your week",
  "Your setup",
  "About you",
  "Start",
];
/* By stored step number. About you opens on the agreement to store health
   details (8, Priv1 call 1), then a lifter's limitations (4), then the
   numbers (5): every question about the person's body comes after it, so
   the limitations moved here from Your setup. */
const CHAPTER_FOR_STEP = [0, 1, 2, 1, 3, 3, 4, 4, 3, 0, 1];
/* Runs in a planned week. A row like the lift days', since both answer
   "how many"; one was a row and the other a slider. */
const RUN_DAY_OPTIONS = Array.from(
  { length: 8 - MIN_RACE_RUN_DAYS },
  (_, i) => {
    const value = String(i + MIN_RACE_RUN_DAYS);
    return { value, label: value };
  }
);
/* The steps whose Continue waits for an answer and says which. The line
   keeps its place once the answer lands, so the page above never jumps. */
const STEPS_WITH_HINT: readonly number[] = [
  SPORT_STEP,
  2,
  3,
  4,
  5,
  RUN_PLAN_STEP,
];
/** "weight and height", "name, weight and height". */
const andList = (words: readonly string[]) =>
  words.length < 2
    ? words.join("")
    : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
/* The age the calorie estimate shows before a year of birth is given; the
   plan is never made with it, since the step waits for the year. */
const AGE_BEFORE_ANSWER = 30;
const STEP_META = [
  [
    "What would you like to work towards?",
    "Choose the focus for your training plan.",
  ],
  ["How often?", "Choose how often you lift, and for how long."],
  [LIFT_KIT_QUESTION.title, LIFT_KIT_QUESTION.hint],
  [
    "How does running fit in?",
    "Follow a plan, train for a race, or just log runs.",
  ],
  [LIFT_LIMITS_QUESTION.title, LIFT_LIMITS_QUESTION.hint],
  [
    "Start with your numbers",
    "Your name, then what sets your food targets and starting weights.",
  ],
  ["Review your plan", "Check your answers before creating your plan."],
  ["Your plan", "Your first week, built from your answers."],
  [HEALTH_CONSENT_COPY.title, HEALTH_CONSENT_COPY.stored],
  // DS12 call 2: the sport, setup's first question.
  ["How do you train?", "You can change this any time."],
  // The plan chosen on the running step; a race says its own (`Your race`).
  ["Your running plan", "What you want from it, and where you start from."],
];
/* The goal pills retain descriptions for assistive technology. */
const GOALS: ChoiceRadioOption<PrimaryGoal>[] = [
  {
    value: "hypertrophy",
    label: goalLabel("hypertrophy"),
    desc: "Higher reps, more volume",
  },
  {
    value: "strength",
    label: goalLabel("strength"),
    desc: "Heavier lifts, lower reps",
  },
  {
    value: "fat_loss",
    label: goalLabel("fat_loss"),
    desc: "Keeps muscle as you lose fat",
  },
  {
    value: "general",
    label: goalLabel("general"),
    desc: "Balanced training",
  },
  {
    value: "running",
    label: goalLabel("running"),
    desc: "Lifting that suits your runs",
  },
];

/* Setup's first question, both sports first as the flow leads with hybrid.
   "First" means the other can be added any time, which each line says, so
   Strength first promises no runs it does not plan. */
const ACTIVITIES: ChoiceRadioOption<OnboardingActivity>[] = [
  {
    value: "both",
    label: "Run + strength",
    desc: "Lifts and runs in one week",
    art: { kind: "hybrid" },
  },
  {
    value: "running",
    label: "Running first",
    desc: "Runs only. Add lifting any time",
    art: { kind: "run", pose: "run-easy" },
  },
  {
    value: "lifting",
    label: "Strength first",
    desc: "Lifts only. Add runs any time",
    art: { kind: "exercise", id: "bench-press" },
  },
];

export default function Onboarding() {
  const { user, profile, refreshProfile, signOut } = useAuth();
  // A half, marathon or ultra plan is Pro after its first week (Q85): the
  // distance control says so, and the price, to a free account.
  const { isPro: onboardingIsPro } = useSubscription();
  const navigate = useNavigate();
  /* A6: setup is answered before there is an account, and Save your plan
     makes one at its end. Signed in, setup is drawn afresh; a sign-in that
     came from Save your plan (`setupSave`) takes the answers given signed
     out and builds the plan at once. Any other account keeps its own. */
  const [setupSave] = useState(() => (user ? readSetupSave() : null));
  /* Signed out, the agreement to store health details is the person's,
     and the phone may be someone else's by the time setup is opened again:
     answers picked up cold, not in this open of the app, ask for it again
     (A6). Adopted under Save your plan's mark, they keep it. */
  const [{ draft, agreementAskedAgain }] = useState(() => {
    if (user)
      return {
        draft: setupSave
          ? adoptSignedOutDraft(user.uid, ONBOARDING_MAX_STEP)
          : loadOnboardingDraft(user.uid, ONBOARDING_MAX_STEP),
        agreementAskedAgain: false,
      };
    const kept = loadSignedOutDraft(ONBOARDING_MAX_STEP);
    if (!kept?.healthConsentVersion || signedOutAgreementThisVisit())
      return { draft: kept, agreementAskedAgain: false };
    return {
      draft: { ...kept, healthConsentVersion: undefined },
      agreementAskedAgain: true,
    };
  });
  /* Keep Save your plan open (with its mode and typed email) across a
     trip to Terms or Privacy Policy — same read-once pattern Login uses. */
  const [returningSaveForm] = useState(() => {
    if (user) return null;
    const saved = readSessionJson<{ mode?: unknown; email?: unknown }>(
      "tropos.setupSave.form"
    );
    removeSessionKey("tropos.setupSave.form");
    if (!saved) return null;
    const mode: "signUp" | "signIn" =
      saved.mode === "signIn" ? "signIn" : "signUp";
    return {
      mode,
      email: typeof saved.email === "string" ? saved.email : "",
    };
  });
  /* Signed out, the review's button opens Save your plan in its place. */
  const [saveView, setSaveView] = useState(() => returningSaveForm !== null);
  const [saveMode, setSaveMode] = useState<"signUp" | "signIn">(
    () => returningSaveForm?.mode ?? "signUp"
  );
  const [saveEmail] = useState(() => returningSaveForm?.email ?? "");
  /* Save your plan's form message, drawn in place of its lead line. */
  const [saveMessage, setSaveMessage] = useState<AccountFormMessage | null>(
    null
  );
  /* Not now at the agreement, then Leave setup: the answers are forgotten,
     and nothing writes them again on the way out. */
  const draftClosedRef = useRef(false);
  const [trainingActivity, setTrainingActivity] = useState<OnboardingActivity>(
    () => onboardingActivity(draft)
  );
  const hasLifting = trainingActivity !== "running";
  /* The flow the draft was saved in, for the step setup opens on; the flow
     as the answers stand is `flow`, below them. */
  const draftFlow = onboardingFlow(
    trainingActivity,
    draft?.runMode === "race_prep" || !!draft?.rollingGoal
  );
  const storedStep =
    draft?.step === 6
      ? 7
      : draft?.step === 2 && draft.runConfirmed === undefined
        ? 3
        : (draft?.step ?? SPORT_STEP);
  /* Priv1 call 1: the agreement to store health details, as given on this
     step of this setup (the version of the words agreed to). The account
     carries it once the plan is saved. */
  const [healthConsentVersion, setHealthConsentVersion] = useState(
    draft?.healthConsentVersion
  );
  const healthConsentGiven = hasCurrentHealthConsent({
    version: healthConsentVersion,
  });
  /* Not now: the step says why the plan needs these details, and every
     way on. Not kept: setup opens on the agreement again. */
  const [consentDeclined, setConsentDeclined] = useState(false);
  /* A draft saved past the agreement without it (setup in progress when
     the question arrived) opens on it, then goes on through the steps
     after it, its answers kept. */
  const [askConsentFirst] = useState(
    () =>
      !!draft &&
      !hasCurrentHealthConsent({ version: draft.healthConsentVersion }) &&
      draftFlow.indexOf(storedStep) > draftFlow.indexOf(HEALTH_CONSENT_STEP)
  );
  const [step, setStep] = useState(() => {
    if (askConsentFirst) return HEALTH_CONSENT_STEP;
    return resumeStepIn(draftFlow, storedStep);
  });
  /* Which way the last step change went: forward on Continue, back on Back
     and on an edit from the review. A step shown when setup opens (a fresh
     account, a resumed draft) has none, and just shows (Pol1). */
  const [stepMove, setStepMove] = useState<-1 | 0 | 1>(0);
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const onboardingCompletedRef = useRef(false);
  const [saveError, setSaveError] = useState("");
  /* Asked again at the review, I agree goes back to the review. */
  const [returnToReview, setReturnToReview] = useState(
    askConsentFirst
      ? agreementAskedAgain && draft?.step === 7
      : (draft?.returnToReview ?? false)
  );
  const [displayName, setDisplayName] = useState(() =>
    startingDisplayName(draft?.displayName, user)
  );
  /* The name Apple shares is set on the account just after it is made,
     and setup can open before it lands; it is taken when it arrives, while
     the person has not typed one of their own. */
  const [nameTyped, setNameTyped] = useState(
    chosenDraftName(draft?.displayName, user?.email) !== undefined
  );
  /* Start my plan was pressed without a name it can publish: the field says
     why from then on, rather than greeting an empty box with an error. */
  const [nameAsked, setNameAsked] = useState(false);
  /* Soc15: a friend's invite code, from a link opened on this device or
     typed on the last step. Used once the plan is made. */
  const [inviteCode, setInviteCode, inviteRevision] = useInviteCodeInput(
    setupSave?.inviteCode
  );
  /* App1 Q55: the email opt-in, off until the person turns it on (§14n
     (55)), and asked only of an account that has never answered: running
     setup again does not ask again; Settings → Notifications has the
     switches. Not kept in the draft, so a setup picked up later asks
     afresh rather than carry a yes forward. */
  const askEmail =
    EMAIL_UPDATES_LIVE && !emailConsentAnswered(profile?.emailConsent);
  /* Kept across Save your plan's sign-in (`setupSave`), and nowhere
     longer. */
  const [emailOptIn, setEmailOptIn] = useState(setupSave?.emailOptIn ?? false);
  const arrivedName = profile?.displayName?.trim() ?? "";
  const [seenArrivedName, setSeenArrivedName] = useState(arrivedName);
  if (arrivedName !== seenArrivedName) {
    setSeenArrivedName(arrivedName);
    if (arrivedName && !nameTyped) setDisplayName(arrivedName);
  }
  /* "Got past a step" from a draft that predates its flag. The sport (9)
     is asked first though its number is the highest, so a draft saved on it
     is past nothing. */
  const pastStep = (n: number) =>
    Boolean(draft && draft.step !== SPORT_STEP && draft.step > n);
  /* DS12 call 2: the sport is answered by a tap, never by the value it
     arrives on. A draft from before it was asked first was past it. */
  const [activityConfirmed, setActivityConfirmed] = useState(
    draft?.activityConfirmed ?? Boolean(draft && draft.step !== SPORT_STEP)
  );
  const [goalConfirmed, setGoalConfirmed] = useState(
    draft?.goalConfirmed ?? pastStep(0)
  );
  /* Running first answers the goal (Support my running), since its flow
     asks no lifting goal; leaving Running first unasks it again. */
  const [liftGoalPreference, setLiftGoalPreference] = useState(
    draft?.liftGoalPreference
  );
  const [runningConfirmed, setRunConfirmed] = useState(
    draft?.runConfirmed ?? pastStep(3)
  );
  /* The same shape as goalConfirmed above: the VALUE a control sits on and
     the fact that the user chose it are two different things, and only the
     second may become a personal input. Equipment, experience and the age
     range all arrived on a value and were written to the profile unread —
     equipment shapes the generated plan, experience sets the starting
     loads, and the age feeds the calorie estimate. The year of birth that
     replaced the age range (App1, Q57) starts empty, so it is always the
     person's own answer. */
  const [equipmentConfirmed, setEquipmentConfirmed] = useState(
    draft?.equipmentConfirmed ?? pastStep(2)
  );
  const [experienceConfirmed, setExperienceConfirmed] = useState(
    draft?.experienceConfirmed ?? pastStep(2)
  );
  const [liftDaysConfirmed, setLiftDaysConfirmed] = useState(
    draft?.liftDaysConfirmed ??
      Boolean(draft && draft.trainingActivity !== "running" && pastStep(1))
  );
  /* Height and weight keep their numbers — a spin dial has to point
     somewhere, and the plan preview on the steps BEFORE this one needs a
     figure to estimate against. What changes is that the number is not
     treated as the user's until they supply it: the fields render empty
     and `BodyInputs` reports unanswered as invalid. */
  const [bodyAnswered, setBodyAnswered] = useState(
    draft?.bodyAnswered ?? Boolean(draft && savedPastStep(draft.step, 5))
  );
  const [primaryGoal, setPrimaryGoal] = useState<
    OnboardingDraft["primaryGoal"]
  >(
    trainingActivity === "running"
      ? "running"
      : (draft?.primaryGoal ?? "hypertrophy")
  );
  const [liftDaysPreference, setDaysPerWeek] = useState<
    Exclude<OnboardingDraft["daysPerWeek"], 0>
  >(draft?.liftDaysPreference ?? (draft?.daysPerWeek || 4));
  const daysPerWeek = hasLifting ? liftDaysPreference : 0;
  // Lift4 (5): asked with the days, and the plan is built to fit it.
  const [sessionMinutes, setSessionMinutes] = useState<
    NonNullable<OnboardingDraft["sessionMinutes"]>
  >(draft?.sessionMinutes ?? 60);
  const [equipment, setEquipment] = useState<OnboardingDraft["equipment"]>(
    draft?.equipment ?? "full_gym"
  );
  // "What do you have?" (Lift4 (11)): optional, beside the setups. The bar
  // starts from the setup chosen: on for a home gym, off for Minimal and
  // for no equipment.
  const [pullUpBar, setPullUpBar] = useState(
    draft?.pullUpBar ?? pullUpBarWhenChosen(draft?.equipment)
  );
  // H5: how many pull-ups they can do, asked beside a bar. Unanswered, the
  // plan goes by level.
  const [pullUps, setPullUps] = useState(draft?.pullUps);
  const [barbellAtHome, setBarbellAtHome] = useState(
    draft?.barbellAtHome ?? false
  );
  const [smallPlates, setSmallPlates] = useState(draft?.smallPlates ?? false);
  // Lift4 (10): asked with a race. Unanswered, the plan takes yes for
  // Support my running and no otherwise (`buildOnboardingPlan`).
  const [raceLegTrim, setRaceLegTrim] = useState<boolean | undefined>(
    draft?.raceLegTrim
  );
  // Eng1 call 2: the days that usually suit them; null is "Lay it out for
  // me", the default week.
  const [trainingDays, setTrainingDays] = useState<UsualDays>(
    draft?.trainingDays?.length ? draft.trainingDays : null
  );
  // Until the person picks one, the draft week is a beginner's: an unknown
  // level is a beginner's everywhere (Lift4 (5)).
  const [experience, setExperience] = useState<OnboardingDraft["experience"]>(
    draft?.experience ?? "beginner"
  );
  const [chosenRunFrequency, setRunFrequency] = useState<
    OnboardingDraft["runFrequency"]
  >(draft?.runFrequency ?? "occasional");
  const runFrequency =
    trainingActivity === "lifting" ? "none" : chosenRunFrequency;
  const runConfirmed = trainingActivity === "lifting" || runningConfirmed;
  const [chosenRunMode, setRunMode] = useState<
    "freeform" | "race_prep" | "starter" | "rolling"
  >(
    draft?.runMode === "race_prep" || draft?.runMode === "starter"
      ? draft.runMode
      : draft?.rollingGoal
        ? "rolling"
        : "freeform"
  );
  /* Run24 (3): free running's plan with no race date, and its goal. The
     plan is free running's on the profile; the draft keeps the goal. */
  const [rollingGoal, setRollingGoal] = useState<RollingGoal>(
    draft?.rollingGoal ?? "keep_fit"
  );
  /* Run9's starter goal, 30 minutes without stopping, is offered to
     someone who runs only and to anyone new to running; a lifter who
     already runs keeps free running and race prep. */
  const starterOffered =
    trainingActivity === "running" || runFrequency === "new";
  const runMode =
    chosenRunMode === "starter" && !starterOffered ? "freeform" : chosenRunMode;
  /** A race or an ongoing plan has a screen of its own after this one. */
  const runPlanAhead =
    runConfirmed &&
    runFrequency !== "none" &&
    (runMode === "race_prep" || runMode === "rolling");
  const flow = onboardingFlow(trainingActivity, runPlanAhead);
  // Read where a step is counted, not a reason to count it again.
  const runPlanAheadRef = useRef(runPlanAhead);
  useEffect(() => {
    runPlanAheadRef.current = runPlanAhead;
  });
  /** The run mode setup saves: a plan with no race date is free running's,
   *  with its goal beside it. */
  const draftRunMode = runMode === "rolling" ? "freeform" : runMode;
  const draftRollingGoal = runMode === "rolling" ? rollingGoal : null;
  // The starter goal's runs a week, two or three, three unless asked for
  // two; apart from a race plan's, which starts at two (Pgm7 A7).
  const [starterRunDays, setStarterRunDays] = useState<number>(() =>
    draft?.runMode === "starter" || draft?.runDaysPicked
      ? Math.min(STARTER_MOST_RUNS_A_WEEK, Math.max(2, draft.weeklyRunDays))
      : STARTER_MOST_RUNS_A_WEEK
  );
  // At least two, a race plan's least (A7), for a draft saved before that.
  const [weeklyRunDays, setWeeklyRunDays] = useState(
    Math.max(MIN_RACE_RUN_DAYS, draft?.weeklyRunDays ?? MIN_RACE_RUN_DAYS)
  );
  // The runs a week the plan is built on: the starter goal's own count.
  const [runDaysPicked, setRunDaysPicked] = useState(
    draft?.runDaysPicked ?? false
  );
  const planRunDays = runMode === "starter" ? starterRunDays : weeklyRunDays;
  function pickRunDays(value: string) {
    const days = Number(value);
    setRunDaysPicked(true);
    setWeeklyRunDays(days);
    setStarterRunDays(Math.min(STARTER_MOST_RUNS_A_WEEK, days));
  }
  const [raceDistance, setRaceDistance] = useState<RaceDistance>(
    draft?.raceDistance ?? "10k"
  );
  /* The unit distances and paces are read in, asked on the running step.
     It starts on the phone's own; an account's "km" is the default every
     account is made with, so only "mi" there is a choice. */
  const [distanceUnit, setDistanceUnit] = useState<DistanceUnit>(
    () =>
      draft?.distanceUnit ??
      (profile?.preferredDistanceUnit === "mi" ? "mi" : deviceDistanceUnit())
  );
  /* Run26 (2): the race's total climb, typed in metres (feet for miles),
     which makes a trail plan at any distance. */
  const [raceClimbText, setRaceClimbText] = useState(() =>
    climbFieldText(draft?.raceClimbM, distanceUnit)
  );
  const raceClimbM = parseClimbField(raceClimbText, distanceUnit);
  const [raceTargetDate, setRaceTargetDate] = useState(
    draft?.raceTargetDate ?? ""
  );
  /* A race entered, or the distance run on your own (Run9). Nothing is
     chosen until the person answers. */
  const [raceEntry, setRaceEntry] = useState<RaceGoalEntry | undefined>(
    draft?.raceEntry
  );
  /* A race chosen from the list: its Space's id and its name, which the
     race goal is saved with, as the run-plan editor saves them. A distance
     or date changed by hand, or a goal run on your own, is no listed
     race's, so either clears them. */
  const [raceEventSpaceId, setRaceEventSpaceId] = useState(
    draft?.raceEventSpaceId ?? ""
  );
  const [raceEventName, setRaceEventName] = useState(
    draft?.raceEventName ?? ""
  );
  const forgetPickedRace = () => {
    setRaceEventSpaceId("");
    setRaceEventName("");
  };
  const pickRace = (race: PickedRace) => {
    setRaceDistance(race.distance);
    setRaceTargetDate(race.dateKey);
    setRaceEventName(race.name.slice(0, 60));
    setRaceEventSpaceId(race.id);
  };
  // Adaptive paces §10.2: an optional recent race, which sets the paces.
  const [recentRaceDistance, setRecentRaceDistance] = useState<
    NonNullable<OnboardingDraft["recentRaceDistance"]>
  >(draft?.recentRaceDistance ?? "5k");
  const [recentRaceHours, setRecentRaceHours] = useState(
    draft?.recentRaceHours ?? ""
  );
  const [recentRaceMinutes, setRecentRaceMinutes] = useState(
    draft?.recentRaceMinutes ?? ""
  );
  const [recentRaceSeconds, setRecentRaceSeconds] = useState(
    draft?.recentRaceSeconds ?? ""
  );
  // C2: how long ago it was, which decides whether it sets the paces.
  const [recentRaceAge, setRecentRaceAge] = useState(
    draft?.recentRaceAge ?? null
  );
  // R5: the running a race plan starts from.
  const [runningWeekMinutes, setRunningWeekMinutes] = useState(
    draft?.runningWeekMinutes ?? ""
  );
  const [runningLongestMinutes, setRunningLongestMinutes] = useState(
    draft?.runningLongestMinutes ?? ""
  );
  // C1: how far that run was, optional, as typed in their unit.
  const [runningLongestDistance, setRunningLongestDistance] = useState(
    draft?.runningLongestDistance ?? ""
  );
  /* What was already typed on the race's screen is the same distance in the
     other unit; a climb it can't read stays as typed, to be corrected. */
  const changeDistanceUnit = (next: DistanceUnit) => {
    if (next === distanceUnit) return;
    if (raceClimbM !== null) setRaceClimbText(climbFieldText(raceClimbM, next));
    const longestKm = longestRunKmFromText(
      runningLongestDistance,
      distanceUnit
    );
    if (longestKm) setRunningLongestDistance(longestRunKmText(longestKm, next));
    setDistanceUnit(next);
  };
  const [injuries, setInjuries] = useState<string[]>(draft?.injuries ?? []);
  const [gender, setGender] = useState<OnboardingDraft["gender"]>(
    draft?.gender ?? "unspecified"
  );
  // App1 (Q57; the owner chose a year of birth, 13 November 2026): the
  // year as typed.
  const [birthYearText, setBirthYearText] = useState(
    draft?.birthYearText ?? ""
  );
  const [heightCm, setHeightCm] = useState(draft?.heightCm ?? 175);
  const [weightKg, setWeightKg] = useState(draft?.weightKg ?? 75);
  const [heightUnit, setHeightUnit] = useState<OnboardingDraft["heightUnit"]>(
    draft?.heightUnit ?? "cm"
  );
  const [weightDisplayUnit, setWeightDisplayUnit] = useState<
    "kg" | "lbs" | "st"
  >(draft?.weightDisplayUnit ?? draft?.weightUnit ?? "kg");
  const weightUnit = weightDisplayUnit === "st" ? "lbs" : weightDisplayUnit;
  const [goalWeightText, setGoalWeightText] = useState(
    draft?.goalWeightText ?? ""
  );
  const [paceKgPerWeek, setPaceKgPerWeek] = useState<0.25 | 0.5 | 0.75>(
    draft?.paceKgPerWeek ?? 0.5
  );
  const liftUnit = liftUnitForBodyWeight(weightDisplayUnit);
  const [metricsValid, setMetricsValid] = useState(true);
  // Existing optional motivation is retained in resumed drafts; no extra setup prompt.
  const trainingWhy = draft?.trainingWhy ?? "";
  const currentDate = useLocalDateKey();
  /* The year of birth, checked in the year's terms (src/lib/age.ts): this
     year less 18 or earlier passes, and a later year is refused with the
     age gate's line. */
  const birthYear = parseBirthYear(birthYearText);
  const birthYearIssue =
    birthYear === null ? null : birthYearProblem(birthYear, currentDate);
  // The age the calorie estimate uses, worked out as profileAge will.
  const age = useMemo(() => {
    const year = parseBirthYear(birthYearText);
    return year !== null && birthYearProblem(year, currentDate) === null
      ? ageFromBirthYear(year, currentDate)
      : null;
  }, [birthYearText, currentDate]);
  const answers = useMemo<OnboardingDraft>(
    () => ({
      step,
      primaryGoal,
      daysPerWeek,
      equipment,
      runFrequency,
      runMode: draftRunMode,
      rollingGoal: draftRollingGoal,
      weeklyRunDays: planRunDays,
      runDaysPicked,
      raceDistance,
      raceTargetDate,
      raceEntry,
      ...(raceEventSpaceId ? { raceEventSpaceId, raceEventName } : {}),
      ...(raceClimbM ? { raceClimbM } : {}),
      injuries,
      gender,
      birthYearText,
      heightCm,
      weightKg,
      heightUnit,
      weightUnit,
      trainingWhy,
      experience,
      goalConfirmed,
      activityConfirmed,
      runConfirmed,
      equipmentConfirmed,
      experienceConfirmed,
      liftDaysConfirmed,
      bodyAnswered,
      displayName,
      weightDisplayUnit,
      returnToReview,
      trainingActivity,
      liftGoalPreference,
      liftDaysPreference,
      sessionMinutes,
      barbellAtHome,
      pullUpBar,
      pullUps,
      smallPlates,
      raceLegTrim,
      ...(trainingDays ? { trainingDays } : {}),
      recentRaceDistance,
      recentRaceHours,
      recentRaceMinutes,
      recentRaceSeconds,
      ...(recentRaceAge ? { recentRaceAge } : {}),
      runningWeekMinutes,
      runningLongestMinutes,
      runningLongestDistance,
      distanceUnit,
      goalWeightText,
      paceKgPerWeek,
      healthConsentVersion,
    }),
    [
      step,
      primaryGoal,
      daysPerWeek,
      equipment,
      runFrequency,
      draftRunMode,
      draftRollingGoal,
      planRunDays,
      runDaysPicked,
      raceDistance,
      raceTargetDate,
      raceEntry,
      raceEventSpaceId,
      raceEventName,
      raceClimbM,
      injuries,
      gender,
      birthYearText,
      heightCm,
      weightKg,
      heightUnit,
      weightUnit,
      trainingWhy,
      experience,
      goalConfirmed,
      activityConfirmed,
      runConfirmed,
      equipmentConfirmed,
      experienceConfirmed,
      liftDaysConfirmed,
      bodyAnswered,
      displayName,
      weightDisplayUnit,
      returnToReview,
      trainingActivity,
      liftGoalPreference,
      liftDaysPreference,
      sessionMinutes,
      barbellAtHome,
      pullUpBar,
      pullUps,
      smallPlates,
      raceLegTrim,
      trainingDays,
      recentRaceDistance,
      recentRaceHours,
      recentRaceMinutes,
      recentRaceSeconds,
      recentRaceAge,
      runningWeekMinutes,
      runningLongestMinutes,
      runningLongestDistance,
      distanceUnit,
      goalWeightText,
      paceKgPerWeek,
      healthConsentVersion,
    ]
  );
  useEffect(() => {
    if (saving || onboardingCompletedRef.current || draftClosedRef.current)
      return;
    if (user) saveOnboardingDraft(user.uid, answers);
    else saveSignedOutDraft(answers);
  }, [user, saving, answers]);
  /* Google Analytics hears nothing before the agreement, whose line says
     what it counts and how to turn it off: from its showing on, or from a
     draft that already carries the agreement, it may run. */
  const agreementShown = step === HEALTH_CONSENT_STEP || healthConsentGiven;
  /* The line's Turn off: this device stops at once, and the choice goes to
     the account with the plan (`completeOnboarding`), unless the account
     has one already. */
  const [analyticsOff, setAnalyticsOff] = useState(
    () => !usageAnalyticsOnThisDevice()
  );
  const turnOffAnalytics = () => {
    setUsageAnalytics(false);
    setAnalyticsOff(true);
  };
  useEffect(() => {
    if (agreementShown) noteAnalyticsNoticeShown();
  }, [agreementShown]);
  // Setup opened (A6's first-run events): counted on Tropos's server,
  // never sent to Google, once a launch.
  useEffect(() => {
    trackSetupStarted();
  }, []);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const nameWanted = useRef(false);
  const [fineTuneOpen, setFineTuneOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const revealRef = useRef<HTMLDivElement>(null);
  const keyboard = useKeyboardInset();
  // WKWebView reports the keyboard after focus. Bring the active field
  // back into view when the space above it changes, including a switch
  // between the full keyboard and a number pad.
  useEffect(() => {
    const field = document.activeElement;
    if (
      keyboard &&
      field instanceof HTMLInputElement &&
      scrollRef.current?.contains(field)
    ) {
      // Allow the browser's own focus scroll to finish before centring it.
      const frame = requestAnimationFrame(() => {
        if (document.activeElement === field) {
          field.scrollIntoView?.({ block: "center", behavior: "instant" });
        }
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [keyboard]);
  useEffect(() => {
    trackLifecycle("onboarding_step_viewed", {
      step: STEP_IDS[step],
      stepIndex: onboardingFlow(
        trainingActivity,
        runPlanAheadRef.current
      ).indexOf(step),
    });
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    // Sent back from the review for a name: the field is where to be.
    if (nameWanted.current) {
      nameWanted.current = false;
      document.getElementById("onboarding-name")?.focus();
      return;
    }
    headingRef.current?.focus({ preventScroll: true });
  }, [step, trainingActivity]);
  /* Not now and Go back change the agreement's whole screen: it starts
     from the top, and its heading takes focus. */
  useEffect(() => {
    if (step !== HEALTH_CONSENT_STEP) return;
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    headingRef.current?.focus({ preventScroll: true });
  }, [step, consentDeclined]);
  /* Signed out at the review, Save your plan is the next screen. */
  useEffect(() => {
    if (!user && step === 7) void loadSaveYourPlan().catch(() => {});
  }, [user, step]);
  /* Save your plan opens, and closes back to the review, at the top. */
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    headingRef.current?.focus({ preventScroll: true });
  }, [saveView]);
  /* Goal weight (optional): the target weight owns the nutrition direction
     (goalWeightPlan's locked MacroFactor model), so an empty box holds the
     current weight, as before. Typed in the person's weight unit. */
  const goalWeightNumber = /^(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(
    goalWeightText.trim()
  )
    ? Number(goalWeightText.trim().replace(",", "."))
    : NaN;
  const goalWeightKgInput = useMemo(() => {
    if (!Number.isFinite(goalWeightNumber)) return null;
    const kg =
      weightUnit === "lbs" ? lbToKg(goalWeightNumber) : goalWeightNumber;
    return kg >= WEIGHT_KG.min && kg <= WEIGHT_KG.max ? kg : null;
  }, [goalWeightNumber, weightUnit]);
  const goalWeightInvalid =
    goalWeightText.trim() !== "" && goalWeightKgInput === null;
  const changeWeightDisplayUnit = (next: "kg" | "lbs" | "st") => {
    const nextGoalUnit = next === "st" ? "lbs" : next;
    if (nextGoalUnit !== weightUnit && Number.isFinite(goalWeightNumber)) {
      // Convert even an out-of-range number: changing units cannot turn an
      // invalid 500 kg target into a valid 500 lb target.
      const kg =
        weightUnit === "lbs" ? lbToKg(goalWeightNumber) : goalWeightNumber;
      // Keep conversion precision: a one-decimal display would move 30 kg
      // below the accepted minimum (66.1 lb) and 300 kg above its maximum.
      const displayed = nextGoalUnit === "lbs" ? kgToLb(kg) : kg;
      setGoalWeightText(String(Number(displayed.toFixed(6))));
    }
    setWeightDisplayUnit(next);
  };
  const currentUnderDeficitBmi =
    bodyAnswered &&
    isBelowDeficitBmi({
      currentKg: weightKg,
      targetKg: weightKg,
      heightCm,
    });
  const goalPlan = useMemo(
    () =>
      resolveGoalWeightPlan({
        currentKg: weightKg,
        targetKg: goalWeightKgInput ?? weightKg,
        rateKgPerWeek: paceKgPerWeek,
        heightCm: bodyAnswered ? heightCm : null,
      }),
    [weightKg, goalWeightKgInput, paceKgPerWeek, bodyAnswered, heightCm]
  );
  const deficitBlockedByBmi = Boolean(
    goalPlan.deficitBlockedByBmi ||
    (primaryGoal === "fat_loss" && currentUnderDeficitBmi)
  );
  /* Lose fat asks for the weight it is aiming at, below the weight now
     (A5 STATUS 2026-11-01). Left empty, the plan started at maintenance,
     the aim and the calories disagreeing; every other goal keeps the box
     optional. The target still sets the direction (goalWeightPlan). When
     BMI is already below 18.5, Tropos does not require or apply a deficit. */
  const goalWeightRequired =
    primaryGoal === "fat_loss" && !currentUnderDeficitBmi;
  const goalWeightMissing = goalWeightRequired && goalWeightText.trim() === "";
  const goalWeightNotBelow =
    goalWeightRequired &&
    goalWeightKgInput !== null &&
    goalPlan.direction !== "lose" &&
    !goalPlan.deficitBlockedByBmi;
  const paceLabel = (kg: number) =>
    weeklyPaceText(kg, bodyWeightRateUnit(weightUnit));
  // Stored only when answered: Prefer not to say stores no sex, and the
  // maths take the midpoint (`src/lib/sex.ts`).
  const sex = sexFromAnswer(gender);
  /* Asked of someone who runs already: a new runner has no recent race to
     give. Typed in a box each for hours (a half's or a marathon's), minutes
     and seconds, because a phone's number pad has no colon. Blank is no
     answer, and an answer the plan can't read holds the step until it's
     corrected or cleared. */
  const askRecentRace =
    runConfirmed &&
    (runFrequency === "occasional" || runFrequency === "regular");
  const recentRaceTakesHours =
    recentRaceDistance === "half" || recentRaceDistance === "marathon";
  const recentRace = useMemo(() => {
    const hours = recentRaceTakesHours ? recentRaceHours : "";
    if (
      !askRecentRace ||
      (hours === "" && recentRaceMinutes === "" && recentRaceSeconds === "")
    )
      return null;
    const seconds = recentRaceSeconds.padStart(2, "0");
    // With no hours the minutes hold them all: a half in "105" minutes.
    return benchmarkFromRaceTime(
      recentRaceDistance,
      hours === ""
        ? `${recentRaceMinutes || "0"}:${seconds}`
        : `${hours}:${recentRaceMinutes || "0"}:${seconds}`
    );
  }, [
    askRecentRace,
    recentRaceDistance,
    recentRaceTakesHours,
    recentRaceHours,
    recentRaceMinutes,
    recentRaceSeconds,
  ]);
  const recentRaceBenchmark =
    recentRace && !("error" in recentRace) ? recentRace : null;
  // Until it's answered, no pace is set from it.
  const recentRaceIsOld = recentRaceAge === null || raceIsOld(recentRaceAge);
  /* R5: someone who runs already, setting up a race plan or a plan with
     no race date (Run24 (3)), says how much they run, and the plan starts
     there. Someone new to running starts with the run-walk weeks instead. */
  const askRunningNow =
    runConfirmed &&
    (runMode === "race_prep" || runMode === "rolling") &&
    (runFrequency === "occasional" || runFrequency === "regular");
  const runningLongestKm = longestRunKmFromText(
    runningLongestDistance,
    distanceUnit
  );
  const runningStart = useMemo<RunningBaseline | null>(
    () =>
      askRunningNow
        ? {
            version: 1,
            experience: runFrequency === "regular" ? "regular" : "building",
            weeklyMinutes: Number(runningWeekMinutes || NaN),
            longestRunMinutes: Number(runningLongestMinutes || NaN),
            ...(runningLongestKm === undefined
              ? {}
              : { longestRunKm: runningLongestKm }),
            confirmedAt: currentDate,
            source: "self_reported",
          }
        : null,
    [
      askRunningNow,
      runFrequency,
      runningWeekMinutes,
      runningLongestMinutes,
      runningLongestKm,
      currentDate,
    ]
  );
  /* A race plan holds for both numbers. The ongoing plan is where a runner
     starts, so it goes on with neither, on its own first weeks, as Run plan
     in Settings starts it. A distance typed alone is half an answer: the
     plan can't use it without the minutes, so it holds and says so. */
  const runningNowSkipped =
    runMode === "rolling" &&
    runningWeekMinutes === "" &&
    runningLongestMinutes === "" &&
    runningLongestDistance === "";
  const runningStartValid =
    runningStart === null ||
    runningNowSkipped ||
    isRunningBaseline(runningStart);
  const runningLongestKmOff = longestRunKmIsOff(runningStart);
  /* What the save builds the run plan from, which the race preview reads
     too, so the longest run setup states is the plan's: the typed race over
     the stored benchmark, and the starting point typed here over the stored
     one. */
  const planRunFitness = useMemo(
    () =>
      recentRaceBenchmark
        ? { ...recentRaceBenchmark, pendingConfirmation: recentRaceIsOld }
        : profile?.runFitness,
    [recentRaceBenchmark, recentRaceIsOld, profile?.runFitness]
  );
  const planRunningBaseline = isRunningBaseline(runningStart)
    ? runningStart
    : (profile?.runningBaseline ?? null);
  // Only where the question is asked, so an answer left behind by a changed
  // kit or level shapes nothing (H5).
  const askedPullUps = asksPullUps(equipment, pullUpBar, experience)
    ? pullUps
    : undefined;
  // Before a hybrid athlete has answered the running question, show the
  // ongoing plan we would suggest. Nothing is saved as a running answer.
  const suggestRuns =
    step === 1 && trainingActivity === "both" && !runConfirmed;
  const plan = useMemo(
    () =>
      buildOnboardingPlan(
        {
          primaryGoal,
          daysPerWeek,
          equipment,
          gender,
          birthYearText,
          experience,
          runFrequency,
          runMode: draftRunMode,
          rollingGoal: suggestRuns ? rollingGoal : draftRollingGoal,
          weeklyRunDays: planRunDays,
          raceDistance,
          raceTargetDate,
          raceEventName: raceEventName || undefined,
          ...(raceClimbM ? { raceClimbM } : {}),
          injuries,
          weightKg,
          sessionMinutes,
          barbellAtHome: takesBarbellAtHome(equipment) && barbellAtHome,
          ...(takesPullUpBar(equipment) ? { pullUpBar } : {}),
          pullUps: askedPullUps,
          smallPlates: takesSmallPlates(equipment) && smallPlates,
          raceLegTrim,
          ...(trainingDays ? { trainingDays } : {}),
          weightDisplayUnit,
        },
        goalPlan.fitnessGoal,
        currentDate,
        {
          runningBaseline: planRunningBaseline,
          runTimeLimits: profile?.runTimeLimits,
          runFitness: planRunFitness,
        }
      ),
    [
      primaryGoal,
      daysPerWeek,
      equipment,
      gender,
      birthYearText,
      experience,
      runFrequency,
      draftRunMode,
      draftRollingGoal,
      suggestRuns,
      rollingGoal,
      planRunDays,
      raceDistance,
      raceTargetDate,
      raceEventName,
      raceClimbM,
      injuries,
      weightKg,
      sessionMinutes,
      barbellAtHome,
      pullUpBar,
      askedPullUps,
      smallPlates,
      raceLegTrim,
      trainingDays,
      weightDisplayUnit,
      goalPlan.fitnessGoal,
      currentDate,
      planRunningBaseline,
      profile?.runTimeLimits,
      planRunFitness,
    ]
  );
  /* G1: the target counts the training in this plan, runs with lifts.
     Worked out on the two steps that show it, About you and the review,
     which is also the one that saves. */
  const trained = setupActivityLevel({
    plan: step === 5 || step === 7 ? plan : null,
    liftDays: daysPerWeek,
    body: { weightKg, heightCm, age: age ?? AGE_BEFORE_ANSWER, sex },
    runFrequency,
    runFitness: planRunFitness,
    today: currentDate,
    unit: distanceUnit,
  });
  const { activityLevel } = trained;
  const tdee = useMemo(
    () =>
      calculateTDEE(
        weightKg,
        heightCm,
        age ?? AGE_BEFORE_ANSWER,
        activityLevel,
        goalPlan.fitnessGoal,
        sex,
        goalPlan.dailyOffset
      ),
    [weightKg, heightCm, age, activityLevel, goalPlan, sex]
  );
  const legTrimCut = useMemo(
    () => raceLegTrimCut(plan.programState.workouts),
    [plan.programState.workouts]
  );
  /* DS12 call 3: the plan reveal's season reads the profile this plan
     saves with. One object per plan, since the season's weeks are kept
     against it (`usePlanShape`). */
  const revealProfile = useMemo(
    () => plan.profileUpdates as unknown as UserProfile,
    [plan]
  );
  const limitationChanges = useMemo(
    () => injuryChanges(plan.programState.workouts, injuries),
    [plan.programState.workouts, injuries]
  );
  const effectiveRunMode = plan.profileUpdates.runMode;
  const effectiveRunDays = plan.profileUpdates.weeklyRunDaysTarget;
  // Run21 (5): a long run's minutes at a confirmed easy pace, the one the
  // plan itself uses: a race typed here is the benchmark the save keeps.
  const easyPaceSPerKm = planningEasyPaceSPerKm(planRunFitness);
  // C3: a new runner's plan spaces its runs, so the days picked can hold
  // more than it takes. The day picker says so.
  const newRunnerDaysInput = {
    weekSchedule: plan.weekSchedule,
    newRunnerUntil: newRunnerUntil(runFrequency, currentDate),
    today: currentDate,
  };
  const newRunnerDays = newRunnerDaysLine(newRunnerDaysInput);
  const intervalPaceSPerKm = plannedIntervalPaceSPerKm(planRunFitness);
  // C1: a long run's minutes on a card, at the pace the plan sizes it at:
  // that one, or the longest run's typed here.
  const longRunPace = longRunPaceSPerKm(
    { runFitness: planRunFitness, runningBaseline: planRunningBaseline },
    plan.programState.runPlan
  );
  /* Deep dive D8, Run24 (1): the preview runs the plan the save builds,
     with its easy pace, time limits and starting point; without the easy
     pace a runner who typed a slow race was told the longest run of a plan
     built at no pace at all (32 km for a marathon the plan takes to 20). */
  const racePreview = useMemo(
    () =>
      getRaceGoalPlannerState({
        distance: raceDistance,
        climbM: raceClimbM ?? 0,
        targetDate: raceTargetDate,
        currentDate,
        liftDays: daysPerWeek,
        weeklyRunDays,
        weekSchedule: plan.weekSchedule,
        newRunnerUntil: newRunnerUntil(runFrequency, currentDate),
        runningBaseline: planRunningBaseline,
        runTimeLimits: profile?.runTimeLimits,
        easyPaceSPerKm,
        injuries,
        distanceUnit,
      }),
    [
      raceDistance,
      raceClimbM,
      raceTargetDate,
      currentDate,
      daysPerWeek,
      weeklyRunDays,
      plan.weekSchedule,
      runFrequency,
      planRunningBaseline,
      profile?.runTimeLimits,
      easyPaceSPerKm,
      injuries,
      distanceUnit,
    ]
  );
  /** The plan with no race date being saved, if any (Run24 (3)). */
  const savedRollingGoal =
    plan.programState.runPlan?.mode === "rolling"
      ? (plan.programState.runPlan.rollingGoal ?? null)
      : null;
  /* B2: the weeks the plan holds, its first whole one first. A week of few
     minutes runs fewer days than chosen: the days control says so, and the
     draft week and the summary show the runs the plan has. */
  const planWeeks = useMemo(
    () =>
      savedRollingGoal
        ? rollingSetupWeeks(revealProfile, savedRollingGoal, currentDate)
        : effectiveRunMode === "race_prep"
          ? racePreview.wholeWeeks
          : [],
    [
      savedRollingGoal,
      revealProfile,
      currentDate,
      effectiveRunMode,
      racePreview.wholeWeeks,
    ]
  );
  const runsInWeeks = planWeeks.map((week) => week.length);
  const runsForNow = runDaysForNowLine({
    runsAWeek: runsInWeeks,
    runDays: weeklyRunDays,
    today: currentDate,
    newRunnerUntil: newRunnerUntil(runFrequency, currentDate),
  });
  const runsAWeek = runsAWeekLine(runsInWeeks, effectiveRunDays);
  // What the target gives, which is less than the pace picked where the
  // lowest target decides it.
  const flooredPaceKg = paceAtFloor(goalPlan, tdee);
  const pace =
    flooredPaceKg === null
      ? paceLabel(paceKgPerWeek)
      : flooredPaceLabel(flooredPaceKg, weightUnit);
  const dailyTarget = {
    calories: tdee.targetCalories,
    protein: tdee.protein,
    carbs: tdee.carbs,
    fat: tdee.fat,
    /* A plan that builds to more runs says its count is a typical week's: "Set
       for 3 runs a week" stood under "2 runs a week, building to 5". */
    training:
      Math.max(0, ...runsInWeeks) > (runsInWeeks[0] ?? 0)
        ? trained.typicalLine
        : trained.line,
    note:
      goalPlan.direction === "maintain"
        ? "Enough to hold your weight while you start. Set a goal weight any time in Settings → Nutrition."
        : pace
          ? `To ${goalPlan.direction === "lose" ? "lose" : "gain"} about ${pace} a week.`
          : "Enough to hold your weight.",
  };
  const firstTrialWeek =
    planWeeks.findIndex((week) =>
      week.some((run) => run.templateId === "time_trial_3k")
    ) + 1 || null;
  const shownWeek = newRunnerWeek({
    ...newRunnerDaysInput,
    weekSchedule: layoutThePlanRuns(plan.weekSchedule, planWeeks[0]),
  });
  // B5: or that a race plan's days can't hold the week they run now.
  const runDaysNote =
    runsForNow ??
    (draftRunMode === "race_prep" ? racePreview.runDaysHold : null);
  /* The name is asked first on the numbers step; the word filter loads from
     setup's first screen, and until it has, the name waits (valid false,
     nothing to say). */
  const wordFilter = useWordFilter();
  const displayNameValidation = validateDisplayName(displayName, wordFilter);
  const nameMessage =
    displayNameValidation.trimmed === ""
      ? nameAsked
        ? "Enter a name first."
        : null
      : displayNameValidation.message;
  /* A race with no date is not a race plan. Run9a lands a persisted
     race_prep with no usable date on the freeform substrate rather than
     leaving a dangling raceGoal. Eng1 call 18 (owner, 28 November 2026):
     that substrate holds the race distance's plan with no race date
     (`rollingGoalForRace`) until a date is set, so a race picked with no
     date is a plan, said as one under the date field, and the step goes
     on. A date in the past still holds it. */
  const asksRace =
    runConfirmed && runFrequency !== "none" && runMode === "race_prep";
  const validRun =
    runConfirmed &&
    !(
      runFrequency !== "none" &&
      runMode === "race_prep" &&
      (racePreview.status === "invalid" ||
        raceEntry === undefined ||
        raceClimbM === null)
    ) &&
    !(recentRace && "error" in recentRace) &&
    !(recentRaceBenchmark && recentRaceAge === null) &&
    runningStartValid;
  const validBody =
    birthYear !== null &&
    birthYearIssue === null &&
    bodyAnswered &&
    metricsValid &&
    !goalWeightInvalid &&
    !goalWeightMissing &&
    !goalWeightNotBelow &&
    weightKg >= WEIGHT_KG.min &&
    weightKg <= WEIGHT_KG.max &&
    heightCm >= HEIGHT_CM.min &&
    heightCm <= HEIGHT_CM.max;
  // Eng1 call 2: the usual days are asked on the week's last screen (the
  // running one, or a lifter's days), and picked days must hold the week.
  const usualDaysOnRunStep = trainingActivity !== "lifting";
  const fewestDays = fewestDaysFor(
    hasLifting ? daysPerWeek : 0,
    newRunnerDaysInput.newRunnerUntil !== null
      ? newRunnerRunDays(effectiveRunDays)
      : effectiveRunDays
  );
  const usualDaysHold =
    fewestDays === 0 ||
    trainingDays === null ||
    trainingDays.length >= fewestDays;
  /* Fine-tune's own line, in the order its questions stand. */
  const asksLegTrim =
    asksRace && hasLifting && legTrimCut > 0 && racePreview.status !== "empty";
  const fineTune = [
    asksRace && "climb",
    asksLegTrim && "leg sessions",
    askRecentRace && "a recent race",
    runConfirmed && fewestDays > 0 && "your days",
  ].filter((part): part is string => Boolean(part));
  const fineTuneHolds =
    (asksRace && raceClimbM === null) ||
    Boolean(recentRace && "error" in recentRace) ||
    (recentRaceBenchmark !== null && recentRaceAge === null) ||
    !usualDaysHold;
  const answersValid =
    activityConfirmed &&
    goalConfirmed &&
    validRun &&
    usualDaysHold &&
    healthConsentGiven &&
    (!hasLifting ||
      (liftDaysConfirmed &&
        equipmentConfirmed &&
        experienceConfirmed &&
        injuries.length > 0)) &&
    validBody;
  const canAdvance = [
    goalConfirmed,
    usualDaysOnRunStep || usualDaysHold,
    equipmentConfirmed && experienceConfirmed,
    runPlanAhead || (validRun && (!usualDaysOnRunStep || usualDaysHold)),
    injuries.length > 0,
    validBody && displayNameValidation.valid,
    true,
    answersValid && displayNameValidation.valid,
    // The agreement's own button is the answer: I agree always goes on.
    true,
    activityConfirmed && goalConfirmed,
    validRun && usualDaysHold,
  ];
  /* The review's button stays live while only the name stands in the way
     (a name the word filter has come to refuse, an answer kept from before
     setup asked it here): it goes back to the question. Held only while the
     word filter loads, when there is nothing yet to say about the name. */
  const nameLoading =
    !displayNameValidation.valid && displayNameValidation.problem === null;
  const buttonDisabled =
    step === 7 ? !answersValid || nameLoading : !canAdvance[step];
  const chapters = hasLifting
    ? CHAPTERS
    : CHAPTERS.filter((name) => name !== "Your setup");
  const chapter = chapters.indexOf(CHAPTERS[CHAPTER_FOR_STEP[step]]);
  /* Where this step sits in its chapter. The bar is the one place setup
     says where you are (owner, 6 December 2026, DESIGN_GUIDE §14w): a
     chapter of several steps fills its segment a step at a time, and a
     screen reader hears the same from the segment's name. */
  const chapterSteps = flow.filter(
    (id) => CHAPTER_FOR_STEP[id] === CHAPTER_FOR_STEP[step]
  );
  const chapterStep = Math.max(1, chapterSteps.indexOf(step) + 1);
  const chapterFill = chapterStep / Math.max(1, chapterSteps.length);
  const chapterPosition =
    chapterSteps.length > 1
      ? `step ${chapterStep} of ${chapterSteps.length}`
      : null;
  const declinedHere = step === HEALTH_CONSENT_STEP && consentDeclined;
  const agreementAsked = step === HEALTH_CONSENT_STEP && !consentDeclined;
  /* A step's heading and questions are new elements on each step (keyed
     below), so a step reached by Continue comes in from the right and one
     reached by Back from the left: CSS @starting-style, the browser
     animating a new element from its starting style. Only the new step
     moves; the old one goes at once, so Continue never waits. */
  const stepEnters = cn(
    stepMove !== 0 &&
      "transition-[opacity,transform] duration-[220ms] ease-out starting:opacity-0",
    stepMove > 0 && "starting:[transform:translateX(16px)]",
    stepMove < 0 && "starting:[transform:translateX(-16px)]"
  );
  const openSaveView = () => {
    setSaveError("");
    setStepMove(1);
    setSaveView(true);
  };
  const closeSaveView = () => {
    setStepMove(-1);
    setSaveView(false);
  };
  /* Signed out, the agreement lapses after two hours in the background or
     two days from I agree (`setupSave.ts`). Setup on screen then forgets it
     and asks again, as it does for answers picked up cold: past the
     agreement, it opens on it, and from the review I agree returns there. */
  const askAgreementAgain = () => {
    setHealthConsentVersion(undefined);
    if (flow.indexOf(step) <= flow.indexOf(HEALTH_CONSENT_STEP)) return;
    setSaveView(false);
    setSaveError("");
    setConsentDeclined(false);
    setReturnToReview(step === 7);
    setStepMove(0);
    setStep(HEALTH_CONSENT_STEP);
  };
  const agreementLapsedRef = useRef(askAgreementAgain);
  useEffect(() => {
    agreementLapsedRef.current = askAgreementAgain;
  });
  useEffect(() => {
    if (user) return;
    return onSignedOutAgreementLapsed(() => agreementLapsedRef.current());
  }, [user]);
  /* Leave setup from Not now at the agreement, before there is an account:
     the answers given so far are forgotten. */
  const leaveSetup = () => {
    draftClosedRef.current = true;
    clearSignedOutDraft();
    navigate("/", { replace: true });
  };
  const edit = (next: number) => {
    setReturnToReview(true);
    setSaveError("");
    setStepMove(-1);
    setStep(next);
  };
  const remainingFlow = flow.slice(flow.indexOf(step) + 1);
  const nextReturnStep =
    remainingFlow.find(
      (s) =>
        s === 7 ||
        (s === HEALTH_CONSENT_STEP
          ? !healthConsentGiven
          : s === 1 && hasLifting
            ? !liftDaysConfirmed || !canAdvance[1]
            : // Edited from the review, the race or the goal is next: it
              // was one screen with this one.
              s === RUN_PLAN_STEP
              ? step === 3 || !canAdvance[s]
              : !canAdvance[s])
    ) ?? 7;
  const advance = () => {
    if (step === 7 && answersValid && !displayNameValidation.valid) {
      setNameAsked(true);
      nameWanted.current = true;
      edit(5);
      return;
    }
    if (!canAdvance[step] || pending.current) return;
    if (step === 1 && hasLifting) {
      setLiftDaysConfirmed(true);
    }
    if (step === HEALTH_CONSENT_STEP) {
      // I agree. Nothing about the answer goes to analytics (Priv1 call
      // 1): the step's view is the one event it has.
      setHealthConsentVersion(HEALTH_DATA_CONSENT_VERSION);
      if (!user) noteSignedOutAgreement();
    } else {
      trackLifecycle("onboarding_step_completed", {
        step: STEP_IDS[step],
        stepIndex: flow.indexOf(step),
      });
    }
    if (step === 7) {
      if (user) void handleFinish();
      // A lapsed agreement is asked for again, in place of Save your plan.
      else if (signedOutAgreementThisVisit()) openSaveView();
      return;
    }
    setStepMove(1);
    const nextStep = returnToReview ? nextReturnStep : remainingFlow[0];
    setStep(nextStep);
    if (!returnToReview || nextStep === 7) setReturnToReview(false);
  };
  const handleFinish = async () => {
    if (!user || pending.current || !canAdvance[7] || !healthConsentGiven)
      return;
    pending.current = true;
    const pendingInviteAtFinish = snapshotPendingInvite();
    setSaving(true);
    setSaveError("");
    /* An account that has a plan keeps it, and the answers here are
       dropped. */
    const keepPlan = async () => {
      onboardingCompletedRef.current = true;
      clearOnboardingDraft(user.uid);
      keepExistingPlan();
      toast.success(KEPT_PLAN_NOTICE);
      navigate("/", { replace: true });
      await refreshProfile();
    };
    try {
      /* Finishing setup replaces the programme, so it never runs over a
         plan (A6), and `completeOnboarding` refuses one. The profile this
         screen holds can be a copy from before the account had one, made on
         another phone or kept in this one's cache, so the account is read
         from the server first. */
      /* Once this open of the app has asked for the plan, a plan on the
         account is that one, its answer lost on the way back: Try again
         carries on as if the answer had come, and nothing reads as kept. */
      const sentBefore = setupSentThisVisitFor(user.uid);
      const stored = sentBefore
        ? null
        : await getDocFromServer(doc(db, "users", user.uid));
      // Every wait from here on can end with someone else signed in on this
      // phone. The answers are this account's alone, so then nothing more is
      // sent, kept or shown (`accountCall.ts`).
      assertAccount(user.uid);
      if (stored?.data()?.onboardingComplete === true) {
        await keepPlan();
        return;
      }
      // The answers are this account's now; nothing waits for another.
      finishSetupSave();
      const profileData: Record<string, unknown> = {
        displayName: displayNameValidation.trimmed,
        weeklyWorkoutsTarget: daysPerWeek,
        weeklyMealsTarget: 10,
        weeklyRunsTarget: effectiveRunDays,
        weeklyRunDaysTarget: effectiveRunDays,
        athleteType:
          trainingActivity === "running"
            ? "Runner"
            : trainingActivity === "both"
              ? "Hybrid"
              : "Lifter",
        gender,
        // App1 (Q57): the year of birth, the one stored copy of the age.
        // Neither `age` nor `ageRange` is sent (Q21).
        ...(birthYear !== null ? { birthYear } : {}),
        heightCm,
        weightKg,
        // Fast-start: the goal-weight step was deferred, so we persist the
        // target weight as the current weight with a 0 rate → maintenance /
        // recomp (zero offset). This is the same maintenance result the
        // goalPlan above resolves to; a stale non-current default would have
        // written an unintended cut/bulk. Editable later via Settings.
        goalWeightKg: goalWeightKgInput ?? weightKg,
        weeklyRateKg: goalPlan.effectiveRateKgPerWeek,
        preferredHeightUnit: heightUnit,
        preferredWeightUnit: weightDisplayUnit,
        preferredDistanceUnit: distanceUnit,
        liftingWeightUnit: liftUnit,
        primaryGoal,
        experience,
        daysPerWeek,
        equipment,
        ...(takesBarbellAtHome(equipment) ? { barbellAtHome } : {}),
        ...(takesPullUpBar(equipment) ? { pullUpBar } : {}),
        ...(askedPullUps !== undefined ? { pullUps: askedPullUps } : {}),
        preferredSplit: "auto",
        runFrequency,
        ...(recentRaceBenchmark
          ? {
              runFitness: manualRunFitness(
                recentRaceBenchmark,
                new Date(),
                recentRaceIsOld
              ),
            }
          : {}),
        // #975: race_prep without a date → freeform substrate (Run9a),
        // never a dangling race_prep with no raceGoal. Single source of
        // truth for the branch is resolveOnboardingRunMode.
        runMode: effectiveRunMode,
        /* `min` on the input constrains the picker, not a typed or
           programmatically-set value, so the persist refuses a past date as
           well. A race_prep user with no usable date lands on the freeform
           substrate exactly as #975 intended for the no-date case — never a
           dangling raceGoal pointing backwards. */
        ...(effectiveRunMode === "race_prep" &&
        raceTargetDate &&
        raceTargetDate >= localDateString(new Date())
          ? {
              raceGoal: {
                distance: raceDistance,
                targetDate: raceTargetDate,
                ...(raceEntry ? { entry: raceEntry } : {}),
                // Run26 (2): whole metres; none leaves the key out.
                ...(raceClimbM ? { climbM: raceClimbM } : {}),
                ...(raceEventSpaceId
                  ? { eventName: raceEventName, eventSpaceId: raceEventSpaceId }
                  : {}),
              },
            }
          : {}),
        // Run9: the 30-minute goal begins today, the day setup finishes.
        ...(effectiveRunMode === "starter"
          ? {
              starterGoal: setStarterGoalPatch(localDateString(new Date()))
                .starterGoal,
            }
          : {}),
        injuries,
        // D16 — only persist a non-empty "why" (trimmed, ≤120). Omitted when
        // the user skips it, so we never write an empty string.
        ...(trainingWhy.trim()
          ? { trainingWhy: trainingWhy.trim().slice(0, 120) }
          : {}),
        onboardingComplete: true,
        // TDEE targets
        ...(sex ? { sex } : {}),
        activityLevel,
        activityLevelSource: "plan",
        // The day's carbs and fat are worked out from these two, never
        // stored (App1 Q21).
        targetCalories: tdee.targetCalories,
        targetProtein: tdee.protein,
        program: {
          // Nutrition phase comes from the goal-weight plan (target weight
          // owns direction), not goalToFitnessGoal(primaryGoal).
          goal: goalPlan.fitnessGoal,
          currentPhase: "base",
        },
      };

      const programState = plan.programState;
      // Merge planBuilder's profileUpdates onto profileData. The
      // server-side validator (P0-4 validatePlanPayload) reads
      // weekSchedule + weekScheduleVersion + runMode + raceGoal
      // off profileData; the merge keeps the v6 onboarding fields
      // (TDEE, body metrics, etc.) intact while adding the v7
      // plan-shape fields. plan.profileUpdates.weeklyRunsTarget
      // and weeklyRunDaysTarget overwrite the locally-derived
      // counts above so the values match the actual generated plan.
      // planBuilder's `program` carries only the nutrition phase (`goal`),
      // so it is merged into the map above rather than assigned over it:
      // a shallow assign dropped currentPhase.
      const { program: planProgram, ...planShape } = plan.profileUpdates;
      Object.assign(profileData, planShape);
      // buildPlan's race goal carries no race-or-own answer (Run9) and no
      // race's Space link; put them back on the goal the merge just
      // replaced, as the run-plan editor does.
      if ((raceEntry || raceEventSpaceId) && planShape.raceGoal) {
        profileData.raceGoal = {
          ...planShape.raceGoal,
          ...(raceEntry ? { entry: raceEntry } : {}),
          ...(raceEventSpaceId ? { eventSpaceId: raceEventSpaceId } : {}),
        };
      }
      profileData.program = {
        ...(profileData.program as Record<string, unknown>),
        ...planProgram,
      };

      // Call Cloud Function — uses Admin SDK, bypasses Firestore security rules.
      // Retry once on "internal" error: the function has no minInstances, so the
      // first invocation after idle spins up a cold instance that can exceed the
      // client SDK's default wait window and surface as functions/internal even
      // though the warm instance will handle the second call fine.
      // P0-5: payload now includes weekSchedule as an explicit
      // top-level field. validatePlanPayload reads either the
      // top-level field or profileData.weekSchedule; sending both
      // keeps the contract explicit on the wire. The server stamps the
      // account's first-week journey itself (App1).
      const callCF = () =>
        callForAccount(user.uid, "completeOnboarding", {
          profileData,
          programState,
          weekSchedule: plan.weekSchedule,
          onboardingPlatform: Capacitor.getPlatform(),
          // Priv1 call 1: the agreement given on its step, which the
          // server dates and stores, and without which it saves nothing.
          healthDataConsent: setupHealthConsent(),
          // Share usage analytics turned off on this device (the
          // agreement's Turn off, or before): carried to the account, which
          // keeps a choice it already has. On is the default and goes
          // unsent.
          ...(usageAnalyticsOnThisDevice() ? {} : { usageAnalytics: false }),
          // A yes to both emails the toggle names, with the words it
          // showed. Nothing is sent for a no: absent already means no.
          ...(askEmail && emailOptIn
            ? {
                emailOptIn: true,
                emailWording: CURRENT_EMAIL_CONSENT_WORDING,
              }
            : {}),
        });
      /* "kept" when the server found a plan on the account that this open
         of the app did not ask for: another phone's, which stays. One a
         call from this open asked for (a Try again, or the retry below
         after a timeout) is the plan that call built, its answer lost. */
      const sendPlan = async (): Promise<"built" | "kept"> => {
        try {
          await callCF();
          return "built";
        } catch (err) {
          if (err instanceof AccountChangedError) throw err;
          if (refusedForExistingPlan(err)) return sentBefore ? "built" : "kept";
          const code = (err as { code?: string })?.code;
          const msg = (err as { message?: string })?.message || "";
          // The CF has no minInstances, so the first call after idle
          // cold-starts and can exceed the client SDK's wait window. That
          // surfaces as `internal`, but ALSO as `deadline-exceeded` /
          // `unavailable` depending on where the timeout bites — all three
          // are transient cold-start signals a warm retry fixes. (The old
          // check only caught `internal`, so a cold start that timed out as
          // deadline-exceeded fell straight through to the error toast.)
          const isTransient =
            code === "functions/internal" ||
            code === "internal" ||
            code === "functions/deadline-exceeded" ||
            code === "deadline-exceeded" ||
            code === "functions/unavailable" ||
            code === "unavailable" ||
            msg.toUpperCase().includes("INTERNAL");
          if (!isTransient) {
            // Refused with nothing written, and no earlier ask from this
            // open whose answer was lost: this open has built no plan, so a
            // plan on the account at Try again is another phone's.
            if (!sentBefore && refusedBeforeWriting(err))
              forgetSetupSent(user.uid);
            throw err;
          }
          await new Promise((r) => setTimeout(r, 1200));
          try {
            await callCF();
          } catch (retryErr) {
            if (!refusedForExistingPlan(retryErr)) throw retryErr;
          }
          return "built";
        }
      };
      noteSetupSent(user.uid);
      if ((await sendPlan()) === "kept") {
        await keepPlan();
        return;
      }

      onboardingCompletedRef.current = true;
      clearOnboardingDraft(user.uid);

      // Seed the cross-user-readable public profile doc BEFORE refreshProfile
      // switches the route tree and unmounts Onboarding. Best-effort: if this
      // fails (e.g. offline), the next streak mutation or backfill script
      // populates it lazily.
      try {
        await settleWrite(
          setDocGuarded(
            doc(db, "users", user.uid, "public", "profile"),
            {
              uid: user.uid,
              // No displayName: completeOnboarding has read the name and
              // written it here, and nothing else may.
              // No photoURL: sign-up already wrote the Google or Apple photo
              // here (writeNewProfileDocs), and onboarding has none of its
              // own. Writing null erased it from everyone else's view.
              athleteType:
                (profileData.athleteType as string | undefined) ?? "Lifter",
              currentStreak: 0,
              longestStreak: 0,
              createdAt: serverTimestamp(),
            },
            { merge: true }
          ),
          { label: "Onboarding.publicProfile" }
        );
      } catch (publicErr) {
        logger.warn(
          "Onboarding: public profile seed failed (will be populated lazily):",
          publicErr
        );
      }
      assertAccount(user.uid);

      // Save succeeded — close the top of the activation funnel before
      // leaving. Non-PII dimensions only (goal enum, days/week, run mode).
      // first_plan_generated marks the first plan ever (onboarding runs once),
      // distinct from onboarding_completed; both fire on full save success.
      trackLifecycle("first_plan_generated", {
        primaryGoal,
        daysPerWeek,
        runMode: effectiveRunMode,
      });
      trackLifecycle("onboarding_completed", {
        primaryGoal,
        daysPerWeek,
        runMode: effectiveRunMode,
      });

      /* Where setup ends: the trial offer, or Home for an account that
         cannot take a trial (Biz1 call 3, A6). Before the profile is read
         again, so the signed-in app opens there and never draws Home on
         the way. Pass the merged saved profile fields so pathAfterSetup
         sees the freshly saved state rather than stale pre-save fields. */
      const nextProfile = profile
        ? { ...profile, ...profileData, onboardingComplete: true }
        : profile;
      navigate(pathAfterSetup(nextProfile), { replace: true });

      // Data is saved server-side (the CF flipped onboardingComplete=true
      // and wrote the chosen experience/plan fields via the Admin SDK).
      // Re-read that authoritative profile so App.tsx switches route sets
      // without a reload AND the first session sees the chosen experience.
      try {
        await refreshProfile();
      } catch (localUpdateErr) {
        logger.warn(
          "Onboarding: local profile update failed; reloading to pick up server state",
          localUpdateErr
        );
        toast.success("Setting up your programme…");
        // Brief delay so the toast renders before the reload swallows it.
        await new Promise((r) => setTimeout(r, 600));
        // Re-read the completed profile on Home. The server-stamped journey
        // marker selects the same first visit after this recovery reload.
        // Preserve the hosting basename.
        restartApp();
        return;
      }

      assertAccount(user.uid);
      // Soc15: a friend's invite, used now the plan is made, the public name
      // is seeded, and profile refresh has settled (so a link opened while
      // refresh is in flight is preserved for explicit confirmation). Not
      // awaited: its toast lands on Home, and a refusal cannot undo the plan.
      const invite = normaliseInviteCode(inviteCode);
      if (!pendingInviteUnchanged(pendingInviteAtFinish)) {
        // A link opened while the plan was saving was not the code on
        // the Finish button's form. Keep it for explicit confirmation.
        toast.success(
          "Your latest invite is saved. Open Social, then Search, to use it."
        );
      } else if (invite) {
        void redeemInviteAfterSetup(invite, user.uid, pendingInviteAtFinish);
      } else {
        // Clearing or replacing the field with an invalid entry also
        // supersedes the old linked code; do not offer it to another account.
        clearPendingInvite(pendingInviteAtFinish);
        if (inviteCode.trim()) {
          toast.error(
            `That invite code didn’t look right. ${ENTER_CODE_LATER}`
          );
        }
      }
    } catch (err) {
      if (err instanceof AccountChangedError && err.done) {
        // Saved for the account it was made for: its answers have gone up.
        onboardingCompletedRef.current = true;
        clearOnboardingDraft(user.uid);
      }
      // Whatever failed was that account's: nothing to say to the next.
      if (!isAccount(user.uid)) return;
      logger.error("Onboarding save failed:", err);
      const code = (err as { code?: string })?.code?.replace("functions/", "");
      // A failed-precondition carries a sentence written for the person
      // (e.g. the server refusing a display name the word filter flags).
      const refusal =
        code === "failed-precondition" ? describeRejection(err) : null;
      setSaveError(
        code === "unauthenticated"
          ? "Sign in again to finish setting up your account. Your answers are saved on this device."
          : code === "resource-exhausted"
            ? "Wait a moment, then try creating your plan again. Your answers are saved."
            : refusal
              ? refusal
              : code === "invalid-argument"
                ? // The server refused an answer, so a retry on a better
                  // connection would fail the same way.
                  "Couldn’t save your plan: one of your answers wasn’t accepted. Check your answers and try again."
                : "Couldn’t save your plan. Check your connection and try again. Your answers are saved."
      );
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };
  /* A6: setup drawn again under the account Save your plan just made. The
     plan is built at once from the answers, as the review's button would
     build it, once the word filter has read the name. Answers that no
     longer pass (a race date gone by) leave the review to say why. */
  const finishRef = useRef(handleFinish);
  useEffect(() => {
    finishRef.current = handleFinish;
  });
  const autoBuildRef = useRef(!!setupSave && !!draft);
  const nameChecked =
    displayNameValidation.valid || displayNameValidation.problem !== null;
  useEffect(() => {
    if (!autoBuildRef.current || !user || !nameChecked) return;
    autoBuildRef.current = false;
    if (step === 7 && answersValid && displayNameValidation.valid)
      void finishRef.current();
  }, [user, nameChecked, step, answersValid, displayNameValidation.valid]);
  const runningFirst =
    trainingActivity === "running" ||
    (trainingActivity === "both" && primaryGoal === "running");
  const firstRun = plan.programState.runDays
    ?.filter((run) => run.date && run.date >= currentDate)
    .sort((a, b) => a.date!.localeCompare(b.date!))[0];
  const firstRunTemplate =
    firstRun &&
    RUN_TEMPLATES.find(
      (template) =>
        template.id === (firstRun.userOverride || firstRun.templateId)
    );
  /* The week card opens on a day and lists its session, so the first lift
     or run it opens on is not said again under it. */
  const openDay = openingDay(
    shownWeek,
    plan.programState.workouts,
    plan.programState.runDays ?? []
  );
  const firstLiftOnOpenDay =
    openDay !== null && liftIndexForDayOfWeek(shownWeek, openDay) === 0;
  const firstRunOnOpenDay =
    openDay !== null &&
    !!firstRun?.date &&
    parseLocalDate(firstRun.date).getDay() === openDay;
  const freeRunning =
    runConfirmed &&
    runFrequency !== "none" &&
    effectiveRunMode === "freeform" &&
    !savedRollingGoal;
  const runSummary = !runConfirmed
    ? "Choose your running setup"
    : runFrequency === "none"
      ? "No running selected"
      : (savedRollingGoal
          ? `${ROLLING_GOAL_NAMES[savedRollingGoal]} · ${runsAWeek}`
          : effectiveRunMode === "freeform"
            ? "Just log runs · no scheduled runs"
            : effectiveRunMode === "starter"
              ? `${STARTER_GOAL_NAME} · ${effectiveRunDays} runs per week`
              : `${raceEventName ? `${raceEventName} · ` : ""}${racePreview.distanceLabel} · ${runsAWeek}${raceTargetDate ? ` · ${formatDayMonthYear(parseLocalDate(raceTargetDate))}` : ""}`) +
        (recentRaceBenchmark
          ? ` · ${recentRaceIsOld ? "past" : "recent"} ${raceWord(recentRaceDistance)} in ${finishTimeLabel(recentRaceBenchmark.benchmark.timeS)}`
          : "");
  /* DS12 call 3: the plan revealed at setup's end. A race plan counts down
     to its race over its season; every other plan opens on its week. */
  const revealRace: RevealRace | null =
    effectiveRunMode === "race_prep" &&
    raceTargetDate &&
    racePreview.weeksOut > 0
      ? {
          weeksOut: racePreview.weeksOut,
          distance: raceDistance,
          name: raceEventName.trim() || undefined,
          date: raceTargetDate,
        }
      : null;
  const reveal = revealHero({
    race: revealRace,
    lifts: hasLifting
      ? plan.weekSchedule.filter((d) => d.type === "lift" || d.type === "both")
          .length
      : 0,
    runs:
      freeRunning || runFrequency === "none"
        ? 0
        : shownWeek.filter((d) => d.type === "run" || d.type === "both").length,
    runsLater: Math.min(effectiveRunDays, Math.max(0, ...runsInWeeks)),
    freeRunning,
  });
  const revealPredicted =
    revealRace && recentRaceBenchmark
      ? ((
          predictedRaceTimesFromFitness(
            manualRunFitness(recentRaceBenchmark, new Date())
          ) as Record<string, number> | null
        )?.[raceDistance] ?? null)
      : null;
  const revealPrediction = revealRace
    ? predictionLine({
        recentDistance: recentRaceDistance,
        raceDistance,
        predictedS: revealPredicted,
        old: recentRaceIsOld,
        label: finishTimeLabel,
      })
    : null;
  const revealLifts = startingLifts(plan.programState.workouts);
  /* R5: the running a plan starts from, asked with a race and with a plan
     with no race date (Run24 (3)). */
  const runningNowFields =
    askRunningNow && runningStart ? (
      <div className="space-y-2">
        <p className="text-sm">Your running now</p>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8.5rem),1fr))] gap-3">
          {(
            [
              {
                key: "weeklyMinutes",
                label: "Minutes a week",
                placeholder: "90",
                value: runningWeekMinutes,
                set: setRunningWeekMinutes,
              },
              {
                key: "longestRunMinutes",
                label: LONGEST_RUN_MINUTES_LABEL,
                placeholder: "30",
                value: runningLongestMinutes,
                set: setRunningLongestMinutes,
              },
              {
                key: "longestRunKm",
                label: longestRunDistanceLabel(distanceUnit),
                placeholder: "Optional",
                value: runningLongestDistance,
                set: setRunningLongestDistance,
              },
            ] as const
          ).map((field) => (
            <label
              key={field.key}
              className={cn(
                "block space-y-2 text-sm",
                // The longest run's two boxes share a row, under the week's.
                field.key === "weeklyMinutes" && "col-span-full"
              )}
            >
              <span className="block text-muted-foreground">{field.label}</span>
              <input
                inputMode={field.key === "longestRunKm" ? "decimal" : "numeric"}
                enterKeyHint={field.key === "longestRunKm" ? "done" : "next"}
                placeholder={field.placeholder}
                className="ds-input min-h-11 w-full font-mono tabular-nums placeholder:text-muted-foreground"
                value={field.value}
                aria-invalid={
                  field.value !== "" &&
                  (runningLongestKmOff
                    ? field.key !== "weeklyMinutes"
                    : field.key !== "longestRunKm" && !runningStartValid)
                }
                onChange={(event) =>
                  field.set(
                    field.key === "longestRunKm"
                      ? event.target.value.replace(/[^\d.,]/g, "").slice(0, 5)
                      : event.target.value.replace(/\D/g, "").slice(0, 4)
                  )
                }
              />
            </label>
          ))}
        </div>
        <p
          className={cn(
            "text-sm",
            runningLongestKmOff
              ? "text-destructive-strong"
              : "text-muted-foreground"
          )}
        >
          {runningWeekMinutes !== "" &&
          runningLongestMinutes !== "" &&
          !runningStartValid
            ? runningLongestKmOff
              ? LONGEST_RUN_KM_OFF
              : "The longest run is part of the week, so it can’t be more, and each is at least 10 min."
            : runMode === "rolling"
              ? runningStartValid
                ? "Optional. The plan starts from here and builds a step at a time."
                : "Fill in both minutes boxes, or leave all three empty."
              : "The plan starts from here and builds a step a week towards the race."}
        </p>
        {runningLongestDistance === "" && (
          <p className="text-sm text-muted-foreground">{LONGEST_RUN_KM_HELP}</p>
        )}
      </div>
    ) : null;
  /* Save your plan keeps the review's photograph: the plan the person has
     just read is what the account saves, so the screen that asks for the
     account still shows it. */
  const revealCover =
    step === 7
      ? resolvePlanRevealCover({
          activity: trainingActivity,
          primaryGoal,
          runMode: effectiveRunMode,
          rollingGoal: savedRollingGoal,
          raceDistance,
          raceSpacePhoto:
            runMode === "race_prep" && raceEventSpaceId
              ? spaceEditorialImage(raceEventSpaceId)
              : null,
        })
      : null;
  useScrollerCover(scrollRef, revealRef, revealCover !== null);
  const goBack = saveView
    ? closeSaveView
    : () => {
        setSaveError("");
        setStepMove(-1);
        const toReview = returnToReview && step !== RUN_PLAN_STEP;
        setStep(toReview ? 7 : flow[Math.max(0, flow.indexOf(step) - 1)]);
        if (toReview) setReturnToReview(false);
      };
  /* Not now's screen has its own ways on, and its first is Back. */
  const canGoBack = saveView || (step !== flow[0] && !declinedHere);
  /* Under whichever screen the runs are settled on: this one, or the race's
     or the ongoing plan's own. */
  const runPlanFoot = (
    <>
      {/* What the plan can be built without, behind one row, so the
                  step asks for the race or the goal and stops. It opens
                  itself while something in it holds Continue. */}
      {fineTune.length > 0 && (
        <details
          className="group"
          open={fineTuneOpen || fineTuneHolds}
          onToggle={(event) => setFineTuneOpen(event.currentTarget.open)}
        >
          <DisclosureSummary className="text-base font-semibold">
            Fine-tune
            <span className="block text-sm font-normal text-muted-foreground">
              {`Optional: ${fineTune.join(", ")}`}
            </span>
          </DisclosureSummary>
          <div className="space-y-5 pt-2">
            {asksRace && (
              <div className="space-y-4 rounded-2xl bg-card surface-flat p-4">
                <RaceClimbField
                  id="setup-race-climb"
                  distance={raceDistance}
                  text={raceClimbText}
                  onTextChange={setRaceClimbText}
                  unit={distanceUnit}
                />
                {/* Only where a yes changes something: a plan whose
                          leg lifts have two sets each loses none, and a
                          race with no date has no race plan to lighten
                          them in (Eng1 call 18). On for everyone with a
                          race (Eng1 call 4): the switch is there to turn
                          it off. */}
                {asksLegTrim && (
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 basis-40">
                      <p className="text-sm text-foreground break-words">
                        Lighten leg sessions while your runs build
                      </p>
                      <p className="text-xs text-muted-foreground break-words">
                        {`${legTrimEffect(legTrimCut)}, from your plan’s build weeks until the two lighter weeks before your race.`}
                      </p>
                    </div>
                    <Toggle
                      checked={raceLegTrim ?? true}
                      label="Lighten leg sessions while your runs build"
                      onChange={() => setRaceLegTrim(!(raceLegTrim ?? true))}
                    />
                  </div>
                )}
              </div>
            )}
            {askRecentRace && (
              <section
                className="rounded-2xl bg-card surface-flat p-4 space-y-3"
                aria-label="Recent race"
              >
                <h2 className="text-base font-semibold">Recent race</h2>
                <SegmentedControl<
                  NonNullable<OnboardingDraft["recentRaceDistance"]>
                >
                  ariaLabel="Recent race distance"
                  layout="fill-wrap"
                  value={recentRaceDistance}
                  onChange={setRecentRaceDistance}
                  options={[
                    { value: "5k", label: "5K" },
                    { value: "10k", label: "10K" },
                    { value: "half", label: "Half" },
                    { value: "marathon", label: "Marathon" },
                  ]}
                />
                <p className="text-sm text-muted-foreground">
                  Optional. A race or hard solo run from the last three months
                  sets your training paces. You can add one later in Settings.
                </p>
                {/* Each box holds its digits at any text size: the three wrap
                    onto more rows before one is cut. */}
                <div className="flex flex-wrap gap-3">
                  {[
                    ...(recentRaceTakesHours
                      ? [
                          {
                            label: "Hours",
                            unit: "h",
                            value: recentRaceHours,
                            set: setRecentRaceHours,
                            digits: 1,
                          },
                        ]
                      : []),
                    {
                      label: "Minutes",
                      unit: "min",
                      value: recentRaceMinutes,
                      set: setRecentRaceMinutes,
                      digits: 3,
                    },
                    {
                      label: "Seconds",
                      unit: "sec",
                      value: recentRaceSeconds,
                      set: setRecentRaceSeconds,
                      digits: 2,
                    },
                  ].map((field) => (
                    <label key={field.unit} className="min-w-[4.5rem] flex-1">
                      <span className="sr-only">{field.label}</span>
                      <input
                        inputMode="numeric"
                        className="ds-input w-full min-w-0 text-center text-h2 font-figure tabular-nums"
                        value={field.value}
                        aria-invalid={Boolean(
                          recentRace && "error" in recentRace
                        )}
                        onChange={(event) =>
                          field.set(
                            event.target.value
                              .replace(/\D/g, "")
                              .slice(0, field.digits)
                          )
                        }
                      />
                      <span
                        aria-hidden="true"
                        className="block text-center text-sm text-muted-foreground"
                      >
                        {field.unit}
                      </span>
                    </label>
                  ))}
                </div>
                {recentRace && "error" in recentRace && (
                  <p role="alert" className="text-sm text-destructive-strong">
                    {Number(recentRaceSeconds) > 59
                      ? "Seconds go up to 59."
                      : "That time doesn’t look right. Check it and try again."}
                  </p>
                )}
                {recentRaceBenchmark && (
                  <div className="space-y-2">
                    <p className="text-sm">When was it?</p>
                    <SegmentedControl<RaceAge>
                      ariaLabel="When was it?"
                      layout="fill-wrap"
                      value={recentRaceAge}
                      onChange={setRecentRaceAge}
                      options={[...RACE_AGE_OPTIONS]}
                    />
                    {recentRaceAge !== null && recentRaceIsOld && (
                      <p
                        role="status"
                        className="text-sm text-muted-foreground"
                      >
                        {oldRacePacesLine(
                          runMode === "race_prep" && raceTargetDate
                            ? racePreview.firstTrialWeek
                            : savedRollingGoal
                              ? firstTrialWeek
                              : null
                        )}
                      </p>
                    )}
                  </div>
                )}
              </section>
            )}
            {fewestDays > 0 && (
              <UsualDaysQuestion
                days={trainingDays}
                onChange={setTrainingDays}
                fewest={fewestDays}
              />
            )}
          </div>
        </details>
      )}
      {runConfirmed && newRunnerDays && (
        <p className="text-sm text-muted-foreground" role="status">
          {newRunnerDays}
        </p>
      )}
      {runConfirmed && (
        <WeekPreview
          schedule={shownWeek}
          workouts={plan.programState.workouts}
          runDays={plan.programState.runDays}
          draft
          freeRunning={freeRunning}
          easyPaceSPerKm={longRunPace}
          intervalPaceSPerKm={intervalPaceSPerKm}
          unit={distanceUnit}
        />
      )}
    </>
  );
  const header = (
    <header className="setup-header shrink-0 py-3 space-y-3">
      {/* Back stands where iOS puts it and the way out opposite, with the
          chapter's name between them; the bar under it says which of them
          it is and how far through. The side columns are equal, so the
          name is centred on the screen whichever of the two is drawn. */}
      <div className="grid min-h-[44px] grid-cols-[1fr_minmax(0,auto)_1fr] items-center gap-[8px] text-sm">
        <div>
          {canGoBack && <BackButton onClick={goBack} disabled={saving} />}
        </div>
        {/* Not over the photograph, where it stood on the lifter's face and
            the heading says where this is. */}
        <span className="text-center text-muted-foreground">
          {!revealCover && chapters[chapter]}
        </span>
        <div className="-mr-[12px] flex justify-self-end">
          {!user && <SetupTheme photo={!!revealCover} />}
          {user ? (
            <IconButton
              aria-label="Account settings"
              onClick={() => navigate("/settings/account")}
              icon={<UserRound aria-hidden="true" />}
            />
          ) : (
            /* Before there is an account (A6): back to the welcome. The
               answers stay on the phone, and Get started picks them up. */
            <IconButton
              aria-label="Close setup"
              onClick={() => navigate("/")}
              icon={<X aria-hidden="true" />}
            />
          )}
        </div>
      </div>
      <ol
        className={revealCover ? "sr-only" : "flex gap-2"}
        aria-label="Setup chapters"
      >
        {chapters.map((name, index) => (
          <li
            key={name}
            aria-current={chapter === index ? "step" : undefined}
            aria-label={`${name}${index < chapter ? ", completed" : ""}${
              index === chapter && chapterPosition ? `, ${chapterPosition}` : ""
            }`}
            className="h-1 flex-1 overflow-hidden rounded-full bg-track dark:bg-muted"
          >
            {/* A chapter reached fills from the left, the way setup
                reads, a step at a time; going back empties it the same
                way. */}
            <span
              data-chapter-fill=""
              className="block h-full origin-left bg-primary transition-transform duration-[250ms] ease-out"
              style={{
                transform: `scaleX(${
                  index < chapter ? 1 : index === chapter ? chapterFill : 0
                })`,
              }}
            />
          </li>
        ))}
      </ol>
    </header>
  );
  /* A friend's code and the weekly email: two asks that are not the plan's,
     so they wait under the account form. Someone signed in with no plan has
     no such form, and meets them at the foot of the review. */
  const extras = (
    <>
      <InviteCodeField
        value={inviteCode}
        onChange={setInviteCode}
        deliveryRevision={inviteRevision}
        disabled={saving}
      />
      {askEmail && (
        <div className="flex flex-wrap items-start gap-3 rounded-2xl bg-card surface-flat p-4">
          <div className="min-w-0 flex-1 basis-40 space-y-1">
            {/* At 200% text on a 320 px screen the switch drops
                  under the words rather than squeezing them until a
                  word breaks mid-way. */}
            <p className="text-base font-semibold break-words">
              {EMAIL_CONSENT_COPY.setupLabel}
            </p>
            <p className="text-sm text-muted-foreground break-words">
              {EMAIL_CONSENT_COPY.setupDescription}
            </p>
          </div>
          <Toggle
            label={EMAIL_CONSENT_COPY.setupLabel}
            checked={emailOptIn}
            onChange={() => setEmailOptIn((on) => !on)}
            disabled={saving}
          />
        </div>
      )}
    </>
  );
  return (
    <div
      id="main-content"
      className={cn(
        "setup-page h-dvh flex flex-col overflow-y-auto bg-background text-foreground px-[16px] max-w-lg mx-auto",
        agreementAsked && "@container"
      )}
      data-typing={keyboard > 0 || undefined}
      style={{
        // The reveal's photograph runs up behind the status bar, and holds
        // this room itself.
        paddingTop: revealCover
          ? 0
          : "max(var(--setup-inset), var(--safe-top))",
        height: keyboard ? `calc(100dvh - ${keyboard}px)` : undefined,
        // The 16px gutter, clear of the iPhone Duo's side column (0 on a
        // portrait iPhone).
        paddingLeft: "calc(var(--safe-left) + 16px)",
        paddingRight: "calc(var(--safe-right) + 16px)",
        paddingBottom: keyboard
          ? "8px"
          : "max(var(--setup-inset), var(--safe-bottom))",
      }}
    >
      {!revealCover && header}
      <div
        ref={scrollRef}
        /* As wide as the screen, with the gutter inside it: a scroller cuts
           at its edge, and one as wide as its cards shaved the side of a
           card's shadow, a picked card's outline and a focus ring.
           `relative`, so the labels only a screen reader hears scroll with
           it: placed against the page, they made the page taller than the
           screen, and a swipe past the end scrolled setup away. */
        className={cn(
          "setup-scroll relative -mx-[16px] flex-1 overflow-y-auto scroll-py-[12px] px-[16px] pb-12 space-y-6",
          !revealCover && "pt-5",
          // On a small phone with large text the analytics line and the two
          // buttons left four lines of the agreement, so there (in em, which
          // follows the text) the page scrolls as one, as the trial offer's
          // does.
          // Closer set than the other steps, so that how to withdraw and
          // the policy are on the screen as it opens.
          agreementAsked &&
            "pt-3 space-y-3 @max-[14em]:flex-none @max-[14em]:overflow-visible @max-[14em]:pb-6"
        )}
      >
        {revealCover && <div aria-hidden="true" className="reveal-clock" />}
        <div
          key={`heading-${step}${declinedHere ? "-declined" : ""}${saveView ? "-save" : ""}`}
          ref={revealRef}
          className={
            revealCover
              ? cn("reveal-hero", saveView && "reveal-hero--short")
              : stepEnters
          }
        >
          <div
            className={cn(
              revealCover &&
                "reveal-hero__stage dark on-photo bg-stage text-stage-foreground"
            )}
          >
            {revealCover && (
              <>
                <SetupCover
                  cover={revealCover}
                  activity={trainingActivity}
                  equipment={equipment}
                  race={
                    effectiveRunMode === "race_prep" ||
                    (runMode === "race_prep" && !!raceEventSpaceId)
                  }
                />
                <span aria-hidden="true" className="setup-scrim -z-10" />
                {header}
              </>
            )}
            <div
              className={
                revealCover
                  ? "space-y-1.5"
                  : cn(
                      "setup-prompt",
                      agreementAsked ? "space-y-2" : "space-y-3"
                    )
              }
            >
              <h1
                ref={headingRef}
                tabIndex={-1}
                className={cn(
                  "font-extrabold focus:outline-none",
                  revealCover
                    ? "text-hero text-stage-foreground text-balance"
                    : "text-h1",
                  revealCover &&
                    !saveView &&
                    reveal.kind === "week" &&
                    "photo-hero__title setup-heading"
                )}
              >
                {saveView
                  ? SAVE_PLAN_COPY.title
                  : declinedHere
                    ? HEALTH_CONSENT_DECLINED_COPY.title
                    : step === 7
                      ? reveal.title
                      : step === RUN_PLAN_STEP && runMode === "race_prep"
                        ? "Your race"
                        : STEP_META[step][0]}
              </h1>
              {saveView ? (
                /* The account form's message takes this line's place, so
                   the first one moves no way in (AccountFormLead). */
                <AccountFormLead
                  className={cn(
                    "text-base",
                    revealCover
                      ? "font-medium text-stage-foreground/85"
                      : "text-muted-foreground"
                  )}
                  onDark={!!revealCover}
                  lead={
                    saveMode === "signIn"
                      ? SAVE_PLAN_COPY.signInLead
                      : SAVE_PLAN_COPY.lead
                  }
                  message={saveMessage}
                />
              ) : (
                <p
                  className={cn(
                    "text-base",
                    revealCover
                      ? "font-medium text-stage-foreground/85"
                      : "text-muted-foreground",
                    agreementAsked && "leading-snug text-wrap"
                  )}
                >
                  {declinedHere
                    ? user
                      ? HEALTH_CONSENT_DECLINED_COPY.body
                      : HEALTH_CONSENT_DECLINED_SIGNED_OUT_COPY.body
                    : step === 5 && !hasLifting
                      ? "Your name, then what sets your food targets."
                      : step === 1 && trainingActivity === "both"
                        ? "Choose your lifts and runs together."
                        : step === 7
                          ? reveal.kind === "week" &&
                            trainingActivity === "both" &&
                            !freeRunning
                            ? `Run + strength · ${goalLabel(primaryGoal)}`
                            : reveal.detail
                          : step === RUN_PLAN_STEP && runMode === "race_prep"
                            ? "How far, when, and where you start from."
                            : STEP_META[step][1]}
                </p>
              )}
            </div>
          </div>
        </div>
        {saveView && (
          <div key="save-your-plan" className={stepEnters}>
            <Suspense fallback={null}>
              <SaveYourPlan
                initialMode={saveMode}
                initialEmail={saveEmail}
                onModeChange={setSaveMode}
                onLegalLink={(state) =>
                  writeSessionJson("tropos.setupSave.form", state)
                }
                onStart={() =>
                  startSetupSave({
                    emailOptIn: askEmail && emailOptIn,
                    inviteCode,
                  })
                }
                onStopped={cancelSetupSave}
                onMessage={setSaveMessage}
              />
            </Suspense>
            <div className="mt-6 space-y-5">{extras}</div>
          </div>
        )}
        <fieldset
          key={`questions-${step}`}
          disabled={saving}
          hidden={saveView}
          className={cn("min-w-0 space-y-5", stepEnters)}
        >
          <legend className="sr-only">{chapters[chapter]}</legend>
          {step === SPORT_STEP && (
            <div className="space-y-3">
              <ChoiceRadioGroup<OnboardingActivity>
                ariaLabel="Training activities"
                options={ACTIVITIES}
                value={activityConfirmed ? trainingActivity : null}
                onChange={(activity) => {
                  setActivityConfirmed(true);
                  if (trainingActivity === "lifting" && activity !== "lifting")
                    setRunConfirmed(false);
                  setTrainingActivity(activity);
                  if (activity !== "lifting" && chosenRunFrequency === "none") {
                    setRunFrequency("occasional");
                    setRunConfirmed(false);
                  }
                  // Never apply a hidden lifting goal to a running-only plan.
                  // Keep the explicit answer for a switch back, even after reload.
                  if (activity === "running") {
                    setLiftGoalPreference(
                      goalConfirmed ? primaryGoal : undefined
                    );
                    setPrimaryGoal("running");
                    setGoalConfirmed(true);
                  } else if (trainingActivity === "running") {
                    setGoalConfirmed(liftGoalPreference !== undefined);
                    setPrimaryGoal(liftGoalPreference ?? "hypertrophy");
                  }
                }}
              />

              <NewAccountMethodNote
                method={signInMethodOf(user?.providerData?.[0]?.providerId)}
                email={user?.email ?? null}
                onSignInAnotherWay={() =>
                  void signOut().catch((err: unknown) => {
                    logger.warn("Onboarding: sign-out failed", err);
                    toast.error(SIGN_OUT_FAILED);
                  })
                }
              />
            </div>
          )}
          {step === SPORT_STEP && activityConfirmed && hasLifting && (
            <div className="space-y-3">
              <h2 className="text-base font-semibold">
                What should lifting help with?
              </h2>
              <ChoiceRadioGroup<PrimaryGoal>
                pills
                ariaLabel="Training goal"
                options={GOALS}
                value={goalConfirmed ? primaryGoal : null}
                onChange={(goal) => {
                  setPrimaryGoal(goal);
                  setGoalConfirmed(true);
                  setLiftGoalPreference(goal);
                }}
              />
            </div>
          )}
          {step === 1 && hasLifting && (
            <div className="space-y-5">
              <WeekPreview
                schedule={shownWeek}
                workouts={plan.programState.workouts}
                runDays={plan.programState.runDays}
                draft
                compact
                freeRunning={freeRunning}
                easyPaceSPerKm={longRunPace}
                intervalPaceSPerKm={intervalPaceSPerKm}
                unit={distanceUnit}
              />
              <LiftWeekQuestion
                labelled
                days={liftDaysPreference}
                onDaysChange={(next) => {
                  setDaysPerWeek(next);
                  setLiftDaysConfirmed(true);
                }}
                minutes={sessionMinutes}
                onMinutesChange={(next) => {
                  setSessionMinutes(next);
                  setLiftDaysConfirmed(true);
                }}
              />
              {trainingActivity === "both" && !freeRunning && (
                <div className="space-y-2">
                  <h2 className="text-base font-semibold">Runs per week</h2>
                  <SegmentedControl
                    ariaLabel="Runs per week"
                    value={String(planRunDays)}
                    options={RUN_DAY_OPTIONS.filter(
                      ({ value }) =>
                        Number(value) <=
                        (runMode === "starter" || suggestRuns
                          ? STARTER_MOST_RUNS_A_WEEK
                          : 7)
                    )}
                    onChange={pickRunDays}
                  />
                  {suggestRuns && (
                    <p className="text-sm text-muted-foreground">
                      Next, choose a running plan or log runs as you go.
                    </p>
                  )}
                </div>
              )}
              {!usualDaysOnRunStep && (
                <UsualDaysQuestion
                  days={trainingDays}
                  onChange={setTrainingDays}
                  fewest={fewestDays}
                />
              )}
            </div>
          )}
          {step === 3 && (
            <div className="space-y-5">
              <div className="space-y-3">
                <RunLevelQuestion
                  value={
                    runConfirmed && runFrequency !== "none"
                      ? runFrequency
                      : null
                  }
                  onChange={(level) => {
                    setRunConfirmed(true);
                    setRunFrequency(level);
                    /* The plan each level starts on, the others a tap
                       away: New to running the 30-minute goal (Run9), and
                       someone who runs already the ongoing plan, Keep fit
                       (Run24 (3)). It was free running, so Run + strength
                       tapped through gave a week with no runs in it. A
                       plan they chose stays when they change the level. */
                    if (level === "new") setRunMode("starter");
                    else if (
                      runFrequency === "new"
                        ? chosenRunMode === "starter"
                        : !runConfirmed && chosenRunMode === "freeform"
                    )
                      setRunMode("rolling");
                    /* The runs a week of the race plan and the ongoing
                       plan: two at least (Pgm7 A7). Free running plans
                       none (Run9a), so its weekly target is 0 whichever
                       level is picked, pinned in Onboarding.test.tsx. */
                    if (!runDaysPicked)
                      setWeeklyRunDays(
                        level === "regular" ? 3 : MIN_RACE_RUN_DAYS
                      );
                  }}
                />
              </div>
              {runConfirmed && runFrequency !== "none" && (
                <div className="space-y-4">
                  {/* One of these is always on, so they are one control
                      under a label. As loose grey chips under the white
                      cards above they read as controls left over. */}
                  <p className="text-sm">Running plan</p>
                  <SegmentedControl<
                    "freeform" | "race_prep" | "starter" | "rolling"
                  >
                    ariaLabel="Running plan"
                    layout="fill-wrap"
                    value={runMode}
                    onChange={setRunMode}
                    options={[
                      { value: "freeform", label: "Just log runs" },
                      ...(starterOffered
                        ? [
                            {
                              value: "starter" as const,
                              label: "Build to 30 min",
                            },
                          ]
                        : []),
                      // Run24 (3): a plan with no race date.
                      { value: "rolling", label: "Ongoing plan" },
                      { value: "race_prep", label: "Race plan" },
                    ]}
                    // Four choices stand two and two: a phone's width held
                    // three and left the race on a row of its own.
                    className={
                      starterOffered ? "[&>button]:basis-[40%]" : undefined
                    }
                  />
                  {runMode === "starter" && (
                    <div className="space-y-4 rounded-2xl bg-card surface-flat p-4">
                      <p className="text-sm">
                        Run {STARTER_GOAL_NAME} in about nine weeks. It starts
                        with short runs and walks between them, and a week
                        repeats until you’ve done it.
                      </p>
                      <div className="space-y-2">
                        <p className="text-sm">Runs per week</p>
                        <SegmentedControl<"2" | "3">
                          ariaLabel="Runs per week"
                          value={starterRunDays <= 2 ? "2" : "3"}
                          onChange={pickRunDays}
                          options={[
                            { value: "2", label: "2" },
                            { value: "3", label: "3" },
                          ]}
                        />
                      </div>
                    </div>
                  )}
                  {/* As the weight's unit is asked, and before the first
                      distance is typed or read. */}
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                    <p className="text-sm">Distance & pace</p>
                    <SegmentedControl<DistanceUnit>
                      ariaLabel="Distance unit"
                      className="w-32 max-w-full shrink-0"
                      value={distanceUnit}
                      onChange={changeDistanceUnit}
                      options={[
                        { value: "km", label: "km" },
                        { value: "mi", label: "mi" },
                      ]}
                    />
                  </div>
                </div>
              )}
              {!runPlanAhead && runPlanFoot}
            </div>
          )}
          {step === RUN_PLAN_STEP && (
            <div className="space-y-5">
              {runMode === "rolling" && (
                <div className="space-y-4 rounded-2xl bg-card surface-flat p-4">
                  <p className="text-sm">
                    A plan that keeps going, with no race date. Change it or add
                    a race any time.
                  </p>
                  <RollingGoalPicker
                    value={rollingGoal}
                    runningBaseline={planRunningBaseline ?? null}
                    unit={distanceUnit}
                    onChange={setRollingGoal}
                  />
                  <div className="space-y-2">
                    <p className="text-sm">Runs per week</p>
                    <SegmentedControl<string>
                      ariaLabel="Runs per week"
                      value={String(weeklyRunDays)}
                      onChange={pickRunDays}
                      options={RUN_DAY_OPTIONS}
                    />
                  </div>
                  {runDaysNote && (
                    <p className="text-sm text-muted-foreground">
                      {runDaysNote}
                    </p>
                  )}
                  {runningNowFields}
                </div>
              )}
              {runMode === "race_prep" && (
                <div className="space-y-4 rounded-2xl bg-card surface-flat p-4">
                  <SegmentedControl<RoadRaceDistance>
                    ariaLabel="Race distance"
                    value={isRoadDistance(raceDistance) ? raceDistance : null}
                    onChange={(next) => {
                      setRaceDistance(next);
                      forgetPickedRace();
                    }}
                    options={[
                      { value: "5k", label: "5K" },
                      { value: "10k", label: "10K" },
                      { value: "half", label: "Half" },
                      { value: "marathon", label: "Full" },
                    ]}
                  />
                  <UltraDistanceChoice
                    distance={raceDistance}
                    unit={distanceUnit}
                    onChange={(next) => {
                      setRaceDistance(next);
                      forgetPickedRace();
                    }}
                  />
                  <RacePlanProNote
                    distance={raceDistance}
                    isPro={onboardingIsPro}
                    freeWeekUsed={profile?.racePlanFreeWeekUsed === true}
                  />
                  <div className="space-y-2">
                    <p className="text-sm">Race or on your own</p>
                    <SegmentedControl<RaceGoalEntry | "">
                      ariaLabel="Race or on your own"
                      layout="wrap"
                      value={raceEntry ?? ""}
                      onChange={(next) => {
                        if (next === "") return;
                        setRaceEntry(next);
                        // A goal run on your own is no listed race's.
                        if (next === "own") forgetPickedRace();
                      }}
                      options={RACE_GOAL_ENTRY_OPTIONS.map((o) => ({
                        ...o,
                      }))}
                    />
                  </div>
                  {/* The races coming up, each on a card with its
                          place, as Runna's setup offers them: choosing one
                          fills its distance and day. A race not listed is
                          entered by its date below. */}
                  {raceEntry === "race" && (
                    <Suspense fallback={null}>
                      <SetupRacePicker
                        distance={raceDistance}
                        selectedId={raceEventSpaceId}
                        selectedDate={raceTargetDate}
                        minDate={currentDate}
                        onPick={pickRace}
                      />
                    </Suspense>
                  )}
                  <label className="block text-sm space-y-2">
                    <span className="block">Race target date</span>
                    <input
                      type="date"
                      className="ds-input min-h-11 w-full"
                      min={currentDate}
                      value={raceTargetDate}
                      onChange={(event) => {
                        setRaceTargetDate(event.target.value);
                        forgetPickedRace();
                      }}
                      aria-invalid={racePreview.status === "invalid"}
                    />
                  </label>
                  <div className="space-y-2">
                    <p className="text-sm">Runs per week</p>
                    <SegmentedControl<string>
                      ariaLabel="Runs per week"
                      value={String(weeklyRunDays)}
                      onChange={pickRunDays}
                      options={RUN_DAY_OPTIONS}
                    />
                  </div>
                  {runDaysNote && (
                    <p className="text-sm text-muted-foreground">
                      {runDaysNote}
                    </p>
                  )}
                  {raceRunDaysNote(raceDistance, weeklyRunDays) && (
                    <p className="text-sm text-muted-foreground">
                      {raceRunDaysNote(raceDistance, weeklyRunDays)}
                    </p>
                  )}
                  {runningNowFields}
                  {racePreview.status === "empty" ? (
                    <p className="text-sm text-muted-foreground">
                      {undatedRaceLine(raceDistance)}
                    </p>
                  ) : (
                    <div
                      role={
                        racePreview.status === "invalid" ? "alert" : "status"
                      }
                      className="space-y-1 text-sm"
                    >
                      <p className="font-semibold">{racePreview.statusTitle}</p>
                      <p className="text-muted-foreground">
                        {racePreview.statusDescription}
                      </p>
                    </div>
                  )}
                  {/* Pgm8 (R14c): a race too soon for a new runner's
                          plan to build to. It never holds the step:
                          Continue stays as it is. */}
                  {racePreview.newRunnerNote && (
                    <p className="text-sm text-muted-foreground">
                      <InlineNumerals>
                        {racePreview.newRunnerNote}
                      </InlineNumerals>
                    </p>
                  )}
                  {racePreview.doubleDays > 0 && (
                    <p className="text-sm text-muted-foreground">
                      Some days include a lift and a run.
                    </p>
                  )}
                </div>
              )}
              {runPlanFoot}
            </div>
          )}
          {step === 2 && (
            <div className="space-y-6">
              <LiftKitQuestion
                equipment={equipment}
                equipmentConfirmed={equipmentConfirmed}
                onEquipmentChange={(next) => {
                  setEquipmentConfirmed(true);
                  setEquipment(next);
                }}
                barbellAtHome={barbellAtHome}
                onBarbellAtHomeChange={setBarbellAtHome}
                pullUpBar={pullUpBar}
                onPullUpBarChange={setPullUpBar}
                pullUps={pullUps}
                onPullUpsChange={setPullUps}
                smallPlates={smallPlates}
                onSmallPlatesChange={setSmallPlates}
                liftUnit={liftUnit}
                experience={experience}
                experienceConfirmed={experienceConfirmed}
                onExperienceChange={(next) => {
                  setExperienceConfirmed(true);
                  setExperience(next);
                }}
              />
              {/* What the kit just chosen builds (FV3): the first lift and
                  its first exercises, which change as the kit does. */}
              {equipmentConfirmed && (
                <FirstLiftPreview workouts={plan.programState.workouts} />
              )}
              {/* Optional here, open everywhere else it appears. The draft
                  week renders on four screens, and on three of them it is
                  the thing being decided: steps 1 and 3 are the "Your week"
                  chapter, and the last step is the review. This step is
                  "Your setup" — equipment and experience change the
                  EXERCISES inside the days, not the shape of the week, so
                  an always-open week rail here repeated a picture that had
                  not moved.

                  Collapsed, not deleted: tapping a day in this preview is
                  the only place the app shows that switching to minimal
                  kit rebuilt your sessions, which is why the summary says
                  so rather than reading "Preview". */}
              <details className="group text-sm">
                <DisclosureSummary className="text-muted-foreground">
                  See the exercises this builds
                </DisclosureSummary>
                <WeekPreview
                  schedule={shownWeek}
                  workouts={plan.programState.workouts}
                  runDays={plan.programState.runDays}
                  draft
                  freeRunning={freeRunning}
                  easyPaceSPerKm={longRunPace}
                  intervalPaceSPerKm={intervalPaceSPerKm}
                  unit={distanceUnit}
                />
              </details>
            </div>
          )}
          {step === HEALTH_CONSENT_STEP &&
            (consentDeclined ? (
              user ? (
                <HealthConsentDeclineActions
                  onBack={() => setConsentDeclined(false)}
                  onDeleteAccount={() =>
                    navigate(`/settings/account#${DELETE_ACCOUNT_ANCHOR}`)
                  }
                  onSignOut={() =>
                    void signOut().catch((err: unknown) => {
                      logger.warn("Onboarding: sign-out failed", err);
                      toast.error(SIGN_OUT_FAILED);
                    })
                  }
                />
              ) : (
                <HealthConsentDeclineActions
                  onBack={() => setConsentDeclined(false)}
                  onLeaveSetup={leaveSetup}
                />
              )
            ) : (
              <div className="space-y-3">
                {/* The policy ends this paragraph, not the page: there it was
                    under I agree on most phones. */}
                <p className="text-base leading-snug text-wrap">
                  {HEALTH_CONSENT_COPY.use} <HealthConsentPolicyLink inText />
                </p>
                <p className="text-base leading-snug text-wrap">
                  {/* The way there is one name: it never starts a line
                      with ›. */}
                  {HEALTH_CONSENT_COPY.withdraw.replace(" ›", "\u00a0›")}
                </p>
              </div>
            ))}
          {step === 4 && (
            <div className="space-y-3">
              <LiftLimitsQuestion injuries={injuries} onChange={setInjuries} />
              {/* What the limitations just chosen changed (FV3), live.
                  Limitations stay editable in Settings. */}
              {injuries.some((id) => id !== "none") && (
                <InjuryChangesList changes={limitationChanges} />
              )}
            </div>
          )}
          {step === 5 && (
            <div className="space-y-6" data-body-answers="">
              <div className="space-y-2">
                <label
                  htmlFor="onboarding-name"
                  className="block text-base font-semibold"
                >
                  What should we call you?
                </label>
                <input
                  id="onboarding-name"
                  autoComplete="nickname"
                  autoCapitalize="words"
                  autoCorrect="off"
                  spellCheck={false}
                  onKeyDown={advanceAnswer}
                  enterKeyHint="next"
                  className="ds-input w-full min-h-12"
                  value={displayName}
                  maxLength={DISPLAY_NAME_MAX}
                  placeholder="A name or nickname"
                  aria-required="true"
                  aria-invalid={nameMessage !== null}
                  aria-describedby={
                    nameMessage
                      ? "onboarding-name-note onboarding-name-error"
                      : "onboarding-name-note"
                  }
                  onChange={(event) => {
                    setNameTyped(true);
                    setDisplayName(event.target.value);
                  }}
                />
                <p
                  id="onboarding-name-note"
                  className="text-sm text-muted-foreground"
                >
                  Other people see this name on your profile.
                </p>
                {nameMessage && (
                  <p
                    id="onboarding-name-error"
                    className="text-sm text-destructive-strong"
                    role="alert"
                  >
                    {nameMessage}
                  </p>
                )}
              </div>
              <BodyInputs
                answered={bodyAnswered}
                onAnsweredChange={setBodyAnswered}
                weightKg={weightKg}
                heightCm={heightCm}
                weightUnit={weightDisplayUnit}
                heightUnit={heightUnit}
                onWeight={setWeightKg}
                onHeight={setHeightCm}
                onWeightUnit={changeWeightDisplayUnit}
                onHeightUnit={setHeightUnit}
                onValidityChange={setMetricsValid}
              />
              <div className="space-y-3">
                <h2 className="text-base font-semibold">Sex</h2>
                <p className="text-sm text-muted-foreground">{SEX_USE_LINE}</p>
                <SegmentedControl<OnboardingDraft["gender"]>
                  ariaLabel="Sex"
                  layout="fill-wrap"
                  value={gender}
                  onChange={setGender}
                  options={[
                    { value: "male", label: "Male" },
                    { value: "female", label: "Female" },
                    { value: "unspecified", label: "Prefer not to say" },
                  ]}
                />
              </div>
              <div className="space-y-3">
                <label
                  htmlFor="onboarding-birth-year"
                  className="block text-base font-semibold"
                >
                  Year of birth
                </label>
                {/* Four digits on the phone's number pad (App1, Q57). */}
                <input
                  id="onboarding-birth-year"
                  type="text"
                  inputMode="numeric"
                  autoComplete="bday-year"
                  aria-required="true"
                  onKeyDown={advanceAnswer}
                  enterKeyHint={goalWeightRequired ? "next" : "done"}
                  maxLength={4}
                  className="ds-input w-32 min-w-0 min-h-11 font-mono tabular-nums"
                  value={birthYearText}
                  aria-invalid={birthYearIssue !== null ? true : undefined}
                  aria-describedby={
                    birthYearIssue !== null
                      ? "onboarding-birth-year-error"
                      : undefined
                  }
                  onChange={(event) =>
                    setBirthYearText(
                      event.target.value.replace(/\D/g, "").slice(0, 4)
                    )
                  }
                />
                {birthYearIssue !== null && (
                  <p
                    id="onboarding-birth-year-error"
                    role="alert"
                    className="text-sm text-destructive-strong"
                  >
                    {BIRTH_YEAR_MESSAGES[birthYearIssue]}
                  </p>
                )}
              </div>
              <details className="group text-sm text-muted-foreground">
                <DisclosureSummary>Why these details?</DisclosureSummary>
                <p>
                  Height, weight and your age estimate starting calories, and
                  your age sets your heart-rate zones. If you lift, your weight,
                  sex and age also set how heavy your first weights are. Your
                  year of birth is never shown on your profile. The initial
                  activity estimate uses planned lifting frequency; running is
                  accounted for as you log it. “Prefer not to say” uses the
                  midpoint of the male and female calculations. These are
                  estimates you can adjust in Settings.
                </p>
              </details>
              <div className="space-y-3">
                <label
                  htmlFor="onboarding-goal-weight"
                  className="block text-base font-semibold"
                >
                  Goal weight
                  {!goalWeightRequired && (
                    <>
                      {" "}
                      <span className="text-sm font-normal text-muted-foreground">
                        (optional)
                      </span>
                    </>
                  )}
                </label>
                {/* The field is 8rem wide, 256px at double text: it may
                    shrink below that so the unit beside it stays on a 320px
                    screen, and the unit itself never shrinks. */}
                <div className="flex items-center gap-2">
                  <input
                    id="onboarding-goal-weight"
                    autoComplete="off"
                    onKeyDown={advanceAnswer}
                    enterKeyHint="done"
                    inputMode="decimal"
                    className="ds-input w-32 min-w-0 min-h-11 font-mono tabular-nums"
                    value={goalWeightText}
                    aria-required={goalWeightRequired}
                    aria-invalid={
                      goalWeightInvalid || (bodyAnswered && goalWeightNotBelow)
                    }
                    aria-describedby={
                      goalWeightInvalid
                        ? "onboarding-goal-weight-error"
                        : bodyAnswered && goalWeightNotBelow
                          ? "onboarding-goal-weight-direction"
                          : undefined
                    }
                    placeholder={formatWeightInUnit(weightKg, weightUnit)}
                    onChange={(event) => setGoalWeightText(event.target.value)}
                  />
                  <span className="shrink-0 text-sm text-muted-foreground">
                    {weightUnit === "lbs" ? "lb" : "kg"}
                  </span>
                </div>
                {goalWeightInvalid && (
                  <p
                    id="onboarding-goal-weight-error"
                    role="alert"
                    className="text-sm text-destructive-strong"
                  >
                    <InlineNumerals>
                      {`Enter a goal weight between ${weightRange(weightUnit)}.`}
                    </InlineNumerals>
                  </p>
                )}
                {goalWeightNotBelow ? (
                  // Judged against the weight entered, so it waits for one.
                  bodyAnswered && (
                    <p
                      id="onboarding-goal-weight-direction"
                      role="alert"
                      className="text-sm text-destructive-strong"
                    >
                      <InlineNumerals>
                        {`To lose fat, aim more than ${weightUnit === "lbs" ? `${Number(kgToLb(MAINTAIN_DEADBAND_KG).toFixed(1))} lb` : `${MAINTAIN_DEADBAND_KG} kg`} below your weight now.`}
                      </InlineNumerals>
                    </p>
                  )
                ) : deficitBlockedByBmi ? (
                  <DeficitBmiNotice />
                ) : goalPlan.direction === "maintain" ? (
                  <p className="text-sm text-muted-foreground">
                    {goalWeightRequired
                      ? "To lose fat, enter the weight you’re aiming for."
                      : "Leave it empty to hold your current weight."}
                  </p>
                ) : (
                  <SegmentedControl<0.25 | 0.5 | 0.75>
                    ariaLabel="Weekly pace"
                    value={paceKgPerWeek}
                    options={([0.25, 0.5, 0.75] as const).map((kg) => ({
                      value: kg,
                      label: (
                        <span className="font-mono tabular-nums">
                          {paceLabel(kg)}
                        </span>
                      ),
                    }))}
                    onChange={setPaceKgPerWeek}
                  />
                )}
                {goalPlan.direction !== "maintain" &&
                  !goalWeightNotBelow &&
                  (flooredPaceKg === null ? (
                    <p className="text-sm text-muted-foreground">
                      {goalPlan.direction === "lose" ? "Lose" : "Gain"} about{" "}
                      {pace} a week.
                      {goalPlan.direction === "lose" &&
                        paceKgPerWeek === 0.5 &&
                        " Most people manage this pace."}
                    </p>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      {flooredPaceLine(flooredPaceKg, weightUnit)}
                    </p>
                  ))}
              </div>
              {/* What these numbers set (FV3), moving with goal weight and
                  pace as they change. */}
              {validBody && <DailyTarget {...dailyTarget} />}
            </div>
          )}
          {step === 7 && (
            <div className="space-y-5">
              {reveal.kind === "race" && (
                <Suspense
                  fallback={
                    <div
                      aria-hidden="true"
                      className="min-h-[11rem] rounded-2xl bg-card surface-flat"
                    />
                  }
                >
                  <RevealSeason
                    profile={revealProfile}
                    programState={plan.programState}
                    today={currentDate}
                    unit={distanceUnit}
                    prediction={revealPrediction}
                  />
                </Suspense>
              )}
              <WeekPreview
                onEdit={() => edit(hasLifting ? 1 : 3)}
                schedule={shownWeek}
                workouts={plan.programState.workouts}
                runDays={plan.programState.runDays}
                freeRunning={freeRunning}
                easyPaceSPerKm={longRunPace}
                intervalPaceSPerKm={intervalPaceSPerKm}
                unit={distanceUnit}
              />
              {runningFirst
                ? !firstRunOnOpenDay && (
                    <section
                      className="rounded-2xl bg-card surface-flat p-4 space-y-3"
                      aria-label="First run preview"
                    >
                      <SectionLabel className="text-running-strong">
                        {firstRunTemplate
                          ? "Your first planned run"
                          : effectiveRunMode === "race_prep"
                            ? "Your race plan"
                            : "Your running setup"}
                      </SectionLabel>
                      <h2 className="text-xl font-bold">
                        {firstRunTemplate
                          ? runTemplateName(firstRunTemplate.name, distanceUnit)
                          : effectiveRunMode === "race_prep"
                            ? `${racePreview.distanceLabel} plan`
                            : savedRollingGoal
                              ? ROLLING_GOAL_NAMES[savedRollingGoal]
                              : "Just log runs"}
                      </h2>
                      <p className="text-sm text-muted-foreground">
                        <InlineNumerals>
                          {firstRunTemplate
                            ? `${runDoseLine(firstRunTemplate, longRunPace, intervalPaceSPerKm, distanceUnit)} · ${firstRun?.date ? formatDayMonth(parseLocalDate(firstRun.date)) : ""}`
                            : effectiveRunMode === "race_prep" ||
                                savedRollingGoal
                              ? `${runsAWeek} · see your upcoming week in Train.`
                              : "Choose your route and pace. No scheduled runs or weekly quota."}
                        </InlineNumerals>
                      </p>
                      {firstRunTemplate && (
                        <p className="text-sm text-muted-foreground">
                          {firstRunTemplate.description}
                        </p>
                      )}
                    </section>
                  )
                : !firstLiftOnOpenDay && (
                    <FirstLiftPreview
                      workouts={plan.programState.workouts}
                      meta={goalLabel(primaryGoal)}
                    />
                  )}
              {hasLifting && (
                <RevealLifting
                  lifts={revealLifts}
                  unit={liftUnit}
                  climb={climbSummary(revealLifts.length > 0)}
                  legTrim={
                    /* What the plan saves: the switch starts at yes
                       for a race, before it is touched. */
                    effectiveRunMode === "race_prep" &&
                    plan.profileUpdates.raceLegTrim === true
                      ? legTrimLine(legTrimCut)
                      : null
                  }
                  /* Only a plan that has lighter weeks says them: the
                     rules sheet's "schedules none" reads under its own
                     heading, which this card does not have. */
                  lighterWeeks={
                    lighterWeeksScheduled(
                      experience,
                      plan.programState.workouts.length
                    )
                      ? lighterWeeksLine(
                          liftRulesContext(plan.programState, experience)
                        )
                      : null
                  }
                />
              )}
              {effectiveRunMode === "race_prep" &&
                (profile?.runTimeLimits?.sessionMinutes ||
                  profile?.runTimeLimits?.longRunMinutes) && (
                  <p className="text-sm text-muted-foreground">
                    This plan uses your saved running time limits.
                  </p>
                )}

              {validBody && <DailyTarget {...dailyTarget} />}
              <details
                open={
                  !answersValid || !displayNameValidation.valid || undefined
                }
                className="group rounded-2xl bg-card surface-flat px-4"
              >
                <DisclosureSummary className="text-base font-semibold">
                  Your answers
                </DisclosureSummary>
                <div>
                  {[
                    {
                      label: "Training",
                      value:
                        ACTIVITIES.find((a) => a.value === trainingActivity)
                          ?.label ?? "",
                      target: SPORT_STEP,
                      invalid: !activityConfirmed,
                    },
                    {
                      label: "Training focus",
                      value: goalConfirmed
                        ? goalLabel(primaryGoal)
                        : "Choose your goal",
                      target: SPORT_STEP,
                      liftOnly: true,
                      invalid: !goalConfirmed,
                    },
                    {
                      label: "Lift sessions",
                      value: hasLifting
                        ? `${daysPerWeek} per week`
                        : "No lifting planned",
                      target: hasLifting ? 1 : SPORT_STEP,
                      invalid: !usualDaysOnRunStep && !usualDaysHold,
                    },
                    {
                      label: "Running",
                      value: runSummary,
                      target: trainingActivity === "lifting" ? SPORT_STEP : 3,
                      invalid:
                        !validRun || (usualDaysOnRunStep && !usualDaysHold),
                    },
                    {
                      label: "Setup",
                      value: `${equipmentLabel(equipment)} · ${experienceLabel(experience)}`,
                      target: 2,
                      invalid: false,
                    },
                    {
                      label: "Limitations",
                      value: injuries.length
                        ? injuries
                            .map((id) =>
                              id === "none" ? "None" : id.replaceAll("_", " ")
                            )
                            .join(", ")
                        : "Choose limitations or None",
                      target: 4,
                      invalid: injuries.length === 0,
                    },
                    {
                      label: "Name",
                      value: displayNameValidation.trimmed || "Add your name",
                      target: 5,
                      invalid: !displayNameValidation.valid && !nameLoading,
                    },
                    {
                      label: "About you",
                      value: `${weightDisplayUnit === "st" ? formatStonePounds(weightKg) : `${formatWeightInUnit(weightKg, weightUnit)} ${weightUnit === "lbs" ? "lb" : "kg"}`} · ${formatHeight(heightCm, heightUnit)} · ${birthYear !== null ? `born ${birthYear}` : "add your year of birth"}`,
                      target: 5,
                      invalid: !validBody,
                    },
                  ]
                    /* Running first has no lifting goal, kit or limits to
                       edit (its goal is Support my running, set by the
                       sport). */
                    .filter(
                      (row) =>
                        hasLifting ||
                        (!row.liftOnly && row.target !== 2 && row.target !== 4)
                    )
                    .map((row) => (
                      <div
                        key={row.label}
                        className="row-divider [--row-end:0px] flex flex-wrap items-center gap-x-3 gap-y-1 py-3"
                      >
                        {/* Edit drops under the answer when the two no
                            longer fit (larger text), rather than leaving a
                            word like "Intermediate" too little room. */}
                        <div className="flex-1 min-w-[min(100%,9em)]">
                          <p className="text-sm text-muted-foreground">
                            {row.label}
                          </p>
                          <p
                            className={cn(
                              "text-sm font-semibold",
                              row.invalid && "text-destructive-strong"
                            )}
                          >
                            {row.value}
                          </p>
                        </div>
                        <Button
                          variant="ghost"
                          className="ml-auto"
                          onClick={() => edit(row.target)}
                          aria-label={`Edit ${row.label.toLowerCase()}`}
                        >
                          Edit
                        </Button>
                      </div>
                    ))}
                </div>
              </details>
              {user && extras}
              {/* The last thing read before Start my plan, for runners
                  too, who never see the limitation step's copy. */}
              <ExerciseWarning />
              {!answersValid && (
                <p role="alert" className="text-sm text-destructive-strong">
                  Check the answers above before creating your plan.
                </p>
              )}
            </div>
          )}
        </fieldset>
        {saveError && (
          <p
            role="alert"
            className="rounded-xl bg-destructive/10 p-4 text-sm text-destructive-strong"
          >
            {saveError}
          </p>
        )}
      </div>
      {/* Not now's three ways on stand in for the footer, and so do Save your
          plan's ways in. */}
      {!saveView && !declinedHere && (
        <footer
          className={cn(
            "shrink-0 -mx-[16px] border-t border-border px-[16px] pt-3",
            !keyboard && "space-y-2"
          )}
        >
          {(STEPS_WITH_HINT.includes(step) ||
            (step === 1 && !usualDaysOnRunStep)) && (
            <div className={keyboard ? "sr-only" : "min-h-[1.125rem]"}>
              {buttonDisabled &&
                (() => {
                  if (step === SPORT_STEP) {
                    // The second question can start below a small phone's
                    // screen, so the line under it says there is one.
                    return (
                      <p className="text-xs text-muted-foreground">
                        {activityConfirmed
                          ? "Choose your lifting goal to continue."
                          : "Choose how you train to continue."}
                      </p>
                    );
                  }
                  if (step === 1 && !usualDaysOnRunStep && !usualDaysHold) {
                    return (
                      <p className="text-xs text-muted-foreground">
                        Pick at least {fewestDays} training{" "}
                        {fewestDays === 1 ? "day" : "days"} to continue.
                      </p>
                    );
                  }
                  if (step === 2) {
                    const missing: string[] = [];
                    if (!equipmentConfirmed) missing.push("equipment");
                    if (!experienceConfirmed) missing.push("experience");
                    if (missing.length === 0) return null;
                    return (
                      <p className="text-xs text-muted-foreground">
                        Choose your {missing.join(" and ")} to continue.
                      </p>
                    );
                  }
                  if (step === 3 || step === RUN_PLAN_STEP) {
                    if (!runConfirmed) {
                      return (
                        <p className="text-xs text-muted-foreground">
                          Choose how you want to run to continue.
                        </p>
                      );
                    }
                    // The race and the goal are asked on their own screen.
                    if (step === 3 && runPlanAhead) return null;
                    /* The first thing still missing, in the order the
                       screen asks, one at a time: all of them in one
                       sentence was too long to follow. */
                    let next: string | null = null;
                    if (asksRace && raceEntry === undefined)
                      next = "Say if it’s a race or on your own to continue.";
                    else if (asksRace && racePreview.status === "invalid")
                      next = "Choose a future race date to continue.";
                    else if (runningLongestKmOff)
                      next =
                        "Check your longest run’s time and distance to continue.";
                    else if (!runningStartValid)
                      next = `${runningWeekMinutes !== "" && runningLongestMinutes !== "" ? "Check" : "Add"} your minutes a week and longest run to continue.`;
                    else if (asksRace && raceClimbM === null)
                      next = "Check the race’s climb to continue.";
                    else if (recentRace && "error" in recentRace)
                      next = "Check your recent race time to continue.";
                    else if (recentRaceBenchmark && recentRaceAge === null)
                      next = "Say when your recent race was to continue.";
                    else if (usualDaysOnRunStep && !usualDaysHold)
                      next = `Pick at least ${fewestDays} training ${fewestDays === 1 ? "day" : "days"} to continue.`;
                    return next ? (
                      <p className="text-xs text-muted-foreground">{next}</p>
                    ) : null;
                  }
                  if (step === 4 && injuries.length === 0) {
                    return (
                      <p className="text-xs text-muted-foreground">
                        Select any areas to work around, or choose None, to
                        continue.
                      </p>
                    );
                  }
                  if (step === 5) {
                    const missing: string[] = [];
                    if (!displayNameValidation.valid && !nameLoading)
                      missing.push("name");
                    if (!bodyAnswered || !metricsValid)
                      missing.push("weight", "height");
                    if (birthYear === null || birthYearIssue !== null)
                      missing.push("year of birth");
                    if (
                      goalWeightMissing ||
                      goalWeightInvalid ||
                      goalWeightNotBelow
                    )
                      missing.push("goal weight");
                    if (missing.length === 0) return null;
                    return (
                      <p className="text-xs text-muted-foreground">
                        Set your {andList(missing)} to continue.
                      </p>
                    );
                  }
                  return null;
                })()}
            </div>
          )}
          {/* Google Analytics may run from this step on, so its line and
              Turn off stand where they are read before I agree, whatever
              the phone's size: last among the words above, they were under
              the button until someone scrolled. */}
          {step === HEALTH_CONSENT_STEP && (
            <AnalyticsNotice off={analyticsOff} onTurnOff={turnOffAnalytics} />
          )}
          {step === 7 && !user && (
            <p className="text-sm text-muted-foreground">
              Next, choose how to sign in.
            </p>
          )}
          <Button
            size="lg"
            fullWidth
            loading={saving}
            disabled={buttonDisabled}
            onClick={advance}
            rightIcon={
              step === 7 && user ? (
                <Check className="size-4" />
              ) : (
                <ChevronRight className="size-4" />
              )
            }
          >
            {saving
              ? "Creating your plan…"
              : step === 7
                ? saveError
                  ? "Try again"
                  : user
                    ? "Start my plan"
                    : // Signed out, Save your plan comes next, not
                      // the plan itself.
                      "Save my plan"
                : step === HEALTH_CONSENT_STEP
                  ? HEALTH_CONSENT_COPY.agree
                  : returnToReview && nextReturnStep === 7
                    ? "Back to review"
                    : "Continue"}
          </Button>
          {/* The agreement's no stands under its yes, at the foot, as on
                the agreement's own screen (`HealthConsentGate`), and not
                among the words above, where it belongs to neither them
                nor the buttons (owner, 6 December 2026, DESIGN_GUIDE
                §14w). No to a question already answered yes takes the
                yes back: the plan is saved only with an agreement. */}
          {step === HEALTH_CONSENT_STEP && (
            <Button
              variant="ghost"
              fullWidth
              disabled={saving}
              onClick={() => {
                setHealthConsentVersion(undefined);
                setConsentDeclined(true);
              }}
            >
              {HEALTH_CONSENT_COPY.decline}
            </Button>
          )}
        </footer>
      )}
    </div>
  );
}
