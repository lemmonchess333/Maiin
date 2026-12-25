import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { useRef, useState } from "react";
import { haptic } from "@/lib/haptic";
import { track as trackSettingsEvent } from "@/lib/settingsAnalytics";
import { Users, MapPin, Trash2, Plus, Shield } from "lucide-react";
import { Toggle } from "@/components/ui/Toggle";
import Select from "@/components/ui/Select";
import { toast } from "@/lib/toast";
import { deleteField, doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { setDocGuarded } from "@/lib/firestoreWrite";
import { getBlockedUsers, unblockUser } from "@/lib/socialApi";
import { useBlockedUsers } from "@/hooks/useBlockedUsers";
import AccordionSection from "@/components/AccordionSection";
import ShareDefaultsRow from "@/components/settings/ShareDefaultsRow";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { AI_SWITCH_DESCRIPTION } from "@/lib/aiConsent";
import type { UserProfile, UpdateProfileResult } from "@/lib/auth";
import type { ShareDefaults } from "@/lib/shareDefaults";
import type { PrivacyZone } from "@/lib/privacyZones";
import type { User } from "firebase/auth";

interface PrivacySectionProps {
  user: User | null;
  /** Subset of the profile fields read by this section. Required for
   *  the aiAnalysisEnabled switch, which shows on only for `true`. */
  profile: Pick<
    UserProfile,
    | "aiAnalysisEnabled"
    | "approveFollowers"
    | "hideSharedRouteEnds"
    | "showStreakOnProfile"
    | "shareDefaults"
  > | null;
  updateProfile: (
    data: Partial<UserProfile>,
    opts?: { allowProtected?: boolean }
  ) => Promise<UpdateProfileResult>;
  /** Saves the Sharing row's answers on the account (AuthProvider). */
  updateShareDefaults: (answers: ShareDefaults) => Promise<UpdateProfileResult>;
  privacyZones: PrivacyZone[];
  addZone: (zone: Omit<PrivacyZone, "id">) => Promise<void>;
  removeZone: (id: string) => Promise<void>;
  newZoneName: string;
  setNewZoneName: (v: string) => void;
  newZoneRadius: number;
  setNewZoneRadius: (v: number) => void;
  inline?: boolean;
}

export default function PrivacySection({
  user,
  profile,
  updateProfile,
  updateShareDefaults,
  privacyZones,
  addZone,
  removeZone,
  newZoneName,
  setNewZoneName,
  newZoneRadius,
  setNewZoneRadius,
  inline = false,
}: PrivacySectionProps) {
  const [pendingZoneRemoval, setPendingZoneRemoval] =
    useState<PrivacyZone | null>(null);
  const [addingZone, setAddingZone] = useState(false);
  const { removeBlocked } = useBlockedUsers();
  const [blockedUsersList, setBlockedUsersList] = useState<
    { uid: string; displayName: string | null }[]
  >([]);
  const [blockedUsersLoading, setBlockedUsersLoading] = useState(false);
  const [blockedUsersLoaded, setBlockedUsersLoaded] = useState(false);
  const [unblockingIds, setUnblockingIds] = useState<Set<string>>(
    () => new Set()
  );
  const unblockingRef = useRef<Set<string>>(new Set());

  return (
    <>
      <AccordionSection
        inline={inline}
        icon={<Users className="size-5 text-primary" />}
        title="Social & privacy"
        subtitle="Visibility, auto-post, GPS zones"
      >
        {/* Who sees a finished session is this row and nothing else: the
            finish screen reads it (SessionShareRow). Do not add a second
            control for it. Three that wrote profile fields nothing read
            (two auto-post toggles and a "Default visibility" select) each
            saved a value, changed nothing, and contradicted this row. */}
        <ShareDefaultsRow
          uid={user?.uid ?? null}
          shareDefaults={profile?.shareDefaults}
          updateShareDefaults={updateShareDefaults}
        />

        {/* Approve followers (Polish2 call 4). On unless turned off: an
            absent field is the default, as the rules read it. A follow
            opens followers-only posts, the default share, so it waits for
            a yes. Turning it off does not answer requests already waiting;
            they stay under People until answered. */}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 p-3 rounded-lg bg-muted chip-edge">
          <div className="min-w-[min(100%,8em)] flex-1">
            <p className="text-sm font-medium text-foreground">
              Approve followers
            </p>
            <p className="text-xs text-muted-foreground">
              You choose who follows you. Off, anyone can.
            </p>
          </div>
          <Toggle
            checked={profile?.approveFollowers !== false}
            label="Toggle approving followers"
            onChange={async () => {
              haptic("light");
              const next = profile?.approveFollowers === false;
              trackSettingsEvent("settings_toggle_changed", {
                toggle: "approve_followers",
                value: next,
              });
              await updateProfile({ approveFollowers: next });
            }}
          />
        </div>

        {/* Lock S5: Streak on public profile is opt-in (off by default).
            Turning it off immediately clears the mirrored streak fields from
            users/{uid}/public/profile. */}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 p-3 rounded-lg bg-muted chip-edge">
          <div className="min-w-[min(100%,8em)] flex-1">
            <p className="text-sm font-medium text-foreground">
              Show streak on public profile
            </p>
            <p className="text-xs text-muted-foreground">
              Off by default. When on, people who view your profile can see your
              active streak. It doesn’t show that you’ve been ill or hurt, so it
              can differ from the one you see.
            </p>
          </div>
          <Toggle
            checked={profile?.showStreakOnProfile === true}
            label="Toggle showing streak on public profile"
            onChange={async () => {
              haptic("light");
              const next = profile?.showStreakOnProfile !== true;
              trackSettingsEvent("settings_toggle_changed", {
                toggle: "show_streak_on_profile",
                value: next,
              });
              const res = await updateProfile({ showStreakOnProfile: next });
              if (res.ok && !next && user?.uid) {
                void setDocGuarded(
                  doc(db, "users", user.uid, "public", "profile"),
                  {
                    uid: user.uid,
                    currentStreak: deleteField(),
                    longestStreak: deleteField(),
                    lastActiveDate: deleteField(),
                  },
                  { merge: true }
                ).catch(() => {});
              }
            }}
          />
        </div>

        {/* AI food analysis — permission before food goes to Google (App
            Review 5.1.2(i); the rule is in src/lib/aiConsent.ts). On only
            once the person has said yes: undefined means not asked yet,
            and the first scan or Pro typed meal asks (AiConsentSheet).
            Turning it on here IS that yes, which is why the line under it
            says what is sent and to whom. Off writes false: nothing more
            is sent, and the server refuses it as well. */}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 p-3 rounded-lg bg-muted chip-edge">
          <div className="min-w-[min(100%,8em)] flex-1">
            <p className="text-sm font-medium text-foreground">
              AI food analysis
            </p>
            <p className="text-xs text-muted-foreground">
              {AI_SWITCH_DESCRIPTION}
            </p>
          </div>
          <Toggle
            checked={profile?.aiAnalysisEnabled === true}
            label="Toggle AI food analysis"
            onChange={async () => {
              haptic("light");
              const next = profile?.aiAnalysisEnabled !== true;
              trackSettingsEvent("settings_toggle_changed", {
                toggle: "ai_analysis_enabled",
                value: next,
              });
              await updateProfile({ aiAnalysisEnabled: next });
            }}
          />
        </div>

        {/* Shared-route end clipping — default-on home-location protection,
            independent of (and composed with) explicit Privacy zones below. */}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 p-3 rounded-lg bg-muted chip-edge">
          <div className="min-w-[min(100%,8em)] flex-1">
            <p className="text-sm font-medium text-foreground">
              Hide route start &amp; end on shared runs
            </p>
            <p className="text-xs text-muted-foreground">
              Followers and exported GPX/TCX files don’t include the first and
              last 200 m. Your own map keeps the whole route.
            </p>
          </div>
          <Toggle
            checked={profile?.hideSharedRouteEnds !== false}
            label="Toggle hiding route ends on shared runs"
            onChange={async () => {
              haptic("light");
              const currentlyOn = profile?.hideSharedRouteEnds !== false;
              const next = !currentlyOn;
              trackSettingsEvent("settings_toggle_changed", {
                toggle: "hide_shared_route_ends",
                value: next,
              });
              await updateProfile({ hideSharedRouteEnds: next });
            }}
          />
        </div>

        {/* Privacy zones */}
        <div className="p-4 rounded-lg bg-muted space-y-3 chip-edge">
          <div className="flex items-center gap-2">
            <MapPin className="size-4 text-primary" />
            <div>
              <p className="text-sm font-medium text-foreground">
                Privacy zones
              </p>
              <p className="text-xs text-muted-foreground">
                Hide where a route starts and ends near saved locations
              </p>
            </div>
          </div>

          {privacyZones.map((z) => (
            <div
              key={z.id}
              className="flex items-center justify-between p-3 rounded-xl bg-card chip-edge"
            >
              <div>
                <p className="text-xs font-medium text-foreground">{z.name}</p>
                <p className="text-xs text-muted-foreground">
                  {z.radiusMeters} m radius
                </p>
              </div>
              <IconButton
                aria-label={`Remove privacy zone ${z.name}`}
                variant="destructive-tinted"
                icon={<Trash2 />}
                onClick={() => {
                  haptic("light");
                  setPendingZoneRemoval(z);
                }}
              />
            </div>
          ))}

          {/* The radius goes under the name once the name field would be
             narrower than 8em (double text): a text field's natural width
             alone had pushed the radius off the screen at larger text. */}
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              aria-label="Privacy zone name"
              value={newZoneName}
              onChange={(e) => setNewZoneName(e.target.value)}
              placeholder="Zone name (e.g. Home)"
              className="ds-input min-w-[min(100%,8em)] flex-1 text-sm"
            />
            <Select
              aria-label="Privacy zone radius"
              value={newZoneRadius}
              onChange={(e) => setNewZoneRadius(Number(e.target.value))}
              className="w-auto max-w-full"
            >
              <option value={200}>200 m</option>
              <option value={500}>500 m</option>
              <option value={750}>750 m</option>
              <option value={1000}>1 km</option>
            </Select>
          </div>
          <Button
            variant="primary"
            fullWidth
            loading={addingZone}
            leftIcon={<Plus className="size-3.5" />}
            onClick={async () => {
              if (addingZone) return;
              if (!newZoneName.trim()) {
                toast.error("Enter a zone name");
                return;
              }
              setAddingZone(true);
              try {
                let pos: GeolocationPosition;
                try {
                  if (!navigator.geolocation) {
                    throw new Error("Geolocation unavailable");
                  }
                  pos = await new Promise<GeolocationPosition>(
                    (resolve, reject) =>
                      navigator.geolocation.getCurrentPosition(
                        resolve,
                        reject,
                        {
                          enableHighAccuracy: true,
                          timeout: 10000,
                        }
                      )
                  );
                } catch {
                  toast.error("Couldn’t get your location");
                  return;
                }
                try {
                  await addZone({
                    name: newZoneName.trim(),
                    lat: pos.coords.latitude,
                    lon: pos.coords.longitude,
                    radiusMeters: newZoneRadius,
                  });
                  setNewZoneName("");
                  toast.success("Privacy zone added");
                } catch {
                  toast.error("Couldn’t save privacy zone. Try again.");
                }
              } finally {
                setAddingZone(false);
              }
            }}
          >
            Add current location
          </Button>
        </div>

        {/* Blocked users (#25) */}
        <div className="p-4 rounded-lg bg-muted space-y-3 chip-edge">
          {/* "Show" drops under the heading, at the right, rather than
              past the card at double text on a 320px phone. */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="flex min-w-[min(100%,8em)] flex-1 items-center gap-2">
              <Shield className="size-4 shrink-0 text-primary" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">
                  Blocked users
                </p>
                <p className="text-xs text-muted-foreground">
                  Manage users you’ve blocked
                </p>
              </div>
            </div>
            {!blockedUsersLoaded && (
              <Button
                variant="outline"
                size="md"
                className="ml-auto"
                loading={blockedUsersLoading}
                onClick={async () => {
                  if (!user) return;
                  setBlockedUsersLoading(true);
                  try {
                    const ids = await getBlockedUsers(user.uid);
                    // PR G (audit P1 #12): read the public profile mirror
                    // rather than the private user doc. R1A account-
                    // deletion work plans a future write-freeze on
                    // private user docs; this site would silently break.
                    // The public mirror is the supported read surface
                    // for cross-user displays anyway.
                    /* One name that can't be read leaves that row
                       nameless rather than failing the list: the rules
                       refuse the profile of someone who blocked you
                       back, and the row still needs its Unblock. */
                    const users = await Promise.all(
                      ids.map(async (uid) => {
                        const snap = await getDoc(
                          doc(db, "users", uid, "public", "profile")
                        ).catch(() => null);
                        return {
                          uid,
                          displayName: !snap
                            ? null
                            : snap.exists()
                              ? snap.data().displayName || "User"
                              : "Deleted user",
                        };
                      })
                    );
                    setBlockedUsersList(users);
                    setBlockedUsersLoaded(true);
                  } catch {
                    toast.error("Couldn’t load your blocked users. Try again.");
                  } finally {
                    setBlockedUsersLoading(false);
                  }
                }}
              >
                Show
              </Button>
            )}
          </div>
          {blockedUsersLoaded &&
            (blockedUsersList.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-2">
                You haven’t blocked anyone
              </p>
            ) : (
              <div className="space-y-2">
                {blockedUsersList.map((bu) => (
                  <div
                    key={bu.uid}
                    className="flex items-center justify-between p-3 rounded-xl bg-card chip-edge"
                  >
                    <span className="text-xs font-medium text-foreground">
                      {bu.displayName ?? "Name unavailable"}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      loading={unblockingIds.has(bu.uid)}
                      disabled={unblockingIds.has(bu.uid)}
                      onClick={async () => {
                        if (!user || unblockingRef.current.has(bu.uid)) return;
                        unblockingRef.current.add(bu.uid);
                        haptic("light");
                        setUnblockingIds((prev) => new Set(prev).add(bu.uid));
                        try {
                          await unblockUser(user.uid, bu.uid);
                          /* The shared blocked Set too, not just this list.
                             `useBlockedUsers` exists so every consumer sees
                             one set — Social's feed filter reads it — and a
                             Firestore write alone leaves that set stale, so
                             the unblocked account's posts stayed hidden
                             until a reload. The block direction already
                             pairs its write with `addBlocked`; this is the
                             same pairing on the way back. */
                          removeBlocked(bu.uid);
                          setBlockedUsersList((prev) =>
                            prev.filter((u) => u.uid !== bu.uid)
                          );
                          toast.success(
                            bu.displayName
                              ? `Unblocked ${bu.displayName}`
                              : "Unblocked"
                          );
                        } catch {
                          toast.error("Couldn’t unblock. Try again.");
                        } finally {
                          unblockingRef.current.delete(bu.uid);
                          setUnblockingIds((prev) => {
                            const next = new Set(prev);
                            next.delete(bu.uid);
                            return next;
                          });
                        }
                      }}
                      className="hover:bg-destructive/10 hover:text-destructive-strong"
                    >
                      Unblock
                    </Button>
                  </div>
                ))}
              </div>
            ))}
        </div>
      </AccordionSection>

      <ConfirmDialog
        open={pendingZoneRemoval !== null}
        title="Remove privacy zone?"
        description={
          pendingZoneRemoval
            ? `${pendingZoneRemoval.name} will stop hiding route starts and ends near this location.`
            : undefined
        }
        confirmLabel="Remove zone"
        destructive
        onConfirm={async () => {
          const zone = pendingZoneRemoval;
          if (!zone) return;
          // Close before the await so a double-tap can't submit twice; a
          // failed write leaves the zone visible with retry feedback.
          setPendingZoneRemoval(null);
          try {
            await removeZone(zone.id);
            toast.success("Privacy zone removed");
          } catch {
            toast.error("Couldn’t remove the privacy zone. Try again.");
          }
        }}
        onCancel={() => setPendingZoneRemoval(null)}
      />
    </>
  );
}
