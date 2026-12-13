#!/bin/sh
# Tests scripts/release/plan.sh (R-RL5, R-RL12): each row builds a throw-away
# git repository and checks the exit code, stdout and stderr exactly.
#
# usage: sh scripts/release/plan.test.sh
set -eu

. "$(dirname -- "$0")/testlib.sh"

nl='
'
P="tag=v2.0.1${nl}todo=true"
F0='release: the checkout is shallow: fetch the whole history'
F1='release: the version is not vMAJOR.MINOR.PATCH'
F2='release: the head of release is not a merge commit of main: merge the pull request with "Create a merge commit"'
F3="release: the pull request's source is not this repository's main"
F4='release: main is not in this checkout'
F5='release: the merged branch is not main'
F6='release: release holds content that main does not'
F7='release: v2.0.1 is already tagged: bump the version on main'
USAGE='usage: sh scripts/release/plan.sh [--pr | --rehearse]'

# pr_env REF REPO GHREPO: the three --pr variables, exported; pr_clear
# unsets them (testlib.sh's rule: no assignment in front of a function).
pr_env() {
	env_set RELEASE_PR_HEAD_REF "$1"
	env_set RELEASE_PR_HEAD_REPO "$2"
	env_set GITHUB_REPOSITORY "$3"
}
pr_clear() {
	env_clear RELEASE_PR_HEAD_REF RELEASE_PR_HEAD_REPO GITHUB_REPOSITORY
}

# commit_on BRANCH FILE: one commit on BRANCH adding FILE.
commit_on() {
	git checkout -q "$1"
	echo "$2" >"$2"
	git add "$2"
	git commit -q -m "$2"
}

new_repo
bump v2.0.1
merge_main
plan
want ok 0 "$P" ''

# F1: the version's form.
for row in 'rc|2.0.1-rc.1' 'two-parts|2.0' 'leading-zero|2.01.0' 'v-twice|v2.0.1' 'empty|' 'space|2.0.1 '; do
	new_repo
	raw "${row#*|}"
	merge_main
	plan
	want "${row%%|*}" 1 '' "$F1"
done

# A raw CR or newline inside a JSON string is invalid JSON: in crlf and
# two-lines jq cannot read package.json, the version is empty, and F1 comes
# from that. The json-* rows below give jq the same bytes through JSON
# escapes, so that is_final and the one-newline strip are what refuse them.
new_repo
raw "$(printf '2.0.1\r')"
merge_main
plan
want crlf 1 '' "$F1"

# A byte order mark inside the version: jq skips one before the document.
new_repo
raw "$(printf '\357\273\2772.0.1')"
merge_main
plan
want bom 1 '' "$F1"

new_repo
raw "$(printf '2.0.1\n2.0.2')"
merge_main
plan
want two-lines 1 '' "$F1"

for row in 'json-cr|2.0.1\r' 'json-trailing-nl|2.0.1\n' 'json-two-lines|2.0.1\n2.0.2'; do
	new_repo
	raw "${row#*|}"
	merge_main
	plan
	want "${row%%|*}" 1 '' "$F1"
done

# release_version itself failing, as the server's `cat VERSION` does with no
# VERSION file: F1, one line, and the tool's own message is not printed.
new_repo
bump v2.0.1
merge_main
mkdir "$T/stub"
cp "$SCRIPTS/lib.sh" "$SCRIPTS/plan.sh" "$T/stub/"
printf '%s\n' 'release_version() { cat VERSION; }' 'release_checks() { :; }' >"$T/stub/repo.sh"
scripts=$SCRIPTS
SCRIPTS=$T/stub
plan
want version-fails 1 '' "$F1"
plan --rehearse
want version-fails-rehearse 1 '' "$F1"
SCRIPTS=$scripts
rm -rf "${T:?}/stub"

# The nothing-to-do exit.
new_repo
bump v2.0.1
merge_main
git tag v2.0.1
plan
want nothing-to-do 0 "tag=v2.0.1${nl}todo=false" 'release: v2.0.1 is already tagged at this commit: nothing to do'

new_repo
bump v2.0.1
merge_main
git tag -a -m x v2.0.1
plan
want nothing-to-do-annotated 0 "tag=v2.0.1${nl}todo=false" 'release: v2.0.1 is already tagged at this commit: nothing to do'

# F7 and F8: the tags.
new_repo
git tag v2.0.1
bump v2.0.1
merge_main
plan
want tagged-elsewhere 1 '' "$F7"

new_repo
git tag v2.0.5
bump v2.0.1
merge_main
plan
want backwards 1 '' 'release: v2.0.1 is not above v2.0.5, the highest version tagged'

new_repo
git tag v2.0.9
bump v2.0.10
merge_main
plan
want numeric 0 "tag=v2.0.10${nl}todo=true" ''

new_repo
git tag v2.0.10
bump v2.0.9
merge_main
plan
want numeric-back 1 '' 'release: v2.0.9 is not above v2.0.10, the highest version tagged'

# MINOR compared as a number, and the highest tag kept, not the last listed
# (git tag -l lists v2.10.0 before v2.9.0).
new_repo
git tag v2.9.0
git tag v2.10.0
bump v2.9.5
merge_main
plan
want numeric-minor 1 '' 'release: v2.9.5 is not above v2.10.0, the highest version tagged'

new_repo
git tag v3.0.0-rc.1
git tag vfoo
bump v2.0.1
merge_main
plan
want other-tags-ignored 0 "$P" ''

# top_tag on the refs/tags/... names Task 4's gh_tags gives it.
if OUT=$(
	. "$SCRIPTS/lib.sh"
	printf 'refs/tags/v2.0.9\nrefs/tags/v2.0.10\nrefs/tags/vfoo\n' | top_tag
); then CODE=0; else CODE=$?; fi
ERR=''
want top-tag-refs 0 v2.0.10 ''

# F2: the merge method.
new_repo
bump v2.0.1
git checkout -q release
git merge -q --squash main >/dev/null
git commit -q -m s
plan
want squash 1 '' "$F2"

new_repo
commit_on release direct
plan
want direct-commit 1 '' "$F2"

# x starts before the bump: a branch that contains main would reduce the
# octopus to a merge of x alone.
new_repo
git branch x
bump v2.0.1
commit_on x octo
git checkout -q release
git merge -q --no-ff --no-edit main x >/dev/null
plan
want octopus 1 '' "$F2"

# F2 before F3: a wrong merge shape from a wrong source is blamed on the shape.
new_repo
commit_on release direct
pr_env fix o/r o/r
plan --pr
want pr-not-merge 1 '' "$F2"
pr_clear

# F5, F6: what was merged.
new_repo
git checkout -q -b x main
fixture v2.0.1
git add -A
git commit -q -m x
git checkout -q release
git merge -q --no-ff --no-edit x
plan
want not-main 1 '' "$F5"

new_repo
commit_on release extra
bump v2.0.1
merge_main
plan
want dirty-release 1 '' "$F6"

new_repo
bump v2.0.1
c=$(git rev-parse HEAD)
bump v2.0.2
git checkout -q release
git merge -q --no-ff --no-edit "$c"
plan
want old-main-commit 0 "$P" ''

# F4, F0: the checkout.
new_repo
bump v2.0.1
merge_main
env_set RELEASE_MAIN_REF nosuch
plan
want no-main 1 '' "$F4"
env_clear RELEASE_MAIN_REF

# RELEASE_MAIN_REF unset: plan.sh's own default, origin/main, in a clone.
# testlib.sh's plan always gives main, so plan.sh is run directly here.
new_repo
bump v2.0.1
merge_main
git clone -q "file://$T/repo" "$T/clone"
cd "$T/clone" || exit 1
git checkout -q release
if sh "$SCRIPTS/plan.sh" >"$T/plan.out" 2>"$T/plan.err"; then CODE=0; else CODE=$?; fi
OUT=$(cat "$T/plan.out")
ERR=$(cat "$T/plan.err")
want default-main-ref 0 "$P" ''
cd "$T" || exit 1
rm -rf "${T:?}/clone"

new_repo
bump v2.0.1
merge_main
git clone -q --depth 1 --branch release "file://$T/repo" "$T/shallow"
cd "$T/shallow" || exit 1
plan
want shallow 1 '' "$F0"
cd "$T" || exit 1
rm -rf "${T:?}/shallow"

# F11: the changelog.
new_repo
bump v2.0.1
grep -v '^## v2\.0\.1 ' CHANGELOG.md >"$T/changelog"
cp "$T/changelog" CHANGELOG.md
git commit -q -a -m 'no section'
merge_main
plan
want no-changelog 1 '' 'release: CHANGELOG.md has no section "## v2.0.1 (YYYY-MM-DD)"'

# The heading is there, but not with a date in the form YYYY-MM-DD.
for row in 'changelog-no-date|## v2.0.1' 'changelog-bad-date|## v2.0.1 (soon)'; do
	new_repo
	bump v2.0.1
	sed "s/^## v2\.0\.1 .*/${row#*|}/" CHANGELOG.md >"$T/changelog"
	cp "$T/changelog" CHANGELOG.md
	git commit -q -a -m 'no date'
	merge_main
	plan
	want "${row%%|*}" 1 '' 'release: CHANGELOG.md has no section "## v2.0.1 (YYYY-MM-DD)"'
done

# --pr: the gate on the pull request's test merge commit.
new_repo
bump v2.0.1
merge_main
pr_env main o/r o/r
plan --pr
want pr-ok 0 "$P" ''
pr_env fix o/r o/r
plan --pr
want pr-other-branch 1 '' "$F3"
pr_env main x/r o/r
plan --pr
want pr-fork 1 '' "$F3"
pr_env main '' ''
plan --pr
want pr-repo-empty 1 '' "$F3"
pr_clear
plan --pr
want pr-unset 1 '' "$F3"

new_repo
bump v2.0.1
merge_main
git tag v2.0.1
pr_env main o/r o/r
plan --pr
want pr-tag-at-head 1 '' "$F7"
pr_clear

# --rehearse: F0, F1 and this repository's checks only.
new_repo
git tag v2.0.0
plan --rehearse
want rehearse 0 "tag=v2.0.0${nl}todo=true" 'release: rehearsal of v2.0.0: nothing will be published'

new_repo
raw 2.0
plan --rehearse
want rehearse-bad-form 1 '' "$F1"

new_repo
bump v2.0.1
grep -v '^## v2\.0\.1 ' CHANGELOG.md >"$T/changelog"
cp "$T/changelog" CHANGELOG.md
git commit -q -a -m 'no section'
plan --rehearse
want rehearse-no-changelog 1 '' 'release: CHANGELOG.md has no section "## v2.0.1 (YYYY-MM-DD)"'

# The harness: testlib.sh stops when mktemp fails, also in a caller without
# set -e, before any command can run on an empty T. rm and git are stubs
# that only log, so a broken testlib.sh cannot touch /repo even here.
h=$T/harness
mkdir -p "$h/release" "$h/bin"
cp "$SCRIPTS/testlib.sh" "$SCRIPTS/fixture.sh" "$h/release/"
# shellcheck disable=SC2016 # expanded by the script being written
printf '%s\n' '. "$(dirname -- "$0")/testlib.sh"' 'echo "T=[$T]"' new_repo 'echo reached' >"$h/release/caller.test.sh"
for tool in rm git; do
	# shellcheck disable=SC2016 # expanded by the script being written
	printf '#!/bin/sh\necho "%s $*" >>"$HARNESS_LOG"\n' "$tool" >"$h/bin/$tool"
	chmod +x "$h/bin/$tool"
done
cd "$h" || exit 1
if HARNESS_LOG=$h/log TMPDIR=$h/missing PATH="$h/bin:$PATH" sh "$h/release/caller.test.sh" >"$h/out" 2>/dev/null; then
	CODE=0
else
	CODE=$?
fi
OUT=$(cat "$h/out")
ERR=''
want harness-no-tmp 1 '' -
if [ -e "$h/log" ]; then bad harness-no-tmp-calls "$(cat "$h/log")"; else ok harness-no-tmp-calls; fi
cd "$T" || exit 1
rm -rf "${T:?}/harness"

# Usage.
cd "$T" || exit 1
plan --nope
want usage 2 '' "$USAGE"

finish
