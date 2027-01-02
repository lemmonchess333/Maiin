# Launch list

This is the list that gates the App Store submission. It was cut on
29 November 2026 from the 962 open rows in `pre-launch-backlog.md`, under
the launch freeze (Ship2). Nothing else in the backlog has to pass before
launch.

**The bar.** A row made this list only if failing it could do one of these:

- hurt someone through training load or health advice;
- lose or corrupt a person's data (saves, the offline queue, deletion,
  sync, imports);
- take money, or fail to give what was paid for (purchase, restore,
  trial, lapse);
- lock someone out (sign-up, sign-in, verification, password, deletion);
- break a privacy or legal promise (consent, analytics off, health data,
  meal photos on the phone, what deletion removes);
- get the app rejected by App Review (permission prompts and their words,
  paywall rules, the demo account, a crash on launch);
- crash a core flow (start or finish a lift or a run, log food).

Everything else (looks, words, layout, social polish, widgets, the Watch,
retired features) stays in the backlog as after-launch work. Near-duplicate
rows are merged into one check here, and each check names the backlog
headings it came from.

**The count.** 127 backlog rows became 48 checks on 29 November: 20 on the
phone, 13 in consoles and 15 an agent can prove from this repo. The rest
(824 rows) is after-launch work, and 11 were obsolete. On the owner's yes of
30 December 2026 the list also holds the App Store pages in order, ten
console settings that protect the service, a week with outside people and
what to do on release day. It now has 23 checks on the phone, 23 in
consoles, 7 for the App Store pages and 15 for an agent.

**How to use it.** Follow "In order". Tick a check here when it passes, and
tick its rows in the backlog. If you see something else, note the check and
what happened: that is a bug report. What to type into App Store Connect is
in the [submission pack](../app-store/submission-pack.md).

## In order

Day one is the United Kingdom alone, at £6.99 a month and £39.99 a year.
Book no creator, gym or press date until App Store Connect says "Pending
Developer Release".

1. **Start today, because these take weeks or wait on other people.** The
   demo account (console check 8), whose history grows a week at a time. The
   impact assessment for health data and the two Online Safety Act
   assessments, written, signed and dated before Tropos is submitted, not
   after launch. A solicitor's read of them, the Privacy Policy and the
   Terms. The ICO's data protection fee.
2. **Consoles that need no build:** checks 1 to 7, 11, 12 and 14 to 23 (19
   in the week before release), and App Store pages A1 to A5.
3. **One build.** Merge what ships, then make one TestFlight build from
   `main`. **The build you test is the build you submit.** If the app
   changes after it, make a new build and do again the checks the change
   touches.
4. **An agent runs its 15 checks again** at that build's commit.
5. **What needs the build:** console checks 8, 9, 10 and 13, and the photo
   in check 2. Send the build to Beta App Review the same day, and invite
   nobody yet.
6. **Your phone, first what could lock someone out, lose data or take
   money:** phone checks 2, 3, 9, 11, 13, 14, 16, 17, 19 and 20.
7. **Then invite about ten outside people for a week** (phone check 23), and
   do the rest of the phone list meanwhile.
8. **Submit:** A6 and A7.
9. **Release:** "Release day", below.

## Consoles

- [ ] **1. The Firebase key lets the app sign in.** Google Cloud console,
      APIs & Services, Credentials, the `AIzaSyB-` key, Website
      restrictions: add `capacitor://localhost/*`, `https://troposfit.com/*`
      and `https://www.troposfit.com/*`. Passing: all three are listed, and
      phone check 2 signs in.
      From: "The Firebase key lets the iPhone app and troposfit.com sign in".
- [ ] **2. Cloud Vision is on.** Google Cloud console, APIs & Services,
      Enabled APIs for `adaptive-fitness-af8bb`. Passing: Cloud Vision API
      is listed, the last day's functions log has no `screenPhoto.failed`
      naming `SERVICE_DISABLED`, and a profile photo set on the phone in
      Settings, Profile saves.
      From: "Photos other people see are screened for nudity".
- [ ] **3. Vertex AI keeps no copy of food photos.** Google Cloud console,
      Vertex AI. Passing: request-response logging is off for the Gemini
      model at project level, as the Privacy Policy says.
      From: "The Privacy Policy's claim about Google's retention".
- [ ] **4. Google Analytics settings.** GA4 Admin. Passing: Data
      collection, Google signals reads off; and Data streams, the web
      stream, Enhanced measurement has "Page changes based on browser
      history events" and "Site search" off. Keep a dated screenshot.
      From: "Google Analytics from the agreement on, and the setup counts";
      "Analytics carries no food name and no real address".
- [ ] **5. Resend sends cleanly and has room.** Resend, Domains: open and
      click tracking off on `troposfit.com` and `send.troposfit.com`. In
      Firestore, set `system/config.emailPostalAddress`. Passing: tracking
      is off on both, the next email's footer carries the address, and the
      plan's daily limit is above a launch day's verification, reset and
      alert mail (the free plan stops at 100 a day).
      From: "The emails a person chose"; "Security review fixes".
- [ ] **6. Firebase sign-in settings.** Firebase console, Authentication.
      Passing: Settings, User actions shows Email Enumeration Protection
      on; Sign-in method, Apple has the OAuth code flow filled in (Services
      ID, Team ID, Key ID, private key), which phone check 20 needs.
      From: "Console checks a fix depends on"; "App Review submission
      checks".
- [ ] **7. Deleted meals are purged.** Firestore console,
      `jobRuns/purgeSoftDeletedMeals`. Passing: `lastOutcome` is "ok",
      `running` is false and `lastSummary` has `failed: 0`. The index it
      needs is built (agent check 1).
      From: "Deleted meals go for good after 30 days".
- [ ] **8. The demo account.** Make the account App Review signs in with
      now, in a browser, on the preview
      (https://lemmonchess333.github.io/Maiin/), which saves to the real
      app: setup finished, email verified, following someone and in one
      Space. Then each week log two sessions, some meals and a weigh-in, so
      it holds a few weeks by the time the build is up. Only buying Monthly
      and the photo scan need the build. Passing:
      its uid is on `DISCOVERY_HIDDEN_UIDS` (deployed, agent check 2; App Store
      sandbox purchases now unlock Pro for any account, including fresh review
      sign-ups); signed in as it on TestFlight, buying Monthly opens the photo
      scan with no Pro offer, and Together, the league and Spaces are not empty.
      From: "App Review submission checks"; "Leagues, challenges and Spaces
      from the first day, filling up".
- [ ] **9. The build Apple holds.** App Store Connect, the newest
      TestFlight build, and Apple's email after the upload. Passing: no
      ITMS-91053 warning and no request for `NSUserTrackingUsageDescription`;
      Device Family reads iPhone only and the version page asks for iPhone
      screenshots only; the App Store version is the version in
      `package.json` (1.3.0 today), the same as the build's.
      From: "Privacy and consent for App Review"; "Purchases on iPad,
      iPhone-only, the paywall's prices"; "App Review submission checks".
- [ ] **10. The subscription review screenshots.** On the new build, open
      the Upgrade sheet and take one screenshot. App Store Connect,
      Subscriptions, Tropos Pro, Yearly and then Monthly, Review
      Information, Screenshot. Passing: each shows that Upgrade sheet.
      On 7 November both still showed an old paywall that promised
      "Unlimited AI food photo logging".
      From: "The trial reminder".
- [ ] **11. The App Privacy label.** App Store Connect, App Privacy,
      filled in from `docs/app-store/submission-pack.md` and
      `ios/App/App/PrivacyInfo.xcprivacy`. Passing: every type is linked
      to the user and none is used for tracking; Crash Data is there for
      app functionality; Email Address and Other Usage Data also carry
      "Developer's Advertising or Marketing"; Photos and Health and
      Fitness need no change for Cloud Vision or sleep and heart, and
      Fitness covers the runs read from Apple Health (Run31), which are
      stored with the account as every run is.
      From: "Privacy and consent for App Review"; "Crash reports from the
      phone"; "The emails a person chose"; "Photos other people see are
      screened for nudity"; "Readiness, and the Health plugin that reads
      sleep and heart".
- [ ] **12. The listing's links and questions.** App Store Connect: the
      Support URL is `https://troposfit.com/support`, the privacy policy URL
      `/privacy`, and the description's footer links `/privacy` and
      `/terms`; Regulated Medical Devices is No; the age rating is answered
      as `docs/app-store/submission-pack.md` gives it, Contests **Frequent**
      among them, then raised to 18+. Passing: each link opens signed out
      from the listing preview on the phone, with its own heading.
      From: "public Terms/Privacy URLs (launch gate)"; "troposfit.com is
      the App Store page, not the app"; "App Review submission checks".
- [ ] **13. The App Review notes.** The version page, App Review
      Information, pasted from `docs/app-store/submission-pack.md` with the
      demo account's sign-in. Read them once more beside the build. Passing:
      they name all three background modes (location, a Bluetooth heart rate
      strap, and spoken run cues), say that running workouts from Apple
      Health become runs in the account when someone turns that on, and hold
      the moderation sentence ("…restricting the account so it can't post,
      comment or follow anyone"). Phone check 13's video is ready to attach
      if asked.
      From: "A restriction stops what reaches other people"; "A Bluetooth
      heart rate sensor, and easy runs on heart rate".

The rows below were added on 30 December 2026. They are settings that
protect the service or that people meet on day one.

- [ ] **14. The database is backed up.** Google Cloud console, Firestore,
      Databases, `(default)`, Disaster Recovery, Edit: daily backup kept 14
      days, and point-in-time recovery on. Save. Then in Cloud Shell, so
      that nobody can delete the database by mistake:
      `gcloud firestore databases update --database='(default)' --delete-protection`.
      The next day, practise once: follow "Restore the database" in
      `docs/ops/undo-a-release.md`, steps 2, 3 and 6, and write there how
      long it took. Step 6 deletes the copy, which holds everyone's data.
      Passing: the page lists a finished backup, the first two read as on,
      the command said it was done, the practice is timed, and the only
      database listed is `(default)`.
      2 January 2027: the backup, the recovery and the delete protection are
      on. Left: a finished backup, then the practice.
- [x] **15. You hear about spending.** Google Cloud console, Billing,
      Budgets & alerts, Create budget: £50 a month, the whole project, email
      at 50%, 90% and 100%. It warns and stops nothing. If you add a cap as
      well, put it on Vertex AI alone, never on Cloud Functions: that would
      stop the whole app's server. Passing: the budget is in the list with
      three alerts and your address. Seen on 2 January 2027: monthly,
      alerts only, at all three, for half the amount above.
- [ ] **16. You hear when something breaks.** Google Cloud console,
      Monitoring, Alerting, Edit notification channels: add your email.
      Logs Explorer: search `resource.type="cloud_function" severity>=ERROR`,
      then Actions, Create log alert, time between notifications 1 hour,
      your email. Monitoring, Uptime checks:
      `https://troposfit.com` and `https://troposfit.com/support`. GitHub, the
      repository, Watch: Issues on, since a failed release opens one.
      Then send it a test error, from Cloud Shell:
      `gcloud logging write alert-test "Test of the error alert" --severity=ERROR --monitored-resource-type=cloud_function --monitored-resource-labels=function_name=alert-test,region=us-central1`.
      Passing: the alert's email arrives within about ten minutes, and both
      uptime checks are green. (The server also emails you at about 06:20
      UTC on a morning after a scheduled job failed, was cut off, finished
      with failures in it or stopped running. No email is not proof that all
      is well, because the email itself can fail: Firestore,
      `jobRuns/dailyJobWatch`, says when the last check finished.)
      2 January 2027: the error alert is on, and its test email arrived.
      Left: the two uptime checks, and Watch on GitHub.
- [ ] **17. Nothing reaches `main` unchecked.** GitHub, Settings, Rules,
      the `main` ruleset: turn on "Require a pull request before merging"
      (no approvals needed) and add `emulator-tests` beside `unit`.
      Settings, Environments, `production`: only `main` may deploy. Passing:
      a pull request with a red `emulator-tests` offers you no merge.
- [ ] **18. Pro can be bought and restored on a second account.**
      RevenueCat, Project settings, General, "Handling multiple app user
      IDs". "Transferring purchases seen on multiple App User IDs": choose
      "Transfer if there are no active subscriptions". Turn on "Use a
      different behavior for sandbox" and choose "Transfer to new App User
      ID" there. Passing: both read so after a reload. Phone check 16 needs
      it. With the old setting, someone whose Pro had ended could pay on a
      new account and get nothing.
- [ ] **19. The Spaces have something in them.** The week before release.
      In the app, as yourself, write two or three posts in each of the eight
      Spaces that are not races, and one in each UK race people are likely to
      open: London, Manchester, Brighton, Edinburgh and the Great North Run.
      The app has no pin button, so pin the first post of each in the
      Firestore console: `spaces`, the Space, `posts`, your post, Add field,
      twice: `pinned` and `official`, both boolean, both `true`. Passing:
      each of the thirteen opens on a pinned post marked "Tropos Team". In
      the first week look each day, and answer every first post.
- [ ] **20. The launch can be measured.** Google Analytics, Admin, Custom
      definitions: event-scoped dimensions `kind` and `purchasePlatform`,
      and the metric `daysSinceSetup`. Before release, because they do not
      fill in the past. Passing: the three are listed. From release, every
      Monday, write the week's funnel in a sheet beside App Store installs
      and RevenueCat trials: Google keeps that detail for two months.
      From: "Register the parameters".
- [ ] **21. Support answers as Tropos.** The support Gmail, Settings,
      Accounts, Send mail as: `support@troposfit.com` through
      `smtp.resend.com`, username `resend`, and make it the default. Save
      replies for cancelling, refunds (only Apple gives them), Pro not
      showing, Apple Health, deleting an account, and Apple's age check.
      Passing: a test reply arrives from support@troposfit.com.
- [ ] **22. Someone answers the reports with a deadline.** An email called
      "Intimate image report, Tropos" has to be dealt with within 48 hours.
      [Take down an image](../ops/take-down-an-image.md) says how. Practise
      it once, with a harmless picture on an account of your own. Passing:
      your phone notifies you of mail to support@troposfit.com, you have
      named who reads it when you are away, and the practice is timed on
      that page, with the picture gone from Storage.
- [ ] **23. Apple's age check.** In the UK, Apple may ask an adult to prove
      their age before an 18+ app downloads. On a UK Apple Account that has
      never confirmed it, tap Get on any 18+ app. Passing: you know what it
      asks for, and the reply in check 21 says so.

## The App Store pages, in order

What to type is in the [submission pack](../app-store/submission-pack.md).
Do A1 to A5 now. A6 and A7 wait for the build and the checks on it.

- [ ] **A1. Agreements.** App Store Connect, Business: accept Apple's newest
      licence agreement (revised 13 October 2026). Passing: no banner asks
      for anything, Paid Apps reads Active, and bank and tax read complete.
      EU trader status is needed only before the EU opens.
- [ ] **A2. Where it is sold.** The app, Pricing and Availability. Price:
      free. App Availability, Set Up Availability (Manage, if it was set
      before), Specific Countries or Regions: the United Kingdom only, and
      leave the box for future countries empty. Then untick "Make this app
      available" for Macs and "Make this app available on Apple Vision Pro".
      Save. Passing: after a reload, one country, and both boxes are empty.
      Tropos has been tried on neither.
- [ ] **A3. Age rating and app information.** The app, App Information. The
      pack's answers: Contests **Frequent**, because the league runs every
      week, Shared location Yes, Dating No, then raise it to 18+. Regulated
      Medical Devices No. The licence agreement stays Apple's standard.
      Passing: the rating reads 18+. Console check 12 has the links.
- [ ] **A4. The two subscriptions.** Monetization, Subscriptions, Tropos
      Pro, for Monthly and then Yearly. Price in the UK: **£6.99** and
      **£39.99**. Introductory offer: free for 1 week. Purchase Options,
      Edit, "Can a customer purchase multiple seats for this subscription?":
      No. Family Sharing: leave it off, since it cannot be turned off again.
      The review screenshot waits for the build (console check 10). Passing:
      both read so after a reload, and phone check 17 shows the same two
      prices.
- [ ] **A5. The App Privacy label.** Console check 11, then Publish.
- [ ] **A6. The version page.** The version is the one in `package.json`
      (1.3.0 today). Both sets of screenshots, showing the app as it looks
      now. Name, subtitle, description and keywords from the pack. The notes
      and the demo sign-in (console check 13). Both subscriptions attached
      under In-App Purchases and Subscriptions. **Manually release this
      version.** Passing: Add for Review names no missing field.
- [ ] **A7. Submit.** Choose the build the phone checks passed on, then
      Submit for Review. Passing: "Waiting for Review". Apple offers a
      phased release for updates only, so the first version goes to
      everyone in the UK when you press release.

## On the phone

- [ ] **1. First open.** Install the newest TestFlight build and open it.
      Passing: it opens on the welcome with no crash, and on a workout, run
      setup, the food camera and the Privacy, Terms and Support pages the
      close and back buttons sit fully below the clock and the Dynamic
      Island.
      From: "One inset for the notch and the home bar".
- [ ] **2. Sign up at the end of setup, three ways.** Signed out, tap Get
      started, answer setup, and on Save your plan make an account with a
      new email address. Sign out and do it again with Apple, then with
      Google, each an account that has never used Tropos. Passing: each
      builds the plan and shows the trial offer, with no error and no
      second setup, and the email's link in Mail clears Home's "Verify your
      email" notice.
      From: "Sign-up at the end of setup, then a trial offer (A6)"; "What
      `docs/LAUNCH_TODO.md` still held"; "The onboarding pass".
- [ ] **3. An existing plan survives a new setup.** Sign out, answer setup
      differently, and on Save your plan use the Apple ID from check 2.
      Passing: Home says "You already have a plan, so we kept it.", and the
      plan and its history are as they were.
      From: "Sign-up at the end of setup, then a trial offer (A6)".
- [ ] **4. The health-details agreement.** Watch for it in a new account's
      setup, and on the first open of an account made before it. Passing:
      "Your health details" shows before any body question (or once before
      Home for the older account); Not now offers Go back, Delete my
      account and Sign out; after I agree, Settings, Social & privacy shows
      "Agreed on" with today's date.
      From: "The health-details agreement, in setup and once before the
      app".
- [ ] **5. Analytics stays off until agreed, and when turned off.** Put a
      proxy app on the phone (Proxyman or Charles from the App Store, with
      its certificate trusted). Reinstall Tropos and go through setup to
      just before the health-details agreement; later turn Share usage
      analytics off and use the app, force-quit included. Passing: no
      request to `app-measurement.com` or `google-analytics.com` before
      the agreement, nor after turning it off.
      From: "Google Analytics from the agreement on, and the setup counts";
      "Share usage analytics turns Google Analytics off".
- [ ] **6. Each permission prompt, once, with its reason.** On a fresh
      install: open the food camera, save a share card's image to Photos,
      start a first run with auto-pause on, connect Apple Health, tap Add
      your runs from Apple Health on Home, and after a first workout tap
      Remind me (and pair a heart rate strap if you
      have one). Passing: each iOS prompt comes only at that moment, its
      words say why, and refusing it still lets the flow go on.
      From: "Privacy and consent for App Review"; "The one ask for
      notifications"; "Auto-pause reads the phone's motion as well as GPS";
      "Readiness, and the Health plugin that reads sleep and heart"; "Steps
      offer a change to activity level"; "Runs from Apple Health: asked
      once, then added".
- [ ] **7. The AI question.** On a Pro or trial account that has never been
      asked, take a meal photo in Food. Passing: "Send food to Google for
      analysis?" shows over the scanner and Allow analyses that photo; on a
      second fresh account, Not now leaves the photo tabs saying "AI
      analysis is off".
      From: "Privacy and consent for App Review".
- [ ] **8. AI food scan and a typed meal.** On a Pro account that said yes:
      scan a plate, scan a crowded plate of six or more foods, pick a large
      photo from the library, then type "2 eggs and toast". Passing: each
      comes back within a few seconds with every food and its calories and
      macros, never "AI service error" or "Couldn't reach the server".
      From: "The food scan's model (Ship1)"; "Scan failure beat + no-food
      prompt contract".
- [ ] **9. Food logged offline.** Turn on Airplane Mode, open Food's camera
      and tap the shutter, then type "2 eggs and toast" and save. Passing:
      the camera says you're offline and offers Type it instead, and after
      Airplane Mode goes off and the app reopens the meal is there, once.
      From: "Scan failure beat + no-food prompt contract".
- [ ] **10. Meal photos stay on the phone.** Scan a meal, then look in
      Photos, in Files, and in Settings, your name, iCloud, Manage Storage,
      Backups, this iPhone. Passing: the photo is in neither app, and
      Tropos's backup does not grow by it.
      From: "Meal photos moved to the device (Food9)".
- [ ] **11. A lift saves, online and offline.** Finish and save a lift
      online. Then finish one in Airplane Mode, force-quit before it syncs,
      reopen online and tap Retry sync. Passing: the first reads Saved; the
      second ends on Saved with Done, never "Needs attention"; History
      lists each workout once.
      From: "Finishing a lift and checkout as one state each".
- [ ] **12. A first run, and location.** On a fresh install, open Run and
      tap a tile. Then set Settings, Tropos, Location to Never and tap a
      tile again. Last, open a run's card and leave for the home screen
      without starting. Passing: iOS asks for location at the tap and the
      countdown starts; with location off the app says "Location is off
      for Tropos" and still offers a run without GPS; after leaving, the
      location arrow goes within a few seconds and no blue background pill
      shows.
      From: "A run asks for location, and says when it is off"; "Run
      start: the clock waits for the first good fix"; "The GPS warms on the
      run setup screen".
- [ ] **13. A real run with the phone locked.** Outdoors, with auto-pause
      and audio cues on, start a run, lock the phone for 1 to 2 km, stand
      at a crossing for a minute, tap Pause while auto-paused, Resume, and
      run on. Lock the phone again and, at the end, stand until auto-pause
      stops the clock with the phone still locked; unlock and, without
      moving, tap End and finish. Passing: a split is spoken while the
      phone is locked, no straight-line jump across the locked stretch,
      believable split paces, the clock stopped while you stood, no time
      counted twice, the clock after unlocking shows the whole run (the End
      dialog offers Save, not a too-short Discard), and the saved run
      matches the summary. Film this run, with the sound of a spoken split
      on the locked phone (and a strap if you have one), and keep the video
      for App Review's background-modes question.
      From: "Run recording: pauses, each fix's own time, smoothed climb";
      "A pause while the run is already paused"; "A run that ends
      auto-paused with the screen locked"; "App Review submission checks".
- [ ] **14. Privacy zones hide home.** Add a privacy zone round home, run
      5 km or more from home and back, and share it publicly. Then run a
      short one and turn on Airplane Mode before tapping Finish. Passing:
      the post's map and its troposfit.com page start and end away from the
      door, with a gap at the zone; the offline run says the zones couldn't
      be checked, and Retry online saves it once with the zone cut.
      From: "Maps on run cards"; "A shared post's public page"; "Privacy
      and consent for App Review".
- [ ] **15. Report and block.** From a second account on a small phone,
      open a post's comments, tap ⋯ on the first account's comment, report
      it with a note, then block the first account. Passing: the form
      scrolls to Submit; within a minute "New report: …" reaches
      support@troposfit.com with a link that opens the moderation queue, and
      as yourself Settings, Support & legal, Moderation queue shows it too.
      One more, sent as "Suicide or self-harm": its email says urgent and it
      is first in the queue;
      after the block, each account's posts and comments are gone for the
      other and the profile reads "This profile isn't available". Signed out,
      Support's "Report by email" opens a new email to
      support@troposfit.com with the questions already in it.
      From: "User content moderation for App Review 1.2"; "Blocking both
      ways".
- [ ] **16. Buy Pro in sandbox, restore it, let it lapse.** Do console
      check 18 first: without it, Restore on a second account is refused.
      Then, signed in as your own account with a sandbox Apple ID, finish
      setup to the trial offer and start the trial. Tap Restore on a second
      new account with the same Apple ID, and wait for the sandbox
      subscription to lapse (a few minutes). Passing: Apple's sheet opens
      and Pro is on at once (a photo scan works), the Pro card shows "Free
      trial until …" with the last day to cancel, Restore turns Pro on, and
      after the lapse the account reads Free. While account A's Pro is still
      running, sign in as account B on the same Apple Account and tap Restore,
      then Buy: Pro either moves to B, or the page says it belongs to another
      Tropos account, and it never says the purchase failed. Back as A, delete
      and reinstall the app and tap Restore: Pro comes back. A purchase on a
      fresh account
      not on `REVENUECAT_SANDBOX_UIDS` also unlocks Pro (only web/Play
      sandbox links require the allow-list).
      From: "Sign-up at the end of setup, then a trial offer (A6)";
      "RevenueCat server side"; "The trial reminder"; "Finishing a lift and
      checkout as one state each".
- [ ] **17. Prices and the trial match Apple's sheet.** Open Pro and the
      Pro sheet with a UK sandbox Apple ID, then with a US one, then with
      one that has already used the trial. Passing: the UK one reads £6.99 a
      month and £39.99 a year; the US one is in dollars with no £; each
      matches Apple's sheet; the used ID sees no "7 days free" and a fresh
      one does.
      From: "Purchases on iPad, iPhone-only, the paywall's prices".
- [ ] **18. On an iPad.** Install the TestFlight build on an iPad.
      Passing: it runs in an iPhone-sized window with nothing cut off on
      Home, a sheet, run setup and the Pro page; Pro shows Restore and
      "Manage or cancel in your Apple Account subscriptions", and Start
      opens Apple's sheet, never a web page.
      From: "App Review submission checks"; "Purchases on iPad,
      iPhone-only, the paywall's prices".
- [ ] **19. Password, email and reset.** On an email account, Settings,
      Account, Sign-in & security: change the password, sign out and sign
      in with it; change the email and tap the link sent to the new
      address; then sign out and use Forgot password. Passing: only the new
      password works, the address changes only once the link is tapped,
      sign-out goes straight to Login, and the reset link sets a new
      password on Firebase's page, not the website.
      From: "What `docs/LAUNCH_TODO.md` still held"; "troposfit.com is the
      App Store page, not the app"; "Signing out clears the device's copy".
- [ ] **20. Delete an account, Apple included.** Do this last. With a
      disposable Apple ID, make an account, scan two meals, then Settings,
      Account, Delete account and confirm with Apple. Sign up again on the
      same phone with a new account. Passing: the account is deleted,
      Settings, Apple ID, Sign in with Apple no longer lists Tropos, and
      Food shows none of the old meal photos. Needs console check 6.
      From: "App Review submission checks"; "Meal photos moved to the
      device (Food9)".
- [ ] **21. Heat safety on an iPhone run.** Added 1 December 2026: until
      then no iPhone run read the weather, so no heat warning ever showed
      there. With location allowed for Tropos, open a run's setup. Then, on
      a hot day (or with the phone somewhere hot, for example 30 °C at 60%
      humidity), tap Start run on Home for a planned tempo. Passing: the
      setup shows the weather strip and "Weather data from MET Norway"; on
      the hot day the run page opens on the tempo's card with "Hot today"
      and "Adjust for heat", and on a day over 180 °F T+DP "Too hot to run
      hard". With location set to Never, no strip, no prompt, and the run
      still starts.
      From: "The weather in the app at all"; "A hot-day run, no strap";
      "An extreme day".
- [ ] **22. The tab bar gets you everywhere.** Added 19 December 2026: on
      iPhone the tabs are now the system's own bar, drawn over the page, so
      a sheet's buttons could sit under it. Tap each of the five tabs, then
      log a meal from Food's sheet, start and finish a lift, and open a
      run's setup. Passing: every tab opens its page; every sheet, dialog
      and full-screen view opens over the bar, never under it, with its
      buttons tappable; the bar is back when each closes; and the last
      row of a long page scrolls fully clear of it.
      From: "The iPhone's own tab bar".
- [ ] **23. A week with about ten outside people.** Added 30 December 2026.
      People who did not build it: lifters, runners and some who do both, on
      the build you will submit. App Store Connect, TestFlight: fill in Test
      Information, send the build to Beta App Review as soon as it exists,
      and invite by name, not with a public link, once your own checks in
      step 6 have passed. What to ask, and when, is in `docs/ios-release.md`,
      "The first week on TestFlight". Passing: a week has gone by, each has
      saved a session and opened the app the next Monday, and nothing on the
      stop list is open: a crash, a blocked sign-in or save, lost data, a
      privacy leak or a safety fault. Everything else waits for an update.

## Release day

Start in the morning, on a day you are free, when App Store Connect says
"Pending Developer Release". Merge nothing else that day.

- [ ] **Before you press it.** The test error of console check 16, sent
      again, still emails you, and Firestore, `jobRuns/dailyJobWatch`, says
      its check finished this morning. The support inbox is open. The
      moderation page opens in a browser, signed in:
      https://lemmonchess333.github.io/Maiin/admin/moderation
      (troposfit.com does not have it). The Spaces of console check 19 have
      their posts.
- [ ] **Release.** App Store Connect, the version, Release This Version. It
      can take up to a day to appear.
- [ ] **The store page.** Open its link signed out, on a phone. Passing: the
      In-App Purchases list says £6.99 and £39.99, and the age is 18+.
- [ ] **Install it** on a phone that has never had Tropos, and finish setup.
- [ ] **Buy Pro with a real card.** Passing: Pro opens at once. Then cancel
      it: Settings, your name, Subscriptions.
- [ ] **Turn the website over.** GitHub, Settings, Secrets and variables,
      Actions, Variables: `APP_RELEASED` = `on`. Then Actions, **Deploy
      production**, Run workflow. ("Deploy to Firebase Hosting" cannot be run
      by hand, and changing the variable alone does nothing.) Passing:
      troposfit.com no longer says "Not on the App Store yet", and its badge
      opens the store page. The run releases the server and the rules again
      too, from what is on `main`.
- [ ] **Close the test.** App Store Connect, TestFlight: remove the outside
      testers and expire their builds, because Pro costs nothing in
      TestFlight. Email them the store link: same sign-in, everything is
      kept, and Pro is now a real trial.
- [ ] **Look again** that evening and the next morning: the inbox, the
      moderation page, the error emails, the Spaces, and the store's reviews.

**If something breaks:** [undo a release](../ops/undo-a-release.md).

### If Apple says no

Nothing is lost, and you can send it again.

1. Read which guideline it names, word for word, in App Store Connect, App
   Review.
2. If they misunderstood, reply there, with a picture or the video.
3. If they are right, fix it and submit again. A fault in the words needs no
   new build. A new build needs the checks the change touches.
4. Appeal last. Apple allows one appeal for each rejection.

Apple reviews half of all submissions within a day and nine in ten within
two. Tell nobody a date before it is approved.

## After release

- **Creators, gyms and clubs:** nobody gets Pro, a code or money before they
  agree by email to start each post with "Ad", say they get Pro free, give no
  figures for weight lost, make no medical or injury claims, and fix or
  remove a post when asked. Look at each post the day it goes up, and keep a
  list with a screenshot. Never offer anything for an App Store rating.
- **iPhone Duo screenshots before April 2027,** when Apple starts asking for
  them: 1398 x 2034 and 2007 x 2853. The frames are not in
  `e2e/screenshots/app-store.capture.spec.ts` yet.
- **Before the EU opens:** trader status, an EU representative, and the EU
  part of the [breach plan](../legal/breach-plan.md). Before the US: the
  Texas question below, and the FTC part.
- **Library updates once a week.** The automatic merge of them has failed
  since 3 December, and every merge is a release: one session a week lands
  them by hand, and the workflow can go.
- **A second Firebase project to try releases on,** with made-up accounts:
  about a day's work, and the best next step for the server. Every merge
  goes straight to the live one today.

## Proven by an agent

**To be run again before launch.** The newest proof below is of 14 December,
at `439cad4f1`. The redesign, the new training weeks and later server
releases came after it. The ticks stand for those commits, not for the build
you will submit: step 4 of "In order" runs all 15 at that build's commit and
writes the date here.

Each was checked on 29 November 2026 against `origin/main` at 5ad8f703,
the GitHub Actions logs and the unit suites. Nothing under `functions/`,
`firestore.rules` or `storage.rules` has changed since the last full
release (5f634f30), so the deployed backend is the code tested here. The
live site (troposfit.com) and Google's APIs could not be reached from the
agent's container, so nothing here was read from them.

**Re-proven on 30 November 2026** against `origin/main` at 19e0a15, after
63 commits since 5ad8f703 (setup asking the sport first and revealing the
plan, about twenty plan-engine files, the welcome's photographs, two server
files). Every check still holds; what changed in each is below its
evidence, and the rest rerun as they were:

- **1 and 2.** The last server change shipped in Deploy production run
  46275255453 (29 Nov, 22bfff8): both rule sets read back, "all configured
  indexes READY and retention TTL policies ACTIVE", the deployed function
  source verified, and `functions/.env` written with all six settings (two
  sandbox uids and one hidden uid). Nothing under `functions/`,
  either rules file, the indexes or `firebase.json` has changed since.
- **3.** Deploy iOS run 46312636700 (29 Nov, 267422c, TestFlight standard):
  `CONNECTED_TRAINING_PILOT: false`, "Verified a standard build: no Watch
  app, the gate off and the short Health text" (the Watch target compiles
  but is not archived), production APNs entitlements verified, the
  RevenueCat key set, `MARKETING_VERSION = 1.2.0`, and no Facebook package
  among the resolved ones (the four "Facebook" lines are Firebase
  Authentication's own provider sources, as on 23 Nov). iOS native compile
  run 46468744358 (30 Nov, ab7de73) launched the standard build on two
  simulators, and nothing under `ios/` or the iOS workflow has changed since
  267422c. Today's setup and welcome changes are in no TestFlight build yet:
  the phone checks need a build made from 19e0a15 or later.
- **4.** Firebase Emulator Tests run 46464600794 on main (ab7de73) passed
  "Run firestore.rules tests" and "Run storage.rules tests"; neither rules
  file has changed since 5ad8f703.
- **5 to 8, 13 and 14.** The twelve server suites cited, with the two changed
  server files' own (`weeklyReviewEmail`, `performanceEngine`), pass: 291
  tests. `STORAGE_PREFIX_TEMPLATES` still lists `route-maps/`,
  `post-photos/` and `space-photos/`.
- **9.** Setup now asks the sport first, and the year of birth stays on every
  sport's path (`onboardingFlow`). A new test in `Onboarding.test.tsx`
  ("refuses a year of birth under 18 on the numbers screen and at Start my
  plan", for lifting, running and both) types the numbers with a year 17
  years back, sees the message and Continue held, sees an adult's year let
  it on, and sees Start my plan send nothing; with the year's check removed
  from setup it fails for all three. `age.test.ts` passes, `AGE_YEARS` is
  still 18 on both sides and the Terms still say 18.
- **10.** The sport question now comes before the agreement. Setup's step
  events go through `logAnalyticsEvent`, which drops anything sent before
  the line (it delivers nothing until the line sets `deliver`; nothing is
  queued), so a step viewed before the agreement is never sent. The three
  cited suites pass and `Info.plist` still sets
  `FIREBASE_ANALYTICS_COLLECTION_ENABLED` to false.
- **11.** The ten cited suites, `raceLongRunCheck.sim.test.ts` now under
  `src/features/program/__tests__/sim/`, and `raceLongRunCheck.test.ts`
  pass: 243 tests.
- **12 and 15.** Their suites pass; no file they rest on changed.

**Re-proven on 14 December 2026** against `origin/main` at `439cad4f1`, after
174 commits since `19e0a15` (security hardening, Firestore/Storage rules
updates, UK GDPR Privacy Policy #3408, App Store submission pack #3418,
owner-only follow list tests #3154, Watch/widget parity #3840, daily fixes
#3842, UX decisions #3844, map-backed Run launch cockpit #3845, nightly axe
and large-text fixes #3846). Every check still holds:

- **1 and 2.** The latest backend deployment, Deploy production run
  `48393411792` (9 Dec, `33aea6a14`), succeeded on `firestore / deploy`
  ("Verified: all configured indexes READY and retention TTL policies
  ACTIVE"), `storage / verify` + `storage / deploy` (`food-photos/` closed
  with `allow read, write: if false`), and `functions / deploy`
  (`functions/.env` written with all six settings: `ADMIN_UIDS`,
  `MODERATION_ALERT_EMAIL`, `RESEND_FROM`, `PUBLIC_APP_BASE_URL`,
  `REVENUECAT_SANDBOX_UIDS`, `DISCOVERY_HIDDEN_UIDS`). Only `firebase.json`
  hosting rewrites (deployed live in run `49179265606` on `439cad4f1`) and a
  devDep `vitest` bump in `functions/package*.json` changed since `33aea6a14`.
- **3.** Deploy iOS to TestFlight run `48806244852` (11 Dec, `20f06b3`, build
  1.2.0 (28)): `CONNECTED_TRAINING_PILOT: false`,
  `WATCH_RUN_RELEASE_ENABLED=NO`, `MARKETING_VERSION = 1.2.0`,
  `VITE_REVENUECAT_IOS_KEY` set, production APNs entitlements verified, and
  `AnalyticsWithoutAdIdSupport` in `ios/App/CapApp-SPM/Package.swift`.
  iOS native compile run `49168587099` (13 Dec) passed `simulator-build`.
  Note: cut a fresh standard TestFlight build from `main` before running the
  phone checks so the binary includes `#3838`–`#3846`, `#3154`, `#3408`, and
  `#3418`.
- **4.** Firebase Emulator Tests run `49179265626` on `main` (`439cad4f1`)
  passed `emulator-tests` (Firestore + Storage rules, including
  `firestore.followRequests.rules.test.ts` from `#3154`) and
  `signed-out-specs`.
- **5 to 15.** All **210 Cloud Functions unit suites (3,685 tests)** and all
  **27 client launch-gate suites (785 tests)** — including `age`,
  `Onboarding`, `analyticsProvider`, `Food.pantryAnalytics`,
  `analyticsHealthFigures`, `purchaseProvider`, `gpxImport`,
  `postPhotoUpload`, `imageEncode`, `appStoreListing`,
  `iosPrivacyDeclarations`, `legalCopyClaims`, `publicLegalRoutes`,
  `followListsClosed.cross`, `racePlanSafetySweep` (5,824 scenarios),
  `layOutWeek.sim` (50 seasons), `ultraTrailPlans`, `rollingSessions`,
  `baseStridesAndPickUps`, `overlapModel`, `raceRecovery`, `taperCap`,
  `useProgramLayoffWiring`, `raceLongRunCheck` + `sim` — passed locally
  (`0 failed`).

- [x] **1. The server is what main says.** Passing: the last release that
      ran the backend chain is green, with both rule sets deployed and read
      back, every index READY and every TTL policy ACTIVE, and the
      functions' deployed source verified; and Storage closes
      `food-photos/` to every read and write.
      From: "Deleted meals go for good after 30 days"; "Legacy meal photos
      in Storage".
      Evidence: Deploy production run 46192983325 (28 Nov, 5f634f30):
      "Verify active Firestore Rules source", "Verify active Storage Rules
      source", `verify-firestore-readiness.py` ("all configured indexes
      READY and retention TTL policies ACTIVE", `meals`/`deletedAt` among
      them) and "Verify deployed function source" all green. The two
      releases since skipped the backend, and `git diff 5f634f30 5ad8f703`
      touches nothing under `functions/` or either rules file.
- [x] **2. The server's settings are set.** Passing: the release writes
      every moderation, email, sandbox and discovery setting into the
      functions.
      From: "TestFlight from the API key, function settings on GitHub, the
      status bar"; "RevenueCat server side"; "Following fills on follow,
      and the App Review account kept out of discovery".
      Evidence: the same run's "Write functions/.env from repository
      variables" step wrote ADMIN_UIDS, MODERATION_ALERT_EMAIL
      (support@troposfit.com), RESEND_FROM (Tropos
      <no-reply@troposfit.com>), PUBLIC_APP_BASE_URL,
      REVENUECAT_SANDBOX_UIDS (two uids) and DISCOVERY_HIDDEN_UIDS (one
      uid, the second sandbox uid). Whether that uid is the demo account
      is console check 8.
- [x] **3. The iPhone build is the standard one, and it starts.** Passing:
      no Watch app, connected training off, push entitlements, the
      RevenueCat key, the package version, no Facebook SDK, and a launch
      on a simulator.
      From: "Standard and pilot iOS builds"; "Privacy and consent for App
      Review".
      Evidence: Deploy iOS run 45095398546 (23 Nov, build 1.2.0 (21)):
      `CONNECTED_TRAINING_PILOT: false`, the archive holds App.app alone,
      "Verified a standard build: no Watch app, the gate off and the short
      Health text", "Verified signed app contains production APNs
      entitlements", `VITE_REVENUECAT_IOS_KEY` set, `MARKETING_VERSION=1.2.0`
      (`package.json`), no Facebook SDK among the resolved packages,
      Crashlytics symbols uploaded; the analytics plugin uses
      `AnalyticsWithoutAdIdSupport` (`ios/App/CapApp-SPM/Package.swift`).
      iOS native compile run 46190824058 (28 Nov) launched the standard
      build on two simulators.
- [x] **4. The rules keep private things private.** Passing: a
      followers-only post is refused to a non-follower and across a block;
      a direct follow to someone who never turned approval off is refused;
      nobody lists a person's photo folders or writes another person's maps
      or post photos; a photo of 7 MB or more is refused; no client reads
      or writes a shared card.
      From: "Follow approval"; "Meal photos moved to the device (Food9)";
      "Maps on run cards"; "Photos on posts"; "Second-review follow-ups";
      "A shared card's own page".
      Evidence: Firebase Emulator Tests run 46192983346 on main (5f634f30)
      passed "Run firestore.rules tests" and "Run storage.rules tests",
      which hold each of those cases (`firestore.rules.test.ts`,
      `firestore.followRequests.rules.test.ts`,
      `firestore.sharedCards.rules.test.ts`, `storage.rules.test.ts`).
- [x] **5. Deleting an account takes everything.** Passing: the deletion
      sweeps segments and segment efforts, route maps, post photos, Space
      photos, shared cards and invite codes, beside the rest.
      From: "Segments: timing runs, and who sees a board"; "Maps on run
      cards"; "Photos on posts"; "A shared card's own page".
      Evidence: `accountDeletion.test.js`, `accountDeletionComplete.test.js`
      and `accountDeletionSubcollections.test.js` pass (functions vitest,
      29 Nov), and `STORAGE_PREFIX_TEMPLATES` in `functions/accountDeletion.js`
      lists `route-maps/`, `post-photos/` and `space-photos/`.
- [x] **6. The word filter removes a post edited to objectionable text.**
      Passing: the post goes, with its likes and comments.
      From: "User content moderation for App Review 1.2".
      Evidence: `spacePostModeration.test.js` ("catches an edit that makes a
      clean post objectionable", "removes the likes and comments under a
      removed post") and `objectionableText.test.js` pass.
- [x] **7. Nothing reaches a person across a block.** Passing: no push
      across a block or from a restricted sender, and the block check fails
      closed.
      From: "Pushes from people, and props once a day".
      Evidence: `socialPushTrigger.test.js` ("sends nothing across a block,
      from a restricted sender, or for a switch turned off") and
      `blockGuard.test.js` ("FAILS CLOSED when the block lookup errors")
      pass.
- [x] **8. A post's public page shows only public posts.** Passing:
      followers-only, private, flagged, deleted and restricted posts answer
      as not there; a run's line loses its first and last 400 m and what is
      inside the author's privacy zones; every page is noindex.
      From: "A shared post's public page"; "troposfit.com is the App Store
      page, not the app".
      Evidence: `publicPost.test.js` passes ("answers a %s post as one that
      does not exist" for eight cases, "leaves out what is inside the
      author's privacy zones", "asks search engines not to index a post's
      page, whatever it shows"). The live page is phone check 14.
- [x] **9. Nobody under 18 gets through setup.** Passing: setup refuses a
      year of birth less than 18 years ago, and the server holds the same
      line.
      From: "The year of birth replaces the age range" (its under-16 row is
      superseded by the 18 line).
      Evidence: `src/lib/__tests__/age.test.ts` ("takes this year less 18,
      and refuses the year after") passes; `AGE_YEARS` is `{ min: 18 }` in
      `src/lib/bodyMetrics.ts` and `functions/profileSanitizer.js`, and the
      Terms say 18.
- [x] **10. Analytics waits for the agreement and stops when turned off.**
      Passing: no analytics loads or sends before the agreement line, off
      stops it on the web and on the iPhone, and pantry events carry no
      food name or id.
      From: "Share usage analytics turns Google Analytics off"; "Google
      Analytics from the agreement on, and the setup counts"; "Analytics
      carries no food name and no real address".
      Evidence: `analyticsProvider.test.ts` ("on the web, loads nothing and
      sends nothing until the line is shown", "on iPhone, keeps the native
      SDK off until the line is shown", "a device that turned it off sends
      nothing and loads no web analytics at launch"),
      `Food.pantryAnalytics.test.tsx` and `analyticsHealthFigures.test.ts`
      pass; `Info.plist` sets `FIREBASE_ANALYTICS_COLLECTION_ENABLED` to
      false. Phone check 5 is the device half.
- [x] **11. The plan's safety rails hold.** Passing: long runs climb one
      rung a week and nothing follows race day; an ultra plan's week grows
      by 15% at most; a new runner gets no hard session before a 40-minute
      run; race week rests the lifts before the race; the lift the day
      before a long run is an upper session; a race is followed by rest
      days; a runner back from a break gets a re-entry week.
      From: "The session library in plans with no race date"; "The lifting
      system, Lift4"; "The plan moves on with the day while the app stays
      open"; "No heavy legs the day before an ultra's back-to-back"; "A
      race block capped, with a rolling base before it"; "Coming back after
      a break is one check for both sports".
      Evidence: `racePlanSafetySweep.test.ts` (5,824 scenarios),
      `ultraTrailPlans.test.ts`, `rollingSessions.test.ts`,
      `baseStridesAndPickUps.test.ts`, `layOutWeek.test.ts`,
      `overlapModel.test.ts`, `raceRecovery.test.ts`, `taperCap.test.ts`,
      `useProgramLayoffWiring.test.ts` and `raceLongRunCheck.sim.test.ts`
      pass. The device rows they summarise stay in the backlog.
- [x] **12. The iPhone app buys only through Apple.** Passing: an iPhone or
      iPad running the app buys through the App Store, never a web
      checkout, and no client code reaches Stripe.
      From: "Purchases on iPad, iPhone-only, the paywall's prices".
      Evidence: `purchaseProvider.test.ts` ("is true on an iPad in the iOS
      app", "a purchase goes to the App Store, not Stripe") passes, and
      `src/lib/purchaseProvider.ts` has no Stripe Checkout path.
- [x] **13. What the server and the importer touch is kept.** Passing: the
      daily race sweep keeps a race still ahead, and the importer refuses a
      ride and saves a run.
      From: "Race plans the rollover dropped end on the server"; "A cropped
      run, and only runs imported".
      Evidence: `dailyRaceReconciliationSweep.test.js` ("keeps a successor
      race that is still ahead", "leaves a plan that still exists to L1, L3
      and L4") and `gpxImport.test.ts` ("refuses a GPX ride, and says it is
      one", "writes a canonical run document") pass.
- [x] **14. Unsubscribe works in one tap.** Passing: the link's page asks
      and changes nothing, its button turns both emails off, and a mail
      app's one-click unsubscribe works with no sign-in.
      From: "The emails a person chose".
      Evidence: `emailUnsubscribe.test.js` passes ("opened, asks with one
      button and changes nothing", "its button turns both emails off",
      "works from a mail app's one-click POST, with no cookie or sign-in").
- [x] **15. Post photos leave the phone without their location.** Passing:
      every post photo is redrawn through one canvas encoder before it is
      uploaded, which keeps the pixels and nothing else.
      From: "Photos on posts".
      Evidence: `postPhotoUpload.test.ts` ("encodeJpeg is the one encoder")
      and `imageEncode.test.ts` pass. Reading a downloaded file's metadata
      on a device stays in the backlog.

## Owner calls, not checks

These came up in the triage. None is a pass or a fail, so none is above.

- A lawyer reads the Privacy Policy and the Terms ("What
  `docs/LAUNCH_TODO.md` still held"), and the assessments in step 1.
- The postal address the Terms, Support and support replies give.
- Texas SB 2420: whether Tropos must read Apple's Declared Age Range API
  for accounts in Texas ("App Review submission checks"). It waits until
  Tropos is sold in the US.
- Who the "trader" is under the UK subscription rules, before January 2027
  ("The trial reminder").
- Account deletion leaves the RevenueCat subscriber record ("RevenueCat
  server side", "Not built, decide later").
- The dips form pictures have not had a coach's review ("Supplied
  form-card frames").
- No one can run `otool -L` on the built app without a Mac. The app picks
  the analytics plugin's no-ad-ID trait, but Firebase's Google Ads
  conversion package still resolves in the build log, so whether it links
  is unknown ("Privacy and consent for App Review").
