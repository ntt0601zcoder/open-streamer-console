<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/logo/logo/logo-dark.svg">
  <img src="docs/logo/logo/logo-light.svg" alt="" width="284" height="64">
</picture>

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
- [With Open Streamer v2.0.1](#with-open-streamer-v201)
- [Look and feel](#look-and-feel)
- [Browsers](#browsers)
- [Playing streams](#playing-streams)
- [Play URLs behind a reverse proxy](#play-urls-behind-a-reverse-proxy)
- [Security notes](#security-notes)
- [Development](#development)
- [Releasing](#releasing)
- [License](#license)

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
server's `server.api.cors`. CORS is off by default. Like every `server.api`
key, a change takes a restart.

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

The console sends the password once, to `POST <server>/api/v1/login`, with no
cookies and a 10 s timeout, and drops it. The server (v2.0.2 or newer) answers
a login session: a token, which goes with every later call as
`Authorization: Bearer`, and what `GET /api/v1/me` says: who you are, your
role, the streams you may mint for, the server's version and its media ports.

A server without `/api/v1/login` (v2.0.0, v2.0.1) is asked `GET /api/v1/me`
with the password instead: see "An older server" below.

What a failure says:

| Case                                   | Message                                                                             |
| -------------------------------------- | ----------------------------------------------------------------------------------- |
| Wrong user name or password            | "That user name and password don't match."                                          |
| Throttled (429)                        | "Too many attempts. Try again in 3 s."                                              |
| No answer, a CORS refusal or a timeout | "Can't reach edge-1." plus the CORS help above for another origin                   |
| No `/api/v1/me`                        | "This server doesn't support this console. Use the console it serves at /console/." |

**Cleartext.** When the password would cross the network in clear (an
`http://` server whose host is not `127.0.0.0/8`, `::1` or `localhost`), the
login form and a notice under the top bar say "Not encrypted: your password
and your session cross the network in clear."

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

- You stay signed in after a reload, in a new tab and after a restart of the
  browser. The console first checks the kept session with `GET /api/v1/me`,
  then opens the address you asked for. When the server gives no answer, the
  session stays, and **Continue as alice** on the sign-in page tries again.
- **Sign out**, in the user menu at the top right, ends the session on the server
  and in every tab of this browser on that server. Other servers stay signed in.
- **Switch server**, beside it, leaves the session as it is. The sign-in page shows
  **Continue as alice** for each server you are still signed in to, and **Use
  another account** for a new sign-in.
- One browser has one session for each server address: signing in as another
  user there signs the other tabs out.
- The server ends a session after 12 hours without a use, 7 days after the
  sign-in, when it restarts, and when your password, role or stream list
  changes. An open page is a use. The console then says "You were signed out:
  the server no longer accepts your sign-in." After you sign in again it
  returns to the page you were on.
- **An older server** (v2.0.0, v2.0.1) has no login sessions. There the password
  stays in the tab's memory and is stored nowhere: each tab signs in on its
  own, and a reload, a closed tab or Switch server signs out.
- The top bar always shows the server you are signed in to and your user
  name. The user menu shows the console's version and the server's.

## What the browser keeps

In `localStorage`, two kinds of entry. `osc.prefs` holds conveniences only:

- the last server address and the last user name;
- up to 5 recently typed addresses. **Forget this address**, in the picker,
  removes one and signs out of its server;
- the theme (System, Light or Dark), set in Settings or with the light/dark
  switch in the top bar;
- the idle setting and the Autoplay previews setting;
- the Streams page's view (list or grid).

`osc.session:<server address>`, one for each server you are signed in to,
holds that login session: its token, the user's name, when it ends, and when
you were last active. It goes when you sign out, when the session ends, when
the server refuses it, and with the inactivity limit. Whoever can read this
browser's profile can use the token until then, so sign out on a shared
machine.

Never a password, a header value, or a play or publish token. The session's
token is never in a URL. The console uses no `sessionStorage`, no IndexedDB
and no cookies. A tab's history state holds the address of its server, so
that a reload stays on it. CI checks the storage in the source
(`npm run check-forbidden`) and in the browser after every end-to-end test,
players included.

## Sign out after inactivity

It is **off by default**.

Turn it on in **Settings** (Admin › Settings, or the user menu): **Sign out after inactivity**,
with Off, 15 min, 30 min, 60 min or 120 min. It applies at once and is kept in
this browser.

When it is on, that many minutes without pointer, key or wheel input in any
tab of a server sign out of it, in every tab. The time goes on over a reload
and with the browser closed: a browser opened after the limit starts signed
out. An upload in flight counts as input. The login page then says "You were
signed out after 30 minutes without activity." The time counts from the moment
you turn the limit on. With an older server (v2.0.0, v2.0.1) each tab counts
alone.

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

| Page          | Address                                  | Roles          | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------- | ---------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign in       | `#/login`                                | anyone         | Pick a server and sign in.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Dashboard     | `#/`                                     | viewer, editor | Four stat cards (streams running, viewers, ingest bitrate, transcoders) with sparklines, then "Needs attention" (no input, backoff, failing pushes, load errors, a stale or restart-required config, a certificate near expiry, failing webhooks, a playback policy that refuses plays because the server's GeoIP database is not available).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Streams       | `#/streams`                              | viewer, editor | Every configured and runtime stream with its state, as a list or (**Grid**, `?view=grid`) as cards; the header counts the running streams, those that need attention and all. Each row also shows the uptime, Exhausted or Degraded, the input dots, the last error with its part and time, restarts and rebuilds, each push's state and REC while it records.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Stream        | `#/streams/<name>`                       | viewer, editor | The player and a Now card (state, viewers with a sparkline, inputs, tracks) at the top. Then the stream's whole configuration in read-only cards, each unit marked as its own or inherited from its template, with the live state beside it. Then its sessions (its own player among them) and recent events. Then the documents as written and as resolved. Editors: Edit, Disable/Enable, Delete and Kick publisher; Make permanent on a runtime stream. The header and the Now card show Exhausted or Degraded and the last error with its part and time. Each configuration card has Edit for editors.                                                                                                                                                                                                                                                                                                                                                          |
| Stream editor | `#/streams/<name>/edit`                  | editor         | One page for the fields of a stream, in sections with a section nav: inputs (each with Advanced options: MPEG-TS program, PIDs, HTTP headers), tracks, outputs, play protection, push destinations, the ladder with quality presets (2160p to 360p), the audio, and the watermark (an image from Assets with a preview, or text with a font and a clock), recording (DVR), live segments (server v2.0.1) and thumbnail. Header values, the SRT passphrase and push stream keys are write-only: a stored one shows as xxxxx, with Replace. Each unit is marked as its own or inherited, with Reset to template. You edit freely; Save checks everything and shows each error on its field and in a summary. Save then shows a review (what changes, what should happen, and a diff of the stored document against yours, secrets hidden); Confirm save sends it. Advanced (JSON) edits the same draft as JSON. Opened from the stream page's Edit, or a card's Edit. |
| New stream    | `#/new-stream`                           | editor         | Create a stream on the same editor, with the same review.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Sessions      | `#/sessions`                             | viewer, editor | Play and publish sessions, filtered by stream, output and direction, with counts by direction and output above them. Editors can kick one.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| DVR list      | `#/dvr`                                  | viewer, editor | The streams that record, each linking to its DVR page.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| DVR           | `#/dvr/<name>`                           | viewer, editor | A stream's recordings: a timeline, a table of ranges, and playback from any point. The stream's page links to it when the stream records.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Tokens        | `#/tokens`                               | editor, token  | Mint a play or publish token for a stream.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Policies      | `#/policies`, `#/policies/<code>`        | viewer, editor | The playback policies (server v2.0.1): each with its token rule, its rules and who names it. A policy's page counts its refusals by reason. Editors create, edit and delete.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Policy editor | `#/new-policy`, `#/policies/<code>/edit` | editor         | Create a policy, or edit one, with the same Save, review and diff as a stream's.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Assets        | `#/assets`                               | viewer, editor | The server's assets, each image with a preview and each name with Copy. Editors upload (a chosen image is previewed first), replace and delete.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| VOD           | `#/vod`, `#/vod/<mount>/<path>`          | viewer, editor | Browse the VOD mounts: a folder path to click back up, and a Parent folder row. Editors upload and delete, and use a file as a stream's input.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Config        | `#/config`                               | editor         | Edit the whole config file as YAML, freely: Save opens a review with what changes and a diff, and nothing is sent until **Apply**. Also the users panel (add a user, change a password), the templates with the streams that use each, **Open a file…**, and reload from disk.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Events        | `#/events`                               | viewer, editor | The server's events, live.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Webhooks      | `#/webhooks`                             | viewer, editor | Each webhook target's state. Editors can send a test.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Metrics       | `#/metrics`                              | viewer, editor | The server's `/metrics`, the scrape URL and a Prometheus snippet.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

**The dashboard** reads `/status` live, and `/metrics` on opening and then
every 30 s while its tab is visible (never while hidden), for its Transcoders
and Ingest bitrate cards. Transcoders counts the streams with a ladder (a
thumbnail-only stream is not one) and, of those, the ones whose transcoder
runs. With server v2.0.1 Ingest bitrate adds up the active inputs' rates from
`/status`; with an older one it comes from `/metrics`, and reads `Not reported`
until the server exports `openstreamer_stream_input_bytes_total`. The
sparklines keep the last 30 reads, in the page only.

**Streams** is a list by default; **View: Grid** shows the same filtered
streams as cards, and the choice is kept in the address (`?view=grid` or
`?view=list`) and in this browser. A card has the stream's thumbnail (read
only while the card is on screen, again every minute; a stream that has no
thumbnail less often, up to every 10 minutes), its name, state with
Exhausted or Degraded, last error, protocol, REC and track chips, and **Open**
(and **Edit** for an editor), and its viewers. The grid has one column on a phone and gains
columns as the window widens, so cards never stretch on a wide screen. While
the first reads run, both views show placeholder rows or cards. The header
counts the running streams, those that need attention (Exhausted, Degraded,
backoff or no input) and all of them. REC comes from `/metrics`
(`openstreamer_dvr_recording`), read every minute while the tab is visible.

**Settings** is a dialog, opened from Admin or from the user menu at the top
right. It holds the theme, the idle sign-out and **Autoplay previews** (on by
default: an open stream's page starts its preview muted, and so does a card
of the Streams grid while you point at or focus it; a stream that needs a
token never starts on its own; each preview is a viewer session, see
[Playing streams](#playing-streams)). The theme follows the
system until you pick one there or with the light/dark switch in the top bar;
Settings' **System** follows the system again.

The navigation groups the pages: Dashboard, Streams, **Live** (Sessions,
Events, Metrics), **Library** (VOD, DVR, Assets) and **Admin** (Config, Users,
Tokens, Policies, Webhooks, Settings). Admin › Users opens the config editor's
Users panel. Below 768 px the navigation folds behind the **Navigation** button.

How edits are saved:

- A stream save sends the stream's `ETag` in `If-Match`. If someone changed it
  since you opened it, you see both versions and choose "Overwrite with mine"
  or "Discard mine".
- A secret shows as `xxxxx`. **Replace** empties it for typing; **Keep** puts
  the mask back, and the server keeps the stored value.
- **The stream editor and the config editor work like a text editor.** You
  edit a local draft freely, and nothing is checked while you type. The first
  press of **Save** checks the whole draft and shows every error on its field
  and in a summary; with none, it shows a review (what changes, what should
  happen, and a diff, secrets hidden). Only the second press (**Confirm
  save**, or **Apply** in the config) sends anything.
- A unit inherited from a template is marked "inherited from {template}".
  Editing it makes the stream stop inheriting it, and the review says so
  before anything is sent.
- **A server newer than the console** may keep settings in a stream that the
  form has no field for. The form names them at its top, leaves them as they
  are and sends them back with a save, each with the input, push, rendition or
  unit it belongs to. Turning on **Copy** for a rendition or the audio, or
  turning the watermark **Off**, clears that block, these settings with it.
  One that comes from the template stays there; one that is inside a unit is
  copied into the stream when that unit is edited. **Advanced (JSON)** shows
  and changes the stream's own, and the review says which of them a save
  changes or removes. The checks at Save pass over them: the server judges
  them. A playback policy keeps such settings too: its page and its form name
  them, and **Config** shows and changes them.
- Passwords set in the users panel are hashed in the browser (PBKDF2-SHA-256,
  600000 iterations). Only the hash goes into the config.

**Live updates.** The console follows `GET /api/v1/events` with one feed per
browser for each server and user. One tab reads it and shares it with the
others. A server holds at most 16 feeds, 4 per user. When it is full, a
notice under the top bar says "Live updates paused: too many open feeds" and the console
retries.

**A page that fails to load**, such as one opened after the console was
upgraded under an open tab, says so and offers **Reload**. You come back to the
same address, still signed in (with a server older than v2.0.2, after signing
in again).

## With Open Streamer v2.0.1

A v2.0.1 server gives the console more to show and to do. With a v2.0.0 server
these parts stay hidden.

What an editor can do:

- **Playback policies** (Admin › Policies): who may play, by address, country,
  player, page domain and token. A stream or a template names one; the player
  says which policy refused a play, and why when the policy's counts tell.
- **Renditions.** H.264, H.265 or AV1 with their encoders, presets, profiles
  and levels, the width and the fit, and the frame rate. The deinterlacer and
  the key frame interval are the whole ladder's.
- **A stream's other settings.** The length of the live HLS and DASH segments
  and how many a playlist lists, with the seconds that makes. The renditions a
  recording keeps. The audio's gain and the watermark's margins.
- **Titles, descriptions and tags**, for people: the name stays the identifier,
  in every address and question, no template gives them, and an edit touches
  nothing that runs. The list, the grid and the stream page show a stream's
  title with its name beside it. The search finds the name, the title, the tags
  and the template, with or without accents. **Tags** filters the list to the
  streams with every ticked tag and keeps them in the address (`?tag=a&tag=b`);
  a tag on the stream page opens the list filtered by it.
- **Push destinations** take a name and a switch. The URLs of two may look the
  same, since only the start of a stream key is shown: a name then keeps each
  key with its destination. The stream page's Now card lists them with their
  state. An editor switches one off there, and on again, after a question; its
  URL and key stay in the config, and no viewer and no other destination is
  touched. When they come from a template, the question says that the stream
  then writes its own outputs.
- **The input switch.** An editor puts a stream on another input by hand
  (**Switch input**, on the stream page, and in the list from 1200 px wide),
  and back to automatic. The page says why when an input does not take over in
  time.
- **Restart.** An editor ends a stream's run and starts it again with the same
  configuration, after a question that says what viewers notice.

What the pages show:

- **Live stats.** Each input's state, rate, packet loss and recent errors, the
  tracks, and each rendition's size, frame rate, bitrate and speed: on the
  stream page, and in short in the list, the grid and the dashboard.
- **Failed inputs.** The server does not retry a failed input while another
  plays by hand or above it, and calls it idle. The console shows it as failed,
  with the reason, until it sees it deliver again. A console opened after the
  input recovered cannot know that it did: it shows it as failed until it is in
  use or on standby, or until the stream starts a new run.
- **Codec-aware playback.** The player offers only what this browser decodes,
  and names the codec when nothing plays.
- **Countries.** With `sessions.geoip_db` set, Sessions and Events name the
  country of each viewer's address. The filter works on the sessions listed,
  the first 1000.

The Config page shows the document as the server sends it, to editors only:
secrets, and with v2.0.1 users' password hashes too, as `xxxxx`, but the server's
directory settings as they are. A v2.0.0 server sends the password hashes as they
are. Show the page only to people who may see those.

## Look and feel

The console is a Tabler dashboard. It uses Tabler's prebuilt CSS only: no
Tabler or Bootstrap JS, and its icons are Tabler Icons copied into the source.

- **The mark.** The Open Streamer mark, animated, beside the name in the top
  bar and on the sign-in page. It follows the theme on screen, and stands still
  when the system asks for reduced motion. The tab's icon is the still mark.
- **The top bar.** The brand, then at the right the server you are signed in
  to (its name or address, with a 4 px stripe for how you picked it: blue for
  **This server**, ink for a listed server, amber for a typed address), the
  light/dark switch, and the user menu (the user, the role, the console's and
  the server's versions, the media listeners, Settings, Switch server, Sign
  out). The server and the user show at every width.
- **The navigation**, on a second row: Dashboard, Streams, **Live**
  (Sessions, Events, Metrics), **Library** (VOD, DVR, Assets) and **Admin**
  (Config, Users, Tokens, Policies, Webhooks, Settings). Below 768 px it folds
  behind the **Navigation** button.
- **Pages** open with a header (a pretitle, the title and the page's
  actions). Content sits in cards, and tables are compact card tables. The
  dashboard opens with four stat cards with sparklines drawn in plain SVG.
- **Full width, on a phone, a tablet and a desktop.** The console fills the
  window at any width, from 375 px to 2560 px, and the page never scrolls
  sideways: a table wider than its card scrolls inside the card (or leaves
  out its least useful columns), grids gain columns on very wide screens,
  dialogs fit a phone, every target is at least 24 px (a link within a
  sentence is as tall as its line), and a phone's primary buttons are 44 px
  tall. `e2e/responsive.spec.ts` checks every page at 375, 768, 1024, 1200,
  1440, 1920 and 2560 px.
- **Themes.** Light and dark. The theme follows the system
  (`prefers-color-scheme`) until the switch or Settings pins one.
- **Status lamps.** Every state is a shape, a colour and a word, never
  colour alone, in AA colours in both themes.
- **Type.** Atkinson Hyperlegible Next for the interface and JetBrains Mono
  for names, URLs and other machine literals, both served by the console
  itself.
- **Motion.** Tabler's transitions, removed when the system asks for reduced
  motion. Lamps never blink.

## Browsers

The console needs Chrome or Edge 119, Firefox 128, or Safari (macOS or iOS)
16.4 or later: its stylesheet uses `color-mix()`, relative colours and
`:has()`.

## Playing streams

A stream's page opens with its player, in a 16:9 frame, and a Now card beside
it (below it on a narrow screen).

- **An open stream plays at once**, muted, with an **Unmute** button. If the
  browser still refuses to start it, a **Play** button covers the picture.
  Turn **Autoplay previews** off in Settings and every open stream waits for
  that button instead.
- **Protocol** chooses what plays, and lists only what the stream serves:
  - **HLS (fMP4)** (the default, `cmaf/master.m3u8`), **HLS (TS)** and
    **DASH** play in the page with hls.js and dash.js;
  - **HTTP-TS** (`/live/<name>/stream.ts`) plays in the page with mpegts.js;
  - **RTMP**, **RTMPS**, **RTSP**, **RTSPS** and **SRT** can't play in a
    browser. Their tab shows the URL, with **Copy** for an open stream, and how
    to open it: `ffplay "<url>"`, or VLC's Media → Open Network Stream. A
    stream with an SRT passphrase says to add it; the console never shows it.
- **The live bar** has play/pause, mute, a **Live** badge and full screen,
  and nothing to seek with. A player keeps itself about three segments behind
  the live edge (6 s with segments of 2 s, 30 s with 10 s). **Go live** shows
  when the picture has fallen more than one segment further than that, and at
  least 10 s behind, and takes it back to where the player keeps itself.
  While hls.js picks the quality of a master playlist by itself, the bar says
  which (`Auto · 720p`).
- **Connecting and reconnecting.** The player says **Connecting…** until the
  picture plays. When the stream is lost (a network error, a missing
  playlist) it says **Reconnecting…** with the reason, and tries again after
  3 s, 5 s, then every 10 s for a minute, only while the tab is visible;
  **Retry** tries at once. After that minute, or at once when the server
  refuses the stream (HTTP 401 or 403, on HLS, DASH and HTTP-TS alike), it
  says **Couldn't play**, with **Retry**; the **Live** badge is hidden while
  it reconnects or has given up. A stalled picture is left to the player
  libraries, which nudge it on by themselves. A stream that comes up while its
  page is open (its state turns running) starts playing again without a click.
  None of this mints a token.
- **DVR**, beside the live protocols when the stream records (its
  `dvr.retention_hours` is above 0), plays the last 6 h of the recording in
  the same player over `/dvr/<name>/index.m3u8`. It needs HLS on and an HTTP
  media listener; otherwise the tab says why. Its bar is a timeline of the
  recorded ranges, with the gaps hatched and a playhead: click or drag to
  seek, or use the keys (arrows 10 s, Page Up/Down 60 s, Home and End), and
  read the wall-clock time beside it; a mouse over the bar shows the time
  under it. It starts 5 minutes before the end. While the stream records, a
  seek never lands in the recording's first seconds, which retention is about
  to prune: 10 s and a segment (12 s with segments of 2 s).
  At the end of what it was asked for it goes on when more is recorded, and
  otherwise says it caught up, with **Go live**. The live tabs keep their
  **Live** badge and no seek bar. For anything older than 6 h, **Open the
  DVR page**. A protected stream's DVR tab uses the same preview token:
  seeking never mints another.
- **A hidden tab.** The player starts only while the page is visible. After
  60 s hidden it stops, so a forgotten tab holds no media session, and it
  starts again when you come back.
- **Below the player**, the URL playing now, and **All play URLs**, folded.
- **In the Streams grid**, an open stream that is running plays live, muted
  and without controls, in its card while you point at it (after a quarter of
  a second) or while keyboard focus rests in the card (0.6 s on one element,
  so tabbing across the grid plays nothing), one card at a time; it stops when
  the pointer or focus leaves, the card scrolls out of view or the tab is
  hidden, and plays again when you come back with the pointer still on it.
  It tries HTTP-TS first (it starts at the live edge), then HLS (fMP4), HLS
  (TS) and DASH. **A preview is a viewer session** like any other: it shows
  in Sessions and in the viewer counts. An HTTP-TS session ends when the
  preview stops; an HLS or DASH one (a stream with no HTTP-TS) stays until
  the server's `sessions.idle_timeout_sec` (30 s by default) has passed.
  With **Autoplay previews** off, with reduced motion asked for, or on a
  touch screen (which has no hover), nothing plays on its own: the card's
  **Preview** button plays and stops it. A touch
  screen gets the button rather than a tap on the card, so a tap on the name
  still opens the stream. A protected stream never plays in the grid and the
  grid never mints a token: its card says **Needs a token**.
- **Engines.** hls.js, dash.js and mpegts.js play wherever the browser has
  `MediaSource`, or `ManagedMediaSource` (iOS Safari 17.1 and later).
  **Without either** (iOS Safari 16.4 to 17.0), the native player plays HLS
  only, and only a stream that needs no token; DASH and HTTP-TS get no tab. A
  protected stream says "This browser can only play this stream in an
  external player." An open DASH-only stream says "This browser can't play
  DASH in the page: use HLS, or an external player."
- **A protected stream** (`outputs.play_auth: true`) never mints on its own.
  An editor sees its thumbnail (when it makes one) and **Play preview (mints a
  15-min token)**. That click mints one token, 900 s, for that stream, with
  the id `console`; the player holds it, shows it nowhere, and reuses it for
  every protocol you switch to in the same visit. When it expires the player
  stops with "Preview ended: its token expired. Play again.", and
  **Play again** mints a new one. A viewer cannot mint, so the page says "This
  stream needs a play token. An editor or a token user can mint one." The
  URLs show `token=xxxxx` where the token goes, and an editor can **Mint a
  play token** to share.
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

- **Passwords** go once to the server you picked and nowhere else, and are never
  stored. With a server older than v2.0.2 the password stays in the tab's
  memory. The console never logs.
- **A login session's token** is kept in `localStorage`, for the API of its
  server alone. Any script on the console's origin could read it, which the
  Content-Security-Policy below is there to stop.
- **Play and publish tokens** are shown once, in the mint dialog, and never go into the page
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
| `npm run check-forbidden` | Fails on storage other than `osc.prefs` and the login sessions, cookies, `innerHTML`, `eval`, logging, a second browser context in a spec, and any import of Tabler's JS, Bootstrap or Popper.                               |
| `npm run budget`          | Fails when the entry chunk is over 200 KiB gzip, another chunk over 450 KiB, or the entry's CSS over 110 KiB.                                                                                                                |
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

`.github/workflows/ci.yml` runs on pull requests into `main` or `v2`, on
pushes to them, and in every run of `release.yml`, which calls it:

- `verify`: the `npm run ci` steps, with the Node in `.nvmrc`, the release
  scripts' tests (`npm run release:check`) included. It uploads `site/`.
- `go`: `go vet`, `gofmt -l` and `go test -race` against that site, then the
  release build (`scripts/release/build.sh`), which publishes nothing. A
  version bump without its `CHANGELOG.md` section fails here.
- `e2e`: the suite in standalone mode, against the server repo's `main`
  branch. The repository variable `OSV2_SERVER_REF` overrides that branch.
- `transcoder` and `e2e-ladder`: the server's transcoder, built from the same
  branch, and the ladder and codec tests with it, on CPU encoders. A skipped
  test fails the job.
- `e2e-older-server`: the `main` project against server v2.0.0, which the
  console must still work with, and where no password and no token is stored.

A pull request into `release` runs `release-gate` alone
(`.github/workflows/release-gate.yml`), never `ci.yml`.

## Releasing

Versions are `vMAJOR.MINOR.PATCH`, and share `MAJOR.MINOR` with the server.
There are no release candidates (no `-rc.N`): a bad candidate that was never
promoted is built again under its own number, and the fix of a promoted
version is the next PATCH.

1. In a pull request into `main`, set the version, which also moves
   `package-lock.json`:

   ```sh
   npm version X.Y.Z --no-git-tag-version
   ```

   In `CHANGELOG.md`, rename `## Unreleased` to `## vX.Y.Z (YYYY-MM-DD)`
   with today's date, and add an empty `## Unreleased` above it. Run
   `npm run ci` and `OSV2_SERVER_DIR=../open-streamer npm run e2e:local`,
   then merge the pull request when `verify`, `go` and `e2e` pass.
2. Open a pull request from `main` into `release`, titled `Release vX.Y.Z`.
   Its check `release-gate` must be green; until it is, `release` refuses
   the merge. Never click "Update branch" on it: that merges `release` into
   `main`.
3. Merge it with "Create a merge commit", the only method `release` allows,
   and keep the Merge button's message. Work on `main` can go on meanwhile:
   the release is cut from the merge commit, whatever is merged into `main`
   during the run.
4. About ten minutes later the Releases page shows `vX.Y.Z` as a pre-release
   with six files: `open-streamer-console-vX.Y.Z-site.tar.gz`, `osconsole`
   for linux-amd64, linux-arm64, darwin-arm64 and windows-amd64, and
   `SHA256SUMS`. Its notes are the changelog section and the server's pin
   command. It is public from that moment, but "Latest" has not moved. The
   tag is on the merge commit on `release`, not on `main`.
5. To release it: Edit, clear "Set as a pre-release", tick "Set as the
   latest release", Update. Nothing is rebuilt: the tag, the files and their
   sha256 stay the same. When the server releases with it, promote the
   console first. Immutable releases stay off (Settings, Releases): while
   they are on, the number of a deleted candidate can never be used again.
   They were on for v2.0.1 and v2.0.2, whose files are final.
6. The server pins it, before or after promotion, in a pull request into its
   `main`: `make console-sync VERSION=vX.Y.Z SHA256=<sha256>`, where
   `<sha256>` is the tarball's line in `SHA256SUMS`. The release notes end
   with this command filled in.

**Never push a `v*` tag by hand.** The release run makes the tag. A tag
pushed by hand onto an older commit of `main` starts the tag-triggered
workflow that commit still carries, which publishes that commit as a full
release and as Latest, with none of these checks. Nothing on GitHub refuses
such a tag. Before any `git push --tags`, check `git tag -l 'v*'` against
`git ls-remote --tags origin`.

**`GitHub refused the release`.** When `publish` ends with
`release: GitHub refused the release (HTTP nnn): nothing is published` and
nnn is 403 or 404, GitHub refused the release run's own token. It does that
only for a commit that no branch reaches, and every merge commit of
`release` is on `release`, so it is not expected here. Nothing was
published, no tag was made, and the number is free. Use "Re-run failed
jobs" once; if it is refused again, stop and report it with the run's link.
Another status, or none, is a failure while creating: see "The upload fails
half way" below. Look at the Releases page before re-running: if `vX.Y.Z`
is there as a pre-release, `gh` failed after GitHub published it and the
message is wrong. "Re-run failed jobs" then ends green with
`vX.Y.Z is already public: nothing to do`, unless a newer merge has moved
`release` on: then the re-run stops at `release has moved on`, and the
Releases page is what counts.

**A run that fails with `tagged at this commit but has no release`.** The
whole line is
`release: vX.Y.Z is tagged at this commit but has no release: it was withdrawn or tagged by hand; release the next PATCH`.
The commit carries the version's tag but no public release: a withdrawn
candidate, or a tag pushed by hand onto the head of `release`. Nothing is
published, and while the tag stays no re-run publishes it: a withdrawn
candidate is never published again. Bump the version on `main` and release
the next PATCH.

### When something goes wrong

Every refusal is a line `release: …` in the failed job's log.

| Situation                                                                                                  | What happens, and what to do                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `release-gate` is red on the pull request                                                                  | Nothing is on `release`. Its line says why, for example `the pull request's source is not this repository's main`, `vX.Y.Z is already tagged: bump the version on main`, `vX.Y.Z is not above vA.B.C, the highest version tagged` or `CHANGELOG.md has no section "## vX.Y.Z (YYYY-MM-DD)"`. Fix it on `main`; the pull request updates itself.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `ci` fails on a flake                                                                                      | "Re-run failed jobs": the same commit. No tag exists yet.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `ci` fails on a real defect                                                                                | Fix it on `main`, open a new pull request from `main` into `release`, and merge it. The number is used again: nothing was published.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| The upload fails half way                                                                                  | `publish` ends with `GitHub refused the release`, with a status other than 403 or 404, or none. A draft is left, and no tag. "Re-run failed jobs": `publish` deletes the draft and creates the release again. If it ends with `a draft of vX.Y.Z could not be deleted: nothing is published`, re-run it again.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| A re-run after the release is public                                                                       | "Re-run all jobs": `plan` answers `vX.Y.Z is already tagged at this commit: nothing to do`, `ci` and `build` are skipped, and `publish` finds the public release, prints `vX.Y.Z is already public: nothing to do` and writes nothing. A re-run of `publish` alone does the same.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `main` moves on during the run, whatever it changes                                                        | Nothing: the release is cut from the merge commit on `release`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `publish` ends with `GitHub refused the release (HTTP nnn): nothing is published`                          | See "`GitHub refused the release`" above.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Two merges close together                                                                                  | The second run waits for the first. The first stops at `publish` with `release has moved on from this commit: nothing is published`; the second publishes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| A wrong branch, a squash or a direct commit lands on `release`                                             | `plan` refuses, with `the head of release is not a merge commit of main: merge the pull request with "Create a merge commit"`, `the merged branch is not main` or `release holds content that main does not`; nothing is tagged. Every later merge fails too (`release holds content that main does not`) until `release` is reset: disable the ruleset "release branch", force-push `release` back to the last tagged merge commit (before the first release through this flow, `18a73ec`, where the branch was created), and enable the ruleset again. A reset to a tagged commit starts a run that ends green with `nothing to do`; a reset to `18a73ec` starts none.                                                                                                                                                                                                                              |
| A `v*` tag was pushed by hand                                                                              | **Onto an older commit of `main`** (any commit before the merge that brought this release flow): that commit's own tag-triggered workflow publishes it as a full release and as Latest, with none of these checks. Cancel that run at once; if it published, delete the release and release the next PATCH. **Onto the head of `release`:** `plan` answers `nothing to do`, and `publish` fails with `tagged at this commit but has no release`. **Anywhere else:** `plan` refuses that number for ever (`vX.Y.Z is already tagged: bump the version on main`). In the last two cases, delete the stray tag on GitHub (disable the ruleset "release tags" for that one deletion, then enable it again) and use "Re-run all jobs", or bump past the number. A run that was going while the tag was deleted fails with `vX.Y.Z was tagged when the run began and is not now: re-run all jobs`: do that. |
| A file is missing after publication                                                                        | It cannot happen silently: `build` and `publish` both compare the files with the expected list first. If it happens, build the candidate again.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| A candidate is bad                                                                                         | Before its promotion, build it again under the same number: merge the fix into `main` with the version unchanged, delete the release (`gh release delete vX.Y.Z --yes`), delete the tag (disable the ruleset "release tags" for that one deletion, then enable it again at once), and merge a new pull request from `main` into `release`. The files get other checksums, so pin the server again. Never pass `--cleanup-tag`: the ruleset refuses the tag's deletion, so the call deletes the release and then fails. After its promotion, or for a release that GitHub calls immutable, release the next PATCH.                                                                                                                                                                                                                                                                                     |
| "Latest" did not move on promotion                                                                         | Edit the release and tick "Set as the latest release".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| An old release run is re-run while a newer run waits                                                       | The re-run takes the waiting place and the newer run is cancelled. Do not re-run an old release run while another is queued. If it happened: when no release run is going, use "Re-run all jobs" on the cancelled run.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| The merge commit's message holds `[skip ci]`, `[ci skip]`, `[no ci]`, `[skip actions]` or `[actions skip]` | GitHub starts no Release run: nothing is published, and there is no run to re-run. Keep the Merge button's message. The cure is the next merge into `release`: a new commit on `main`, then a new release pull request. The same markers in the last commit message on `main` stop `release-gate` from running, and a required check that never reports blocks the merge: keep ordinary commit messages on `main` too; the cure is a new commit on `main`.                                                                                                                                                                                                                                                                                                                                                                                                                                            |

Do not draft a release by hand in the Releases page for a version you will
release: the release run deletes every draft of its tag just before it
publishes, and a draft published by hand in that second can be deleted with
it. Edit the notes after publication instead.

### What the workflow does

`.github/workflows/release.yml` runs on every push to `release`. Runs go one
at a time: a running release is never cancelled, a later run waits, and a
still newer one takes the waiting one's place.

- `plan` runs `scripts/release/plan.sh` on the merge commit, and refuses in
  seconds a release that must not be cut. When the commit already carries
  the version's tag, it answers `nothing to do`, and `ci` and `build` are
  skipped.
- `ci` runs `ci.yml` (`verify`, `go`, `transcoder` and every `e2e` job) on the merge commit.
- `build` makes the six files and the notes with a read-only token, from the
  site `verify` built (`scripts/release/build.sh`).
- `publish`, the one job that may write, checks again what can have changed
  since `plan`, then creates the tag and the pre-release with one
  `gh release create` (`scripts/release/publish.sh`). When `plan` answered
  `nothing to do`, it only checks that the tag has a public release, and
  fails when it has none.

Actions → Release → Run workflow is a rehearsal: it publishes nothing.
`plan` checks the version and its changelog section, `ci` and `build` run
as in a release, and `rehearse` says, with a read-only token, what a real
run would do.

## License

MIT. See [LICENSE](LICENSE). The fonts (Atkinson Hyperlegible Next and
JetBrains Mono) are under the SIL Open Font License, shipped beside them.
Tabler's CSS (MIT), Tabler Icons (MIT) and mpegts.js (Apache-2.0) ship with
their licences under `licenses/`, mpegts.js with the notices of the code its
bundle includes. `licenses/THIRD-PARTY-NOTICES.txt`, which the build writes,
holds the licence of every npm package in the site; the build fails when one
has none (`src/assets/notices/` holds the texts a package does not ship).
