# Security notes

What the console does to keep passwords, tokens and server lists safe, and
the limits it cannot remove. The server's own notes are in the SECURITY.md of
the [Open Streamer repo](https://github.com/ntt0601zcoder/open-streamer).

## The server list and DNS rebinding

`osconsole` serves its server list (`OPENSTREAMER_CONSOLE_SERVERS`) at
`/config.json`. The list names your servers and their addresses, so it is
served only when the request's `Host` header is:

- an IP literal, such as `127.0.0.1:8090` or `[::1]:8090`;
- `localhost`;
- or a name given in `-hosts`, compared ignoring case.

Any other host gets a 404.

Why: a hostile web page can point its own DNS name at your console's address
(DNS rebinding). The browser then treats the console as that page's origin,
and the page could read the list. That request carries the hostile name in
`Host`, so it gets the 404.

If you open the console by a name, start it with that name:

```sh
./osconsole -hosts console.example.net
```

Without it, the login page says the list isn't served for that host name, and
you can still type an address.

The rest of the console (the page and its files) is served to any host: it
holds nothing private.

## Tokens in the browser's devtools

This is about the preview token: the play token an editor's in-page player
mints for a protected stream. It travels in the `token=` query of the
player's requests. The console keeps it out of the page URL, storage, every
`<video src>` and every message it shows, and it never logs. (A token minted
on the Tokens page is shown once, in the mint dialog, and goes nowhere else.)

The browser itself is another matter. When a player request that carries the
preview token fails, the browser's developer tools print an error whose
source location is the full URL, token included. Page code cannot stop that.

So anyone who can open devtools on your screen while a protected stream plays
can read that token. The console's end-to-end suite checks every console
message's text and the page for a token, but not that source location.

## Tokens in Resource Timing

An editor's in-page player mints one play token for a protected stream when
the editor clicks Play preview, and reuses it for the visit.
That token is in the URLs of the playlist and segment requests. The browser's
Resource Timing API (`performance.getEntries()`) records every one of those
URLs, so any script running on the console's origin can read the token.

What limits this:

- The console's Content-Security-Policy allows only its own scripts
  (`script-src 'self'`): no inline script and no other origin.
- The token lasts 900 s and plays one stream only. It cannot publish and
  cannot reach the API.

Treat a browser extension that can read the console's pages as able to read
that token.
