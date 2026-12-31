import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Suspense, useId, useRef, useState } from "react";
import { AnimatePresence } from "framer-motion";
import { haptic } from "@/lib/haptic";
import { track as trackSettingsEvent } from "@/lib/settingsAnalytics";
import { Users, Trash2, Plus, Shield } from "lucide-react";
import { Toggle } from "@/components/ui/Toggle";
import InlineNumerals from "@/components/ui/InlineNumerals";
import SectionHeading from "@/components/ui/SectionHeading";
import { toast } from "@/lib/toast";
import { deleteField, doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { setDocGuarded } from "@/lib/firestoreWrite";
import { getBlockedUsers, unblockUser } from "@/lib/socialApi";
import { useBlockedUsers } from "@/hooks/useBlockedUsers";
import AccordionSection from "@/components/AccordionSection";
import ShareDefaultsRow from "@/components/settings/ShareDefaultsRow";
import { SettingsGroup, SettingsRow } from "@/components/settings/SettingsList";
import ZoneThumb from "@/components/settings/ZoneThumb";
import { BASEMAP_CREDIT } from "@/lib/basemapCreditText";
import { lazyRetry } from "@/lib/lazyRetry";
import { DEFAULT_CLIP_METERS } from "@/lib/shareCard/polyline";
import { zoneSizeLabel } from "@/lib/zonePreview";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { AI_SWITCH_DESCRIPTION } from "@/lib/aiConsent";
import type { UserProfile, UpdateProfileResult } from "@/lib/auth";
import type { ShareDefaults } from "@/lib/shareDefaults";
import type { PrivacyZone } from "@/lib/privacyZones";
import type { User } from "firebase/auth";

/** Placing a zone needs a map, which almost no visit here does. */
const ZoneEditor = lazyRetry(() => import("@/components/settings/ZoneEditor"));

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
    opts?: { allowProtected?: boolean; atOnce?: boolean }
  ) => Promise<UpdateProfileResult>;
  /** Saves the Sharing row's answers on the account (AuthProvider). */
  updateShareDefaults: (answers: ShareDefaults) => Promise<UpdateProfileResult>;
  privacyZones: PrivacyZone[];
  addZone: (zone: Omit<PrivacyZone, "id">) => Promise<void>;
  removeZone: (id: string) => Promise<void>;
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
  inline = false,
}: PrivacySectionProps) {
  const [pendingZoneRemoval, setPendingZoneRemoval] =
    useState<PrivacyZone | null>(null);
  const [addingZone, setAddingZone] = useState(false);
  const zonesId = useId();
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

        <SettingsGroup title="Your profile">
          {/* Approve followers (Polish2 call 4). On unless turned off: an
            absent field is the default, as the rules read it. A follow
            opens followers-only posts, the default share, so it waits for
            a yes. Turning it off does not answer requests already waiting;
            they stay under People until answered. */}
          <SettingsRow
            label="Approve followers"
            description="You choose who follows you. Off, anyone can."
            trailing={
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
                  await updateProfile(
                    { approveFollowers: next },
                    { atOnce: true }
                  );
                }}
              />
            }
          />

          {/* Lock S5: Streak on public profile is opt-in (off by default).
            Turning it off immediately clears the mirrored streak fields from
            users/{uid}/public/profile. */}
          <SettingsRow
            label="Show streak on public profile"
            description="Off by default. When on, people who view your profile can see your active streak. It doesn’t show that you’ve been ill or hurt, so it can differ from the one you see."
            trailing={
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
                  const res = await updateProfile(
                    { showStreakOnProfile: next },
                    { atOnce: true }
                  );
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
            }
          />
        </SettingsGroup>

        <SettingsGroup title="Routes">
          {/* Shared-route end clipping — default-on home-location protection,
            independent of (and composed with) explicit Privacy zones below. */}
          <SettingsRow
            label={
              <InlineNumerals>{`Hide the first and last ${DEFAULT_CLIP_METERS} m`}</InlineNumerals>
            }
            // What `clipRouteEnds` does: a short run loses a tenth at each end.
            description="On runs you share and files you export, or a tenth at each end of a run under 2 km. Your own map keeps them."
            trailing={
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
                  await updateProfile(
                    { hideSharedRouteEnds: next },
                    { atOnce: true }
                  );
                }}
              />
            }
          />
        </SettingsGroup>

        <section aria-labelledby={zonesId} className="space-y-3">
          <div>
            <SectionHeading id={zonesId} size="compact">
              Privacy zones
            </SectionHeading>
            <p className="mt-1 text-sm text-muted-foreground">
              Places removed from every run, before it’s saved.
            </p>
          </div>
          {privacyZones.length > 0 && (
            <SettingsGroup
              footer={
                /* The thumbnails are too small to carry the map's credit. */
                BASEMAP_CREDIT
              }
            >
              {privacyZones.map((z) => (
                <SettingsRow
                  key={z.id}
                  lead={<ZoneThumb zone={z} />}
                  label={z.name}
                  description={
                    <InlineNumerals>{`Everything within ${zoneSizeLabel(z.radiusMeters)}`}</InlineNumerals>
                  }
                  trailing={
                    <IconButton
                      aria-label={`Remove privacy zone ${z.name}`}
                      variant="ghost"
                      icon={<Trash2 />}
                      className="text-muted-foreground"
                      onClick={() => {
                        haptic("light");
                        setPendingZoneRemoval(z);
                      }}
                    />
                  }
                />
              ))}
            </SettingsGroup>
          )}
          <Button
            variant="secondary"
            fullWidth
            leftIcon={<Plus className="size-[19px]" aria-hidden />}
            onClick={() => {
              haptic("light");
              setAddingZone(true);
            }}
          >
            Add a zone
          </Button>
        </section>

        <SettingsGroup title="People">
          {/* Blocked users (#25) */}
          <SettingsRow
            icon={Shield}
            label="Blocked users"
            description={
              blockedUsersLoaded && blockedUsersList.length === 0
                ? "You haven’t blocked anyone"
                : "Manage users you’ve blocked"
            }
            trailing={
              blockedUsersLoaded ? undefined : (
                <Button
                  variant="secondary"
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
                      toast.error(
                        "Couldn’t load your blocked users. Try again."
                      );
                    } finally {
                      setBlockedUsersLoading(false);
                    }
                  }}
                >
                  Show
                </Button>
              )
            }
          />
          {blockedUsersList.map((bu) => (
            <SettingsRow
              key={bu.uid}
              label={bu.displayName ?? "Name unavailable"}
              trailing={
                <Button
                  type="button"
                  variant="secondary"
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
              }
            />
          ))}
        </SettingsGroup>

        <SettingsGroup title="Food">
          {/* AI food analysis — permission before food goes to Google (App
            Review 5.1.2(i); the rule is in src/lib/aiConsent.ts). On only
            once the person has said yes: undefined means not asked yet,
            and the first scan or Pro typed meal asks (AiConsentSheet).
            Turning it on here IS that yes, which is why the line under it
            says what is sent and to whom. Off writes false: nothing more
            is sent, and the server refuses it as well. */}
          <SettingsRow
            label="AI food analysis"
            description={AI_SWITCH_DESCRIPTION}
            trailing={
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
                  await updateProfile(
                    { aiAnalysisEnabled: next },
                    { atOnce: true }
                  );
                }}
              />
            }
          />
        </SettingsGroup>
      </AccordionSection>

      <AnimatePresence>
        {addingZone && (
          <Suspense fallback={null}>
            <ZoneEditor
              uid={user?.uid}
              zones={privacyZones}
              addZone={addZone}
              onClose={() => setAddingZone(false)}
            />
          </Suspense>
        )}
      </AnimatePresence>

      <ConfirmDialog
        open={pendingZoneRemoval !== null}
        title="Remove privacy zone?"
        description={
          pendingZoneRemoval
            ? `Runs you save from now on keep the part inside ${pendingZoneRemoval.name}. What it took out of runs already saved doesn’t come back.`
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
