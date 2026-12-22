# Changelog

All notable changes to the console are listed here, newest first. Versions
follow `vMAJOR.MINOR.PATCH`.

## Unreleased

### Added

- **HTTP-TS in the page** with mpegts.js, loaded only when it plays, with
  no worker and its logging off. **RTMP, RTMPS, RTSP, RTSPS and SRT** get
  a tab too, with their URL, Copy and how to open it in ffplay or VLC; a
  stream with an SRT passphrase says to add it, never showing it.
- **DVR in the player.** When the stream records, a DVR tab beside the
  live protocols plays its last 6 h in the same player, with a seekable
  timeline: the recorded ranges with their gaps, a playhead, click, drag
  or the keys to seek, the wall-clock time, and the time under the mouse.
  At the end of what was asked it goes on when more is recorded, and
  otherwise says it caught up, with **Go live**. A seek on a stream still
  recording never lands in the first seconds, which retention is about to
  prune (10 s and a segment). A
  protected stream's DVR tab reuses the preview's token. Without HLS on,
  or without an HTTP listener, the tab says why.
- **The player recovers by itself.** It says **Connecting…** until the
  picture plays, reconnects after a lost stream (3 s, 5 s, then every 10 s
  for a minute, only while the tab is visible) with **Retry**, and starts
  again when the stream comes up. A server that refuses the stream (HTTP
  401 or 403) is not retried, the reason is in words rather than player
  codes, and the **Live** badge is hidden until the picture is back. The
  DVR page says Stopped, with Play again, only once the player gives up.
  The live bar names the quality hls.js picked (`Auto · 720p`).
- **Autoplay previews** in Settings, on by default.
- **The stream editor**: one page with a section nav for every field of a
  stream: its inputs (each with Advanced options: MPEG-TS program, PIDs to
  keep and HTTP headers; Move up and Move down for their priority),
  tracks, outputs (with a hint each, and a warning when the server has no
  listener for it), play protection (play token, SRT passphrase), push
  destinations, the transcoder ladder with quality presets (2160p to
  360p), its audio, the watermark (an image from Assets with a preview, or
  text with a font and a clock), recording (DVR) and thumbnail, with
  Reset to template and Advanced (JSON). Header values, the passphrase and
  push stream keys are write-only: a stored one shows as xxxxx and is kept
  unless replaced. New stream uses the same page. A setting that only a
  newer server knows is named at the top, kept as it is and sent back by a
  save; Advanced (JSON) can change it.
- **Live stats** (Open Streamer v2.0.1), as v1 showed them. The stream page's
  Now card has the ingest rate with a sparkline and a media summary (the
  source and each rendition: codec, size, frame rate, bitrate), and its
  configuration cards the live numbers of the inputs, the tracks and the
  renditions, with each input's packet loss and recent errors. The list and
  the grid show the ingest rate, the picture's quality and the ladder. A
  stream that has just started says `Measuring…`.
- **Switch input** (Open Streamer v2.0.1). An editor puts a stream on another
  input by hand, from the stream page or the list, and back to automatic; the
  page says `pinned`, and why when the input did not take over in time.
- **Playback policies** (Open Streamer v2.0.1), under Admin: the list, a
  policy's page with its rules, who names it and its refusals by reason, and
  an editor with the same Save, review and diff as a stream's. A policy in use
  cannot be deleted, and the dialog lists who uses it. A setting that only a
  newer server knows is named on its page and in the editor, kept as it is
  and sent back by a save.
- **Titles and tags** (Open Streamer v2.0.1). The list, the grid and the
  stream page show a stream's title with its name beside it; the search finds
  both, the tags too, with or without accents. **Tags** filters the list by
  one tag or several, kept in the address. The stream page shows the
  description with its line breaks, and its tags link to the list.
- **Restart** (Open Streamer v2.0.1) on the stream page, for editors, with a
  question that says what viewers notice. Events words `stream.restarted`.
- **Push destinations on the Now card** (Open Streamer v2.0.1): each with its name,
  state and last error, and for editors a switch that turns it off and on
  without touching a viewer or another one. A destination that is switched off
  says so everywhere, and is no failure.
- **Countries** (Open Streamer v2.0.1 with `sessions.geoip_db`): a column and a
  filter in Sessions, and the country in Events, which also words the player
  limits (`stream_limit`, `address_limit`, `server_limit`) and
  `listener_closed`.
- **Failed inputs that the server no longer retries** (Open Streamer v2.0.1),
  such as the target of a manual switch, show as failed with the reason, not
  as idle, until they deliver again.
- **Metrics groups.** One press filters the Metrics page to the inputs, the
  tracks, the transcoders, the sessions, the play refusals or the policies.
- **Needs attention** names a playback policy that refuses plays because the
  server's GeoIP database is not available.
- **Rendition fields** of Open Streamer v2.0.1 in the editor, the review
  and the stream page: the codec (H.264, H.265 or AV1) with its own
  encoders, presets, profiles and levels, the width and how the picture
  fits when both sides are set, and the frame rate. Changing the codec
  resets what the new one lacks, and says so. On an older server a
  rendition keeps the controls it had, with a note.
- **Video settings** of Open Streamer v2.0.1 for the transcoder, one unit
  of their own in the editor, the review and the stream page: the
  deinterlacer and the key frame interval of every rendition. Save says
  when AV1 cannot go out on HTTP-TS, SRT or RTSP, and the review notes
  that HLS serves AV1 only as fMP4 and that NVENC may cap B-frames. A
  setting written at its default is no longer shown as a restart, and
  one that changes says that recordings start a new segment too.
- **A stream's playback policy** (Open Streamer v2.0.1), a unit of its own
  that a stream inherits, writes or turns off: a section of the stream
  editor and a card on the stream page, with the policy's token rule and
  rules and a link to it. The review says that a change applies at once,
  and warns when a save leaves, or may leave, the stream without the
  policy it had.
- **More of a stream's settings** (Open Streamer v2.0.1), in the editor, the
  review and the stream page:
  - a title, a description and tags, in any script, which touch nothing
    that runs;
  - the live segments of HLS and DASH, their length and how many a
    playlist lists, with the seconds that makes and what the key frame
    interval does to them;
  - which renditions a recording keeps: all, the first, or those chosen
    from the ladder;
  - the audio's gain in dB, and the watermark's margins in percent;
  - a push destination's name and switch: one switched off keeps its URL
    and its key. Two whose URLs look the same are told to take names, so
    that each keeps its own key.
- **B-frames: None** writes `0`, which a v2.0.1 server reads as none and no
  longer as the default; the default is the field left alone. The encoder
  preset `placebo` is in the list.
- **Playback policies in playback** (Open Streamer v2.0.1). A stream whose
  policy requires a token previews as a protected one does, on the page and
  on the DVR page: an editor mints with Play preview, a viewer is told what
  it needs. A play the policy refuses says so, with the reason when the
  policy's counts tell. A grid card under a policy never previews by itself
  and says why. **Sessions** names each token's kind, and **Events** words
  `session.refused`.
- **Codec-aware playback** (Open Streamer v2.0.1). The stream page, the DVR
  tab and page and the grid's previews offer only what this browser can
  decode, from the codecs the server names: a ladder that mixes H.264 and
  H.265 keeps HLS (fMP4) and DASH wherever one rendition plays, HLS (TS)
  needs H.264 throughout (AV1 aside), and HTTP-TS follows the first
  rendition. When nothing plays, the page names the codec (`This browser
  cannot play H.265 Main 10.`), and a grid card says `Can't play here`.
- **Stream health.** **Streams** and the stream page show the last error
  with the part it came from and how long ago, restarts and rebuilds,
  uptime, input dots (the active one filled, "Input 2 of 3", the
  switches) and each push's state. A stream is marked **Exhausted** when
  every input has failed, or **Degraded** when it runs on a backup input or
  an encoder fell back.
- **The stream page**: **Disable** and **Enable** for editors (with a
  confirm), an uptime badge, the tracks as chips, a viewers sparkline, and
  cards listing its sessions (its own player among them) and its recent
  events.
- **Config:** **Open a file…** loads a local YAML file into the editor
  (nothing is sent until you apply). A stream's template link opens the
  Templates tab on that template, each template says how many streams use
  it, and the tab explains prefixes and `publish_auth`. A link can open the
  config at a section (`?section=`); a section the file lacks is named,
  with how to add it.
- **Sessions** shows counts above the table: how many play, how many
  publish, and how many on each output.
- **DVR list** (Library › DVR): the streams that record, template and
  runtime ones included, each linking to its DVR page.
- **Assets** shows a preview of each image (read once its row is on
  screen, on a checkerboard so a white logo shows) and a Copy button on
  each name; the upload dialog previews a chosen image and says its size
  before anything is sent. A **VOD** folder starts with a Parent folder
  row, and says how to watch a file. Sessions, VOD, Assets and the DVR
  list show placeholder rows while they load.
- **Webhooks:** an editor's **Edit in Config** opens the config at its
  `webhooks:` section.
- **The user menu** lists the server's media listeners by port and app.
  A server of another major version is marked with a warning ("versions
  differ") on the menu button and in the menu; a server behind the
  console in the same major gets a softer note ("This console is newer
  than the server: some actions may not work."). Its version lines keep
  the versions as written.
- **A Streams grid.** **View: Grid** shows the streams as cards (kept in
  the address, `?view=grid`, and in this browser): a thumbnail, the state
  with Exhausted or Degraded, the viewers, the last error, protocol and track
  chips, and Open and Edit. An open stream plays live, muted, in its card
  while you point at it (a card that moves under a pointer at rest, as the
  grid is filtered or a stream goes, plays once the pointer moves) or while
  keyboard focus rests in it (tabbing across the grid plays nothing), one
  card at a time; with Autoplay previews off,
  reduced motion or a touch screen, its **Preview** button plays it. A
  protected stream never plays there and no token is minted. One column on
  a phone, more as the window widens.
- **Streams** counts the running streams, those that need attention and
  all of them in its header, shows **REC** beside the protocols of a stream
  that is recording, and shows placeholder rows (or cards) while it loads.
- **A 404 page** for an unknown address, with **Go to the dashboard**.
- **Reload on a page that fails to load**, as after a console upgrade under an
  open tab, in place of a blank page. When only the comparison or the text
  editor inside an editor fails, it says so there and the draft stays.

### Changed

- **New look: a Tabler dashboard.** The console uses Tabler's prebuilt CSS
  (no Tabler JS) and Tabler Icons. A two-row top bar holds the brand, the
  server and the user at the top right (at every width), and a light/dark
  switch that follows the system until you pick one; its second row groups
  the pages: Dashboard, Streams, **Live** (Sessions, Events, Metrics),
  **Library** (VOD, DVR, Assets) and **Admin** (Config, Users, Tokens,
  Policies, Webhooks, Settings). Pages open with a page header, and content
  sits in cards and compact card tables, in both themes. Buttons, forms,
  tables, dialogs, tabs, alerts, toasts and status lamps (still a shape, a
  colour and a word) follow Tabler. Settings opens from Admin or the user
  menu, and Admin › Users opens the config editor's Users panel.
- **Full width and responsive.** The console fills the window on any
  screen, from a phone to 2560 px, and the page never scrolls sideways.
  Below 768 px the navigation folds behind a **Navigation** button, and
  the server and the user stay in the top bar. A table wider than its card
  scrolls inside it at any width (and takes keyboard focus while it does);
  a table that fits keeps its header pinned to the top as the page
  scrolls. A long stream name wraps, and the stream list fits from 1200 px.
  Very wide screens set the stream page's configuration three to a row and
  the metrics two to a row, and keep the editor's fields and event
  summaries to a readable width. On a phone, dialogs fit the screen,
  primary buttons are 44 px tall, a page's buttons go under its title, and
  a review's diff is one unified view that opens at the first change.
- **The player is always on.** It sits at the top of a stream's page, in a
  16:9 frame, and an open stream starts at once, muted, with **Unmute**;
  when the browser refuses, a **Play** button covers the picture. It
  starts only while the tab is visible and stops after 60 s hidden, so a
  forgotten tab holds no media session. A **Protocol** selector lists only
  what the stream serves (HLS fMP4 by default, HLS TS, DASH, HTTP-TS, DVR
  and the external protocols), with the URL playing now and Copy below the
  player and every play URL folded under it. Live tabs have a **Live**
  badge and no seek bar, with **Go live** when the picture has fallen
  behind where the player keeps itself, whatever the length of the
  segments. A protected stream mints its 15-minute token only when an
  editor clicks **Play preview (mints a 15-min token)**, and reuses it for
  every protocol and DVR seek in the same visit; a viewer is told it needs
  a play token.
- **The stream page** shows the stream's whole configuration as read-only
  cards, each unit marked as its own or inherited, with the live state
  beside it and the player and a Now card at the top. Editing moves to its
  own page behind **Edit** (and each card's Edit).
- **Editing works like a text editor, with a two-step Save, as in v1.** In
  the stream editor you edit a local draft freely, and nothing is checked
  while you type. **Save** checks the whole draft and shows every error on
  its field and in a summary; with none, it shows a review (what changes,
  what should happen, and a diff of the stored document against yours,
  secrets hidden), and only **Confirm save** sends it. The config editor
  works the same way: Save says `Nothing to save.` when nothing changed,
  otherwise it opens a review with a diff, and nothing is sent until
  **Apply**. A refusal shows each error on its field (in the config, on its
  line); while the file on the server's disk is newer, Save is off with the
  reason beside it.
- **Dashboard** (was Rundown): four stat cards with sparklines (streams
  running, viewers, ingest bitrate, transcoders) above Needs attention.
  Ingest bitrate adds up the active inputs from the status (Open Streamer
  v2.0.1); on an older server it reads `Not reported` until the server exports
  `openstreamer_stream_input_bytes_total`.
- **Sign in** uses Tabler's sign-in card, with the console's version below
  it.
- **Streams** shows a thumbnail, the state and the protocols of each
  stream, reading a thumbnail only while its row is on screen.
- **Sessions, Events and Metrics** are cards with their filters in the
  card header; the event families are pills, and each metric family is a
  card with a compact table (a single value is a small card in a grid).
- **VOD, DVR and Assets** are under Library: a folder's path is a
  breadcrumb, and a stream's DVR page shows its facts as stat cards and its
  timeline, player and ranges as cards.
- **Tokens, Webhooks and Settings.** Tokens puts the mint form in a card
  beside how tokens work. Webhooks shows the bus counters as stat cards and
  the targets in a card table with state badges. Settings picks the theme
  with a segmented control.
- **Config Users tab:** the button reads Password (its name is still
  "Change password of …"), and the side column keeps a third of the row up
  to 1920 px, so its tables fit. A config or file over the server's 4 MiB
  gives the exact bytes when both sizes would read 4.0 MiB.
- **Browser floor** raised to Chrome/Edge 119, Firefox 128 and Safari/iOS
  16.4, for Tabler's stylesheet (`color-mix()`, relative colours and
  `:has()`).
- **The DVR page mints on Play preview.** A protected stream's span no
  longer mints a token when it starts: an editor presses **Play preview
  (mints a 15-min token)** once, every span of the visit reuses that token,
  and **Play again** mints anew only after it expired; **Stop** shows once
  the span plays. The DVR tab's bar has **Full screen** at its right edge,
  as the live bar has, and its caught-up notice with **Go live** stays on
  screen in full screen. Turning **Autoplay previews** off in Settings
  reaches an open stream page at once.
- **Thumbnails in the list and the grid** share one on-screen watcher for
  the whole page, and a stream that has no shot (404) is asked again less
  often: 2 min, then 4, up to 10, until it has one. The wait outlives a
  re-render of the row and ends at sign-out.
- **A grid card that keyboard focus rests in** keeps its preview when the
  mouse passes over it and away; a card focused by a click still stops when
  the pointer leaves.
- **The config editor's subtitle** says the document is as the server
  sends it, and that what the server masks shows as xxxxx. Its Secrets
  help says how Open Streamer v2.0.1 masks and keeps users' password
  hashes, and that an older server shows them.
- **HLS (TS) is not offered** when a rendition is H.265, or when all are
  AV1: HLS (fMP4) and DASH play those, where the browser decodes them.

### Fixed

- **One key in the browser.** Playing DASH no longer leaves dash.js's own
  settings in `localStorage`: the console keeps `osc.prefs` alone.
- **Long names.** A 64-character template name wraps in the stream page's
  header on a phone.
- **Licence notices.** The site carries the licence of every npm package
  bundled into it, in `licenses/THIRD-PARTY-NOTICES.txt`.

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
- **No blank page at the start.** An address that changed while the page
  loaded, with nobody signed in, could leave it blank until a reload; it
  now always goes to the sign-in.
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
