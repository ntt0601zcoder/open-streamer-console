# scripts/release/fixture.sh: the console's version source for the tests,
# sourced by testlib.sh.
#
#   fixture V       package.json holding V without its v, and a
#                   CHANGELOG.md with "## Unreleased" and "## V (2026-12-08)"
#   fixture_raw TEXT
#                   package.json holding TEXT as it is; the changelog is left
#                   as it is

fixture() {
	printf '{"version": "%s"}\n' "${1#v}" >package.json
	printf '# Changelog\n\n## Unreleased\n\n## %s (2026-12-08)\n\n- A change.\n' "$1" >CHANGELOG.md
}

fixture_raw() {
	printf '{"version": "%s"}\n' "$1" >package.json
}
