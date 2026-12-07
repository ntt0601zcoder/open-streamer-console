// Command osconsole serves the Open Streamer console on its own (R-CN4):
// the built site at "/", and "/config.json" with mode standalone and the
// named server list from OPENSTREAMER_CONSOLE_SERVERS (R-CN6). It has no
// proxy: the browser reaches each server directly, through its CORS.
//
//	osconsole [-listen 127.0.0.1:8090] [-tls-cert F -tls-key F] [-hosts a,b]
//	osconsole -version
//
// Logs are JSON on stderr. Errors name a flag, the env variable or an
// entry, never a host path or a value from the list (I-12, R-CN6).
package main

import (
	"context"
	"crypto/tls"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log"
	"log/slog"
	"net"
	"net/http"
	"net/netip"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	console "github.com/ntt0601zcoder/open-streamer-console"
	"github.com/ntt0601zcoder/open-streamer-console/internal/serve"
)

// version is the console's release, set by the release build with
// -ldflags "-X main.version=<tag>".
var version = "dev"

// The server's timeouts (R-CN4), and how long a shutdown waits.
const (
	readHeaderTimeout = 10 * time.Second
	readTimeout       = 30 * time.Second
	writeTimeout      = 60 * time.Second
	shutdownTimeout   = 5 * time.Second
)

// cleartextWarning is R-CN4's one warning (M-21).
const cleartextWarning = "osconsole: -listen is not a loopback address and has no TLS: " +
	"anyone on the network path can change the page and read passwords; set -tls-cert and -tls-key"

// listenTCP opens the listener; a test swaps it so that it binds loopback only.
var listenTCP = func(ctx context.Context, network, addr string) (net.Listener, error) {
	var lc net.ListenConfig
	return lc.Listen(ctx, network, addr)
}

const usageText = `usage: osconsole [-listen addr] [-tls-cert file -tls-key file] [-hosts names]
       osconsole -version

  -listen addr      the address to serve on (default 127.0.0.1:8090)
  -tls-cert file    the certificate (PEM) to serve HTTPS with; needs -tls-key
  -tls-key file     the private key (PEM) of -tls-cert
  -hosts names      extra host names, split by ',', allowed to read /config.json
                    (IP literals and localhost always are)
  -version          print the version and exit

  OPENSTREAMER_CONSOLE_SERVERS  the named server list: name=[http://|https://]host:port,...
`

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	code := run(ctx, os.Args[1:], os.Getenv, os.Stdout, os.Stderr, console.Site())
	stop()
	os.Exit(code)
}

// run is the command: 0 after a clean stop, 1 when serving fails, 2 for a
// usage or configuration error. It serves until ctx ends.
func run(ctx context.Context, args []string, getenv func(string) string, stdout, stderr io.Writer, site fs.FS) int {
	fset := flag.NewFlagSet("osconsole", flag.ContinueOnError)
	fset.SetOutput(stderr)
	fset.Usage = func() { _, _ = io.WriteString(stderr, usageText) }
	listen := fset.String("listen", "127.0.0.1:8090", "")
	certFile := fset.String("tls-cert", "", "")
	keyFile := fset.String("tls-key", "", "")
	hostsFlag := fset.String("hosts", "", "")
	showVersion := fset.Bool("version", false, "")
	if err := fset.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}
	fail := func(code int, err error) int {
		_, _ = fmt.Fprintln(stderr, err)
		return code
	}
	if fset.NArg() > 0 {
		return fail(2, errors.New("osconsole: usage: unexpected argument"))
	}
	if *showVersion {
		_, _ = fmt.Fprintf(stdout, "osconsole %s\n", version)
		return 0
	}
	servers, err := serve.ParseServers(getenv(serve.EnvServers))
	if err != nil {
		return fail(2, err)
	}
	hosts, err := serve.ParseHosts(*hostsFlag)
	if err != nil {
		return fail(2, err)
	}
	var tlsConfig *tls.Config
	if *certFile != "" || *keyFile != "" {
		tlsConfig, err = loadTLS(*certFile, *keyFile)
		if err != nil {
			return fail(2, err)
		}
	}

	logger := slog.New(slog.NewJSONHandler(stderr, nil))
	ln, err := listenTCP(ctx, "tcp", *listen)
	if err != nil {
		return fail(1, classed("osconsole: -listen: the address cannot be listened on", err))
	}
	if tlsConfig == nil && !isLoopback(*listen) {
		logger.Warn(cleartextWarning)
	}
	srv := &http.Server{
		Handler:           serve.Handler(site, servers, version, hosts),
		ReadHeaderTimeout: readHeaderTimeout,
		ReadTimeout:       readTimeout,
		WriteTimeout:      writeTimeout,
		TLSConfig:         tlsConfig,
		// net/http's own log lines (TLS handshake failures from scanners and
		// the like) carry client addresses and say nothing the operator can
		// act on; the handler itself logs nothing (R-CN3).
		ErrorLog: log.New(io.Discard, "", 0),
	}
	served := make(chan error, 1)
	go func() {
		if tlsConfig != nil {
			served <- srv.ServeTLS(ln, "", "")
			return
		}
		served <- srv.Serve(ln)
	}()
	logger.Info("osconsole: listening", "addr", ln.Addr().String())

	select {
	case err := <-served:
		logger.Error(classed("osconsole: serve: failed", err).Error())
		return 1
	case <-ctx.Done():
	}
	sctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), shutdownTimeout)
	defer cancel()
	if err := srv.Shutdown(sctx); err != nil {
		_ = srv.Close()
	}
	if err := <-served; err != nil && !errors.Is(err, http.ErrServerClosed) {
		logger.Error(classed("osconsole: serve: failed", err).Error())
		return 1
	}
	logger.Info("osconsole: stopped")
	return 0
}

// loadTLS reads -tls-cert and -tls-key. Its errors name the flag, never
// the path or the key.
func loadTLS(certFile, keyFile string) (*tls.Config, error) {
	if certFile == "" || keyFile == "" {
		return nil, errors.New("osconsole: -tls-cert and -tls-key: set both or neither")
	}
	certPEM, err := os.ReadFile(certFile)
	if err != nil {
		return nil, fileError("-tls-cert", err)
	}
	keyPEM, err := os.ReadFile(keyFile)
	if err != nil {
		return nil, fileError("-tls-key", err)
	}
	cert, err := tls.X509KeyPair(certPEM, keyPEM)
	if err != nil {
		return nil, errors.New("osconsole: -tls-cert and -tls-key: not a PEM certificate and its private key")
	}
	return &tls.Config{Certificates: []tls.Certificate{cert}, MinVersion: tls.VersionTLS12}, nil
}

// fileError is "osconsole: <flag>: the file cannot be read", plus the
// system's error number. An *fs.PathError or *os.LinkError carries the
// host path, so its text is never used (I-12).
func fileError(flagName string, err error) error {
	return classed("osconsole: "+flagName+": the file cannot be read", err)
}

// classed adds the system's error number, if err holds one, to msg. It
// never formats err itself, which may hold a path or an address.
func classed(msg string, err error) error {
	var errno syscall.Errno
	if errors.As(err, &errno) {
		return fmt.Errorf("%s (%s)", msg, errno.Error())
	}
	return errors.New(msg)
}

// isLoopback reports whether -listen, as written, names only a loopback
// address: localhost or a loopback IP literal. Any other name, an empty
// host and an unspecified address are not loopback.
func isLoopback(listen string) bool {
	host, _, err := net.SplitHostPort(listen)
	if err != nil {
		return false
	}
	if strings.EqualFold(host, "localhost") {
		return true
	}
	a, err := netip.ParseAddr(host)
	return err == nil && a.IsLoopback()
}
