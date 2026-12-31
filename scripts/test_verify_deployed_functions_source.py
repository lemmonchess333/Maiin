"""Offline regressions for deployed source identity and retries. No cloud calls."""

import contextlib
import importlib.util
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import urllib.error
import zipfile

# The script's name has hyphens, so it is loaded by path.
_SPEC = importlib.util.spec_from_file_location(
    "verify_deployed_functions_source",
    Path(__file__).with_name("verify-deployed-functions-source.py"),
)
verifier = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(verifier)


class _Response:
    def __init__(self, body):
        self.body = body

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def read(self):
        return self.body


def _http(code):
    return urllib.error.HTTPError("https://example.invalid", code, "error", {}, None)


class ReadBackRetryTest(unittest.TestCase):
    def setUp(self):
        self.sleeps = []
        self.calls = 0

    def read(self, outcomes):
        """Runs `read` against an opener that answers with `outcomes` in turn."""
        outcomes = list(outcomes)

        def opener(request, timeout):
            self.calls += 1
            outcome = outcomes.pop(0)
            if isinstance(outcome, BaseException):
                raise outcome
            return _Response(outcome)

        with contextlib.redirect_stdout(io.StringIO()):
            return verifier.read("request", 30, opener=opener, sleep=self.sleeps.append)

    def test_a_brief_503_is_tried_again(self):
        self.assertEqual(self.read([_http(503), b"ok"]), b"ok")
        self.assertEqual(self.calls, 2)
        self.assertEqual(self.sleeps, [5])

    def test_rate_limits_timeouts_and_dropped_connections_are_tried_again(self):
        outcomes = [_http(429), urllib.error.URLError("down"), TimeoutError(), b"ok"]
        self.assertEqual(self.read(outcomes), b"ok")
        self.assertEqual(self.sleeps, [5, 15, 45])

    def test_gives_up_after_the_fourth_try(self):
        with self.assertRaises(urllib.error.HTTPError) as caught:
            self.read([_http(503)] * 4)
        self.assertEqual(caught.exception.code, 503)
        self.assertEqual(self.calls, 4)
        self.assertEqual(self.sleeps, [5, 15, 45])

    def test_a_refusal_fails_at_once(self):
        for code in (401, 403, 404):
            with self.subTest(code=code):
                self.setUp()
                with self.assertRaises(urllib.error.HTTPError):
                    self.read([_http(code), b"never read"])
                self.assertEqual(self.calls, 1)
                self.assertEqual(self.sleeps, [])

    def test_what_it_prints_names_no_address(self):
        printed = io.StringIO()

        def opener(request, timeout):
            if not printed.getvalue():
                raise _http(503)
            return _Response(b"ok")

        with contextlib.redirect_stdout(printed):
            verifier.read("https://storage.example/signed?token=secret", 60, opener=opener, sleep=lambda _: None)
        self.assertIn("HTTP 503", printed.getvalue())
        self.assertNotIn("token", printed.getvalue())
        self.assertNotIn("https://", printed.getvalue())


class ChallengeSourceTargetsTest(unittest.TestCase):
    def test_setup_and_plan_writes_check_the_release_sanitiser(self):
        targets = verifier.source_targets()
        self.assertIn("lib/healthConsent.js", targets["completeOnboarding"])
        for name in ("completeOnboarding", "configurePlan", "applyProgramCommand"):
            with self.subTest(function=name):
                self.assertIn("lib/programStateSanitizer.js", targets[name])
                self.assertEqual(len(targets[name]), len(set(targets[name])))

    def test_all_badge_writers_check_the_private_streak_code_and_retries(self):
        targets = verifier.source_targets()
        for name in ("onRunCreated", "onWorkoutCreated", "onMealWritten",
                     "onWaterLogWritten", "onDailyNutritionWritten",
                     "onStreakWritten", "onProgramStateWritten"):
            with self.subTest(function=name):
                self.assertTrue({"index.js", "lib/badgeAwards.js"}.issubset(targets[name]))
                self.assertEqual(len(targets[name]), len(set(targets[name])))
                self.assertIn(name, verifier.RETRY_REQUIRED)

    def test_profile_name_moderation_reads_back_its_filter_and_retry_guard(self):
        paths = verifier.source_targets()["onPublicProfileWritten"]
        self.assertTrue({"index.js", "package-lock.json", "lib/objectionableText.js",
                         "profanityFilter.js", "lib/hateTerms.js", "lib/triggerRetry.js",
                         "lib/accountDeletionLocks.js"}.issubset(paths))
        self.assertEqual(len(paths), len(set(paths)))
        self.assertIn("onPublicProfileWritten", verifier.RETRY_REQUIRED)

    def test_identity_resync_reads_back_its_bounds_filters_and_guards(self):
        paths = verifier.source_targets()["onPublicProfileIdentityChanged"]
        self.assertTrue({"index.js", "package-lock.json", "lib/identityResync.js",
                         "lib/publicPhotoUrl.js", "lib/objectionableText.js",
                         "lib/deletionTransactionGuard.js", "lib/restriction.js",
                         "lib/triggerRetry.js", "lib/accountDeletionLocks.js"}.issubset(paths))
        self.assertEqual(len(paths), len(set(paths)))
        self.assertIn("onPublicProfileIdentityChanged", verifier.RETRY_REQUIRED)

    def test_circle_invite_callables_read_back_the_expiry_they_enforce(self):
        targets = verifier.source_targets()
        for name in ("joinGoalSpace", "renewGoalSpaceInviteCode"):
            with self.subTest(function=name):
                self.assertTrue({"index.js", "package-lock.json", "lib/goalSpaceMembership.js",
                                 "lib/restriction.js", "lib/accountDeletionLocks.js"}
                                .issubset(targets[name]))
                self.assertEqual(len(targets[name]), len(set(targets[name])))

    def test_circle_rename_and_meetups_read_back_their_rules(self):
        targets = verifier.source_targets()
        self.assertTrue({"lib/goalSpaceMembership.js", "lib/objectionableText.js",
                         "profanityFilter.js", "lib/restriction.js"}
                        .issubset(targets["renameGoalSpace"]))
        self.assertIn("lib/circleMeetups.js", targets["circleMeetup"])
        self.assertTrue({"lib/circleMeetups.js", "lib/socialFanout.js",
                         "lib/notificationPreferences.js", "lib/blockGuard.js",
                         "lib/deletionTransactionGuard.js", "lib/jobRuns.js"}
                        .issubset(targets["hourlyMeetupSweep"]))
        for name in ("renameGoalSpace", "circleMeetup", "hourlyMeetupSweep"):
            with self.subTest(function=name):
                self.assertEqual(len(targets[name]), len(set(targets[name])))

    def test_invite_callables_read_back_the_checks_they_hold(self):
        targets = verifier.source_targets()
        for name in ("redeemInvite", "getInviteCode"):
            with self.subTest(function=name):
                self.assertTrue({"index.js", "package-lock.json", "lib/inviteCodes.js",
                                 "lib/deletionTransactionGuard.js", "lib/restriction.js",
                                 "lib/accountDeletionLocks.js"}.issubset(targets[name]))
                self.assertEqual(len(targets[name]), len(set(targets[name])))
        self.assertIn("lib/notificationPreferences.js", targets["redeemInvite"])

    def test_shared_card_functions_read_back_the_copy_and_its_page(self):
        targets = verifier.source_targets()
        self.assertTrue({"lib/sharedCards.js", "lib/inviteCodes.js", "lib/restriction.js",
                         "lib/accountDeletionLocks.js", "profanityFilter.js"}
                        .issubset(targets["sharedCard"]))
        self.assertTrue({"lib/sharedCardPage.js", "lib/sharedCards.js", "lib/publicPost.js",
                         "lib/inviteCodes.js"}.issubset(targets["sharedCardPage"]))
        self.assertIn("lib/cardArt.js", targets["sharedCard"])
        self.assertIn("lib/cardArt.js", targets["sharedCardPage"])
        self.assertIn("lib/publicPost.js", targets["publicPostPage"])
        for name in ("onWorkoutDeleted", "onRunDeleted", "onActivityDeleted"):
            with self.subTest(function=name):
                self.assertIn("lib/sharedCards.js", targets[name])
                self.assertEqual(len(targets[name]), len(set(targets[name])))
        for name in ("sharedCard", "sharedCardPage", "publicPostPage"):
            with self.subTest(function=name):
                self.assertEqual(len(targets[name]), len(set(targets[name])))

    def test_moderation_callables_read_back_who_may_use_them(self):
        targets = verifier.source_targets()
        for name in ("listPendingReports", "resolveReport", "liftRestriction",
                     "readReportedActivityMedia", "listModerators", "setModerator"):
            with self.subTest(function=name):
                self.assertIn("adminAuth.js", targets[name])
                self.assertEqual(len(targets[name]), len(set(targets[name])))
        for name in ("resolveReport", "listModerators", "setModerator"):
            with self.subTest(function=name):
                self.assertIn("lib/moderators.js", targets[name])

    def test_a_moderators_decision_reads_back_what_it_does_after_it(self):
        targets = verifier.source_targets()
        for name in ("resolveReport", "decideHiddenContent", "removeProfileIdentity",
                     "hourlyHeldPostSweep"):
            with self.subTest(function=name):
                self.assertTrue({"lib/moderationHold.js", "lib/decisionFinish.js",
                                 "lib/decisionNotices.js", "lib/hiddenPostLinks.js",
                                 "lib/keptReports.js"}.issubset(targets[name]))
                self.assertEqual(len(targets[name]), len(set(targets[name])))
        for name in ("onActivityDeleted", "onReportAuthorityDeleted"):
            with self.subTest(function=name):
                self.assertIn("lib/keptReports.js", targets[name])

    def test_plan_group_counts_read_back_their_one_writer(self):
        targets = verifier.source_targets()
        for name in ("onRaceGoalWritten", "dailyRaceCohortRecount"):
            with self.subTest(function=name):
                self.assertTrue({"index.js", "package-lock.json", "lib/raceCohorts.js",
                                 "lib/spaceIds.js"}.issubset(targets[name]))
                self.assertEqual(len(targets[name]), len(set(targets[name])))
        self.assertIn("lib/triggerRetry.js", targets["onRaceGoalWritten"])
        self.assertIn("onRaceGoalWritten", verifier.RETRY_REQUIRED)

    def test_league_functions_read_back_the_rules_and_the_plan_count(self):
        targets = verifier.source_targets()
        for name in ("weeklyLeagueTurn", "setLeagueSharing"):
            with self.subTest(function=name):
                self.assertTrue({"index.js", "package-lock.json", "lib/leagues.js",
                                 "lib/leagueRules.js", "lib/leaguePlanned.js",
                                 "lib/restriction.js",
                                 "lib/accountDeletionLocks.js"}.issubset(targets[name]))
                self.assertEqual(len(targets[name]), len(set(targets[name])))
        self.assertIn("lib/notificationPreferences.js", targets["weeklyLeagueTurn"])
        # The session triggers keep a standing current, so they read the
        # leagues' files back too.
        for name in ("onWorkoutCreated", "onWorkoutUpdated", "onWorkoutDeleted",
                     "onRunCreated", "onRunUpdated", "onRunDeleted"):
            with self.subTest(function=name):
                self.assertIn("lib/leagues.js", targets[name])
                self.assertEqual(len(targets[name]), len(set(targets[name])))

    def test_session_triggers_read_back_the_pulse_and_its_deletion_guard(self):
        targets = verifier.source_targets()
        # Soc15: the session create and delete triggers are the live pulse's
        # one writer, and read the deletion freeze in its transaction.
        for name in ("onWorkoutCreated", "onWorkoutDeleted", "onRunCreated", "onRunDeleted"):
            with self.subTest(function=name):
                self.assertTrue({"lib/pulse.js", "lib/deletionTransactionGuard.js",
                                 "lib/accountDeletionStatus.js"}.issubset(targets[name]))
                self.assertEqual(len(targets[name]), len(set(targets[name])))

    def test_meal_purge_reads_back_its_rule_and_the_deletion_guard(self):
        # F5c: the hourly job that deletes meals 30 days after they were
        # deleted, reading the deletion freeze in each transaction.
        paths = verifier.source_targets()["purgeSoftDeletedMeals"]
        self.assertTrue({"index.js", "package-lock.json", "lib/mealPurge.js",
                         "lib/deletionTransactionGuard.js",
                         "lib/accountDeletionStatus.js"}.issubset(paths))
        self.assertEqual(len(paths), len(set(paths)))

    def test_block_mirror_reads_back_its_reconciler_and_retry_guard(self):
        paths = verifier.source_targets()["onBlockWritten"]
        self.assertTrue({"index.js", "package-lock.json", "lib/blockMirror.js",
                         "lib/triggerRetry.js", "lib/accountDeletionLocks.js"}.issubset(paths))
        self.assertEqual(len(paths), len(set(paths)))
        self.assertIn("onBlockWritten", verifier.RETRY_REQUIRED)

    def test_follow_count_triggers_read_back_their_writer_and_its_guards(self):
        targets = verifier.source_targets()
        for name in ("onFollowerEdgeWritten", "onFollowingEdgeWritten"):
            with self.subTest(function=name):
                self.assertTrue({"index.js", "package-lock.json", "lib/followCounts.js",
                                 "lib/raceCohorts.js", "lib/deletionTransactionGuard.js",
                                 "lib/accountDeletionStatus.js",
                                 "lib/triggerRetry.js"}.issubset(targets[name]))
                self.assertEqual(len(targets[name]), len(set(targets[name])))
                self.assertIn(name, verifier.RETRY_REQUIRED)

    def test_medal_trigger_reads_back_its_rules_freeze_guard_and_retry_guard(self):
        paths = verifier.source_targets()["onChallengeParticipantWritten"]
        self.assertTrue({"index.js", "package-lock.json", "lib/medals.js",
                         "lib/challengeActivityWindow.js", "lib/deletionTransactionGuard.js",
                         "lib/triggerRetry.js", "lib/accountDeletionLocks.js"}.issubset(paths))
        self.assertEqual(len(paths), len(set(paths)))
        self.assertIn("onChallengeParticipantWritten", verifier.RETRY_REQUIRED)

    def test_props_and_comment_callables_read_back_what_writes_them(self):
        targets = verifier.source_targets()
        for name in ("toggleKudosCallable", "addCommentCallable", "addSpacePostCommentCallable"):
            with self.subTest(function=name):
                self.assertIn("lib/postEngagement.js", targets[name])
                self.assertEqual(len(targets[name]), len(set(targets[name])))

    def test_comment_callables_and_deletion_read_back_the_shared_comment_rules(self):
        targets = verifier.source_targets()
        for name in ("addCommentCallable", "addSpacePostCommentCallable"):
            with self.subTest(function=name):
                self.assertTrue({"lib/commentLimit.js", "lib/commentRejection.js"}
                                .issubset(targets[name]))
                self.assertEqual(len(targets[name]), len(set(targets[name])))
        for name in ("deleteMyAccount", "resumeAccountDeletions"):
            with self.subTest(function=name):
                self.assertIn("lib/commentReactions.js", targets[name])
                self.assertEqual(len(targets[name]), len(set(targets[name])))

    def test_social_fanout_targets_cover_changed_privacy_and_retry_artifacts(self):
        targets = verifier.source_targets()
        expected = {
            "onActivityCreated": {"index.js", "package-lock.json", "lib/socialFanout.js", "lib/feedIndex.js",
                                  "lib/discoveryHidden.js", "lib/heldPosts.js", "profanityFilter.js"},
            "hourlyHeldPostSweep": {"index.js", "lib/heldPosts.js", "lib/socialFanout.js", "profanityFilter.js"},
            "onGoalSpaceEventCreated": {"index.js", "package-lock.json", "rateLimiter.js", "lib/socialFanout.js"},
            "onFollowerCreated": {"index.js", "package-lock.json", "lib/socialFanout.js",
                                  "lib/followBackfill.js", "lib/feedIndex.js"},
            "onFollowRequestCreated": {"index.js", "package-lock.json", "lib/socialFanout.js"},
        }
        for name, artifacts in expected.items():
            with self.subTest(function=name):
                self.assertTrue(artifacts.issubset(targets[name]))
                self.assertEqual(len(targets[name]), len(set(targets[name])))

    def test_everything_that_shows_a_route_reads_back_the_rules_that_cut_it(self):
        targets = verifier.source_targets()
        for name in ("onActivityCreated", "hourlyHeldPostSweep", "publishSpacePostCallable",
                     "uploadPhoto", "onRunUpdated", "onPrivacyZoneWritten", "onRouteEndsHidden"):
            with self.subTest(function=name):
                self.assertIn("lib/sharedRoute.js", targets[name])
                self.assertEqual(len(targets[name]), len(set(targets[name])))
        for name in ("onPrivacyZoneWritten", "onRouteEndsHidden"):
            self.assertIn("lib/sharedRoutePosts.js", targets[name])
            self.assertIn(name, verifier.RETRY_REQUIRED)

    def test_post_deletion_reads_back_its_route_map_and_photo_cleanup(self):
        paths = verifier.source_targets()["onActivityDeleted"]
        self.assertTrue({"index.js", "package-lock.json", "lib/socialFanout.js",
                         "lib/routeMapFiles.js", "lib/postPhotos.js"}.issubset(paths))
        self.assertEqual(len(paths), len(set(paths)))

    def test_report_callables_read_back_the_preview_that_shows_post_photos(self):
        targets = verifier.source_targets()
        for name in ("createReport", "listPendingReports", "resolveReport"):
            with self.subTest(function=name):
                self.assertTrue({"index.js", "lib/reportTargets.js", "lib/postPhotos.js",
                                 "lib/routeMapFiles.js"}.issubset(targets[name]))
                self.assertEqual(len(targets[name]), len(set(targets[name])))
        self.assertIn("lib/reportAlert.js", targets["createReport"])

    def test_retry_enabled_social_fanout_exports_require_deployed_retries(self):
        self.assertTrue({"onActivityCreated", "onGoalSpaceEventCreated", "onFollowerCreated", "onFollowRequestCreated"}
                        .issubset(verifier.RETRY_REQUIRED))

    def test_native_push_targets_cover_every_changed_sender_and_owner(self):
        targets = verifier.source_targets()
        token_artifacts = {"index.js", "package-lock.json", "lib/pushTokenOwnership.js"}
        sender_artifacts = token_artifacts | {"lib/pushConsent.js", "lib/pushSend.js", "lib/pushSchedule.js"}
        for name in ("claimPushDeviceToken", "releasePushDeviceToken"):
            self.assertTrue(token_artifacts.issubset(targets[name]))
        for name in ("sendTestPush", "hourlyStreakNudge", "hourlyChallengeAnnouncements"):
            self.assertTrue(sender_artifacts.issubset(targets[name]))
        self.assertTrue({"lib/challengeAnnouncements.js", "lib/challengeDefs.js",
                         "lib/challengeTiers.js",
                         "lib/challengeActivityWindow.js", "lib/streakNudge.js"}
                        .issubset(targets["hourlyChallengeAnnouncements"]))
        for name in verifier.PUSH_RUNTIME_LIMITS:
            self.assertEqual(len(targets[name]), len(set(targets[name])))

    def test_rotation_and_every_participation_entry_point_are_verified(self):
        targets = verifier.source_targets()
        self.assertTrue({"index.js", "package-lock.json", "lib/challengeDefs.js"}
                        .issubset(targets["rolloverChallenges"]))
        artifacts = {
            "index.js", "package-lock.json", "lib/challengeDefs.js",
            "lib/challengeParticipationProgress.js", "lib/challengeBackfill.js",
            "lib/challengeActivityWindow.js", "lib/challengeTiers.js",
            "lib/challengeMarkers.js", "lib/runEligibility.js", "lib/workoutVolume.js",
        }
        for name in ("onChallengeParticipantCreated", "onWorkoutCreated", "onRunCreated",
                     "onWorkoutUpdated", "onRunUpdated", "onWorkoutDeleted", "onRunDeleted"):
            with self.subTest(function=name):
                self.assertTrue(artifacts.issubset(targets[name]))
                self.assertEqual(len(targets[name]), len(set(targets[name])))

    def test_expanded_targets_keep_training_and_race_source_checks(self):
        targets = verifier.source_targets()
        for name in ("onWorkoutCreated", "onWorkoutUpdated"):
            with self.subTest(function=name):
                self.assertTrue({"lib/stateTransition.js", "lib/workoutCorrections.js",
                                 "lib/programCommands.js"}.issubset(targets[name]))
        self.assertTrue({"lib/raceReconciliation.js", "lib/raceDayCompletion.js"}
                        .issubset(targets["onRunCreated"]))
        self.assertTrue({"lib/raceReconciliation.js", "lib/runModeResolution.js",
                         "lib/dateUtils.js"}.issubset(targets["dailyRaceReconciliationSweep"]))

    def test_release_reads_back_every_target(self):
        with patch.object(verifier.subprocess, "check_output", return_value="private-token\n"), \
                patch.object(verifier, "verify_function_source") as check:
            verifier.verify()
        self.assertEqual([call.args[0] for call in check.call_args_list],
                         list(verifier.source_targets()))
        self.assertTrue(all(call.args[3] == "private-token" for call in check.call_args_list))


class DeployedSourceIdentityTest(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        self.use_source_target("onRunUpdated")

    def use_source_target(self, name):
        self.paths = verifier.source_targets()[name]
        self.uploaded = {path: f"uploaded {path}\n".encode() for path in self.paths}
        self.uploaded["index.js"] = f"// CI build: current-commit @ now\nexports.{name} = handler;\n".encode()
        for name, contents in self.uploaded.items():
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(contents)

    def deployed(self, contents=None, status="ACTIVE", extra_metadata=None):
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w") as archive:
            for path, value in (self.uploaded if contents is None else contents).items():
                archive.writestr(path, value)
        return [
            json.dumps({"status": status, "versionId": "123", "updateTime": "now",
                        "eventTrigger": {"failurePolicy": {"retry": {}}},
                        **(extra_metadata or {})}).encode(),
            b'{"downloadUrl":"https://storage.invalid/source?token=private-signed-url"}',
            buffer.getvalue(),
        ]

    def check(self, responses, name="onRunUpdated"):
        printed = io.StringIO()
        with patch.object(verifier, "read", side_effect=responses) as reader, \
                contextlib.redirect_stdout(printed):
            verifier.verify_function_source(name, self.paths, self.root, "private-token")
        return printed.getvalue(), reader

    def test_exact_active_bundle_is_confirmed_without_printing_credentials(self):
        printed, reader = self.check(self.deployed())
        self.assertIn("Verified deployed source: onRunUpdated, version 123", printed)
        self.assertNotIn("private-token", printed)
        self.assertNotIn("private-signed-url", printed)
        self.assertNotIn("https://", printed)
        self.assertEqual(reader.call_count, 3)

    def test_profile_name_moderation_accepts_current_retry_enabled_source_and_rejects_any_stale_artifact(self):
        name = "onPublicProfileWritten"
        self.use_source_target(name)
        printed, reader = self.check(self.deployed(), name)
        self.assertIn(f"Verified deployed source: {name}, version 123", printed)
        self.assertEqual(reader.call_count, 3)
        for path in self.paths:
            with self.subTest(artifact=path):
                stale = {**self.uploaded, path: b"previous deployment"}
                with self.assertRaisesRegex(RuntimeError, "deployed .* differs from uploaded source"):
                    self.check(self.deployed(stale), name)

    def test_social_fanout_exact_bundles_accept_enabled_empty_retry_objects(self):
        for name in ("onActivityCreated", "onGoalSpaceEventCreated", "onFollowerCreated", "onFollowRequestCreated"):
            with self.subTest(function=name):
                self.use_source_target(name)
                printed, reader = self.check(self.deployed(), name)
                self.assertIn(f"Verified deployed source: {name}, version 123", printed)
                self.assertEqual(reader.call_count, 3)

    def test_any_stale_social_fanout_artifact_fails_despite_active_retry_enabled_function(self):
        for name in ("onActivityCreated", "onGoalSpaceEventCreated", "onFollowerCreated", "onFollowRequestCreated"):
            self.use_source_target(name)
            for path in self.paths:
                with self.subTest(function=name, artifact=path):
                    stale = {**self.uploaded, path: b"previous deployment"}
                    with self.assertRaisesRegex(RuntimeError, "deployed .* differs from uploaded source"):
                        self.check(self.deployed(stale), name)

    def test_missing_social_fanout_artifacts_fail_readback(self):
        for name in ("onActivityCreated", "onGoalSpaceEventCreated", "onFollowerCreated", "onFollowRequestCreated"):
            self.use_source_target(name)
            for path in self.paths:
                with self.subTest(function=name, artifact=path):
                    previous = dict(self.uploaded)
                    del previous[path]
                    with self.assertRaises(KeyError):
                        self.check(self.deployed(previous), name)

    def test_any_stale_participation_artifact_fails_despite_active_metadata(self):
        for path in self.paths:
            with self.subTest(artifact=path):
                stale = {**self.uploaded, path: b"previous deployment"}
                with self.assertRaisesRegex(RuntimeError,
                                            f"onRunUpdated: deployed {path} differs from uploaded source"):
                    self.check(self.deployed(stale))

    def test_previous_commit_marker_fails_even_when_function_and_libraries_match(self):
        previous = {**self.uploaded,
                    "index.js": self.uploaded["index.js"].replace(b"current-commit", b"previous-commit")}
        with self.assertRaisesRegex(RuntimeError, "deployed index.js differs"):
            self.check(self.deployed(previous))

    def test_missing_new_progress_helper_fails(self):
        previous = dict(self.uploaded)
        del previous["lib/challengeParticipationProgress.js"]
        with self.assertRaises(KeyError):
            self.check(self.deployed(previous))

    def test_inactive_function_fails_before_reading_its_source(self):
        with patch.object(verifier, "read", side_effect=self.deployed(status="DEPLOY_IN_PROGRESS")) as reader:
            with self.assertRaisesRegex(RuntimeError, "onRunUpdated: deployed function is not ACTIVE"):
                verifier.verify_function_source("onRunUpdated", self.paths, self.root, "private-token")
        self.assertEqual(reader.call_count, 1)

    def test_retry_enabled_exports_require_deployed_retry_policy(self):
        for name in verifier.RETRY_REQUIRED:
            for policy in ({}, {"retry": False}, {"retry": None}, {"retry": []}):
                with self.subTest(function=name, policy=policy):
                    metadata = json.dumps({"status": "ACTIVE", "eventTrigger": {"failurePolicy": policy}}).encode()
                    with patch.object(verifier, "read", return_value=metadata) as reader:
                        with self.assertRaisesRegex(RuntimeError, "deployed event retries are not enabled"):
                            verifier.verify_function_source(name, self.paths, self.root, "private-token")
                    self.assertEqual(reader.call_count, 1)

    def test_push_runtime_caps_fail_before_source_download(self):
        for name, (instances, timeout) in verifier.PUSH_RUNTIME_LIMITS.items():
            for cap in (None, 0, instances + 1, str(instances), True):
                with self.subTest(function=name, cap=cap):
                    metadata = json.dumps({"status": "ACTIVE", "maxInstances": cap, "timeout": timeout}).encode()
                    with patch.object(verifier, "read", return_value=metadata) as reader:
                        with self.assertRaisesRegex(RuntimeError, "deployed instance cap differs"):
                            verifier.verify_function_source(name, self.paths, self.root, "private-token")
                    self.assertEqual(reader.call_count, 1)
            if timeout is not None:
                for wrong_timeout in (None, "60s", "540", 540):
                    with self.subTest(function=name, timeout=wrong_timeout):
                        metadata = json.dumps({"status": "ACTIVE", "maxInstances": instances,
                                               "timeout": wrong_timeout}).encode()
                        with patch.object(verifier, "read", return_value=metadata) as reader:
                            with self.assertRaisesRegex(RuntimeError, "deployed timeout differs"):
                                verifier.verify_function_source(name, self.paths, self.root, "private-token")
                        self.assertEqual(reader.call_count, 1)

    def test_every_push_export_accepts_exact_source_with_required_runtime_limits(self):
        for name, (instances, timeout) in verifier.PUSH_RUNTIME_LIMITS.items():
            with self.subTest(function=name):
                self.check(self.deployed(extra_metadata={"maxInstances": instances, "timeout": timeout}), name)

    def test_scheduled_timeout_accepts_equivalent_protobuf_duration(self):
        for timeout in ("540s", "540.000s", "540.000000000s"):
            with self.subTest(timeout=timeout):
                self.check(self.deployed(extra_metadata={"maxInstances": 1, "timeout": timeout}),
                           "hourlyChallengeAnnouncements")

    def test_schedules_do_not_require_unsupported_pubsub_retry_metadata(self):
        # The Firebase scheduled endpoint conversion does not deploy the
        # event failurePolicy that ordinary Firestore triggers support.
        for name in ("hourlyStreakNudge", "hourlyChallengeAnnouncements"):
            self.check(self.deployed(extra_metadata={"maxInstances": 1, "timeout": "540s",
                                                      "eventTrigger": {}}), name)

    def test_any_stale_announcement_artifact_fails_despite_active_capped_function(self):
        self.paths = verifier.source_targets()["hourlyChallengeAnnouncements"]
        self.uploaded = {path: f"uploaded {path}\n".encode() for path in self.paths}
        for name, contents in self.uploaded.items():
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(contents)
        for path in self.paths:
            with self.subTest(artifact=path):
                stale = {**self.uploaded, path: b"previous deployment"}
                with self.assertRaisesRegex(RuntimeError, "deployed .* differs from uploaded source"):
                    self.check(self.deployed(stale, extra_metadata={"maxInstances": 1, "timeout": "540s"}),
                               "hourlyChallengeAnnouncements")


if __name__ == "__main__":
    unittest.main()
