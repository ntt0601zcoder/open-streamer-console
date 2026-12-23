package main

import (
	"crypto/pbkdf2"
	"crypto/sha256"
	"encoding/base64"
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"syscall"
	"testing"
	"time"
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
	text, err := configText(users, []string{"http://127.0.0.1:1"}, "secret-0123456789abcdef", "pass-0123456789", "hdr", dirs, options{})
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

// goldenConfig is configText with fixed arguments and opt, each password hash replaced by HASH.
func goldenConfig(t *testing.T, opt options) string {
	t.Helper()
	users := []user{
		{name: "e2e-editor", role: "editor", password: "pw-0123456789"},
		{name: "e2e-token", role: "token", password: "pw-9876543210", streams: []string{openStream, protStream}},
	}
	dirs := map[string]string{"assets": "/w/assets", "media": "/w/media", "dvr": "/w/dvr"}
	text, err := configText(users, []string{"http://127.0.0.1:1", "https://127.0.0.1:2"},
		"secret-0123456789abcdef", "pass-0123456789", "hdr", dirs, opt)
	if err != nil {
		t.Fatal(err)
	}
	return regexp.MustCompile(`pbkdf2-sha256\$[^"]*`).ReplaceAllString(text, "HASH")
}

// entry is the lines of the list entry "- <key>: <name>" under the
// top-level section, dedented; "" without one.
func entry(text, section, key, name string) string {
	_, body, ok := strings.Cut("\n"+text, "\n"+section+":\n")
	if !ok {
		return ""
	}
	var out []string
	in := false
	for _, line := range strings.Split(body, "\n") {
		if line == "" || line[0] != ' ' {
			break
		}
		if strings.HasPrefix(line, "  - ") {
			in = line == "  - "+key+": "+name
		}
		if in {
			out = append(out, line[2:])
		}
	}
	return strings.Join(out, "\n")
}

// TestConfigV201 checks the v2.0.1 fixtures. Without -v201 the config is
// byte for byte the golden one, made by the writer before it had the flag;
// with it, the two policies and three streams are added; with a transcoder
// too, the two ladder streams and server.transcoder.binary.
func TestConfigV201(t *testing.T) {
	golden, err := os.ReadFile("testdata/config.golden.yaml")
	if err != nil {
		t.Fatal(err)
	}
	if got := goldenConfig(t, options{}); got != string(golden) {
		t.Errorf("without -v201 the config is not today's:\n%s", got)
	}

	const bin = `/w/ostranscoder-amd64/ostranscoder`
	plain, ladder := goldenConfig(t, options{v201: true}), goldenConfig(t, options{v201: true, transcoder: bin})

	vod := "- url: \"media://h264_aac.mp4\"\n"
	oneInput := "  inputs:\n    " + vod
	always := []struct{ section, key, name, want string }{
		{"policies", "code", "osc-deny", "- code: osc-deny\n  deny_ips: [\"127.0.0.0/8\", \"::1/128\"]"},
		{"policies", "code", "osc-require", "- code: osc-require\n  require_token: true"},
		{"streams", "name", "osc-switch", "- name: osc-switch\n" + oneInput +
			"    - url: \"media://h264_aac_loop.ts\"\n  outputs:\n    hls: true\n    httpts: true"},
		{"streams", "name", "osc-policy", "- name: osc-policy\n" + oneInput +
			"  outputs:\n    hls: true\n    httpts: true\n  playback_policy: osc-deny"},
		{"streams", "name", "osc-reqtok", "- name: osc-reqtok\n" + oneInput +
			"  outputs:\n    hls: true\n    httpts: true\n  playback_policy: osc-require"},
	}
	for _, text := range []string{plain, ladder} {
		for _, e := range always {
			if got := entry(text, e.section, e.key, e.name); got != e.want {
				t.Errorf("%s %s:\n%s\nwant:\n%s", e.section, e.name, got, e.want)
			}
		}
	}

	for _, no := range []string{"osc-ladder", "osc-hevc", "transcoder:", "transcode:"} {
		if strings.Contains(plain, no) {
			t.Errorf("without a transcoder the config holds %s", no)
		}
	}
	if !strings.Contains(ladder, "  transcoder:\n    binary: \""+bin+"\"\n") {
		t.Error("the config lacks server.transcoder.binary")
	}
	out := "\n  outputs:\n    hls: true\n    dash: true\n    httpts: true"
	for name, want := range map[string]string{
		"osc-ladder": "- name: osc-ladder\n" + oneInput + "  transcode:\n    renditions:\n" +
			"      - label: 720p\n        codec: h264\n        height: 720\n        bitrate_kbps: 2500\n" +
			"      - label: 360p\n        codec: h264\n        profile: main\n        height: 360\n        bitrate_kbps: 800\n" +
			"    video:\n      keyframe_interval_sec: 2" + out,
		"osc-hevc": "- name: osc-hevc\n" + oneInput + "  transcode:\n    renditions:\n" +
			"      - label: 540p\n        codec: h265\n        profile: main\n        encoder: x265\n        preset: ultrafast\n        height: 540\n        bitrate_kbps: 1200\n" +
			"      - label: 360p\n        codec: h264\n        height: 360\n        bitrate_kbps: 800" + out,
	} {
		if got := entry(ladder, "streams", "name", name); got != want {
			t.Errorf("%s:\n%s\nwant:\n%s", name, got, want)
		}
	}
	for text, n := range map[string]int{string(golden): 7, plain: 10, ladder: 12} {
		_, streams, _ := strings.Cut(text, "\nstreams:\n")
		if got := strings.Count("\n"+streams, "\n  - name: "); got != n {
			t.Errorf("%d streams, want %d", got, n)
		}
	}
}

// TestV201Env checks the v2.0.1 names of the env contract: none without
// -v201, and the ladder streams only with a transcoder.
func TestV201Env(t *testing.T) {
	if got := v201Env(options{}); len(got) != 0 {
		t.Errorf("without -v201: %v", got)
	}
	want := map[string]string{
		"OSC_E2E_V201":            "1",
		"OSC_E2E_SWITCH_STREAM":   "osc-switch",
		"OSC_E2E_POLICY_STREAM":   "osc-policy",
		"OSC_E2E_REQTOKEN_STREAM": "osc-reqtok",
		"OSC_E2E_DENY_POLICY":     "osc-deny",
		"OSC_E2E_REQUIRE_POLICY":  "osc-require",
	}
	if got := v201Env(options{v201: true}); !maps.Equal(got, want) {
		t.Errorf("with -v201: %v", got)
	}
	want["OSC_E2E_LADDER_STREAM"], want["OSC_E2E_HEVC_STREAM"] = "osc-ladder", "osc-hevc"
	if got := v201Env(options{v201: true, transcoder: "/w/t"}); !maps.Equal(got, want) {
		t.Errorf("with -v201 and a transcoder: %v", got)
	}
}

// TestMediaFixtures checks the files the media mount holds, and that the
// server under test has each one (OSV2_SERVER_DIR: a v2.0.1 checkout).
func TestMediaFixtures(t *testing.T) {
	if got := mediaFixtures(false); !slices.Equal(got, []string{"h264_aac.mp4"}) {
		t.Errorf("without -v201: %v", got)
	}
	all := mediaFixtures(true)
	if !slices.Equal(all, []string{"h264_aac.mp4", "h264_aac_loop.ts"}) {
		t.Errorf("with -v201: %v", all)
	}
	server := os.Getenv("OSV2_SERVER_DIR")
	if server == "" {
		t.Skip("OSV2_SERVER_DIR is not set: no server checkout to look for the fixtures in")
	}
	for _, name := range all {
		if _, err := os.Stat(filepath.Join(server, "testdata", "fixtures", name)); err != nil {
			t.Errorf("the server has no fixture %s", name)
		}
	}
}

// TestStopProcsKillsWhatIgnoresTerm starts two processes that ignore
// SIGTERM: stopProcs must SIGKILL both once the limit runs out, not wait on
// the second forever.
func TestStopProcsKillsWhatIgnoresTerm(t *testing.T) {
	h := &harness{work: t.TempDir()}
	script := `trap '' TERM; echo ready; while :; do sleep 0.1; done`
	for range 2 {
		_, lines, err := h.spawn("stubborn", "/bin/sh", []string{"-c", script}, nil, true)
		if err != nil {
			t.Fatal(err)
		}
		select {
		case <-lines:
		case <-time.After(10 * time.Second):
			t.Fatal("the child never said ready")
		}
	}
	// A failing run leaves no stubborn child behind.
	t.Cleanup(func() {
		for _, p := range h.procs {
			_ = syscall.Kill(-p.cmd.Process.Pid, syscall.SIGKILL)
		}
	})
	const limit = 500 * time.Millisecond
	start := time.Now()
	done := make(chan struct{})
	go func() {
		stopProcs(h.procs, limit)
		close(done)
	}()
	select {
	case <-done:
	case <-time.After(limit + 5*time.Second):
		t.Fatal("stopProcs did not return within the limit plus 5 s")
	}
	if took := time.Since(start); took < limit {
		t.Errorf("stopProcs returned after %v, before the limit: SIGTERM should not have stopped them", took)
	}
	for _, p := range h.procs {
		select {
		case <-p.done:
		default:
			t.Error("a process is still running")
		}
	}
}

// TestCheckFlagsHostPathsAndDroppedSecrets checks the stop-time checks.
func TestCheckFlagsHostPathsAndDroppedSecrets(t *testing.T) {
	dir := t.TempDir()
	cfg := dir + "/c.yaml"
	if err := os.WriteFile(cfg, []byte("token_secret: \"s3cret-token\"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	h := &harness{
		work:      dir,
		config:    cfg,
		sentinels: map[string]string{"s3cret-token": "sessions.token_secret", "pass-x": "the passphrase"},
		kept:      []string{"s3cret-token"},
	}
	p := &proc{name: "openstreamer"}
	p.write([]byte("level=INFO msg=started\n"))
	h.procs = []*proc{p}
	if h.check() != 0 {
		t.Fatal("a clean run failed the check")
	}
	h.kept = append(h.kept, "pass-x")
	if h.check() == 0 {
		t.Error("a passphrase missing from the config passed the check")
	}
	h.kept = h.kept[:1]
	p.write([]byte("msg=opened file=" + dir + "/x\n"))
	if h.check() == 0 {
		t.Error("a host path in the output passed the check")
	}

	token := "ossi_" + strings.Repeat("a", 43)
	q := &proc{name: "openstreamer"}
	q.write([]byte("msg=request token=" + token + "\n"))
	h.procs = []*proc{q}
	if h.check() == 0 {
		t.Error("a login session's token in the output passed the check")
	}
	if got := h.scrub(q.output()); strings.Contains(got, token) {
		t.Error("scrub left a login session's token")
	}
}
