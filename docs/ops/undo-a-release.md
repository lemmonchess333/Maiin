# Undo a release, or stop something

For the day something is wrong in the live app. Start at the first table,
do that one thing, then read the part it points to.

**A merge to `main` and the iPhone app are two different releases.** A merge
changes the server (Cloud Functions and the rules), troposfit.com and the
preview. The iPhone app carries its own copy of the screens, so undoing a
merge fixes the server under it and never changes the app on a phone.

If people's data was lost, or seen by someone who should not have seen it,
open `docs/legal/breach-plan.md` as well. The 72 hours start when you know.

| What is wrong                                            | Do this first                                                                                                                            | How long until it works            |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| AI food reads cost too much, or answer wrongly           | Switch `geminiEnabled` off (below)                                                                                                       | About a minute                     |
| Accounts are being deleted wrongly                       | Switch `deletionExecutorEnabled` off                                                                                                     | The next deletion                  |
| Weekly review emails are wrong or go to the wrong people | Set `emailUpdatesPerDay` to 0                                                                                                            | The next hourly run                |
| One account is hurting other people                      | [Moderation page](https://lemmonchess333.github.io/Maiin/admin/moderation), the report, **Restrict user** (README, "Suspend an account") | Straight away                      |
| Someone's intimate picture is on Tropos                  | [Take it down](take-down-an-image.md): the law gives 48 hours                                                                            | Not timed yet                      |
| The last merge broke the server                          | [Put a release back](#put-a-release-back)                                                                                                | 35 minutes to an hour              |
| Rules refuse people, or let them see too much            | [Rules, in the console](#the-quick-way-for-rules)                                                                                        | Several minutes                    |
| troposfit.com is broken                                  | [Website, in the console](#the-quick-way-for-the-website)                                                                                | Minutes                            |
| The iPhone app itself is broken                          | [A bad iPhone build](#a-bad-iphone-build)                                                                                                | Minutes to stop it, days to fix it |
| A key or password of ours has leaked                     | [Change the key](#change-a-leaked-key)                                                                                                   | Straight away to 20 minutes        |
| Data is gone or wrong for many people                    | Under an hour ago: [copy the last good minute](#restore-the-database) now. Then stop what is doing it                                    | Not timed yet                      |

## The switches

All are fields in the Firestore console (Firebase console, project
`adaptive-fitness-af8bb`, Firestore Database, Data). None needs a release.
Make the document if it is not there, with exactly this name. **Choose the
type shown:** the text `"false"` leaves the first one on.

| Document        | Field                     | Type    | Set to                               | What stops                                                                                                                        | What does not                                                                                     |
| --------------- | ------------------------- | ------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `config/flags`  | `geminiEnabled`           | boolean | `false`                              | Reading a meal photo or a typed meal with AI. A photo scan says so and to add the meal by hand; a typed meal is read on the phone | Food search, barcodes, the diary                                                                  |
| `system/config` | `deletionExecutorEnabled` | boolean | `false`                              | New account deletions. The person is told it is paused and to try later                                                           | A deletion already running                                                                        |
| `system/config` | `emailUpdatesPerDay`      | number  | `0` (normally 60)                    | The weekly review and after-a-break emails                                                                                        | Sign-in, verification, trial reminder and report emails                                           |
| `config/client` | `minSupportedVersion`     | string  | The first good version, like `1.3.1` | Every older build: the next time a signed-in person opens the app, it shows only "Update required"                                | A person who is signed out, and an app that is already open. An unreadable value lets everyone in |

- **Set `minSupportedVersion` only once the new version can be downloaded.**
  Before that, people are locked out with nothing to update to.
- It compares versions, not build numbers: the fixed build needs a higher
  version than the bad one, or both are let in.
- To put a switch back, delete the field.
- **There is no switch for the whole app, posting, photo uploads or
  purchases.** For those, put the release back. In App Store Connect a plan
  can be removed from sale (Subscriptions, the plan, Availability), but
  Apple stops renewals with it, so the people who pay today lose Pro when
  their month or year ends. It is not a pause.
- The repository variables `APP_RELEASED` (the website before or after the
  App Store release) and `STORAGE_XSERVICE_APPROVED` (whether the Storage
  rules go out) are read by Deploy production, so changing one does nothing
  until that runs.
- App Check enforcement is turned off in the Firebase console, App Check,
  APIs (`docs/app-check-rollout.md`, Phase 4).

## Put a release back

1. GitHub, Pull requests, Closed: open the one that broke it and press
   **Revert**. That makes a pull request with the opposite change.
2. Merge it when `unit` and `emulator-tests` are green. They take 20 to 35
   minutes.
3. **Deploy production** starts by itself. The server is back 12 to 15
   minutes after the merge and the website a few minutes later. A
   website-only release takes 6 to 8 minutes.
4. Watch it finish: GitHub, Actions, Deploy production. If a part fails, an
   issue called "Production release failing on main" names it.

Before you revert, read what the pull request changed:

- **A newer iPhone build may need the new server.** If a build made after
  that merge is on people's phones, check that it works with the old
  functions and rules.
- **A revert puts code back, not data.** Anything the bad code wrote stays
  written. That is the last part of this page.

Cloud Functions have no quick way back in the console: a revert is the way.

### The quick way for rules

Firebase console, Firestore Database (or Storage), **Rules**. Pick the
version from before the release in the list of past versions, copy it into
the editor and **Publish**. Google says new rules take several minutes to
reach everyone. **Then revert on GitHub too:** the next release that changes
the server publishes whatever is on `main`, and brings the fault back.

### The quick way for the website

Firebase console, **Hosting**, Release history: the row before the bad one,
its menu, **Roll back**. Then revert on GitHub, for the same reason. The
preview (GitHub Pages) has no such button.

## A bad iPhone build

**Still in TestFlight.** App Store Connect, the app, TestFlight, the build,
**Expire Build**. Nobody can install it from then on. Tell testers to open
TestFlight, Tropos, Previous Builds, and install the last good one.

**Already in the App Store.** Apple has no way back to an older version.

1. Stop new people getting it: App Store Connect, the app, Pricing and
   Availability, bottom of the page, **Remove App From Sale**. It is gone
   from the store within 24 hours. People who have the app keep it, and
   can download it again.
2. If an update is going out in phases, **Pause Phased Release** on the
   version page first. It can stay paused for 30 days.
3. Build the fix from `main`, or from the last good commit with a higher
   version number, and submit it (`docs/ios-release.md`). Say in the notes
   that it fixes a serious bug and how to see it, submit, then ask for an
   expedited review on Apple's contact page. Apple reviews half of all
   submissions within a day and nine in ten within two.
4. When the fix can be downloaded, and only if the old build does harm, set
   `minSupportedVersion` to it.

A fault in what the server sends can be fixed on the server alone, with no
build and no review. Check that first.

## Change a leaked key

If someone is using it now, turn the old key off where it was made first,
and live without that service until step 3. Otherwise go in order.

1. **Make the new key** where the old one was made: Resend, RevenueCat or
   Stripe.
2. **Give it to the server.** Google Cloud console, Security, Secret
   Manager, the secret, **New version**, paste, Add.
   `docs/agents/functions-deploy.md` says which secret is for what.
3. **Release it:** GitHub, Actions, **Deploy production**, Run workflow. The
   functions keep the old key until this has run, about 15 minutes.
4. **Turn the old key off** where it was made, then disable its old version
   in Secret Manager.

Two do not follow those steps:

- `REVENUECAT_WEBHOOK_AUTH` is a password you make up. After step 3, paste
  the same one into RevenueCat, Integrations, Webhooks.
- `BILLING_HMAC_SECRET` must not simply be replaced: records are filed under
  it. Put the old value in `BILLING_PREVIOUS_HMAC_SECRET` first.

The keys GitHub releases with are in the repository's Settings, Environments
and Secrets. Make the new one in Google Cloud (IAM & Admin, Service
Accounts, Keys) or App Store Connect (Users and Access, Integrations), paste
it over the old one in GitHub, then delete the old one where it was made.

## Restore the database

**If it happened less than an hour ago, make the copy now:** the first
command in step 2, with a minute from before it went wrong. Google always
keeps the last hour, so it works even with backups off, and it changes
nothing for anybody. Then start at step 1.

Anything older needs backups to have been on already (`docs/qa/launch-list.md`,
the backups row).

A backup holds the database only. It does not hold sign-in accounts
(Firebase Authentication) or photos (Storage).

A restore never writes over the live database. It makes a second one beside
it, and you copy back what is needed. The app reads only the one called
`(default)`, so the copy changes nothing for anybody until then.

1. **Stop the thing that did it**, with a switch or a revert. Write down the
   last minute the data was right, in UTC.
2. **Make the copy.** Google Cloud console, Cloud Shell. For any whole
   minute, in UTC, in the last 7 days (point-in-time recovery), or in the
   last hour if that is off:

   ```sh
   gcloud firestore databases clone \
     --source-database='projects/adaptive-fitness-af8bb/databases/(default)' \
     --snapshot-time='2027-02-01T10:20:00.00Z' \
     --destination-database='copy-2027-02-01'
   ```

   For an older day (a daily backup, kept 14 days):

   ```sh
   gcloud firestore backups list --format="table(name, database, state)"
   gcloud firestore databases restore \
     --source-backup=BACKUP_NAME_FROM_THE_LIST \
     --destination-database='copy-2027-02-01'
   ```

3. **Check the copy.** This says when it is ready:

   ```sh
   gcloud firestore operations list --database='copy-2027-02-01'
   ```

   In the Firebase console choose it at the top of Firestore. Look at its
   **Rules** first: they must refuse everyone. Then open a few accounts and
   check the data is the data you want.

4. **Copy back only what is needed.** For a few people, copy the documents
   by hand or ask for a script, tried first without writing. For everyone,
   export those collections from the copy and import them into the live one.
   The bucket must be private and in the database's own region:

   ```sh
   gcloud firestore export gs://BUCKET/copy --database='copy-2027-02-01' \
     --collection-ids=workouts,runs
   gcloud firestore import gs://BUCKET/copy/ --database='(default)' \
     --collection-ids=workouts,runs
   ```

   An import writes over a document with the same name, whole, and leaves
   newer documents alone. **So anything a person changed since the copy is
   lost for the documents you import.** It starts no Cloud Functions: no
   pushes or emails go out, and totals the server keeps are not counted
   again.

5. **Do not bring back people who left.** Anyone who deleted their account
   after the copy's minute is in it. Before you import, list the accounts in
   `deletedAccounts` in the live database, and afterwards delete anything of
   theirs that came back.
6. **Tidy up the same day.** Delete the exported files, then the copy:
   `gcloud firestore databases delete --database='copy-2027-02-01'`. A copy
   does not clean itself: the automatic deletion of old records is a
   setting backups leave out. Look twice at the name.

**How long it takes: not timed here yet.** The practice restore on the
launch list ends by writing its times in this line.

## Afterwards

Write down when it started, when you knew, what you did and when it was
right again, in a private note. If people's data was involved, that note is
also the record the breach plan asks for.

## Where this comes from

Release times are from the runs of Deploy production and of the two required
checks in December 2026. The rest is from the makers' own pages: Google on
[backups](https://firebase.google.com/docs/firestore/backups),
[point-in-time recovery](https://firebase.google.com/docs/firestore/use-pitr),
[export and import](https://firebase.google.com/docs/firestore/manage-data/export-import),
[rules](https://firebase.google.com/docs/rules/manage-deploy) and
[Hosting](https://firebase.google.com/docs/hosting/manage-hosting-resources);
Apple on
[removing a plan from sale](https://developer.apple.com/help/app-store-connect/manage-subscriptions/set-availability-for-an-auto-renewable-subscription/),
[phased releases](https://developer.apple.com/help/app-store-connect/update-your-app/release-a-version-update-in-phases/),
[removing an app from sale](https://developer.apple.com/help/app-store-connect/manage-your-apps-availability/manage-availability-for-your-app-on-the-app-store/),
[expiring a build](https://developer.apple.com/help/app-store-connect/test-a-beta-version/stop-testing-a-build/)
and
[expedited review](https://developer.apple.com/help/app-review/after-submitting-for-review/request-expedited-review/).
`undoPage.test.ts` holds the switches and the commands' order to the code.
