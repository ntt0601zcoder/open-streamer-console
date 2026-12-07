package serve

import (
	"encoding/json"
	"os"
	"reflect"
	"strings"
	"testing"
)

// contractCases is contract/servers-cases.json, the one source of cases
// shared with the console's parseAddress (R-CN6).
type contractCases struct {
	Servers []struct {
		Note    string    `json:"note"`
		Env     string    `json:"env"`
		Servers *[]Server `json:"servers"`
		Error   *string   `json:"error"`
	} `json:"servers"`
	Addresses []struct {
		Note  string  `json:"note"`
		Input string  `json:"input"`
		URL   *string `json:"url"`
		Error *string `json:"error"`
	} `json:"addresses"`
}

func loadContract(t *testing.T) contractCases {
	t.Helper()
	b, err := os.ReadFile("../../contract/servers-cases.json")
	if err != nil {
		t.Fatalf("read the contract: %v", err)
	}
	var c contractCases
	if err := json.Unmarshal(b, &c); err != nil {
		t.Fatalf("parse the contract: %v", err)
	}
	if len(c.Servers) < 20 || len(c.Addresses) < 40 {
		t.Fatalf("the contract holds %d server and %d address cases; want at least 20 and 40", len(c.Servers), len(c.Addresses))
	}
	return c
}

func label(note, value string) string {
	if note != "" {
		return note
	}
	return value
}

func TestServersCases(t *testing.T) {
	c := loadContract(t)
	for _, tc := range c.Servers {
		t.Run(label(tc.Note, tc.Env), func(t *testing.T) {
			if (tc.Servers == nil) == (tc.Error == nil) {
				t.Fatal("a case needs exactly one of servers and error")
			}
			got, err := ParseServers(tc.Env)
			if tc.Error != nil {
				if err == nil {
					t.Fatalf("ParseServers = %v, want the error %q", got, *tc.Error)
				}
				if err.Error() != *tc.Error {
					t.Fatalf("error = %q, want %q", err, *tc.Error)
				}
				if got != nil {
					t.Fatalf("servers = %v on an error, want nil", got)
				}
				return
			}
			if err != nil {
				t.Fatalf("ParseServers: %v", err)
			}
			if got == nil {
				t.Fatal("servers = nil, want a non-nil list (config.json writes [])")
			}
			if !reflect.DeepEqual(got, *tc.Servers) {
				t.Fatalf("servers = %v, want %v", got, *tc.Servers)
			}
		})
	}
	for _, tc := range c.Addresses {
		t.Run("address "+label(tc.Note, tc.Input), func(t *testing.T) {
			if (tc.URL == nil) == (tc.Error == nil) {
				t.Fatal("a case needs exactly one of url and error")
			}
			got, err := ParseAddress(tc.Input)
			if tc.Error != nil {
				if err == nil || err.Error() != *tc.Error {
					t.Fatalf("ParseAddress = %q, %v; want the error %q", got, err, *tc.Error)
				}
				if got != "" {
					t.Fatalf("url = %q on an error, want empty", got)
				}
				return
			}
			if err != nil || got != *tc.URL {
				t.Fatalf("ParseAddress = %q, %v; want %q", got, err, *tc.URL)
			}
		})
	}
}

// TestPortSignAndLength pins the two port spellings that strconv.Atoi would
// take: an explicit sign and more than five digits (Task 6's review).
func TestPortSignAndLength(t *testing.T) {
	for _, in := range []string{"h:+80", "h:-80", "h:000080", "h:0000000001", "h: 80", "h:8_0", "h:0x50"} {
		if got, err := ParseAddress(in); err == nil {
			t.Errorf("ParseAddress(%q) = %q, want an error", in, got)
		}
	}
	if got, err := ParseAddress("h:00001"); err != nil || got != "http://h:1" {
		t.Errorf("ParseAddress(h:00001) = %q, %v; want http://h:1", got, err)
	}
}

func TestServersHideValues(t *testing.T) {
	for _, env := range []string{
		"x=secret-host.example:99999",
		"secret-host.example:1",
		"secret-host=",
		"a=h:1,secret-host/name=h:2",
		"a=h:1,secret-host=h:2,SECRET-HOST=h:3",
	} {
		_, err := ParseServers(env)
		if err == nil {
			t.Fatalf("ParseServers(%q): want an error", env)
		}
		if strings.Contains(strings.ToLower(err.Error()), "secret") {
			t.Fatalf("ParseServers(%q) = %q: the error holds the value", env, err)
		}
		if !strings.HasPrefix(err.Error(), "console: servers: ") {
			t.Fatalf("ParseServers(%q) = %q: want the console: servers: prefix", env, err)
		}
	}
	if _, err := ParseAddress("secret-host.example"); err == nil || strings.Contains(err.Error(), "secret") {
		t.Fatalf("ParseAddress: %v", err)
	}
}

func TestServersWhitespaceOnly(t *testing.T) {
	got, err := ParseServers(" \t ")
	if err != nil || got == nil || len(got) != 0 {
		t.Fatalf("ParseServers(white space) = %v, %v; want an empty list", got, err)
	}
}

func FuzzParseAddress(f *testing.F) {
	for _, s := range []string{"h:1", "[::1]:80", "HTTPS://H.example:0443", "1.2.3.4:5", "[::ffff:1.2.3.4]:1"} {
		f.Add(s)
	}
	f.Fuzz(func(t *testing.T, s string) {
		u, err := ParseAddress(s)
		if err != nil {
			if err.Error() != errAddress.Error() {
				t.Fatalf("error %q", err)
			}
			return
		}
		// A parsed address parses to itself.
		again, err := ParseAddress(u)
		if err != nil || again != u {
			t.Fatalf("ParseAddress(%q) = %q, %v; want itself", u, again, err)
		}
		if !strings.HasPrefix(u, "http://") && !strings.HasPrefix(u, "https://") {
			t.Fatalf("url %q has no scheme", u)
		}
	})
}

func TestParseHosts(t *testing.T) {
	got, err := ParseHosts(" Console.Example , ,ops.lan,")
	if err != nil || !reflect.DeepEqual(got, []string{"console.example", "ops.lan"}) {
		t.Fatalf("ParseHosts = %v, %v", got, err)
	}
	if got, err := ParseHosts(""); err != nil || got != nil {
		t.Fatalf("ParseHosts(\"\") = %v, %v", got, err)
	}
	for _, in := range []string{"a,secret_host", "secret-host.", "1.2.3.4", "[::1]", "secret-host:80", "a/b"} {
		_, err := ParseHosts(in)
		if err == nil {
			t.Fatalf("ParseHosts(%q): want an error", in)
		}
		if strings.Contains(err.Error(), "secret") || !strings.HasPrefix(err.Error(), "osconsole: -hosts: entry ") {
			t.Fatalf("ParseHosts(%q) = %q", in, err)
		}
	}
}
