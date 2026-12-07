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
checked out there (during M6b, the `m6b/impl` worktree). `scripts/e2e-local.sh`:

1. builds `site/` in `node:<.nvmrc>-bookworm` unless it is newer than every source;
2. builds `openstreamer`, `osconsole` and `e2e/harness` in
   `golang:1.26.11-bookworm` into `.e2e-bin/` (Go's caches go to
   `OSC_E2E_CACHE`, by default `~/.cache/open-streamer-console-e2e`);
3. runs the harness on the host, which writes `.e2e-bin/e2e-env.json`;
4. runs `npx playwright test` in the pinned image with that file;
5. stops the harness, which fails the run if any process printed a sentinel.

Every container is named `osv2-console-*`, runs as you with `--rm`, and is
stopped on an interrupt. Every port is `127.0.0.1:0`.

In CI (`e2e` job) the image is the job container and `OSC_E2E_MODE=standalone`
with no `OSC_E2E_SERVER_URL` makes `globalSetup` start the harness itself, from
`OSC_E2E_HARNESS`, `OSC_E2E_SERVER_BIN`, `OSC_E2E_OSCONSOLE_BIN` and
`OSC_E2E_FIXTURES`. The server's console smoke test (Task 21) sets the env
contract itself, in embedded mode.

No trace, video or screenshot is kept, and CI uploads no report: they would
hold the test passwords and tokens. `test-results/` may hold Playwright's
error context (an accessibility snapshot of the failing page), which noleak
has already checked.

## The harness

`e2e/harness` (stdlib Go) takes `-server-bin`, `-osconsole-bin`,
`-fixtures DIR` (the server's `testdata/fixtures`) and `-out FILE`. It starts:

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

On SIGTERM it stops every process group and exits 1 when any process's
output holds a sentinel, or when the edit stream's header value is gone from
the config file (a save that dropped a secret).

## The env contract

| Variable                                                                                                                  | Meaning                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OSC_E2E_MODE`                                                                                                            | `embedded` or `standalone`                                                                                                                                                                  |
| `OSC_E2E_CONSOLE_URL`                                                                                                     | the page to open                                                                                                                                                                            |
| `OSC_E2E_SERVER_URL`                                                                                                      | the API's origin                                                                                                                                                                            |
| `OSC_E2E_LISTED_NAME`                                                                                                     | standalone only: a name the picker must list (on `OSC_E2E_UNLISTED_CONSOLE_URL`)                                                                                                            |
| `OSC_E2E_UNLISTED_CONSOLE_URL`                                                                                            | standalone only: a console whose origin the server does not list, and whose picker lists `OSC_E2E_LISTED_NAME`                                                                              |
| `OSC_E2E_TLS_CONSOLE_URL`                                                                                                 | optional: the console over HTTPS (self-signed), its origin in `cors.origins`; `loopback.spec` skips without it                                                                              |
| `OSC_E2E_EDITOR`, `…_EDITOR_PASSWORD`, `OSC_E2E_VIEWER`, `…_VIEWER_PASSWORD`, `OSC_E2E_TOKENUSER`, `…_TOKENUSER_PASSWORD` | the test users; the token user may mint for the open and protected streams                                                                                                                  |
| `OSC_E2E_EVENTS_EDITOR`, `…_EVENTS_EDITOR_PASSWORD`                                                                       | `events.spec` only: a second editor                                                                                                                                                         |
| `OSC_E2E_OPEN_STREAM`                                                                                                     | read only: played (HLS, DASH), minted for, audited; its Edit tab is made dirty (never saved) by `leave-guard.spec`                                                                          |
| `OSC_E2E_PROTECTED_STREAM`                                                                                                | read only: names template `prot`, whose `outputs` holds `play_auth` and an SRT passphrase and which the stream inherits; its own units are an input and DVR 1 h; played and its DVR browsed |
| `OSC_E2E_EDIT_STREAM`                                                                                                     | `streams.spec` only: open; its second input has a header secret; the outputs edit, the 412 race and the secret round trip                                                                   |
| `OSC_E2E_INHERIT_STREAM`                                                                                                  | `streams.spec` only: names `prot` and inherits `outputs`; the C-2 DASH edit                                                                                                                 |
| `OSC_E2E_KICK_STREAM`                                                                                                     | `sessions.spec` only: open; played and kicked (a kick holds that stream for 60 s)                                                                                                           |
| `OSC_E2E_EVENTS_STREAM`                                                                                                   | `events.spec` only: open; edited to raise `stream.updated`                                                                                                                                  |
| `OSC_E2E_CONFIG_TEMPLATE`, `OSC_E2E_CONFIG_STREAM`                                                                        | `config.spec` only: template `cfg` and a stream inheriting it. `cfg`'s entry is `- name: cfg`, `outputs:`, `hls: true`, `dash: false`, in that order, which config.spec edits by keystrokes |
| `OSC_E2E_RUNTIME_STREAM`                                                                                                  | optional, read only                                                                                                                                                                         |
| `OSC_E2E_SENTINELS`                                                                                                       | a comma list of every password, the token secret, the header value and the passphrase                                                                                                       |

The specs also expect the server to have a VOD mount holding `h264_aac.mp4`
(the first mount listed is used, whatever its name), an assets directory,
DVR, and the RTMP, RTSP and SRT listeners on.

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
- **Workers: 3 for every project together** (R4-2), WebKit included, so at
  most three editor feeds are open against the server's cap of 4.
- **Projects:** `main` (Chromium: every spec but `config` and `a11y`),
  `config`, `a11y-light` and `a11y-dark` (the theme follows the color
  scheme), and `webkit`, which runs only `loopback`, `leave-guard` and
  `deep-links` (carries 3, 5 and 7).
- **`noleak`** is automatic: every console message's text, every page error,
  the page URL after each navigation, every `<video>` src, and at the end
  both storages and the whole document, must hold no sentinel and no
  `token=` followed by anything but `xxxxx`. The mint dialog's open state is
  the one exemption, for the minted token only. `noleak.spec` plants each
  kind of leak and expects the check to fail.
- **No fixed sleeps**: `expect` with deadlines, `expect.poll` and `toPass`.

## What was observed

With Playwright 1.65.1 in the pinned image, on 2026-12-07:

- **`clock.install` and `AbortSignal.timeout`** (carry 2, `login.spec`'s
  probe). Playwright's fake clock does fire `AbortSignal.timeout`: a signal
  of 60 s is aborted after `clock.fastForward('10:00')`. So R4-4's premise
  (a test clock's jump never aborts a request or the feed's stall watchdog)
  does not hold under Playwright. The idle sign-out test only asserts what
  the slate shows, and the watchdog test (`events.spec`, an idle feed held
  for 55 s past the 45 s watchdog with no reconnect) uses the real clock.
- **WebKit, an https page and an http loopback server** (carry 3,
  `loopback.spec`). Chromium signs in from `https://127.0.0.1:<C>` to
  `http://127.0.0.1:<api>`. WebKit blocks the request as mixed content
  ("[blocked] The page at https://127.0.0.1:…/#/login requested insecure
  content from http://127.0.0.1:…/api/v1/me. This content was blocked and
  must be served over HTTPS."). The console used to answer with R-CN7's
  "Can't reach …" and its cors.origins advice, which misled (that origin is
  listed); since fix round 1 a failed call from an https page to an http
  server says "This page is served over HTTPS, so the browser blocks calls
  to an http:// server. Open the console over http, or serve the server's
  API over https.", and the spec asserts that text for WebKit.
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
