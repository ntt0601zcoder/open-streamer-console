// Command harness starts what the console's end-to-end suite runs against
// (Task 20): a real openstreamer and three osconsole instances, all on
// 127.0.0.1:0, then writes the env contract the specs read as JSON.
//
//	harness -server-bin BIN -osconsole-bin BIN -fixtures DIR -out FILE
//	        [-v201 [-transcoder-bin BIN]]
//
// -v201 adds the fixtures of a v2.0.1 server (options); an older one
// refuses their keys. -transcoder-bin adds the streams with a ladder.
//
// In order, it:
//
//  1. starts osconsole A with no server list (the console under test), and
//     osconsole C over HTTPS with a self-signed certificate (the WebKit
//     loopback check, carry 3);
//  2. writes a server config (mode 0600) into a temporary directory: every
//     listener on 127.0.0.1:0, four users hashed with PBKDF2-SHA-256 at
//     600000 iterations from random passwords, a random token secret, a VOD
//     mount holding a copy of h264_aac.mp4 (and of h264_aac_loop.ts with
//     -v201), the DVR and assets directories,
//     server.api.cors.origins for A and C, templates prot and cfg, and every
//     stream of the env contract;
//  3. starts openstreamer and reads its api and http lines from stdout;
//  4. starts osconsole B with OPENSTREAMER_CONSOLE_SERVERS=smoke=<api>, an
//     origin the server does not list;
//  5. writes the env contract (mode 0600);
//  6. on SIGTERM or SIGINT stops every process group (SIGKILL after 10 s),
//     then fails (exit 1) if any process's output holds a sentinel, a login
//     session's token or the work directory's path, or if the edit stream's header value, template
//     prot's passphrase or the token secret left the config file.
//
// The temporary directory is made under $TMPDIR and removed at exit. No
// message names a host path or a secret.
package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"errors"
	"flag"
	"fmt"
	"io"
	"maps"
	"math/big"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

// The fixture names the specs see through the env contract.
const (
	fixtureFile = "h264_aac.mp4"
	mountName   = "media"

	openStream    = "osc-open"
	protStream    = "osc-prot"
	editStream    = "osc-edit"
	inheritStream = "osc-inherit"
	kickStream    = "osc-kick"
	eventsStream  = "osc-events"
	cfgStream     = "osc-cfg"
	protTemplate  = "prot"
	cfgTemplate   = "cfg"
	listedName    = "smoke"

	// The v2.0.1 fixtures (options).
	loopFile       = "h264_aac_loop.ts"
	switchStream   = "osc-switch"
	policyStream   = "osc-policy"
	reqTokenStream = "osc-reqtok"
	ladderStream   = "osc-ladder"
	hevcStream     = "osc-hevc"
	denyPolicy     = "osc-deny"
	requirePolicy  = "osc-require"

	headerName = "X-Osc-E2e-Key"
	iterations = 600000
	startLimit = 60 * time.Second
	stopLimit  = 10 * time.Second
)

// user is one test user: its name, role and random password.
type user struct {
	name, role, password string
	streams              []string
}

// options are the fixtures beyond v2.0.0's. v201 adds two playback policies
// and the streams that need a v2.0.1 server: osc-switch (two inputs that
// both play), osc-policy (its policy denies this host) and osc-reqtok (its
// policy requires a token). transcoder, the path of an ostranscoder, needs
// v201 and adds the streams with a ladder: osc-ladder (H.264) and osc-hevc
// (H.265 first).
type options struct {
	v201       bool
	transcoder string
}

func main() {
	os.Exit(run())
}

func run() int {
	serverBin := flag.String("server-bin", "", "the openstreamer binary")
	consoleBin := flag.String("osconsole-bin", "", "the osconsole binary")
	fixtures := flag.String("fixtures", "", "the server's testdata/fixtures directory")
	out := flag.String("out", "", "where to write the env contract (JSON)")
	var opt options
	flag.BoolVar(&opt.v201, "v201", false, "write the fixtures a v2.0.1 server takes")
	flag.StringVar(&opt.transcoder, "transcoder-bin", "", "the ostranscoder binary, in its bundle (needs -v201): write the ladder streams")
	flag.Parse()
	if *serverBin == "" || *consoleBin == "" || *fixtures == "" || *out == "" || flag.NArg() > 0 ||
		(opt.transcoder != "" && !opt.v201) {
		fmt.Fprintln(os.Stderr, "usage: harness -server-bin BIN -osconsole-bin BIN -fixtures DIR -out FILE [-v201 [-transcoder-bin BIN]]")
		return 2
	}

	// The children run in the work directory: their paths must not be relative.
	for _, f := range []*string{serverBin, consoleBin, &opt.transcoder} {
		if *f == "" {
			continue // no transcoder
		}
		abs, err := filepath.Abs(*f)
		if err != nil {
			fmt.Fprintln(os.Stderr, "harness: cannot resolve a binary's path")
			return 2
		}
		*f = abs
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
	defer stop()

	work, err := os.MkdirTemp("", "osc-e2e-")
	if err != nil {
		fmt.Fprintln(os.Stderr, "harness: cannot make the work directory")
		return 1
	}
	defer func() { _ = os.RemoveAll(work) }()

	h := &harness{work: work}
	code := h.start(ctx, *serverBin, *consoleBin, *fixtures, *out, opt)
	if code == 0 {
		fmt.Println("harness: ready")
		<-ctx.Done()
	}
	h.stopAll()
	if c := h.check(); c != 0 && code == 0 {
		code = c
	}
	if code == 0 {
		fmt.Println("harness: stopped clean")
	}
	return code
}

// harness holds the processes it started and what they printed.
type harness struct {
	work      string
	procs     []*proc
	sentinels map[string]string // value -> what it is, for messages
	config    string
	header    string
	kept      []string // secrets that must still be in the config file at stop
}

// proc is a started child: its process group and everything it printed.
type proc struct {
	name string
	cmd  *exec.Cmd
	mu   sync.Mutex
	buf  bytes.Buffer
	done chan struct{}
}

func (p *proc) write(b []byte) {
	p.mu.Lock()
	p.buf.Write(b)
	p.mu.Unlock()
}

func (p *proc) output() string {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.buf.String()
}

func (h *harness) start(ctx context.Context, serverBin, consoleBin, fixtures, out string, opt options) int {
	fail := func(msg string) int {
		fmt.Fprintln(os.Stderr, "harness: "+msg)
		return 1
	}

	// 1. osconsole A (no list) and C (HTTPS).
	_, aAddr, err := h.startConsole(ctx, "osconsole-a", consoleBin, nil, nil)
	if err != nil {
		return fail("osconsole A: " + err.Error())
	}
	certFile, keyFile, err := h.selfSigned()
	if err != nil {
		return fail("the HTTPS console's certificate: " + err.Error())
	}
	_, cAddr, err := h.startConsole(ctx, "osconsole-c", consoleBin, []string{"-tls-cert", certFile, "-tls-key", keyFile}, nil)
	if err != nil {
		return fail("osconsole C: " + err.Error())
	}

	// 2. The users, the secrets and the config.
	users := []user{
		{name: "e2e-editor", role: "editor"},
		{name: "e2e-events", role: "editor"},
		{name: "e2e-viewer", role: "viewer"},
		{name: "e2e-token", role: "token", streams: []string{openStream, protStream}},
	}
	h.sentinels = map[string]string{}
	for i := range users {
		users[i].password = randText(18)
		h.sentinels[users[i].password] = "the password of " + users[i].name
	}
	tokenSecret := hex.EncodeToString(randBytes(32))
	h.header = "osc-e2e-header-" + hex.EncodeToString(randBytes(12))
	passphrase := "osc-e2e-pass-" + hex.EncodeToString(randBytes(12))
	h.sentinels[tokenSecret] = "sessions.token_secret"
	h.sentinels[h.header] = "the edit stream's header value"
	h.sentinels[passphrase] = "template prot's srt_passphrase"
	h.kept = []string{h.header, passphrase, tokenSecret}

	dirs := map[string]string{}
	for _, d := range []string{"conf", "media", "dvr", "assets"} {
		dirs[d] = filepath.Join(h.work, d)
		if err := os.MkdirAll(dirs[d], 0o700); err != nil {
			return fail("cannot make the " + d + " directory")
		}
	}
	for _, name := range mediaFixtures(opt.v201) {
		if err := copyFile(filepath.Join(fixtures, name), filepath.Join(dirs["media"], name)); err != nil {
			return fail("cannot copy the fixture " + name + " (is -fixtures the server's testdata/fixtures?)")
		}
	}
	origins := []string{"http://" + aAddr, "https://" + cAddr}
	text, err := configText(users, origins, tokenSecret, passphrase, h.header, dirs, opt)
	if err != nil {
		return fail(err.Error())
	}
	h.config = filepath.Join(dirs["conf"], "openstreamer.yaml")
	if err := os.WriteFile(h.config, []byte(text), 0o600); err != nil {
		return fail("cannot write the server config")
	}

	// 3. openstreamer.
	srv, addrs, err := h.startServer(ctx, serverBin)
	if err != nil {
		if srv != nil {
			fmt.Fprint(os.Stderr, h.scrub(srv.output()))
		}
		return fail("openstreamer: " + err.Error())
	}
	api := addrs["api"]
	if err := waitHealthy(ctx, "http://"+api+"/healthz"); err != nil {
		return fail("openstreamer: " + err.Error())
	}

	// 4. osconsole B, listing the server under a name, from an origin the server does not list.
	_, bAddr, err := h.startConsole(ctx, "osconsole-b", consoleBin, nil,
		[]string{"OPENSTREAMER_CONSOLE_SERVERS=" + listedName + "=" + api})
	if err != nil {
		return fail("osconsole B: " + err.Error())
	}

	// 5. The env contract.
	sentinels := make([]string, 0, len(h.sentinels))
	for v := range h.sentinels {
		sentinels = append(sentinels, v)
	}
	env := map[string]string{
		"OSC_E2E_MODE":                   "standalone",
		"OSC_E2E_CONSOLE_URL":            "http://" + aAddr + "/",
		"OSC_E2E_SERVER_URL":             "http://" + api,
		"OSC_E2E_LISTED_NAME":            listedName,
		"OSC_E2E_UNLISTED_CONSOLE_URL":   "http://" + bAddr + "/",
		"OSC_E2E_TLS_CONSOLE_URL":        "https://" + cAddr + "/",
		"OSC_E2E_EDITOR":                 users[0].name,
		"OSC_E2E_EDITOR_PASSWORD":        users[0].password,
		"OSC_E2E_EVENTS_EDITOR":          users[1].name,
		"OSC_E2E_EVENTS_EDITOR_PASSWORD": users[1].password,
		"OSC_E2E_VIEWER":                 users[2].name,
		"OSC_E2E_VIEWER_PASSWORD":        users[2].password,
		"OSC_E2E_TOKENUSER":              users[3].name,
		"OSC_E2E_TOKENUSER_PASSWORD":     users[3].password,
		"OSC_E2E_OPEN_STREAM":            openStream,
		"OSC_E2E_PROTECTED_STREAM":       protStream,
		"OSC_E2E_EDIT_STREAM":            editStream,
		"OSC_E2E_INHERIT_STREAM":         inheritStream,
		"OSC_E2E_KICK_STREAM":            kickStream,
		"OSC_E2E_EVENTS_STREAM":          eventsStream,
		"OSC_E2E_CONFIG_TEMPLATE":        cfgTemplate,
		"OSC_E2E_CONFIG_STREAM":          cfgStream,
		"OSC_E2E_SENTINELS":              strings.Join(sentinels, ","),
	}
	maps.Copy(env, v201Env(opt))
	if err := writeEnv(out, env); err != nil {
		return fail("cannot write the env file")
	}
	return 0
}

// v201Env is what opt's fixtures add to the env contract; empty without v201.
func v201Env(opt options) map[string]string {
	if !opt.v201 {
		return nil
	}
	env := map[string]string{
		"OSC_E2E_V201":            "1",
		"OSC_E2E_SWITCH_STREAM":   switchStream,
		"OSC_E2E_POLICY_STREAM":   policyStream,
		"OSC_E2E_REQTOKEN_STREAM": reqTokenStream,
		"OSC_E2E_DENY_POLICY":     denyPolicy,
		"OSC_E2E_REQUIRE_POLICY":  requirePolicy,
	}
	if opt.transcoder != "" {
		env["OSC_E2E_LADDER_STREAM"] = ladderStream
		env["OSC_E2E_HEVC_STREAM"] = hevcStream
	}
	return env
}

// mediaFixtures are the files of the server's testdata/fixtures that the media mount holds.
func mediaFixtures(v201 bool) []string {
	if v201 {
		return []string{fixtureFile, loopFile}
	}
	return []string{fixtureFile}
}

// startConsole starts osconsole on 127.0.0.1:0 and reads its listening line.
func (h *harness) startConsole(ctx context.Context, name, bin string, args, extraEnv []string) (*proc, string, error) {
	argv := append([]string{"-listen", "127.0.0.1:0"}, args...)
	env := make([]string, 0, len(os.Environ())+len(extraEnv))
	for _, kv := range os.Environ() {
		// Only B gets a list; A and C have none (R-CN6: the env var is osconsole's alone).
		if !strings.HasPrefix(kv, "OPENSTREAMER_CONSOLE_SERVERS=") {
			env = append(env, kv)
		}
	}
	env = append(env, extraEnv...)
	p, lines, err := h.spawn(name, bin, argv, env, false)
	if err != nil {
		return nil, "", err
	}
	deadline := time.NewTimer(startLimit)
	defer deadline.Stop()
	for {
		select {
		case <-ctx.Done():
			return nil, "", errors.New("stopped while starting")
		case <-deadline.C:
			return nil, "", errors.New("no listening line within 60 s")
		case <-p.done:
			return nil, "", errors.New("exited while starting")
		case line := <-lines:
			var rec struct {
				Msg  string `json:"msg"`
				Addr string `json:"addr"`
			}
			if json.Unmarshal([]byte(line), &rec) == nil && rec.Msg == "osconsole: listening" && rec.Addr != "" {
				return p, rec.Addr, nil
			}
		}
	}
}

// startServer starts openstreamer and reads its address lines (M-5): one
// "<name> <addr>" line per bound listener, all printed before it serves.
func (h *harness) startServer(ctx context.Context, bin string) (*proc, map[string]string, error) {
	p, lines, err := h.spawn("openstreamer", bin, []string{"-config", h.config}, os.Environ(), true)
	if err != nil {
		return nil, nil, err
	}
	addrs := map[string]string{}
	deadline := time.NewTimer(startLimit)
	defer deadline.Stop()
	for {
		select {
		case <-ctx.Done():
			return nil, nil, errors.New("stopped while starting")
		case <-deadline.C:
			return p, nil, errors.New("no api and http lines within 60 s")
		case <-p.done:
			return p, nil, errors.New("exited while starting")
		case line := <-lines:
			name, addr, ok := strings.Cut(strings.TrimSpace(line), " ")
			if ok && !strings.Contains(addr, " ") {
				if _, _, err := net.SplitHostPort(addr); err == nil {
					addrs[name] = addr
				}
			}
			if addrs["api"] != "" && addrs["http"] != "" {
				return p, addrs, nil
			}
		}
	}
}

// spawn starts bin in its own process group. Every line it prints goes to
// its buffer; the lines of the stream named by fromStdout (stdout when
// true, stderr when false) are also sent on the returned channel while
// someone reads it.
func (h *harness) spawn(name, bin string, argv, env []string, fromStdout bool) (*proc, <-chan string, error) {
	cmd := exec.Command(bin, argv...)
	cmd.Env = env
	cmd.Dir = h.work
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, nil, errors.New("no stdout pipe")
	}
	stderr, err := cmd.StderrPipe()
	if err != nil {
		return nil, nil, errors.New("no stderr pipe")
	}
	if err := cmd.Start(); err != nil {
		return nil, nil, errors.New("cannot start the binary")
	}
	p := &proc{name: name, cmd: cmd, done: make(chan struct{})}
	h.procs = append(h.procs, p)
	lines := make(chan string, 64)
	var wg sync.WaitGroup
	read := func(r io.Reader, send bool) {
		defer wg.Done()
		sc := bufio.NewScanner(r)
		sc.Buffer(make([]byte, 64*1024), 1024*1024)
		for sc.Scan() {
			b := sc.Bytes()
			p.write(append(append([]byte(nil), b...), '\n'))
			if send {
				select {
				case lines <- string(b):
				default:
				}
			}
		}
	}
	wg.Add(2)
	go read(stdout, fromStdout)
	go read(stderr, !fromStdout)
	go func() {
		wg.Wait()
		_ = cmd.Wait()
		close(p.done)
	}()
	return p, lines, nil
}

// stopAll sends SIGTERM to every process group and, after stopLimit, SIGKILL
// to every group still running.
func (h *harness) stopAll() {
	stopProcs(h.procs, stopLimit)
}

// stopProcs sends SIGTERM to each process group, then waits for each process.
// When limit runs out, every group gets SIGKILL at once, so a process that
// ignores SIGTERM can never hold the stop past limit plus the time a killed
// process takes to go.
func stopProcs(procs []*proc, limit time.Duration) {
	for _, p := range procs {
		_ = syscall.Kill(-p.cmd.Process.Pid, syscall.SIGTERM)
	}
	timer := time.NewTimer(limit)
	defer timer.Stop()
	fired := false
	for _, p := range procs {
		if !fired {
			select {
			case <-p.done:
				continue
			case <-timer.C:
				fired = true
				for _, q := range procs {
					_ = syscall.Kill(-q.cmd.Process.Pid, syscall.SIGKILL)
				}
			}
		}
		<-p.done
	}
}

// loginToken is a login session's token, as POST /api/v1/login (server
// v2.0.2) answers it. The specs make them, so no sentinel names one.
var loginToken = regexp.MustCompile(`ossi_[A-Za-z0-9_-]{43}`)

// check fails when a process printed a sentinel, a login session's token or
// the work directory (a host path), or when a secret the specs keep is gone from the config file:
// the edit stream's header value (the secret round trip), template prot's
// passphrase and sessions.token_secret (masks written back by the config
// and stream editors).
func (h *harness) check() int {
	code := 0
	for _, p := range h.procs {
		text := p.output()
		for v, what := range h.sentinels {
			if strings.Contains(text, v) {
				fmt.Fprintf(os.Stderr, "harness: %s printed a sentinel: %s\n", p.name, what)
				code = 1
			}
		}
		if loginToken.MatchString(text) {
			fmt.Fprintf(os.Stderr, "harness: %s printed a login session's token\n", p.name)
			code = 1
		}
		if h.work != "" && strings.Contains(text, h.work) {
			fmt.Fprintf(os.Stderr, "harness: %s printed a host path (the work directory)\n", p.name)
			code = 1
		}
	}
	if h.config != "" {
		b, err := os.ReadFile(h.config)
		if err != nil {
			fmt.Fprintln(os.Stderr, "harness: cannot read the server config back")
			return 1
		}
		for _, v := range h.kept {
			if !bytes.Contains(b, []byte(v)) {
				fmt.Fprintf(os.Stderr, "harness: %s is no longer in the config file: a save dropped a secret\n", h.sentinels[v])
				code = 1
			}
		}
	}
	return code
}

// scrub hides the work directory and every sentinel in text, for a start-up failure's report.
func (h *harness) scrub(text string) string {
	text = strings.ReplaceAll(text, h.work, "<work>")
	text = loginToken.ReplaceAllString(text, "<a login session's token>")
	for v, what := range h.sentinels {
		text = strings.ReplaceAll(text, v, "<"+what+">")
	}
	return text
}

// waitHealthy polls url until it answers 200.
func waitHealthy(ctx context.Context, url string) error {
	ctx, cancel := context.WithTimeout(ctx, startLimit)
	defer cancel()
	client := &http.Client{Timeout: 2 * time.Second}
	tick := time.NewTicker(100 * time.Millisecond)
	defer tick.Stop()
	for {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
		if err != nil {
			return errors.New("bad health URL")
		}
		if res, err := client.Do(req); err == nil {
			_ = res.Body.Close()
			if res.StatusCode == http.StatusOK {
				return nil
			}
		}
		select {
		case <-ctx.Done():
			return errors.New("/healthz did not answer 200 within 60 s")
		case <-tick.C:
		}
	}
}

// hashPassword is the server's format: pbkdf2-sha256$<iter>$<salt>$<key>,
// salt and key in unpadded standard base64.
func hashPassword(password string) (string, error) {
	salt := randBytes(16)
	key, err := pbkdf2.Key(sha256.New, password, salt, iterations, 32)
	if err != nil {
		return "", errors.New("cannot hash a password")
	}
	b64 := base64.RawStdEncoding
	return "pbkdf2-sha256$" + strconv.Itoa(iterations) + "$" + b64.EncodeToString(salt) + "$" + b64.EncodeToString(key), nil
}

// q quotes s as a YAML double-quoted scalar (JSON's escapes are YAML's).
func q(s string) string {
	b, _ := json.Marshal(s)
	return string(b)
}

// configText is the server config. Template cfg's outputs are laid out so
// config.spec can edit them by keystrokes: "dash: false" is the third line
// after "- name: cfg". opt adds the v2.0.1 fixtures; without them the text
// is the one a v2.0.0 server takes (testdata/config.golden.yaml).
func configText(users []user, origins []string, tokenSecret, passphrase, header string, dirs map[string]string, opt options) (string, error) {
	var b strings.Builder
	w := func(format string, a ...any) { fmt.Fprintf(&b, format+"\n", a...) }
	quoted := make([]string, len(origins))
	for i, o := range origins {
		quoted[i] = q(o)
	}
	w("# The console e2e harness's config (Task 20).")
	w("version: 1")
	w("server:")
	w("  http:")
	w("    listen: \"127.0.0.1:0\"")
	w("  api:")
	w("    listen: \"127.0.0.1:0\"")
	w("    cors:")
	w("      origins: [%s]", strings.Join(quoted, ", "))
	w("      expose_headers: [ETag, Retry-After]")
	w("  rtmp:")
	w("    listen: \"127.0.0.1:0\"")
	w("    app: live")
	w("  rtsp:")
	w("    listen: \"127.0.0.1:0\"")
	w("    app: live")
	w("  srt:")
	w("    listen: \"127.0.0.1:0\"")
	w("    app: live")
	if opt.transcoder != "" {
		w("  transcoder:")
		w("    binary: %s", q(opt.transcoder))
	}
	w("  assets_dir: %s", q(dirs["assets"]))
	w("  log:")
	w("    level: info")
	w("    format: text")
	w("users:")
	for _, u := range users {
		hash, err := hashPassword(u.password)
		if err != nil {
			return "", err
		}
		w("  - name: %s", u.name)
		w("    role: %s", u.role)
		if len(u.streams) > 0 {
			w("    streams: [%s]", strings.Join(u.streams, ", "))
		}
		w("    password: %s", q(hash))
	}
	w("sessions:")
	w("  token_secret: %s", q(tokenSecret))
	w("  idle_timeout_sec: 120")
	w("vod:")
	w("  - name: %s", mountName)
	w("    path: %s", q(dirs["media"]))
	w("dvr:")
	w("  dir: %s", q(dirs["dvr"]))
	if opt.v201 {
		w("policies:")
		w("  - code: %s", denyPolicy)
		w("    deny_ips: [\"127.0.0.0/8\", \"::1/128\"]")
		w("  - code: %s", requirePolicy)
		w("    require_token: true")
	}
	w("templates:")
	w("  - name: %s", protTemplate)
	w("    outputs:")
	w("      hls: true")
	w("      srt: true")
	w("      play_auth: true")
	w("      srt_passphrase: %s", q(passphrase))
	w("  - name: %s", cfgTemplate)
	w("    outputs:")
	w("      hls: true")
	w("      dash: false")
	w("streams:")
	vod := q(mountName + "://" + fixtureFile)
	open := func(name string) {
		w("  - name: %s", name)
		w("    inputs:")
		w("      - url: %s", vod)
		w("    outputs:")
		w("      hls: true")
	}
	w("  - name: %s", openStream)
	w("    inputs:")
	w("      - url: %s", vod)
	w("    outputs:")
	w("      hls: true")
	w("      dash: true")
	w("      httpts: true")
	w("  - name: %s", protStream)
	w("    template: %s", protTemplate)
	w("    inputs:")
	w("      - url: %s", vod)
	w("    dvr:")
	w("      retention_hours: 1")
	w("  - name: %s", editStream)
	w("    inputs:")
	w("      - url: %s", vod)
	w("      - url: \"http://127.0.0.1:9/never.ts\"")
	w("        headers:")
	w("          %s: %s", headerName, q(header))
	w("        timeout_sec: 7")
	w("    outputs:")
	w("      hls: true")
	w("  - name: %s", inheritStream)
	w("    template: %s", protTemplate)
	w("    inputs:")
	w("      - url: %s", vod)
	open(kickStream)
	open(eventsStream)
	w("  - name: %s", cfgStream)
	w("    template: %s", cfgTemplate)
	w("    inputs:")
	w("      - url: %s", vod)
	if !opt.v201 {
		return b.String(), nil
	}

	outputs := func(names ...string) {
		w("    outputs:")
		for _, n := range names {
			w("      %s: true", n)
		}
	}
	w("  - name: %s", switchStream)
	w("    inputs:")
	w("      - url: %s", vod)
	w("      - url: %s", q(mountName+"://"+loopFile))
	outputs("hls", "httpts")
	for _, s := range [][2]string{{policyStream, denyPolicy}, {reqTokenStream, requirePolicy}} {
		w("  - name: %s", s[0])
		w("    inputs:")
		w("      - url: %s", vod)
		outputs("hls", "httpts")
		w("    playback_policy: %s", s[1])
	}
	if opt.transcoder == "" {
		return b.String(), nil
	}
	// Each rendition is its label, then its fields.
	ladder := func(name string, rungs ...[]string) {
		w("  - name: %s", name)
		w("    inputs:")
		w("      - url: %s", vod)
		w("    transcode:")
		w("      renditions:")
		for _, fields := range rungs {
			w("        - label: %s", fields[0])
			for _, f := range fields[1:] {
				w("          %s", f)
			}
		}
	}
	ladder(ladderStream,
		[]string{"720p", "codec: h264", "height: 720", "bitrate_kbps: 2500"},
		[]string{"360p", "codec: h264", "profile: main", "height: 360", "bitrate_kbps: 800"})
	w("      video:")
	w("        keyframe_interval_sec: 2")
	outputs("hls", "dash", "httpts")
	// H.265 first: HTTP-TS follows the first rung, and HLS TS needs every rung in H.264.
	ladder(hevcStream,
		[]string{"540p", "codec: h265", "profile: main", "encoder: x265", "preset: ultrafast", "height: 540", "bitrate_kbps: 1200"},
		[]string{"360p", "codec: h264", "height: 360", "bitrate_kbps: 800"})
	outputs("hls", "dash", "httpts")
	return b.String(), nil
}

// selfSigned writes a P-256 certificate for 127.0.0.1, valid for a day.
func (h *harness) selfSigned() (string, string, error) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return "", "", errors.New("cannot make a key")
	}
	serial, err := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 62))
	if err != nil {
		return "", "", errors.New("cannot make a serial")
	}
	now := time.Now()
	tmpl := &x509.Certificate{
		SerialNumber: serial,
		Subject:      pkix.Name{CommonName: "osc-e2e"},
		NotBefore:    now.Add(-time.Hour),
		NotAfter:     now.Add(24 * time.Hour),
		IPAddresses:  []net.IP{net.IPv4(127, 0, 0, 1)},
		DNSNames:     []string{"localhost"},
		KeyUsage:     x509.KeyUsageDigitalSignature,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &key.PublicKey, key)
	if err != nil {
		return "", "", errors.New("cannot sign the certificate")
	}
	keyDER, err := x509.MarshalECPrivateKey(key)
	if err != nil {
		return "", "", errors.New("cannot encode the key")
	}
	dir := filepath.Join(h.work, "tls")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", "", errors.New("cannot make the tls directory")
	}
	cert := filepath.Join(dir, "cert.pem")
	keyFile := filepath.Join(dir, "key.pem")
	if err := os.WriteFile(cert, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), 0o600); err != nil {
		return "", "", errors.New("cannot write the certificate")
	}
	if err := os.WriteFile(keyFile, pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: keyDER}), 0o600); err != nil {
		return "", "", errors.New("cannot write the key")
	}
	return cert, keyFile, nil
}

// writeEnv writes env as JSON (mode 0600) through a rename, so a reader never sees half a file.
func writeEnv(path string, env map[string]string) error {
	b, err := json.MarshalIndent(env, "", "  ")
	if err != nil {
		return err
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, append(b, '\n'), 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}

func copyFile(from, to string) error {
	b, err := os.ReadFile(from)
	if err != nil {
		return err
	}
	return os.WriteFile(to, b, 0o600)
}

func randBytes(n int) []byte {
	b := make([]byte, n)
	_, _ = rand.Read(b) // crypto/rand.Read never fails (Go 1.24+)
	return b
}

// randText is n random bytes as unpadded URL-safe base64: no comma, so it fits the sentinel list.
func randText(n int) string {
	return base64.RawURLEncoding.EncodeToString(randBytes(n))
}
