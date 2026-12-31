import { useMemo, useRef, useState } from "react";
import BodyInputs from "@/components/onboarding/BodyInputs";
import ChoiceRadioGroup from "@/components/onboarding/ChoiceRadioGroup";
import DailyTarget from "@/components/onboarding/DailyTarget";
import FirstLiftPreview from "@/components/onboarding/FirstLiftPreview";
import InjuryChangesList from "@/components/onboarding/InjuryChangesList";
import LiftKitQuestion from "@/components/onboarding/LiftKitQuestion";
import LiftLimitsQuestion from "@/components/onboarding/LiftLimitsQuestion";
import LiftWeekQuestion, {
  type LiftDaysChoice,
  type SessionMinutesChoice,
} from "@/components/onboarding/LiftWeekQuestion";
import RevealLifting from "@/components/onboarding/RevealLifting";
import UsualDaysQuestion, {
  type UsualDays,
} from "@/components/onboarding/UsualDaysQuestion";
import RunLevelQuestion from "@/components/onboarding/RunLevelQuestion";
import SetupCover from "@/components/onboarding/SetupCover";
import WeekPreview from "@/components/onboarding/WeekPreview";
import {
  ACTIVITIES,
  GOALS,
  STEP_META,
} from "@/components/onboarding/setupChoices";
import "@/components/onboarding/setup.css";
import RollingGoalPicker from "@/components/run/RollingGoalPicker";
import Button from "@/components/ui/Button";
import SegmentedControl from "@/components/ui/SegmentedControl";
import Select from "@/components/ui/Select";
import { raceLegTrimCut } from "@/features/program/programEngine";
import { lighterWeeksScheduled } from "@/features/program/weekPrescription";
import { injuryChanges } from "@/features/program/injuryChanges";
import {
  pullUpBarWhenChosen,
  takesBarbellAtHome,
  takesPullUpBar,
  takesSmallPlates,
} from "@/features/program/programLabels";
import type { RoadRaceDistance } from "@/features/program/programTypes";
import type { RollingGoal } from "@/features/program/rollingPlan";
import { setupActivityLevel } from "@/features/program/setupActivityLevel";
import { addLocalDays, localDateString } from "@/lib/dateHelpers";
import { HEALTH_CONSENT_COPY } from "@/lib/healthConsent";
import { liftUnitForBodyWeight } from "@/lib/liftLoad";
import {
  HEALTH_CONSENT_STEP,
  RUN_PLAN_STEP,
  SPORT_STEP,
  type OnboardingActivity,
  type OnboardingDraft,
} from "@/lib/onboardingDraft";
import { buildOnboardingPlan, onboardingFlow } from "@/lib/onboardingPlan";
import { resolvePlanRevealCover } from "@/lib/planPhotos";
import {
  climbSummary,
  lighterWeeksLine,
  liftRulesContext,
} from "@/lib/liftRules";
import { fewestDaysFor } from "@/lib/scheduleUtils";
import { cn } from "@/lib/utils";
import { legTrimLine, revealHero, startingLifts } from "@/lib/planReveal";
import { SEX_USE_LINE, sexFromAnswer } from "@/lib/sex";
import type { RunLevel } from "@/lib/sportChange";
import { calculateTDEE } from "@/lib/tdee";
import type { BodyWeightUnit } from "@/lib/weightUnits";

type RunChoice = OnboardingDraft["runMode"] | "rolling";
type Kit = Pick<OnboardingDraft, "equipment" | "experience" | "pullUps"> & {
  barbellAtHome: boolean;
  pullUpBar: boolean;
  smallPlates: boolean;
};

/** Reuse setup's questions and planner without mounting Onboarding. Its page
 * hydrates real drafts, tracks progress and saves account changes. All the
 * answers here belong to this one mount. No sign-in or consent is requested. */
export default function SetupTour({ onClose }: { onClose: () => void }) {
  const [now] = useState(() => new Date());
  const today = localDateString(now);
  const [activity, setActivity] = useState<OnboardingActivity>("both");
  const [goal, setGoal] = useState<OnboardingDraft["primaryGoal"]>("strength");
  const [days, setDays] = useState<LiftDaysChoice>(3);
  const [minutes, setMinutes] = useState<SessionMinutesChoice>(60);
  const [usualDays, setUsualDays] = useState<UsualDays>(null);
  const [runs, setRuns] = useState(3);
  const [level, setLevel] = useState<RunLevel>("regular");
  const [mode, setMode] = useState<RunChoice>("rolling");
  const [distance, setDistance] = useState<RoadRaceDistance>("10k");
  const [rolling, setRolling] = useState<RollingGoal>("keep_fit");
  const [kit, setKit] = useState<Kit>({
    equipment: "full_gym",
    experience: "intermediate",
    barbellAtHome: false,
    pullUpBar: false,
    smallPlates: false,
  });
  const [injuries, setInjuries] = useState<string[]>(["none"]);
  const [weightKg, setWeight] = useState(72);
  const [heightCm, setHeight] = useState(175);
  const [weightUnit, setWeightUnit] = useState<BodyWeightUnit>("kg");
  const [heightUnit, setHeightUnit] = useState<"cm" | "ft">("cm");
  const [gender, setGender] =
    useState<OnboardingDraft["gender"]>("unspecified");
  const [valid, setValid] = useState(true);

  const [step, setStep] = useState(SPORT_STEP);
  const [direction, setDirection] = useState(0);
  const top = useRef<HTMLDivElement>(null);
  const flow = onboardingFlow(
    activity,
    mode === "rolling" || mode === "race_prep"
  );
  const index = flow.indexOf(step);
  function jump(id: number) {
    if (!flow.includes(id)) return;
    setDirection(flow.indexOf(id) - index);
    setStep(id);
    top.current?.focus({ preventScroll: true });
    top.current?.scrollIntoView?.({ block: "start" });
  }

  const lifts = activity === "running" ? 0 : days;
  const primaryGoal = lifts ? goal : "running";
  const runFrequency = activity === "lifting" ? "none" : level;
  const runMode =
    activity === "lifting" || mode === "rolling" ? "freeform" : mode;
  const race = runMode === "race_prep";
  const rollingGoal =
    activity !== "lifting" && mode === "rolling" ? rolling : null;
  const freeRunning = activity !== "lifting" && mode === "freeform";
  const fewest = fewestDaysFor(
    lifts,
    freeRunning || activity === "lifting" ? 0 : runs
  );
  const trainingDays =
    usualDays && usualDays.length >= fewest ? usualDays : undefined;
  const raceTargetDate = race ? localDateString(addLocalDays(now, 12 * 7)) : "";
  const plan = useMemo(
    () =>
      buildOnboardingPlan(
        {
          primaryGoal,
          daysPerWeek: lifts,
          sessionMinutes: minutes,
          equipment: kit.equipment,
          experience: kit.experience,
          barbellAtHome: takesBarbellAtHome(kit.equipment) && kit.barbellAtHome,
          pullUpBar: takesPullUpBar(kit.equipment) ? kit.pullUpBar : undefined,
          pullUps: kit.pullUps,
          smallPlates: takesSmallPlates(kit.equipment) && kit.smallPlates,
          runFrequency,
          runMode,
          rollingGoal,
          weeklyRunDays: runs,
          trainingDays,
          raceDistance: distance,
          raceTargetDate,
          injuries: lifts ? injuries : [],
          weightKg,
          weightDisplayUnit: weightUnit,
          gender,
          birthYearText: String(now.getFullYear() - 30),
        },
        "recomp",
        today
      ),
    [
      primaryGoal,
      lifts,
      minutes,
      kit,
      runFrequency,
      runMode,
      rollingGoal,
      runs,
      trainingDays,
      distance,
      raceTargetDate,
      injuries,
      weightKg,
      weightUnit,
      gender,
      now,
      today,
    ]
  );
  const { workouts, runDays } = plan.programState;
  const firstLifts = startingLifts(workouts);
  const week = { schedule: plan.weekSchedule, workouts, runDays, freeRunning };
  const reveal = revealHero({
    race: race ? { distance, date: raceTargetDate, weeksOut: 12 } : null,
    lifts,
    runs: plan.weekSchedule.filter((d) => d.type === "run" || d.type === "both")
      .length,
    freeRunning,
  });
  const sex = sexFromAnswer(gender);
  const trained = setupActivityLevel({
    plan: step === 5 || step === 7 ? plan : null,
    liftDays: lifts,
    body: { weightKg, heightCm, age: 30, sex },
    runFrequency,
    runFitness: null,
    today,
    unit: "km",
  });
  const target = calculateTDEE(
    weightKg,
    heightCm,
    30,
    trained.activityLevel,
    "recomp",
    sex,
    0
  );
  const runCount = (
    <div className="space-y-2">
      <p className="font-semibold">Runs per week</p>
      <SegmentedControl<number>
        ariaLabel="Runs per week"
        value={runs}
        options={(mode === "starter" ? [2, 3] : [2, 3, 4, 5, 6, 7]).map(
          (value) => ({ value, label: String(value) })
        )}
        onChange={setRuns}
      />
    </div>
  );
  const title = (id: number) =>
    id === RUN_PLAN_STEP && race ? "Your race" : STEP_META[id][0];

  return (
    <div ref={top} tabIndex={-1} className="space-y-5 focus:outline-none">
      <div className="space-y-2">
        <Select
          aria-label="Jump to setup step"
          value={step}
          onChange={(e) => jump(Number(e.target.value))}
        >
          {flow.map((id, i) => (
            <option key={id} value={id}>
              {i + 1} of {flow.length} · {title(id)}
            </option>
          ))}
        </Select>
      </div>
      <div
        key={step}
        className={cn(
          "space-y-5",
          direction !== 0 &&
            "motion-safe:transition-[opacity,transform] motion-safe:duration-[220ms] motion-safe:ease-out motion-safe:starting:opacity-0",
          direction > 0 && "motion-safe:starting:[transform:translateX(16px)]",
          direction < 0 && "motion-safe:starting:[transform:translateX(-16px)]"
        )}
      >
        {step === 7 ? (
          <div className="reveal-hero">
            <div className="reveal-hero__stage dark on-photo bg-stage text-stage-foreground">
              <SetupCover
                activity={activity}
                race={race}
                equipment={kit.equipment}
                cover={resolvePlanRevealCover({
                  activity,
                  primaryGoal,
                  runMode,
                  rollingGoal,
                  raceDistance: distance,
                })}
              />
              <span aria-hidden="true" className="setup-scrim -z-10" />
              <div className="mt-auto space-y-2">
                <h2 className="text-hero font-extrabold text-balance">
                  {reveal.title}
                </h2>
                <p className="text-base font-medium">{reveal.detail}</p>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <h2 className="text-h1 font-extrabold">{title(step)}</h2>
            <p className="text-muted-foreground">
              {step === RUN_PLAN_STEP && race
                ? "The sample race is 12 weeks away."
                : step === 5
                  ? "Try the sample measurements for a 30-year-old."
                  : STEP_META[step][1]}
            </p>
          </div>
        )}
        {step === SPORT_STEP && (
          <>
            <ChoiceRadioGroup
              ariaLabel="Training activities"
              options={ACTIVITIES}
              value={activity}
              onChange={setActivity}
            />
            {!!lifts && (
              <div className="space-y-3">
                <h3 className="font-semibold">
                  What should lifting help with?
                </h3>
                <ChoiceRadioGroup
                  pills
                  ariaLabel="Training goal"
                  options={GOALS}
                  value={goal}
                  onChange={setGoal}
                />
              </div>
            )}
          </>
        )}
        {step === 1 && (
          <>
            <WeekPreview {...week} unit="km" compact draft />
            <LiftWeekQuestion
              labelled
              days={days}
              onDaysChange={setDays}
              minutes={minutes}
              onMinutesChange={setMinutes}
            />
            {activity === "both" && !freeRunning && runCount}
            <UsualDaysQuestion
              days={usualDays}
              onChange={setUsualDays}
              fewest={fewest}
            />
          </>
        )}
        {step === 3 && (
          <>
            <RunLevelQuestion
              value={level}
              onChange={(value) => {
                setLevel(value);
                setMode(value === "new" ? "starter" : "rolling");
                setRuns(value === "regular" ? 3 : 2);
              }}
            />
            <SegmentedControl<RunChoice>
              ariaLabel="Running plan"
              layout="fill-wrap"
              value={mode}
              onChange={(value) => {
                setMode(value);
                if (value === "starter") setRuns(Math.min(runs, 3));
              }}
              options={[
                { value: "freeform", label: "Just log runs" },
                ...(level === "new"
                  ? [{ value: "starter" as const, label: "Build to 30 min" }]
                  : []),
                { value: "rolling", label: "Ongoing plan" },
                { value: "race_prep", label: "Race plan" },
              ]}
            />
            {mode === "starter" && runCount}
            {mode === "starter" && !lifts && (
              <UsualDaysQuestion
                days={usualDays}
                onChange={setUsualDays}
                fewest={fewest}
              />
            )}
          </>
        )}
        {step === RUN_PLAN_STEP && (
          <>
            {race ? (
              <SegmentedControl<RoadRaceDistance>
                ariaLabel="Race distance"
                layout="fill-wrap"
                value={distance}
                onChange={setDistance}
                options={[
                  { value: "5k", label: "5K" },
                  { value: "10k", label: "10K" },
                  { value: "half", label: "Half" },
                  { value: "marathon", label: "Marathon" },
                ]}
              />
            ) : (
              <RollingGoalPicker
                value={rolling}
                runningBaseline={null}
                unit="km"
                onChange={setRolling}
              />
            )}
            {runCount}
            {!lifts && (
              <UsualDaysQuestion
                days={usualDays}
                onChange={setUsualDays}
                fewest={fewest}
              />
            )}
            <WeekPreview {...week} unit="km" draft compact />
          </>
        )}
        {step === 2 && (
          <>
            <LiftKitQuestion
              equipmentConfirmed
              experienceConfirmed
              {...kit}
              pullUps={kit.pullUps}
              liftUnit={liftUnitForBodyWeight(weightUnit)}
              onEquipmentChange={(equipment) =>
                setKit({
                  ...kit,
                  equipment,
                  pullUpBar: pullUpBarWhenChosen(equipment),
                  pullUps: undefined,
                })
              }
              onExperienceChange={(experience) =>
                setKit({ ...kit, experience })
              }
              onBarbellAtHomeChange={(barbellAtHome) =>
                setKit({ ...kit, barbellAtHome })
              }
              onPullUpBarChange={(pullUpBar) => setKit({ ...kit, pullUpBar })}
              onPullUpsChange={(pullUps) => setKit({ ...kit, pullUps })}
              onSmallPlatesChange={(smallPlates) =>
                setKit({ ...kit, smallPlates })
              }
            />
            <FirstLiftPreview workouts={workouts} />
          </>
        )}
        {step === HEALTH_CONSENT_STEP && (
          <>
            <p>{HEALTH_CONSENT_COPY.use}</p>
            <p>{HEALTH_CONSENT_COPY.withdraw}</p>
            <p className="text-sm text-muted-foreground">
              This preview doesn’t ask for consent.
            </p>
          </>
        )}
        {step === 4 && (
          <div className="space-y-3">
            <LiftLimitsQuestion injuries={injuries} onChange={setInjuries} />
            {injuries.some((id) => id !== "none") && (
              <InjuryChangesList changes={injuryChanges(workouts, injuries)} />
            )}
          </div>
        )}
        {step === 5 && (
          <>
            <BodyInputs
              answered
              weightKg={weightKg}
              heightCm={heightCm}
              weightUnit={weightUnit}
              heightUnit={heightUnit}
              onWeight={setWeight}
              onHeight={setHeight}
              onWeightUnit={setWeightUnit}
              onHeightUnit={setHeightUnit}
              onValidityChange={setValid}
              onAnsweredChange={setValid}
            />
            <div className="space-y-3">
              <h3 className="font-semibold">Sex</h3>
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
          </>
        )}
        {step === 7 && (
          <WeekPreview {...week} unit="km" onEdit={() => jump(lifts ? 1 : 3)} />
        )}
        {step === 7 && lifts > 0 && (
          <RevealLifting
            lifts={firstLifts}
            unit={liftUnitForBodyWeight(weightUnit)}
            climb={climbSummary(firstLifts.length > 0)}
            legTrim={
              race && plan.profileUpdates.raceLegTrim
                ? legTrimLine(raceLegTrimCut(workouts))
                : null
            }
            lighterWeeks={
              lighterWeeksScheduled(kit.experience, workouts.length)
                ? lighterWeeksLine(
                    liftRulesContext(plan.programState, kit.experience)
                  )
                : null
            }
          />
        )}
        {(step === 5 || step === 7) && valid && (
          <DailyTarget
            calories={target.targetCalories}
            protein={target.protein}
            carbs={target.carbs}
            fat={target.fat}
            training={trained.line}
            note="Sample target for maintaining weight."
          />
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {index > 0 && (
          <Button variant="secondary" onClick={() => jump(flow[index - 1])}>
            Back
          </Button>
        )}
        <Button
          variant="neutral"
          className="flex-1"
          onClick={() => (step === 7 ? onClose() : jump(flow[index + 1]))}
        >
          {step === 7 ? "Finish preview" : "Continue"}
        </Button>
      </div>
    </div>
  );
}
