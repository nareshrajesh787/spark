#!/usr/bin/env bash
# PostToolUse (Write|Edit): format and lint the file Claude just changed.
#   web/**      → prettier --write, then eslint --fix for JS/TS
#   acoustic/** → ruff check --fix, then ruff format for .py
# Uses each project's own installed tools; skips quietly when they aren't installed yet.
# Lint problems that can't be auto-fixed are reported back to Claude (non-blocking).

root="${CLAUDE_PROJECT_DIR:-$(pwd)}"
file="$(jq -r '.tool_response.filePath // .tool_input.file_path // empty')"
[ -n "$file" ] && [ -f "$file" ] || exit 0

problems=""

case "$file" in
  "$root"/web/node_modules/*|"$root"/web/.next/*) exit 0 ;;
  "$root"/web/*)
    bin="$root/web/node_modules/.bin"
    [ -x "$bin/prettier" ] && (cd "$root/web" && "$bin/prettier" --write --ignore-unknown --log-level warn "$file") >/dev/null 2>&1
    case "$file" in
      *.ts|*.tsx|*.js|*.jsx|*.mjs|*.cjs)
        if [ -x "$bin/eslint" ]; then
          out="$(cd "$root/web" && "$bin/eslint" --fix "$file" 2>&1)" || problems="$out"
        fi ;;
    esac ;;
  "$root"/acoustic/.venv/*) exit 0 ;;
  "$root"/acoustic/*.py)
    ruff="$root/acoustic/.venv/bin/ruff"
    if [ -x "$ruff" ]; then
      out="$(cd "$root/acoustic" && "$ruff" check --fix -q "$file" 2>&1)" || problems="$out"
      (cd "$root/acoustic" && "$ruff" format -q "$file") >/dev/null 2>&1
    fi ;;
esac

if [ -n "$problems" ]; then
  jq -n --arg ctx "Lint issues remain in $file after auto-fix:
$problems" '{hookSpecificOutput: {hookEventName: "PostToolUse", additionalContext: $ctx}}'
fi
exit 0
