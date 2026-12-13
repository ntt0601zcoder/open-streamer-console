#!/bin/sh
# The release's body (R-RL8): TAG's section of CHANGELOG.md, then the line
# that pins the site tarball in the server. Run from the repository root,
# which holds CHANGELOG.md.
#
# usage: sh scripts/release/notes.sh TAG DIST
#   TAG     vMAJOR.MINOR.PATCH
#   DIST    the directory holding SHA256SUMS
# stdout: the lines after the heading "## TAG (YYYY-MM-DD)", the form F11
#         checks, up to the next "## " line, leading and trailing blank
#         lines dropped; a blank line; then the line
#         "Pin the site tarball in the server: `make console-sync VERSION=TAG SHA256=<hex>`"
#         where <hex> is the tarball's sha256 in DIST/SHA256SUMS. A section
#         with no text gives the pin line alone.
# exit:   1 refused, one line "release: ..." on stderr; 2 usage
set -eu
LC_ALL=C
export LC_ALL

usage='usage: sh scripts/release/notes.sh TAG DIST'
if [ "$#" -ne 2 ] || [ -z "$1" ] || [ -z "$2" ]; then
	echo "$usage" >&2
	exit 2
fi
tag=$1
dist=$2

here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
. "$here/lib.sh"
. "$here/repo.sh"

# TAG reaches a regular expression below: only [v0-9.] may.
is_final "$tag" || fail 'the version is not vMAJOR.MINOR.PATCH'

# F11 with its own message, then the first heading of that same form.
release_checks "$tag"
re=$(printf '%s' "$tag" | sed 's/[.]/[.]/g')
start=$(grep -En "^## $re \\([0-9]{4}-[0-9]{2}-[0-9]{2}\\)\$" CHANGELOG.md | head -n 1 | cut -d : -f 1)
[ -n "$start" ] || fail "CHANGELOG.md has no section \"## $tag (YYYY-MM-DD)\""

text=$(awk -v start="$start" '
	NR <= start + 0 { next }
	/^## / { exit }
	{ line[++n] = $0 }
	END {
		first = 1
		while (first <= n && line[first] ~ /^[ \t]*$/) first++
		last = n
		while (last >= first && line[last] ~ /^[ \t]*$/) last--
		for (i = first; i <= last; i++) print line[i]
	}
' CHANGELOG.md)

# One "<64 hex>  <name>" line, as sha256sum writes it.
name="open-streamer-console-$tag-site.tar.gz"
hex=$(awk -v name="$name" '
	NF == 2 && $2 == name && length($1) == 64 && $1 !~ /[^0-9a-f]/ { print $1; exit }
' "$dist/SHA256SUMS" 2>/dev/null) || hex=''
[ -n "$hex" ] || fail 'SHA256SUMS has no line for the site tarball'

pin="Pin the site tarball in the server: \`make console-sync VERSION=$tag SHA256=$hex\`"
if [ -n "$text" ]; then
	printf '%s\n\n%s\n' "$text" "$pin"
else
	printf '%s\n' "$pin"
fi
