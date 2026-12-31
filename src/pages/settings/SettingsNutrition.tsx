/**
 * SettingsNutrition — Nutrition section nested page (Set1.2).
 * TDEE, GOAL WEIGHT + rate (which OWNS the nutrition direction —
 * MFP/MacroFactor model, per the locked goalWeightPlan decision), macros,
 * meal target. The cut/recomp/lean-bulk phase is DERIVED from target-vs-current
 * weight, not picked directly. Reactive TDEE persists derived macros +
 * goal-weight fields via an effect (mirrors the legacy flat-page write cadence;
 * migration-safe — the mount write is skipped so an existing user's stored
 * program.goal isn't silently flipped until they actually edit the goal).
 */
import { useState, useMemo, useRef, useEffect } from "react";
import {
  useAuth,
  type UpdateProfileResult,
  type UserProfile,
} from "@/lib/auth";
import { useSubscription } from "@/lib/subscription";
import type { ActivityLevel } from "@/lib/tdee";
import {
  buildGoalWeightPersistPayload,
  buildKeptGoalPayload,
} from "@/lib/goalWeightPlan";
import { profileAge } from "@/lib/age";
import { loggedTrainingWeek } from "@/lib/targetEvidence";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import { useTrainingFuelData } from "@/hooks/useTrainingFuelData";
import { mirrorProgramGoal } from "@/lib/resolveProgramGoalMirror";
import SettingsSection from "@/components/settings/SettingsSection";
import NutritionSection from "@/components/settings/NutritionSection";
import { SettingsGroup, SettingsRow } from "@/components/settings/SettingsList";
import { useLocation, useNavigate } from "react-router-dom";
import { Refrigerator } from "lucide-react";

export default function SettingsNutrition() {
  const { user, profile, updateProfile } = useAuth();
  const { isPro } = useSubscription();
  const location = useLocation();
  const navState = location.state as {
    backTo?: string;
    backLabel?: string;
  } | null;
  const backTo = navState?.backTo === "/food" ? navState.backTo : undefined;
  const backLabel = backTo ? (navState?.backLabel ?? "Food") : undefined;

  if (!profile) {
    return (
      <SettingsSection
        title="Nutrition"
        backTo={backTo}
        backLabel={backLabel}
      />
    );
  }

  return (
    <SettingsNutritionForm
      key={profile.uid ?? user?.uid ?? "profile"}
      uid={user?.uid ?? null}
      profile={profile}
      updateProfile={updateProfile}
      isPro={isPro}
      backTo={backTo}
      backLabel={backLabel}
    />
  );
}

function SettingsNutritionForm({
  uid,
  profile,
  updateProfile,
  isPro,
  backTo,
  backLabel,
}: {
  uid: string | null;
  profile: UserProfile;
  updateProfile: (
    data: Partial<UserProfile>,
    opts?: { allowProtected?: boolean }
  ) => Promise<UpdateProfileResult>;
  isPro: boolean;
  backTo?: string;
  backLabel?: string;
}) {
  const navigate = useNavigate();
  // `|| 70`, not `?? 70`: a legacy weightKg of 0 must read as the same
  // fallback every other consumer uses (phaseNutrition's `|| 70`), or the
  // pipeline splits — TDEE computes protein from 0 kg while the daily
  // targets rebase to 70, and goal direction reads "gain" against any
  // real goal weight. The input guards now block NEW zeros; this keeps
  // stored ones from disagreeing across surfaces.
  const currentKg = profile.weightKg || 70;
  // The programme Home's targets read (one shared listener), so the protein
  // shown here is the training block's, as on Home.
  const today = useLocalDateKey();
  const { program, sessions } = useTrainingFuelData(uid, today);

  // From the year of birth, else an older account's age (App1, Q57). Only
  // an account with no year of birth edits it here.
  const [age, setAge] = useState(profileAge(profile) ?? 25);
  const [activityLevel, setActivityLevel] = useState<ActivityLevel>(
    (profile.activityLevel as ActivityLevel) ?? "moderate"
  );
  // Goal weight owns nutrition direction. It is the stored goal weight (or
  // current → "maintain") and the stored rate's size, 0.5 kg/wk where there is
  // none so a freshly-set target has a sensible pace, until either is changed
  // here. Read from the profile and not copied from it: a plan that ends at
  // maintenance moves the stored goal, and a copy left behind would read as a
  // goal just set.
  const storedGoalKg = profile.goalWeightKg ?? currentKg;
  const storedRateKg = Math.abs(profile.weeklyRateKg ?? 0) || 0.5;
  const [goalEditKg, setGoalWeightKg] = useState<number | null>(null);
  const [rateEditKg, setWeeklyRateKg] = useState<number | null>(null);
  const goalWeightKg = goalEditKg ?? storedGoalKg;
  const weeklyRateKg = rateEditKg ?? storedRateKg;
  const goalEdited =
    goalWeightKg !== storedGoalKg || weeklyRateKg !== storedRateKg;

  // Target weight + rate → direction → fitnessGoal + calorie targets +
  // the exact profile patch to persist. ONE recipe, shared with the Home
  // goal-reached prompt (buildGoalWeightPersistPayload) — extracted so the
  // two surfaces cannot drift on what a goal change persists. The
  // rate-derived deficit/surplus OWNS the target (NUTR-M2); the age /
  // activityLevel edited in this session override the stored profile copy.
  // Only a goal or pace changed here may turn the plan round
  // (`buildKeptGoalPayload`).
  const {
    payload,
    plan: goalPlan,
    tdee,
  } = useMemo(() => {
    const body = { ...profile, age, activityLevel };
    return goalEdited
      ? buildGoalWeightPersistPayload({
          profile: body,
          currentKg,
          targetKg: goalWeightKg,
          rateKgPerWeek: weeklyRateKg,
        })
      : buildKeptGoalPayload(body);
  }, [
    profile,
    age,
    activityLevel,
    currentKg,
    goalWeightKg,
    weeklyRateKg,
    goalEdited,
  ]);

  // Reactive persistence — auto-save derived values when inputs change,
  // debounced so rapid 0.5 kg stepper taps collapse into a single profile
  // update + programState mirror write. Any pending save flushes on unmount.
  // The mount write is skipped (migration-safe: an existing user's stored
  // program.goal / targets are untouched until they actually change the goal).
  // Told by the inputs, not by a first-run flag: development runs an effect
  // twice on mount, and the second run saved over the target in use. Only
  // what is changed here is one: a target that moved because the weight or
  // the override did is not an edit, and saving it would move the plan.
  const inputs = [goalEditKg, rateEditKg, age, activityLevel].join("|");
  const savedInputsRef = useRef(inputs);
  const pendingPersistRef = useRef<(() => void) | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      if (pendingPersistRef.current) {
        const flush = pendingPersistRef.current;
        pendingPersistRef.current = null;
        flush();
      }
    };
  }, []);

  const persistNow = () => {
    // The whole patch comes from the shared builder — signed rate, carried
    // program fields, custom-override precedence and all. See
    // buildGoalWeightPersistPayload for the derivation rules.
    void updateProfile(payload);
    // Mirror the derived nutrition phase into programState.goal in the same
    // logical operation (`resolveProgramGoalMirror`). Without this the
    // profile copy (macros) and the programState copy (lift rep scheme / header
    // / regenerate preference) drift after a goal-weight change. Workouts and
    // the rest of programState are left untouched (Pgm5: no silent restructure).
    if (uid) void mirrorProgramGoal(uid, goalPlan.fitnessGoal);
  };

  useEffect(() => {
    if (savedInputsRef.current === inputs) return;
    savedInputsRef.current = inputs;

    pendingPersistRef.current = persistNow;
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null;
      pendingPersistRef.current = null;
      persistNow();
    }, 400);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fires on the inputs the persisted plan derives from; `persistNow` follows them, and re-running on its identity would rewrite the profile on every render
  }, [inputs]);

  return (
    <SettingsSection
      title="Nutrition"
      subtitle="Goal weight, calorie targets, activity level"
      section="nutrition"
      compact
      backTo={backTo}
      backLabel={backLabel}
    >
      <NutritionSection
        inline
        profile={profile}
        age={age}
        setAge={setAge}
        activityLevel={activityLevel}
        setActivityLevel={setActivityLevel}
        currentKg={currentKg}
        goalWeightKg={goalWeightKg}
        setGoalWeightKg={setGoalWeightKg}
        weeklyRateKg={weeklyRateKg}
        setWeeklyRateKg={setWeeklyRateKg}
        goalEdited={goalEdited}
        goalPlan={goalPlan}
        tdee={tdee}
        updateProfile={updateProfile}
        onRecalculate={persistNow}
        program={program}
        logged={loggedTrainingWeek(sessions, today)}
        isPro={isPro}
      />
      {/* The saved foods Log again offers, to correct or remove (F2d's
          "Settings → My pantry"). */}
      <SettingsGroup compact title="Your foods">
        <SettingsRow
          compact
          icon={Refrigerator}
          label="My foods and recipes"
          description="Custom foods, recipes, and foods you’ve logged"
          onClick={() => navigate("/settings/pantry")}
        />
      </SettingsGroup>
    </SettingsSection>
  );
}
