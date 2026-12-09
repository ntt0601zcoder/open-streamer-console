# Open Streamer console

The web console for the [Open Streamer](https://github.com/ntt0601zcoder/open-streamer)
v2 media server. It shows what every stream is doing, edits streams and the
config file, plays streams in the page, mints play tokens and follows the
server's events live.

It runs in two ways:

- **Embedded.** Every `openstreamer` binary carries a pinned release of this
  console and serves it at `/console/` on its API listener. Nothing to install.
- **Standalone.** `osconsole`, a small Go binary from this repo, serves the same
  console on its own address, with a named list of servers to pick from.

The console is a static site. It holds no server-side state: your browser
talks to each Open Streamer API directly. It needs a v2 server that answers
`GET /api/v1/me`. Any other server gets "This server doesn't support this
console. Use the console it serves at /console/."

## Contents

- [Embedded use](#embedded-use)
- [Standalone use](#standalone-use)
- [The server list: `OPENSTREAMER_CONSOLE_SERVERS`](#the-server-list-openstreamer_console_servers)
- [`server.api.cors`](#serverapicors)
- [Signing in](#signing-in)
- [What the browser keeps](#what-the-browser-keeps)
- [Sign out after inactivity](#sign-out-after-inactivity)
- [Roles](#roles)
- [Pages](#pages)
- [Playing streams](#playing-streams)
- [Play URLs behind a reverse proxy](#play-urls-behind-a-reverse-proxy)
- [Security notes](#security-notes)
- [Development](#development)
- [Releasing](#releasing)

## Embedded use

Open the server's API address in a browser. With the example config, that is:

```text
http://127.0.0.1:8081/
```

`/` redirects to `/console/`. The console is served only on the API listener
(`server.api.listen` and `server.api.tls_listen`), never on the media
listener.

The login page offers **This server (host:port)**: the page's own origin. That
needs no CORS, because the console and the API share an origin.

You can also sign in to another server from here. Pick **Other address…** and
type `ip:port`, for example `192.0.2.20:8081`. That server must list this page's
origin in its `server.api.cors.origins` (see [`server.api.cors`](#serverapicors)).

The API listener is the one the operator keeps private. To reach the console
from another machine, use `server.api.tls_listen`, so the password never
crosses the network in clear.

## Standalone use

`osconsole` serves the console without a media server, for example on an
operator's laptop or one host that manages several servers.

Get it from a [release](https://github.com/ntt0601zcoder/open-streamer-console/releases):
`osconsole-<tag>-linux-amd64`, `-linux-arm64`, `-darwin-arm64` or
`-windows-amd64.exe`. Check it against `SHA256SUMS` from the same release.

Start it with a list of servers:

```sh
OPENSTREAMER_CONSOLE_SERVERS='edge-1=192.0.2.10:8081,edge-2=https://edge-2.example.net:8444' \
  ./osconsole
```

It logs `osconsole: listening` with its `addr` (`127.0.0.1:8090`) on stderr.
Open `http://127.0.0.1:8090/` and pick a server.

Each server you sign in to must list `http://127.0.0.1:8090` in its
`server.api.cors.origins`, then restart. `osconsole` has no proxy: the browser
calls each server itself.

```text
usage: osconsole [-listen addr] [-tls-cert file -tls-key file] [-hosts names]
       osconsole -version
```

| Flag             | Meaning                                                                                               |
| ---------------- | ----------------------------------------------------------------------------------------------------- |
| `-listen addr`   | The address to serve on. The default is `127.0.0.1:8090`.                                             |
| `-tls-cert file` | A PEM certificate to serve HTTPS with. Needs `-tls-key`.                                              |
| `-tls-key file`  | The PEM private key of `-tls-cert`.                                                                   |
| `-hosts names`   | Extra host names, split by `,`, that may read `/config.json`. IP literals and `localhost` always may. |
| `-version`       | Print `osconsole <version>` and exit.                                                                 |

It reads one environment variable, `OPENSTREAMER_CONSOLE_SERVERS`.

- **Exit codes.** 0 after a clean stop (SIGINT or SIGTERM), 1 when serving
  fails, 2 for a usage or configuration error, such as a bad server list.
- **Logs.** Once it is listening, JSON lines on stderr. An error before that
  is one plain-text line on stderr instead: a usage or configuration error
  (exit 2), or a `-listen` address it cannot listen on (exit 1). It names the
  flag (`osconsole: -tls-cert: …`) or, for the server list, the entry number
  and the rule (`console: servers: entry 2: …`), never a file path or a value
  from the list.
- **Cleartext warning.** A `-listen` that is not a loopback address, without
  `-tls-cert` and `-tls-key`, logs one warning at start: anyone on the network
  path can change the page and read passwords. Serve HTTPS beyond loopback:

  ```sh
  ./osconsole -listen 0.0.0.0:8443 -tls-cert console.crt -tls-key console.key \
    -hosts console.example.net
  ```

- **Local Network Access.** Chrome may ask once before a page on a public
  address reaches a server on a private address.

### `-hosts` and DNS rebinding

`osconsole` serves `/config.json`, which holds the server list, only when the
request's `Host` is an IP literal, `localhost`, or a name given in `-hosts`.
Any other host gets a 404. This stops a hostile page that rebinds its own DNS
name to the console's address from reading your list.

So if you open the console by a name, give that name:

```sh
./osconsole -hosts console.example.net,ops-laptop.lan
```

Without it, the login page says: "This console's server list isn't served for
the host name console.example.net. Start osconsole with -hosts
console.example.net, or open it by its IP address." You can still pick
**Other address…** and type one.

## The server list: `OPENSTREAMER_CONSOLE_SERVERS`

Only `osconsole` reads this variable. `openstreamer` reads no console
variable, and the embedded console has no list: it offers **This server** and
the addresses you type.

The value is entries split by `,`, each `name=address`:

```sh
# Two servers, one by IP over http, one by name over https.
OPENSTREAMER_CONSOLE_SERVERS='edge-1=192.0.2.10:8081,edge-2=https://edge-2.example.net:8444'

# An IPv6 server. Spaces around entries, names and addresses are trimmed.
OPENSTREAMER_CONSOLE_SERVERS='lab = http://[2001:db8::10]:8081, Studio B=192.0.2.30:8081'

# Empty or unset: no list. The login page offers Other address… only.
OPENSTREAMER_CONSOLE_SERVERS=
```

- **The name** is required: 1 to 40 letters, digits, spaces, `.`, `_` or `-`,
  unique ignoring case.
- **The address** is `[http://|https://]host:port`. The scheme defaults to
  `http`. The host is IPv4, IPv6 in brackets, or a DNS name, and is
  lower-cased. The port is 1 to 65535 and required. No path, query, user
  name or trailing `/`.
- **At most 32 entries.**

A bad list stops `osconsole` with exit 2 and names the entry and the rule
broken, never the value:

```text
console: servers: entry 2: the address is not [http:// or https://]host:port
```

An address typed on the login page follows the same rules. The cases both
sides pass are in `contract/servers-cases.json`.

## `server.api.cors`

A console on another origin, such as `osconsole` or the embedded console of
another server, may call a server's API only from an origin listed in that
server's `server.api.cors`. CORS is off by default. Like every `server` key, a
change takes a restart.

The full block, with each default:

```yaml
server:
  api:
    cors:
      origins: [http://127.0.0.1:8090] # empty or absent: CORS off
      methods: [GET, HEAD, PUT, DELETE, POST] # the default
      headers: [Authorization, If-Match, If-None-Match, Content-Type] # the default
      expose_headers: [ETag, Retry-After] # the default is [ETag]
      credentials: false # the default
      max_age_sec: 600 # the default; 0 to 86400
```

| Key              | Meaning                                                                                                                                                                                          |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `origins`        | The console origins allowed, each `scheme://host[:port]` exactly as the browser sends it: `http` or `https`, no path, no trailing `/`, no default port. At most 16. `*` alone allows any origin. |
| `methods`        | The methods a preflight allows. The default is every method the API has.                                                                                                                         |
| `headers`        | The request headers a preflight allows. `Authorization` and `X-Requested-By` are always added.                                                                                                   |
| `expose_headers` | The response headers the page may read.                                                                                                                                                          |
| `credentials`    | Whether the browser may send its own cookies or login. The console never does, so leave it `false`.                                                                                              |
| `max_age_sec`    | How long a browser caches a preflight.                                                                                                                                                           |

**Set `expose_headers: [ETag, Retry-After]`.** The default exposes `ETag`
only, and the console needs `ETag` to save with `If-Match`. Without
`Retry-After`:

- A throttled sign-in (429) says "Too many attempts. Try again in a few
  seconds." instead of the number of seconds the server asked for.
- When the server has too many event feeds open (503), the console can tell
  that case only from the response body, and retries after its own 5 s
  instead of the server's wait.

The console sends `Authorization` itself with `credentials: 'omit'`, and
resumes the event feed with the `last_id` query, not the `Last-Event-ID`
header. So the default `headers` are enough.

If a server does not list the console's origin, sign-in fails with "Can't
reach edge-1. If this console isn't served by that server, add
http://127.0.0.1:8090 to server.api.cors.origins on it (and keep Content-Type
and the methods the console uses in server.api.cors), then restart it."

## Signing in

1. Pick a server under **Server**: **This server** (embedded), a listed name
   (standalone), a recently typed address, or **Other address…** to type one.
2. Type your **User name** and **Password**, and press **Sign in**.

The console calls `GET <server>/api/v1/me` with Basic auth, no cookies and a
10 s timeout. `/me` says who you are, your role, the streams you may mint
for, the server's version and its media ports.

What a failure says:

| Case                                   | Message                                                                             |
| -------------------------------------- | ----------------------------------------------------------------------------------- |
| Wrong user name or password            | "That user name and password don't match."                                          |
| Throttled (429)                        | "Too many attempts. Try again in 3 s."                                              |
| No answer, a CORS refusal or a timeout | "Can't reach edge-1." plus the CORS help above for another origin                   |
| No `/api/v1/me`                        | "This server doesn't support this console. Use the console it serves at /console/." |

**Cleartext.** When the password would cross the network in clear (an
`http://` server whose host is not `127.0.0.0/8`, `::1` or `localhost`), the
login form and the slate say "Not encrypted: your password crosses the network
in clear."

**An https console and an http server.**

- A non-loopback `http://` server is refused before any request: "This
  console is served over HTTPS, so the browser won't connect to an http://
  server." Serve that server's API over HTTPS (`server.api.tls_listen`).
- A loopback `http://` server, such as `http://127.0.0.1:8081`, works in
  Chromium and Firefox. Safari blocks it as mixed content, loopback included.
  There the console says: "This page is served over HTTPS and the server over
  http://: Safari blocks that, so open the console over http or serve the
  server's API over https." In Chromium and Firefox the same failure is a
  server that is down, slow, or missing this origin, so the CORS help
  follows it.

**Sessions.**

- Your password lives in this tab's memory only. Reloading or closing the tab
  signs out.
- Each tab signs in on its own.
- **Sign out** and **Switch server** are in the slate's menu. Both drop the
  password and every cached answer. Switch server signs out first.
- If the server stops accepting your password (it was changed, or the user
  removed), the console signs out with "You were signed out: the server no
  longer accepts your password." After you sign in again it returns to the
  page you were on.
- The slate's menu shows the console's version and the server's.

## What the browser keeps

One `localStorage` key, `osc.prefs`, with conveniences only:

- the last server address and the last user name;
- up to 5 recently typed addresses (each removable from the picker);
- the theme (System, Light or Dark);
- the idle setting.

Never a password, a header value or a token. The console uses no
`sessionStorage`, no IndexedDB and no cookies. CI checks this
(`npm run check-forbidden`).

## Sign out after inactivity

It is **off by default**.

Turn it on in **Settings** (the slate's menu): **Sign out after inactivity**,
with Off, 15 min, 30 min, 60 min or 120 min. It applies at once and is kept in
this browser.

When it is on, that many minutes without pointer, key or wheel input sign out
**this tab only**. Other tabs keep their own sessions and timers. The login
page then says "You were signed out after 30 minutes without activity."

## Roles

The server's `users` give each user a role. The console reads it from `/me`
and shows only what that role can do. The server still decides every request:
a refused one shows "Your role (viewer) can't do this."

| Role     | In the console                                                                                                 |
| -------- | -------------------------------------------------------------------------------------------------------------- |
| `viewer` | Every page that reads. Write controls are not shown, and the role chip says "viewer: read-only".               |
| `editor` | Everything: edit and create streams, edit the config, kick sessions, upload assets and VOD files, mint tokens. |
| `token`  | The Tokens page only, which is its landing page. It mints play tokens and does nothing else.                   |

A user's `streams: [...]` list limits the streams it may mint for. It limits
minting only: an editor with a list still edits every stream.

## Pages

Routing is by hash, so a page's address looks like
`http://127.0.0.1:8090/#/streams/cam1`. A route your role cannot open sends you
to your landing page.

| Page       | Address                         | Roles          | What it does                                                                                                                                                                                                                                       |
| ---------- | ------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign in    | `#/login`                       | anyone         | Pick a server and sign in.                                                                                                                                                                                                                         |
| Rundown    | `#/`                            | viewer, editor | "Needs attention" first (no input, backoff, failing pushes, load errors, a stale or restart-required config, a certificate near expiry, failing webhooks), then one "On air" line of counts.                                                       |
| Streams    | `#/streams`                     | viewer, editor | Every configured and runtime stream with its state.                                                                                                                                                                                                |
| Stream     | `#/streams/<name>`              | viewer, editor | Tabs Overview (state, thumbnail, player, play URLs), Document (as written and as resolved), and for editors Edit and JSON. A DVR link when the stream records. Editors can also delete it, kick its publisher and make a runtime stream permanent. |
| New stream | `#/new-stream`                  | editor         | Create a stream.                                                                                                                                                                                                                                   |
| Sessions   | `#/sessions`                    | viewer, editor | Play and publish sessions, filtered by stream, output and direction. Editors can kick one.                                                                                                                                                         |
| DVR        | `#/dvr/<name>`                  | viewer, editor | A stream's recordings: a timeline, a table of ranges, and playback from any point. The stream's page links to it when the stream records.                                                                                                          |
| Tokens     | `#/tokens`                      | editor, token  | Mint a play or publish token for a stream.                                                                                                                                                                                                         |
| Assets     | `#/assets`                      | viewer, editor | The server's assets. Editors upload, replace and delete.                                                                                                                                                                                           |
| VOD        | `#/vod`, `#/vod/<mount>/<path>` | viewer, editor | Browse the VOD mounts. Editors upload and delete, and use a file as a stream's input.                                                                                                                                                              |
| Config     | `#/config`                      | editor         | Edit the whole config file as YAML, with a diff before saving, the users panel (add a user, change a password), and reload from disk.                                                                                                              |
| Events     | `#/events`                      | viewer, editor | The server's events, live.                                                                                                                                                                                                                         |
| Webhooks   | `#/webhooks`                    | viewer, editor | Each webhook target's state. Editors can send a test.                                                                                                                                                                                              |
| Metrics    | `#/metrics`                     | viewer, editor | The server's `/metrics`, the scrape URL and a Prometheus snippet.                                                                                                                                                                                  |

**Settings** is a dialog in the slate's menu, not a page.

How edits are saved:

- A stream save sends the stream's `ETag` in `If-Match`. If someone changed it
  since you opened it, you see both versions and choose "Overwrite with mine"
  or "Discard mine".
- A secret shows as `xxxxx`. **Replace** empties it for typing; **Keep** puts
  the mask back, and the server keeps the stored value.
- A unit inherited from a template is marked "inherited from {template}".
  Editing it makes the stream stop inheriting it, and the console asks first.
- Passwords set in the users panel are hashed in the browser (PBKDF2-SHA-256,
  600000 iterations). Only the hash goes into the config.

**Live updates.** The console follows `GET /api/v1/events` with one feed per
browser for each server and user. One tab reads it and shares it with the
others. A server holds at most 16 feeds, 4 per user. When it is full, the
slate says "Live updates paused: too many open feeds" and the console
retries.

## Playing streams

The Overview tab plays a stream in the page when its HLS or DASH output is on.

- **HLS** plays with hls.js, and **DASH** with dash.js, wherever the browser
  has `MediaSource`, or `ManagedMediaSource` (iOS Safari 17.1 and later).
- **Without either** (iOS Safari 16 to 17.0), the native player plays HLS
  only, and only a stream that needs no token. A protected stream shows its
  URLs with "This browser can only play this stream in an external player."
  DASH shows "This browser can't play DASH in the page: use HLS, or an
  external player."
- **A protected stream** (`outputs.play_auth: true`). An editor's player mints its own
  token: 900 s, for that stream, with the id `console`. When it expires the
  player stops with "Preview ended: its token expired. Play again." A viewer
  cannot mint, so the page says "This stream needs a play token. An editor or
  a token user can mint one."
- **Tokens page.** A minted token is shown once, with its play or publish
  URLs. Copy it then: closing the dialog forgets it.

## Play URLs behind a reverse proxy

The console builds play, publish and DVR URLs from two parts:

- **The host** of the server address you signed in to. For **This server**,
  the page's own host.
- **The ports** the server's listeners are bound to, from `/me`'s `endpoints`
  (`http`, `https`, `rtmp`, `rtmps`, `rtsp`, `rtsps`, `srt` and the apps).

That is right when players reach the media listeners on the same host as the
API. It is wrong when:

- **The API is behind a reverse proxy.** You sign in to
  `https://ops.example.net`, so the console shows
  `https://ops.example.net:8443/live/cam1/hls/index.m3u8`. Players actually
  reach `https://media.example.net/live/cam1/hls/index.m3u8`.
- **The media listener binds another interface than the API**, such as the
  API on `127.0.0.1:8081` and `server.http.listen` on a public address.

In those cases the URLs shown, and the in-page player, use the wrong host or
port. Fix the host and port by hand when you copy a URL. There is no setting
for a public media address yet.

On an https console, media is fetched from the HTTPS media listener
(`server.http.tls_listen`). Without one, a non-loopback `http://` URL is
blocked by the browser, and the player says "This server's media listener has
no HTTPS (server.http.tls_listen)."

## Security notes

[SECURITY.md](SECURITY.md) has the details. In short:

- **Passwords** live in the tab's memory only, and go to the server you picked
  and nowhere else. The console never logs.
- **Tokens** are shown once, in the mint dialog, and never go into the page
  URL, storage or a `<video src>`. Two limits remain: the browser's devtools
  print a failed request's URL, token included, and the in-page player's
  token is readable through Resource Timing by scripts on the console's
  origin. That token lasts 900 s and plays one stream.
- **`osconsole`** serves its server list only to an IP literal, `localhost`
  or a `-hosts` name (DNS rebinding), and warns when it serves cleartext
  beyond loopback.
- **CORS.** List exact origins. `*` lets a script on any web site you visit
  call the API from your browser and read its answers, a server on your
  private network included. Keep `credentials: false`.
- **Headers.** Both modes send the same Content-Security-Policy
  (`script-src 'self'`, `frame-ancestors 'none'`, and the rest),
  `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`,
  `X-Content-Type-Options: nosniff` and
  `Cross-Origin-Opener-Policy: same-origin`.

## Development

You need the exact Node in `.nvmrc` (Node 24), Go at `go.mod`'s version, and
Docker for the end-to-end suite.

```sh
nvm use                      # the Node in .nvmrc
npm ci --ignore-scripts      # installs run no package scripts
npm run ci                   # everything CI's verify job runs
```

The site is built only by `.nvmrc`'s Node major: `npm run build` refuses any
other (`scripts/node-role.mjs`). Without nvm, build in
`node:<.nvmrc>-bookworm`.

The npm scripts:

| Script                    | What it does                                                                                                                                                                                                                 |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`             | The Vite dev server. It has no `config.json`, so the login page says it couldn't read the server list: pick **Other address…** and type a server whose `cors.origins` lists the dev origin, such as `http://localhost:5173`. |
| `npm run build`           | Builds the site into `site/` (`tsc --noEmit`, then `vite build`).                                                                                                                                                            |
| `npm run typecheck`       | `tsc --noEmit`.                                                                                                                                                                                                              |
| `npm run lint`            | `biome ci .`                                                                                                                                                                                                                 |
| `npm run fmt`             | Formats with Biome.                                                                                                                                                                                                          |
| `npm test`                | Vitest with coverage (80 % of lines).                                                                                                                                                                                        |
| `npm run check-deps`      | Fails on a direct dependency not in `deps.allow`, or a version that is not exact.                                                                                                                                            |
| `npm run check-forbidden` | Fails on storage other than `osc.prefs`, cookies, `innerHTML`, `eval`, logging, and a second browser context in a spec.                                                                                                      |
| `npm run budget`          | Fails when the entry chunk is over 200 KiB gzip, or another chunk over 450 KiB.                                                                                                                                              |
| `npm run api:types`       | Regenerates `src/api/schema.ts` from `api/openapi.json`.                                                                                                                                                                     |
| `npm run api:check`       | `api:types`, then fails if `src/api/schema.ts` changed.                                                                                                                                                                      |
| `npm run e2e`             | `playwright test`, for a runner that has set up the env contract itself.                                                                                                                                                     |
| `npm run e2e:local`       | The end-to-end suite against a real server, all in Docker.                                                                                                                                                                   |
| `npm run pack:check`      | Tests `scripts/pack.sh`, then packs `site/` twice and fails unless both tarballs match. Needs GNU `tar`.                                                                                                                     |
| `npm run release:check`   | Tests the release scripts (`scripts/release/*.test.sh`) on throw-away git repositories. Needs `git`, `jq`, GNU `tar` and `sha256sum`.                                                                                        |
| `npm run ci`              | The same steps as CI's `verify` job, in the same order, `npm audit` included.                                                                                                                                                |

**API types.** `api/openapi.json` is the server's, and `api/SOURCE` names the
commit it came from. To update, copy the new file, set the commit in
`api/SOURCE`, and run `npm run api:types`.

**Go.** `osconsole` (`cmd/osconsole`) and `internal/serve` are stdlib only. They
embed `site/`, so build the site first:

```sh
npm run build
go build ./cmd/osconsole
go vet ./... && go test -race ./...
```

**Dependencies.** Every version is exact. `deps.allow` lists every direct
dependency, and a new one needs a reviewed line there.

### End-to-end tests

The suite and its harness are described in [e2e/README.md](e2e/README.md).
Run it against a checkout of the server repo:

```sh
OSV2_SERVER_DIR=../open-streamer npm run e2e:local
OSV2_SERVER_DIR=../open-streamer npm run e2e:local -- e2e/play.spec.ts --project main
```

It builds the site, `openstreamer`, `osconsole` and the harness in Docker,
starts a fresh server with test users, and runs Playwright in its pinned
image. No browser or Go is needed on the host.

**Each run needs a fresh server**, because the tests change its state.
`e2e:local` starts a new one every time. A runner of your own (the env
contract in `e2e/README.md`) must do the same.

### CI

`.github/workflows/ci.yml` runs on pull requests into `main` or `v2` and on
pushes to them:

- `verify`: the `npm run ci` steps, with the Node in `.nvmrc`. It uploads
  `site/`.
- `go`: `go vet`, `gofmt -l` and `go test -race` against that site.
- `e2e`: the suite in standalone mode, against the server repo's `rebuild`
  branch. The repository variable `OSV2_SERVER_REF` overrides that branch.

## Releasing

Versions are `vMAJOR.MINOR.PATCH`, the same scheme as the server. A release
candidate, when one is wanted, adds `-rc.N`.

1. Set the version, which also moves `package-lock.json`:

   ```sh
   npm version 2.0.1 --no-git-tag-version
   ```

2. Add its entry to `CHANGELOG.md`.
3. Run `npm run ci` and `OSV2_SERVER_DIR=../open-streamer npm run e2e:local`.
4. Commit, merge into `main` through a pull request, and wait for `verify`,
   `go` and `e2e` to pass on `main`.
5. Tag the merged commit on `main` as `v2.0.1` and push the tag.

`.github/workflows/release.yml` runs on `v*` tags:

- `check-tag` fails unless the tag is `vMAJOR.MINOR.PATCH` or
  `vMAJOR.MINOR.PATCH-rc.N`, matches `package.json`'s version, and names a
  commit on `main` (`git merge-base --is-ancestor`). A tag on a branch that
  was never merged publishes nothing.
- `ci` runs the CI jobs above on the tagged commit.
- `release` packs the site CI built into
  `open-streamer-console-<tag>-site.tar.gz` (reproducible: the same site gives
  the same bytes), builds `osconsole-<tag>-<os>-<arch>` for linux-amd64,
  linux-arm64, darwin-arm64 and windows-amd64, writes `SHA256SUMS`, and
  publishes a GitHub release. A `-rc.N` tag is a prerelease.

The server pins one release by the tarball's sha256. In the server repo:

```sh
go run ./cmd/osconsolesync -version v2.0.1 -sha256 <sha256 from SHA256SUMS>
```

## License

MIT. See [LICENSE](LICENSE). The fonts (Atkinson Hyperlegible Next and
JetBrains Mono) are under the SIL Open Font License, shipped beside them.
