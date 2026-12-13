#!/bin/sh
# Tests scripts/pack.sh on a fixture site/ (R-CN17, M-12): two packs give
# one sha256, and the tarball is one osconsolesync accepts. The listing
# checks read `tar -tvzf`.
#
# usage: sh scripts/pack.test.sh
set -eu

here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
pack="$here/pack.sh"
tmp=$(mktemp -d)
trap 'chmod -R u+rwX "$tmp" 2>/dev/null; rm -rf "$tmp"' EXIT
failures=0

ok() { echo "ok   $*"; }
bad() {
	echo "FAIL $*" >&2
	failures=$((failures + 1))
}
sha256() {
	if command -v sha256sum >/dev/null 2>&1; then
		sha256sum "$1" | cut -d ' ' -f 1
	else
		shasum -a 256 "$1" | cut -d ' ' -f 1
	fi
}

# fixture ROOT writes a site/ with nested directories, a name that sorts
# before its own directory's children (a.txt and a/), dot paths, odd modes
# and a hard link.
fixture() {
	r=$1
	mkdir -p "$r/site/assets/sub" "$r/site/a" "$r/site/.vite" "$r/site/assets/.dot" "$r/site/fonts/x"
	printf '<!doctype html><title>t</title>\n' >"$r/site/index.html"
	printf 'console.info(1);\n' >"$r/site/assets/app-1.js"
	printf 'body{}\n' >"$r/site/assets/sub/b.css"
	printf 'a.txt\n' >"$r/site/a.txt"
	printf 'a/b\n' >"$r/site/a/b"
	printf 'licence\n' >"$r/site/fonts/x/OFL.txt"
	printf 'Z\n' >"$r/site/Z.txt"
	: >"$r/site/.gitkeep"
	printf '{}\n' >"$r/site/.vite/manifest.json"
	printf 'hidden\n' >"$r/site/assets/.hidden.js"
	printf 'dot\n' >"$r/site/assets/.dot/x.js"
	printf '#!/bin/sh\n' >"$r/site/assets/run.sh"
	chmod 755 "$r/site/assets/run.sh"
	ln "$r/site/a.txt" "$r/site/assets/hard-link.txt"
	chmod 600 "$r/site/assets/app-1.js"
	chmod 664 "$r/site/a/b"
	chmod 700 "$r/site/a"
}

root="$tmp/root"
fixture "$root"
mkdir "$tmp/o1" "$tmp/o2" "$tmp/o3"

# 1. Two packs of one site/ give one sha256; so does a pack after the
# mtimes and the modes change.
t1=$(sh "$pack" v2.0.0-rc.1 "$tmp/o1" "$root")
t2=$(sh "$pack" v2.0.0-rc.1 "$tmp/o2" "$root")
s1=$(sha256 "$t1")
s2=$(sha256 "$t2")
if [ "$s1" = "$s2" ]; then ok "two packs have one sha256"; else bad "two packs differ: $s1 $s2"; fi
[ "$(basename "$t1")" = "open-streamer-console-v2.0.0-rc.1-site.tar.gz" ] &&
	ok "the tarball's name" || bad "the tarball's name is $(basename "$t1")"
find "$root/site" -exec touch -d '2001-02-03 04:05:06' {} +
chmod 644 "$root/site/assets/app-1.js"
chmod 600 "$root/site/a/b"
chmod 755 "$root/site/a"
t3=$(sh "$pack" v2.0.0-rc.1 "$tmp/o3" "$root")
if [ "$(sha256 "$t3")" = "$s1" ]; then ok "mtimes and modes do not change the sha256"; else bad "mtimes or modes changed the sha256"; fi
s_twice=$(sh "$pack" -twice "$root") && ok "-twice: $s_twice" || bad "-twice failed"

# 2. The listing: names, types, owners, mtimes, modes and order.
LC_ALL=C TZ=UTC tar -tvzf "$t1" >"$tmp/listing"
names=$(awk '{print $6}' "$tmp/listing")
want="site/
site/Z.txt
site/a/
site/a.txt
site/a/b
site/assets/
site/assets/app-1.js
site/assets/hard-link.txt
site/assets/run.sh
site/assets/sub/
site/assets/sub/b.css
site/fonts/
site/fonts/x/
site/fonts/x/OFL.txt
site/index.html"
want_sorted=$(printf '%s\n' "$want" | sed 's|/$||' | LC_ALL=C sort | while read -r n; do
	if [ -d "$root/$n" ]; then echo "$n/"; else echo "$n"; fi
done)
if [ "$names" = "$want_sorted" ]; then ok "the names, sorted bytewise"; else bad "the names:
$names
want:
$want_sorted"; fi
if awk '$6 != "site/" && $6 !~ /^site\// { exit 1 }' "$tmp/listing"; then ok "every name is site or site/..."; else bad "a name outside site/"; fi
if awk '{ n = split($6, s, "/"); for (i = 1; i <= n; i++) if (s[i] ~ /^\./) exit 1 }' "$tmp/listing"; then
	ok "no dot segment"
else bad "a dot segment"; fi
if awk '{ t = substr($1, 1, 1); if (t != "d" && t != "-") exit 1 }' "$tmp/listing"; then ok "types d and - only"; else bad "a type other than d and -"; fi
if awk '$1 ~ /^d/ && $1 != "drwxr-xr-x" { exit 1 } $1 ~ /^-/ && $1 != "-rw-r--r--" { exit 1 }' "$tmp/listing"; then
	ok "modes 0755 and 0644"
else bad "modes:
$(cat "$tmp/listing")"; fi
if [ "$(awk '$6 == "site/assets/run.sh" { print $1 }' "$tmp/listing")" = "-rw-r--r--" ]; then
	ok "an executable file is packed as 0644"
else bad "an executable file is not packed as 0644"; fi
if awk '$2 != "0/0" || $4 != "1970-01-01" || $5 != "00:00" { exit 1 }' "$tmp/listing"; then
	ok "owner 0/0 and mtime 0"
else bad "owners or mtimes:
$(cat "$tmp/listing")"; fi
if ! grep -q ' -> \| link to ' "$tmp/listing"; then ok "no symlink or hard link"; else bad "a link entry"; fi

# 3. No PAX header (global or per file), and the ustar magic.
if gzip -dc "$t1" | LC_ALL=C grep -a -q 'PaxHeader'; then bad "a PAX header"; else ok "no PAX header"; fi
magic=$(gzip -dc "$t1" | dd bs=1 skip=257 count=6 2>/dev/null | od -An -c | tr -d ' \n')
if [ "$magic" = 'ustar\0' ]; then ok "ustar format"; else bad "magic $magic"; fi
# Every header's typeflag (offset 156) is '0' or '5'.
gzip -dc "$t1" >"$tmp/site.tar"
blocks=$(($(wc -c <"$tmp/site.tar") / 512))
i=0
flags=""
while [ "$i" -lt "$blocks" ]; do
	m=$(dd if="$tmp/site.tar" bs=512 skip="$i" count=1 2>/dev/null | dd bs=1 skip=257 count=5 2>/dev/null | tr -d '\000')
	if [ "$m" = "ustar" ]; then
		f=$(dd if="$tmp/site.tar" bs=512 skip="$i" count=1 2>/dev/null | dd bs=1 skip=156 count=1 2>/dev/null)
		flags="$flags$f"
		size=$(dd if="$tmp/site.tar" bs=512 skip="$i" count=1 2>/dev/null | dd bs=1 skip=124 count=11 2>/dev/null)
		bytes=$(printf "%d" "0$size")
		i=$((i + 1 + (bytes + 511) / 512))
	else
		i=$((i + 1))
	fi
done
if [ "$(printf '%s' "$flags" | tr -d '05')" = "" ] && [ ${#flags} -eq 15 ]; then
	ok "typeflags are 0 and 5 only ($flags)"
else bad "typeflags $flags"; fi

# 4. The content is the site/ without its dot paths.
mkdir "$tmp/x"
tar -xzf "$t1" -C "$tmp/x"
cp -R "$root/site" "$tmp/expect"
find "$tmp/expect" -name '.*' -prune -exec rm -rf {} +
if diff -r "$tmp/x/site" "$tmp/expect" >/dev/null; then ok "the content is site/ less its dot paths"; else bad "the content differs"; fi

# 5. Refusals, which never name a host path.
refuse() {
	what=$1
	shift
	if out=$("$@" 2>&1); then
		bad "$what: packed"
	elif printf '%s' "$out" | grep -q "$tmp"; then
		bad "$what: the message holds a host path: $out"
	else
		ok "$what refused: $out"
	fi
}
r2="$tmp/r2"
fixture "$r2"
ln -s index.html "$r2/site/assets/link.html"
refuse "a symlink" sh "$pack" v1 "$tmp/o1" "$r2"
rm "$r2/site/assets/link.html"
mkfifo "$r2/site/fifo"
refuse "a FIFO" sh "$pack" v1 "$tmp/o1" "$r2"
rm "$r2/site/fifo"
: >"$r2/site/new
line"
refuse "a newline in a name" sh "$pack" v1 "$tmp/o1" "$r2"
rm "$r2/site/new
line"
: >"$r2/site/back\\slash"
refuse "a backslash in a name" sh "$pack" v1 "$tmp/o1" "$r2"
rm "$r2/site/back\\slash"
ln -s ../index.html "$r2/site/.vite/ok-link"
if sh "$pack" v1 "$tmp/o1" "$r2" >/dev/null; then ok "a symlink under a dot path is left out"; else bad "a symlink under a dot path"; fi
rm "$r2/site/index.html"
refuse "no site/index.html" sh "$pack" v1 "$tmp/o1" "$r2"
refuse "no site/" sh "$pack" v1 "$tmp/o1" "$tmp/o2"
refuse "a VERSION with '/'" sh "$pack" v1/x "$tmp/o1" "$root"
refuse "a VERSION that starts with '-'" sh "$pack" -v1 "$tmp/o1" "$root"
refuse "an empty VERSION" sh "$pack" "" "$tmp/o1" "$root"
refuse "a missing OUTDIR" sh "$pack" v1 "$tmp/none" "$root"
refuse "no arguments" sh "$pack"

# refuse_with WHAT WANT CMD...: ok when CMD fails and prints exactly WANT.
refuse_with() {
	what=$1
	want=$2
	shift 2
	if out=$("$@" 2>&1); then
		bad "$what: packed"
	elif [ "$out" = "$want" ]; then
		ok "$what refused: $out"
	else
		bad "$what: [$out], want [$want]"
	fi
}
# A directory with the tarball's name in OUTDIR: mv would move the tarball
# into it, or, when it holds a site.tar.gz directory, print its own message,
# which names the path.
mkdir -p "$tmp/o4/open-streamer-console-v1-site.tar.gz" "$tmp/o5/open-streamer-console-v1-site.tar.gz/site.tar.gz"
refuse_with "a directory with the tarball's name" 'pack: OUTDIR: open-streamer-console-v1-site.tar.gz is a directory' \
	sh "$pack" v1 "$tmp/o4" "$root"
if [ -z "$(ls -A "$tmp/o4/open-streamer-console-v1-site.tar.gz")" ]; then
	ok "nothing is moved into that directory"
else
	bad "the tarball was moved into the directory with its name"
fi
refuse_with "a directory with the tarball's name that holds site.tar.gz/" 'pack: OUTDIR: open-streamer-console-v1-site.tar.gz is a directory' \
	sh "$pack" v1 "$tmp/o5" "$root"
# A VERSION that makes the tarball's name longer than a file name may be:
# -d is false, and mv's own message names the path.
mkdir -p "$tmp/o6"
refuse_with "a VERSION too long for a file name" 'pack: OUTDIR: the tarball cannot be written' \
	sh "$pack" "v$(printf '%0240d' 1)" "$tmp/o6" "$root"

if [ -z "$(find "$tmp/o1" "$tmp/o4" "$tmp/o5" "$tmp/o6" -name '.pack-*')" ]; then ok "no work directory is left behind"; else bad "a work directory is left behind"; fi

if [ "$failures" -ne 0 ]; then
	echo "pack.test.sh: $failures failed" >&2
	exit 1
fi
echo "pack.test.sh: all passed"
