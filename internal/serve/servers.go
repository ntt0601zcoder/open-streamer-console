package serve

import (
	"errors"
	"fmt"
	"net/netip"
	"regexp"
	"strconv"
	"strings"
)

// EnvServers is the named server list that osconsole, and nothing else,
// reads (R-CN6).
const EnvServers = "OPENSTREAMER_CONSOLE_SERVERS"

// maxServers is the most entries EnvServers may hold.
const maxServers = 32

// Server is one entry of the list, as config.json writes it.
type Server struct {
	Name string `json:"name"`
	URL  string `json:"url"` // scheme://host:port
}

// asciiSpace is what is trimmed: ASCII white space only, as the console's
// parseAddress trims, so U+00A0 and U+FEFF stay and are refused.
// strings.TrimSpace would also trim U+0085 and U+00A0.
const asciiSpace = " \t\n\v\f\r"

// The rules an entry can break. They name the rule, never the value.
const (
	ruleNameRequired = "a name is required (name=address)"
	ruleName         = "the name is 1 to 40 letters, digits, spaces, '.', '_' or '-'"
	ruleRepeated     = "the name is repeated"
)

// errAddress is ParseAddress's one error, the rule's text.
var errAddress = errors.New("the address is not [http:// or https://]host:port")

// ParseServers parses EnvServers (R-CN6): entries split by ',', each
// name=address, with ASCII white space around entries, names and addresses
// trimmed. An empty (or blank) value is an empty, non-nil list. An error
// names the 1-based entry and the rule broken, never the value.
func ParseServers(env string) ([]Server, error) {
	if strings.Trim(env, asciiSpace) == "" {
		return []Server{}, nil
	}
	entries := strings.Split(env, ",")
	if len(entries) > maxServers {
		return nil, fmt.Errorf("console: servers: more than %d entries", maxServers)
	}
	out := make([]Server, 0, len(entries))
	seen := make(map[string]bool, len(entries))
	for i, entry := range entries {
		fail := func(rule string) ([]Server, error) {
			return nil, fmt.Errorf("console: servers: entry %d: %s", i+1, rule)
		}
		name, addr, ok := strings.Cut(strings.Trim(entry, asciiSpace), "=")
		name = strings.Trim(name, asciiSpace)
		switch {
		case !ok || name == "":
			return fail(ruleNameRequired)
		case !validName(name):
			return fail(ruleName)
		case seen[strings.ToLower(name)]:
			return fail(ruleRepeated)
		}
		u, err := ParseAddress(addr)
		if err != nil {
			return fail(err.Error())
		}
		seen[strings.ToLower(name)] = true
		out = append(out, Server{Name: name, URL: u})
	}
	return out, nil
}

// validName is 1 to 40 ASCII letters, digits, spaces, '.', '_' or '-'.
func validName(s string) bool {
	if len(s) > 40 {
		return false
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		ok := c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' ||
			c == ' ' || c == '.' || c == '_' || c == '-'
		if !ok {
			return false
		}
	}
	return s != ""
}

// addrShape is the console's SHAPE (src/api/address.ts): an optional
// scheme, a bracketed IPv6 literal or a run of name characters, and a port
// of 1 to 5 ASCII digits. The digits-only port is what refuses "+80" and
// "000080", which strconv.Atoi alone would take.
var addrShape = regexp.MustCompile(`^(?:([A-Za-z]+)://)?(\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9.-]+):([0-9]{1,5})$`)

var (
	octetRE = regexp.MustCompile(`^(?:0|[1-9][0-9]{0,2})$`)
	labelRE = regexp.MustCompile(`^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$`)
	// numericRE is a last label the WHATWG host parser takes for an IPv4
	// number ("ends in a number"), on a lower-cased host.
	numericRE = regexp.MustCompile(`^(?:[0-9]+|0x[0-9a-f]*)$`)
)

// ParseAddress parses a typed address, [http://|https://]host:port, and
// writes it back as scheme://host:port (R-CN6), exactly as the console's
// parseAddress does; contract/servers-cases.json holds the cases both pass.
//   - Only ASCII white space is trimmed.
//   - The scheme is http or https in any case, written lower-case; it
//     defaults to http.
//   - The host is lower-cased. It is an IPv6 literal in brackets (kept as
//     typed, never made canonical), a dotted quad when it is only digits
//     and dots, or a DNS name whose last label is no number (all digits,
//     or 0x and hex digits), which a browser would read as IPv4 and refuse.
//   - The port is 1 to 65535 and loses leading zeros.
//
// The error is the rule broken and never holds the text.
func ParseAddress(s string) (string, error) {
	m := addrShape.FindStringSubmatch(strings.Trim(s, asciiSpace))
	if m == nil {
		return "", errAddress
	}
	scheme := strings.ToLower(m[1])
	if scheme == "" {
		scheme = "http"
	}
	host := strings.ToLower(m[2])
	port, err := strconv.Atoi(m[3])
	if err != nil || (scheme != "http" && scheme != "https") || port < 1 || port > 65535 || !validHost(host) {
		return "", errAddress
	}
	return scheme + "://" + host + ":" + strconv.Itoa(port), nil
}

// validHost checks a lower-cased host that matched addrShape.
func validHost(host string) bool {
	if strings.HasPrefix(host, "[") {
		// The browser's URL parser decides in the console; netip agrees with
		// it on the characters addrShape lets in. An IPv4 address in
		// brackets is no IPv6 literal for either.
		a, err := netip.ParseAddr(host[1 : len(host)-1])
		return err == nil && a.Is6() && a.Zone() == ""
	}
	if strings.Trim(host, "0123456789.") == "" {
		parts := strings.Split(host, ".")
		if len(parts) != 4 {
			return false
		}
		for _, p := range parts {
			n, err := strconv.Atoi(p)
			if !octetRE.MatchString(p) || err != nil || n > 255 {
				return false
			}
		}
		return true
	}
	if len(host) > 253 {
		return false
	}
	labels := strings.Split(host, ".")
	for _, l := range labels {
		if !labelRE.MatchString(l) {
			return false
		}
	}
	return !numericRE.MatchString(labels[len(labels)-1])
}

// ParseHosts parses osconsole's -hosts: extra host names, split by ',',
// that may read config.json. Entries are ASCII-trimmed and lower-cased, an
// empty entry is skipped, and each must be a DNS name (IP literals and
// localhost are always allowed). An error names the 1-based entry, never
// the value.
func ParseHosts(s string) ([]string, error) {
	var out []string
	for i, h := range strings.Split(s, ",") {
		h = strings.ToLower(strings.Trim(h, asciiSpace))
		if h == "" {
			continue
		}
		if strings.Trim(h, "0123456789.") == "" || !validHost(h) || strings.HasPrefix(h, "[") {
			return nil, fmt.Errorf("osconsole: -hosts: entry %d: not a host name", i+1)
		}
		out = append(out, h)
	}
	return out, nil
}
