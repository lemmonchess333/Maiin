#!/usr/bin/env bash
# Runs one Maestro flow (e2e/ios/*.yaml) on the booted iPhone Simulator for
# .github/workflows/ios-screens.yml, and copies the frames it took into
# "$OUT/frames". Maestro writes each takeScreenshot under its test output
# folder; the flows name their frames "NN-what.png", which is how they are
# told apart from the screenshot Maestro takes itself when a step fails
# (kept in "$OUT/maestro/<flow>/" with its logs).
#
# Maestro is stopped after FLOW_SECONDS (15 minutes), inside the step's own
# limit: a step the runner stops ends this script too, and with it the
# frames already taken (run 50921905813).
#
#   SIM_UDID=… OUT=… bash scripts/ios/maestro-flow.sh e2e/ios/signed-out.yaml
set -uo pipefail

flow="$1"
: "${SIM_UDID:?the Simulator to drive}"
: "${OUT:?the output folder}"
name=$(basename "$flow" .yaml)
logs="$OUT/maestro/$name"
mkdir -p "$logs" "$OUT/frames"

# macOS has no `timeout`; the alarm outlives the exec and ends the command.
within() {
  perl -e 'alarm shift; exec @ARGV' "$@"
}

status=0
within "${FLOW_SECONDS:-900}" maestro --udid "$SIM_UDID" test \
  --format junit --output "$logs/report.xml" \
  --test-output-dir "$logs" \
  --debug-output "$logs/debug" \
  "$flow" || status=$?

copied=0
while IFS= read -r -d '' frame; do
  cp "$frame" "$OUT/frames/"
  copied=$((copied + 1))
done < <(find "$logs" -type f -name '[0-9][0-9]-*.png' -print0)
echo "$name: $copied frames, Maestro exit $status"
if [ "$status" -ne 0 ]; then
  # What was busy, the screen it stopped on, what the step that failed was
  # waiting for, and what Maestro could see (all bounded: a busy web view
  # can take minutes to describe).
  echo "Busiest processes:"
  ps -Ao pcpu,etime,comm -r | head -n 12
  within 60 xcrun simctl io "$SIM_UDID" screenshot "$logs/stopped-on.png" || true
  log=$(find "$logs" -name 'maestro.log' | head -n 1)
  [ -n "$log" ] && tail -n 60 "$log"
  within 180 \
    maestro --udid "$SIM_UDID" hierarchy > "$logs/hierarchy.json" 2> "$logs/hierarchy.err" || true
fi
exit "$status"
