# The console's end-to-end suite

Playwright specs that drive the built console against a real Open Streamer
server (Task 20). They run in the Task 0 image,
`mcr.microsoft.com/playwright:v1.65.1-noble` (pinned by digest in
`scripts/e2e-local.sh` and `.github/workflows/ci.yml`), never with a browser
on the host.

## Running it

```sh
npm ci
OSV2_SERVER_DIR=../open-streamer npm run e2e:local            # the whole suite
OSV2_SERVER_DIR=../open-streamer npm run e2e:local -- e2e/play.spec.ts --project main
```

`OSV2_SERVER_DIR` is a checkout of the server repo, at whatever branch is
checked out there (during M6b, the `m6b/impl` worktree). With a v2.0.1
server, the streams with a ladder also need its transcoder, which
`make ostranscoder` builds in that checkout:

```sh
OSV2_SERVER_DIR=../open-streamer \
  OSV2_TRANSCODER=../open-streamer/dist/ostranscoder-amd64/ostranscoder npm run e2e:local
```

`scripts/e2e-local.sh`:

1. builds `site/` in `node:<.nvmrc>-bookworm` unless it is newer than every source;
2. builds `openstreamer`, `osconsole` and `e2e/harness` in
   `golang:1.26.12-bookworm` into `.e2e-bin/` (Go's caches go to
   `OSC_E2E_CACHE`, by default `~/.cache/open-streamer-console-e2e`);
3. runs the harness on the host, which writes `.e2e-bin/e2e-env.json`. When
   the server's `internal/api/openapi.json` has the playback policies, it
   passes `-v201`, and with `OSV2_TRANSCODER` it first copies that binary's
   whole directory to `.e2e-bin/ostranscoder-amd64/` (the binary loads libav
   from the `lib/` beside it only) and passes `-transcoder-bin`;
4. runs `npx playwright test` in the pinned image with that file;
5. stops the harness, which fails the run if any process printed a sentinel.

Every container is named `osv2-console-*`, runs as you with `--rm`, and is
stopped on an interrupt. Every port is `127.0.0.1:0`.

In CI (`e2e` job) the image is the job container and `OSC_E2E_MODE=standalone`
with no `OSC_E2E_SERVER_URL` makes `globalSetup` start the harness itself, from
`OSC_E2E_HARNESS`, `OSC_E2E_SERVER_BIN`, `OSC_E2E_OSCONSOLE_BIN` and
`OSC_E2E_FIXTURES`, with `-v201` told as above from the checkout that holds
the fixtures. That job has no transcoder, so the tests tagged `@ladder` skip
there; the `e2e-ladder` job runs them and nothing else, with the server's
transcoder (`OSC_E2E_TRANSCODER_BIN`, built by the `transcoder` job) on CPU
encoders, and `OSC_E2E_NO_SKIP=1` fails it when a test skips. Of these, only
the tests tagged `@gpu` never run in CI: run them locally with
`OSV2_TRANSCODER`, on a host with an NVIDIA GPU. The `e2e-older-server` job
runs project `main` against server v2.0.0, where the specs that need v2.0.1
skip and `older-server.spec` runs. The server's console smoke test (Task 21)
sets the env contract itself, in embedded mode.

No trace, video or screenshot is kept, and CI uploads no report: they would
hold the test passwords and tokens. `test-results/` may hold Playwright's
error context (an accessibility snapshot of the failing page), which noleak
has already checked.

## The harness

`e2e/harness` (stdlib Go) takes `-server-bin`, `-osconsole-bin`,
`-fixtures DIR` (the server's `testdata/fixtures`) and `-out FILE`, and two
optional flags, `-v201` and `-transcoder-bin BIN` (below). It starts:

- osconsole **A** with no server list: `OSC_E2E_CONSOLE_URL`;
- osconsole **C** over HTTPS with a self-signed certificate:
  `OSC_E2E_TLS_CONSOLE_URL`, for the WebKit loopback check;
- `openstreamer`, with a config (mode 0600) it writes: every listener on
  `127.0.0.1:0`, four users hashed with PBKDF2-SHA-256 at 600000 iterations
  from random passwords, a random `sessions.token_secret`, the VOD mount
  `media` holding a copy of `h264_aac.mp4`, the DVR and assets directories,
  `server.api.cors.origins` for A and C, templates `prot` and `cfg`, and every
  stream below. It reads the `api` and `http` lines of the server's stdout;
- osconsole **B** with `OPENSTREAMER_CONSOLE_SERVERS=smoke=127.0.0.1:<api>`:
  its origin is not in `cors.origins`, and its picker lists `smoke`.

`-v201` adds what a v2.0.1 server takes and an older one refuses. Without it
the config is the one v2.0.0 takes, byte for byte
(`e2e/harness/testdata/config.golden.yaml`). It holds:

- the policies `osc-deny` (denies 127.0.0.0/8 and ::1) and `osc-require`
  (requires a token, signed with `sessions.token_secret`);
- `osc-switch`, two inputs that both play: `h264_aac.mp4` and
  `h264_aac_loop.ts`, which the `media` mount then holds too;
- `osc-policy` under `osc-deny`, and `osc-reqtok` under `osc-require`.

`-transcoder-bin BIN`, with `-v201` only, writes `server.transcoder.binary`
and two streams with a ladder: `osc-ladder` (720p and 360p in H.264, a key
frame every 2 s) and `osc-hevc` (540p in H.265 first, then 360p in H.264).
Without it neither stream exists, and the specs that need one skip, naming
the transcoder.

On SIGTERM it stops every process group (SIGTERM, then SIGKILL to every
group still running after 10 s) and exits 1 when:

- any process's output holds a sentinel, or a login session's token;
- any process's output holds the work directory's path (a host path in an
  operator log);
- the edit stream's header value, template `prot`'s `srt_passphrase` or
  `sessions.token_secret` is gone from the config file (a save that dropped
  a secret).

## The env contract

Everything a runner (the harness here, the server's smoke test in Task 21)
must provide: the variables, then what the server must hold. The specs take
every name from the variables or the API (no user, template, header or
mount name of the harness is assumed), and find config lines by their text.

| Variable                                                                                                                  | Meaning                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `OSC_E2E_MODE`                                                                                                            | `embedded` or `standalone`                                                                                                                                                                                                                                                                       |
| `OSC_E2E_CONSOLE_URL`                                                                                                     | the page to open                                                                                                                                                                                                                                                                                 |
| `OSC_E2E_SERVER_URL`                                                                                                      | the API's origin                                                                                                                                                                                                                                                                                 |
| `OSC_E2E_LISTED_NAME`                                                                                                     | standalone only: a name the picker must list (on `OSC_E2E_UNLISTED_CONSOLE_URL`)                                                                                                                                                                                                                 |
| `OSC_E2E_UNLISTED_CONSOLE_URL`                                                                                            | standalone only: a console whose origin the server does not list, and whose picker lists `OSC_E2E_LISTED_NAME`                                                                                                                                                                                   |
| `OSC_E2E_TLS_CONSOLE_URL`                                                                                                 | optional: the console over HTTPS (self-signed is fine), its origin in `server.api.cors.origins`; `loopback.spec` skips without it (decided at run time)                                                                                                                                          |
| `OSC_E2E_EDITOR`, `…_EDITOR_PASSWORD`, `OSC_E2E_VIEWER`, `…_VIEWER_PASSWORD`, `OSC_E2E_TOKENUSER`, `…_TOKENUSER_PASSWORD` | the test users, any names; the token user's `streams` include the open stream                                                                                                                                                                                                                    |
| `OSC_E2E_EVENTS_EDITOR`, `…_EVENTS_EDITOR_PASSWORD`                                                                       | `events.spec` only: a second editor                                                                                                                                                                                                                                                              |
| `OSC_E2E_OPEN_STREAM`                                                                                                     | read only: open, `hls`, `dash` and `httpts` on; played (on its page and in its Streams grid card), minted for, audited; its editor page is made dirty (never saved) by `leave-guard.spec`                                                                                                        |
| `OSC_E2E_PROTECTED_STREAM`                                                                                                | read only: names a template (the harness calls it `prot`) whose `outputs` hold `hls`, `srt`, `play_auth: true` and an `srt_passphrase`, which the stream inherits; its own units are an input and `dvr: {retention_hours: 1}`; played and its DVR browsed; its grid card must never play or mint |
| `OSC_E2E_EDIT_STREAM`                                                                                                     | `streams.spec` only: open, `hls` on; exactly one of its inputs (an `http://` fallback, never used) has `headers` (the secret) and `timeout_sec` between 1 and 300, a value no other input of it has; the outputs edit, the 412 race, the secret round trip                                       |
| `OSC_E2E_INHERIT_STREAM`                                                                                                  | `streams.spec` only: names the protected stream's template and writes no `outputs` of its own; the C-2 DASH edit                                                                                                                                                                                 |
| `OSC_E2E_KICK_STREAM`                                                                                                     | `sessions.spec` only: open, `hls` on; played and kicked (a kick holds that stream for 60 s)                                                                                                                                                                                                      |
| `OSC_E2E_EVENTS_STREAM`                                                                                                   | `events.spec` only: open; edited to raise `stream.updated`                                                                                                                                                                                                                                       |
| `OSC_E2E_CONFIG_TEMPLATE`, `OSC_E2E_CONFIG_STREAM`                                                                        | `config.spec` only: a template whose entry in the config file has the lines `hls: true` and `dash: true` or `dash: false` under its `outputs` (in any order, without comments on them), and a stream inheriting its outputs                                                                      |
| `OSC_E2E_RUNTIME_STREAM`                                                                                                  | optional, read only                                                                                                                                                                                                                                                                              |
| `OSC_E2E_V201`                                                                                                            | optional: `1` on a v2.0.1 server that holds the fixtures below; without it `stream-stats.spec`, `input-switch.spec`, `stream-labels.spec`, `policies.spec` and the v2.0.1 pages of `responsive.spec` and `a11y.spec` skip                                                                        |
| `OSC_E2E_SWITCH_STREAM`                                                                                                   | with `OSC_E2E_V201`: open, `hls` on, exactly two inputs that both deliver H.264 and AAC; `input-switch.spec` alone switches it, and adds and removes a third input                                                                                                                               |
| `OSC_E2E_POLICY_STREAM`, `OSC_E2E_DENY_POLICY`                                                                            | with `OSC_E2E_V201`: an open stream and its playback policy, which holds exactly the two rules `deny_ips: ["127.0.0.0/8", "::1/128"]` (the browser plays from loopback, and `policies.spec` checks the list); read by `policies.spec` alone, and no other stream or template names the policy    |
| `OSC_E2E_REQTOKEN_STREAM`, `OSC_E2E_REQUIRE_POLICY`                                                                       | with `OSC_E2E_V201`: a stream without `play_auth` and its playback policy, which requires a token and has no secret of its own; `policies.spec` alone plays it                                                                                                                                   |
| `OSC_E2E_LADDER_STREAM`                                                                                                   | with a transcoder: a 4:3 source in the renditions `720p` (2500 kbit/s) and `360p`, both H.264 and written `codec: h264`, `hls` and `httpts` on; read only, `renditions.spec` and `stream-settings.spec` edit copies; its checks skip without it                                                  |
| `OSC_E2E_HEVC_STREAM`                                                                                                     | with a transcoder: the renditions `540p` in H.265 first, then `360p` in H.264, `hls`, `dash` and `httpts` on; its checks skip without it                                                                                                                                                         |
| `OSC_E2E_SENTINELS`                                                                                                       | a comma list of every password, the token secret, the header value and the passphrase                                                                                                                                                                                                            |

What the server must hold, besides the variables:

| Need                                                                                                                                                                                                                                    | Why                                                                                      |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| A VOD mount, the first one `GET /api/v1/vod` lists, holding `h264_aac.mp4` at its root                                                                                                                                                  | the streams' input, `assets-vod.spec`, and the stream `streams.spec` creates and deletes |
| `server.assets_dir`                                                                                                                                                                                                                     | `assets-vod.spec` uploads and deletes a PNG                                              |
| `dvr.dir`                                                                                                                                                                                                                               | the protected stream records                                                             |
| `server.http.listen`, and the SRT listener (`server.srt.listen`)                                                                                                                                                                        | playback; the protected template turns `srt` on                                          |
| `sessions.token_secret`                                                                                                                                                                                                                 | `play_auth` and minting                                                                  |
| `sessions.idle_timeout_sec` well above 30 (the harness uses 120)                                                                                                                                                                        | the kick test's one playlist GET stays listed while the page reads it                    |
| `server.api.cors.origins` listing every console origin the specs sign in from (standalone: `OSC_E2E_CONSOLE_URL`'s and `OSC_E2E_TLS_CONSOLE_URL`'s, never `OSC_E2E_UNLISTED_CONSOLE_URL`'s), with `expose_headers: [ETag, Retry-After]` | sign-in from another origin                                                              |
| `sessions` and `token_secret` lines in the config file as `token_secret: <value>` under `sessions:`                                                                                                                                     | `config.spec` finds the masked line by its key                                           |
| A fresh server for each run                                                                                                                                                                                                             | the inherit, config, kick and delete tests change its state                              |

## How the specs share one server

- **One browser context per test** (R5-1). The `page` fixture is signed in
  as `who` (`test.use({ who })`); `scripts/check-forbidden.mjs` fails on
  `browser.newContext(` or `browser.newPage(` in a spec. `events.spec` opens
  a second page in the same context, which is the point of its check.
- **`otherEditor`** writes through the API outside the page: Basic auth,
  `X-Requested-By`, `Content-Type: application/json`, and `If-Match` from its
  own `GET`. It holds no feed.
- **Own fixtures over one worker** (N-2): each spec that writes has its own
  stream or template. `streams.spec`'s three edit-stream tests are one serial
  describe; `config.spec` runs alone in project `config`, after `main`.
- **A grid card under the pointer is filtered to alone** (`soleCard`).
  Specs make and delete streams in parallel (`osc-ed-…`, `osc-st-…`, …);
  each one that sorts before a fixture moves the cards after it by a slot
  in the whole Streams grid; the browser recomputes hover after a layout
  change, so a pointer held still is then over a neighbour. A test that
  points at a card, or waits for one to preview, first filters the grid to
  that stream.
- **The switch stream** (`OSC_E2E_SWITCH_STREAM`): `input-switch.spec` makes
  it automatic and on input 1 before each test by activating input 0. A
  stream starts on whichever input delivers first, and the server never
  fails back to a short looped file: each pass of the file restarts the
  10 s that an input above the active one must read. Every other spec only
  reads the stream, on either input.
- **Titles, tags, push switches and Restart** (`stream-labels.spec`): the
  title, the tags, a push destination's switch and Restart, each on a stream of
  its own (`osc-set-…`). The destinations are on port 9, where nothing listens.
  The harness has no GeoIP database, so no session has a country here:
  `SessionTable.test.tsx` checks the column and the filter, and `a11y.spec` and
  `responsive.spec` lay them out from served answers (`serveLabels`).
- **The policy streams**: `policies.spec` alone plays `OSC_E2E_POLICY_STREAM`
  and `OSC_E2E_REQTOKEN_STREAM`, one test at a time, so the deny policy's
  refusal counts move only when a test there makes them. It writes only
  policies and a stream of its own (`osc-e2e-…`, `osc-pol-…`). Not covered
  here: a session on a token signed with a policy's own secret (**Policy
  token** in the Sessions table), which the console never mints;
  `SessionTable.test.tsx` checks its text.
- **Renditions** (`renditions.spec`, with a transcoder) edits a running copy
  of the ladder stream, `osc-ladder-e2e`, which it makes and deletes for each
  test. Its B-frame cap test encodes H.265 with NVENC and skips when no cap
  is counted: without a GPU, or on one that encodes the B-frames asked. It
  is tagged `@gpu`, so CI leaves it out.
- **The settings of v2.0.1** (`stream-settings.spec`) runs a stream of its own
  for each test (`osc-ed-…`): the texts for people, the live segments, and two
  push destinations whose keys show alike, where the server's refusal and the
  names are checked. Its ladder test runs a copy of the ladder stream. The
  pushes go to `127.0.0.1:9`, where nothing listens.
- **A test that needs a ladder stream** carries the tag `LADDER` (`@ladder`),
  which makes it skip without a transcoder and run in CI's `e2e-ladder` job.
  Without the tag it fails in the `e2e` job, which has no ladder stream.
- **Workers: 3 for every project together** (R4-2), WebKit included, so at
  most three editor feeds are open against the server's cap of 4.
- **Projects:** `main` (Chromium: every spec but `config` and `a11y`),
  `config`, `a11y-light` and `a11y-dark` (the theme follows the color
  scheme), `a11y-phone` (375 px, light) and `a11y-tablet` (768 px, dark),
  and `webkit`, which runs only `loopback`, `leave-guard` and
  `deep-links` (carries 3, 5 and 7), and `stay-signed-in`.
- **Responsive** (`responsive.spec`): every main page at 375, 768, 1024,
  1200, 1440, 1920 and 2560 px has no sideways page scroll, no control off
  screen outside a box that scrolls, no target under 24 px (a link within a
  sentence aside), and the main navigation within reach (behind the
  Navigation toggler below 768 px); the dialogs fit a 375 px screen.
  At each width a test makes its own Degraded stream with a 63-character
  name and seven long input URLs, checks the list, its page, the Kick
  dialog and the editor's review, and deletes it. With a served event feed,
  the Events table's header stays pinned (opaque, on top) at 1440 px, a
  fitting table that grows never widens the page even for a frame, and
  the table scrolls in its box at 375 px. Metric names wrap only after an
  underscore. The Policies list's row actions, the stream page's Switch
  input menu and, from 1200 px, the streams list's stay inside the window
  when open. A new page is added to the list.
- **`noleak`** is automatic: every console message's text, every page error,
  the page URL after each navigation, every `<video>` src, and at the end
  both storages and the whole document, must hold no sentinel and no
  `token=` followed by anything but `xxxxx`, and the storages no key but
  `osc.prefs` and `osc.session:<server address>`. Such an entry holds exactly
  a login session's token, its user, its end and the last activity, and the
  token (`ossi_…`) may be nowhere else, no request's URL either. The mint dialog's open state is
  the one exemption, for the minted token only. A secret that a test makes
  itself joins the sentinels with `noleak.addSentinel(secret)`; that test
  ends on a page with no field holding it. `noleak.spec` plants each
  kind of leak and expects the check to fail.
- **Staying signed in** (`stay-signed-in.spec`) needs a server with
  `POST /api/v1/login` (v2.0.2) and skips on an older one, where
  `older-server.spec` checks that a reload signs out and nothing is stored.
  Its two servers are one: `127.0.0.1` and `localhost`, two addresses and so
  two sessions to the console. The changed password is in `config.spec`,
  which runs alone, on a user of its own (`osc-pw-…`).
- **No fixed sleeps**: `expect` with deadlines, `expect.poll` and `toPass`.
  The one exception is an observation window, which waits to see that nothing
  happens: no second request after a refusal (`policies.spec`), no preview
  a grid card must not start (`streams-grid.spec`).
- **The always-on player**: opening the open stream's page plays it at once
  (muted), and an editor's click opens the protected stream's preview, so
  `a11y`, `streams` and `play` open media sessions on those two streams.
  `sessions.spec` filters on the kick stream, which no page plays, so its
  counts are unchanged.
- **HTTP-TS**: `play.spec` reads the open stream's `/resolved` and skips its
  HTTP-TS check at run time (with an annotation) when the runner's open
  stream does not serve `httpts`.

## What was observed

With Playwright 1.65.1 in the pinned image, on 2026-12-07:

- **`clock.install` and `AbortSignal.timeout`** (carry 2, `login.spec`'s
  probe). Playwright's fake clock does fire `AbortSignal.timeout`: a signal
  of 60 s is aborted after `clock.fastForward('10:00')`. So R4-4's premise
  (a test clock's jump never aborts a request or the feed's stall watchdog)
  does not hold under Playwright. The idle sign-out test only asserts what
  the top bar shows, and the watchdog test (`events.spec`, an idle feed held
  for 55 s past the 45 s watchdog with no reconnect) uses the real clock.
- **WebKit, an https page and an http loopback server** (carry 3,
  `loopback.spec`). Chromium signs in from `https://127.0.0.1:<C>` to
  `http://127.0.0.1:<api>`. WebKit blocks the request as mixed content
  ("[blocked] The page at https://127.0.0.1:…/#/login requested insecure
  content from http://127.0.0.1:…/api/v1/me. This content was blocked and
  must be served over HTTPS."). The console used to answer with R-CN7's
  "Can't reach …" and only its cors.origins advice, which misled (that
  origin is listed). Since fix round 2, when the page is https and the
  server http, "Can't reach …" first says "This page is served over HTTPS
  and the server over http://: Safari blocks that, so open the console over
  http or serve the server's API over https.", then keeps the CORS help
  after "Otherwise, if …": in Chromium and Firefox, which allow loopback,
  the same failure is a server that is down, slow, or missing the origin.
  The spec asserts the whole text for WebKit.
- **History events on Back across pushState entries** (carry 5,
  `leave-guard.spec`). In both Chromium and WebKit: `popstate` first (the
  hash is already the previous entry's), then `hashchange`, which the guard
  sees after it has pushed the URL back. Back and Forward ask, Stay keeps
  the edit, and Leave goes on, in both browsers.
- **iOS Safari fires no `beforeunload`**: a reload or a closed tab there is
  not asked about. The in-app guard (links, Back, Forward, Sign out, Switch
  server) is what holds on iOS, and it is what `leave-guard.spec` covers.
- **DELETE without `If-Match`** (carry 4, `streams.spec`): the list's Delete
  sends none, and the server deletes the stream.
