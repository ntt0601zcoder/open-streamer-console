package serve

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
)

// wantCSP is R-CN19's text, written out in full so a change to the constant
// fails here.
const wantCSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob: http: https:; connect-src 'self' http: https:; worker-src 'self' blob:; font-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"

var (
	testIndex = []byte("<!doctype html><title>t</title><p>index</p>\n")
	testJS    = []byte(strings.Repeat("console.info('app');\n", 200))
)

func testSite() fstest.MapFS {
	return fstest.MapFS{
		"index.html":                                {Data: testIndex},
		"assets/app-abc123.js":                      {Data: testJS},
		"assets/style-9.css":                        {Data: []byte("body{}")},
		"assets/font-1.woff2":                       {Data: []byte("wOF2")},
		"assets/logo-1.png":                         {Data: []byte("\x89PNG\r\n\x1a\n")},
		"assets/data.bin":                           {Data: []byte{0, 1, 2}},
		"assets/sub/inner.js":                       {Data: []byte("inner")},
		"assets/.hidden.js":                         {Data: []byte("hidden")},
		"assets/sub/.dot/x.js":                      {Data: []byte("dot dir")},
		"fonts/jetbrains-mono/OFL.txt":              {Data: []byte("SIL Open Font License")},
		"favicon.svg":                               {Data: []byte("<svg/>")},
		"config.json":                               {Data: []byte(`{"mode":"file"}`)},
		".gitkeep":                                  {Data: nil},
		".vite/manifest.json":                       {Data: []byte(`{"m":1}`)},
		"assets/app-abc123.map":                     {Data: []byte("{}")},
		"manifest.webmanifest":                      {Data: []byte("{}")},
		"assets/very/deep/path/chunk-0123456789.js": {Data: []byte("deep")},
	}
}

var testServers = []Server{{Name: "edge 1", URL: "http://10.0.0.5:8081"}, {Name: "b", URL: "https://h.example:8443"}}

func newHandler() http.Handler {
	return Handler(testSite(), testServers, "v2.0.0-rc.1", []string{"Console.Example", "ops.lan"})
}

func do(t *testing.T, h http.Handler, method, target string, hdr map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	r := httptest.NewRequestWithContext(context.Background(), method, target, nil)
	r.Host = "127.0.0.1:8090"
	for k, v := range hdr {
		if k == "Host" {
			r.Host = v
			continue
		}
		r.Header.Set(k, v)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func requireSecurityHeaders(t *testing.T, w *httptest.ResponseRecorder) {
	t.Helper()
	h := w.Header()
	for k, want := range map[string]string{
		"Content-Security-Policy":    wantCSP,
		"X-Frame-Options":            "DENY",
		"Referrer-Policy":            "no-referrer",
		"X-Content-Type-Options":     "nosniff",
		"Cross-Origin-Opener-Policy": "same-origin",
	} {
		if got := h.Get(k); got != want {
			t.Fatalf("%s = %q, want %q", k, got, want)
		}
	}
}

func gunzip(t *testing.T, b []byte) []byte {
	t.Helper()
	zr, err := gzip.NewReader(bytes.NewReader(b))
	if err != nil {
		t.Fatalf("gzip: %v", err)
	}
	out, err := io.ReadAll(zr)
	if err != nil {
		t.Fatalf("gunzip: %v", err)
	}
	return out
}

func TestHandlerHeaders(t *testing.T) {
	h := newHandler()

	t.Run("index", func(t *testing.T) {
		for _, p := range []string{"/", "/index.html"} {
			w := do(t, h, http.MethodGet, p, nil)
			if w.Code != http.StatusOK || !bytes.Equal(w.Body.Bytes(), testIndex) {
				t.Fatalf("GET %s = %d %q", p, w.Code, w.Body)
			}
			requireSecurityHeaders(t, w)
			if got := w.Header().Get("Content-Type"); got != "text/html; charset=utf-8" {
				t.Fatalf("Content-Type = %q", got)
			}
			if got := w.Header().Get("Cache-Control"); got != "no-cache" {
				t.Fatalf("Cache-Control = %q, want no-cache", got)
			}
			if got := w.Header().Get("Vary"); got != "Accept-Encoding" {
				t.Fatalf("Vary = %q", got)
			}
			if w.Header().Get("Content-Encoding") != "" {
				t.Fatal("gzipped without Accept-Encoding")
			}
		}
	})

	t.Run("assets are immutable", func(t *testing.T) {
		for p, ct := range map[string]string{
			"/assets/app-abc123.js":                      "text/javascript; charset=utf-8",
			"/assets/style-9.css":                        "text/css; charset=utf-8",
			"/assets/font-1.woff2":                       "font/woff2",
			"/assets/logo-1.png":                         "image/png",
			"/assets/data.bin":                           "application/octet-stream",
			"/assets/very/deep/path/chunk-0123456789.js": "text/javascript; charset=utf-8",
		} {
			w := do(t, h, http.MethodGet, p, nil)
			if w.Code != http.StatusOK {
				t.Fatalf("GET %s = %d", p, w.Code)
			}
			requireSecurityHeaders(t, w)
			if got := w.Header().Get("Cache-Control"); got != "public, max-age=31536000, immutable" {
				t.Fatalf("%s Cache-Control = %q", p, got)
			}
			if got := w.Header().Get("Content-Type"); got != ct {
				t.Fatalf("%s Content-Type = %q, want %q", p, got, ct)
			}
		}
		w := do(t, h, http.MethodGet, "/fonts/jetbrains-mono/OFL.txt", nil)
		if w.Code != http.StatusOK || w.Header().Get("Cache-Control") != "no-cache" ||
			w.Header().Get("Content-Type") != "text/plain; charset=utf-8" {
			t.Fatalf("OFL.txt = %d %v", w.Code, w.Header())
		}
	})

	t.Run("gzip", func(t *testing.T) {
		w := do(t, h, http.MethodGet, "/assets/app-abc123.js", map[string]string{"Accept-Encoding": "br, gzip;q=0.5"})
		if w.Header().Get("Content-Encoding") != "gzip" || w.Header().Get("Vary") != "Accept-Encoding" {
			t.Fatalf("headers %v", w.Header())
		}
		if !bytes.Equal(gunzip(t, w.Body.Bytes()), testJS) {
			t.Fatal("the gzipped body is not the file")
		}
		etagGz := w.Header().Get("ETag")
		if !strings.HasSuffix(etagGz, `-gz"`) {
			t.Fatalf("gzip ETag = %q", etagGz)
		}
		plain := do(t, h, http.MethodGet, "/assets/app-abc123.js", map[string]string{"Accept-Encoding": "gzip;q=0"})
		if plain.Header().Get("Content-Encoding") != "" || !bytes.Equal(plain.Body.Bytes(), testJS) {
			t.Fatal("gzip;q=0 was gzipped")
		}
		etag := plain.Header().Get("ETag")
		if etag == "" || strings.TrimSuffix(etagGz, `-gz"`)+`"` != etag {
			t.Fatalf("ETags %q and %q", etag, etagGz)
		}
		nm := do(t, h, http.MethodGet, "/assets/app-abc123.js", map[string]string{"If-None-Match": etag})
		if nm.Code != http.StatusNotModified {
			t.Fatalf("If-None-Match = %d, want 304", nm.Code)
		}
		bin := do(t, h, http.MethodGet, "/assets/font-1.woff2", map[string]string{"Accept-Encoding": "gzip"})
		if bin.Header().Get("Content-Encoding") != "" || bin.Header().Get("Vary") != "" {
			t.Fatalf("a font was gzipped: %v", bin.Header())
		}
	})

	t.Run("404", func(t *testing.T) {
		for _, p := range []string{
			"/missing.js", "/assets/missing.js", "/assets/", "/assets", "/fonts/",
			"/.gitkeep", "/.vite/manifest.json", "/assets/.hidden.js", "/assets/sub/.dot/x.js",
			"/assets//app-abc123.js", "/assets/./app-abc123.js", "/assets/../index.html", "/..", "/index.html/",
			"/assets/sub",
		} {
			w := do(t, h, http.MethodGet, p, nil)
			if w.Code != http.StatusNotFound {
				t.Fatalf("GET %s = %d, want 404", p, w.Code)
			}
			requireSecurityHeaders(t, w)
			if strings.Contains(w.Body.String(), "index") {
				t.Fatalf("GET %s served the index", p)
			}
		}
		r := httptest.NewRequestWithContext(context.Background(), http.MethodGet, "/", nil)
		r.URL.Path = "/assets/%2e%2e/index.html"
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != http.StatusNotFound {
			t.Fatalf("an escaped path = %d", w.Code)
		}
	})

	t.Run("405", func(t *testing.T) {
		for _, m := range []string{http.MethodPost, http.MethodPut, http.MethodDelete, http.MethodOptions, "PATCH"} {
			for _, p := range []string{"/", "/config.json", "/assets/app-abc123.js"} {
				w := do(t, h, m, p, nil)
				if w.Code != http.StatusMethodNotAllowed || w.Header().Get("Allow") != "GET, HEAD" {
					t.Fatalf("%s %s = %d, Allow %q", m, p, w.Code, w.Header().Get("Allow"))
				}
				requireSecurityHeaders(t, w)
			}
		}
	})

	t.Run("HEAD", func(t *testing.T) {
		w := do(t, h, http.MethodHead, "/", nil)
		if w.Code != http.StatusOK || w.Body.Len() != 0 || w.Header().Get("Content-Length") != strconv.Itoa(len(testIndex)) {
			t.Fatalf("HEAD / = %d, %d bytes, Content-Length %q", w.Code, w.Body.Len(), w.Header().Get("Content-Length"))
		}
	})
}

func TestHandlerConcurrentFirstRequests(t *testing.T) {
	h := newHandler()
	var wg sync.WaitGroup
	for range 16 {
		wg.Go(func() {
			r := httptest.NewRequestWithContext(context.Background(), http.MethodGet, "/assets/app-abc123.js", nil)
			r.Header.Set("Accept-Encoding", "gzip")
			w := httptest.NewRecorder()
			h.ServeHTTP(w, r)
			if w.Code != http.StatusOK {
				t.Errorf("GET = %d", w.Code)
			}
		})
	}
	wg.Wait()
}

func TestConfigJSON(t *testing.T) {
	w := do(t, newHandler(), http.MethodGet, "/config.json", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("GET /config.json = %d", w.Code)
	}
	requireSecurityHeaders(t, w)
	if got := w.Header().Get("Content-Type"); got != "application/json" {
		t.Fatalf("Content-Type = %q", got)
	}
	if got := w.Header().Get("Cache-Control"); got != "no-cache" {
		t.Fatalf("Cache-Control = %q", got)
	}
	want := `{"mode":"standalone","version":"v2.0.0-rc.1","servers":[{"name":"edge 1","url":"http://10.0.0.5:8081"},{"name":"b","url":"https://h.example:8443"}]}`
	if got := w.Body.String(); got != want {
		t.Fatalf("body = %s\nwant   %s", got, want)
	}

	// No list: servers is [], never null.
	h := Handler(testSite(), nil, "dev", nil)
	w = do(t, h, http.MethodGet, "/config.json", nil)
	var doc map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &doc); err != nil {
		t.Fatal(err)
	}
	if s, ok := doc["servers"].([]any); !ok || len(s) != 0 || doc["mode"] != "standalone" || doc["version"] != "dev" {
		t.Fatalf("config.json without a list = %s", w.Body)
	}
	w = do(t, h, http.MethodHead, "/config.json", nil)
	if w.Code != http.StatusOK || w.Body.Len() != 0 {
		t.Fatalf("HEAD /config.json = %d", w.Code)
	}
}

func TestConfigJSONHostCheck(t *testing.T) {
	h := newHandler()
	for _, host := range []string{
		"127.0.0.1:41234", "127.0.0.1", "[::1]:41234", "[::1]", "localhost:41234", "LOCALHOST",
		"10.0.0.9:8090", "console.example:443", "OPS.lan", "ops.lan:8090",
	} {
		w := do(t, h, http.MethodGet, "/config.json", map[string]string{"Host": host})
		if w.Code != http.StatusOK {
			t.Fatalf("Host %q = %d, want 200", host, w.Code)
		}
	}
	for _, host := range []string{
		"evil.example", "evil.example:8090", "localhost.evil.example", "console.example.evil", "",
		"127.1:8090", "ops.lan.", "[::1", "a.localhost",
	} {
		w := do(t, h, http.MethodGet, "/config.json", map[string]string{"Host": host})
		if w.Code != http.StatusNotFound {
			t.Fatalf("Host %q = %d, want 404", host, w.Code)
		}
		requireSecurityHeaders(t, w)
		if strings.Contains(w.Body.String(), "10.0.0.5") {
			t.Fatalf("Host %q got the list", host)
		}
		// The site itself is served for any Host.
		if w := do(t, h, http.MethodGet, "/", map[string]string{"Host": host}); w.Code != http.StatusOK {
			t.Fatalf("GET / with Host %q = %d", host, w.Code)
		}
	}
}
