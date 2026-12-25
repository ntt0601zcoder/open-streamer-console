# Changelog

All notable changes to the console are listed here, newest first. Versions
follow `vMAJOR.MINOR.PATCH`.

## Unreleased

## v2.0.3 (2026-12-26)

The console has its logo.

### Changed

- The console shows the Open Streamer logo: the animated mark in the top bar and
  on the sign-in page, in the light or the dark theme on screen, and the still
  mark as the browser tab's icon. With reduced motion asked for by the system,
  the mark stands still everywhere.

## v2.0.2 (2026-12-23)

The console stays signed in. This needs server v2.0.2; with an older server the
console works as v2.0.1 did.

### Changed

- **You stay signed in** (server v2.0.2) after a reload, in a new tab and after
  a restart of the browser. The console sends the password once and keeps the
  login session's token in this browser, one for each server. **Sign out** ends
  it on the server and in every tab. A session lasts 7 days, and 12 hours
  without a use. With an older server nothing changes: the password stays in
  the tab's memory and a reload signs out.
- **Switch server** keeps the session of the server you leave. The sign-in page
  offers **Continue as** its user when you come back.
- **Sign out after inactivity** counts input in every tab of a server, and goes
  on over a reload and with the browser closed.
- The stream editor says when a live playlist lists more segments than
  **Segments listed**.

## v2.0.1 (2026-12-23)

A new look, a player that is always there, a full stream editor, and all that
Open Streamer v2.0.1 adds. An entry marked (v2.0.1) needs a server of that
version. With a v2.0.0 server the console works as well and leaves those out.

### Changed

- **New look.** The console is a Tabler dashboard, in light and dark. The top
  bar always shows the server and the user, with a light/dark switch that
  follows the system until you pick one. The pages are grouped: Dashboard,
  Streams, **Live** (Sessions, Events, Metrics), **Library** (VOD, DVR,
  Assets) and **Admin** (Config, Users, Tokens, Policies, Webhooks,
  Settings).
- **From a phone to a wide screen.** The console fills the window at any
  width, and the page never scrolls sideways: a wide table scrolls inside its
  card. Below 768 px the pages fold behind a **Navigation** button.
- **The player is always there.** It sits at the top of a stream's page. An
  open stream starts at once, muted, with **Unmute**; when the browser refuses,
  a **Play** button covers the picture. **Protocol** lists what the stream
  serves, with the URL playing now and every other play URL below. A live
  picture has a **Live** badge, no seek bar, and **Go live** once it has fallen
  behind. A tab hidden for 60 s stops its player.
- **A protected stream's token** is minted only when an editor presses **Play
  preview (mints a 15-min token)**, on the DVR page too. Every protocol and
  every seek of the visit reuses it.
- **The stream page** shows the whole configuration in read-only cards, each
  part marked as the stream's own or inherited, with its live state beside
  it. **Edit** opens the editor on a page of its own.
- **Save in two steps**, in the stream editor and the config editor. You edit
  a draft freely. **Save** checks it and shows each error on its field, or a
  review: what changes, what will happen, and a diff with the secrets hidden.
  Only **Confirm save**, or **Apply** in the config, sends it.
- **Dashboard** (was Rundown). Four cards with sparklines come first: streams
  running, viewers, ingest bitrate and transcoders. The ingest bitrate needs
  v2.0.1; an older server shows Not reported. Needs attention follows.
- **The streams list** shows a thumbnail, the protocols and **REC** while a
  stream records. Its header counts the streams that run, those that need
  attention and all of them.
- **Browsers.** The console needs Chrome or Edge 119, Firefox 128, or Safari
  16.4 (macOS and iOS).

### Added

- **Playback policies** (v2.0.1), under Admin: who may play, by address,
  country, player, page domain and token. A policy's page shows its rules, who
  uses it, and its refusals by reason. A stream names a policy in its editor,
  or inherits one. A play that a policy refuses says so in the player. Needs
  attention names a policy that refuses plays because the server's GeoIP
  database is not available.
- **A stream editor for every field**, for new streams too. Besides what the
  old form had: MPEG-TS program, PIDs and HTTP headers of an input, the
  tracks, push destinations, the transcoder ladder with quality presets, its
  audio, and the watermark. Each part has **Reset to template**, and Advanced
  (JSON) edits the same draft. Header values, the SRT passphrase and push
  stream keys are never shown: a stored one stays unless you replace it.
- **New stream settings** (v2.0.1), in the editor and on the stream page:
  - renditions in H.264, H.265 or AV1, each with its encoder, preset, profile,
    level, B-frames, width, fit and frame rate;
  - the deinterlacer and the key frame interval of the whole ladder;
  - the length of the live HLS and DASH segments, and how many a playlist
    lists;
  - which renditions a recording keeps;
  - the audio's gain and the watermark's margins.
- **Titles, descriptions and tags** (v2.0.1). A stream shows its title with its
  name beside it. The search finds titles and tags, with or without accents,
  and **Tags** filters the list and the grid.
- **Live statistics** (v2.0.1). The stream page shows the bitrate, packet loss
  and recent errors of each input, and the size, frame rate and bitrate of the
  source and of each rendition. The list and the grid show them in short.
- **Switch input** (v2.0.1). An editor puts a stream on another input by hand,
  and back to automatic. The page says when an input did not take over, and
  why.
- **Push destinations** (v2.0.1) take a name and a switch. The stream page
  lists each with its state and last error, and an editor turns one off and on
  without touching a viewer or another destination.
- **Restart** (v2.0.1) on the stream page, for editors, after a question that
  says what viewers notice.
- **More protocols in the player.** HTTP-TS plays in the page. RTMP, RTMPS,
  RTSP, RTSPS and SRT show their URL and how to open it in ffplay or VLC.
- **DVR in the player.** A stream that records has a **DVR** tab with its last
  6 hours: a timeline of what is recorded, with the gaps, to click, drag or
  move along with the keys. At its end, **Go live** leads back.
- **The player recovers by itself.** After a lost stream it tries again for a
  minute, then offers **Retry**. It starts again when the stream comes up. What
  went wrong is said in words.
- **Playback that knows the codecs** (v2.0.1). The console offers only what
  this browser can decode, and names the codec when nothing plays.
- **A Streams grid.** **View: Grid** shows the streams as cards. An open stream
  plays in its card, muted, while you point at it or while keyboard focus rests
  in it; on a touch screen, its **Preview** button plays it. A protected stream
  never plays there.
- **Autoplay previews** in Settings, on by default. Turned off, nothing plays
  until you ask.
- **Stream health.** The list, the grid and the stream page show the last error
  with the part it came from, and a stream is marked **Exhausted** when every
  input has failed, or **Degraded** when it runs on a backup input or an
  encoder fell back. In the list and on the stream page, dots show the inputs
  and which one is in use. An input that failed and is no longer retried shows
  as failed, with the reason, until it delivers again (v2.0.1).
- **On the stream page:** **Disable** and **Enable** for editors, the uptime, a
  sparkline of the viewers, the stream's sessions and its recent events.
- **Countries** (v2.0.1 with `sessions.geoip_db`): a column and a filter in
  Sessions, and the country in Events.
- **Config:** **Open a file…** loads a local YAML file into the editor, and
  sends nothing until you apply. Each template says how many streams use it.
- **A DVR list**, under Library: the streams that record, each with a link to
  its recordings.
- **Assets** shows a preview of each image, and of one you are about to upload.
- **Sessions** counts who plays and who publishes, in all and on each output.
- **Metrics** filters by group with one press: inputs, tracks, transcoders,
  sessions, refusals or policies.
- **The user menu** lists the server's media ports, and warns when the server's
  version does not match the console's.
- **Settings of a newer server.** A setting that the console does not know, in
  a stream or a policy, is named in the editor, and a save keeps it.

### Fixed

- **A page that fails to load**, as after a console upgrade under an open tab,
  offers **Reload** instead of going blank.
- **No blank page at the start.** An address that changed while the page
  loaded, with nobody signed in, could leave it blank until a reload. It now
  always goes to the sign-in.
- **One key in the browser.** Playing DASH left dash.js's own settings in
  `localStorage`. The console keeps `osc.prefs` alone.
- **Long names.** A long template name wraps on the stream page on a phone.
- **Licence notices.** The site carries the licence of every npm package in it,
  in `licenses/THIRD-PARTY-NOTICES.txt`.

## v2.0.0 (2026-12-14)

The first release of the v2 console, a rewrite for the Open
Streamer v2 server. It replaces the v1 console.
It works only with a v2 server that answers `GET /api/v1/me`.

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

### Changed

- **Releases.** A release is cut by merging `main` into `release`; it is a
  pre-release until promoted. Release candidates (`-rc.N`) are gone.

### Fixed

- **Idle sign-out after sleep.** The idle timer now judges by the wall
  clock: the first input, or showing the tab, after the machine slept past
  the limit signs out, where a paused page timer used to let the session
  go on.
- **Idle sign-out during uploads.** An upload in flight counts as activity,
  so a long VOD upload is no longer cut by the idle sign-out.
- **Sign-out clears the notifications.** Toasts and the live region's text
  no longer stay on the login page or carry into the next session.
- **Role, mint list and ports stay current.** The console reads
  `GET /api/v1/me` again when the event feed reports a config apply, a
  server start, a reset or a reconnect. A demoted user loses write controls
  at once, and play URLs follow listeners that moved.
- **Fewer reads from the event feed.** Session events and the webhook state
  refresh at most every 5 s rather than every second. A hidden tab only
  marks reads stale, and catches up when it is shown. Signing in no longer
  reads everything twice.
- **No redirects.** API requests and the sign-in never follow a redirect.
- **Redaction.** A password with an `@` in a URL's userinfo, a value with an
  escaped `&` (`%26`), and a bare `token=…` in a message are masked whole.
- **Event feed.** The stall watchdog no longer creates a timer for every
  chunk, and still drops a feed after 45 s of silence. After a reset, the
  next reconnect no longer sends the stale resume point, so it brings no
  second reset.
- **Rescued drafts.** Edits kept after an expired or idle sign-out are
  dropped after an hour, or when the same user signs in and lands on
  another page.

### Known limits

- Play URLs use the host you signed in to and the server's bound ports, so
  they are wrong behind a reverse proxy or when the media listener binds
  another interface than the API.
- A preview token appears in the browser's devtools for a failed request and
  in the Resource Timing API. It lasts 900 s and plays one stream. See
  SECURITY.md.
