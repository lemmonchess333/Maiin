#!/bin/bash
# The fast checks on this branch's change, for the end of an agent's turn
# (`.claude/hooks/on-stop.sh`) or by hand: about 90 seconds, against the
# quarter of an hour `npm run verify` takes.
#
# It looks only at what changed against main (committed or not), runs every
# check that change calls for, side by side, and ends with a list of what
# failed. A change to docs alone has nothing to check. It works from a fresh
# clone.
#
#   types   tsc -b
#   lint    ESLint on the changed files
#   unit    the changed tests, the tests beside the changed files, and the
#           tests that scan the whole codebase for a banned pattern
#   server  functions/ still parses
#
# Left to `npm run verify` before a push, and to CI: the full unit suite,
# the build and its size limits, import cycles, form art, the Firestore
# emulator suites and every browser test. Passing here is not a reason to
# push.
set -uo pipefail
cd "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)" || exit 1

base=$(git merge-base HEAD origin/main 2>/dev/null || git rev-parse HEAD)
changed=$(
  {
    git diff --name-only --diff-filter=d "$base"
    git ls-files --others --exclude-standard
  } | sort -u
)
pick() { printf '%s\n' "$changed" | grep -E "$1" || true; }

web=$(pick '^(src|scripts|e2e)/.*\.(ts|tsx|css)$|^[^/]+\.(ts|json)$|^index\.html$')
lintable=$(pick '^(src|scripts|e2e)/.*\.tsx?$')
server=$(pick '^functions/.*\.js$')
if [ -z "$web$server" ]; then
  echo "check: no code changed against main"
  exit 0
fi

if [ ! -x node_modules/.bin/vitest ]; then
  echo "check: installing dependencies"
  npm ci --no-audit --no-fund --loglevel=error || exit 1
fi

# The tests that hold the whole codebase to a rule, so a change anywhere can
# break one.
scans=(
  src/styles/__tests__
  src/lib/__tests__/designSystemInvariants.test.ts
  src/lib/__tests__/motionCurves.test.ts
  scripts/paywall/demoLooks.test.ts
)
for f in src/lib/__tests__/*Guard.test.ts; do scans+=("$f"); done

# A changed test, and every test named after a changed file: beside it or in
# the `__tests__` next to it (`Food.tsx` has `Food.dayHero.test.tsx`).
beside=()
while IFS= read -r f; do
  [ -n "$f" ] || continue
  if [[ $f =~ \.test\.tsx?$ ]]; then
    beside+=("$f")
    continue
  fi
  name=$(basename "$f" | sed -E 's/\.tsx?$//')
  while IFS= read -r t; do [ -n "$t" ] && beside+=("$t"); done < <(
    find "$(dirname "$f")" -maxdepth 2 \
      \( -name "$name.test.ts*" -o -name "$name.*.test.ts*" \) 2>/dev/null
  )
done <<<"$lintable"

logs=$(mktemp -d)
trap 'rm -rf "$logs"' EXIT
names=()
pids=()
run() { # name, then the command
  local name=$1
  shift
  ("$@") >"$logs/$name" 2>&1 &
  names+=("$name")
  pids+=($!)
}

if [ -n "$web" ]; then
  # tsc -b peaks near 3 GB; Node's default heap is ~2 GB on a machine
  # whose V8 limit follows a small RAM figure, and the check then dies
  # with "JavaScript heap out of memory" rather than a type error.
  run types timeout 240 env NODE_OPTIONS=--max-old-space-size=4096 npx tsc -b
  run unit timeout 240 node scripts/run-unit-tests.mjs run "${scans[@]}" ${beside[@]+"${beside[@]}"}
fi
if [ -n "$lintable" ]; then
  mapfile -t files <<<"$lintable"
  run lint timeout 240 npx eslint --max-warnings 0 --no-warn-ignored "${files[@]}"
fi
[ -n "$server" ] && run server npm --prefix functions run --silent check:syntax

failed=()
for i in "${!pids[@]}"; do
  if wait "${pids[$i]}"; then
    echo "ok    ${names[$i]}"
  else
    failed+=("${names[$i]}")
    echo "FAIL  ${names[$i]}"
  fi
done
[ ${#failed[@]} -eq 0 ] && exit 0

for name in "${failed[@]}"; do
  echo
  echo "== $name"
  tail -n 45 "$logs/$name"
done
echo
echo "check: failed: ${failed[*]}"
exit 1
