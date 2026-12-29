#!/usr/bin/env bash
# PostToolUse hook (Edit|Write): run `biome lint` on the file just edited, so a lint
# error shows up at once instead of in the end-of-task `npm run verify`.
# Then reject newly added lines too dense to read.
# Reports only; never rewrites the file. Exit 2 feeds the errors back to Claude.
set -u

file=$(jq -r '.tool_input.file_path // empty')
case "$file" in
	*.ts | *.tsx | *.js | *.jsx | *.css | *.json) ;;
	*) exit 0 ;;
esac
[ -f "$file" ] || exit 0

# Lint from the checkout the file lives in (the main one or a worktree), with its own biome.
root=$(git -C "$(dirname "$file")" rev-parse --show-toplevel 2>/dev/null) || exit 0
biome="$root/node_modules/.bin/biome"
[ -x "$biome" ] || exit 0

cd "$root" || exit 0
if ! out=$("$biome" lint --no-errors-on-unmatched --files-ignore-unknown=true "${file#"$root"/}" 2>&1); then
	{
		echo "biome lint found problems in ${file#"$root"/}:"
		echo "$out" | tail -n 60
		echo "(If this is mid-change, e.g. an import whose use comes in the next edit, carry on.)"
	} >&2
	exit 2
fi

# Dense code: added or changed lines over 140 characters in our own source. Old long lines are left alone until someone
# edits them. Comments and imports don't count, nor does the text inside quotes (class names, descriptions).
MAX=140
rel="${file#"$root"/}"
case "$rel" in
	*/src/*.ts | */src/*.tsx) ;;
	*) exit 0 ;;
esac
if git ls-files --error-unmatch -- "$rel" >/dev/null 2>&1; then
	diff=$(git diff -U0 HEAD -- "$rel")
else
	diff=$(git diff -U0 --no-index -- /dev/null "$rel")
fi
long=$(printf '%s\n' "$diff" | awk -v max="$MAX" '
	/^@@/ { split($3, at, ","); line = substr(at[1], 2) - 1; inHunk = 1; next }
	!inHunk || !/^\+/ { next }
	{
		line++
		code = substr($0, 2)
		if (code ~ /^[ \t]*(\/\/|\/\*|\*|import |export .* from )/) next
		gsub(/"[^"]*"/, "\"\"", code)
		gsub(/`[^`]*`/, "``", code)
		if (length(code) > max) print "  line " line " (" length(code) " characters without its quoted text)"
	}')
if [ -n "$long" ]; then
	{
		echo "Lines too dense to read in $rel (over $MAX characters):"
		echo "$long" | head -n 20
		echo "Don't just wrap them: name the intermediate values or extract a helper (CLAUDE.md, \"Write code to be read\")."
		echo "(Leave any line you didn't write in this task: another session may be editing this file.)"
	} >&2
	exit 2
fi
exit 0
