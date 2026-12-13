#!/bin/sh
# The release run's build job (R-RL4, R-RL8), and on every pull request the
# proof that the release builds (CI's go job). Run from the repository root,
# after verify built site/: it packs site/ with scripts/pack.sh, builds
# osconsole for the four platforms with that site embedded, writes
# SHA256SUMS, checks the files against release_assets, and writes the notes.
# It publishes nothing.
#
# usage: sh scripts/release/build.sh TAG OUT
#   needs:  site/index.html; Go; GNU tar
#   writes: OUT/dist/ (the six files of release_assets TAG) and
#           OUT/notes/NOTES.md (notes.sh)
# stdout: SHA256SUMS, once everything is written
# stderr: "release: ..." on a refusal; after the list check's refusal, the
#         built list and the expected one. Neither go's nor pack.sh's
#         stdout is shown, nor go's stderr: they can hold a host path.
# exit:   1 refused; 2 usage
set -eu
LC_ALL=C
export LC_ALL

usage='usage: sh scripts/release/build.sh TAG OUT'
if [ "$#" -ne 2 ] || [ -z "$2" ]; then
	echo "$usage" >&2
	exit 2
fi
tag=$1
out=$2

here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
. "$here/lib.sh"
. "$here/repo.sh"

is_final "$tag" || fail 'the version is not vMAJOR.MINOR.PATCH'

# mkdir's own message is not shown: GNU mkdir names the path.
mkdir -p -- "$out/dist" "$out/notes" 2>/dev/null ||
	fail 'OUT/dist and OUT/notes cannot be made'
# mkdir -p succeeds on a directory that exists but cannot be written; the
# later writes' messages (pack.sh's mktemp, the notes' redirection) name it.
[ -w "$out/dist" ] && [ -w "$out/notes" ] || fail 'OUT/dist and OUT/notes cannot be written'
# The shell's message for a NOTES.md that cannot be made names the path
# (OUT/notes cannot be entered; NOTES.md is read-only or a directory), so
# it is made here with that message dropped. true, not ":": dash exits
# with status 2 on a failed redirection of a special built-in.
true 2>/dev/null >"$out/notes/NOTES.md" || fail 'OUT/notes/NOTES.md cannot be written'
# A dist that can be written but not read would be refused later as one
# that holds something that is not a file.
[ -r "$out/dist" ] || fail 'OUT/dist cannot be read'
dist=$out/dist

# pack.sh prints the tarball's path, a host path: it is not shown. Its own
# messages name the rule broken.
sh "$here/../pack.sh" "$tag" "$dist" "$(pwd)" >/dev/null ||
	fail 'the site tarball could not be packed'

# The builds of the old release.yml, with the same names. go's own message
# is not shown: it can hold a host path. The refusal names the command that
# shows it.
for target in linux/amd64 linux/arm64 darwin/arm64 windows/amd64; do
	os=${target%/*}
	arch=${target#*/}
	ext=''
	if [ "$os" = windows ]; then
		ext='.exe'
	fi
	CGO_ENABLED=0 GOOS=$os GOARCH=$arch go build -trimpath \
		-ldflags "-s -w -X main.version=$tag" \
		-o "$dist/osconsole-$tag-$os-$arch$ext" ./cmd/osconsole >/dev/null 2>&1 ||
		fail "osconsole does not build for $target: run CGO_ENABLED=0 GOOS=$os GOARCH=$arch go build ./cmd/osconsole"
done

if [ "$(uname -s)-$(uname -m)" = Linux-x86_64 ]; then
	got=$("$dist/osconsole-$tag-linux-amd64" -version 2>/dev/null) || got=''
	[ "$got" = "osconsole $tag" ] || fail 'osconsole prints the wrong version'
else
	note "not a linux/amd64 host: osconsole's version is not checked"
fi

# A SHA256SUMS of an earlier run would be hashed into the new one.
rm -f -- "${dist:?}/SHA256SUMS" 2>/dev/null ||
	fail 'SHA256SUMS cannot be written: OUT/dist holds something that is not a file'
(cd "$dist" && sha256sum -- * >SHA256SUMS) 2>/dev/null ||
	fail 'SHA256SUMS cannot be written: OUT/dist holds something that is not a file'

built=$(cd "$dist" && ls -A)
expected=$(release_assets "$tag")
if [ "$built" != "$expected" ]; then
	note 'the built assets are not the expected list'
	{
		echo 'built:'
		printf '%s\n' "$built" | sed 's/^/  /'
		echo 'expected:'
		printf '%s\n' "$expected" | sed 's/^/  /'
	} >&2
	exit 1
fi

sh "$here/notes.sh" "$tag" "$dist" >"$out/notes/NOTES.md"
cat "$dist/SHA256SUMS"
