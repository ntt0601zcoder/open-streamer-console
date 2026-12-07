package main

import (
	"crypto/pbkdf2"
	"crypto/sha256"
	"encoding/base64"
	"strings"
	"testing"
)

// TestHashPassword checks the server's format: pbkdf2-sha256$600000$<salt>$<key>,
// a 16-byte salt and a 32-byte key in unpadded standard base64, the key derived
// from the password with that salt.
func TestHashPassword(t *testing.T) {
	h, err := hashPassword("correct horse battery")
	if err != nil {
		t.Fatal(err)
	}
	f := strings.Split(h, "$")
	if len(f) != 4 || f[0] != "pbkdf2-sha256" || f[1] != "600000" {
		t.Fatalf("hash %q: want pbkdf2-sha256$600000$salt$key", h)
	}
	b64 := base64.RawStdEncoding.Strict()
	salt, err := b64.DecodeString(f[2])
	if err != nil || len(salt) != 16 {
		t.Fatalf("salt: %d bytes, %v", len(salt), err)
	}
	key, err := b64.DecodeString(f[3])
	if err != nil || len(key) != 32 {
		t.Fatalf("key: %d bytes, %v", len(key), err)
	}
	want, err := pbkdf2.Key(sha256.New, "correct horse battery", salt, 600000, 32)
	if err != nil || string(want) != string(key) {
		t.Fatal("the key is not PBKDF2-SHA-256 of the password")
	}
}

// TestRandText checks that a password fits the comma-separated sentinel list
// and the server's 12-byte minimum.
func TestRandText(t *testing.T) {
	for range 100 {
		s := randText(18)
		if strings.ContainsAny(s, ", \n") || len(s) < 12 {
			t.Fatalf("randText gave %d bytes with a separator or under 12 bytes", len(s))
		}
	}
}

// TestConfigTextQuotes checks that every string value is a YAML double-quoted scalar.
func TestConfigTextQuotes(t *testing.T) {
	users := []user{{name: "e2e-editor", role: "editor", password: "pw-0123456789"}}
	dirs := map[string]string{"assets": `/tmp/a "b"`, "media": "/tmp/m", "dvr": "/tmp/d"}
	text, err := configText(users, []string{"http://127.0.0.1:1"}, "secret-0123456789abcdef", "pass-0123456789", "hdr", dirs)
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		`assets_dir: "/tmp/a \"b\""`,
		`origins: ["http://127.0.0.1:1"]`,
		`token_secret: "secret-0123456789abcdef"`,
		`X-Osc-E2e-Key: "hdr"`,
		"  - name: cfg\n    outputs:\n      hls: true\n      dash: false\n",
	} {
		if !strings.Contains(text, want) {
			t.Errorf("the config lacks %q", want)
		}
	}
	if strings.Contains(text, "pw-0123456789") {
		t.Error("the config holds a password, not its hash")
	}
}
