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
import { doc, getDoc } from "firebase/firestore";
import {
  useAuth,
  type UpdateProfileResult,
  type UserProfile,
} from "@/lib/auth";
import { useSubscription } from "@/lib/subscription";
import { db } from "@/lib/firebase";
import { setDocGuarded } from "@/lib/firestoreWrite";
import type { ActivityLevel, FitnessGoal } from "@/lib/tdee";
import { buildGoalWeightPersistPayload } from "@/lib/goalWeightPlan";
import { profileAge } from "@/lib/age";
import { logger } from "@/lib/logger";
import { loggedTrainingWeek } from "@/lib/targetEvidence";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import { useTrainingFuelData } from "@/hooks/useTrainingFuelData";
import { resolveProgramGoalMirror } from "./resolveProgramGoalMirror";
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
  // Goal weight owns nutrition direction. Seed from the stored goal weight
  // (falls back to current → "maintain"); rate magnitude seeds from the stored
  // signed rate, defaulting to 0.5 kg/wk so a freshly-set target has a sensible
  // pace.
  const [goalWeightKg, setGoalWeightKg] = useState<number>(
    profile.goalWeightKg ?? currentKg
  );
  const [weeklyRateKg, setWeeklyRateKg] = useState<number>(
    Math.abs(profile.weeklyRateKg ?? 0) || 0.5
  );

  // Target weight + rate → direction → fitnessGoal + calorie targets +
  // the exact profile patch to persist. ONE recipe, shared with the Home
  // goal-reached prompt (buildGoalWeightPersistPayload) — extracted so the
  // two surfaces cannot drift on what a goal change persists. The
  // rate-derived deficit/surplus OWNS the target (NUTR-M2); the age /
  // activityLevel edited in this session override the stored profile copy.
  const {
    payload,
    plan: goalPlan,
    tdee,
  } = useMemo(
    () =>
      buildGoalWeightPersistPayload({
        profile: { ...profile, age, activityLevel },
        currentKg,
        targetKg: goalWeightKg,
        rateKgPerWeek: weeklyRateKg,
      }),
    [profile, age, activityLevel, currentKg, goalWeightKg, weeklyRateKg]
  );

  // Reactive persistence — auto-save derived values when inputs change,
  // debounced so rapid 0.5 kg stepper taps collapse into a single profile
  // update + programState mirror write. Any pending save flushes on unmount.
  // The mount write is skipped (migration-safe: an existing user's stored
  // program.goal / targets are untouched until they actually change the goal).
  // Told by the inputs, not by a first-run flag: development runs an effect
  // twice on mount, and the second run saved over the target in use.
  const inputs = [
    goalWeightKg,
    weeklyRateKg,
    tdee.targetCalories,
    age,
    activityLevel,
  ].join("|");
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

  useEffect(() => {
    if (savedInputsRef.current === inputs) return;
    savedInputsRef.current = inputs;

    const persistNow = () => {
      // The whole patch comes from the shared builder — signed rate, carried
      // program fields, custom-override precedence and all. See
      // buildGoalWeightPersistPayload for the derivation rules.
      updateProfile(payload);

      // Mirror the derived nutrition phase into programState.goal in the same
      // logical operation (see resolveProgramGoalMirror above). Without this the
      // profile copy (macros) and the programState copy (lift rep scheme / header
      // / regenerate preference) drift after a goal-weight change. Only the scalar
      // `goal` field is merged — workouts and the rest of programState are left
      // untouched (Pgm5: no silent restructure). Read-then-merge so we only write
      // when a plan already exists and the phase actually changed; fire-and-forget
      // with the same error discipline as the profile write.
      if (!uid) return;
      const derivedPhase = goalPlan.fitnessGoal;
      const programRef = doc(db, "users", uid, "programState", "current");
      void (async () => {
        try {
          const snap = await getDoc(programRef);
          const storedGoal = snap.exists()
            ? (snap.data().goal as FitnessGoal | undefined)
            : undefined;
          const mirror = resolveProgramGoalMirror(derivedPhase, storedGoal);
          if (mirror === null) return;
          await setDocGuarded(programRef, { goal: mirror }, { merge: true });
        } catch (error) {
          logger.error(
            "[SettingsNutrition] programState goal mirror failed:",
            error
          );
        }
      })();
    };

    pendingPersistRef.current = persistNow;
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null;
      pendingPersistRef.current = null;
      persistNow();
    }, 400);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fires on the inputs the persisted plan derives from; `uid`, `updateProfile` and the derived payload/goalPlan follow them, and re-running on their identities would rewrite the profile on every render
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
        goalPlan={goalPlan}
        tdee={tdee}
        updateProfile={updateProfile}
        onRecalculate={() => updateProfile(payload)}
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
