#!/usr/bin/env bash
# PreToolUse (Bash): refuse anything that would put commits on GitHub's main branch.
#   - git push with main/master as a destination (main, HEAD:main, :main, refs/heads/main, --all, --mirror)
#   - bare `git push` / `git push origin` while the current branch is main/master
#   - gh pr merge (merging is the author's call)
# Work goes on a branch; the author merges pull requests themselves.

input="$(cat)"
cmd="$(jq -r '.tool_input.command // empty' <<<"$input")"
[ -n "$cmd" ] || exit 0

deny() {
  jq -n --arg r "$1" '{hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: $r}}'
  exit 0
}

dir="$(jq -r '.cwd // empty' <<<"$input")"
dir="${dir:-${CLAUDE_PROJECT_DIR:-$(pwd)}}"

# Split on command separators and check each git push / gh pr merge segment.
while IFS= read -r seg; do
  seg="$(sed -E 's/^[[:space:]]+//' <<<"$seg")"
  if grep -Eq '(^|[[:space:]])gh[[:space:]]+pr[[:space:]]+merge([[:space:]]|$)' <<<"$seg"; then
    deny "Project rule: Claude doesn't merge pull requests into main. Leave the merge to the author."
  fi
  grep -Eq '(^|[[:space:]])git([[:space:]]+-C[[:space:]]+[^[:space:]]+)?[[:space:]]+push([[:space:]]|$)' <<<"$seg" || continue

  if grep -Eq -- '--all|--mirror' <<<"$seg"; then
    deny "Project rule: no pushing to main (--all/--mirror would include main). Push a single feature branch instead."
  fi
  # Positional args after `push`, minus flags.
  args="$(sed -E 's/.*[[:space:]]push([[:space:]]|$)//' <<<"$seg" | tr ' ' '\n' | grep -Ev '^(-|$)')"
  refspecs="$(sed -n '2,$p' <<<"$args")"
  if [ -n "$refspecs" ]; then
    if grep -Eq '(^|:|/)(main|master)$' <<<"$refspecs"; then
      deny "Project rule: no pushing to main. Push a feature branch and open a pull request instead."
    fi
  else
    branch="$(git -C "$dir" rev-parse --abbrev-ref HEAD 2>/dev/null)"
    if [ "$branch" = "main" ] || [ "$branch" = "master" ]; then
      deny "Project rule: no pushing to main (current branch is $branch). Create a feature branch, push that, and open a pull request."
    fi
  fi
done < <(sed -E 's/(&&|\|\||;|\|)/\n/g' <<<"$cmd")

exit 0
