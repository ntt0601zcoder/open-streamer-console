// Package serve is osconsole's HTTP side: the built console at "/", and the
// standalone config.json with the named server list (R-CN4, R-CN6, R-CN19).
// It is stdlib only. There is no proxy: the browser reaches each server
// directly, through that server's CORS (R-CN5).
package serve

import (
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io/fs"
	"net"
	"net/http"
	"net/netip"
	"path"
	"strconv"
	"strings"
	"sync"
	"time"
)

// csp is R-CN19's Content-Security-Policy, the same in both modes.
const csp = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
	"img-src 'self' blob: data:; media-src 'self' blob: http: https:; connect-src 'self' http: https:; " +
	"worker-src 'self' blob:; font-src 'self'; manifest-src 'self'; base-uri 'none'; " +
	"form-action 'none'; frame-ancestors 'none'"

const (
	cacheImmutable = "public, max-age=31536000, immutable"
	cacheNone      = "no-cache"
)

// contentTypes is our own table, so a host's MIME database never changes
// what is served. It is the server's table (internal/console).
var contentTypes = map[string]string{
	".html":        "text/html; charset=utf-8",
	".js":          "text/javascript; charset=utf-8",
	".mjs":         "text/javascript; charset=utf-8",
	".css":         "text/css; charset=utf-8",
	".json":        "application/json",
	".map":         "application/json",
	".svg":         "image/svg+xml",
	".txt":         "text/plain; charset=utf-8",
	".webmanifest": "application/manifest+json",
	".png":         "image/png",
	".jpg":         "image/jpeg",
	".jpeg":        "image/jpeg",
	".gif":         "image/gif",
	".webp":        "image/webp",
	".avif":        "image/avif",
	".ico":         "image/x-icon",
	".woff":        "font/woff",
	".woff2":       "font/woff2",
	".ttf":         "font/ttf",
	".otf":         "font/otf",
	".wasm":        "application/wasm",
}

// compressible are the extensions R-CN3 gzips.
var compressible = map[string]bool{
	".html": true, ".js": true, ".css": true, ".json": true, ".svg": true, ".txt": true,
}

// Handler serves site at "/" with R-CN19's headers, and "/config.json" with
// mode standalone, version and servers (R-CN6). config.json is served only
// when the request's Host names an IP literal, localhost or one of hosts
// (case-insensitive), and is a 404 otherwise, so a page that rebinds a
// hostile name to the console's address cannot read the list (M-19).
//
// It answers GET and HEAD only, logs nothing and lists no directory. A
// missing file, a directory and any dot path (.gitkeep, .vite/) are a 404,
// never index.html. site is read as immutable: each file is read, hashed
// and, if it is text, gzipped once, on first request.
func Handler(site fs.FS, servers []Server, version string, hosts []string) http.Handler {
	if servers == nil {
		servers = []Server{}
	}
	cfg, err := json.Marshal(configDoc{Mode: "standalone", Version: version, Servers: servers})
	if err != nil {
		panic("serve: config.json: " + err.Error()) // unreachable: strings always marshal
	}
	allowed := make(map[string]bool, len(hosts))
	for _, h := range hosts {
		allowed[strings.ToLower(h)] = true
	}
	return &handler{site: site, config: cfg, hosts: allowed}
}

type handler struct {
	site   fs.FS
	config []byte          // the marshalled config.json
	hosts  map[string]bool // lower-cased -hosts names
	files  sync.Map        // site path -> *file
}

// configDoc is the standalone config.json (R-CN6).
type configDoc struct {
	Mode    string   `json:"mode"`
	Version string   `json:"version"`
	Servers []Server `json:"servers"`
}

// file is one site file, as served.
type file struct {
	data   []byte
	etag   string // quoted SHA-256 prefix
	gz     []byte // nil unless compressible
	gzEtag string
	ctype  string
}

func (h *handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	hdr := w.Header()
	hdr.Set("Content-Security-Policy", csp)
	hdr.Set("X-Frame-Options", "DENY")
	hdr.Set("Referrer-Policy", "no-referrer")
	hdr.Set("X-Content-Type-Options", "nosniff")
	hdr.Set("Cross-Origin-Opener-Policy", "same-origin")

	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		hdr.Set("Allow", "GET, HEAD")
		http.Error(w, "405 method not allowed", http.StatusMethodNotAllowed)
		return
	}
	p := r.URL.Path
	if !strings.HasPrefix(p, "/") {
		http.NotFound(w, r)
		return
	}
	rest := p[1:]
	switch rest {
	case "":
		rest = "index.html"
	case "config.json":
		if !h.hostAllowed(r.Host) {
			http.NotFound(w, r)
			return
		}
		hdr.Set("Content-Type", "application/json")
		hdr.Set("Cache-Control", cacheNone)
		http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(h.config))
		return
	}
	name, ok := sitePath(rest)
	if !ok {
		http.NotFound(w, r)
		return
	}
	f, ok := h.load(name)
	if !ok {
		http.NotFound(w, r)
		return
	}
	hdr.Set("Content-Type", f.ctype)
	if strings.HasPrefix(name, "assets/") {
		hdr.Set("Cache-Control", cacheImmutable)
	} else {
		hdr.Set("Cache-Control", cacheNone)
	}
	body, etag := f.data, f.etag
	if f.gz != nil {
		hdr.Set("Vary", "Accept-Encoding")
		if acceptsGzip(r.Header.Values("Accept-Encoding")) {
			hdr.Set("Content-Encoding", "gzip")
			body, etag = f.gz, f.gzEtag
		}
	}
	hdr.Set("ETag", etag)
	http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(body))
}

// hostAllowed reports whether a request's Host may read config.json: an IP
// literal, localhost, or a name listed in -hosts, with or without a port.
func (h *handler) hostAllowed(host string) bool {
	name := host
	if hn, _, err := net.SplitHostPort(host); err == nil {
		name = hn
	} else if strings.HasPrefix(host, "[") && strings.HasSuffix(host, "]") {
		name = host[1 : len(host)-1]
	}
	if name == "" {
		return false
	}
	if _, err := netip.ParseAddr(name); err == nil {
		return true
	}
	name = strings.ToLower(name)
	return name == "localhost" || h.hosts[name]
}

// sitePath maps the URL path after "/" to a file of the site. It refuses a
// path with an empty, "." or ".." segment, any segment beginning with "."
// (".vite/", ".gitkeep"), and a trailing slash (a directory), so no path
// leaves the site and no directory is listed.
func sitePath(rest string) (string, bool) {
	for _, seg := range strings.Split(rest, "/") {
		if seg == "" || seg[0] == '.' {
			return "", false
		}
	}
	name := path.Clean(rest)
	if name != rest || !fs.ValidPath(name) {
		return "", false
	}
	return name, true
}

// load returns the site file at name, reading, hashing and gzipping it on
// first use. A missing file, a directory or a read error is not found.
func (h *handler) load(name string) (*file, bool) {
	if v, ok := h.files.Load(name); ok {
		return v.(*file), true
	}
	st, err := fs.Stat(h.site, name)
	if err != nil || !st.Mode().IsRegular() {
		return nil, false
	}
	data, err := fs.ReadFile(h.site, name)
	if err != nil {
		return nil, false
	}
	ext := path.Ext(name)
	f := &file{data: data, ctype: contentTypes[ext]}
	if f.ctype == "" {
		f.ctype = "application/octet-stream"
	}
	sum := sha256.Sum256(data)
	tag := hex.EncodeToString(sum[:8])
	f.etag = `"` + tag + `"`
	if compressible[ext] {
		var b bytes.Buffer
		zw, _ := gzip.NewWriterLevel(&b, gzip.BestCompression) // a valid level never errors
		_, _ = zw.Write(data)                                  // a bytes.Buffer never fails
		_ = zw.Close()
		f.gz = b.Bytes()
		f.gzEtag = `"` + tag + `-gz"`
	}
	v, _ := h.files.LoadOrStore(name, f)
	return v.(*file), true
}

// acceptsGzip reports whether an Accept-Encoding header lists gzip with a
// non-zero q.
func acceptsGzip(values []string) bool {
	for _, v := range values {
		for _, part := range strings.Split(v, ",") {
			coding, params, _ := strings.Cut(part, ";")
			if !strings.EqualFold(strings.TrimSpace(coding), "gzip") {
				continue
			}
			q := 1.0
			for _, param := range strings.Split(params, ";") {
				k, val, ok := strings.Cut(strings.TrimSpace(param), "=")
				if ok && strings.EqualFold(strings.TrimSpace(k), "q") {
					f, err := strconv.ParseFloat(strings.TrimSpace(val), 64)
					if err != nil {
						f = 0
					}
					q = f
				}
			}
			if q > 0 {
				return true
			}
		}
	}
	return false
}
