import { useEffect, useRef, useState, type FocusEvent } from "react";
import { User } from "lucide-react";
import {
  SettingsGroup,
  SettingsItem,
  SettingsRow,
} from "@/components/settings/SettingsList";
import AccordionSection from "@/components/AccordionSection";
import { haptic } from "@/lib/haptic";
import type {
  UserProfile,
  UpdateProfileOptions,
  UpdateProfileResult,
} from "@/lib/auth";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import {
  formatBodyWeight,
  kgToLb,
  kgToStonePounds,
  lbToKg,
  resolveBodyWeightUnit,
  stonePoundsToKg,
  type BodyWeightUnit,
} from "@/lib/weightUnits";
import { HEIGHT_CM, heightRangeInFeet } from "@/lib/bodyMetrics";
import { DISPLAY_NAME_MAX, validateDisplayName } from "@/lib/displayName";
import { loadWordFilter } from "@/lib/wordFilter";
import { useWordFilter } from "@/hooks/useWordFilter";
import { flushQueuedWeights, queueWeightEntry } from "@/lib/weightQueue";
import { localDateString } from "@/lib/dateHelpers";
import { readDecimal } from "@/lib/decimalText";
import { toast } from "@/lib/toast";
import { buildKeptGoalPayload } from "@/lib/goalWeightPlan";
import {
  BIRTH_YEAR_MESSAGES,
  birthYearProblem,
  parseBirthYear,
  profileAge,
} from "@/lib/age";
import { isSex, SEX_USE_LINE, type Sex } from "@/lib/sex";

/* The sex the calorie maths uses (`sex`), as setup asks it (App1, grill
   Q22). Choosing one writes setup's `gender` with it, so the two answers
   never disagree. With no `sex` stored the maths take the midpoint of the
   male and female figures (`src/lib/sex.ts`), so the control shows Not set,
   whatever an older `gender` says. Not set is a choice too, as in Apple
   Health (owner, 22 November 2026): it takes `sex` off and stores setup's
   "Prefer not to say" in `gender`, so an answer can be taken back. */
type SexChoice = Sex | "unset";
const SEX_OPTIONS: { value: SexChoice; label: string }[] = [
  { value: "male", label: "Male" },
  { value: "female", label: "Female" },
  { value: "unset", label: "Not set" },
];
/** Setup's `gender` for "Prefer not to say" (`DRAFT_GENDERS`). */
const NO_ANSWER_GENDER = "unspecified";

/* Body metrics are STORED in kg and cm and shown in the unit chosen under
   Units & appearance. These fields showed kg and cm whatever was chosen. */
const CM_PER_INCH = 2.54;

/** Accepts a comma decimal as well as a point. */
const parseNumber = (text: string): number => readDecimal(text) ?? NaN;

/** A stored weight as the field shows it: one decimal at most. */
function weightText(kg: number, unit: BodyWeightUnit): string {
  return String(Number((unit === "lbs" ? kgToLb(kg) : kg).toFixed(1)));
}

function feetInches(cm: number): { feet: number; inches: number } {
  const total = Math.round(cm / CM_PER_INCH);
  return { feet: Math.floor(total / 12), inches: total % 12 };
}

/** A field's name, the size of a row's. */
const FIELD_NAME = "text-base font-medium text-foreground";
/** A field that holds a number, beside its name: four digits wide. */
const SHORT_FIELD = "ds-input w-[92px] min-w-0 text-right";

/** Settings keeps a wider weight gate than onboarding (20–350 kg). */
const SETTINGS_WEIGHT_KG = { min: 20, max: 350 } as const;

function weightRangeMessage(unit: BodyWeightUnit): string {
  if (unit === "st") {
    return `Enter a weight between ${formatBodyWeight(SETTINGS_WEIGHT_KG.min, "st")} and ${formatBodyWeight(SETTINGS_WEIGHT_KG.max, "st")}.`;
  }
  if (unit === "lbs") {
    return `Enter a weight between ${formatBodyWeight(SETTINGS_WEIGHT_KG.min, "lbs")} and ${formatBodyWeight(SETTINGS_WEIGHT_KG.max, "lbs")}.`;
  }
  return `Enter a weight between ${SETTINGS_WEIGHT_KG.min} and ${SETTINGS_WEIGHT_KG.max} kg.`;
}

function heightRangeMessage(unit: "cm" | "ft"): string {
  return unit === "ft"
    ? `Enter a height from ${heightRangeInFeet()}.`
    : `Enter a height between ${HEIGHT_CM.min} and ${HEIGHT_CM.max} cm.`;
}

function FieldError({ id, message }: { id: string; message: string }) {
  return (
    <span
      id={id}
      role="alert"
      className="mt-1 block text-xs text-destructive-strong"
    >
      {message}
    </span>
  );
}

interface ProfileInfoSectionProps {
  profile: UserProfile;
  name: string;
  setName: (v: string) => void;
  updateProfile: (
    data: Partial<UserProfile>,
    options?: UpdateProfileOptions
  ) => Promise<UpdateProfileResult>;
  /** Re-reads the profile once a weight saved here has been written. */
  refreshProfile?: () => Promise<void>;
  /** Set1.2 — skip the AccordionSection shell when rendered inside a
   *  SettingsSection nested page (which provides its own chrome). */
  inline?: boolean;
}

const nameNotChanged = (why: string) =>
  toast.error(`Your name wasn’t changed. ${why}`);

export default function ProfileInfoSection({
  profile,
  name,
  setName,
  updateProfile,
  refreshProfile,
  inline = false,
}: ProfileInfoSectionProps) {
  // A completed blur save belongs to the draft it submitted. Editing again
  // (or leaving this form) must prevent it from replacing a newer draft. The
  // name waits for the word filter before its save, so leaving is
  // `pageOpen` there: it stops the form being written to, never the save.
  const nameRevision = useRef(0);
  const pageOpen = useRef(true);
  const [nameError, setNameError] = useState<string | null>(null);
  /** `nameError` as the page closes: a tap on Back refuses the name and
   *  leaves at once, so the line under the field is never seen. */
  const standingNameError = useRef<string | null>(null);
  const showNameError = (message: string | null) => {
    if (!pageOpen.current && message) nameNotChanged(message);
    standingNameError.current = message;
    setNameError(message);
  };
  const heightRevision = useRef(0);
  const whyRevision = useRef(0);
  const yearRevision = useRef(0);
  const pendingSaves = useRef({ name: 0, height: 0, why: 0, year: 0 });
  async function saveField(
    field: "name" | "height" | "why" | "year",
    data: Partial<UserProfile>
  ) {
    pendingSaves.current[field]++;
    try {
      return await updateProfile(data);
    } finally {
      pendingSaves.current[field]--;
    }
  }
  useEffect(
    () => () => {
      heightRevision.current++;
      whyRevision.current++;
      yearRevision.current++;
    },
    []
  );
  useEffect(() => {
    pageOpen.current = true;
    return () => {
      pageOpen.current = false;
      if (standingNameError.current) nameNotChanged(standingNameError.current);
    };
  }, []);
  // Loading from the moment the page opens, so a name is checked at once.
  useWordFilter();
  const weightUnit = resolveBodyWeightUnit(profile.preferredWeightUnit);
  const heightUnit = profile.preferredHeightUnit === "ft" ? "ft" : "cm";
  /* The weight a change here last saved. The weigh-in queue writes the
     profile on the server, not the profile this screen was handed, so
     without it a second change compared against the old weight: putting a
     mistake back to it saved nothing. Dropped when the profile itself
     moves. */
  const [savedHereKg, setSavedHereKg] = useState<number | null>(null);
  const [seenProfileKg, setSeenProfileKg] = useState(profile.weightKg);
  if (profile.weightKg !== seenProfileKg) {
    setSeenProfileKg(profile.weightKg);
    setSavedHereKg(null);
  }
  const savedKg = savedHereKg ?? profile.weightKg ?? 70;
  const savedCm = profile.heightCm ?? 170;

  // What each field shows, in the chosen unit. Compared as text on blur, so
  // leaving a field untouched never writes back a rounded conversion.
  const [weight, setWeight] = useState(() => weightText(savedKg, weightUnit));
  const [stone, setStone] = useState(() =>
    String(kgToStonePounds(savedKg).stone)
  );
  const [stonePounds, setStonePounds] = useState(() =>
    String(kgToStonePounds(savedKg).pounds)
  );
  const [heightCmText, setHeightCmText] = useState(() =>
    String(Number(savedCm.toFixed(1)))
  );
  const [feet, setFeet] = useState(() => String(feetInches(savedCm).feet));
  const [inches, setInches] = useState(() =>
    String(feetInches(savedCm).inches)
  );
  const [weightError, setWeightError] = useState<string | null>(null);
  const [heightError, setHeightError] = useState<string | null>(null);

  const sexShown: SexChoice = isSex(profile.sex) ? profile.sex : "unset";
  /* A new sex, year of birth or height changes the targets, which are
     stored, so they are worked out again with it through the recipe Settings
     → Nutrition saves for anything but the goal itself
     (`buildKeptGoalPayload`). An account with no goal weight keeps its
     targets until it sets one: the recipe would read it as maintaining and
     could undo a cut set up before goal weights existed. */
  function targetsWith(change: Partial<UserProfile>): Partial<UserProfile> {
    if (profile.goalWeightKg == null) return {};
    return buildKeptGoalPayload({ ...profile, ...change }).payload;
  }

  async function saveSex(next: SexChoice) {
    if (next === sexShown) return;
    const sex = next === "unset" ? undefined : next;
    // One write: Not set takes `sex` off the profile as it sets `gender`.
    const save = (patch: Partial<UserProfile>) =>
      sex
        ? updateProfile({ ...patch, sex, gender: sex })
        : updateProfile(
            { ...patch, gender: NO_ANSWER_GENDER },
            {
              remove: ["sex"],
            }
          );
    await save(targetsWith({ sex }));
  }

  /* The year of birth replaces the age range (App1, grill Q57; the owner
     chose the year over a full date, 13 November 2026), which wrote a
     field nothing reads. The age the calorie maths and the heart-rate zones
     use is worked out from it (`profileAge`), and the targets with it
     (`targetsWith`). `age` and `ageRange` are never written
     here (Q21). The limits are setup's: this year less 120 up to this
     year less 16. An account set up before the year was asked shows the
     field empty, and its old `age` is used until it adds one. */
  const savedYear = profile.birthYear != null ? String(profile.birthYear) : "";
  const legacyAge = profileAge(profile);
  const [yearText, setYearText] = useState(savedYear);
  const [yearError, setYearError] = useState<string | null>(null);

  async function commitBirthYear() {
    const submitted = ++yearRevision.current;
    const typed = yearText.trim();
    // The profile stays on the last saved year while a save runs, so a
    // return to it is another write, as for the height.
    if (typed === savedYear && pendingSaves.current.year === 0) return;
    // A cleared field puts the saved year back.
    if (typed === "") {
      setYearText(savedYear);
      setYearError(null);
      return;
    }
    const year = parseBirthYear(typed);
    const problem =
      year === null ? "invalid" : birthYearProblem(year, localDateString());
    if (year === null || problem) {
      setYearError(BIRTH_YEAR_MESSAGES[problem ?? "invalid"]);
      return;
    }
    setYearError(null);
    setYearText(String(year));
    const targets = targetsWith({ birthYear: year });
    const result = await saveField("year", { ...targets, birthYear: year });
    if (!result.ok && yearRevision.current === submitted)
      setYearText(savedYear);
  }

  async function commitWeight() {
    const shown = weightText(savedKg, weightUnit);
    if (weight.trim() === shown) return;
    const value = parseNumber(weight);
    const kg = weightUnit === "lbs" ? lbToKg(value) : value;
    // A cleared field blurs as Number("") = 0, and 0 splits the
    // pipeline downstream: calculateTDEE stores a 0g protein target while
    // getAdjustedTargets silently rebases to 70kg — two consumers
    // disagreeing about the same field. Reject out-of-range instead of
    // writing it; same 20-350 kg gate as the Home weigh-in sheet.
    if (!Number.isFinite(kg) || kg < 20 || kg > 350) {
      setWeight(shown);
      setWeightError(weightRangeMessage(weightUnit));
      return;
    }
    setWeightError(null);
    // A weight changed here is today's weigh-in, as one from Home is: the
    // log, Home's tile and trend, and the macros all follow it. A bare
    // profile write left Home showing the last logged weight and the stored
    // macro targets on the old one.
    try {
      queueWeightEntry(profile.uid, localDateString(), kg);
      setSavedHereKg(kg);
      if (refreshProfile)
        void flushQueuedWeights(profile.uid).then(refreshProfile, () => {});
    } catch (err) {
      setWeight(shown);
      toast.error(
        err instanceof Error ? err.message : "Couldn’t save your weight."
      );
    }
  }

  function commitStonePounds(e: FocusEvent<HTMLDivElement>) {
    // Moving between the stone and pounds boxes is still editing one weight.
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    const saved = kgToStonePounds(savedKg);
    const restore = () => {
      setStone(String(saved.stone));
      setStonePounds(String(saved.pounds));
    };
    if (
      stone.trim() === String(saved.stone) &&
      stonePounds.trim() === String(saved.pounds)
    ) {
      return;
    }
    const st = parseNumber(stone);
    const lb = stonePounds.trim() === "" ? 0 : parseNumber(stonePounds);
    const valid =
      Number.isInteger(st) && Number.isFinite(lb) && lb >= 0 && lb < 14;
    const kg = valid ? stonePoundsToKg(st, lb) : NaN;
    if (!Number.isFinite(kg) || kg < 20 || kg > 350) {
      restore();
      setWeightError(weightRangeMessage("st"));
      return;
    }
    setWeightError(null);
    try {
      queueWeightEntry(profile.uid, localDateString(), kg);
      setSavedHereKg(kg);
      if (stonePounds.trim() === "") setStonePounds("0");
      if (refreshProfile)
        void flushQueuedWeights(profile.uid).then(refreshProfile, () => {});
    } catch (err) {
      restore();
      toast.error(
        err instanceof Error ? err.message : "Couldn’t save your weight."
      );
    }
  }

  /** The bounds are profileSanitizer.js's heightCm range (bodyMetrics),
   *  so the client and the Cloud-Function write path agree on what's
   *  plausible. */
  async function commitHeight(cm: number, unchanged: boolean) {
    const submitted = ++heightRevision.current;
    const restore = () => {
      setHeightCmText(String(Number(savedCm.toFixed(1))));
      setFeet(String(feetInches(savedCm).feet));
      setInches(String(feetInches(savedCm).inches));
    };
    // The profile stays on the last acknowledged value while a save runs.
    // Returning to that value is another write, not an unchanged field.
    if (unchanged && pendingSaves.current.height === 0) return;
    const next = unchanged ? savedCm : cm;
    if (
      !Number.isFinite(next) ||
      next < HEIGHT_CM.min ||
      next > HEIGHT_CM.max
    ) {
      restore();
      setHeightError(heightRangeMessage(heightUnit));
      return;
    }
    setHeightError(null);
    const roundedCm = unchanged ? savedCm : Number(next.toFixed(1));
    const targets = targetsWith({ heightCm: roundedCm });
    const result = await saveField("height", {
      ...targets,
      heightCm: roundedCm,
    });
    if (!result.ok && heightRevision.current === submitted) restore();
  }

  function commitFeetInches(e: FocusEvent<HTMLDivElement>) {
    // Moving between the two boxes is still editing one height.
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    const saved = feetInches(savedCm);
    const ft = parseNumber(feet);
    const inch = inches.trim() === "" ? 0 : parseNumber(inches);
    const whole = Number.isInteger(ft) && inch >= 0 && inch < 12;
    void commitHeight(
      whole ? (ft * 12 + inch) * CM_PER_INCH : NaN,
      feet.trim() === String(saved.feet) &&
        inches.trim() === String(saved.inches)
    );
  }

  // D16 — the personal "why". Local draft persisted on blur (same pattern
  // as displayName); clearing it writes an empty string (treated as "no
  // why" everywhere it resurfaces).
  const [why, setWhy] = useState(profile.trainingWhy ?? "");
  // Why the name typed last was not saved, until it is edited again.
  return (
    <AccordionSection
      inline={inline}
      icon={<User className="size-5 text-primary" />}
      title="Profile"
      subtitle="Name, weight, height"
      defaultOpen
    >
      <SettingsGroup>
        <SettingsItem>
          <label htmlFor="profile-name" className={FIELD_NAME}>
            Name
          </label>
          <input
            id="profile-name"
            type="text"
            value={name}
            maxLength={DISPLAY_NAME_MAX}
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? "profile-name-error" : undefined}
            onChange={(e) => {
              nameRevision.current++;
              setName(e.target.value);
              showNameError(null);
            }}
            onBlur={async () => {
              const submitted = ++nameRevision.current;
              const prev = profile.displayName ?? "";
              if (name === prev && pendingSaves.current.name === 0) return;
              /* The name is public, and this field writes the profile
               directly, so it is held to Onboarding's rules here,
               word filter included. A refused name is not saved; the
               field keeps it so it can be corrected. */
              const wordFilter = await loadWordFilter().catch(() => null);
              // Edited again while the filter loaded: the next blur saves
              // that draft, and this one would overwrite it.
              if (nameRevision.current !== submitted) return;
              if (!wordFilter) {
                showNameError("Couldn’t check the name. Try again.");
                return;
              }
              const check = validateDisplayName(name, wordFilter);
              if (check.message !== null) {
                showNameError(check.message);
                return;
              }
              if (pageOpen.current) setName(check.trimmed);
              const result = await saveField("name", {
                displayName: check.trimmed,
              });
              if (
                !result.ok &&
                pageOpen.current &&
                nameRevision.current === submitted
              )
                setName(prev);
            }}
            placeholder="Your name"
            className="ds-input mt-1"
          />
          {nameError && (
            <p
              id="profile-name-error"
              role="alert"
              className="text-xs text-destructive-strong mt-1"
            >
              {nameError}
            </p>
          )}
        </SettingsItem>
        {weightUnit === "st" ? (
          <SettingsRow
            label={<label htmlFor="profile-weight">Weight (st, lb)</label>}
            description="Sets your calorie target. Log your weight on Home to keep it current."
            trailing={
              <div className="flex gap-2" onBlur={commitStonePounds}>
                <input
                  id="profile-weight"
                  type="number"
                  inputMode="numeric"
                  aria-label="Weight, stone"
                  aria-invalid={weightError ? true : undefined}
                  aria-describedby={
                    weightError ? "profile-weight-error" : undefined
                  }
                  value={stone}
                  onChange={(e) => {
                    setStone(e.target.value);
                    setWeightError(null);
                  }}
                  className={SHORT_FIELD}
                />
                <input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  aria-label="Weight, pounds"
                  aria-invalid={weightError ? true : undefined}
                  aria-describedby={
                    weightError ? "profile-weight-error" : undefined
                  }
                  value={stonePounds}
                  onChange={(e) => {
                    setStonePounds(e.target.value);
                    setWeightError(null);
                  }}
                  className={SHORT_FIELD}
                />
              </div>
            }
          >
            {weightError && (
              <FieldError id="profile-weight-error" message={weightError} />
            )}
          </SettingsRow>
        ) : (
          <SettingsRow
            label={
              <label htmlFor="profile-weight">
                Weight ({weightUnit === "lbs" ? "lb" : "kg"})
              </label>
            }
            description="Sets your calorie target. Log your weight on Home to keep it current."
            trailing={
              <input
                id="profile-weight"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                aria-invalid={weightError ? true : undefined}
                aria-describedby={
                  weightError ? "profile-weight-error" : undefined
                }
                value={weight}
                onChange={(e) => {
                  setWeight(e.target.value);
                  setWeightError(null);
                }}
                onBlur={() => void commitWeight()}
                className={SHORT_FIELD}
              />
            }
          >
            {weightError && (
              <FieldError id="profile-weight-error" message={weightError} />
            )}
          </SettingsRow>
        )}
        {heightUnit === "ft" ? (
          <SettingsRow
            label={<label htmlFor="profile-height">Height (ft, in)</label>}
            trailing={
              <div className="flex gap-2" onBlur={commitFeetInches}>
                <input
                  id="profile-height"
                  type="number"
                  inputMode="numeric"
                  aria-label="Height, feet"
                  aria-invalid={heightError ? true : undefined}
                  aria-describedby={
                    heightError ? "profile-height-error" : undefined
                  }
                  value={feet}
                  onChange={(e) => {
                    heightRevision.current++;
                    setFeet(e.target.value);
                    setHeightError(null);
                  }}
                  className={SHORT_FIELD}
                />
                <input
                  type="number"
                  inputMode="numeric"
                  aria-label="Height, inches"
                  aria-invalid={heightError ? true : undefined}
                  aria-describedby={
                    heightError ? "profile-height-error" : undefined
                  }
                  value={inches}
                  onChange={(e) => {
                    heightRevision.current++;
                    setInches(e.target.value);
                    setHeightError(null);
                  }}
                  className={SHORT_FIELD}
                />
              </div>
            }
          >
            {heightError && (
              <FieldError id="profile-height-error" message={heightError} />
            )}
          </SettingsRow>
        ) : (
          <SettingsRow
            label={<label htmlFor="profile-height">Height (cm)</label>}
            trailing={
              <input
                id="profile-height"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                aria-invalid={heightError ? true : undefined}
                aria-describedby={
                  heightError ? "profile-height-error" : undefined
                }
                value={heightCmText}
                onChange={(e) => {
                  heightRevision.current++;
                  setHeightCmText(e.target.value);
                  setHeightError(null);
                }}
                onBlur={() =>
                  void commitHeight(
                    parseNumber(heightCmText),
                    heightCmText.trim() === String(Number(savedCm.toFixed(1)))
                  )
                }
                className={SHORT_FIELD}
              />
            }
          >
            {heightError && (
              <FieldError id="profile-height-error" message={heightError} />
            )}
          </SettingsRow>
        )}

        <SettingsItem>
          <span className={FIELD_NAME}>Sex</span>
          <SegmentedControl
            ariaLabel="Sex"
            layout="fill"
            className="mt-1.5"
            value={sexShown}
            onChange={(value) => {
              haptic("light");
              void saveSex(value);
            }}
            options={SEX_OPTIONS}
          />
          <p className="mt-1.5 text-xs text-muted-foreground text-pretty">
            {sexShown === "unset"
              ? "Not set. Your targets and first weights sit halfway between the two."
              : SEX_USE_LINE}
          </p>
        </SettingsItem>

        {/* Four digits on the phone's number pad: quicker than a wheel of
            a hundred years, and one line wide at 320 px. */}
        <SettingsRow
          label={<label htmlFor="profile-birth-year">Year of birth</label>}
          description={
            <span id="profile-birth-year-why">
              Your calorie target and heart-rate zones are worked out from it.
              It’s never shown on your profile.
              {/* The age they use (`profileAge`), never a stored number it
              does not read as one: a 2 left by the old TDEE field. */}
              {!savedYear && legacyAge !== undefined && (
                <> Until you add it, they use an age of {legacyAge}.</>
              )}
            </span>
          }
          trailing={
            <input
              id="profile-birth-year"
              type="text"
              inputMode="numeric"
              autoComplete="bday-year"
              maxLength={4}
              placeholder="Year"
              value={yearText}
              aria-invalid={yearError ? true : undefined}
              aria-describedby={
                yearError
                  ? "profile-birth-year-error profile-birth-year-why"
                  : "profile-birth-year-why"
              }
              onChange={(e) => {
                yearRevision.current++;
                setYearText(e.target.value);
                setYearError(null);
              }}
              onBlur={() => void commitBirthYear()}
              className={SHORT_FIELD}
            />
          }
        >
          {yearError && (
            <span
              id="profile-birth-year-error"
              role="alert"
              className="mt-1 block text-xs text-destructive-strong"
            >
              {yearError}
            </span>
          )}
        </SettingsRow>
        <SettingsItem>
          <label htmlFor="profile-why" className={FIELD_NAME}>
            Why you train
          </label>
          <input
            id="profile-why"
            type="text"
            value={why}
            maxLength={120}
            onChange={(e) => {
              whyRevision.current++;
              setWhy(e.target.value);
            }}
            onBlur={async () => {
              const submitted = ++whyRevision.current;
              const prev = profile.trainingWhy ?? "";
              const next = why.trim().slice(0, 120);
              if (next === prev && pendingSaves.current.why === 0) return;
              const result = await saveField("why", { trainingWhy: next });
              if (whyRevision.current !== submitted) return;
              if (!result.ok) setWhy(prev);
              else setWhy(next);
            }}
            placeholder="What’s driving you?"
            className="ds-input mt-1"
          />
          <p className="text-xs text-muted-foreground mt-1">
            We resurface this in your weekly review.
          </p>
        </SettingsItem>
      </SettingsGroup>
    </AccordionSection>
  );
}
