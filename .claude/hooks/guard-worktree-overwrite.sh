#!/bin/bash
# Refuse a git command that overwrites the whole working tree.
#
# Adapted from the git-guardrails-claude-code skill, narrowed to the one
# shape that bit a session on 2026-10-04: `git checkout origin/main -- .`,
# written to READ main, replaced 19 files on the branch with main's copies.
# Pushes, branch work and single-file checkouts go ahead; whole-tree
# overwrites (checkout or restore of ".", reset --hard, clean -f) do not.
# To read another branch's file without touching the tree, use
# `git show <ref>:<path>`.
#
# It asked the person until 21 December 2026. A cloud session left running
# has nobody to ask and waited, and each of these has a way that loses
# nothing: commit or stash first, then switch branches. The deny rules in
# .claude/settings.json name the plain forms; a rule reads only the start of
# the command, so this catches `git -C <dir> reset --hard` as well.
command -v jq >/dev/null 2>&1 || exit 0
cmd=$(jq -r '.tool_input.command // empty')
[ -n "$cmd" ] || exit 0

# Where a command starts: a line, or after ; & | or $(. Text that only
# mentions one (a commit message, a search) is not a command.
git='(^|[;&|]|\$\()[[:space:]]*git([[:space:]]+-[cC][[:space:]]+[^[:space:]]+)*[[:space:]]+'
whole_tree='(\s|^)(\.|\./|:/|:/\.|\*)(\s|;|&|\||\)|$)'
reason=""
if printf '%s' "$cmd" | grep -qE "${git}(checkout|restore)\b[^;&|]*${whole_tree}"; then
  reason="This git command overwrites every file in the working tree with another version."
elif printf '%s' "$cmd" | grep -qE "${git}reset\s+[^;&|]*--hard"; then
  reason="git reset --hard discards every uncommitted change."
elif printf '%s' "$cmd" | grep -qE "${git}clean\s+[^;&|]*-[a-zA-Z]*f"; then
  reason="git clean -f deletes untracked files."
fi
[ -n "$reason" ] || exit 0

jq -nc --arg r "$reason Commit or stash the work first. To read another branch's files without changing the tree, use git show <ref>:<path>." \
  '{hookSpecificOutput:{hookEventName:"PreToolUse",permissionDecision:"deny",permissionDecisionReason:$r}}'
exit 0
