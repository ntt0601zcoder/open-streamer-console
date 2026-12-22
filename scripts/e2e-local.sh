#!/bin/sh
# e2e:local (Task 20, Step 3): the console's end-to-end suite against a real
# server, with no browser and no Go on the host.
#
#   1. builds site/ with the Node in .nvmrc (node:<.nvmrc>-bookworm,
#      osv2-console-build-<pid>), unless site/ is newer than every source;
#   2. builds openstreamer (from OSV2_SERVER_DIR, default ../open-streamer,
#      at whatever is checked out there), osconsole and the harness in
#      golang:1.26.12-bookworm (osv2-console-gobuild-<pid>), into .e2e-bin/,
#      with Go's caches in OSC_E2E_CACHE (default
#      ${XDG_CACHE_HOME:-~/.cache}/open-streamer-console-e2e), outside the
#      tree so that gofmt -l . never walks the module cache;
#   3. runs the harness on the host, which writes .e2e-bin/e2e-env.json. A
#      server with the playback policies gets the v2.0.1 fixtures (-v201),
#      and with OSV2_TRANSCODER (its ostranscoder, inside the bundle that
#      `make ostranscoder` builds) the ladder streams too;
#   4. runs `npx playwright test` in the Task 0 image
#      (osv2-console-e2e-<pid>, --network host, --ipc=host), with the env
#      file, passing this script's arguments through (a spec, --project …);
#   5. stops the harness, which fails if any process printed a sentinel.
#
# Every container runs as the calling user with --rm and is stopped on an
# interrupt. Messages name the step, never a host path or a secret.
#
# usage: OSV2_SERVER_DIR=<server checkout> [OSV2_TRANSCODER=<bundle>/ostranscoder] \
#          npm run e2e:local [-- playwright args]
set -eu

cd "$(dirname "$0")/.."
ROOT=$(pwd)
PID=$$
BIN="$ROOT/.e2e-bin"
UIDGID="$(id -u):$(id -g)"

# The Task 0 image, pinned by digest (the plan's Probe, P6).
PW_IMAGE='mcr.microsoft.com/playwright:v1.65.1-noble@sha256:1507cbfc550a63a6b7396791ca4f00df17beb56342d2447b3f106c306f525579'
GO_IMAGE='golang:1.26.12-bookworm'
NODE_IMAGE="node:$(tr -d '[:space:]' < .nvmrc)-bookworm"

fail() {
	echo "e2e:local: $*" >&2
	exit 1
}

SERVER_DIR=${OSV2_SERVER_DIR:-../open-streamer}
[ -d "$SERVER_DIR/cmd/openstreamer" ] || fail "OSV2_SERVER_DIR is not an open-streamer checkout (it has no cmd/openstreamer)"
[ -f "$SERVER_DIR/testdata/fixtures/h264_aac.mp4" ] || fail "OSV2_SERVER_DIR has no testdata/fixtures/h264_aac.mp4"
SERVER_DIR=$(cd "$SERVER_DIR" && pwd)
[ -f "$SERVER_DIR/internal/api/openapi.json" ] || fail "OSV2_SERVER_DIR has no internal/api/openapi.json"
# The v2.0.1 fixtures hold keys an older server refuses.
V201=$(grep -q '"/api/v1/policies"' "$SERVER_DIR/internal/api/openapi.json" && echo 1 || echo 0)
[ -d node_modules/@playwright/test ] || fail "node_modules is missing: run npm ci first"
command -v docker > /dev/null || fail "docker is needed"

CACHE=${OSC_E2E_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/open-streamer-console-e2e}
mkdir -p "$CACHE/go" "$CACHE/mod" "$BIN/tmp"
CACHE=$(cd "$CACHE" && pwd)

HPID=
RUNNING=
cleanup() {
	if [ -n "$RUNNING" ]; then
		docker stop "$RUNNING" > /dev/null 2>&1 || true
	fi
	if [ -n "$HPID" ] && kill -0 "$HPID" 2> /dev/null; then
		kill -TERM "$HPID" 2> /dev/null || true
		wait "$HPID" 2> /dev/null || true
		rm -f "$BIN/e2e-env.json"
	fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# container NAME ARGS…: docker run --rm --name NAME ARGS…, in the background
# with a wait, so an INT or TERM to this script runs its trap (which stops
# the container) at once: a foreground command would hold the trap until it
# ended. It returns the container's exit status.
container() {
	RUNNING=$1
	shift
	docker run --rm --name "$RUNNING" "$@" &
	wait $!
}

# The transcoder, for the ladder streams: its whole bundle directory, since
# the binary loads libav from the lib/ beside it (DT_RPATH $ORIGIN/lib) only.
# It is copied under the worktree: the harness runs no binary from elsewhere.
BUNDLE="$BIN/ostranscoder-amd64"
rm -rf "${BUNDLE:?}"
V201_FLAG=
TRANSCODER_BIN=
if [ "$V201" = 1 ]; then
	V201_FLAG=-v201
	if [ -n "${OSV2_TRANSCODER:-}" ]; then
		[ -f "$OSV2_TRANSCODER" ] && [ -x "$OSV2_TRANSCODER" ] || fail "OSV2_TRANSCODER is not an executable file"
		# Before the copy: another binary's directory may be anything, a whole /usr/bin.
		[ "$(basename "$OSV2_TRANSCODER")" = ostranscoder ] || fail "OSV2_TRANSCODER is not named ostranscoder"
		[ -d "$(dirname "$OSV2_TRANSCODER")/lib" ] || fail "the transcoder bundle has no lib/ beside it"
		cp -a "$(dirname "$OSV2_TRANSCODER")" "$BUNDLE"
		TRANSCODER_BIN="$BUNDLE/ostranscoder"
		echo "e2e:local: v2.0.1 fixtures, with the ladder streams"
	else
		echo "e2e:local: v2.0.1 fixtures; no ladder stream without OSV2_TRANSCODER"
	fi
elif [ -n "${OSV2_TRANSCODER:-}" ]; then
	echo "e2e:local: this server is older than v2.0.1: OSV2_TRANSCODER is not used"
fi

# 1. The site, built by .nvmrc's Node only (R-CN14), when a source is newer than it.
if [ -f site/index.html ] &&
	[ -z "$(find src index.html vite.config.ts scripts/npm-notices.mjs tsconfig.json package.json package-lock.json .nvmrc -newer site/index.html -print 2> /dev/null | head -n 1)" ]; then
	echo "e2e:local: site/ is fresh"
else
	echo "e2e:local: building site/ in $NODE_IMAGE"
	container "osv2-console-build-$PID" --user "$UIDGID" -e HOME=/tmp \
		-v "$ROOT":/work -w /work "$NODE_IMAGE" npm run build > "$BIN/build.log" 2>&1 ||
		{
			tail -n 40 "$BIN/build.log" >&2
			fail "the site build failed"
		}
	RUNNING=
fi

# 2. openstreamer, osconsole (embedding site/) and the harness, pure Go.
echo "e2e:local: building openstreamer, osconsole and the harness in $GO_IMAGE"
container "osv2-console-gobuild-$PID" --user "$UIDGID" -e HOME=/tmp \
	-e GOCACHE=/cache/go -e GOMODCACHE=/cache/mod \
	-e GOFLAGS=-buildvcs=false -e CGO_ENABLED=0 \
	-v "$SERVER_DIR":/server:ro -v "$ROOT":/work -v "$CACHE":/cache -w /work "$GO_IMAGE" \
	sh -c 'cd /server && go build -trimpath -o /work/.e2e-bin/openstreamer ./cmd/openstreamer &&
		cd /work && go build -trimpath -o .e2e-bin/osconsole ./cmd/osconsole &&
		go build -trimpath -o .e2e-bin/harness ./e2e/harness' ||
	fail "the Go build failed"
RUNNING=

# 3. The harness, on the host. Its temporary directory is under .e2e-bin/tmp.
ENV_FILE="$BIN/e2e-env.json"
rm -f "$ENV_FILE"
TMPDIR="$BIN/tmp" "$BIN/harness" -server-bin "$BIN/openstreamer" -osconsole-bin "$BIN/osconsole" \
	-fixtures "$SERVER_DIR/testdata/fixtures" -out "$ENV_FILE" $V201_FLAG \
	${TRANSCODER_BIN:+-transcoder-bin "$TRANSCODER_BIN"} > "$BIN/harness.log" 2>&1 &
HPID=$!
deadline=$(($(date +%s) + 90))
until [ -f "$ENV_FILE" ]; do
	kill -0 "$HPID" 2> /dev/null || {
		cat "$BIN/harness.log" >&2
		HPID=
		fail "the harness stopped before it was ready"
	}
	[ "$(date +%s)" -lt "$deadline" ] || fail "the harness was not ready within 90 s"
	sleep 0.2
done
echo "e2e:local: the harness is ready"

# 4. The suite, in the pinned image.
set +e
container "osv2-console-e2e-$PID" --network host --ipc=host --user "$UIDGID" -e HOME=/tmp \
	-e OSC_E2E_ENV_FILE=/work/.e2e-bin/e2e-env.json -e CI="${CI:-}" \
	-v "$ROOT":/work -w /work "$PW_IMAGE" npx playwright test "$@"
rc=$?
set -e
RUNNING=

# 5. Stop the harness; it fails if any process printed a sentinel. The env
# file holds every test password and its server is gone: it goes too.
kill -TERM "$HPID"
set +e
wait "$HPID"
hrc=$?
set -e
HPID=
rm -f "$ENV_FILE"
cat "$BIN/harness.log"
[ "$hrc" -eq 0 ] || fail "the harness failed its checks at stop (exit $hrc)"
[ "$rc" -eq 0 ] || fail "playwright test failed (exit $rc)"
echo "e2e:local: passed"
