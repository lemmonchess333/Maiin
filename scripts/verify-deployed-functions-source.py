"""Read deployed source and compare it with the bundle this job uploaded.

Never prints credentials, signed download URLs, source contents, or environment
configuration. Requires the existing deploy identity's sourceCodeGet access.
"""
import io
import json
import pathlib
import re
import subprocess
import time
import urllib.error
import urllib.request
import zipfile

# What a later try can clear: Google busy or failing, or the request never
# completing. Release 236 (2026-10-06) stopped a whole web release on one 503
# here while the functions themselves had deployed fine.
TRANSIENT_STATUS = frozenset({408, 429, *range(500, 600)})
# Seconds before each further try: four tries over about a minute.
RETRY_DELAYS = (5, 15, 45)
RETRY_REQUIRED = frozenset({
    "onChallengeParticipantCreated", "onWorkoutCreated", "onRunCreated",
    "onMealWritten", "onWaterLogWritten", "onDailyNutritionWritten",
    "onStreakWritten", "onProgramStateWritten",
    "onWorkoutUpdated", "onRunUpdated", "onWorkoutDeleted", "onRunDeleted",
    "onActivityCreated", "onGoalSpaceEventCreated", "onPublicProfileWritten",
    "onUserNameWritten",
    "onFollowerCreated", "onFollowRequestCreated",
    "onBlockWritten", "onPublicProfileIdentityChanged",
    "onChallengeParticipantWritten", "onRaceGoalWritten",
    "onFollowerEdgeWritten", "onFollowingEdgeWritten",
    "onNotificationItemWritten",
    "onPrivacyZoneWritten", "onRouteEndsHidden",
    "onLiftPostWritten",
})
PUSH_RUNTIME_LIMITS = {
    "claimPushDeviceToken": (100, None),
    "releasePushDeviceToken": (100, None),
    "sendTestPush": (100, None),
    "hourlyStreakNudge": (1, "540s"),
    "hourlyChallengeAnnouncements": (1, "540s"),
    "hourlyPropsBundle": (1, "540s"),
}


def read(request, timeout, opener=urllib.request.urlopen, sleep=time.sleep):
    """The response body, trying again after a failure a later try can clear.

    A refusal (401, 403, 404) fails at once: no wait changes it.
    """
    for delay in (*RETRY_DELAYS, None):
        try:
            with opener(request, timeout=timeout) as response:
                return response.read()
        except urllib.error.HTTPError as error:
            if error.code not in TRANSIENT_STATUS or delay is None:
                raise
            reason = f"HTTP {error.code}"
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            if delay is None:
                raise
            reason = "no answer"
        print(f"Google gave {reason}; trying again in {delay} s")
        sleep(delay)


def source_targets():
    """The executing exports and source artifacts each release must read back."""
    comment_paths = ["index.js", "package-lock.json", "lib/publicPhotoUrl.js", "lib/postEngagement.js",
                     "lib/socialCounters.js", "lib/spacePostEngagement.js", "lib/restriction.js",
                     "lib/commentLimit.js", "lib/commentRejection.js"]
    training_paths = ["index.js", "package-lock.json", "lib/stateTransition.js", "lib/workoutCorrections.js", "lib/programCommands.js"]
    # All seven writers must read the private and public streaks separately.
    # The session triggers already download their own source archives below.
    badge_paths = ["index.js", "package-lock.json", "lib/badgeAwards.js"]
    deletion_paths = ["index.js", "package-lock.json", "accountDeletion.js", "lib/spaceIds.js",
                      "lib/accountDeletionSocial.js", "lib/accountDeletionRetry.js",
                      "lib/accountDeletionLocks.js", "lib/accountDeletionAuth.js",
                      "lib/accountDeletionLedger.js", "lib/accountDeletionMinimisation.js",
                      "lib/accountDeletionStatus.js", "lib/commentReactions.js",
                      "lib/leagues.js"]
    challenge_paths = ["index.js", "package-lock.json", "lib/challengeDefs.js",
                       "lib/challengeBackfill.js", "lib/challengeActivityWindow.js",
                       "lib/challengeTiers.js", "lib/challengeMarkers.js",
                       "lib/challengeParticipationProgress.js", "lib/runEligibility.js",
                       "lib/workoutVolume.js"]
    token_paths = ["index.js", "package-lock.json", "lib/pushTokenOwnership.js",
                   "lib/accountDeletionLedger.js", "lib/accountDeletionStatus.js",
                   "lib/deletedAccountsTombstone.js"]
    push_paths = token_paths + ["lib/pushConsent.js", "lib/pushSend.js",
                                "lib/pushSchedule.js", "lib/accountDeletionLocks.js"]
    circle_paths = ["index.js", "package-lock.json", "lib/goalSpaceMembership.js",
                    "lib/restriction.js", "lib/accountDeletionLocks.js"]
    report_paths = ["index.js", "lib/reportTargets.js", "lib/postPhotos.js", "lib/routeMapFiles.js"]
    moderator_paths = ["adminAuth.js", "lib/moderators.js", "lib/accountLookup.js"]
    # What a moderator's decision does past its own commit: what is locked and
    # kept, the links that are closed, and who is told.
    decision_paths = ["lib/moderationHold.js", "lib/decisionFinish.js", "lib/decisionNotices.js",
                      "lib/hiddenPostLinks.js", "lib/keptReports.js"]
    # A feed post held until the word filter has read it.
    held_post_paths = ["lib/heldPosts.js", "lib/activityModeration.js", "profanityFilter.js",
                       "lib/hateTerms.js", "lib/deletionTransactionGuard.js",
                       "lib/sharedRoute.js", "lib/routeMapFiles.js"]
    # Every route a person shared, cut again when they tighten their privacy.
    shared_route_paths = ["lib/sharedRoutePosts.js", "lib/sharedRoute.js", "lib/routeMapFiles.js"]
    invite_paths = ["index.js", "package-lock.json", "lib/inviteCodes.js",
                    "lib/deletionTransactionGuard.js", "lib/accountDeletionStatus.js",
                    "lib/restriction.js", "lib/accountDeletionLocks.js"]
    # Soc15 call 3: the leagues' one writer, its rules and its planned count.
    league_lib = ["lib/leagues.js", "lib/leagueRules.js", "lib/leaguePlanned.js"]
    # Soc15: the live pulse's one writer, and the deletion guard it reads.
    pulse_lib = ["lib/pulse.js", "lib/deletionTransactionGuard.js", "lib/accountDeletionStatus.js"]
    # Run26 call 3: segments, their matcher and the geometry both share.
    segment_lib = ["lib/segments.js", "lib/segmentMatch.js", "lib/segmentGeometry.js"]
    segment_paths = ["index.js", "package-lock.json"] + segment_lib + [
                     "lib/deletionTransactionGuard.js", "lib/accountDeletionStatus.js",
                     "lib/restriction.js", "lib/accountDeletionLocks.js",
                     "lib/objectionableText.js", "profanityFilter.js"]
    # Run30 call 3: each barbell lift's board of the people you follow.
    lift_board_lib = ["lib/liftBoards.js"]
    lift_board_paths = ["index.js", "package-lock.json"] + lift_board_lib + [
                        "lib/deletionTransactionGuard.js", "lib/accountDeletionStatus.js",
                        "lib/challengeActivityWindow.js"]
    follow_count_paths = ["index.js", "package-lock.json", "lib/followCounts.js",
                          "lib/raceCohorts.js", "lib/spaceIds.js",
                          "lib/deletionTransactionGuard.js",
                          "lib/accountDeletionStatus.js", "lib/triggerRetry.js"]
    league_paths = ["index.js", "package-lock.json"] + league_lib + [
                    "lib/weekTally.js", "lib/deletionTransactionGuard.js",
                    "lib/accountDeletionStatus.js", "lib/restriction.js",
                    "lib/accountDeletionLocks.js"]
    # A request made for one account and sent once another is signed in.
    account_check = ["lib/expectedAccount.js"]
    return {
        "deleteMyAccount": deletion_paths,
        "resumeAccountDeletions": deletion_paths,
        # Priv1 call 1: setup is refused without the health-details agreement.
        "completeOnboarding": ["index.js", "lib/accountDeletionLocks.js",
                               "lib/emailConsent.js", "lib/healthConsent.js",
                               "lib/setupAnalyticsChoice.js", "lib/programStateSanitizer.js"] + account_check,
        "sendVerificationEmailCallable": ["index.js", "email/accountEmails.js"],
        # App1 Q55: the email switches, and the consent record they write.
        "setEmailConsent": ["index.js", "email/emailConsent.js", "lib/emailConsent.js"] + account_check,
        # The emails a person chose and the link that stops them (App1 Q55).
        "hourlyEmailSweep": ["index.js", "updateEmails.js", "lib/emailConsent.js",
                             "lib/weeklyReviewEmail.js", "lib/winBackEmail.js",
                             "lib/updateEmailLayout.js", "lib/emailUnsubscribe.js",
                             "email/accountEmails.js"],
        "emailUnsubscribe": ["index.js", "updateEmails.js", "lib/emailUnsubscribe.js",
                             "lib/emailConsent.js"],
        "addCommentCallable": comment_paths + ["lib/objectionableText.js"],
        "addSpacePostCommentCallable": comment_paths + ["lib/objectionableText.js"],
        # Moderation (App Review 1.2): the report alert and the Space post filter.
        # A reported post's preview carries its photos (Soc15 call 2), so the
        # queue's reader and the hide action read back the same resolver.
        "createReport": report_paths + ["lib/reportAlert.js"],
        "listPendingReports": report_paths + ["adminAuth.js"],
        "resolveReport": report_paths + moderator_paths + decision_paths,
        "decideHiddenContent": ["index.js", "adminAuth.js"] + decision_paths,
        "removeProfileIdentity": ["index.js", "adminAuth.js", "lib/profileRemoval.js"] + decision_paths,
        "onReportAuthorityDeleted": ["index.js", "lib/moderationHold.js", "lib/keptReports.js"],
        "onSpacePostWritten": ["index.js", "lib/spacePostModeration.js", "lib/spacePostPhoto.js"],
        # Text read before anyone else sees it (App Review 1.2).
        "publishSpacePostCallable": ["index.js", "package-lock.json", "lib/spacePostPublish.js",
                                     "profanityFilter.js", "lib/hateTerms.js", "lib/publicPhotoUrl.js",
                                     "lib/spacePostPhoto.js", "lib/restriction.js",
                                     "lib/sharedRoute.js",
                                     "lib/deletionTransactionGuard.js"] + account_check,
        "editSpacePostCallable": ["index.js", "package-lock.json", "lib/spacePostEdit.js",
                                  "lib/spacePostPublish.js", "lib/spacePostModeration.js",
                                  "profanityFilter.js", "lib/hateTerms.js", "lib/restriction.js",
                                  "lib/deletionTransactionGuard.js"] + account_check,
        "onUserNameWritten": ["index.js", "package-lock.json", "lib/publicName.js",
                              "lib/objectionableText.js", "profanityFilter.js", "lib/hateTerms.js",
                              "lib/deletionTransactionGuard.js", "lib/triggerRetry.js"],
        "onPublicProfileWritten": ["index.js", "package-lock.json", "lib/objectionableText.js",
                                   "profanityFilter.js", "lib/hateTerms.js", "lib/triggerRetry.js",
                                   "lib/accountDeletionLocks.js"],
        # A new public name or photo, carried to the person's recent copies.
        "onPublicProfileIdentityChanged": ["index.js", "package-lock.json", "lib/identityResync.js",
                                           "lib/publicPhotoUrl.js", "lib/objectionableText.js",
                                           "profanityFilter.js", "lib/hateTerms.js",
                                           "lib/deletionTransactionGuard.js", "lib/restriction.js",
                                           "lib/spaceIds.js", "lib/triggerRetry.js",
                                           "lib/accountDeletionLocks.js"],
        # Who has blocked each account, the copy the blocked person's app reads.
        "onBlockWritten": ["index.js", "package-lock.json", "lib/blockMirror.js",
                           "lib/triggerRetry.js", "lib/accountDeletionLocks.js"],
        # How many follow an account and how many it follows: the one
        # writer of followCounts, the freshness rule it shares with the
        # race counts, and the deletion freeze its transaction reads.
        "onFollowerEdgeWritten": follow_count_paths,
        "onFollowingEdgeWritten": follow_count_paths,
        # A Circle's invite code expires, and its owner replaces it.
        "joinGoalSpace": circle_paths,
        "renewGoalSpaceInviteCode": circle_paths,
        # Run27 call 11: the owner renames a Circle, under the word filter.
        "renameGoalSpace": circle_paths + ["lib/objectionableText.js", "profanityFilter.js"],
        # Run26 call 4 and Run27 call 10: a Circle's meet-ups, with pace
        # groups and a weekly repeat, and the hourly sweep that sends their
        # reminders and plans each repeat once.
        "circleMeetup": circle_paths + ["lib/circleMeetups.js", "lib/socialFanout.js",
                                        "lib/notificationPreferences.js", "profanityFilter.js"],
        "hourlyMeetupSweep": ["index.js", "package-lock.json", "lib/circleMeetups.js",
                              "lib/socialFanout.js", "lib/notificationPreferences.js",
                              "lib/blockGuard.js", "lib/deletionTransactionGuard.js",
                              "lib/restriction.js", "lib/jobRuns.js", "profanityFilter.js"],
        # F5c: deletes each meal 30 days after it was deleted, reading the
        # account's deletion freeze in the same transaction.
        "purgeSoftDeletedMeals": ["index.js", "package-lock.json", "lib/mealPurge.js",
                                  "lib/deletionTransactionGuard.js",
                                  "lib/accountDeletionStatus.js", "lib/jobRuns.js"],
        # Soc15 invites: the one writer of follows both ways from a code, and
        # of the codes themselves, with the checks it holds them to.
        "redeemInvite": invite_paths + account_check
                        + ["lib/socialFanout.js", "lib/notificationPreferences.js"],
        "getInviteCode": invite_paths,
        # Soc17: a shared card's page and the share sheet's callable that keeps
        # its copy, with what a copy may hold, the code joining from it uses,
        # the drawings a card may name, and the word filter its words pass.
        "sharedCard": invite_paths + ["lib/sharedCards.js", "lib/cardArt.js",
                                      "lib/documentId.js", "profanityFilter.js"],
        "sharedCardPage": ["index.js", "package-lock.json", "lib/sharedCardPage.js",
                           "lib/sharedCards.js", "lib/cardArt.js", "lib/publicPost.js",
                           "lib/inviteCodes.js", "lib/restriction.js",
                           "lib/accountDeletionStatus.js", "profanityFilter.js"],
        # The setup counts: a day's totals with no identifier, written by the
        # one endpoint the signed-out welcome reaches.
        "countSetupStep": ["index.js", "package-lock.json", "lib/setupCounts.js"],
        "publicPostPage": ["index.js", "package-lock.json", "lib/publicPost.js",
                           "lib/publicRoute.js"],
        # Soc15 call 3: weekly leagues. The turn settles, forms and notifies;
        # the callable joins and leaves; the session triggers below keep each
        # standing current.
        "weeklyLeagueTurn": league_paths + ["lib/socialFanout.js", "lib/notificationPreferences.js",
                                            "lib/discoveryHidden.js"],
        "setLeagueSharing": league_paths,
        # Ship1: the photos other people see, screened for nudity.
        "screenPhoto": ["index.js", "lib/photoScreen.js"],
        "screenUploadedPhoto": ["index.js", "lib/photoScreen.js"],
        # A photo checked before it is kept, and a post's photos and maps handed
        # only to someone who may see the post.
        "uploadPhoto": ["index.js", "lib/photoUpload.js", "lib/photoScreen.js",
                        "lib/activityMedia.js", "lib/routeMapFiles.js", "lib/sharedRoute.js",
                        "lib/deletionTransactionGuard.js", "lib/accountDeletionStatus.js",
                        "lib/restriction.js", "rateLimiter.js"] + account_check,
        "readActivityMedia": ["index.js", "lib/activityMedia.js", "lib/routeMapFiles.js",
                              "lib/deletionTransactionGuard.js",
                              "lib/accountDeletionStatus.js", "rateLimiter.js"],
        "readReportedActivityMedia": ["index.js", "lib/activityMedia.js", "lib/routeMapFiles.js",
                                      "lib/deletionTransactionGuard.js",
                                      "lib/accountDeletionStatus.js", "adminAuth.js",
                                      "rateLimiter.js"],
        # S4e: a restriction refuses props and comments; the moderation page lifts one.
        "toggleKudosCallable": ["index.js", "lib/restriction.js", "lib/postEngagement.js",
                                "lib/socialCounters.js", "lib/engagementRejection.js",
                                "lib/documentId.js"],
        "liftRestriction": ["index.js", "adminAuth.js", "lib/decisionNotices.js"],
        # Who may moderate: the owner's list, and what nobody may do to the owner.
        "listModerators": ["index.js"] + moderator_paths,
        "setModerator": ["index.js"] + moderator_paths,
        # Race day: the daily no-show and recovery checks, and the recovery
        # entry a saved race run makes.
        "onRunCreated": challenge_paths + ["lib/raceReconciliation.js", "lib/raceDayCompletion.js"]
                        + league_lib + pulse_lib + segment_lib + badge_paths[2:],
        # Run26 call 3: making, deleting and reading a segment's board, and
        # the zone trigger that recomputes a runner's board entries.
        "createSegment": segment_paths,
        "deleteSegment": segment_paths,
        "getSegmentBoard": segment_paths + ["lib/identityResync.js", "lib/publicPhotoUrl.js"],
        "onPrivacyZoneWritten": segment_paths + ["lib/triggerRetry.js"] + shared_route_paths,
        "onRouteEndsHidden": ["index.js", "package-lock.json", "lib/triggerRetry.js",
                              "lib/accountDeletionLocks.js"] + shared_route_paths,
        # Run30 call 3: reading a lift's board, and the post trigger that
        # recomputes the entries of the workouts linked to a post.
        "getLiftBoard": lift_board_paths + ["lib/identityResync.js", "lib/publicPhotoUrl.js"],
        "onLiftPostWritten": lift_board_paths + ["lib/triggerRetry.js"],
        "configurePlan": training_paths + account_check
                         + ["lib/programStateSanitizer.js", "lib/healthConsent.js"],
        "applyProgramCommand": training_paths + ["lib/programStateSanitizer.js", "lib/programCommandTransaction.js"],
        "onWorkoutCreated": training_paths + challenge_paths[2:] + league_lib + pulse_lib
                            + lift_board_lib + badge_paths[2:],
        "onMealWritten": badge_paths,
        "onWaterLogWritten": badge_paths,
        "onDailyNutritionWritten": badge_paths,
        "onStreakWritten": badge_paths,
        "onProgramStateWritten": badge_paths,
        "onWorkoutUpdated": training_paths + challenge_paths[2:] + league_lib + lift_board_lib,
        # Monthly rotation and participation must execute the same source that
        # passed CI, including the new active-day/minute recomputation helper.
        # Checking index.js alone misses a stale independently changed library.
        "rolloverChallenges": ["index.js", "package-lock.json", "lib/challengeDefs.js"],
        "onChallengeParticipantCreated": challenge_paths,
        # Soc15: the one writer of medals and the public trophy case.
        "onChallengeParticipantWritten": ["index.js", "package-lock.json", "lib/medals.js",
                                          "lib/challengeActivityWindow.js", "lib/dateUtils.js",
                                          "lib/deletionTransactionGuard.js",
                                          "lib/accountDeletionStatus.js", "lib/triggerRetry.js",
                                          "lib/accountDeletionLocks.js"],
        "onRunUpdated": challenge_paths + league_lib + ["lib/runCorrections.js", "lib/sharedRoute.js",
                                                         "lib/routeMapFiles.js"],
        # The reversal is what a delete runs, and it fails the event when it
        # does not land so the retry can apply it.
        "onWorkoutDeleted": challenge_paths + ["lib/activityReversal.js", "lib/fastestEffortRebuild.js",
                                              "lib/triggerRetry.js", "lib/sharedCards.js",
                                              "lib/cardArt.js"]
                            + league_lib + pulse_lib + lift_board_lib,
        "onRunDeleted": challenge_paths + ["lib/activityReversal.js", "lib/fastestEffortRebuild.js",
                                              "lib/triggerRetry.js", "lib/sharedCards.js",
                                              "lib/cardArt.js"]
                        + league_lib + pulse_lib,
        # Read back the privacy-safe feed index writer and the Circle
        # admission receipt before a release can report either trigger current.
        "onActivityCreated": ["index.js", "package-lock.json", "lib/socialFanout.js", "lib/feedIndex.js",
                              "lib/discoveryHidden.js"] + held_post_paths,
        # The posts it did not reach, settled each hour.
        "hourlyHeldPostSweep": ["index.js", "package-lock.json", "lib/socialFanout.js", "lib/feedIndex.js",
                                "lib/discoveryHidden.js", "lib/jobRuns.js"] + held_post_paths + decision_paths,
        # A deleted post leaves the feeds, and its map files, photos and the
        # pages of the cards shared from it go with it.
        "onActivityDeleted": ["index.js", "package-lock.json", "lib/socialFanout.js",
                              "lib/routeMapFiles.js", "lib/postPhotos.js", "lib/sharedCards.js",
                              "lib/cardArt.js", "lib/keptReports.js"],
        "onGoalSpaceEventCreated": ["index.js", "package-lock.json", "rateLimiter.js", "lib/socialFanout.js"],
        "onFollowerCreated": ["index.js", "package-lock.json", "lib/socialFanout.js",
                              "lib/followBackfill.js", "lib/feedIndex.js"],
        "onFollowRequestCreated": ["index.js", "package-lock.json", "lib/socialFanout.js"],
        "getCurrentWeather": ["index.js", "currentWeather.js", "lib/metWeather.js"],
        # The reminder before a free trial is charged, and the sync it reads.
        "trialReminderSweep": ["index.js", "trialReminders.js", "lib/trialReminder.js",
                               "lib/trialReminderEmail.js", "revenueCat.js",
                               "lib/revenueCatEntitlement.js", "email/accountEmails.js"],
        # The morning email when a scheduled job failed or stopped.
        "dailyJobWatch": ["index.js", "jobWatch.js", "lib/jobWatch.js", "lib/jobRuns.js",
                          "lib/reportAlert.js", "email/accountEmails.js"],
        "syncRevenueCatEntitlement": ["index.js", "revenueCat.js", "lib/revenueCatEntitlement.js",
                                      "lib/trialReminder.js"],
        # The daily race sweep: a no-show, the end of recovery, a finished race with no plan.
        "dailyRaceReconciliationSweep": ["index.js", "lib/raceReconciliation.js",
                                         "lib/raceDayCompletion.js", "lib/runModeResolution.js", "lib/dateUtils.js"],
        # Soc15 plan groups: the one writer of raceCohorts, on a race goal's
        # write and each night, and the space ids it counts.
        "onRaceGoalWritten": ["index.js", "package-lock.json", "lib/raceCohorts.js",
                              "lib/spaceIds.js", "lib/triggerRetry.js"],
        "dailyRaceCohortRecount": ["index.js", "package-lock.json", "lib/raceCohorts.js",
                                   "lib/spaceIds.js", "lib/jobRuns.js"],
        # Native APNs alerts share the existing send/ownership path. Every
        # executing sender and callable must have the new source, not only
        # the newly introduced monthly schedule.
        "claimPushDeviceToken": token_paths,
        "releasePushDeviceToken": token_paths,
        "sendTestPush": push_paths,
        # App1 Q60's one push a day runs in both sweeps.
        "hourlyStreakNudge": push_paths + ["lib/streakNudge.js", "lib/activeDates.js", "lib/badgeNudge.js",
                                           "lib/pushBudget.js"],
        # App1 Q18: pushes from people, and the props bundle.
        "onNotificationItemWritten": push_paths + ["lib/socialPush.js", "lib/notificationPreferences.js",
                                                   "lib/blockGuard.js", "lib/restriction.js",
                                                   "lib/triggerRetry.js"],
        "hourlyPropsBundle": push_paths + ["lib/socialPush.js", "lib/notificationPreferences.js",
                                           "lib/blockGuard.js", "lib/restriction.js", "lib/jobRuns.js"],
        "hourlyChallengeAnnouncements": push_paths + ["lib/challengeAnnouncements.js", "lib/pushBudget.js",
                                                      "lib/challengeTiers.js",
                                                      "lib/challengeDefs.js", "lib/challengeActivityWindow.js", "lib/dateUtils.js",
                                                      "lib/streakNudge.js"],
    }


def verify_function_source(name, paths, root, token):
    endpoint = (
        "https://cloudfunctions.googleapis.com/v1/projects/"
        f"adaptive-fitness-af8bb/locations/us-central1/functions/{name}"
    )
    headers = {"Authorization": f"Bearer {token}"}
    metadata = json.loads(read(urllib.request.Request(endpoint, headers=headers), 30))
    if metadata.get("status") != "ACTIVE":
        raise RuntimeError(f"{name}: deployed function is not ACTIVE")
    if name in PUSH_RUNTIME_LIMITS:
        instances, timeout = PUSH_RUNTIME_LIMITS[name]
        if type(metadata.get("maxInstances")) is not int or metadata["maxInstances"] != instances:
            raise RuntimeError(f"{name}: deployed instance cap differs from the release limit")
        # Protobuf Duration permits equivalent fractional-zero spellings.
        deployed_timeout = metadata.get("timeout")
        if timeout is not None and (
            not isinstance(deployed_timeout, str)
            or not re.fullmatch(re.escape(timeout[:-1]) + r"(?:\.0{1,9})?s", deployed_timeout)
        ):
            raise RuntimeError(f"{name}: deployed timeout differs from the release limit")
    if name in RETRY_REQUIRED:
        policy = metadata.get("eventTrigger", {}).get("failurePolicy", {})
        # The v1 API represents enabled retries as {"retry": {}}; testing
        # its truthiness would mistake that valid empty object for disabled.
        if not isinstance(policy.get("retry"), dict):
            raise RuntimeError(f"{name}: deployed event retries are not enabled")
    request = urllib.request.Request(
        endpoint + ":generateDownloadUrl", data=b"{}",
        headers={**headers, "Content-Type": "application/json"}, method="POST",
    )
    download_url = json.loads(read(request, 30))["downloadUrl"]
    with zipfile.ZipFile(io.BytesIO(read(download_url, 60))) as archive:
        for path in paths:
            if archive.read(path) != (root / path).read_bytes():
                raise RuntimeError(f"{name}: deployed {path} differs from uploaded source")
    print(f"Verified deployed source: {name}, version {metadata.get('versionId')}, updated {metadata.get('updateTime')}")


def verify():
    token = subprocess.check_output(
        ["gcloud", "auth", "print-access-token"], text=True
    ).strip()
    root = pathlib.Path(__file__).resolve().parent.parent / "functions"
    for name, paths in source_targets().items():
        verify_function_source(name, paths, root, token)


if __name__ == "__main__":
    try:
        verify()
    except urllib.error.HTTPError as error:
        raise SystemExit(f"Deployed source verification failed: HTTP {error.code}") from None
    except (urllib.error.URLError, TimeoutError, ConnectionError):
        raise SystemExit("Deployed source verification failed: network unavailable") from None
