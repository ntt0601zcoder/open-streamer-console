#!/bin/sh
# Tests scripts/release/notes.sh and build.sh (R-RL8, R-RL12) on fixture
# files. The build rows put a stand-in for go first on PATH, so the whole
# build.sh runs without compiling; CI's go job runs the real build.
#
# usage: sh scripts/release/build.test.sh
set -eu

. "$(dirname -- "$0")/testlib.sh"

F1='release: the version is not vMAJOR.MINOR.PATCH'
TAR=open-streamer-console-v2.0.1-site.tar.gz
A64=$(printf '%064d' 0 | tr 0 a)
B64=$(printf '%064d' 0 | tr 0 b)
PIN_A="Pin the site tarball in the server: \`make console-sync VERSION=v2.0.1 SHA256=$A64\`"
LIST_ERR='release: the built assets are not the expected list'
nl='
'

# run CMD...: runs CMD and sets CODE, OUT and ERR, as testlib.sh's plan does.
run() {
	if "$@" >"$T/run.out" 2>"$T/run.err"; then
		CODE=0
	else
		CODE=$?
	fi
	OUT=$(cat "$T/run.out")
	ERR=$(cat "$T/run.err")
}

# is_host_amd64: status 0 on a linux/amd64 host, where build.sh runs the
# linux-amd64 osconsole.
is_host_amd64() {
	[ "$(uname -s)-$(uname -m)" = Linux-x86_64 ]
}

# assets
want_assets=$(printf '%s\n' SHA256SUMS "$TAR" osconsole-v2.0.1-darwin-arm64 \
	osconsole-v2.0.1-linux-amd64 osconsole-v2.0.1-linux-arm64 osconsole-v2.0.1-windows-amd64.exe)
got_assets=$(
	. "$SCRIPTS/lib.sh"
	. "$SCRIPTS/repo.sh"
	release_assets v2.0.1
)
if [ "$got_assets" = "$want_assets" ]; then
	ok assets
else
	bad assets "
  got:  [$got_assets]
  want: [$want_assets]"
fi

# notes_dir: T/n holding R-RL8's fixture CHANGELOG.md, and T/n/dist/SHA256SUMS
# with a line of 64 b for another asset and one of 64 a for the tarball;
# cwd = T/n.
notes_dir() {
	cd "$T" || exit 1
	rm -rf "${T:?}/n"
	mkdir -p "$T/n/dist"
	cd "$T/n" || exit 1
	printf '%s  %s\n' "$B64" osconsole-v2.0.1-linux-amd64 "$A64" "$TAR" >dist/SHA256SUMS
	cat >CHANGELOG.md <<'EOF'
# Changelog

## Unreleased

## v2.0.1 (2026-12-08)

### Fixed
- One.

## v2.0.0 (2026-12-07)

- Old.
EOF
}

# want_notes NAME TEXT: ok when notes.sh exited 0 with an empty stderr and
# its stdout is TEXT and one newline, byte for byte.
want_notes() {
	printf '%s\n' "$2" >"$T/want.out"
	if [ "$CODE" = 0 ] && [ -z "$ERR" ] && cmp -s "$T/run.out" "$T/want.out"; then
		ok "$1"
	else
		bad "$1" "
  code: $CODE
  stdout: [$OUT]
  want:   [$2]
  stderr: [$ERR]"
	fi
}

notes_dir
run sh "$SCRIPTS/notes.sh" v2.0.1 dist
want_notes notes "### Fixed
- One.

$PIN_A"
# Neither the next section's text nor a "## " heading line.
if grep -q -e 'Old[.]' -e '^## ' "$T/run.out"; then
	bad notes-section-only "[$OUT]"
else
	ok notes-section-only
fi

notes_dir
run sh "$SCRIPTS/notes.sh" v2.0.2 dist
want notes-no-section 1 '' 'release: CHANGELOG.md has no section "## v2.0.2 (YYYY-MM-DD)"'

notes_dir
printf '%s  %s\n' "$B64" osconsole-v2.0.1-linux-amd64 >dist/SHA256SUMS
run sh "$SCRIPTS/notes.sh" v2.0.1 dist
want notes-no-sum 1 '' 'release: SHA256SUMS has no line for the site tarball'

notes_dir
rm dist/SHA256SUMS
run sh "$SCRIPTS/notes.sh" v2.0.1 dist
want notes-no-sums-file 1 '' 'release: SHA256SUMS has no line for the site tarball'

# A line whose hash is not 64 hex digits, or whose name is not exactly the
# tarball's, is no line.
for row in "short|${A64#a}  $TAR" "upper|$(printf '%064d' 0 | tr 0 A)  $TAR" "long|${A64}a  $TAR" \
	"longer-name|$A64  $TAR.old" "prefixed-name|$A64  x$TAR" "dot-not-dot|$A64  open-streamer-console-v2x0x1-site.tar.gz" \
	"three-fields|$A64  $TAR x"; do
	notes_dir
	printf '%s\n' "${row#*|}" >dist/SHA256SUMS
	run sh "$SCRIPTS/notes.sh" v2.0.1 dist
	want "notes-hash-${row%%|*}" 1 '' 'release: SHA256SUMS has no line for the site tarball'
done

# Blank lines around the text are dropped, those inside it kept; the last
# section of the file ends at the end of the file.
notes_dir
printf '# Changelog\n\n## v2.0.1 (2026-12-08)\n\n\n### Fixed\n\n- One.\n\n### Added\n- Two.\n\n \n' >CHANGELOG.md
run sh "$SCRIPTS/notes.sh" v2.0.1 dist
want_notes notes-blanks "### Fixed

- One.

### Added
- Two.

$PIN_A"

# Only "## v2.0.1 (YYYY-MM-DD)" is the section, as F11 reads it: a heading
# with another date, another number, a dot that is not a dot, text after the
# date or before the "##" is not; the first such heading is.
notes_dir
cat >CHANGELOG.md <<'EOF'
# Changelog

## v2.0.1 (soon)

- Wrong date.

## v2x0x1 (2026-12-08)

- Wrong dots.

## v2.0.10 (2026-12-08)

- Wrong number.

## v2.0.1 (2026-12-08) and more

- Text after the date.

x## v2.0.1 (2026-12-08)

- Not at the start of the line.

## v2.0.1 (2026-12-08)

- Right.

## v2.0.1 (2026-12-01)

- A second section of the same version.
EOF
run sh "$SCRIPTS/notes.sh" v2.0.1 dist
want_notes notes-heading-form "- Right.

$PIN_A"

notes_dir
printf '# Changelog\n\n## v2.0.1 (soon)\n\n## v2x0x1 (2026-12-08)\n\n## v2.0.10 (2026-12-08)\n\n- X.\n' >CHANGELOG.md
run sh "$SCRIPTS/notes.sh" v2.0.1 dist
want notes-heading-near-miss 1 '' 'release: CHANGELOG.md has no section "## v2.0.1 (YYYY-MM-DD)"'

# A section with no text gives the pin line alone.
notes_dir
printf '# Changelog\n\n## v2.0.1 (2026-12-08)\n\n\n## v2.0.0 (2026-12-07)\n\n- Old.\n' >CHANGELOG.md
run sh "$SCRIPTS/notes.sh" v2.0.1 dist
want_notes notes-empty-section "$PIN_A"

notes_dir
run sh "$SCRIPTS/notes.sh" v2.0 dist
want notes-bad-tag 1 '' "$F1"

notes_dir
run sh "$SCRIPTS/notes.sh" v2.0.1
want notes-usage 2 '' 'usage: sh scripts/release/notes.sh TAG DIST'
run sh "$SCRIPTS/notes.sh" '' dist
want notes-usage-empty-tag 2 '' 'usage: sh scripts/release/notes.sh TAG DIST'
run sh "$SCRIPTS/notes.sh" v2.0.1 ''
want notes-usage-empty-dist 2 '' 'usage: sh scripts/release/notes.sh TAG DIST'

# The stand-in for go. It logs each call and, for "go build ... -o FILE",
# writes FILE as a script that prints "osconsole <the main.version value>".
# Its state is files in $FAKE_GO: "fail" or "skip" hold one GOOS/GOARCH
# whose build fails, or succeeds and writes nothing; "print" holds what the
# stand-in prints instead.
mkdir -p "$T/bin"
cat >"$T/bin/go" <<'EOF'
#!/bin/sh
set -eu
printf '%s %s %s %s\n' "${CGO_ENABLED-}" "${GOOS-}" "${GOARCH-}" "$*" >>"$FAKE_GO/log"
[ "${1-}" = build ] || exit 97
out=''
ver=''
prev=''
for a in "$@"; do
	if [ "$prev" = -o ]; then
		out=$a
	fi
	case $a in
	*main.version=*) ver=${a##*main.version=} ;;
	esac
	prev=$a
done
target="${GOOS-}/${GOARCH-}"
if [ -f "$FAKE_GO/fail" ] && [ "$(cat "$FAKE_GO/fail")" = "$target" ]; then
	echo "fake go: build failed in $FAKE_GO" >&2
	exit 1
fi
if [ -f "$FAKE_GO/skip" ] && [ "$(cat "$FAKE_GO/skip")" = "$target" ]; then
	exit 0
fi
text="osconsole $ver"
if [ -f "$FAKE_GO/print" ]; then
	text=$(cat "$FAKE_GO/print")
fi
printf "#!/bin/sh\necho '%s'\n" "$text" >"$out"
chmod 0755 "$out"
EOF
chmod 0755 "$T/bin/go"
env_set FAKE_GO "$T/fakego"

# build_dir: T/w, a checkout with fixture v2.0.1 and a built site/; the
# stand-in's state and T/out are removed; cwd = T/w.
build_dir() {
	cd "$T" || exit 1
	rm -rf "${T:?}/w" "${T:?}/out" "${T:?}/fakego"
	mkdir -p "$T/w/site/assets" "$T/fakego"
	cd "$T/w" || exit 1
	fixture v2.0.1
	echo '<!doctype html>' >site/index.html
	echo 'app' >site/assets/app.js
}

# build ARGS...: runs build.sh ARGS with the stand-in first on PATH.
build() {
	run env PATH="$T/bin:$PATH" sh "$SCRIPTS/build.sh" "$@"
}

# go_log: what the stand-in was called with, or nothing.
go_log() {
	if [ -f "$T/fakego/log" ]; then
		cat "$T/fakego/log"
	fi
}

# The version check runs on a linux/amd64 host only; elsewhere build.sh
# says so.
host_note=''
if ! is_host_amd64; then
	host_note="release: not a linux/amd64 host: osconsole's version is not checked"
fi

build_dir
build v2.0.1 "$T/out"
want build-ok 0 - "$host_note"
if [ "$(cd "$T/out/dist" && LC_ALL=C ls -A)" = "$want_assets" ]; then
	ok build-ok-list
else
	bad build-ok-list "[$(cd "$T/out/dist" && LC_ALL=C ls -A)]"
fi
want_sums=$(printf '%s\n' "$want_assets" | grep -vx SHA256SUMS)
if (cd "$T/out/dist" && sha256sum -c SHA256SUMS >/dev/null) &&
	[ "$(cut -d ' ' -f 3- "$T/out/dist/SHA256SUMS")" = "$want_sums" ]; then
	ok build-ok-sums
else
	bad build-ok-sums "[$(cat "$T/out/dist/SHA256SUMS")]"
fi
if [ "$OUT" = "$(cat "$T/out/dist/SHA256SUMS")" ]; then
	ok build-ok-stdout
else
	bad build-ok-stdout "[$OUT]"
fi
if [ "$(tar -tzf "$T/out/dist/$TAR" | LC_ALL=C sort | tr '\n' ' ')" = 'site/ site/assets/ site/assets/app.js site/index.html ' ]; then
	ok build-ok-tarball
else
	bad build-ok-tarball "[$(tar -tzf "$T/out/dist/$TAR")]"
fi
tar_sum=$(sha256sum "$T/out/dist/$TAR" | cut -d ' ' -f 1)
printf '%s\n\n%s\n' '- A change.' \
	"Pin the site tarball in the server: \`make console-sync VERSION=v2.0.1 SHA256=$tar_sum\`" >"$T/want.notes"
if cmp -s "$T/out/notes/NOTES.md" "$T/want.notes"; then
	ok build-ok-notes
else
	bad build-ok-notes "[$(cat "$T/out/notes/NOTES.md")]"
fi
d=$T/out/dist
want_go="0 linux amd64 build -trimpath -ldflags -s -w -X main.version=v2.0.1 -o $d/osconsole-v2.0.1-linux-amd64 ./cmd/osconsole
0 linux arm64 build -trimpath -ldflags -s -w -X main.version=v2.0.1 -o $d/osconsole-v2.0.1-linux-arm64 ./cmd/osconsole
0 darwin arm64 build -trimpath -ldflags -s -w -X main.version=v2.0.1 -o $d/osconsole-v2.0.1-darwin-arm64 ./cmd/osconsole
0 windows amd64 build -trimpath -ldflags -s -w -X main.version=v2.0.1 -o $d/osconsole-v2.0.1-windows-amd64.exe ./cmd/osconsole"
if [ "$(go_log)" = "$want_go" ]; then
	ok build-ok-go
else
	bad build-ok-go "
  got:  [$(go_log)]
  want: [$want_go]"
fi
# No host path in what build.sh prints (pack.sh prints the tarball's path).
case "$OUT$ERR" in
*"$T"*) bad build-ok-no-path "[$OUT] [$ERR]" ;;
*) ok build-ok-no-path ;;
esac

# A relative OUT, from the checkout.
build_dir
build v2.0.1 out
if [ "$CODE" = 0 ] && [ "$(cd "$T/w/out/dist" && LC_ALL=C ls -A)" = "$want_assets" ] &&
	[ -s "$T/w/out/notes/NOTES.md" ]; then
	ok build-relative-out
else
	bad build-relative-out "code $CODE [$ERR]"
fi

# A SHA256SUMS left in OUT/dist from an earlier run is not hashed into the
# new one.
build_dir
mkdir -p "$T/out/dist"
echo stale >"$T/out/dist/SHA256SUMS"
build v2.0.1 "$T/out"
if [ "$CODE" = 0 ] && [ "$(cut -d ' ' -f 3- "$T/out/dist/SHA256SUMS")" = "$want_sums" ] &&
	(cd "$T/out/dist" && sha256sum -c SHA256SUMS >/dev/null); then
	ok build-stale-sums
else
	bad build-stale-sums "code $CODE [$(cat "$T/out/dist/SHA256SUMS")]"
fi

build_dir
build v2.0 "$T/out"
want build-bad-tag 1 '' "$F1"
if [ ! -e "$T/out" ] && [ -z "$(go_log)" ]; then
	ok build-bad-tag-nothing-written
else
	bad build-bad-tag-nothing-written
fi

for row in 'rc|v2.0.1-rc.1' 'no-v|2.0.1' 'empty|'; do
	build_dir
	build "${row#*|}" "$T/out"
	want "build-bad-tag-${row%%|*}" 1 '' "$F1"
done

# An OUT that cannot be made: only the release: line, never mkdir's own
# message (GNU mkdir names the path).
build_dir
mkdir -p "$T/ro"
chmod 0500 "$T/ro"
if [ -w "$T/ro" ]; then
	ok 'build-out-unwritable (skipped: root writes to a 0500 directory)'
else
	build v2.0.1 "$T/ro/out"
	want build-out-unwritable 1 '' 'release: OUT/dist and OUT/notes cannot be made'
	if [ -z "$(go_log)" ]; then
		ok build-out-unwritable-no-go
	else
		bad build-out-unwritable-no-go "[$(go_log)]"
	fi
fi
chmod 0700 "$T/ro"

# refused NAME TEXT: the row NAME wants exit 1 with TEXT alone on stderr, no
# host path, and no go build: OUT is judged before pack.sh and go run.
refused() {
	want "$1" 1 '' "$2"
	case "$OUT$ERR" in
	*"$T"*) bad "$1-no-path" "[$OUT] [$ERR]" ;;
	*) ok "$1-no-path" ;;
	esac
	if [ -z "$(go_log)" ]; then
		ok "$1-no-go"
	else
		bad "$1-no-go" "[$(go_log)]"
	fi
}

# An OUT/dist or OUT/notes that exists but cannot be written: mkdir -p
# succeeds on it, so the refusal comes before pack.sh's mktemp or the notes'
# redirection, whose messages name the path.
for d in dist notes; do
	build_dir
	mkdir -p "$T/out/dist" "$T/out/notes"
	chmod 0500 "$T/out/$d"
	if [ -w "$T/out/$d" ]; then
		chmod 0700 "$T/out/$d"
		ok "build-$d-unwritable (skipped: root writes to a 0500 directory)"
	else
		build v2.0.1 "$T/out"
		chmod 0700 "$T/out/$d"
		refused "build-$d-unwritable" 'release: OUT/dist and OUT/notes cannot be written'
	fi
done

# A NOTES.md that cannot be made in an OUT/notes that can be written:
# OUT/notes cannot be entered, or NOTES.md is read-only or a directory. The
# shell's message for the notes' redirection names the path.
build_dir
mkdir -p "$T/out/dist" "$T/out/notes"
chmod 0200 "$T/out/notes"
if (cd "$T/out/notes") 2>/dev/null; then
	chmod 0700 "$T/out/notes"
	ok 'build-notes-unenterable (skipped: root enters a 0200 directory)'
else
	build v2.0.1 "$T/out"
	chmod 0700 "$T/out/notes"
	refused build-notes-unenterable 'release: OUT/notes/NOTES.md cannot be written'
fi
build_dir
mkdir -p "$T/out/notes"
echo old >"$T/out/notes/NOTES.md"
chmod 0444 "$T/out/notes/NOTES.md"
if [ -w "$T/out/notes/NOTES.md" ]; then
	ok 'build-notes-readonly (skipped: root writes to a 0444 file)'
else
	build v2.0.1 "$T/out"
	refused build-notes-readonly 'release: OUT/notes/NOTES.md cannot be written'
fi
build_dir
mkdir -p "$T/out/notes/NOTES.md"
build v2.0.1 "$T/out"
refused build-notes-dir 'release: OUT/notes/NOTES.md cannot be written'

# An OUT/dist that can be written but not read: its list cannot be taken.
build_dir
mkdir -p "$T/out/dist"
chmod 0300 "$T/out/dist"
if [ -r "$T/out/dist" ]; then
	chmod 0700 "$T/out/dist"
	ok 'build-dist-unreadable (skipped: root reads a 0300 directory)'
else
	build v2.0.1 "$T/out"
	chmod 0700 "$T/out/dist"
	refused build-dist-unreadable 'release: OUT/dist cannot be read'
fi

# A SHA256SUMS that is a directory: rm's own message names the path.
build_dir
mkdir -p "$T/out/dist/SHA256SUMS"
build v2.0.1 "$T/out"
want build-sums-dir 1 '' 'release: SHA256SUMS cannot be written: OUT/dist holds something that is not a file'

build_dir
build v2.0.1
want build-usage 2 '' 'usage: sh scripts/release/build.sh TAG OUT'
build_dir
build v2.0.1 ''
want build-usage-empty-out 2 '' 'usage: sh scripts/release/build.sh TAG OUT'

# A build that writes nothing: the list check names both lists.
build_dir
echo windows/amd64 >"$T/fakego/skip"
build v2.0.1 "$T/out"
want build-missing-asset 1 '' "$LIST_ERR
built:
  SHA256SUMS
  $TAR
  osconsole-v2.0.1-darwin-arm64
  osconsole-v2.0.1-linux-amd64
  osconsole-v2.0.1-linux-arm64
expected:
  SHA256SUMS
  $TAR
  osconsole-v2.0.1-darwin-arm64
  osconsole-v2.0.1-linux-amd64
  osconsole-v2.0.1-linux-arm64
  osconsole-v2.0.1-windows-amd64.exe"

# A file left in OUT/dist, hidden or not, is not an asset.
for stray in stray .stray; do
	build_dir
	mkdir -p "$T/out/dist"
	echo x >"$T/out/dist/$stray"
	build v2.0.1 "$T/out"
	case $ERR in
	"$LIST_ERR${nl}built:"*"  $stray${nl}"*) want "build-extra-asset-$stray" 1 '' - ;;
	*) bad "build-extra-asset-$stray" "code $CODE [$ERR]" ;;
	esac
done

build_dir
mkdir -p "$T/out/dist/stray"
build v2.0.1 "$T/out"
want build-extra-dir 1 '' 'release: SHA256SUMS cannot be written: OUT/dist holds something that is not a file'

# go's own message is not printed: it can hold a host path. The refusal
# names the command that shows it.
build_dir
echo darwin/arm64 >"$T/fakego/fail"
build v2.0.1 "$T/out"
want build-go-fails 1 '' 'release: osconsole does not build for darwin/arm64: run CGO_ENABLED=0 GOOS=darwin GOARCH=arm64 go build ./cmd/osconsole'

if is_host_amd64; then
	build_dir
	echo 'osconsole dev' >"$T/fakego/print"
	build v2.0.1 "$T/out"
	want build-wrong-version 1 '' 'release: osconsole prints the wrong version'
	build_dir
	echo 'osconsole v2.0.1 ' >"$T/fakego/print"
	build v2.0.1 "$T/out"
	want build-wrong-version-space 1 '' 'release: osconsole prints the wrong version'
	build_dir
	printf '#!/bin/sh\nexit 3\n' >"$T/fakego/print-script"
	echo linux/amd64 >"$T/fakego/skip"
	mkdir -p "$T/out/dist"
	cp "$T/fakego/print-script" "$T/out/dist/osconsole-v2.0.1-linux-amd64"
	chmod 0755 "$T/out/dist/osconsole-v2.0.1-linux-amd64"
	build v2.0.1 "$T/out"
	want build-version-fails 1 '' 'release: osconsole prints the wrong version'
	# Only stdout is the version; stderr is not shown.
	build_dir
	printf '#!/bin/sh\necho "osconsole v2.0.1"\necho "%s" >&2\n' "a note in $T" >"$T/fakego/print-script"
	echo linux/amd64 >"$T/fakego/skip"
	mkdir -p "$T/out/dist"
	cp "$T/fakego/print-script" "$T/out/dist/osconsole-v2.0.1-linux-amd64"
	chmod 0755 "$T/out/dist/osconsole-v2.0.1-linux-amd64"
	build v2.0.1 "$T/out"
	want build-version-stderr 0 - ''
else
	ok 'build-wrong-version (not a linux/amd64 host: skipped)'
fi

# Under a locale that collates, ls and the glob would not sort bytewise.
# Only where such a locale is installed.
loc=$(locale -a 2>/dev/null | grep -ix -e 'en_US[.]utf-\{0,1\}8' | head -n 1) || loc=''
if [ -n "$loc" ]; then
	build_dir
	run env LC_ALL="$loc" PATH="$T/bin:$PATH" sh "$SCRIPTS/build.sh" v2.0.1 "$T/out"
	want build-locale 0 - "$host_note"
else
	ok 'build-locale (no en_US.UTF-8 locale: skipped)'
fi

# pack.sh refuses first, before any go build.
build_dir
rm site/index.html
build v2.0.1 "$T/out"
want build-no-site 1 '' 'pack: site/index.html is missing: run npm run build
release: the site tarball could not be packed'
if [ -z "$(go_log)" ]; then
	ok build-no-site-no-go
else
	bad build-no-site-no-go
fi

build_dir
printf '# Changelog\n\n## Unreleased\n' >CHANGELOG.md
build v2.0.1 "$T/out"
want build-no-section 1 '' 'release: CHANGELOG.md has no section "## v2.0.1 (YYYY-MM-DD)"'

finish
