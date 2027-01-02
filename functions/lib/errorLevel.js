const { format } = require("node:util");
const { logger } = require("firebase-functions/v1");

/**
 * Give what `console.error` writes the level Cloud Logging files it under.
 *
 * A 1st-gen function's plain `console.error` line reaches Cloud Logging with
 * no level at all, and an object too long for one line arrives as several
 * entries. The owner's error alert watches `severity>=ERROR`, so it heard
 * `logger.error` and never the failures written the other way: a meal scan,
 * the last step of setup, a payment event, a counter.
 *
 * Only `console.error` changes. `firebase-functions/logger/compat` would
 * also wrap `console.warn`, and turn the one warning written as JSON
 * (`payment_event_missing_provider_event_id`, filtered by its key) into
 * text. The whole line goes in the message, rather than through
 * `logger.error`, which drops a detail object's own `message`.
 */
function giveConsoleErrorsTheirLevel() {
  console.error = (...args) => {
    logger.write({ severity: "ERROR", message: format(...args) });
  };
}

module.exports = { giveConsoleErrorsTheirLevel };
