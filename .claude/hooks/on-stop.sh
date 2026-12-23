#!/bin/bash
# Stop hook: a cloud session cannot finish its turn while its change fails
# the fast checks (`scripts/check.sh`). The failure goes back to Claude,
# which gets three tries; after that it may stop, and the person is told.
#
# From the claude.dev guide to long-running sessions (16 December 2026),
# with four changes for how this repo is worked on:
#   - a tree that has already passed, or used up its tries, is not checked
#     again, so a turn that only answers a question ends at once;
#   - a turn that is only waiting for a suite or a subagent running in the
#     background is left alone: the work is not finished, and a second
#     test run beside the first slows both;
#   - the tries belong to the session, not the machine;
#   - what it keeps is in the git directory, not in /tmp.
#
# Only in the cloud: a hook runs outside the sandbox, so on a person's own
# computer it would run the tests with everything they can reach.
[ "${CLAUDE_CODE_REMOTE:-}" = "true" ] || exit 0
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 2
[ -f scripts/check.sh ] || exit 0
input=$(cat 2>/dev/null || true)
field() { command -v jq >/dev/null 2>&1 && printf '%s' "$input" | jq -r "$1" 2>/dev/null; }

waiting=$(field '[.background_tasks[]? | select(.type == "subagent" or .type == "workflow"
  or ((.command // "") + " " + (.description // "") | test("verify|vitest|playwright|check\\.sh|npm (run )?(test|build)")))] | length')
[ "${waiting:-0}" -gt 0 ] 2>/dev/null && exit 0

state="$(git rev-parse --absolute-git-dir 2>/dev/null)/claude-check" || exit 0
mkdir -p "$state"

# The working tree as git would commit it, new files included: written from
# a copy of the index, so nothing is staged. `-p` keeps the index's own time:
# git reads a same-size file again only when it is no older than the index,
# and a copy stamped now hid an edit made in the second git last wrote it.
cp -p "$(git rev-parse --git-path index)" "$state/index" 2>/dev/null || true
tree=$(GIT_INDEX_FILE="$state/index" git add -A . 2>/dev/null && GIT_INDEX_FILE="$state/index" git write-tree 2>/dev/null)
tree="${tree:-none}@$(git merge-base HEAD origin/main 2>/dev/null)"
[ "$(cat "$state/settled" 2>/dev/null)" = "$tree" ] && exit 0

if bash scripts/check.sh >"$state/log" 2>&1 </dev/null; then
  printf '%s' "$tree" >"$state/settled"
  rm -f "$state"/tries-*
  exit 0
fi

tries="$state/tries-$(field '.session_id // "none"' | tr -cd 'A-Za-z0-9-')"
echo try >>"$tries"
if [ "$(wc -l <"$tries")" -gt 3 ]; then
  rm -f "$tries"
  printf '%s' "$tree" >"$state/settled"
  echo '{"systemMessage": "scripts/check.sh is still failing after three tries. The change is not ready to push."}'
  exit 0
fi

{
  echo "scripts/check.sh failed:"
  tail -n 80 "$state/log" | tail -c 8000
  echo "Fix what it found. If a check is wrong or you cannot reach something, say what is blocking you rather than working around it."
} >&2
# Without a line on stdout, a "no such file" in the output above reads to
# Claude Code as the hook itself being missing.
echo "Checks failed"
exit 2
