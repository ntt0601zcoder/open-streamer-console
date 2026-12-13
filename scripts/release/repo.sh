# scripts/release/repo.sh: the console's part of the release scripts.
# Sourced after lib.sh, with the repository as the current directory.
#
#   release_version     prints the tree's version, unchecked: "v" and
#                       package.json's version exactly as jq reads it;
#                       nothing when jq cannot read it
#   release_checks V    the console's refusal: F11, no changelog section
#                       "## V (YYYY-MM-DD)"
#   release_assets V    prints the six asset names of a release (R-RL8),
#                       SHA256SUMS included, sorted with LC_ALL=C

# jq -j adds no newline, and the x keeps any trailing newline of the value,
# so plan.sh judges the value as it is.
release_version() {
	_rv=$(jq -j .version package.json 2>/dev/null && printf x) || return 0
	printf 'v%s\n' "${_rv%x}"
}

release_checks() {
	_rc=$(printf '%s' "$1" | sed 's/[.]/[.]/g')
	grep -Eq "^## $_rc \\([0-9]{4}-[0-9]{2}-[0-9]{2}\\)\$" CHANGELOG.md 2>/dev/null ||
		fail "CHANGELOG.md has no section \"## $1 (YYYY-MM-DD)\""
}

release_assets() {
	printf '%s\n' \
		SHA256SUMS \
		"open-streamer-console-$1-site.tar.gz" \
		"osconsole-$1-linux-amd64" \
		"osconsole-$1-linux-arm64" \
		"osconsole-$1-darwin-arm64" \
		"osconsole-$1-windows-amd64.exe" |
		LC_ALL=C sort
}
