package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/json"
	"encoding/pem"
	"errors"
	"io"
	"math/big"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"syscall"
	"testing"
	"testing/fstest"
	"time"
)

var testIndex = []byte("<!doctype html><title>osconsole test</title>\n")

func testSite() fstest.MapFS {
	return fstest.MapFS{"index.html": {Data: testIndex}}
}

// TestMain runs the command itself when OSCONSOLE_TEST_CHILD is set, so a
// test can signal a real process. Its arguments follow "--".
func TestMain(m *testing.M) {
	if os.Getenv("OSCONSOLE_TEST_CHILD") == "1" {
		args := os.Args[1:]
		for i, a := range args {
			if a == "--" {
				args = args[i+1:]
				break
			}
		}
		ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
		code := run(ctx, args, os.Getenv, os.Stdout, os.Stderr, testSite())
		stop()
		os.Exit(code)
	}
	os.Exit(m.Run())
}

// syncBuffer is a stderr that a test reads while run writes.
type syncBuffer struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (s *syncBuffer) Write(p []byte) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.b.Write(p)
}

func (s *syncBuffer) String() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.b.String()
}

func env(m map[string]string) func(string) string {
	return func(k string) string { return m[k] }
}

// started runs the command in-process until the test ends, and returns the
// address it listens on and its stderr.
func started(t *testing.T, args []string, getenv func(string) string) (string, *syncBuffer) {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	stderr := &syncBuffer{}
	done := make(chan int, 1)
	go func() { done <- run(ctx, args, getenv, io.Discard, stderr, testSite()) }()
	t.Cleanup(func() {
		cancel()
		select {
		case code := <-done:
			if code != 0 {
				t.Errorf("run = %d after cancel, want 0; stderr:\n%s", code, stderr)
			}
		case <-time.After(5 * time.Second):
			t.Error("run did not return within 5 s of cancel")
		}
	})
	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		if addr := listeningAddr(stderr.String()); addr != "" {
			return addr, stderr
		}
		select {
		case code := <-done:
			done <- code
			t.Fatalf("run returned %d before listening; stderr:\n%s", code, stderr)
		case <-time.After(10 * time.Millisecond):
		}
	}
	t.Fatalf("no listening line within 10 s; stderr:\n%s", stderr)
	return "", nil
}

// listeningAddr is the addr of the JSON log line "osconsole: listening".
func listeningAddr(stderr string) string {
	for _, line := range strings.Split(stderr, "\n") {
		var rec struct{ Msg, Addr string }
		if json.Unmarshal([]byte(line), &rec) == nil && rec.Msg == "osconsole: listening" {
			return rec.Addr
		}
	}
	return ""
}

// reply is what a test reads of a response.
type reply struct {
	StatusCode int
	ProtoMajor int
	Proto      string
}

// get fetches u and returns the response's status and protocol, and its body.
func get(t *testing.T, c *http.Client, u string) (reply, []byte) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		t.Fatal(err)
	}
	resp, err := c.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatal(err)
	}
	return reply{StatusCode: resp.StatusCode, ProtoMajor: resp.ProtoMajor, Proto: resp.Proto}, body
}

func runOnce(t *testing.T, args []string, getenv func(string) string) (int, string) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	var stdout, stderr bytes.Buffer
	code := run(ctx, args, getenv, &stdout, &stderr, testSite())
	return code, stdout.String() + stderr.String()
}

func TestMainBadEnv(t *testing.T) {
	for v, want := range map[string]string{
		"x=secret-host.example:99999": "console: servers: entry 1: the address is not [http:// or https://]host:port",
		"a=h:1,secret-host=":          "console: servers: entry 2: the address is not [http:// or https://]host:port",
		"=secret-host:1":              "console: servers: entry 1: a name is required (name=address)",
	} {
		code, out := runOnce(t, []string{"-listen", "127.0.0.1:0"}, env(map[string]string{"OPENSTREAMER_CONSOLE_SERVERS": v}))
		if code != 2 {
			t.Fatalf("%q: exit %d, want 2; output:\n%s", v, code, out)
		}
		if !strings.Contains(out, want) {
			t.Fatalf("%q: output %q, want %q", v, out, want)
		}
		if strings.Contains(out, "secret") || strings.Contains(out, "listening") {
			t.Fatalf("%q: output %q holds the value or listened", v, out)
		}
	}
}

func TestMainFlags(t *testing.T) {
	code, out := runOnce(t, []string{"-version"}, env(nil))
	if code != 0 || out != "osconsole dev\n" {
		t.Fatalf("-version = %d %q", code, out)
	}
	for _, args := range [][]string{
		{"-nope"},
		{"extra"},
		{"-listen", "127.0.0.1:0", "-hosts", "a,secret_host"},
	} {
		code, out := runOnce(t, args, env(nil))
		if code != 2 {
			t.Fatalf("%v: exit %d, want 2; output:\n%s", args, code, out)
		}
		if strings.Contains(out, "secret") {
			t.Fatalf("%v: output %q holds the value", args, out)
		}
	}
	// A port that is taken: exit 1, naming the flag.
	var lc net.ListenConfig
	ln, err := lc.Listen(context.Background(), "tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = ln.Close() }()
	code, out = runOnce(t, []string{"-listen", ln.Addr().String()}, env(nil))
	if code != 1 || !strings.Contains(out, "osconsole: -listen: the address cannot be listened on") {
		t.Fatalf("a taken port: exit %d, output %q", code, out)
	}
}

func TestMainListens(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("SIGTERM cannot be sent on Windows")
	}
	cmd := exec.CommandContext(context.Background(), os.Args[0], "-test.run=^$", "--", "-listen", "127.0.0.1:0")
	cmd.Env = append(os.Environ(), "OSCONSOLE_TEST_CHILD=1", "OPENSTREAMER_CONSOLE_SERVERS=a=10.0.0.5:8081")
	stderr, err := cmd.StderrPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = cmd.Process.Kill() })
	lines := make(chan string, 64)
	go func() {
		sc := bufio.NewScanner(stderr)
		for sc.Scan() {
			lines <- sc.Text()
		}
		close(lines)
	}()
	var addr string
	timeout := time.After(10 * time.Second)
	for addr == "" {
		select {
		case line, ok := <-lines:
			if !ok {
				t.Fatal("stderr closed before the listening line")
			}
			var rec map[string]any
			if err := json.Unmarshal([]byte(line), &rec); err != nil {
				t.Fatalf("a stderr line is not JSON: %q", line)
			}
			if rec["msg"] == "osconsole: listening" {
				addr, _ = rec["addr"].(string)
			}
		case <-timeout:
			t.Fatal("no listening line within 10 s")
		}
	}
	if !strings.HasPrefix(addr, "127.0.0.1:") || strings.HasSuffix(addr, ":0") {
		t.Fatalf("addr = %q, want 127.0.0.1:<port>", addr)
	}
	resp, body := get(t, http.DefaultClient, "http://"+addr+"/")
	if resp.StatusCode != http.StatusOK || !bytes.Equal(body, testIndex) {
		t.Fatalf("GET / = %d %q", resp.StatusCode, body)
	}
	_, body = get(t, http.DefaultClient, "http://"+addr+"/config.json")
	if want := `{"mode":"standalone","version":"dev","servers":[{"name":"a","url":"http://10.0.0.5:8081"}]}`; string(body) != want {
		t.Fatalf("config.json = %s", body)
	}

	if err := cmd.Process.Signal(syscall.SIGTERM); err != nil {
		t.Fatal(err)
	}
	waited := make(chan error, 1)
	go func() {
		for range lines { // drain, so the child never blocks on stderr
		}
		waited <- cmd.Wait()
	}()
	select {
	case err := <-waited:
		if err != nil {
			t.Fatalf("exit after SIGTERM: %v, want 0", err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("no exit within 2 s of SIGTERM")
	}
}

// wantWarning is R-CN4's text, written out so a change to the constant fails here.
const wantWarning = "osconsole: -listen is not a loopback address and has no TLS: anyone on the network path can change the page and read passwords; set -tls-cert and -tls-key"

func TestMainWarnsCleartext(t *testing.T) {
	// Tests bind 127.0.0.1 only: the listener is swapped for a loopback one,
	// and the warning is decided from -listen as written.
	orig := listenTCP
	t.Cleanup(func() { listenTCP = orig })
	var asked []string
	var mu sync.Mutex
	listenTCP = func(ctx context.Context, network, addr string) (net.Listener, error) {
		mu.Lock()
		asked = append(asked, addr)
		mu.Unlock()
		return orig(ctx, network, "127.0.0.1:0")
	}
	for listen, warn := range map[string]bool{
		"0.0.0.0:0":     true,
		":0":            true,
		"[::]:0":        true,
		"10.1.2.3:0":    true,
		"console.lan:0": true,
		"127.0.0.1:0":   false,
		"127.9.9.9:0":   false,
		"[::1]:0":       false,
		"localhost:0":   false,
		"LocalHost:0":   false,
	} {
		t.Run(listen, func(t *testing.T) {
			_, stderr := started(t, []string{"-listen", listen}, env(nil))
			got := strings.Count(stderr.String(), wantWarning)
			if warn && got != 1 || !warn && got != 0 {
				t.Fatalf("-listen %s: %d warnings; stderr:\n%s", listen, got, stderr)
			}
			if warn {
				var rec struct{ Level, Msg string }
				for _, line := range strings.Split(stderr.String(), "\n") {
					if strings.Contains(line, wantWarning) {
						_ = json.Unmarshal([]byte(line), &rec)
					}
				}
				if rec.Level != "WARN" || rec.Msg != wantWarning {
					t.Fatalf("the warning line = %+v", rec)
				}
			}
		})
	}
	mu.Lock()
	defer mu.Unlock()
	if len(asked) != 10 {
		t.Fatalf("listened %d times, want 10", len(asked))
	}
}

// writeCert writes a self-signed certificate for 127.0.0.1 and its key, and
// returns their paths and a pool that trusts it.
func writeCert(t *testing.T) (string, string, *x509.CertPool) {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	tmpl := &x509.Certificate{
		SerialNumber: big.NewInt(1),
		Subject:      pkix.Name{CommonName: "osconsole test"},
		NotBefore:    time.Now().Add(-time.Hour),
		NotAfter:     time.Now().Add(time.Hour),
		IPAddresses:  []net.IP{net.IPv4(127, 0, 0, 1)},
		KeyUsage:     x509.KeyUsageDigitalSignature,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	kder, err := x509.MarshalECPrivateKey(key)
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	certPath, keyPath := filepath.Join(dir, "cert.pem"), filepath.Join(dir, "key.pem")
	if err := os.WriteFile(certPath, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(keyPath, pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: kder}), 0o600); err != nil {
		t.Fatal(err)
	}
	cert, err := x509.ParseCertificate(der)
	if err != nil {
		t.Fatal(err)
	}
	pool := x509.NewCertPool()
	pool.AddCert(cert)
	return certPath, keyPath, pool
}

func TestMainTLS(t *testing.T) {
	certPath, keyPath, pool := writeCert(t)
	dir := filepath.Dir(certPath)

	t.Run("serves HTTPS", func(t *testing.T) {
		addr, stderr := started(t, []string{"-listen", "127.0.0.1:0", "-tls-cert", certPath, "-tls-key", keyPath}, env(nil))
		client := &http.Client{Transport: &http.Transport{
			TLSClientConfig:   &tls.Config{RootCAs: pool, MinVersion: tls.VersionTLS12},
			ForceAttemptHTTP2: true,
		}}
		resp, body := get(t, client, "https://"+addr+"/")
		if resp.StatusCode != http.StatusOK || !bytes.Equal(body, testIndex) {
			t.Fatalf("GET / = %d %q", resp.StatusCode, body)
		}
		if resp.ProtoMajor != 2 {
			t.Fatalf("protocol %s, want HTTP/2", resp.Proto)
		}
		if strings.Contains(stderr.String(), dir) {
			t.Fatalf("stderr holds a host path:\n%s", stderr)
		}
	})

	t.Run("refusals", func(t *testing.T) {
		badPEM := filepath.Join(dir, "bad.pem")
		if err := os.WriteFile(badPEM, []byte("not pem"), 0o600); err != nil {
			t.Fatal(err)
		}
		missing := filepath.Join(dir, "missing-cert.pem")
		for _, tc := range []struct {
			args []string
			want string
		}{
			{[]string{"-tls-cert", certPath}, "osconsole: -tls-cert and -tls-key: set both or neither"},
			{[]string{"-tls-key", keyPath}, "osconsole: -tls-cert and -tls-key: set both or neither"},
			{[]string{"-tls-cert", missing, "-tls-key", keyPath}, "osconsole: -tls-cert: the file cannot be read"},
			{[]string{"-tls-cert", certPath, "-tls-key", missing}, "osconsole: -tls-key: the file cannot be read"},
			{[]string{"-tls-cert", dir, "-tls-key", keyPath}, "osconsole: -tls-cert: the file cannot be read"},
			{[]string{"-tls-cert", badPEM, "-tls-key", keyPath}, "osconsole: -tls-cert and -tls-key: not a PEM certificate and its private key"},
			{[]string{"-tls-cert", keyPath, "-tls-key", certPath}, "osconsole: -tls-cert and -tls-key: not a PEM certificate and its private key"},
		} {
			code, out := runOnce(t, append([]string{"-listen", "127.0.0.1:0"}, tc.args...), env(nil))
			if code != 2 {
				t.Fatalf("%v: exit %d, want 2; output:\n%s", tc.args, code, out)
			}
			if !strings.Contains(out, tc.want) {
				t.Fatalf("%v: output %q, want %q", tc.args, out, tc.want)
			}
			if strings.Contains(out, dir) || strings.Contains(out, "PRIVATE KEY") || strings.Contains(out, "listening") {
				t.Fatalf("%v: output %q holds a host path, the key or listened", tc.args, out)
			}
		}
	})
}

func TestPathErrorsHidePaths(t *testing.T) {
	err := fileError("-tls-cert", &os.PathError{Op: "open", Path: "/home/someone/secret.pem", Err: syscall.ENOENT})
	if strings.Contains(err.Error(), "/home") || !strings.HasPrefix(err.Error(), "osconsole: -tls-cert: the file cannot be read") {
		t.Fatalf("fileError = %q", err)
	}
	err = fileError("-tls-key", &os.LinkError{Op: "link", Old: "/a/b", New: "/c/d", Err: errors.New("x /a/b")})
	if strings.Contains(err.Error(), "/a/b") || strings.Contains(err.Error(), "/c/d") {
		t.Fatalf("fileError = %q", err)
	}
}
