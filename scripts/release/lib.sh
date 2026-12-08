# scripts/release/lib.sh: the release scripts' shared functions. Sourced by
# every script; sourcing it runs nothing. The same file in the server and
# the console (shared.sha256): change it in the console first.
#
#   fail TEXT...    prints "release: TEXT" on stderr and exits 1
#   note TEXT...    prints "release: TEXT" on stderr
#   is_final V      status 0 when V is vMAJOR.MINOR.PATCH (FINAL) and holds
#                   no byte outside [v0-9.]
#   ver_gt A B      status 0 when the final version A is above B, comparing
#                   MAJOR, MINOR and PATCH as numbers
#   top_tag         stdin: tag names, bare or as refs/tags/..., one per line;
#                   stdout: the highest that is_final, or nothing
#   minor_of V      prints MAJOR.MINOR of V
#
# Messages name the rule broken, never a host path or a secret.

FINAL='^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$'

fail() {
	printf 'release: %s\n' "$*" >&2
	exit 1
}

note() {
	printf 'release: %s\n' "$*" >&2
}

# The case rejects a CR, a space, a byte order mark or a newline before grep,
# which would judge each line of a multi-line value alone.
is_final() {
	case ${1-} in
	'' | *[!v0-9.]*) return 1 ;;
	esac
	printf '%s\n' "$1" | grep -Eqx -- "$FINAL"
}

# _num_gt X Y: status 0 when the decimal X is above Y. Both have no leading
# zero, so the longer is the larger, and at equal length the bytewise order
# is the numeric one. No arithmetic, so no number is too long.
_num_gt() {
	if [ "${#1}" -ne "${#2}" ]; then
		[ "${#1}" -gt "${#2}" ]
		return
	fi
	[ "$1" != "$2" ] && [ "$(printf '%s\n%s\n' "$1" "$2" | LC_ALL=C sort | tail -n 1)" = "$1" ]
}

ver_gt() {
	_vg_a=${1#v}
	_vg_b=${2#v}
	_vg_a1=${_vg_a%%.*}
	_vg_b1=${_vg_b%%.*}
	_vg_a=${_vg_a#*.}
	_vg_b=${_vg_b#*.}
	_vg_a2=${_vg_a%%.*}
	_vg_b2=${_vg_b%%.*}
	_vg_a3=${_vg_a#*.}
	_vg_b3=${_vg_b#*.}
	if [ "$_vg_a1" != "$_vg_b1" ]; then
		_num_gt "$_vg_a1" "$_vg_b1"
	elif [ "$_vg_a2" != "$_vg_b2" ]; then
		_num_gt "$_vg_a2" "$_vg_b2"
	else
		_num_gt "$_vg_a3" "$_vg_b3"
	fi
}

top_tag() {
	_tt_top=''
	while IFS= read -r _tt_t || [ -n "$_tt_t" ]; do
		_tt_t=${_tt_t#refs/tags/}
		is_final "$_tt_t" || continue
		if [ -z "$_tt_top" ] || ver_gt "$_tt_t" "$_tt_top"; then
			_tt_top=$_tt_t
		fi
	done
	if [ -n "$_tt_top" ]; then
		printf '%s\n' "$_tt_top"
	fi
}

minor_of() {
	_mo=${1#v}
	printf '%s\n' "${_mo%.*}"
}
