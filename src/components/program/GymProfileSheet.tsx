import { useMemo, useState } from "react";
import {
  ArrowRight,
  Building2,
  Check,
  House,
  Plus,
  Settings,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import {
  KettlebellIcon,
  LiftIcon,
  RackIcon,
  SuitcaseIcon,
  type TroposIcon,
} from "@/components/icons/TroposIcons";
import { optionTile } from "@/components/ui/buttonClasses";
import { OptionMark } from "@/components/ui/OptionMark";
import { FilterChip } from "@/components/ui/FilterChip";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import SectionLabel from "@/components/ui/SectionLabel";
import { haptic } from "@/lib/haptic";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import type {
  Equipment,
  Experience,
  PrimaryGoal,
  WorkoutDay,
} from "@/features/program/programTypes";
import type { StartingLoadContext } from "@/features/program/startingLoads";
import type { LiftUnit } from "@/lib/liftLoad";
import type { PullUps } from "@/features/program/programLabels";
import {
  adaptWorkoutDayForGymProfile,
  addCustomGymProfile,
  getAllGymProfiles,
  matchingGymProfileId,
  removeCustomGymProfile,
  type GymProfile,
} from "@/lib/gymProfiles";

export interface GymProfileSheetProps {
  open: boolean;
  onClose: () => void;
  uid: string | null | undefined;
  day: WorkoutDay | null;
  defaultEquipment?: Equipment;
  defaultBarbellAtHome?: boolean;
  defaultPullUpBar?: boolean;
  injuries?: readonly string[];
  experience?: Experience;
  primaryGoal?: PrimaryGoal;
  loadContext?: StartingLoadContext;
  loadUnit?: LiftUnit;
  smallPlates?: boolean;
  /** How many pull-ups they can do (H5). */
  pullUps?: PullUps;
  /** Starts today's workout with the adapted clone without modifying the main plan. */
  onStartWithProfile: (adaptedDay: WorkoutDay, profile: GymProfile) => void;
  /** Navigates to Settings → Lift plan to update the permanent default gym. */
  onOpenSettings?: () => void;
}

const EQUIPMENT_TIERS: ReadonlyArray<{ value: Equipment; label: string }> = [
  { value: "full_gym", label: "Full gym" },
  { value: "home_gym", label: "Home gym" },
  { value: "minimal", label: "Dumbbells" },
  { value: "no_equipment", label: "Bodyweight" },
];

/** What tells one gym from another at a glance: the place, or the kit. Five
 *  rows all led with a dumbbell. */
const PLACE_ICON: Record<string, LucideIcon | TroposIcon> = {
  "commercial-gym": Building2,
  "home-gym": House,
  "home-barbell": RackIcon,
  "hotel-dumbbells": LiftIcon,
  "travel-bodyweight": SuitcaseIcon,
};
/** A gym the person saved is drawn by the most it has. */
const KIT_ICON: Record<Equipment, LucideIcon | TroposIcon> = {
  full_gym: Building2,
  home_gym: KettlebellIcon,
  minimal: LiftIcon,
  no_equipment: SuitcaseIcon,
};
const gymIcon = (profile: GymProfile) =>
  PLACE_ICON[profile.id] ??
  (profile.barbellAtHome ? RackIcon : KIT_ICON[profile.equipment]);

export default function GymProfileSheet({
  open,
  onClose,
  uid,
  day,
  defaultEquipment = "full_gym",
  defaultBarbellAtHome = false,
  defaultPullUpBar = true,
  injuries = [],
  experience,
  primaryGoal,
  loadContext,
  loadUnit,
  smallPlates = false,
  pullUps,
  onStartWithProfile,
  onOpenSettings,
}: GymProfileSheetProps) {
  const [profiles, setProfiles] = useState<GymProfile[]>(() =>
    getAllGymProfiles(uid)
  );
  const [profileScope, setProfileScope] = useState(uid);
  if (profileScope !== uid) {
    setProfileScope(uid);
    setProfiles(getAllGymProfiles(uid));
  }

  const defaultProfileId = useMemo(
    () =>
      matchingGymProfileId(
        profiles,
        defaultEquipment,
        defaultBarbellAtHome,
        defaultPullUpBar
      ),
    [profiles, defaultEquipment, defaultBarbellAtHome, defaultPullUpBar]
  );

  const [selectedId, setSelectedId] = useState<string>(
    () => defaultProfileId ?? profiles[0]?.id ?? "commercial-gym"
  );
  const [addingCustom, setAddingCustom] = useState(false);
  const [newName, setNewName] = useState("");
  const [newEquipment, setNewEquipment] = useState<Equipment>("home_gym");
  const [newBarbell, setNewBarbell] = useState(false);
  const [newPullUpBar, setNewPullUpBar] = useState(true);

  const selectedProfile =
    profiles.find((p) => p.id === selectedId) ?? profiles[0];

  const adaptation = useMemo(() => {
    if (!day || !selectedProfile) return null;
    return adaptWorkoutDayForGymProfile(
      day,
      selectedProfile,
      injuries,
      experience,
      {
        primaryGoal,
        loadContext,
        loadUnit,
        smallPlates,
        pullUps,
      }
    );
  }, [
    day,
    selectedProfile,
    injuries,
    experience,
    primaryGoal,
    loadContext,
    loadUnit,
    smallPlates,
    pullUps,
  ]);

  const handleSaveCustom = () => {
    const clean = newName.trim();
    if (!clean) return;
    haptic("light");
    const prevCustomCount = profiles.filter((p) => !p.builtIn).length;
    const updatedCustom = addCustomGymProfile(uid, {
      name: clean,
      equipment: newEquipment,
      barbellAtHome: newEquipment === "no_equipment" ? false : newBarbell,
      pullUpBar: newPullUpBar,
    });
    if (updatedCustom.length <= prevCustomCount) {
      toast.error("You can save up to 12 custom gyms. Remove one first.");
      return;
    }
    const all = getAllGymProfiles(uid);
    setProfiles(all);
    if (updatedCustom[0]) {
      setSelectedId(updatedCustom[0].id);
    }
    setNewName("");
    setAddingCustom(false);
    toast.success(`Saved ${clean}`, { id: "gym-profile-saved" });
  };

  const handleRemoveCustom = (profile: GymProfile) => {
    haptic("light");
    removeCustomGymProfile(uid, profile.id);
    const all = getAllGymProfiles(uid);
    setProfiles(all);
    if (selectedId === profile.id) {
      setSelectedId(defaultProfileId ?? all[0]?.id ?? "commercial-gym");
    }
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="Switch gym for today"
      description="Adapt today’s workout to the kit around you without changing your main plan."
      maxHeight="max-h-[90dvh]"
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-[16px] py-4 space-y-5">
        {/* Saved + built-in gym profiles */}
        <section aria-label="Gym profiles" className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <SectionLabel>Where are you training?</SectionLabel>
            {!addingCustom && (
              <Button
                variant="ghost"
                size="md"
                className="min-h-11 shrink-0 whitespace-nowrap text-xs"
                onClick={() => {
                  haptic("light");
                  setAddingCustom(true);
                }}
              >
                <Plus className="size-3.5" aria-hidden="true" />
                Save gym
              </Button>
            )}
          </div>

          {addingCustom && (
            <div className="rounded-xl bg-muted/50 p-3 space-y-3">
              <div className="space-y-2">
                <label
                  htmlFor="custom-gym-name"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Gym name
                </label>
                <input
                  id="custom-gym-name"
                  type="text"
                  value={newName}
                  placeholder="e.g. Office gym or Parents’ garage"
                  maxLength={40}
                  onChange={(e) => setNewName(e.target.value)}
                  className="ds-input px-3 py-2.5 text-base"
                />
              </div>
              <div
                role="group"
                aria-label="Gym equipment level"
                className="flex flex-wrap gap-2"
              >
                {EQUIPMENT_TIERS.map(({ value, label }) => (
                  <FilterChip
                    key={value}
                    picked={newEquipment === value}
                    onClick={() => {
                      setNewEquipment(value);
                      if (value === "no_equipment") setNewBarbell(false);
                    }}
                  >
                    {label}
                  </FilterChip>
                ))}
              </div>
              {newEquipment !== "full_gym" && (
                <div className="flex flex-wrap gap-2">
                  {(newEquipment === "home_gym" ||
                    newEquipment === "minimal") && (
                    <FilterChip
                      picked={newBarbell}
                      onClick={() => setNewBarbell((v) => !v)}
                    >
                      {newBarbell ? (
                        <Check className="size-4" aria-hidden="true" />
                      ) : (
                        <Plus className="size-4" aria-hidden="true" />
                      )}
                      Barbell & rack
                    </FilterChip>
                  )}
                  <FilterChip
                    picked={newPullUpBar}
                    onClick={() => setNewPullUpBar((v) => !v)}
                  >
                    {newPullUpBar ? (
                      <Check className="size-4" aria-hidden="true" />
                    ) : (
                      <Plus className="size-4" aria-hidden="true" />
                    )}
                    Pull-up bar
                  </FilterChip>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="ghost"
                  fullWidth
                  onClick={() => {
                    setAddingCustom(false);
                    setNewName("");
                  }}
                >
                  Cancel
                </Button>
                <Button
                  variant="secondary"
                  fullWidth
                  disabled={!newName.trim()}
                  onClick={handleSaveCustom}
                >
                  Save profile
                </Button>
              </div>
            </div>
          )}

          <div className="space-y-2">
            {profiles.map((profile) => {
              const active = selectedProfile?.id === profile.id;
              const isDefault = profile.id === defaultProfileId;
              const Icon = gymIcon(profile);
              return (
                <div key={profile.id} className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    fullWidth
                    aria-pressed={active}
                    onClick={() => {
                      haptic("light");
                      setSelectedId(profile.id);
                    }}
                    className={cn(
                      "h-auto justify-between gap-3 whitespace-normal rounded-xl px-3 py-3 text-left font-normal",
                      optionTile(active, "sheet"),
                      "text-foreground"
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <Icon
                        aria-hidden="true"
                        className="size-5 shrink-0 text-foreground"
                      />
                      <span className="min-w-0 space-y-1">
                        <span className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold text-foreground">
                          <span className="min-w-0 break-words">
                            {profile.name}
                          </span>
                          {isDefault && (
                            <span className="shrink-0 text-xs font-normal text-muted-foreground">
                              Default
                            </span>
                          )}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {profile.summary}
                        </span>
                      </span>
                    </span>
                    <OptionMark picked={active} />
                  </Button>
                  {!profile.builtIn && (
                    <IconButton
                      aria-label={`Remove ${profile.name}`}
                      icon={<Trash2 className="size-4" />}
                      onClick={() => handleRemoveCustom(profile)}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Live adaptation preview */}
        {adaptation && selectedProfile && (
          <section
            aria-label="Session adaptation preview"
            className="rounded-xl bg-muted/50 p-3 space-y-2"
          >
            <SectionLabel>
              {adaptation.changedCount > 0
                ? `${adaptation.changedCount} ${adaptation.changedCount === 1 ? "lift" : "lifts"} adapted for ${selectedProfile.name}`
                : `Ready for ${selectedProfile.name}`}
            </SectionLabel>
            {adaptation.swaps.length > 0 ? (
              <ul className="space-y-2 text-xs">
                {adaptation.swaps.map((swap, i) => (
                  <li
                    key={`${swap.fromName}-${i}`}
                    className="flex items-center gap-1.5 text-foreground"
                  >
                    <span className="min-w-0 text-balance text-muted-foreground">
                      {swap.fromName}
                    </span>
                    <ArrowRight
                      aria-hidden="true"
                      className="size-3 shrink-0 text-muted-foreground"
                    />
                    <span className="min-w-0 text-balance font-semibold">
                      {swap.toName}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted-foreground">
                Every lift in today’s session already fits this kit.
              </p>
            )}
          </section>
        )}

        <div className="space-y-2 pt-1">
          {adaptation && selectedProfile && (
            <Button
              variant="primary"
              fullWidth
              onClick={() => {
                haptic("light");
                onStartWithProfile(adaptation.adaptedDay, selectedProfile);
                onClose();
              }}
            >
              Start at {selectedProfile.name}
            </Button>
          )}
          {onOpenSettings && (
            <Button
              variant="ghost"
              fullWidth
              onClick={() => {
                haptic("light");
                onClose();
                onOpenSettings();
              }}
            >
              <Settings className="size-4" aria-hidden="true" />
              Change default gym in Settings
            </Button>
          )}
        </div>
      </div>
    </BottomSheet>
  );
}
