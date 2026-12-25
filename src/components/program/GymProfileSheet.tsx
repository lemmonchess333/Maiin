import { useMemo, useState } from "react";
import {
  ArrowRight,
  Check,
  Dumbbell,
  Plus,
  Settings,
  Trash2,
} from "lucide-react";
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
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 space-y-5">
        {/* Saved + built-in gym profiles */}
        <section aria-label="Gym profiles" className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <SectionLabel>Where are you training?</SectionLabel>
            {!addingCustom && (
              <Button
                variant="ghost"
                size="md"
                className="min-h-11 text-xs"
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
                  <Button
                    key={value}
                    variant="outline"
                    size="md"
                    aria-pressed={newEquipment === value}
                    onClick={() => {
                      setNewEquipment(value);
                      if (value === "no_equipment") setNewBarbell(false);
                    }}
                    className={cn(
                      "min-h-11 rounded-full px-3 text-xs",
                      newEquipment === value
                        ? "border-transparent bg-segment-selected font-semibold text-segment-selected-foreground"
                        : "text-muted-foreground"
                    )}
                  >
                    {label}
                  </Button>
                ))}
              </div>
              {newEquipment !== "full_gym" && (
                <div className="flex flex-wrap gap-2">
                  {(newEquipment === "home_gym" ||
                    newEquipment === "minimal") && (
                    <Button
                      variant="outline"
                      size="md"
                      aria-pressed={newBarbell}
                      onClick={() => setNewBarbell((v) => !v)}
                      className={cn(
                        "min-h-11 rounded-full px-3 text-xs",
                        newBarbell &&
                          "border-primary bg-primary/10 text-foreground"
                      )}
                    >
                      {newBarbell ? "Barbell & rack ✓" : "+ Barbell & rack"}
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="md"
                    aria-pressed={newPullUpBar}
                    onClick={() => setNewPullUpBar((v) => !v)}
                    className={cn(
                      "min-h-11 rounded-full px-3 text-xs",
                      newPullUpBar &&
                        "border-primary bg-primary/10 text-foreground"
                    )}
                  >
                    {newPullUpBar ? "Pull-up bar ✓" : "+ Pull-up bar"}
                  </Button>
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
              return (
                <div key={profile.id} className="flex items-center gap-1">
                  <Button
                    variant="outline"
                    fullWidth
                    aria-pressed={active}
                    onClick={() => {
                      haptic("light");
                      setSelectedId(profile.id);
                    }}
                    className={cn(
                      "h-auto justify-between rounded-xl px-3 py-3 text-left font-normal",
                      active
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-border/60 bg-background text-foreground"
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <Dumbbell
                        aria-hidden="true"
                        className={cn(
                          "size-4 shrink-0",
                          active ? "text-lifting" : "text-muted-foreground"
                        )}
                      />
                      <span className="min-w-0 space-y-1">
                        <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                          <span className="truncate">{profile.name}</span>
                          {isDefault && (
                            <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-micro font-medium text-muted-foreground">
                              Default
                            </span>
                          )}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {profile.summary}
                        </span>
                      </span>
                    </span>
                    {active && (
                      <Check
                        aria-hidden="true"
                        className="size-4 shrink-0 text-lifting"
                      />
                    )}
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
                    <span className="truncate text-muted-foreground">
                      {swap.fromName}
                    </span>
                    <ArrowRight
                      aria-hidden="true"
                      className="size-3 shrink-0 text-muted-foreground"
                    />
                    <span className="truncate font-semibold">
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
