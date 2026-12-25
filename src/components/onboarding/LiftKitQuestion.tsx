/**
 * Setup's second lifting question: the equipment, what else is to hand,
 * and the lifting experience. Nothing is chosen until the person chooses
 * it: equipment shapes the plan and experience its starting loads, so
 * neither is taken from a default (`equipmentConfirmed`,
 * `experienceConfirmed`). Setup's "Your setup" step and Lift plan's Add
 * lifting both draw it (TrainWk1 step 6).
 */
import { Toggle } from "@/components/ui/Toggle";
import OptionCard from "@/components/onboarding/OptionCard";
import ChoiceArt from "@/components/onboarding/ChoiceArt";
import PullUpsQuestion from "@/components/onboarding/PullUpsQuestion";
import { smallPlatesHint } from "@/lib/liftRules";
import { noEquipmentPullNote } from "@/features/program/noEquipment";
import {
  asksPullUps,
  pullUpBarWhenChosen,
  takesBarbellAtHome,
  takesPullUpBar,
  takesSmallPlates,
  type PullUps,
} from "@/features/program/programLabels";
import type { LiftUnit } from "@/lib/liftLoad";
import type { OnboardingDraft } from "@/lib/onboardingDraft";

type Equipment = OnboardingDraft["equipment"];
type Experience = OnboardingDraft["experience"];

const EQUIPMENT = [
  {
    id: "full_gym",
    label: "Full gym",
    desc: "Barbells, dumbbells, cables and machines.",
    exerciseId: "chest-press-machine",
  },
  {
    id: "home_gym",
    label: "Home gym",
    desc: "Dumbbells and a bench.",
    exerciseId: "incline-db-press",
  },
  {
    id: "minimal",
    label: "Minimal",
    desc: "Dumbbells and your bodyweight.",
    exerciseId: "goblet-squat",
  },
  {
    id: "no_equipment",
    label: "No equipment",
    desc: "Just your bodyweight, on the floor.",
    exerciseId: "bodyweight-squat",
  },
] as const;

const EXPERIENCE = [
  {
    id: "beginner",
    label: "New to lifting",
    desc: "Up to six months of consistent training.",
    level: 1,
  },
  {
    id: "intermediate",
    label: "Some experience",
    desc: "Six months to two years.",
    level: 2,
  },
  {
    id: "advanced",
    label: "Experienced",
    desc: "More than two years of consistent training.",
    level: 3,
  },
] as const;

export default function LiftKitQuestion({
  equipment,
  equipmentConfirmed,
  onEquipmentChange,
  barbellAtHome,
  onBarbellAtHomeChange,
  pullUpBar,
  onPullUpBarChange,
  pullUps,
  onPullUpsChange,
  smallPlates,
  onSmallPlatesChange,
  liftUnit,
  experience,
  experienceConfirmed,
  onExperienceChange,
}: {
  equipment: Equipment;
  equipmentConfirmed: boolean;
  onEquipmentChange: (equipment: Equipment) => void;
  barbellAtHome: boolean;
  onBarbellAtHomeChange: (has: boolean) => void;
  /** "A pull-up bar" (Lift4 (11)), asked beside a home gym, Minimal and no
   *  equipment. A setup chosen anew starts from its own answer
   *  (`pullUpBarWhenChosen`). */
  pullUpBar: boolean;
  onPullUpBarChange: (has: boolean) => void;
  /** How many pull-ups they can do (H5), asked under the level where the
   *  plan would hand them out. */
  pullUps: PullUps | undefined;
  onPullUpsChange: (pullUps: PullUps) => void;
  smallPlates: boolean;
  onSmallPlatesChange: (has: boolean) => void;
  /** The unit the plates are in, for the small plates' line. */
  liftUnit: LiftUnit;
  experience: Experience;
  experienceConfirmed: boolean;
  onExperienceChange: (experience: Experience) => void;
}) {
  // What a no-equipment plan can't pull, under the bar switch: the level
  // counts once it's chosen (`noEquipmentPullNote`).
  const pullNote = noEquipmentPullNote(
    equipment,
    pullUpBar,
    experienceConfirmed ? experience : undefined,
    pullUps
  );
  return (
    <>
      <div className="space-y-3">
        <h2 className="text-base font-semibold">Equipment access</h2>
        <div role="group" aria-label="Equipment access" className="space-y-3">
          {EQUIPMENT.map((option) => (
            <OptionCard
              key={option.id}
              selected={equipmentConfirmed && equipment === option.id}
              onSelect={() => {
                if (option.id !== equipment) {
                  onPullUpBarChange(pullUpBarWhenChosen(option.id));
                }
                onEquipmentChange(option.id);
              }}
              icon={
                <ChoiceArt art={{ kind: "exercise", id: option.exerciseId }} />
              }
              label={option.label}
              desc={option.desc}
            />
          ))}
        </div>
      </div>
      {/* With no equipment the one thing to add is a doorway bar: there
          are no plates to make small. */}
      {equipmentConfirmed &&
        (takesSmallPlates(equipment) || takesPullUpBar(equipment)) && (
          <div className="space-y-3">
            <div>
              <h3 className="text-sm font-semibold">What do you have?</h3>
              <p className="text-xs text-muted-foreground">
                Optional. The plan uses what you have.
              </p>
            </div>
            {takesBarbellAtHome(equipment) && (
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 basis-40">
                  <p className="text-sm text-foreground break-words">
                    A barbell and a rack
                  </p>
                  <p className="text-xs text-muted-foreground break-words">
                    Squats, deadlifts and presses with the bar.
                  </p>
                </div>
                <Toggle
                  checked={barbellAtHome}
                  label="A barbell and a rack"
                  onChange={() => onBarbellAtHomeChange(!barbellAtHome)}
                />
              </div>
            )}
            {takesPullUpBar(equipment) && (
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 basis-40">
                  <p className="text-sm text-foreground break-words">
                    A pull-up bar
                  </p>
                  <p className="text-xs text-muted-foreground break-words">
                    A doorway bar works. Pull-ups and chin-ups.
                  </p>
                </div>
                <Toggle
                  checked={pullUpBar}
                  label="A pull-up bar"
                  onChange={() => onPullUpBarChange(!pullUpBar)}
                />
              </div>
            )}
            {takesSmallPlates(equipment) && (
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 basis-40">
                  <p className="text-sm text-foreground break-words">
                    Small plates
                  </p>
                  <p className="text-xs text-muted-foreground break-words">
                    {smallPlatesHint(liftUnit)}
                  </p>
                </div>
                <Toggle
                  checked={smallPlates}
                  label="Small plates"
                  onChange={() => onSmallPlatesChange(!smallPlates)}
                />
              </div>
            )}
            {/* What a no-equipment plan can't train, under its bar switch,
                once, where the setup is chosen. */}
            {pullNote && (
              <p className="text-sm text-muted-foreground">{pullNote}</p>
            )}
          </div>
        )}
      <div className="space-y-3">
        <h2 className="text-base font-semibold">Lifting experience</h2>
        {EXPERIENCE.map((option) => (
          <OptionCard
            key={option.id}
            selected={experienceConfirmed && experience === option.id}
            onSelect={() => onExperienceChange(option.id)}
            icon={<ChoiceArt art={{ kind: "level", level: option.level }} />}
            label={option.label}
            desc={option.desc}
          />
        ))}
      </div>
      {equipmentConfirmed &&
        experienceConfirmed &&
        asksPullUps(equipment, pullUpBar, experience) && (
          <PullUpsQuestion value={pullUps} onChange={onPullUpsChange} />
        )}
    </>
  );
}
