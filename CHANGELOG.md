# Changelog

All notable changes to the console are listed here, newest first. Versions
follow `v2.MINOR.PATCH`, with `-rc.N` before a release.

## v2.0.0-rc.1 (2026-12-07)

The first release candidate of the v2 console, a rewrite for the Open
Streamer v2 server. It replaces the v1 console, which stays on the `main`
branch, and works only with a v2 server that answers `GET /api/v1/me`.

### Added

- **Two ways to run.** Embedded: the server serves it at `/console/` on its
  API listener. Standalone: `osconsole` serves it on its own address
  (`-listen`, default `127.0.0.1:8090`), with HTTPS (`-tls-cert`, `-tls-key`)
  and a named server list from `OPENSTREAMER_CONSOLE_SERVERS`.
- **`osconsole` safeguards.** `/config.json` is served only to an IP
  literal, `localhost` or a `-hosts` name (DNS rebinding). A non-loopback
  `-listen` without TLS logs a warning. Errors never print a file path or a
  value from the list.
- **Sign-in** with `GET /api/v1/me`: pick **This server**, a listed server, a
  recent address or a typed `ip:port`. The password stays in the tab's
  memory; reloading signs out. Clear messages for a wrong password, a
  throttle, a missing CORS origin, an https page and an http server (Safari
  included), and a server without `/me`.
- **Settings:** the theme (System, Light, Dark) and **Sign out after
  inactivity** (off by default; 15, 30, 60 or 120 minutes; this tab only).
- **Roles:** `viewer` reads, `editor` does everything, `token` sees only the
  Tokens page.
- **Pages:** Rundown, Streams, Stream (Overview, Document, Edit, JSON, and a
  DVR link when the stream records), New stream, Sessions, DVR, Tokens,
  Assets, VOD, Config, Events, Webhooks and Metrics.
- **Stream editing** with `If-Match` and a merge view on conflict, masked
  secrets (Replace, Keep), template inheritance shown and confirmed, and the
  outcome of every save.
- **Config editor:** the whole YAML file with a diff before saving, a users
  panel that hashes passwords in the browser, and reload from disk.
- **In-page players:** hls.js and dash.js on `MediaSource` or
  `ManagedMediaSource` (iOS Safari 17.1 and later); the native player for
  HLS below that. An editor's preview of a protected stream mints its own
  900 s token.
- **Tokens:** mint play and publish tokens; a token is shown once.
- **Live updates** from `GET /api/v1/events`, one feed per browser for each
  server and user, shared between tabs.
- **Accessibility:** WCAG 2.1 AA in light and dark themes, checked by axe in
  the end-to-end suite.
- **Releases:** the site tarball (reproducible), `osconsole` for
  linux-amd64, linux-arm64, darwin-arm64 and windows-amd64, and
  `SHA256SUMS`. The server pins the tarball by its sha256.

### Known limits

- Play URLs use the host you signed in to and the server's bound ports, so
  they are wrong behind a reverse proxy or when the media listener binds
  another interface than the API.
- A preview token appears in the browser's devtools for a failed request and
  in the Resource Timing API. It lasts 900 s and plays one stream. See
  SECURITY.md.
