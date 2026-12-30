"use strict";
/**
 * The performance engine's aggregate over documents as they are saved.
 *
 * In production each document is read through WINDOW_READS, which keeps a
 * few plain values of it, and `aggregateWindow` adds those up. A test of the
 * aggregate that starts from saved documents goes through both.
 */
const aggregateSaved =
  ({ aggregateWindow, WINDOW_READS }) =>
  (start, end, workouts, runs, meals, bodyweightLogs, ...rest) => {
    const rows = (name, docs) =>
      docs.map((doc) => WINDOW_READS[name].take(doc)).filter(Boolean);
    return aggregateWindow(
      start,
      end,
      rows("workouts", workouts),
      rows("runs", runs),
      rows("meals", meals),
      rows("bodyweightLogs", bodyweightLogs),
      ...rest
    );
  };

module.exports = { aggregateSaved };
