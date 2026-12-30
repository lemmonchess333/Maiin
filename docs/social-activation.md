# Social activation runbook

The Social tab is **solo-first**: it must look designed for a user with no
partners, no crew, and an empty feed — because that's the state 100% of
launch users start in. Network features stay **dormant** (kept in the
codebase, not deleted) and **activate** as density arrives.

All thresholds live in one place: [`src/lib/socialGates.ts`](../src/lib/socialGates.ts),
pinned by `src/lib/__tests__/socialGates.test.ts`. Tune them there — never
inline at a call site.

## What activates at which threshold

| Surface                                              | Dormant state (below threshold)            | Activates at                                                            | Gate function                                                                                                                                                                                          |
| ---------------------------------------------------- | ------------------------------------------ | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Solo-first layout**                                | — (this IS the dormant-network experience) | shown while user follows **0 accounts** (cold-start)                    | `followingCount === 0` in `Social.tsx` — `isSoloUser` was DELETED in #1778 (its partner-count predicate would have blanked the feed for most established users; see the tombstone in `socialGates.ts`) |
| **Following feed**                                   | hidden (not an empty list)                 | user follows **≥3 active accounts**                                     | `shouldShowFollowingFeed(activeFollowCount)`                                                                                                                                                           |
| ~~Crew surfaces~~                                    | —                                          | — crews were RETIRED in #1700; `shouldShowCrewSurface` no longer exists | — (row kept for the historical record)                                                                                                                                                                 |
| ~~vs-others leaderboard~~                            | —                                          | — the friends board was RETIRED on 12 November 2026 (Trim1 call 3(a))   | — `shouldShowLeaderboard` no longer exists (row kept for the historical record)                                                                                                                        |
| **Challenge percentile line** ("top 40% this month") | personal progress vs target only           | challenge has **≥50 participants**                                      | `shouldShowChallengePercentile(participantCount)`                                                                                                                                                      |

## Solo-first layout (the always-designed state)

For a solo user the Social feed renders a curated stack — never an empty
feed:

1. **PartnerStreak invite hero** — the S3 partner-streak entry.
2. **"This month on Tropos" global challenge card** — solo-viable (you
   compete against a target number, not friends); one-tap join; progress
   derives from existing logged sessions (no new logging).
3. **Share-your-training card** — entry into the S1 share flow with the
   user's latest session preloaded.
4. **Aspirational crew row** — the hexagon `EmptyState` primitive: "Crews
   unlock when your gym's here — invite them."

## Kept dormant, not deleted

These activate as density arrives — do not remove them:

- **Kudos / comments** — already wired; surface in the feed once there are
  activities to react to.
- **Progress photos** — on the profile; not gated by density.
- **Existing challenges code** — the global monthly challenge is built ON
  this system (`challenges` collection + `syncChallengeProgress`).
- **Crew internals** — member list, crew feed, crew leaderboard; gated by
  `shouldShowCrewSurface`.

## Design note

"Dormant" is a render decision, not a data decision: the underlying data
keeps flowing (follows recorded, challenge progress synced server-side) so a
surface lights up the instant its threshold is crossed, with no backfill.

## Community Spaces (Spc1, 2026-07-12)

The curated public layer — Tropos-created topic rooms (Runna's Spaces
pattern), shipped across PRs #1584/#1585/#1587/#1588. Taxonomy is
config (`src/features/spaces/spaceDefs.ts`, mirrored server-side in
`functions/lib/spaceIds.js` — parity-pinned); users join and post,
nobody creates public spaces.

Operator runbook:

- **A Tropos Team post is made in two steps:** write it in the app like
  any post, then in the Firebase console open `spaces/{id}/posts`, the
  post, and add the booleans `official` and `pinned`, both `true`. The app
  has no button for either, and the callable that publishes a post takes
  neither.
- **Seed each topic Space** with 2–3 Team posts (intro prompt, starter
  question, tips), the first of them pinned, and post weekly per room until
  organic density arrives — the Spc1c cold-start commitment. Launch list,
  console check 19, has the steps. Member counts
  stay hidden below `SPACE_MEMBER_COUNT_MIN_VISIBLE` ("New space").
- **Space photos:** drop `space-<id>.webp` files into
  `src/assets/editorial/` (see its README) — cards/headers switch
  from tinted bands to photography on the next build.
- **Moderation levers:** a post is taken down from its report on the
  moderation page. `system/config.officialUids` (an array of uids) lets the
  rules accept a pin or a delete of any post from those accounts, but no
  screen does either, so it is not needed today. Reports arrive with
  `targetType: "space_post"`;
  the S4e restricted-uid rail applies to space writes.
- **Adding/merging spaces:** edit `spaceDefs.ts` + the
  `isKnownSpaceId` rules allowlist + `functions/lib/spaceIds.js` —
  the parity tests fail CI if the three drift.
