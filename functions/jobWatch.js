// Each morning, an email to the owner when a scheduled job failed, finished
// with failures, was cut off or has stopped running (lib/jobWatch.js).
// Nothing is sent when every job is well, nor when the email cannot be sent:
// that leaves an error line, which the log alert catches.
//
// 1st-gen, like every export here: firebase-functions/v1.
const functions = require("firebase-functions/v1");
const { defineSecret } = require("firebase-functions/params");
const admin = require("./lib/adminSdk");
const { SCHEDULED_CAP } = require("./lib/runtimeCaps");
const { recordJobRun } = require("./lib/jobRuns");
const { watchJobs } = require("./lib/jobWatch");
const { alertRecipient } = require("./lib/reportAlert");
const { sendViaResend } = require("./email/accountEmails");

// Already provisioned and bound elsewhere; defineSecret registers by name.
const RESEND_API_KEY = defineSecret("RESEND_API_KEY");

// 06:20 UTC: after the night's jobs, and more than an hour from any job
// that runs once a day or once a week.
exports.dailyJobWatch = functions
  .runWith({ ...SCHEDULED_CAP, secrets: [RESEND_API_KEY] })
  .pubsub.schedule("20 6 * * *")
  .timeZone("Etc/UTC")
  .onRun(() =>
    recordJobRun(admin.firestore(), "dailyJobWatch", () =>
      watchJobs({
        firestore: admin.firestore(),
        sendEmail: sendViaResend,
        to: alertRecipient(),
      })
    )
  );
