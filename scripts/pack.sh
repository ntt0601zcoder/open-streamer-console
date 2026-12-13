#!/bin/sh
# Packs the built site/ into the release tarball (R-CN2, R-CN17), in the form
# the server's osconsolesync accepts:
#   - the names are site and site/..., nothing else (tar -C ROOT site);
#   - only directories and regular files: a symlink, a special file or a name
#     with a newline, a carriage return or a backslash fails the pack, and
#     hard links are stored as files;
#   - no dot path: .gitkeep, .vite/ and any other name that starts with "."
#     are left out, as osconsolesync -from-dir leaves them out;
#   - ustar format, so no PAX header, global or not;
#   - reproducible: names sorted bytewise, mtime 0, owner and group 0,
#     every file 0644 and every directory 0755 (an execute bit is dropped),
#     and gzip -n (M-12). tar's --mode cannot tell a file from a directory,
#     so the tree is copied into a work directory and its modes set there.
#
# usage: sh scripts/pack.sh VERSION OUTDIR [ROOT]
#          write OUTDIR/open-streamer-console-VERSION-site.tar.gz from
#          ROOT/site (ROOT defaults to the repository) and print its path
#        sh scripts/pack.sh -twice [ROOT]
#          pack twice into a temporary directory and fail unless both
#          tarballs have the same sha256
#
# Messages name the rule broken, never a host path.
set -eu

fail() {
	echo "pack: $*" >&2
	exit 1
}

sha256() {
	if command -v sha256sum >/dev/null 2>&1; then
		sha256sum "$1" | cut -d ' ' -f 1
	else
		shasum -a 256 "$1" | cut -d ' ' -f 1
	fi
}

repo=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)

if [ "${1:-}" = "-twice" ]; then
	[ $# -le 2 ] || fail "usage: sh scripts/pack.sh -twice [ROOT]"
	root=${2:-$repo}
	tmp=$(mktemp -d)
	trap 'rm -rf "$tmp"' EXIT
	mkdir "$tmp/1" "$tmp/2"
	a=$(sh "$0" dev "$tmp/1" "$root")
	b=$(sh "$0" dev "$tmp/2" "$root")
	sa=$(sha256 "$a")
	sb=$(sha256 "$b")
	[ "$sa" = "$sb" ] || fail "two packs of one site/ differ ($sa, $sb)"
	echo "pack: two packs of site/ have the same sha256 $sa"
	exit 0
fi

[ $# -ge 2 ] && [ $# -le 3 ] || fail "usage: sh scripts/pack.sh VERSION OUTDIR [ROOT]"
version=$1
out=$2
root=${3:-$repo}
case $version in
'' | -* | .* | *[!A-Za-z0-9.-]*) fail "VERSION: want letters, digits, '.' and '-' only" ;;
esac
out=$(CDPATH='' cd -- "$out" 2>/dev/null && pwd) || fail "OUTDIR: not a directory"
tar --version 2>/dev/null | grep -q 'GNU tar' || fail "GNU tar is required"
cd "$root" 2>/dev/null || fail "ROOT: not a directory"
[ -d site ] && [ ! -L site ] || fail "site/ is missing: run npm run build"
[ -f site/index.html ] && [ ! -L site/index.html ] || fail "site/index.html is missing: run npm run build"

nl='
'
cr=$(printf '\r')
odd=$(find site -name '.*' -prune -o \( ! -type f ! -type d \) -print | head -n 1)
[ -z "$odd" ] || fail "site/ holds a symlink or a special file"
odd=$(find site -name '.*' -prune -o \( -name "*${nl}*" -o -name "*${cr}*" -o -name '*\\*' \) -print | head -n 1)
[ -z "$odd" ] || fail "a name in site/ holds a newline, a carriage return or a backslash"

name="open-streamer-console-$version-site.tar.gz"
# Temporary files, not pipes: POSIX sh has no pipefail, so each step's exit
# status is checked on its own.
work=$(mktemp -d "$out/.pack-XXXXXX") || fail "OUTDIR: not writable"
trap 'rm -rf "$work"' EXIT
find site -name '.*' -prune -o -print >"$work/names" || fail "site/ cannot be read"
mkdir "$work/stage" || fail "OUTDIR: not writable"
while IFS= read -r n; do
	if [ -d "$n" ]; then
		mkdir -p "$work/stage/$n" || fail "the work directory cannot be written"
	else
		cp "$n" "$work/stage/$n" || fail "site/ cannot be copied"
	fi
done <"$work/names"
find "$work/stage/site" -type d -exec chmod 0755 {} + || fail "the work directory cannot be written"
find "$work/stage/site" -type f -exec chmod 0644 {} + || fail "the work directory cannot be written"
# Names hold no newline (refused above), so the list converts to NULs as is.
tr '\n' '\0' <"$work/names" | LC_ALL=C sort -z >"$work/sorted" || fail "the names cannot be sorted"
LC_ALL=C tar -C "$work/stage" --format=ustar --null --no-recursion --verbatim-files-from -T "$work/sorted" \
	--sort=name --hard-dereference --mtime=@0 --owner=0 --group=0 --numeric-owner \
	-cf "$work/site.tar" || fail "tar failed"
gzip -n -9 <"$work/site.tar" >"$work/site.tar.gz" || fail "gzip failed"
# mv would move the tarball into a directory of that name, or print its own
# message, which names the path.
[ ! -d "$out/$name" ] || fail "OUTDIR: $name is a directory"
mv -f -- "$work/site.tar.gz" "$out/$name" 2>/dev/null || fail "OUTDIR: the tarball cannot be written"
echo "$out/$name"
