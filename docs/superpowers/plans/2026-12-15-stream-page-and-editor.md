# Plan amendment: the stream page shows the whole configuration and its health; one stream editor page

For `docs/superpowers/plans/2026-12-14-tabler-ui.md` (worktree `/home/ntt/Desktop/workplace/osv2-console-tabler`, branch `feat/tabler-ui`). Written 2026-12-14, while Task 5 is in progress and Tasks 6–13 have not started. Revised after review rounds 1 to 6, and after the user's three requests of 2026-12-15 (stream health on the list and the page; the editor works like a text editor; a two-step Save as in v1). The six Resolutions lists are at the end.

The user's requirements:

- **2026-12-14.** The stream page shows the stream's whole configuration as UI, the live state, and the quick actions each role may take. Editing happens on one settings/editor page, reached by an **Edit** button.
- **2026-12-15, health.** The stream page and the streams list show, from the v2.0.0 `Status`:
  - the state lamp with its word;
  - the last error with its time and the part it came from, redacted;
  - restarts and rebuilds, and since/uptime;
  - the active input and the input switches;
  - each push's state.

  Two derived labels are added, **Exhausted** and **Degraded**.
- **2026-12-15, the editing model.** "It is simply a text editor; verify when Save is pressed." Every control edits a local draft freely, and nothing is checked while typing. Save checks the whole draft and shows every error on its control and in a summary.
- **2026-12-15, two-step Save, as in v1.** The first press of Save shows a diff and what will happen; the second press calls the API.

How to apply it:

- **Part 1** is appended to Task 8, after its Step 8, under the heading below. It also inserts **Task 8a** (stream health on the list and the page) after Task 8.
- **Part 2** inserts three tasks, **8b, 8c and 8d**, between Task 8a and Task 9.
  - The editor is split in three because one task would take about 5.25 days of agent work: 8b about 2.5 days, 8c 1.25 and 8d 1.5.
  - 8b is the page, the draft, the two-step Save and Advanced (JSON), plus the plain sections.
  - 8c adds the sections that hold secrets or live inside a list row: Play protection, each input's advanced options and headers, and Push destinations. It also adds Recording (DVR) and Thumbnail.
  - 8d adds Transcoder and Watermark.
- Part 1's last section lists the small edits to the File map, Task 10, Task 11, Task 13, H3 and the Self-review. Task 10 takes over the stream page's Sessions and Recent events cards.
- The six Resolutions lists go after the plan's `## Resolutions (review round 3, 2026-12-14)`. Their headings are `## Resolutions (stream editor amendment, review round N, <date>)`, for N from 1 to 6.

---

## Part 1. Text appended to Task 8

**Amendment 2026-12-14 (supersedes conflicting lines above)**

The user decided on 2026-12-14 that:

- the stream page shows every configured field of the stream as read-only UI, with the live state and each role's quick actions;
- editing moves to one editor page, reached by **Edit**.

Where this amendment and the lines above disagree, this amendment wins. Task 8a (inserted after this task) then adds stream health to the list and to this page.

**The list.** `rows.ts`, `RowThumb` and `StreamTable` are as the lines above say. Task 8a then adds the health parts (the inventory's items 2, 3 and the push chip):

- the last error, with its part and time;
- uptime, and restarts and rebuilds;
- the input dots;
- the push states;
- the Exhausted and Degraded labels.

The list's other ADOPT items stay deferred, to a separate amendment of Task 8's list part, and are neither sized nor tested here:

- item 4, the grid view;
- item 15, the counts line;
- item 16, the skeleton rows;
- the refresh spinner.

_Status, 2026-12-20:_ items 4, 15 and 16 shipped with the Streams grid (commit 4aa2143, with live previews on hover or focus, the user's addition). The refresh spinner stays deferred: Streams has no Refresh button to spin, since it reads every 5 s on its own while the tab is visible.

**What moves out of Task 8**

- **The tabs.** The page has no tabs and no `Tabs` import, and Overview is no longer a panel.
  - Overview's facts go into the `NowCard` and the read-only configuration cards (below). `src/features/streams/Overview.tsx` is deleted.
  - Document becomes a closed `details` card at the foot of the page.
- **Edit and JSON.**
  - Task 8 moves them to a **provisional** route `#/streams/:name/edit`, so that every commit can still edit a stream.
    - That page holds today's `StreamForm` and `JsonTab` in two `Card`s. They share one `useStreamEditor`, with one `EditorBar` in a `card-footer`.
    - `JsonTab` loses its own `EditorBar`, and its parse error is lifted to the page (below), so the page has one Save and one Discard.
    - It saves as today, in one step plus `planSave`'s confirms. The two-step Save arrives with Task 8b.
  - Both are mounted at once. Today `Tabs` renders only the selected panel, so a JSON edit remounted the form. That is why Task 8 makes `SecretField` controlled (below): its display must follow the draft, whichever control changed it.
  - Task 8b replaces that page with the full editor.
  - The provisional page gets an entry in `e2e/a11y.spec.ts`'s PAGES, `the stream editor` (below).
    - Today only `new stream` scans `StreamForm`, and no entry scans `JsonTab` or `EditorBar`, so this scans the page from its first commit.
    - Task 8b keeps the entry's name and path for the full editor.
- **New stream's restyle.** This covers the form in `card-body` sections, the switches as `form-check form-switch` and the actions in a `card-footer`.
  - It moves to Task 8b, which renders New stream with the same editor.
  - Task 8 changes nothing in `StreamNew.tsx` and `StreamForm.tsx`, apart from what the provisional page needs.
- **The Sessions and Recent events cards** (inventory items 5 and 6) move to Task 10.
  - That task restyles `SessionTable` and `EventTable` anyway. It adds `SessionTable`'s `stream` prop, `StreamSessions` and `StreamEvents` (see "Elsewhere in the plan", Task 10).
  - Task 8 leaves their place on the page empty.
- **These lines above no longer apply:**
  - the "Below:" interface bullet (a `Card` with `Tabs inCard`);
  - the "New stream and the Edit tab" interface bullet;
  - the three StreamDetail test cases of Step 1;
  - the README sentence "tabs Overview and Document, and for editors Edit and JSON";
  - Step 7's "the Edit tab, including a 422 with field errors" and "New stream" screens.

**Files (replacing the list above)**

- Modify:
  - The list: `src/pages/Streams.tsx`, `Streams.test.tsx`, `src/features/streams/{StreamTable.tsx,StreamTable.test.tsx,rows.ts,rows.test.ts}`.
  - The stream page and its parts: `src/features/streams/{DocumentView.tsx,DocumentView.test.tsx,SaveFlow.tsx,Thumbnail.tsx}`, `src/pages/StreamDetail.tsx` and `StreamDetail.test.tsx`.
  - The provisional editor's parts:
    - `src/features/streams/{JsonTab.tsx,StreamForm.tsx,StreamForm.test.tsx}`: JsonTab without its own bar, and StreamForm passing `stored` to its SecretField;
    - `src/ui/SecretField.tsx` with `SecretField.test.tsx` (controlled).
  - Formatting and icons:
    - `src/ui/format.ts` with `format.test.ts` (`formatAgo`);
    - `src/ui/icons.tsx` with `icons.test.tsx`. This adds `video` (Tabler `movie`), drawn from Tabler Icons 3.54.0 as the Global Constraints say: `npm pack` into the scratch folder, never a dependency.
  - Routing: `src/app/routes.tsx` and `routes.test.tsx`.
  - Styles: `src/styles/streams.css`.
  - The e2e specs: `e2e/streams.spec.ts`, `e2e/leave-guard.spec.ts` and `e2e/a11y.spec.ts`.
  - `README.md` and `CHANGELOG.md`.
- Create:
  - `src/features/streams/RowThumb.tsx` and `RowThumb.test.tsx`; `NowCard.tsx` and `NowCard.test.tsx`; `StateAction.tsx` and `StateAction.test.tsx`.
  - `src/features/streams/config/{sections.ts,sections.test.ts,values.ts,values.test.ts,listeners.ts,listeners.test.ts,ConfigView.tsx,ConfigView.test.tsx}`.
  - `src/pages/StreamEdit.tsx` (provisional) and `src/pages/StreamEdit.test.tsx`.
  - `src/test/schemaPaths.ts` and `src/test/schemaPaths.test.ts` (a test helper and its own test).
- Delete: `src/features/streams/Overview.tsx`.

**Interfaces (added to those above)**

- Consumes:
  - `Sparkline`, `pushPoint` and `SERIES_MAX` (Task 7);
  - `saveStream`, `OUTCOME_TEXT` and `refreshStream` (`actions.ts`);
  - `useSession().endpoints`;
  - `inheritedUnits`, `writes` and `unitValue` (`inherit.ts`);
  - `SourceMark`;
  - `redactUrl`, `redactText` and `MASK` (`lib/redact.ts`);
  - `ErrorBanner` and `ConfirmDialog`.

- **`config/sections.ts`.** Tasks 8b–8d reuse it.
  - `export type SectionId = 'general' | 'inputs' | 'tracks' | 'outputs' | 'protection' | 'push' | 'transcoder' | 'watermark' | 'dvr' | 'thumbnail'`.
  - `export interface SectionDef { id: SectionId; title: string; units: readonly Unit[]; paths: readonly string[] }`.
  - `export const SECTIONS: readonly SectionDef[]` lists the sections in this order:

    | id           | title                 | units                                     | paths                                                                                                                                                                      |
    | ------------ | --------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
    | `general`    | `General`             | none (always the stream's own)            | `name`, `template`, `disabled`                                                                                                                                             |
    | `inputs`     | `Inputs`              | `inputs`                                  | `inputs[].url`, `inputs[].timeout_sec`, `inputs[].program`, `inputs[].pids`, `inputs[].headers`                                                                            |
    | `tracks`     | `Tracks and language` | `layout`, `audio_language`                | `layout`, `audio_language`                                                                                                                                                 |
    | `outputs`    | `Outputs`             | `outputs`                                 | `outputs.hls`, `outputs.dash`, `outputs.httpts`, `outputs.rtmp`, `outputs.rtsp`, `outputs.srt`                                                                             |
    | `protection` | `Play protection`     | `outputs`                                 | `outputs.play_auth`, `outputs.srt_passphrase`                                                                                                                              |
    | `push`       | `Push destinations`   | `outputs`                                 | `outputs.push[].url`                                                                                                                                                       |
    | `transcoder` | `Transcoder`          | `transcode.renditions`, `transcode.audio` | `transcode.renditions[].{label,copy,height,bitrate_kbps,max_bitrate_kbps,encoder,preset,b_frames,no_fallback}`, `transcode.audio.{copy,bitrate_kbps,channels,sample_rate}` |
    | `watermark`  | `Watermark`           | `transcode.watermark`                     | `transcode.watermark.{text,image,font,position,opacity_pct,size_pct,time_zone}`                                                                                            |
    | `dvr`        | `Recording (DVR)`     | `dvr`                                     | `dvr.retention_hours`, `dvr.max_size_mb`                                                                                                                                   |
    | `thumbnail`  | `Thumbnail`           | `thumbnail`                               | `thumbnail.interval_sec`, `thumbnail.height`, `thumbnail.quality`                                                                                                          |

  - `export const FIELD_PATHS: readonly string[]` is every leaf path of the table, with brace groups expanded. There are **44**:
    - general 3, inputs 5, tracks 2, outputs 6, protection 2, push 1, transcoder 9 + 4, watermark 7, DVR 2 and thumbnail 3;
    - by the schema, the same 44: `Stream`'s own `audio_language`, `disabled`, `layout`, `name` and `template` (5), `Input` 5, `Outputs` 8 plus `Push.url` 1, `Rendition` 9, `Audio` 4, `Watermark` 7, `DVR` 2 and `Thumbnail` 3.
  - **The notation.**
    - Only an array of `components["schemas"]` objects gets `[]` (`inputs[]`, `outputs.push[]`, `transcode.renditions[]`).
    - An array of primitives is one leaf written without `[]`: `layout` (`("video" | "audio")[]`) and `inputs[].pids` (`number[]`).
    - An object with an index signature is one leaf: `inputs[].headers` (`{ [key: string]: string }`).
  - `sectionOf(path: string): SectionId | null` accepts a path in that notation, or a 422 path such as `inputs.2.url` (which it normalises to `inputs[].url`).
    - It also accepts `inputs.2.headers.Host` (to `inputs[].headers`) and a unit root such as `transcode` or `outputs.push.0`.
    - A bare `transcode` maps to `transcoder`, and `outputs` to `outputs`.
    - It also accepts Task 8b's draft keys, whose list indexes are written `@{rowId}`: a segment that starts with `@` is read as an index, so `inputs.@r3.url` and `inputs.@r3.headers.@r9.name` map to `inputs`, and `transcode.renditions.@r7.height` to `transcoder`. SectionNav's counts and ErrorSummary's section titles call it with those keys.

- **`src/test/schemaPaths.ts`** (test-only).
  - `streamSchemaPaths(schemaText: string): string[]` walks `components.schemas.Stream` in the text of `src/api/schema.ts`, read with `import text from '../api/schema.ts?raw'`. It returns the sorted leaf paths in `FIELD_PATHS`' notation.
  - **How it walks:**
    - It is a small brace-depth scanner; no new dependency.
    - It follows each `components["schemas"]["X"]` reference: `X[]` adds `[]` to the key, and a bare `X` recurses without it.
    - Any other value is a leaf, written without `[]`. That covers a primitive, a union of literals, an array of primitives such as `number[]` or `("video" | "audio")[]`, and an inline object such as `{ [key: string]: string; }`. It does not descend into an inline object's braces.

- **`config/values.ts`.** Pure functions that say what the read-only view shows.
  - **Types:**
    - `export interface ViewRow { path: string; label: string; text: string; mono?: boolean; icon?: IconName }`.
    - `export interface ViewCell { text: string; mono?: boolean; icon?: IconName; title?: string }`.
    - `export interface ViewColumn<T> { id: string; header: string; path?: string; cell(item: T, i: number, live: LiveFacts): ViewCell }`, where `LiveFacts` is `{ status: Status | undefined; failed: readonly number[] }` (Task 8a fills `failed`; Task 8 passes `[]`).
    - `export interface ViewTable { columns: { id: string; header: string; path?: string }[]; rows: { key: string; cells: ViewCell[] }[] }`.
    - `export interface SectionView { rows: ViewRow[]; table?: ViewTable; empty?: string; notes?: string[] }`.
  - `viewOf(id: SectionId, resolved: Stream, live: LiveFacts, endpoints: Endpoints): SectionView`.
    - Its wording states the value that runs, not the schema's description. Where the two differ, the hand-over asks the server to fix its description (see "Elsewhere", H3).
    - The sources: `internal/transcode/picture/{watermark,thumbnail}.go` `Resolved`; `internal/transcode/transcode.go` `Video` and its audio defaults (line 174); `internal/transcode/native/pipeline.go` `resolveRung` and `resolveAudio`; `native/encoder.go`. The wording:

    | Value                                                                | Shown as                                                                                       |
    | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
    | a boolean                                                            | `On` with the `check` icon, or `Off` with `close` (never colour alone)                         |
    | `inputs[].timeout_sec` 0                                             | `10 s (default)`                                                                               |
    | `program` 0 or absent                                                | `First program`                                                                                |
    | `pids` absent                                                        | `All`                                                                                          |
    | layout empty                                                         | `Video and audio`                                                                              |
    | `audio_language` ""                                                  | `Not declared`                                                                                 |
    | `encoder` ""                                                         | `x264 (default)`                                                                               |
    | `preset` ""                                                          | `veryfast (default)` with x264, `p4 (default)` with NVENC (`native/encoder.go`, `resolveRung`) |
    | `max_bitrate_kbps` 0                                                 | `Same as the bitrate`                                                                          |
    | `b_frames` 0                                                         | `Encoder default (2)`                                                                          |
    | `b_frames` -1                                                        | `None`                                                                                         |
    | audio `bitrate_kbps` 0                                               | `128 kbit/s (default)`                                                                         |
    | audio `channels` 0                                                   | `2 (stereo, default)`                                                                          |
    | audio `sample_rate` 0                                                | `48000 Hz (default)`                                                                           |
    | no audio unit, with a ladder                                         | `Encoded: 128 kbit/s, 48000 Hz, 2 (stereo)` (the defaults, each marked `default`)              |
    | no ladder (effective `renditions` empty or absent) and no audio unit | the Transcoder card's one row: `No transcoder: the source as it comes`                         |
    | `position` ""                                                        | `Top left`                                                                                     |
    | `opacity_pct` 0                                                      | `100 % (default)`                                                                              |
    | `size_pct` 0                                                         | `5 % (default)` for text, `15 % (default)` for an image                                        |
    | `font` ""                                                            | `Built-in DejaVu Sans`                                                                         |
    | `time_zone` ""                                                       | `UTC (none set)`                                                                               |
    | `dvr.retention_hours` 0                                              | `Off`                                                                                          |
    | `max_size_mb` 0                                                      | `No cap`                                                                                       |
    | `thumbnail.interval_sec` 0                                           | `Off`                                                                                          |
    | thumbnail `height` 0                                                 | `180 px (default)`                                                                             |
    | thumbnail `quality` 0                                                | `80 (default)`                                                                                 |
    | a copy rendition                                                     | `Copy of the source`                                                                           |

  - `formatLeaf(path: string, value: unknown, unit: Stream): string` is the same wording for one leaf. Task 8b's review uses it for its change lines. **An absent leaf (`undefined`) is worded as its zero value**: absent `audio_language` is `Not declared`, as `""` is; an absent boolean is `Off`; an absent `timeout_sec` is `10 s (default)`; an absent layout is `Video and audio`.
  - **The tables.** Three sections are tables, built from column lists. A later column is one more entry in its list, so the cards never need restructuring:
    - **`INPUT_COLUMNS: readonly ViewColumn<Input>[]`**: `Input` (`Input {i+1}`), `State`, `URL` (`path` `inputs[].url`), `Start limit` (`inputs[].timeout_sec`), `Program` (`inputs[].program`), `PIDs` (`inputs[].pids`), `Headers` (`inputs[].headers`, the names only).
    - **`PUSH_COLUMNS: readonly ViewColumn<Push>[]`**: `Push` (`Push {i+1}`), `URL` (`outputs.push[].url`), `State`, `Connects`, `Failures`, `Last error`.
    - **`RUNG_COLUMNS: readonly ViewColumn<Rendition>[]`**: `Label`, `Copy`, `Height`, `Bitrate`, `Peak`, `Encoder`, `Preset`, `B-frames`, `No fallback`. Each has the `transcode.renditions[].*` path of its field.
    - The Transcoder card's audio rows stay `ViewRow`s.
  - **Later columns (server v2.0.1).** Per-input state, per-input bitrate and recent errors, the output tracks and the output renditions come from server v2.0.1 APIs, built on a separate server branch. A later console task renders them, and Task 8 does not read those APIs. That task:
    - appends `Health`, `Bitrate` and `Recent errors` to `INPUT_COLUMNS`;
    - appends a live column to `RUNG_COLUMNS`;
    - adds an `Output tracks` line to the NowCard beside `Tracks`.

    `ConfigView` renders `table.columns` generically, and the `NowCard`'s track line is a list of chips, so each of these is additive.
  - **Secrets are never echoed.**
    - `srt_passphrase` reads `Set` with the `lock` icon, or `Not set`.
    - Each header is listed by name in the `Headers` cell. Its value is never shown, nor `xxxxx`.
    - Input and push URLs are `redactUrl`'d, which shows `xxxxx` in place of a password, a credential or a stream key.
  - **Live state merged in:**
    - **Inputs:**
      - Each row's `State` cell is `In use` when `status.active_input === i`, and `Standby` otherwise. Task 8a adds `Failed`, from `live.failed`.
      - `notes` holds `{n} input switches`.
    - **Outputs:**
      - Each row that is on adds `· {n} viewers` from `status.sessions`.
      - It also adds a `notes` line from `listenerGap` when its listener is missing.
    - **Push:**
      - Each row's `State`, `Connects`, `Failures` and `Last error` come from a `Status.pushes` entry. The last error is already redacted by the server, and is passed through `redactText` again.
      - **Matching:** a status entry matches a configured push when `target === redactUrl(url)`. Two pushes can redact to the same text, such as two keys on one app. So among configured pushes and status entries with equal redacted forms, the k-th configured push takes the k-th entry, in order.
      - Without a match, the state is `Not running`. A status entry that matches no configured URL is still listed, as a row with `URL` its `target`.
    - **Transcoder:** with an effective ladder, `notes` holds `Running`/`Not running`, `{spawns} starts, {exits} exits, {encoder_fallbacks} encoder fallbacks, {encoder_refusals} refusals`.
      - **Without one** (effective `renditions` empty or absent), `Status.transcoder` is the thumbnailer's process (pid 0; the plan's Baseline). Its counters are not put on the Transcoder card, which reads `No transcoder: the source as it comes` with no notes.
      - They go on the Thumbnail card instead, as `Thumbnailer: Running · {spawns} starts, {exits} exits` (or `Not running`).
    - **Thumbnail:** `notes` holds `{thumbnails} shots made`, then the thumbnailer line above when there is no ladder.
    - **DVR:** a row `Recording` holds the link `Open the DVR page` when `retention_hours > 0` and the role may open `/dvr/<name>`.

- **`config/listeners.ts`.** Tasks 8b–8d reuse it.
  - `export const OUTPUT_HINT: Record<OutputName, string>`:
    - `hls`: `HTTP Live Streaming: plays in every browser.`
    - `dash`: `MPEG-DASH: plays in browsers with Media Source Extensions.`
    - `httpts`: `MPEG-TS over HTTP: low delay, for ffplay, VLC or the in-page player.`
    - `rtmp`: `RTMP play, for an external player.`
    - `rtsp`: `RTSP play, for an external player.`
    - `srt`: `SRT play, for an external player.`
  - `listenerGap(output: OutputName, endpoints: Endpoints): string | null`. It names the keys as the server's own check does (`internal/stream/env.go`, `Check`). It returns:
    - `No HTTP or HTTPS media listener on this server (server.http.listen or server.http.tls_listen).` for `hls`, `dash` and `httpts` when both `http` and `https` are absent;
    - `No RTMP or RTMPS listener on this server (server.rtmp.listen or server.rtmp.tls_listen).` when both `rtmp` and `rtmps` are absent;
    - `No RTSP or RTSPS listener on this server (server.rtsp.listen or server.rtsp.tls_listen).` when both `rtsp` and `rtsps` are absent;
    - `No SRT listener on this server (server.srt.listen).` when `srt` is absent;
    - `null` otherwise.

    Config keys are allowed in the text; no address or host path is ever shown.
  - `export const LISTENER_REFUSED = 'An enabled stream with this output on is refused until the listener is set.'` It is appended for `rtmp`, `rtsp` and `srt`, which the server's `Check` refuses for an enabled stream. HTTP outputs are only warned about.

- **`config/ConfigView.tsx`.** `ConfigView({ name, raw, resolved, live, runtime })` renders:
  - an `h2.page-subtitle` `Configuration`, then the line `Values as the stream runs them. Each unit says whether this stream writes it or inherits it from template {t}.`. Without a template the line ends after "runs them.";
  - `div.row.row-cards` with one `Card level={3}` per section, as `section[aria-labelledby]`. Each card is `col-lg-6`, except Inputs, Transcoder and Push destinations, which are `col-12`.
  - **Each card:**
    - **Subtitle:** one `SourceMark` per unit of the section (the unit's name beside it when the section has two). Protection and Push say `Part of outputs:` before the mark.
    - **Body:**
      - a Tabler `div.datagrid` of `ViewRow`s (`.datagrid-item` > `.datagrid-title` + `.datagrid-content`, `mono` adding `.font-monospace`), each with `data-path`;
      - then the `table`, as `div.table-responsive` > `table.table.table-vcenter.card-table`. It has a `caption.visually-hidden` (the section title), `th[scope=col]` per column with `data-path` when the column has a path, and one `tr` per row. A `mono` cell adds `.font-monospace`, and a `title` goes on the cell's `span`;
      - then `notes` as `p.text-secondary` (a listener gap as `p.text-warning` with the `warn` icon and the words).
    - **Empty:** `empty` shows as `p.text-secondary`: `No inputs of its own: the template's are used` (and so on).
  - Values come from `resolved`, and the marks from `unitSources(raw, resolved)`. For a runtime stream `raw` is `{name, template}`, so every unit is inherited.
  - `data-section={id}` is set on each card's column `div` (`Card` passes no `data-*` attribute through).
  - Task 8b adds the per-card **Edit** links, not this task.

- **`NowCard.tsx`** replaces the NowCard line above. `NowCard({ name, status, statusFailed, resolved })` is a `Card` titled `Now`, holding:
  - **State:** `StatusLamp` and `Since` (`formatSince`, exact time in `title`). It shows `between runs` when `since` is null.
  - **Viewers:**
    - the total, the per-output line, and a `Sparkline` labelled `Viewers, last {n} reads`;
    - the points are `pushPoint`ed once per new `status` `dataUpdatedAt`, at most `SERIES_MAX`, and kept in state only. It is drawn from 2 points;
    - **stale (inventory item 7):** when `statusFailed` (the page passes `useStatus`'s `errorUpdatedAt > dataUpdatedAt`), a `span.badge` `stale` follows the sparkline. It has the `warn` icon and the `title` `The last status read failed: the line stops at the last good read.`. No point is pushed for a failed read.
  - **Inputs** (inventory item 3):
    - one dot per `status.inputs`: `span.input-dot[data-active]`, drawn in CSS only (filled for the active input, a hollow ring for the others; no icon);
    - the text `Input {i+1} of {n}` or `No input in use`, which carries the meaning;
    - `{input_switches} switches`;
    - each dot's `title` is `Input {k}: {redactUrl(url)}`;
    - the group is `role="img"` with `aria-label` `Input {i+1} of {n} in use`.

    Task 8a moves this into the shared `InputDots`.
  - **Tracks** (inventory, NowCard tracks): one chip per track, `span.badge.os-chip` with an icon and the words, `Video H.264` (`video` icon) and `Audio AAC` (`volume` icon), as the inventory writes them.
    - The codec goes through `CODEC_TEXT` in `values.ts` (`h264` → `H.264`, `h265` and `hevc` → `H.265`, `aac` → `AAC`, `opus` → `Opus`, `mp3` → `MP3`; any other is upper-cased).
    - The icons are `aria-hidden`; the words carry the meaning. Without tracks: `No tracks yet`.
  - **Generation:** `{generation} · {rebuilds} rebuilt for edits · {restarts} restarted after failures`.
  - **Last error:** redacted, with `formatAgo(last_error_at)` and the exact time in `title`. Task 8a replaces it with `LastError`, which adds the part it came from.
  - `Thumbnail` when `thumbnail.interval_sec > 0`.

- **`format.ts`:** `formatAgo(t: string | Date, now = new Date()): string` gives:
  - `just now` under 10 s;
  - `{n} s ago` under 60 s;
  - `{n} min ago` under 60 min;
  - `{h} h {m} min ago` under 24 h;
  - `{d} d ago` beyond that;
  - for a future time, the absolute `formatDateTime`.

- **`StateAction.tsx`** (inventory item 12): `StateAction({ name, raw, etag })`.
  - Editors on a configured stream get **Disable** (when `raw.disabled !== true`) or **Enable**.
  - Each opens a `ConfirmDialog`:
    - Disable: `Disable {name}?` with the text `It stops: its viewers and publisher are cut off. It stays in the config.`;
    - Enable: `Enable {name}?` with the text `It starts with the configuration shown on this page. The server checks it first (listeners, transcoder, assets) and can refuse it.`.
  - The confirm sends `saveStream(name, next, etag)`, where `next` is a copy of `raw` with `disabled: true` set, or with `disabled` deleted. Only `raw`'s other keys go with it, so no inherited unit is written.
  - On success it closes and toasts `OUTCOME_TEXT[applied]`.
  - **On a 412**, the dialog stays open with `This stream was changed after you opened it. Look at the change, then try again.`, and calls `refreshStream`.
  - **On any other error**, the dialog stays open with an `ErrorBanner` in its `children`, as the page's Delete and Kick dialogs show theirs. That covers:
    - a 422: Enable is the first time the server's `judge` runs `Check` on a disabled stream, so a listener that is off, a missing VOD mount, a transcode or thumbnail check, or a listen-input conflict is realistic;
    - a 409 `config_changed`, which also calls `refreshStream`;
    - a network error.

    The banner shows the server's message, redacted (`redactText`), and each of its `errors` lines. Confirm stays available to try again, and Cancel closes.
  - The Disable and Enable confirm is this action's own single step, a `ConfirmDialog` that says what happens. Task 8b's review step is for the editor page.

- **The stream page** (`StreamDetail.tsx`), top to bottom:
  1. **`PageHeader`:**
     - The pretitle is a link `Streams` to `/streams` (the inventory's breadcrumb). The title is the mono `name`.
     - In its `children` row:
       - `StatusLamp`;
       - an uptime badge `span.badge` `up {formatSince(since, now)}`, with the exact `since` in `title` (inventory item 8; absent when `since` is null). `formatSince` takes the timestamp; `formatDuration` would need `(now - since) / 1000` seconds;
       - the `Runtime` badge, and `Template {t}` (linked as before).

       Task 8a adds the `HealthBadge` after the lamp.
     - Its actions, by role:

       | Action                                                 | Shown to                  | Stream                                |
       | ------------------------------------------------------ | ------------------------- | ------------------------------------- |
       | `DVR` (`a.btn`, `/dvr/<name>`)                         | any role that may open it | records (`recordsDvr`)                |
       | **Edit** (`a.btn.btn-primary`, `/streams/<name>/edit`) | editor                    | configured                            |
       | **Disable** / **Enable** (`StateAction`)               | editor                    | configured                            |
       | **Kick publisher**                                     | editor                    | configured with `publish://`; runtime |
       | **Make permanent**                                     | editor                    | runtime                               |
       | **Delete** (its type-the-name confirm is kept)         | editor                    | configured                            |

     A viewer sees only `DVR`. The inventory's item 17 (type the name to delete) is already there, as `requireText`.
  2. The runtime note, for a runtime stream (kept).
  3. `div.row.row-cards`: `col-xl-8` `PlayPanel`, and `col-xl-4` `NowCard`.
  4. `ConfigView`.
  5. _(Task 10 adds this row.)_ `div.row.row-cards`: `col-xl-7` `StreamSessions`, and `col-xl-5` `StreamEvents`.
  6. A `Card` holding `details.sd-docs` > `summary` `Documents: as written and as it runs` > `DocumentView`. It is closed by default; its unit table and the `As written`/`As it runs` regions are unchanged.

- **`SecretField` becomes controlled** (`src/ui/SecretField.tsx`).
  - **Today** it decides once, at mount, whether to show the mask (`const [stored] = useState(value === MASK)`, and `masked = stored && !replacing`). A value changed under it without a remount is then shown wrongly: a JSON edit on the same page, a row moved or removed, a discard, a save.
  - **From this task:**
    - It takes `stored: boolean` from its caller: whether the server holds a value that the mask, sent back, stands for. It keeps no state about the value.
    - **Display follows `value`, except while it is being typed.** When `value === MASK`, the input is read-only text showing `xxxxx`, with **Replace**. Otherwise it is a password field holding `value`.
    - **The exception, so a value that begins with `xxxxx` can be typed key by key.** A ref `typing` is set by the input's own `onChange`. It is cleared on blur, by Replace, by Keep, and when `value` changes while the input is not focused. While it is set, the field stays a password field even when the value reads `xxxxx`. A value of exactly `xxxxx` is still read by the server as the mask, and the hint says so: `xxxxx alone keeps the stored value.`
    - **Replace** calls `onChange('')` and focuses the input. **Keep** is shown when `stored && value !== MASK`; it calls `onChange(MASK)` and focuses Replace.
    - **The focus move.** A ref `moveFocus` is set by the click and read in an effect that runs after every render. That effect moves focus when the display matches the click (the input after Replace, the Replace button after Keep), then clears the ref whether or not it moved it. So a click whose `onChange` the parent ignores never moves focus later on an outside change.
    - A mask with `stored` false (one typed in the JSON, or left after its secret went) shows `xxxxx` with Replace and no Keep.
  - The callers pass, for the SRT passphrase, `stored = resolved?.outputs?.srt_passphrase === MASK` (Task 8c names it `storedPassphrase(ctx)`); for a new stream, `false`.
  - No caller keys a SecretField to reset it.
- **`JsonTab`** (`src/features/streams/JsonTab.tsx`) renders no `EditorBar` of its own. It takes `onParseError(e: string | null)` and reports its parse state through it (the error text still shows under the editor). `parseDoc` is unchanged.
- **`EditorBar`** (`SaveFlow.tsx`) gains `blocked?: string`. When it is set, **Save** does not call `onSave`: it shows `blocked` as `p.field-error[role=alert]` with the `warn` icon in the bar, and sends nothing.
- **The provisional editor** (`src/pages/StreamEdit.tsx`), replaced in Task 8b:
  - Route: `{ path: '/streams/:name/edit', roles: ['editor'], title: (p) => `Edit ${p.name}`, render: (p) => <StreamEdit key={p.name} name={p.name}/> }`.
  - It shows `PageHeader` (pretitle link back to the stream, title `Edit {name}`), then `StreamForm` in a `Card`, then `JsonTab` in a `Card` titled `JSON`, with one `EditorBar` and `EditorDialogs`.
  - The page holds `jsonError` from `JsonTab`'s `onParseError`. It passes `blocked={jsonError === null ? undefined : 'The JSON has an error: fix it, or undo it, before saving.'}` to the bar, whose `onSave` is `() => ed.save(ed.doc)`. So a parse error never saves the last valid draft.
  - It shows `p.editor-status[role=status]` reading `Unsaved changes` while dirty, else `No unsaved changes`. Task 8b keeps the `Unsaved changes` prefix.
  - The rescue key stays `stream:<name>`. The landing page that `settleRescues` compares against becomes `/streams/<name>/edit`, because that is where the draft lives.
  - **A runtime name** shows `A runtime stream has nothing to edit. Make it permanent on its page first.`, with a link to the page.
  - **A gone name** shows the same EmptyState as the stream page.
- **Matching "Unsaved changes" in tests.**
  - Every test, unit or e2e, matches the status with `/^Unsaved changes/`. That matches neither `No unsaved changes` nor any text that only contains the words.
    - Playwright's `filter({ hasText: 'Unsaved changes' })` is a case-insensitive substring match, so it would also match `No unsaved changes`. A RegExp without the `i` flag is case-sensitive.
    - RTL's `getByText('Unsaved changes')` is an exact match by default, so it would fail on Task 8b's `Unsaved changes in Outputs`.
  - Playwright: `page.getByRole('status').filter({ hasText: /^Unsaved changes/ })`. RTL: `screen.getByText(/^Unsaved changes/)`.

**Task 8's Step 1 tests, as amended** (keep the list, RowThumb and rows tests above)

- **`schemaPaths.test.ts`**, on a small fixture text (not the real schema):
  - `a primitive array and an index-signature map are leaves without []; a nested ref recurses; an array of refs gets []`.
    - The fixture holds `layout?: ("video" | "audio")[]`, `pids?: number[]`, `headers?: { [key: string]: string; }`, `dvr?: components["schemas"]["DVR"]` and `inputs?: components["schemas"]["Input"][]`.
    - The expected paths are `layout`, `inputs[].pids`, `inputs[].headers`, `dvr.retention_hours` and `inputs[].url`.
- **`sections.test.ts`:**
  - `FIELD_PATHS is exactly the Stream schema's leaf paths`. It compares `streamSchemaPaths(schemaText)` and `FIELD_PATHS` as sets, and asserts there are 44. A new server field without a place in a section fails here.
  - `sectionOf maps 422 paths: inputs.2.url to inputs, inputs.0.headers.Host to inputs, outputs.push.0.url to push, transcode.renditions.1.height to transcoder, transcode to transcoder`.
  - `sectionOf maps draft keys: inputs.@r3.url and inputs.@r3.headers.@r9.name to inputs, outputs.push.@r5.url to push, transcode.renditions.@r7.height to transcoder`.
- **`values.test.ts`:**
  - `defaults are worded, not shown as 0` (one assertion per row of the wording table, b_frames 0 and -1, and the text and image size defaults included).
  - `audio defaults read 2 (stereo), 48000 Hz, 128 kbit/s; the peak reads Same as the bitrate; the encoder reads x264; the preset reads veryfast, or p4 with NVENC`.
  - `no ladder and no audio unit reads "No transcoder: the source as it comes"; a ladder without an audio unit reads the encoded defaults`.
  - `a thumbnail-only stream: the Transcoder card has no process notes; the Thumbnail card reads "Thumbnailer: Running · 3 starts, 2 exits"`.
  - `a passphrase is "Set", never its mask; headers show their names, never a value`.
  - `input and push URLs are redacted`.
  - `the inputs table: the active input's State is "In use", the others "Standby"`.
  - `INPUT_COLUMNS, PUSH_COLUMNS and RUNG_COLUMNS carry the FIELD_PATHS of their fields`.
  - `a push's live state is matched by its redacted URL; an unmatched one reads "Not running"`.
  - `two pushes that redact the same take the status entries in order`.
  - `formatLeaf words one leaf as the table does: outputs.hls true is "On", dvr.retention_hours 0 is "Off"`.
  - `formatLeaf words an absent leaf as its zero value: audio_language undefined is "Not declared", outputs.hls undefined is "Off"`.
- **`listeners.test.ts`:**
  - `HLS, DASH and HTTP-TS need http or https; RTMP rtmp or rtmps; RTSP rtsp or rtsps; SRT srt`.
  - `the texts name listen and tls_listen as the server does`.
- **`ConfigView.test.tsx`:**
  - `every section is a region named by its title, in order, under the Configuration h2 (cards are h3)`.
  - `every FIELD_PATHS entry has a row or a column`. This reads `data-path` on each `.datagrid-item` and each `th`, with list paths matched by any index.
  - `a column appended to INPUT_COLUMNS renders as one more th and one more cell per row` (the test pushes a fixture column into a copy passed through a test-only prop `columns`; the cards' layout does not change).
  - `an inherited unit says "inherited from <t>"; an own one "own"`.
  - `a runtime stream marks every unit inherited`.
  - `no secret in the DOM`.
    - A fixture's passphrase and header values are the mask `xxxxx`.
    - The test scans every text node and attribute: there is no `xxxxx` in Protection and no header value. URLs may carry `xxxxx`.
  - `a missing listener shows its warning beside the output`.
- **`NowCard.test.tsx`:**
  - `input dots: one per input, the active one marked, "Input 2 of 3"`.
  - `a viewers sparkline after two status reads`.
  - `a failed status read marks the sparkline "stale" and pushes no point`.
  - `tracks as chips with an icon and the words: "Video H.264", "Audio AAC"`.
  - `last error with a relative time`.
- **`format.test.ts`:**
  - `formatAgo: just now, 42 s ago, 5 min ago, 3 h 12 min ago, 2 d ago`.
- **`StateAction.test.tsx`:**
  - `Disable asks, then PUTs disabled:true with If-Match and only raw's keys, and toasts "Disabled: the stream stopped"`.
  - `Enable PUTs raw without disabled, and toasts "Enabled: the stream started"`.
  - `a 412 keeps the dialog with the changed text and refreshes the stream`.
  - `a 422 on Enable keeps the dialog and shows the server's reason`. The fixture's reason is the server's real form, `stream "cam1": check: outputs.rtmp: …`: `editError.Error` is `stream %q: %s`, and `invalid` trims Check's `stream: ` (`internal/stream/claims.go:39,49`).
  - `a 409 config_changed keeps the dialog, shows the reason and refreshes the stream`.
- **`StreamDetail.test.tsx`.** The three cases of Step 1 above are replaced, and today's cases that drive the Edit and JSON tabs are restated or moved.
  - The cases are named by their titles, since the file is being changed by Task 5's follow-up work and its line numbers move.
  - **Restated in place:**
    - `a runtime stream's detail has no Edit and no Delete, but has Make permanent and Kick publisher (editor)` becomes `a runtime stream has no Edit link and no Delete, but has Make permanent and Kick publisher (editor)`;
    - `a viewer sees Overview and Document, and no write control` becomes `a viewer sees the Configuration cards and no Edit link, Disable, Delete or Kick`;
    - Task 5's `the Play region comes before the tabs` and `a runtime stream has its Play region before the tabs too` become `the Play region comes before the Configuration heading` and `a runtime stream has its Play region before the Configuration heading too`. They find the `heading` `Configuration`, not the `tablist`.
  - **Removed:** the "Overview facts" part of `an editor gets a link to the template in Config, and the Overview facts`. Its template link stays as `an editor gets a link to the template in Config`; the facts are covered by `NowCard.test` and `ConfigView.test`.
  - **Moved to `StreamEdit.test.tsx`:** `unsaved edits register with the leave guard, and come back after a forced sign-out`.
  - **Added:**
    - `the page has no tablist`;
    - `the Play region and the Now card come before the Configuration heading`;
    - `an editor's Edit links to /streams/<name>/edit`;
    - `an editor of a configured stream gets Disable, or Enable when disabled; a runtime stream gets neither`;
    - `the uptime badge reads "up …" and is absent between runs`;
    - `the documents are in a closed details`.
  - Keep every other case: Kick publisher, DVR links, `recordsDvr`, the gone name and the failed read.
- **`StreamEdit.test.tsx`** (new):
  - `unsaved edits register with the leave guard, and come back on /streams/<name>/edit after a forced sign-out`.
    - This is the StreamDetail case moved above, rendered at `/streams/cam1/edit`.
    - It types into `Language tag`, sees `getByText(/^Unsaved changes/)`, and clicks the link back to the stream. The dialog asks, and Stay keeps the page.
    - Then a forced sign-out, and a sign-in that lands on `/streams/cam1/edit`: the field holds `en` and the restored note shows.
  - `a rescued draft is dropped when the sign-in lands on another page`. The same, landing on `/streams/cam1`: after `settleRescues`, opening the editor shows no restored note and an empty `Language tag`.
  - `the status reads "No unsaved changes", then matches /^Unsaved changes/`.
  - `a runtime name says "A runtime stream has nothing to edit" and links to its page`.
  - `a gone name shows the stream page's EmptyState`.
  - `the page has one Save and one Discard changes` (the form and the JSON share the bar).
  - `a JSON parse error refuses Save with "The JSON has an error: fix it, or undo it, before saving." and sends nothing`.
  - `removing srt_passphrase in the JSON shows the SRT passphrase field empty, without Replace` (a stream with a stored passphrase; the form's field is mounted throughout).
  - `a value typed in the JSON shows in the field as typed, not as xxxxx` (the field's `value` property is the typed text, and it is a password field).
  - `Replace in the form, then Keep, writes xxxxx back, and the JSON shows it`.
- **`SecretField.test.tsx`** (the controlled field). The five cases of today are restated with `stored`, and these are added:
  - `display follows value: changed from outside to '', it is an empty password field; to xxxxx, the mask with Replace` (rerendered with new props, no remount).
  - `Keep shows only when stored and the value is not the mask`.
  - `a mask with stored false shows xxxxx with Replace and no Keep`.
  - `Replace focuses the input; Keep focuses Replace`.
  - `typing xxxxxAb key by key keeps a password field holding it`.
  - `after a Replace whose onChange the parent ignores, a later change from outside does not move focus`.
- **`StreamForm.test.tsx`:** `masks round-trip unchanged` passes `resolved` with the stored passphrase, so the field shows `xxxxx` with Replace.
- **`routes.test.tsx`:**
  - `/streams/:name/edit is for editors only; a viewer goes to /`.
  - `/streams/edit still opens the stream named edit`.

**Step 2** runs `G-unit src/features/streams src/ui/format.test.ts src/ui/icons.test.tsx src/ui/SecretField.test.tsx src/test src/pages/Stream*.test.tsx src/app/routes.test.tsx`. Expected: FAIL.

**Step 4** runs `G-unit src`. Expected: PASS.

**Step 5 (README and CHANGELOG), as amended**

- **README's Pages table:**
  - **Stream:** "The player and a Now card (state, viewers with a sparkline, inputs, tracks) at the top. Then the stream's whole configuration in read-only cards, each unit marked as its own or inherited from its template, with the live state beside it. Then the documents as written and as resolved. Editors: Edit, Disable/Enable, Delete and Kick publisher; Make permanent on a runtime stream." Task 8a adds the health, and Task 10 the sessions and recent events.
  - **A new row, Stream editor:** `#/streams/<name>/edit`, editor: "Edit one stream (the form and its JSON)." Task 8b rewrites it.
- **CHANGELOG `### Changed`:**
  - "**Streams** shows a thumbnail, the state and the protocols of each stream."
  - "**The stream page** shows the whole configuration as read-only cards; editing moves to its own page behind **Edit**."
- **CHANGELOG `### Added`:** "**Disable/Enable** on the stream page, an uptime badge, input dots and track chips."

**The e2e changes (part of Step 3)**

- **`e2e/streams.spec.ts`:**
  - `openTab(page, 'Edit')` becomes `openEditor(page, name)`. It clicks the header's **Edit** link and waits for `heading level 1 "Edit {name}"`.
  - `openTab(page, 'JSON')` becomes `openEditor`. The textbox `Stream document (JSON)` is on the same page.
  - `Edit (unsaved)` becomes `page.getByRole('status').filter({ hasText: /^Unsaved changes/ })`.
  - After **Discard mine**, the test expects `No unsaved changes`.
  - The Document test opens `summary` `Documents: as written and as it runs` instead of a tab.
  - The viewer test expects:
    - no `Edit` link, no `Disable` and no `Delete`;
    - a region named `Outputs`;
    - and that `go(page, '/streams/{open}/edit')` lands on `heading level 1 "Dashboard"`.
  - **New, `Disable and Enable round-trip on its own stream`** (Minor 6 of the review):
    - `otherEditor` creates `osc-st-<Date.now() base 36>` with input `${await firstMount(otherEditor)}://${VOD_FILE}` and HLS on, and deletes it in `afterEach`;
    - as the editor, **Disable**, then confirm: the toast says `Disabled`, the button reads **Enable**, and the API record has `disabled: true`;
    - **Enable**, then confirm: the record has no `disabled`, and the lamp leaves `disabled`.
- **`e2e/leave-guard.spec.ts`:**
  - `dirtyEdit(page)` clicks the header's **Edit**, flips `HTTP-TS`, and waits for the status matching `/^Unsaved changes/`. A new `dirtyHere(page)` does the same on the editor already open, without clicking Edit.
  - **Back** (lines 55–86): the walk is list → stream link → **Edit** → `dirtyEdit` → Back.
    - The recorded events are `popstate #/streams/${name}, hashchange #/streams/${name}/edit`.
    - The URL is `#/streams/${name}/edit$` while the dialog shows, and after **Stay**, with the status matching `/^Unsaved changes/`.
    - The second Back, then **Leave and lose my edits**, lands on `heading level 1 name` with the URL `#/streams/${name}$`.
  - **Forward** (lines 88–104): `go(page, `/streams/${name}/edit`)` (wait for `heading level 1 "Edit {name}"`) → `go(page, '/sessions')` → Back → `dirtyHere(page)` → `history.forward()`.
    - The dialog shows, with the URL `#/streams/${name}/edit$`.
    - **Leave and lose my edits** lands on `Sessions`.
    - Clicking Edit after Back would cut the forward history, which is why `dirtyHere` is used.
  - **Sign out** and **Switch server**: `dirtyEdit` as above. Each expects the status matching `/^Unsaved changes/` after **Stay**.
  - The spec runs on `main` and `webkit` (already in the gate).
- **`e2e/a11y.spec.ts`:**
  - The open and protected stream pages stay.
  - Add `{ name: 'the stream documents', path: () => `/streams/${streams.protected()}`, open: (p) => p.getByText('Documents: as written and as it runs').click(), ready: (p) => p.getByRole('region', { name: 'As written' }) }`.
  - Add `{ name: 'the stream editor', path: () => `/streams/${streams.edit()}/edit`, ready: (p) => p.getByRole('heading', { level: 1, name: `Edit ${streams.edit()}` }) }` (the provisional page; Task 8b keeps this entry for the full editor).

**Step 6, gates as amended:** `G-fast`, then `G-e2e e2e/streams.spec.ts e2e/leave-guard.spec.ts e2e/deep-links.spec.ts e2e/play.spec.ts --project main --project webkit`, then `G-a11y`. Expected: green.

**Step 7, Look as amended.**

- **Screens:**
  - the streams list;
  - the open stream page, whole length (the configuration with the Inputs and Push tables, and the documents);
  - the protected stream page (every unit inherited, Play protection showing `Set`);
  - the Now card with a stale sparkline, if a failed read can be provoked (else skip);
  - the Disable confirm (cancelled), and an Enable refused with its reason if the harness offers one;
  - the provisional editor.
- Both themes. The list and the stream page narrow too (the tables scroll inside `table-responsive`).

**Step 8, commit as amended:** `feat(ui): streams list with thumbnails, and a stream page that shows its whole configuration` with the Co-Authored-By line.

**Size:** about 2 days of agent work.

- The list is about half a day.
- The stream page is about a day: NowCard; ConfigView with its values, column lists, listeners and the scanner; StateAction.
- The provisional editor (with the controlled `SecretField` and the one bar), the test moves and the e2e changes take the rest.
- The Sessions and Recent events cards went to Task 10, and the health parts to Task 8a, to keep it there.
- It is not split further: the list and the page share the `rows`/`servedOutputs` work and one README row.

---

### Task 8a: Stream health on the list and the stream page

The user asked on 2026-12-15 that the list and the stream page show what v1 showed of a stream's errors and state. Everything here is read from the v2.0.0 `Status` (`GET /api/v1/status` for the list, `GET /api/v1/streams/{n}/status` for the page). No new API is read. The parts:

- the state lamp with its word (already there);
- the last error with its time (relative and exact) and the part it came from, redacted;
- restarts and rebuilds;
- since/uptime;
- the active input and input switches;
- each push's state, with its connects, failures and last error;
- two labels the console derives, **Exhausted** and **Degraded**.

**Files:**

- Create:
  - `src/features/streams/{health.ts,health.test.ts}`;
  - `src/features/streams/{HealthBadge.tsx,LastError.tsx,InputDots.tsx,PushStates.tsx}` and one test file for the four, `StreamHealth.test.tsx`.
- Modify:
  - `src/features/streams/{rows.ts,rows.test.ts,StreamTable.tsx,StreamTable.test.tsx,NowCard.tsx,NowCard.test.tsx}`;
  - `src/features/streams/config/{values.ts,values.test.ts,ConfigView.tsx,ConfigView.test.tsx}`;
  - `src/pages/StreamDetail.tsx`, `StreamDetail.test.tsx`, `src/pages/Streams.tsx`;
  - `src/styles/streams.css`;
  - `e2e/streams.spec.ts`, `e2e/a11y.spec.ts`;
  - `README.md`, `CHANGELOG.md`.

**Interfaces:**

- **Consumes:** `Status`, `StatusPush`; `formatAgo`, `formatSince`, `formatDateTime`; `redactText`, `redactUrl`; `StatusLamp`; `Icon`; Task 8's `NowCard`, `ConfigView`, `values.ts` (`LiveFacts`) and `StreamTable`.

- **`health.ts`: where the last error came from.**
  - The server prefixes `last_error` with the part it came from (`internal/stream/status.go:49`): `input N: ` (N counts from 0, as `active_input` does), `inputs: `, `watermark: `, `transcoder: `, `thumbnailer: `, `dvr: ` or `build: `.
  - `partOf(lastError: string): { part: string | null; text: string }` maps them:

    | Prefix          | `part`                                                   |
    | --------------- | -------------------------------------------------------- |
    | `input N: `     | `Input {N+1}` (as the console numbers inputs everywhere) |
    | `inputs: `      | `Inputs`                                                 |
    | `watermark: `   | `Watermark`                                              |
    | `transcoder: `  | `Transcoder`                                             |
    | `thumbnailer: ` | `Thumbnailer`                                            |
    | `dvr: `         | `Recording (DVR)`                                        |
    | `build: `       | `Start` (the generation could not be built)              |
    | any other       | `null` (the whole text shows)                            |

  - `text` is the rest, passed through `redactText` (the server has redacted it already; the console redacts every message it shows).

- **`health.ts`: which inputs have failed.** The v2.0.0 `Status` has no per-input state, only the stream's latest `last_error`. So the console keeps a small memory per stream, from the reads it makes:
  - `export interface InputMemo { inputs: string; failed: readonly number[] }`. `inputs` is `status.inputs.join('\n')` (the redacted URLs).
  - `noteStatus(memo: InputMemo | undefined, s: Status): InputMemo`:
    1. When `memo` is absent, or its `inputs` differ from this read's, or `s.active_input >= 0` (an input is in use): start again, with `failed: []`.
    2. Then, when `s.last_error` begins with `input N: `, and N is below `s.inputs.length`, add N to `failed` (once).
  - It is idempotent: the same `Status` read twice gives the same memo.
  - **The shared memory.** `useInputMemos()` returns a module-level `Map<string, InputMemo>` keyed by `${server URL}\n${user}\n${stream name}`, held for the tab's life and never stored. It is updated in render from each read through `noteStatus`, which is safe because `noteStatus` is idempotent. The list and the stream page both feed it and both read it, so they show the same labels.
  - **Its limits, said in the label's `title`:**
    - It knows only failures it saw in `last_error` at a read. A failure overwritten before the next read is missed, so with several inputs Exhausted can come one read late, or not at all.
    - It never shows while an input is in use.
    - It starts empty on page load.
    - Server v2.0.1's per-input state replaces it (a later console task).

- **`health.ts`: the derived labels.** `export type Health = { label: 'exhausted' | 'degraded' | null; reasons: string[] }`. `healthOf(s: Status, memo: InputMemo | undefined): Health`:
  - **Exhausted** when all of these hold:
    - `s.state` is `no_input`, `backoff` or `starting`;
    - `s.active_input === -1`;
    - `s.inputs.length > 0`;
    - the memo is for these inputs (`memo.inputs === s.inputs.join('\n')`), and `memo.failed` holds every index from 0 to `s.inputs.length - 1`.

    Its reason: `Every input failed since the stream last had one in use.` One input that fails is Exhausted at the first read that shows its error.
    - `starting` is included on purpose. A generation in which no input has ever been active stays `starting` (`internal/stream/status.go`, `state`: `no_input` means an input was active and none is now). So a stream whose inputs were all dead from the start never reaches `no_input`, and would never be marked without it.
  - **Degraded** when `s.state === 'running'` and either of these holds:
    - `s.active_input > 0`: the reason is `On input {k+1}, a backup: input 1 is not in use.`;
    - `(s.transcoder?.encoder_fallbacks ?? 0) > 0`: the reason is `{n} renditions fell back to x264.` (the running child's count of rungs that fell back from the requested encoder, `internal/transcode/wire/wire.go` `Stats`).

    Both reasons are listed when both hold.
  - **Otherwise** `null`. A `stopped` or disabled stream is never labelled.

- **`HealthBadge({ health })`** renders nothing for `null`. Otherwise:
  - Exhausted: `span.badge.bg-red-lt` with the `warn` icon and the word `Exhausted`;
  - Degraded: `span.badge.bg-yellow-lt` with the `info` icon and the word `Degraded`;
  - the reasons and the memory's limits in `title`, and the reasons again in a `span.visually-hidden`, so a screen reader hears them.

  The word carries the meaning, never colour alone. If axe flags the `-lt` contrast in either theme, the badge takes the lamp's mixed word colours (Global Constraints, "Status lamps").
- **`LastError({ status, now, compact })`.** When `last_error` is set, it renders:
  - `span.badge.os-chip` with the part, when there is one;
  - the text (with `compact`: one line, `text-truncate` with the full text in `title`);
  - `time[dateTime=last_error_at]` reading `formatAgo(last_error_at, now)`, with `formatDateTime` in `title` (inventory 2.5.i).

  Without one it renders `No error` (full) or nothing (`compact`).
- **`InputDots({ status, failed, compact })`** is the NowCard's dots, moved here:
  - A failed input's dot gets `data-failed`: a ring in the lamp's red, drawn in CSS only.
  - Each dot's `title` reads `Input {k}: {redactUrl(url)}` plus `, failed` when it has failed.
  - **The text** carries the meaning:
    - `Input {i+1} of {n} · {s} switches`;
    - with no input in use, `No input in use · {f} of {n} failed`.
  - The `aria-label` holds the same words.
- **`PushStates({ status, compact })`.** One entry per `Status.pushes`:
  - Full: `{redactUrl(target)} · {state} · {connects} connects · {failures} failures`, then the last error through `redactText`. The ConfigView's Push table covers configured pushes; this component is the list's.
  - `compact`: a `span.badge.os-chip` `Push {k}: {state}`, plus ` · {failures} failures` when above 0. Its `title` holds the target (redacted), the counts and the last error (redacted), and a `span.visually-hidden` holds the same.
  - Nothing renders when there are no pushes.

- **The list** (`StreamTable`, `rows.ts`):
  - `StreamRow` gains `status?: Status`: the row's whole status, read by the cells. `lastError` stays, for the sort.
  - The columns become:
    - thumbnail;
    - Name;
    - **State**: `StatusLamp`, then `HealthBadge`, then on a second line `up {formatSince(since)}` (exact time in `title`) or `between runs`;
    - Protocols;
    - Viewers;
    - **Input**: `InputDots compact`;
    - **Health**, a new `th` with the hidden caption `Last error, restarts and pushes`:
      - `LastError compact`;
      - `{restarts} restarts · {rebuilds} rebuilds`, when either is above 0;
      - `PushStates compact`;
    - the actions.
  - Every new text is in a cell. Nothing is shown in a tooltip only.
  - The table stays `dense`, and the 1000-row test is kept.
- **The stream page:**
  - The header gains `HealthBadge` after the `StatusLamp`.
  - The `NowCard`'s last-error line becomes `LastError` (full), and its inputs block becomes `InputDots`. Its `Generation` line is kept, and it is the restarts and rebuilds.
  - `ConfigView`'s `live.failed` is the memo's `failed`. The Inputs table's `State` cell reads `Failed` (with the `warn` icon) for an input in it, unless it is in use. The input that `last_error` names also gets `title` `{partOf text}, {formatAgo}`.
  - The Push table is Task 8's, from `Status.pushes`.

- [ ] **Step 1: Write the failing tests**
  - **`health.test.ts`:**
    - `partOf: "input 0: x" is Input 1, "inputs: …" Inputs, "watermark: …" Watermark, "transcoder: …" Transcoder, "thumbnailer: …" Thumbnailer, "dvr: …" Recording (DVR), "build: …" Start; other text has no part; the text is redacted`.
    - `noteStatus collects input indexes from last_error across reads; reading the same status twice changes nothing`.
    - `noteStatus starts again when an input is in use, and when the inputs change`.
    - `one input, no_input, last_error "input 0: …": Exhausted`.
    - `one input, starting, last_error "input 0: …": Exhausted`.
    - `two inputs, only input 1 seen failing: not Exhausted; then input 0 seen too: Exhausted`.
    - `backoff with "transcoder: …" and no input failure seen: not Exhausted`.
    - `never Exhausted while an input is in use, nor when stopped`.
    - `running on input 1: Degraded, "On input 2, a backup: input 1 is not in use."`.
    - `running with encoder_fallbacks 2: Degraded, "2 renditions fell back to x264."`.
    - `running on input 0 with no fallback: no label`.
  - **`StreamHealth.test.tsx`:**
    - `HealthBadge: the word, the icon and the reasons for a screen reader`.
    - `LastError: the part badge "Input 1", the redacted text (a fixture token=abc reads token=xxxxx), "5 min ago" with the exact time in title`.
    - `InputDots: "Input 2 of 3 · 4 switches"; with none in use and two seen failing, "No input in use · 2 of 3 failed", and those dots marked`.
    - `PushStates compact: "Push 1: connected" and "Push 2: backoff · 3 failures", the target redacted in title and in hidden text`.
  - **`StreamTable.test.tsx`:**
    - `the State cell shows the lamp word, Exhausted, and "up 3 h 12 min"`.
    - `the Health cell shows the part, the redacted error, "5 min ago", the restarts and rebuilds, and the push chips`.
    - `the Input cell shows the dots and "Input 2 of 3 · 4 switches"`.
    - Keep the 1000-row test.
  - **`NowCard.test.tsx`:**
    - `the last error shows its part, its redacted text and its time`.
    - `the input dots mark a failed input`.
  - **`values.test.ts`:** `an input in live.failed reads Failed unless in use`.
  - **`StreamDetail.test.tsx`:** `the header shows Degraded beside the lamp for a stream running on input 2`.

- [ ] **Step 2: Run them and watch them fail**

  Run: `G-unit src/features/streams src/pages/Stream*.test.tsx src/pages/Streams.test.tsx`. Expected: FAIL.

- [ ] **Step 3: Implement `health.ts`, the four components, the list's columns and the page's parts**

- [ ] **Step 4: Run them and watch them pass**

  Run: `G-unit src`. Expected: PASS.

- [ ] **Step 5: e2e**
  - **`e2e/streams.spec.ts`, new, `a stream whose only input fails shows Exhausted and its last error`:**
    - `otherEditor` creates `osc-ex-<Date.now() base 36>`, enabled, with the one input `http://127.0.0.1:9/osc.m3u8` (nothing listens on port 9, so each attempt is refused) and no output. It deletes the stream in `afterEach`.
    - On the list, its row's State cell shows `Exhausted` within 30 s, and its Health cell shows `Input 1` and a time that ends in `ago`.
    - Its page shows `Exhausted` in the header, and the Now card shows `No input in use · 1 of 1 failed`.
  - **`e2e/a11y.spec.ts`:** the streams list entry stays. A row with the new cells is scanned there once the harness's streams have run for a moment, which they have by the time the a11y project runs.

- [ ] **Step 6: Update README and CHANGELOG**
  - **README's Pages table:**
    - **Streams:** add "Each row also shows the uptime, Exhausted or Degraded, the input dots, the last error with its part and time, restarts and rebuilds, and each push's state."
    - **Stream:** add "The header and the Now card show Exhausted or Degraded and the last error with its part and time."
  - **CHANGELOG `### Added`:** "**Streams** and the stream page show the last error with the part it came from and its time, restarts and rebuilds, uptime, input dots and push states. A stream is marked **Exhausted** when every input has failed, or **Degraded** when it runs on a backup input or an encoder fell back."

- [ ] **Step 7: Run the gates**

  Run `G-fast`, then `G-e2e e2e/streams.spec.ts --project main --project webkit`, then `G-a11y`. Expected: green.

- [ ] **Step 8: Look**

  Screens:
  - the list with the Exhausted stream of the e2e (created by hand in the harness the same way, then deleted);
  - its stream page's header and Now card;
  - a Degraded row, if the harness can run a stream on a second input (else skip).

  Both themes, and the list narrow. The accessibility checklist covers the badges' contrast, and that every health fact is reachable as text, not only in a `title`.

- [ ] **Step 9: Commit**

  `feat(streams): last error, uptime, input and push states, and Exhausted or Degraded on the list and the stream page` with the Co-Authored-By line.

**Size:** about 0.75 day of agent work.

---

**Elsewhere in the plan (edit these lines when appending)**

- **File map:**
  - The Task 8 row becomes `src/features/streams/{RowThumb,NowCard,StateAction}.tsx`, `src/features/streams/config/*`, `src/pages/StreamEdit.tsx` (provisional), `src/test/schemaPaths.ts`, `src/ui/SecretField.tsx` (controlled) (list thumbnails, the Now card, the read-only configuration, Disable/Enable).
  - Add a row `src/features/streams/{health.ts,HealthBadge,LastError,InputDots,PushStates}.tsx` (stream health on the list and the page) for Task 8a.
  - Add a row `src/features/streams/editor/*`, `src/pages/{StreamEdit,StreamNew}.tsx` (the stream editor page, its draft, the two-step Save, New stream; `JsonTab.tsx` moves to `editor/sections/Advanced.tsx`) for Task 8b.
  - Add a row `src/features/streams/editor/{HeadersEditor.tsx,sections/{Protection,Push,Dvr,Thumbnail}.tsx}` (play protection, input advanced options and headers, push destinations, DVR, thumbnail) for Task 8c.
  - Add a row `src/features/streams/editor/sections/{Transcoder,Watermark}.tsx`, `editor/presets.ts`, `src/features/assets/AssetPreview.tsx` for Task 8d.
  - The Task 10 row adds `src/features/streams/{StreamSessions,StreamEvents}.tsx`.
- **Task 10** gains the stream page's Sessions and Recent events cards (moved from Task 8). Append to its Files, Interfaces, Step 1 and gates:
  - **Files.** Modify `src/features/sessions/{SessionTable.tsx,SessionTable.test.tsx}`, `src/pages/StreamDetail.tsx` and `StreamDetail.test.tsx`. Create `src/features/streams/{StreamSessions.tsx,StreamEvents.tsx,StreamEvents.test.tsx}`.
  - **`SessionTable`** gains `SessionTable({ stream }: { stream?: string } = {})`.
    - With `stream`, the stream filter is fixed and hidden. The output and direction filters live in component state, not the URL. The table's name is `Sessions of {stream}`.
    - Kick and its confirm are unchanged. Without `stream`, it behaves exactly as before.
  - **`StreamSessions({ name })`** is a flush `Card` titled `Sessions` holding `<SessionTable stream={name}/>`, for viewers and editors (inventory item 5).
    - Under the title, `p.text-secondary`: `This page's own player is one of these sessions.` (the always-on preview, H5).
  - **`StreamEvents({ name })`** (inventory item 6) is a `Card` titled `Recent events`.
    - It shows `useLiveFeed().recent` filtered to `e.stream === name` and to the families `stream.`, `input.` and `push.`, at most 20, newest first. It opens no feed of its own.
    - **Each row:** `summaryOf(e)`, and `time[dateTime]` showing `formatAgo` (Task 8) with the exact time in `title`.
    - **The note:** `Since this console tab opened.`, plus `This tab's Events filter applies here too.` when the feed's `filter` is not `['*']`.
    - **Empty:** `Nothing yet since this tab opened.`.
    - **The token role:** it is not rendered (that role has no feed and no stream page).
  - **The page:** the row `div.row.row-cards` (`col-xl-7` `StreamSessions`, `col-xl-5` `StreamEvents`) goes between `ConfigView` and the documents card.
  - **Step 1** adds:
    - `SessionTable.test`: `with stream, the stream filter is fixed and hidden, and the URL is not written`, and `the stream page's fixed-stream table keeps its card header filters`;
    - `StreamEvents.test`: `only this stream's stream, input and push events, newest first, at most 20`, and `the filter note shows when the tab's filter is not every family`;
    - `StreamDetail.test`: `Sessions and Recent events come after the configuration and before the documents`.
  - **README:** the Stream row gains "Then its sessions (its own player among them) and recent events."
  - **CHANGELOG `### Added`:** "**The stream page** lists its sessions and its recent events."
  - **The gates.** Step 2's `G-unit` list adds `src/features/streams/StreamEvents.test.tsx` and `src/pages/StreamDetail.test.tsx`. Its `G-e2e` already runs `e2e/sessions.spec.ts`, and adds `e2e/streams.spec.ts`, since the stream page changes.
- **Task 11:** the Assets image preview (inventory item 14) reuses Task 8d's `AssetPreview`.
- **Task 13:**
  - The Step 5 screens add `stream editor (top, Inputs, the review step with its diff, Transcoder, a 422)` after `new stream`, and `streams list with an Exhausted row`.
  - The narrow list adds `the stream editor` and `the review step`.
- **Hand-over H3.** Its last bullet, "The stream page puts the player and a Now card above its tabs", is replaced by the bullets below. Each amends a line of the server plan's R-CN13 (`docs/superpowers/plans/2026-12-07-m6b-console.md`, from line 311), so the server plan no longer describes a partial form and a JSON tab:
  - **R-CN13's page table, Stream detail:** "`/streams/{n}` (ETag), `/resolved`, `/status`, `/thumbnail.jpg`, `/me`'s `endpoints` (the listener warnings), `PUT` with `If-Match` (Disable and Enable), `DELETE` with `If-Match`, `/sessions?stream=` (every direction: Kick publisher and the Sessions card), and the event feed's events of the stream (the Recent events card, from the feed the console already reads)." Server change: none.
  - **R-CN13's page table, Streams:** add "Exhausted and Degraded are derived in the console from `Status` (the last error's `input N:` prefix seen across reads, `active_input`, and `transcoder.encoder_fallbacks`). The per-input state of server v2.0.1 replaces the derivation." Server change: none for v2.0.0.
  - **A new row, Stream editor (`#/streams/<name>/edit`):** "`/streams/{n}` (ETag), `/resolved`, `/streams` (the templates in use, for the template list), `/me`'s `endpoints`, `/assets` and `/assets/{name}` (watermark images and fonts, and the image preview); `PUT` with `If-Match`; `POST /reload` (409)." Server change: none.
  - **New stream:** "The same editor page. `GET /streams/{n}` and `GET /streams/{n}/status` (both must be 404) at the first press of Save and again at the second, then `PUT`."
  - **R-CN13's "Stream editing" bullet** is replaced by: "One editor page per stream, with a control for every field of `Stream`, grouped in sections with a section nav; New stream uses the same page. The controls edit a local draft as typed (lists are rows, so empty or repeated names are held while typing); nothing is checked until Save. Save has two steps, as in v1. The first press checks the whole draft (the client's checks mirror `spec.Validate` and the edit-time `Check` rules it can know) and shows every error on its control and in a summary at the top, sending nothing; with no error it shows a review: what changes per section, what should happen (from `spec.Diff`'s classes), the inheritance confirms, and a diff of the stored document against the one to send, secrets shown as `xxxxx` when kept and `(replaced)` when new, and a typed URL shown no more than the server would show it after the save (its `redact.URL` rules, stream keys included); the 412 merge view hides them the same way. The second press, Confirm save, sends the PUT with If-Match. A 422 is placed on its control (a header on its row, an edit-time transcoder or watermark check on its card); what has no control stays in the summary and the banner. Advanced (JSON) is an editing mode of the same page, with the same checks (types included) and the same review; a JSON-only edit counts as unsaved for the leave guard. Secrets (the SRT passphrase, URL credentials and stream keys, header values) are write-only: `xxxxx` with Replace and Keep." The sentences "Units it has no field for (`transcode`, `layout`, `push`, `headers`) are written back as loaded", "The JSON tab goes through the same confirm" and "The JSON tab enforces the same refusal and the same confirms" go.
  - **R-CN13's "Saving" bullet:**
    - "422 lists every error, and marks each form field an error names" becomes "422: each error is shown on its control and in the summary, and the banner lists the rest."
    - The stop-inheriting and template confirms are part of the review step, not separate dialogs.
    - Its toast line adds: "Saving a stream that was disabled and stays disabled reads `Saved: the stream stays disabled.` (the server answers `stopped` for any change to a disabled stream)."
  - **Enable and Disable:** "The stream page has Disable and Enable for editors: a `PUT` of the raw record with `disabled` set or removed, with `If-Match` and a confirm. Enable shows the server's 422 (its edit-time `Check`) in the dialog."
  - **R-CN13's Step 3 (line 1601):** "A viewer sees Overview and Document" becomes "A viewer sees the configuration cards and the documents."
  - **The server's API descriptions should be corrected** (`api/docs`, from the Go comments). They state defaults that are not what runs:
    - audio `channels` 0 runs as 2 (stereo), and `sample_rate` 0 as 48000 Hz;
    - `max_bitrate_kbps` 0 runs as the rung's bitrate, and `encoder` "" as x264;
    - `b_frames`' "0 means none" is wrong: 0 is the encoder's default of 2, and -1 is none.

    The console words the values as they run (Task 8's `values.ts`), so it does not depend on the fix.
- **The Self-review's spec coverage table** gains four rows:
  - "The stream page shows the whole configuration (2026-12-14)" → 8, 10.
  - "Stream health: last error, uptime, inputs, pushes, Exhausted and Degraded on the list and the page (2026-12-15)" → 8a.
  - "One stream editor for every field, New stream included (2026-12-14)" → 8b, 8c, 8d.
  - "The editor checks at Save only, and Save has two steps with a diff (2026-12-15)" → 8b.

---

## Part 2. New tasks inserted after Task 8a

### Task 8b: The stream editor page: a local draft, checks at Save, and a two-step Save with a diff

Editing gets its own page: `#/streams/<name>/edit`, which New stream (`#/new-stream`) also uses. The page has:

- section cards with a section nav;
- each unit's inheritance mark, with **Reset to template**;
- **Advanced (JSON)**, an editing mode of the same page.

**The editing model (the user, 2026-12-15): "it is simply a text editor; verify when Save is pressed."**

- **The draft is local.** Every control writes it as typed.
  - Lists (inputs, header rows, pushes, renditions) are arrays of rows with their own ids. An empty, half-typed or repeated name is held as it is, and two rows never merge or drop.
  - Number fields are text inputs (`type="text" inputMode="numeric"`) holding the text typed.
- **Nothing is checked while typing.** Nothing is trimmed, parsed, normalised, merged or dropped either. Add buttons are never disabled: the limits are Save checks.
- **The checks run when Save is pressed**, on the whole draft:
  - every error is shown next to its control and in a summary at the top, and nothing is sent while any remains;
  - editing a control clears that control's own error and its summary line, and nothing else is checked again until the next Save;
  - the server's 422 errors are then placed on the same controls.
- **Explicit choices still act at once**, because they are not typing: Reset to template, Undo reset, Remove, Move, a Copy switch or a watermark kind that hides other fields, a quality preset that fills two fields.
- **Facts about the server are shown live**, because they check nothing the user typed: the listener warning beside an output switch that is on, and the template's values for an inherited unit.

**Two-step Save (the user, 2026-12-15, as in v1).**

1. The first press of **Save** runs the checks. With none failing, it shows a **review step**. Nothing is sent yet. The review holds:
   - what changes, per section;
   - what should happen;
   - the inheritance confirms, when the save writes or drops an inherited unit, or changes the template;
   - the warnings;
   - a diff of the stored document against the document to be sent, in the console's `DiffView` (`@codemirror/merge`, which Config's apply review and the 412 merge already use).
2. The second press, **Confirm save**, sends `PUT` with `If-Match`. Then today's outcome, 412 merge, 409 and 422 flows run. A 422 returns to the form, with the errors on their controls.
3. **Back to edit** leaves the draft untouched.
4. A Save with no change says `Nothing to save.` and sends nothing.

The same two steps apply to New stream (its diff is against an empty document) and to Advanced (JSON).

**The split.** This task builds:

- the page, the draft, the checks, the review and Advanced (JSON);
- the sections General, Inputs (the rows: URL, start limit, move, remove, add), Tracks and language, and Outputs.

The later tasks add:

- **Task 8c:** Play protection, each input's advanced options (program, PIDs, headers), Push destinations, Recording (DVR) and Thumbnail;
- **Task 8d:** Transcoder and Watermark.

Until then, those parts show their read-only card through `Pending`, with the line `Edit these in Advanced (JSON) for now.` The draft keeps their values untouched.

**Files:**

- Create:
  - The draft and the checks: `src/features/streams/editor/{draft.ts,draft.test.ts,fields.ts,fields.test.ts,validate.ts,validate.test.ts,effective.ts,effective.test.ts,review.ts,review.test.ts,model.ts,model.test.tsx,create.ts,create.test.ts}`.
  - The page parts: `editor/{EditorPage.tsx,EditorPage.test.tsx,SectionNav.tsx,SectionNav.test.tsx,SaveBar.tsx,ErrorSummary.tsx,ErrorSummary.test.tsx,ReviewStep.tsx,ReviewStep.test.tsx,UnitHead.tsx,UnitHead.test.tsx}`.
  - The sections: `editor/sections/{General,Inputs,Tracks,Outputs,Pending}.tsx` with `editor/sections/sections.test.tsx`. (`Advanced.tsx` is moved, not created; below.)
  - `src/styles/editor.css` and `e2e/stream-editor.spec.ts`.
- Modify:
  - `src/pages/StreamEdit.tsx` (rewritten onto `EditorPage`) with `StreamEdit.test.tsx`; `src/pages/StreamNew.tsx` (a thin wrapper on `EditorPage`) with `StreamNew.test.tsx`; `src/pages/StreamDetail.test.tsx` (the per-card Edit links).
  - `src/features/streams/SaveFlow.tsx`: `useStreamEditor` holds a `Draft`, its steps become `idle | review | conflict | reload`, and `internals.put` takes the `Against` it saves against (below). `EditorDialogs` keeps the conflict and the reload dialogs; the template and stop-inheriting dialogs become part of the review. `EditorBar` is deleted: its parts move into `SaveBar`.
  - `src/features/streams/JsonTab.tsx` is moved with `git mv` to `src/features/streams/editor/sections/Advanced.tsx`, its component renamed `AdvancedSection` and taking a model. `parseDoc` moves with it. This is its only home.
  - `src/features/streams/actions.ts` and `actions.test.ts`: `fieldOf` reads a header's `["Name"]`, and `outcomeText` is added.
  - `src/features/streams/ConflictDialog.tsx` and `ConflictDialog.test.tsx`: both sides of the 412 merge view go through `reviewDoc` (below).
  - `src/lib/redact.ts` and `redact.test.ts`: `redactTyped`, the server's stricter rules for a URL typed in the editor (below).
  - `src/features/streams/config/ConfigView.tsx` and its test (the per-card Edit links).
  - The shared components:
    - `src/ui/Segmented.tsx` and `Segmented.test.tsx`: `error`;
    - `src/ui/Card.tsx` and `Card.test.tsx`: `titleRef` and `focusableTitle`;
    - `src/ui/icons.tsx` and `icons.test.tsx`: `arrow-up` and `arrow-down`, drawn from Tabler Icons 3.54.0 as in Task 8.
  - `e2e/streams.spec.ts`, `e2e/leave-guard.spec.ts`, `e2e/deep-links.spec.ts` and `e2e/a11y.spec.ts`.
  - `README.md` and `CHANGELOG.md`.
- Delete:
  - `src/features/streams/StreamForm.tsx` and `StreamForm.test.tsx`. Their cases move into `sections.test.tsx` and `EditorPage.test.tsx`, and those for later sections into Tasks 8c and 8d. `REBUILD_HINT`, `RebuildHint` and `MAX_INPUTS` move to `editor/fields.ts`.
  - `cleanNew` (in `StreamNew.tsx`): nothing is dropped at Save any more (below).

**Interfaces:**

- **Consumes:**
  - from Task 8's `config/`: `SECTIONS`, `SectionId`, `FIELD_PATHS`, `sectionOf`, `OUTPUT_HINT`, `listenerGap`, `LISTENER_REFUSED`, `formatLeaf` and `ConfigView`'s cards (for the parts not built yet);
  - from `SaveFlow.tsx` (reworked): `useStreamEditor`, `EditorDialogs` and `StreamEditor`; and `ConflictDialog`;
  - from `inherit.ts`: `planSave`, `templateLines`, `stopInheritingText`, `protectionLost`, `inheritedUnits`, `unitValue`, `writes`, `clone`, `canonical`, `sameDoc` and `changedKeys`;
  - from `actions.ts`: `saveStream`, `errorsByField`, `fieldOf`, `validName`, `NAME_RULE` and `OUTCOME_TEXT`;
  - `useLeaveGuard`, `peekRescue` and `dropRescue`;
  - from Task 3: `Field`, `Card`, `PageHeader`, `Button`, `Segmented`, `EmptyState`, `ErrorBanner` and `Icon`; `CodeEditor` and `DiffView` (both lazy);
  - `useStream`, `useResolved`, `useStreams`, `useSession().endpoints` and `useCan`; `MASK`, `redactUrl` and (new here) `redactTyped`.

- **`editor/draft.ts`: the local draft.**

  ```ts
  export type RowId = string;   // 'r1', 'r2', … from a module counter; never sent, never stored
  export interface HeaderRow { id: RowId; name: string; value: string }   // value MASK: keep the stored value
  export interface InputRow  { id: RowId; url: string; timeout: string; program: string; pids: string; headers: HeaderRow[] }
  export interface PushRow   { id: RowId; url: string }
  export interface RungRow   { id: RowId; label: string; copy: boolean; height: string; bitrate: string; peak: string;
                               encoder: string; preset: string; bframes: string; noFallback: boolean }
  export interface Draft {
    name: string; template: string; disabled: boolean;
    // A unit key that is absent is not written (inherited, or left out without a template).
    inputs?: InputRow[];
    layout?: ('video' | 'audio')[];
    audio_language?: string;
    outputs?: { hls: boolean; dash: boolean; httpts: boolean; rtmp: boolean; rtsp: boolean; srt: boolean;
                play_auth: boolean; srt_passphrase: string; push: PushRow[] };
    renditions?: RungRow[];
    audio?: { copy: boolean; bitrate: string; channels: string; sample_rate: string };
    watermark?: { text: string; image: string; font: string; position: string; opacity: string; size: string; time_zone: string };
    dvr?: { retention: string; max_size: string };
    thumbnail?: { interval: string; height: string; quality: string };
  }
  ```

  - **`fromDoc(doc: Stream): Draft`.**
    - Each number becomes its decimal text, and 0 or absent becomes `''`. `b_frames` -1 becomes `'-1'`.
    - Each list item becomes a row with a new id. A `headers` object becomes rows in its key order.
    - A unit the document writes is present, and one it leaves out is absent.
  - **`toDoc(d: Draft, base: Stream): Stream`.** It is total and keeps every row. `base` is the model's base (the stored raw record, or `{}` for a new stream), and every caller passes it: `prepare`, `shown`, `Pending`, `toJson` and the JSON-mode dirty check.
    - `''` leaves its key out (except `audio_language`, below); a text that is a decimal integer (`/^-?\d+$/`) becomes a number. Any other text is kept as the string, so Advanced (JSON) can show it. It is never sent: in the form `rowChecks` refuse it, and in JSON the type checks of `save()` do (below).
    - `false` leaves its key out.
    - **`audio_language` is a text unit, and `""` is one of its values.** The server keeps it as `*string` and stores a non-nil `""` (`internal/spec/spec.go`), and `spec/resolve.go` inherits it only when it is nil. So under a template, `audio_language: ""` means "not declared, and not the template's". The rule, like `layout`'s:
      - a present `audio_language` is written as its text, `""` included, when the draft has a template;
      - without a template, `""` leaves the key out (there is nothing to stop inheriting), unless `base.audio_language === ''`: a stored `""` is written back as stored, so a save with no change still says `Nothing to save.`;
      - an absent unit leaves the key out, as every unit does.
    - A present object unit whose fields are all empty is written as `{}`, the unit's off value. `inputs` with no rows leaves the key out (the schema: "absent or empty, the template's"). `renditions` with no rows writes `renditions: []`, the off value.
    - **One rule for a unit at its off value with no template** (review round 6, m2). Each unit has an off value: `layout` both tracks (`[video, audio]`), `audio_language` `""`, `outputs`, `transcode.audio`, `transcode.watermark`, `dvr` and `thumbnail` `{}`, and `renditions` `[]`. Under a template the off value is written, because it stops inheriting. **With no template there is nothing to stop inheriting**, so a present unit at its off value leaves its key out, **unless the base stores that unit at its off value too**: then it is written back as stored, so a save with no change still says `Nothing to save.`. So, with no template, `HLS` turned on then off, or `Keep for (hours)` typed then cleared, writes nothing, and a stored `outputs: {}` is written back. `layout` and `audio_language` follow this same rule (it replaces their own wording above and in the field table).
    - The three transcode units are written under one `transcode` object, which is left out when all three are.
    - Header rows become an object in row order. Two rows with the same exact name can't both be held, so `toDoc` is used for the server only after the checks refuse such rows (below).
  - **`settle(d: Draft, base: Stream): Draft`** applies `toDoc`'s unit rules to the draft itself, and nothing else: a present `inputs` with no rows becomes absent, and with no template a unit at its off value becomes absent unless the base stores it at its off value (the rule above). Rows, their order, their ids and their text are untouched, so a repeated header row is still seen.
  - **`sameDraft(a, b, base): boolean`** compares `settle(a, base)` with `settle(b, base)`, without their ids. `dirty` and the nav's `edited` marks use it, never `toDoc`, so no repeated header row can hide a change, and the status and Save never disagree: a draft that differs from the base only by a unit at its off value with no template is not dirty, and Save says `Nothing to save.`
  - **Unit helpers:**
    - `unitOf(d: Draft, unit: Unit)`;
    - `setUnitDraft(d, unit, v | undefined)`, where `undefined` makes the unit not written;
    - `unitFromDoc(doc: Stream, unit: Unit)`, which is `fromDoc` for one unit, used for seeding.
  - **Draft keys.** Every error and warning is keyed by the 422 notation, with each list index replaced by `@{rowId}`:
    - `inputs.@r3.url`;
    - `inputs.@r3.headers.@r9.name` and `inputs.@r3.headers.@r9.value`;
    - `outputs.push.@r5.url`;
    - `transcode.renditions.@r7.height`;
    - unit and list roots as they are (`inputs`, `transcode`, `transcode.watermark`).

    So an error stays with its row through a move or a remove above it.
  - **A removed row takes its errors with it** (review round 6). **Remove** (an input, a header row, a push, a rung) drops every error and warning whose key is the row's key or starts with it and a `.` (`inputs.@r9`, `inputs.@r9.url`, `inputs.@r9.headers.@r12.name`), in the same state update as the draft. The summary and the nav's counts are read from `errors`, so they never point at a control that is gone. The list root's own error (`inputs`, such as `At most 8 inputs.`) stays until the next Save.
  - **`prepare(d: Draft, ctx: CheckContext): Prepared`**, where `Prepared` is `{ doc: Stream; rows: RowMap; errors: Record<string, string>; warnings: Record<string, string> }`, and `RowMap` is `{ inputs: RowId[]; headers: RowId[][]; pushes: RowId[]; rungs: RowId[] }` (the row ids in the document's order). It runs:
    1. `rowChecks(d)`: what a document can't carry. These are a number field whose text is not an integer, and a header row whose name is empty or repeated within its input (ASCII case ignored);
    2. `doc = toDoc(d, ctx.base)`;
    3. `validate(doc, ctx)` and `warnings(doc, ctx)`, both keyed by index paths;
    4. `toKey(path, rows, d)` to turn every index path into a draft key.
  - **`toKey(path, rows, d)`:**
    - `inputs.2.url` uses `rows.inputs[2]`;
    - `inputs.0.headers.Host` names a header: it goes to that input's first row whose name equals `Host` exactly, else with its case ignored, as `….name`;
    - a path no row matches stays as it is. It shows in the summary (and the banner, for a 422).
  - **Row identity in the UI.** React keys are row ids. A row's DOM (a `details`' open state, the focus inside it) moves with the row, and nothing in a row keeps state about its values.

- **`actions.ts`, `fieldOf`.**
  - `FIELD_RE` also takes an optional `\["(?:[^"\\]|\\.)*"\]` after a segment. The server writes a header's field as `inputs[0].headers["Host"]` (`spec.HeaderFieldIn`), in Validate's errors and in Unmask's refusals alike.
  - `fieldOf` turns it into `inputs.0.headers.Host`, the name unquoted. Header names are RFC 9110 tokens, so they hold no quote or backslash; they may hold a `.`, which is why `editorFields` lists the exact path.
  - A name that is not a token is written by the server as `inputs[0].headers` alone, which `fieldOf` already reads.

- **`actions.ts`, `outcomeText(applied: Applied, before: Stream, after: Stream): string`.** The server answers `stopped` for any change to a disabled stream (`stream.Manager`: `case st.sp.Disabled: st.act, st.applied = actSet, appliedStopped`, `internal/stream/manager.go:440–442`). So:
  - when `before.disabled === true`, `after.disabled === true` and `applied === 'stopped'`, it returns `Saved: the stream stays disabled.`;
  - otherwise `OUTCOME_TEXT[applied]`.

  `StateAction`'s Disable keeps `OUTCOME_TEXT` (`Disabled: the stream stopped`), since its `before` is enabled. The create of a disabled stream answers `created`, as today.

- **`SaveFlow.tsx`, `useStreamEditor`, reworked.** It keeps its rules:
  - the draft follows the stored record while clean;
  - the leave guard and its rescue;
  - If-Match, the 412 merge, the 409 `config_changed` with Reload from disk.

  With these changes:
  - **The draft.** It holds a `Draft`: `draft` and `setDraft` replace `doc` and `setDoc`.
    - While clean, the draft is `fromDoc(raw)`, memoised on `raw`, so the row ids do not change between renders.
    - It also holds `surface` (`'form' | 'json'`) and `json` (below; `jsonText` is `json.text`), which its rescue already carries, so `dirty` can read them.
    - **`dirty` in the form** is `!sameDraft(draft, fromDoc(base), base)`.
    - **The JSON surface has its own pin** (review round 6, I1). While editing as JSON the draft does not change (only `toForm()` writes it back), so the text needs the `{ base, etag }` it was written against, as the form's edit has. `useStreamEditor` holds `json: { text: string; base: Stream; etag: string } | null` (null in the form):
      - **`toJson()`** takes the pin from the form's current edit: the pinned `{ base, etag }` when the form is dirty, else `{ base: raw, etag }`. The text is `toDoc(draft, pin.base)` pretty-printed.
      - **`setJsonText(t)`** writes only the text, and keeps the pin.
      - **Clean JSON follows the stored record**, as today's JsonTab does ("A change from outside … replaces the text"). The JSON is clean when the text parses and `sameDoc(parsed, json.base)`. An effect keyed on the stored `etag` (which moves on a refetch at window focus, and on the live feed's invalidation of `['stream', name]`) does this: when the JSON is clean and `etag !== json.etag`, the text becomes `raw` pretty-printed and the pin becomes `{ base: raw, etag }`. So a clean JSON view is never dirty by itself, and a JSON edit begun after the record moved is pinned to the record it was begun on, at its first keystroke.
      - **Dirty JSON keeps its pin.** The text is not replaced, `behind` is `etag !== json.etag` (as the form's is), and **Confirm save** sends `json.etag` as If-Match, so another editor's save in between meets the 412 merge rather than being reverted.
      - **`save()` in JSON** judges against `{ base: json.base, etag: json.etag, resolved }`, so `Review.at`, `Review.before`, the change lines and the If-Match all use the pin.
      - **`toForm()`** carries the pin into the form's edit (`{ base: json.base, etag: json.etag, draft: fromDoc(parsed) }`). If that draft equals its base, the form's usual rule unpins it.
      - **After a 412 in JSON**, **Overwrite with mine** moves the JSON pin onto the fresh stored record and keeps the text; **Discard mine** and **Reload from disk** return to the form with the stored record. After a successful save the page returns to the form and `json` is null.
    - **`dirty` in Advanced (JSON)** is read from the text against the pin: true when `jsonText` does not parse, or when `!sameDoc(parsed, json.base)`.
      - `toJson()` writes `toDoc(draft, pin.base)` into the text, so every form edit a save would carry is in it. A draft edit the document can't carry (a unit at its off value with no template) is not a change to save, and counting it would say `Unsaved changes` where Save says `Nothing to save.`.
      - So a JSON-only edit is dirty. The status reads `Unsaved changes in Advanced (JSON)`, **Discard changes** shows, and the leave guard asks and rescues `{ base: json.base, etag: json.etag, draft, surface: 'json', jsonText }`: the pin the text was written against, not the latest record. Restoring it restores the page in JSON with the text as typed and that pin, so the restored save meets the 412 merge if the record moved meanwhile.
      - A parse error is dirty too, so **Discard changes** is there whenever Save and Back to the form refuse.
      - New stream's `dirty` follows the same two rules, against its first draft (`sameDraft(draft, initial, {})`, or `sameDoc(parsed, toDoc(initial, {}))` in JSON). It has no stored record to follow, so its JSON pin is `{ base: {}, etag: '' }` and never moves.
    - The rescue holds `{ base, etag, draft, surface, jsonText }`, where `base` and `etag` are the pin of the surface in use.
  - **The steps** are `{ kind: 'idle' } | { kind: 'review'; review: Review } | { kind: 'conflict'; … } | { kind: 'reload' }`. The `template` and `inherit` steps are removed: what they asked is in the review.
  - **`internals.put(doc: Stream, at: Against)`** takes the `Against` (`{ base, etag, resolved }`) the save was judged against, sends `at.etag` as If-Match, and toasts `outcomeText(applied, at.base, doc)`. `at.base` is the record the save was made against (the fresh one after Overwrite).
    - On success the draft resets to the refetched record, so a stored passphrase comes back as `xxxxx`, and the step returns to `idle`.
  - **The 412 merge view hides typed secrets as the review does.** `ConflictDialog` gains `known: ReadonlySet<string>` and shows `prettyDoc(reviewDoc(stored, known))` against `prettyDoc(reviewDoc(mine, known))`, where `known` is `knownUrls(stored, base, resolved)` (`review.ts`). Today it shows `mine` as it is, so a typed passphrase, header value or stream key would show in clear a moment after the review hid it. Its text and buttons are unchanged.
  - **After a 412, Overwrite with mine** fetches a fresh `/resolved`, moves the base and the ETag onto the fresh stored record (rows and their ids are kept), and opens the **review again** against that record. The user sees the new diff, and Confirm save sends it.
  - **Discard mine** and **Reload from disk** reset the draft as today.

- **`editor/effective.ts`.** The server judges the rules across units on the **resolved** stream (Unmask and Validate in `internal/server/apply.go` take the stream as the template resolves it). The client does the same, on `toDoc(draft, base)`:
  - `export interface CheckContext { isNew: boolean; base: Stream; resolved: Stream | undefined }`.
  - `effectiveUnit(doc, ctx, unit): { known: true; value: unknown } | { known: false }`, in this order:
    1. the draft writes the unit (`writes(doc, unit)`): known, the draft's value;
    2. the draft has no template: known, absent;
    3. `ctx.resolved` is unset, or the draft's template differs from the base's (`(ctx.base.template ?? '') !== (doc.template ?? '')`): unknown. That covers a new stream with a template typed (its template is not read), and an edit that changes the template;
    4. the base writes the unit, and the draft does not: unknown. `/resolved` fills only the units the stored stream leaves out (`domain.ResolveStream`, `internal/config/document.go:315`). So it still holds the stream's own value, while after the save the stream inherits the template's, which the console has not read. That is the state after **Reset to template**, or after removing the last input or rung;
    5. otherwise (the base inherits it too): known, `unitValue(ctx.resolved, unit)`.
  - `storedInputUrls(ctx): string[]` is `ctx.resolved?.inputs?.map((i) => i.url) ?? []`, in the masked form the API sends. The inputs' mask-count warning uses it, and Task 8c's header rules.
  - Task 8c adds `storedPassphrase`, `storedPushUrls` and `storedHeader`.

- **`editor/validate.ts`.** All of it runs at Save, never while typing.
  - `validate(doc: Stream, ctx: CheckContext): Record<string, string>` gives the client checks, keyed by the 422 path notation (`inputs.0.url`).
  - `warnings(doc: Stream, ctx: CheckContext): Record<string, string>` gives the warnings, keyed the same way.
    - A warning never blocks and is never an error (no `aria-invalid`).
    - It shows in the review under `Check these`, and under its control as `p.text-warning` with the `warn` icon (words, not colour alone) after Back to edit.
  - **What is checked where.** Every check mirrors a server rule (the field tables give the file):
    - **Checked at every save** (`spec.Validate`, `internal/spec/validate.go`), enabled or disabled: the shapes and ranges of each unit, plus the rules across units.
    - **Checked at edit time only for a stream the edit starts or changes** (`stream.Manager`'s `judge` → `Check`, `internal/stream/manager.go:455–461` and `internal/stream/env.go`). These are the listeners, the VOD mounts, the transcoder's own checks (`transcode.New`) and the thumbnail's.
      - A disabled stream is not judged: it saves, and `Check` runs when it is enabled, where `StateAction` shows the refusal (Task 8).
      - The client mirrors the knowable ones (ranges, presets, text), and leaves the rest (listeners as a live note, assets, mounts, claims, a transcoder that is not configured) to the server's 422.
  - **Rules across units** (audio language and layout, 1 to 8 inputs; in 8d, the ladder rules) read `effectiveUnit` for every unit they involve. When any of them is unknown, the check is skipped and left to the server's 422.
  - **Masks are judged as the server judges them.** A URL is not judged for its mask; the server's refusal lands on the control. Task 8c adds the passphrase and headers.
  - **Rows whose URLs show the same.** The server gives masked URLs their stored secrets by masked form and in stored order (`spec.KeepSecrets`, `internal/spec/unmask.go:48–81`): one distinct stored value goes to every mask of its form; n distinct values go to exactly n masks, in order; any other count is refused. The client sees only masked forms, so it can't tell two distinct stored values from one, and it warns rather than refuses.

    `warnings` gives two warnings, from one helper that Task 8c reuses for pushes: `maskCountWarnings(sent: string[], stored: string[], words: { row: (i: number) => string; secret: 'secret' | 'key' }): Record<number, string>` (keyed by row index):
    - **Order:** on each row whose URL contains `xxxxx` and equals another row's (row j): `{row(j)} shows the same URL. The server gives their stored {secret}s back in order, so moving one past the other swaps them: after such a move, type each one's {secret} again.` For inputs, `row(j)` is `Input {j+1}` and `{secret}` is `secret`.
    - **Count:** when the draft has fewer masks of a form than `storedInputUrls(ctx)` has of it, and at least one, each remaining row of that form gets `This URL showed {k} times when loaded. If they were different {secret}s, the server can't tell which one this is and refuses it: type this one's {secret} again.` That is the state after removing one of two inputs that show the same masked URL: with two distinct stored values and one mask, `KeepSecrets` refuses (`internal/spec/unmask.go:67–77`).

- **`editor/fields.ts`:**
  - `export interface FieldSpec { path: string; section: SectionId; label: string; control: 'text' | 'mono' | 'number' | 'switch' | 'select' | 'segmented' | 'radios' | 'secret' | 'list' | 'kv' | 'datalist'; unit: Unit | null; secret?: 'mask' | 'url'; task: '8b' | '8c' | '8d' }`.
  - `export const FIELD_SPECS: readonly FieldSpec[]` holds one entry per `FIELD_PATHS` path, as the field tables of this task, 8c and 8d say. `task` says which task builds its control. Until 8c and 8d, their entries render through `Pending`.
  - `editorFields(doc: Stream): string[]` replaces `formFields`, so `errorsByField` puts each 422 error on its control, or else on its nearest unit. It returns:
    - every path, with list indexes expanded for the document's lengths (`inputs.{i}.url` … `inputs.{i}.headers`, `outputs.push.{i}.url`, `transcode.renditions.{i}.{key}`);
    - `inputs.{i}.headers.{name}` for each header name of the document (exact case);
    - each row's root (`inputs.{i}`, `outputs.push.{i}`, `transcode.renditions.{i}`, shown on the row);
    - every unit and list root: `inputs`, `layout`, `outputs`, `outputs.push`, `transcode`, `transcode.renditions`, `transcode.audio`, `transcode.watermark`, `dvr` and `thumbnail`.
  - **Where `transcode` errors go.** `placeCheck(path, text)` is applied after `fieldOf`. It refines the server's edit-time `Check` errors, which come as `stream "cam1": check: transcode: …` (`editError.Error` is `stream %q: %s`, and `invalid` trims Check's `stream: `; `internal/stream/claims.go:39,49`) and reach `fieldOf` as plain `transcode`:
    - a `transcode` error whose text contains `watermark:` or `cannot carry it` goes to `transcode.watermark`;
    - one whose text contains `thumbnail:` goes to `thumbnail`. On a stream that encodes, Check passes the thumbnail into `transcode.New` before its own thumbnail check, so a bad thumbnail arrives as `check: transcode: transcode: new: thumbnail: …` (`internal/stream/env.go:254–271`, `internal/transcode/transcode.go:452`);
    - any other stays on `transcode`, shown at the top of the Transcoder card (Task 8d). Until 8d, `Pending` shows it on the stand-in card.
  - `export const REBUILD_HINT`, `RebuildHint`, and the server's `internal/spec` limits: `MAX_INPUTS = 8`, `MAX_PUSHES = 8`, `MAX_RENDITIONS = 8`, `MAX_HEADERS = 16`, `MAX_PIDS = 32` and `MAX_TIMEOUT_SEC = 300`.

- **`editor/review.ts`: what the review shows.** All pure.
  - **`knownUrls(...docs: (Stream | null | undefined)[]): ReadonlySet<string>`** collects every input URL and push URL of the documents the API sent: the base, `/resolved`, and after a 412 the fresh stored record. Those are the server's redacted forms (`redact.URL`), safe to show as they are.
  - **`reviewDoc(doc: Stream, known: ReadonlySet<string>): Stream`: no secret is ever shown.**
    - `outputs.srt_passphrase`: `xxxxx` stays; any other non-empty value becomes `(replaced)`.
    - Each header value: `xxxxx` stays; any other value becomes `(replaced)`.
    - An input or push URL in `known` is unchanged. Any other URL was typed: it becomes `redactTyped(url)`, followed by ` (replaced)` when that differs from `url`.

    The stored side goes through it too, and comes back unchanged.
  - **`redactTyped(url: string): string`** is in `src/lib/redact.ts`, beside `redactUrl`, with its own tests.
    - **Why a second function.** `redactUrl` is a second layer for text the server has already redacted, and its doc says it "does not cut a publish stream key". A URL typed in the editor has not been through the server, so the review needs the server's stricter rules (`internal/redact/redact.go`, `URL`).
    - **What it does.** It runs `redactUrl`, then ports three of the server's rules:
      - **rule 5, the RTMP stream key.** For the RTMP family (`rtmp`, `rtmps`, `rtmp+insecure`, `rtmps+insecure`, any case), the last path segment (before `?` and `#`) is cut as the server's `streamKey` cuts it, ported exactly (`internal/redact/redact.go`): a segment that **is** `xxxxx`, or `=xxxxx`, is left as it is; any other is cut as `RTMPKey` cuts it, its first 2 characters (runes) then `xxxxx`, or `xxxxx` alone when it has 2 characters or fewer. So a stored `abxxxxx` comes back as `abxxxxx` (`RTMPKey` is idempotent on it), and a typed key `S3cretKeyxxxxx` reads `S3xxxxx`. No segment is left whole for merely ending in `xxxxx`.
      - **rule 4, a publish resource's key.** In a `streamid` query value, or a fragment that starts with `#!::`, raw or percent-escaped and read decoded: after `read:` or `publish:`, the resource (to the first `:` or `?`) has its last `/`-segment cut the same way; after `#!::` with a pair `m` whose value starts with `publish` (any case), each `r` value's last segment is cut the same way. Everything after a MediaMTX third colon is already masked by `redactUrl`.
      - **rule 6, no authority.** A URL that starts with a network scheme (`rtmp`, `rtmps`, `rtsp`, `rtsps`, `srt`, `udp`, `http`, `https`, `copy`, `file` and the `+insecure` forms; `redact.NetworkScheme`) then `:`, **whose rest after that `:` is not empty and does not start with `//`, `?` or `#`** (the server's `noAuthority` tests only the first characters of the rest), becomes `{scheme}:xxxxx`. So `rtsp:/user:pw@h/x` and `rtsp:/user:pw@h/x?a=1` both read `rtsp:xxxxx`.
      - **Nested URLs** (the server's nested-URL paragraph). In each query piece (between `&`), in the path and in the fragment, a text that starts with a scheme and `://` runs to the end of that part, and is a nested URL:
        - **written as it is**, it is replaced in place by `redactTyped` of itself (so `http://gw/f?url=rtmp://h/live/key` reads `http://gw/f?url=rtmp://h/live/kexxxxx`), down to 8 levels; one nested deeper is hidden whole;
        - **percent-escaped** (its scheme or `://` shows only once the part is decoded), with a network or RTMP-family scheme, it is hidden whole: the text after the last `/` or `=` before it, to the end of the part, becomes `xxxxx` (`?url=rtmp%3A%2F%2Fh%2Flive%2Fkey` reads `?url=xxxxx`). The server hides it whole only when the decoded URL has something to hide; the console hides it always, which hides more, never less.
    - **When unsure it hides more.** A URL with one of those schemes that `new URL` can't parse becomes `{scheme}://xxxxx`.
    - So the review never shows more of a typed URL than the server shows of it after the save. Its tests hold each rule at the cases above.
  - **`prettyDoc(doc: Stream): string`** is `canonical` key order, pretty-printed with 2 spaces, so the diff shows changes, not key order.
  - **`changeLines(base: Stream, doc: Stream, known: ReadonlySet<string>): { section: SectionId; lines: string[] }[]`**, in `SECTIONS` order, with values worded by `formatLeaf`. Every URL is shown as `reviewDoc` shows it: a known URL as it is, a typed one through `redactTyped` with ` (replaced)`. `audio_language` `""` is worded `Not declared` (`formatLeaf`), so clearing an inherited tag reads `Language tag: en → Not declared`. The lines:
    - a leaf: `{label}: {before} → {after}` (`HLS: Off → On`, `Keep for (hours): Off → 2`);
    - a unit written where it was inherited: `{unit title}: written here, no longer inherited from {t}`; a unit left out where it was written: `{unit title}: from {t} again`. These two lines are given only when the draft has a template; with none, a unit left out gives only its leaf lines;
    - an absent leaf is worded as its zero value (`formatLeaf`), so an absent `audio_language` reads `Not declared` and an absent `outputs.hls` reads `Off`;
    - list rows are matched first by equal content (`canonical`), then by index:
      - `Input 3 added: {url}`;
      - `Input 2 removed: {url}`;
      - `Input 1 moved to 2`;
      - `Input 2: URL {a} → {b}`, `Input 1: Start limit (s): 10 s (default) → 7`;
    - a secret: `SRT passphrase: replaced`, `set` or `removed`, and the header lines `Input 1, header X-Api: added`, `removed` or `value replaced`. A kept secret gives no line;
    - for a new stream, the base is `{}`, so every set field is a line.
  - **`effectsOf(base: Stream | null, doc: Stream, ctx: CheckContext): string[]`: what should happen.** It mirrors `spec.Diff` (`internal/spec/diff.go`) on the effective documents, using `effectiveUnit` for every unit, own or inherited:
    - **New:**
      - `It is created disabled: nothing runs.`; or
      - `It is created and starts. The server checks it first (listeners, transcoder, assets) and can refuse it.`
    - **Disabled before and after:** `It stays disabled: nothing runs, and the server checks it against this server only when it is enabled.`
    - **Enabled to disabled:** `It stops: its viewers and its publisher are cut off. It stays in the config.`
    - **Disabled to enabled:** `It starts. The server checks it first (listeners, transcoder, assets) and can refuse it.`
    - **Enabled before and after.** When any unit is unknown: `The server decides how this applies: {t}'s values for {units} are read only after the save.` Otherwise the class follows `spec.Diff`, with its normalising:
      - the normalising: layout `[video, audio]` is none; `dvr: {}` is none; `outputs: {}` is none; a thumbnail that is off is none; `audio_language` "" is none; a transcode without renditions is none (its audio and watermark then do nothing); and in a ladder, `audio: {}` and `watermark: {}` are none;
      - **outputs only:** `Applied in place: the stream keeps running.`, plus `Viewers of {output} are cut off.` for each output turned off, `Viewers without a play token are cut off.` when `play_auth` turns on, `SRT players need the new passphrase.` when it is replaced or set, and `Pushes start or stop.` when they change;
      - **live** (inputs, `audio_language`, `dvr`, or the watermark when both have a ladder, maybe with outputs): `Applied to the running stream: its viewers keep playing.`, plus `The input in use may change.` when the inputs change, `Recording starts.` or `Recording stops; what was recorded ages out.`;
      - **rebuild:** `The stream is rebuilt: its viewers reconnect.`, plus `The transcoder restarts.` when the effective ladder is not empty before or after.
    - The list ends with `The server's answer after the save says what it did.` (shown as `p.text-secondary`).

- **`editor/model.ts`: the one model both modes give the page.**

  ```ts
  export interface Review {
    doc: Stream;                    // what Confirm save sends
    at: Against;                    // what it is judged against
    before: Stream | null;          // the stored record; null for new
    known: ReadonlySet<string>;     // knownUrls(before, resolved, at.base): URLs shown as they are
    behind: boolean;                // the stored record changed since the draft began (the SaveBar's note)
    lines: { section: SectionId; lines: string[] }[];
    effects: string[];
    warnings: string[];             // `{section}: {label}: {text}`
    inherit: { units: Unit[]; template: string; lost: string[] } | null;
    templateLines: string[] | null;
  }
  export interface EditorModel {
    mode: 'edit' | 'new';
    name: string;                   // '' for a new stream until typed
    draft: Draft;
    base: Stream;                   // the stored raw record, or {} for new
    resolved: Stream | undefined;   // /resolved for edit; undefined for new
    ctx: CheckContext;              // { isNew, base, resolved }; base is the editor's base (see below)
    template: string;               // draft.template
    inherited: Unit[];              // inheritedUnits(base, resolved) for edit; [] for new
    surface: 'form' | 'json';
    jsonText: string;               // the JSON while surface is 'json'
    dirty: boolean;
    busy: boolean;
    errors: Record<string, string>;   // draft keys; client checks, then the 422 fields
    warnings: Record<string, string>; // draft keys; from the last Save
    error: unknown;                   // the banner (unplaced 422 errors, others)
    refusal: string | null;           // TEMPLATE_FIRST, the JSON refusals
    notice: string | null;            // 'Nothing to save.' and the like (role=status)
    review: Review | null;
    change(key: string, d: Draft): void;  // a control's edit: sets the draft, clears errors[key]
    setJsonText(t: string): void;
    toJson(): void;
    toForm(): void;
    save(): void;                     // first press
    confirm(): void;                  // second press
    back(): void;                     // Back to edit
    keepInheriting(unit: Unit): void;
    discard(): void;
    editor?: StreamEditor;            // edit mode: for EditorDialogs and the 409 Reload
  }
  ```

  - `useEditModel(name, raw, etag, resolved)` wraps `useStreamEditor`. `base` and `ctx.base` are the pin of the surface in use (the form's edit, or `json` in Advanced (JSON)), and the If-Match is that pin's `etag`. So after a 412 and **Overwrite with mine**, the checks follow the fresh stored record; the `raw` and `etag` the page loaded would lag behind. `Review.behind` is `etag !== pin.etag` on either surface (the form's keeps today's `pinned &&`).
  - `useNewModel(initial: Draft)` wraps `create.ts`.
  - **`save()`, the first press:**
    1. `surface === 'json'`: the text must parse. If it does not, the refusal is `The JSON has an error: fix it, or undo it, before saving.` and focus moves to the editor. Otherwise `doc` is the parsed document, judged against the JSON pin (`json.base`, `json.etag`), and:
       - **the type checks** run first: `formGaps(doc).types` (a value of another type than the schema's, such as `"timeout_sec": "abc"` kept from the form or typed here) are errors, keyed by their index paths. So nothing the form's `rowChecks` would refuse can be sent from JSON. Unknown keys (`formGaps(doc).unknown`) are not refused at Save: the server judges them;
       - then `validate` and `warnings` run on it.

       Every error is listed in the summary (no controls are shown), and focus moves to the summary.
    2. `surface === 'form'`: `prepare(draft, ctx)`.
    3. Any error: `errors` is set, the summary shows and gets focus, and nothing is sent.
    4. `sameDoc(doc, base)`: `notice` is `Nothing to save.` (also announced), and there is no review.
    5. New: the name is probed (`GET /streams/{n}` and `/status` both 404); otherwise today's `taken` banner, with its link.
    6. Edit: `planSave(base, resolved, doc)`:
       - `refuse` sets `refusal` (`TEMPLATE_FIRST`);
       - `template` opens the review with `templateLines`;
       - `inherit` opens the review with its units, each with its `protectionLost` lines;
       - `save` opens the review.
    7. The review gets focus on its heading.
  - **`confirm()`, the second press:**
    - Edit: `put(review.doc, review.at)`.
    - New: the probe runs again (the name may have been taken while the review was open), then a `PUT` without If-Match.
    - On a 422 the review closes. `errorsByField(details, editorFields(review.doc))`, then `placeCheck`, then `toKey` through the `rows` of the prepared draft (the draft can't change while the review shows), give the errors on their controls. The summary gets focus; what places nowhere stays in it and in the banner.
    - On a 412: the review closes and the `ConflictDialog` opens.
    - On a 409: the review closes, and the banner offers Reload from disk.
  - **`back()`** closes the review. The draft is untouched, and focus returns to **Save**.
  - **`keepInheriting(unit)`** removes that unit from the draft (`setUnitDraft(d, unit, undefined)`) and builds the review again.
    - If nothing is left to save, the review closes with the notice `Nothing to save: every unit keeps inheriting.`.
    - If the new draft fails a check, the review closes and the summary shows.
  - **`discard()`** resets the draft to the base, returns to the form, and clears the errors, the notice and the review.
  - **Inheritance:**
    - `edit<T>(m, key, unit, f)` keeps today's seeding rule. The first edit of an inherited unit copies the whole unit from `/resolved` (`unitFromDoc`, masks included), so `play_auth` and the passphrase stay unless turned off.
    - It seeds only a unit the base inherits. A unit the base writes and the draft has reset shows no controls (below), so it is never seeded from the stream's own stale value.
    - `resetUnit(m, unit)` makes the unit not written.
    - `shown<T>(m, unit)` is `effectiveUnit(toDoc(m.draft, m.base), m.ctx, unit)`: the draft's own value, the inherited one, absent, or unknown.
      - **Unknown after a reset** (the base writes the unit, the draft has reset it): the section's controls for that unit give way to `This comes from {t} after the save. Its values show then.` and a button **Undo reset**, which puts the base's value back (`setUnitDraft(d, unit, unitFromDoc(base, unit))`).
      - **Unknown after a template change** (edit mode, `effectiveUnit` step 3): each unit the draft does not write shows `This comes from {t} after the save.` in place of its controls, with no **Undo reset**. Setting `Template` back restores them. `{t}` is the draft's template. This agrees with `TEMPLATE_FIRST`: the template is changed on its own, then the units are edited after the save. A unit the draft writes keeps its controls.
      - **Unknown for a new stream with a template typed:** the controls start empty, and the `UnitHead` hint reads `Left alone, this comes from {t}.`

- **`editor/create.ts`:** the probe-then-PUT flow moves here from `StreamNew.tsx`:
  - `validName`;
  - `GET /streams/{n}` and `/status` both 404 (otherwise the `taken` banner of today, with its link), at the first press and again at the second;
  - then a `PUT` without If-Match;
  - a toast `OUTCOME_TEXT[applied]` (a create answers `created`);
  - then it navigates to `/streams/{n}`.

  **The guard.**
  - A dirty New stream has a leave guard, `useLeaveGuard({ key: 'stream:new', dirty: dirty && !created, ask: () => ({ title: 'Leave without saving?', body: 'This new stream is not created yet.' }) })`. It has no rescue (nothing exists to come back to).
  - **A successful create does not ask.** The leave gate asks for any navigation to another path while dirty (`leaveGuard.tsx`). So on success `create.ts` sets `created` (state) first, and an effect on `created` navigates, after the guard has re-registered as clean.
  - **The first draft.** New stream starts with no input row: the Inputs card says `No inputs yet. Add one, or choose a template that has them.`. `?input=` makes one row holding it. That prefill is part of the first draft, so a prefilled page is not dirty and leaves without asking.

- **`EditorPage.tsx`:** `EditorPage({ model }: { model: EditorModel })`.
  - **`PageHeader`:**
    - The pretitle is a link `{name}`, back to `/streams/{name}`, or `Streams` for new.
    - The title is `Edit {name}` or `New stream`.
    - Actions: `View stream` (`a.btn`, edit only).
    - Its `children` hold `p.editor-status[role=status]`: `Unsaved changes in {section titles}` while dirty in the form, `Unsaved changes in Advanced (JSON)` while dirty in JSON, else `No unsaved changes`. Tests match it with `/^Unsaved changes/` (Task 8).
  - **The layout:** `div.row.g-3`, with `col-lg-3` > `SectionNav` (`position: sticky; top: 1rem` from `lg`), and `col-lg-9` > the column. Below `lg`, the nav sits above the cards as a wrapping row (CSS only). The column holds, in order:
    - the `ErrorSummary`, when there are errors;
    - **in the form:** the section cards in `SECTIONS` order, then `Advanced (JSON)`;
    - **in JSON:** `p.text-secondary` `Editing as JSON. The sections come back when you go back to the form.`, then `Advanced (JSON)` open;
    - **while the review shows:** the `ReviewStep` in place of all of the above. The nav is hidden, and so is the SaveBar.
  - **Each section:** a `Card` (`section[aria-labelledby]`, `id="sec-{id}"`, `focusableTitle`, `titleRef`) with its `h2.card-title`, its `UnitHead`(s) in the card header, and the controls in `div.card-body`.
  - **`SaveBar`:** `div.card.sticky-bottom.editor-savebar` > `div.card-body.btn-list`. It takes over every part of `EditorBar` (deleted in this task):
    - the restored and behind notes;
    - the refusal, the error banner and the 409 **Reload from disk**, as `EditorBar` shows them today;
    - the notice (`Nothing to save.`), as `p[role=status]`;
    - **Save** (primary; new: **Create stream**);
    - **Discard changes**, when dirty;
    - **Cancel**: a link to the stream, or to `/streams`.

    `editor.css` sets `:root:has(.editor-savebar) { scroll-padding-bottom: var(--editor-savebar-h) }`, with the variable set from the bar's measured height. So a focused control is never under the bar, and no other page is affected. `:has` is within the plan's browser floor.
  - `EditorDialogs` mount in edit mode: the conflict merge and the reload.
  - **`?section=<id>`** is read on mount: the page scrolls that card into view and focuses its title.
  - **Route checks:**
    - A runtime stream's name shows Task 8's runtime text and link.
    - A gone name shows the EmptyState.
    - The route refuses viewers and token users (`RequireRole` sends them to their landing page), and the stream page never renders Edit for them.

- **`ErrorSummary.tsx`:** `ErrorSummary({ model, onJump })` is `div.alert.alert-danger[tabindex=-1]` at the top of the column.
  - Its heading is `h2` `1 problem to fix before saving` or `{n} problems to fix before saving`.
  - It lists each error in section order, then field order. An error with a control is a `button.btn-link` reading `{section title}: {label}: {message}`; it scrolls to its control (opening a row's `details` if it is closed) and focuses it.
  - An error with no control (an unplaced path, or any error while editing as JSON) is plain text, its path shown with `sectionOf`'s title.
  - It gets focus after a refused Save and after a 422.

- **`ReviewStep.tsx`:** `ReviewStep({ model })` is a `Card` (`section[aria-labelledby]`, focusable title `Review the save`; for new, `Review the new stream`). It holds:
  - `p`: `Nothing is sent until you press Confirm save.` (new: `… Create stream.`);
  - when `review.behind`, the SaveBar's behind note, as `p.text-warning` with the `warn` icon: `This stream was saved elsewhere after you began. Saving shows both versions so you can choose.` The SaveBar is hidden while the review shows, so the note is repeated here, in sight before Confirm save meets the 412;
  - `h3` `What changes`: per section an `h4` and a `ul` of `review.lines`;
  - `h3` `What should happen`: a `ul` of `review.effects`;
  - `h3` `Inheritance`, when there is one:
    - the `templateLines`; or
    - per unit, `stopInheritingText(unit, t)`, its `protectionLost` lines as `p.text-warning` with the `warn` icon, and a button **Keep inheriting {unit}**;
  - `h3` `Check these`, when there are warnings: a `ul` of `review.warnings`;
  - `h3` `The document`: `DiffView` with `a = prettyDoc(reviewDoc(before ?? {}, review.known))` and `b = prettyDoc(reviewDoc(doc, review.known))`, labelled `Stored` and `To be saved` (new: `Nothing yet` and `To be created`), language `json`, read-only (no `onChange`). It loads lazily, as on Config;
  - `div.card-footer.btn-list`:
    - **Confirm save** (primary; `Saving…` while busy). New: **Create stream**, `Creating…` while busy;
    - **Back to edit**.

- **`SectionNav.tsx`:** `SectionNav({ model, current, onJump })` renders `nav[aria-label="Sections"]` > `div.list-group.list-group-transparent` > one `button.list-group-item.list-group-item-action` per section, plus `Advanced (JSON)`.
  - **Each item:**
    - the title;
    - `span.badge` `edited`, when the section's units differ between the draft and `fromDoc(base)` (`sameDraft` on the unit);
    - `span.badge.bg-red-lt` `{n} error(s)`, with the `warn` icon, when `model.errors` has keys in it.

    Words carry the meaning, never colour alone.
  - `aria-current="true"` marks the last one jumped to.
  - A click calls `onJump(id)`, which scrolls the card into view and focuses its title, and replaces `?section=` (no history entry).
  - **In JSON**, the section items are `disabled` and `Advanced (JSON)` is current. With an error in JSON, its item says `1 error` (or `{n} errors`).

- **`UnitHead.tsx`:** `UnitHead({ model, unit })` shows the unit's mark and its reset:
  - **Inherited:** `SourceMark` `inherited from {t}`, plus a hint `Change a value to write this unit here; it then stops following {t}.`
  - **Own, with a template:** the mark is `own`, or `stops inheriting from {t} when saved` when the base inherited it. A button **Reset to template** calls `resetUnit`, and the hint after it reads `Comes from {t} again when saved.`
  - **No template:** for new and unset units it shows `not set`, and no button.
  - The outputs unit's head is on the Outputs card only. Play protection and Push destinations say `Part of outputs: {mark}`, and Reset there resets the whole outputs unit (its hint says so).

- **`Segmented`** gains `error?: string`, with the same markup as `Field`'s (`p.field-error` with the `warn` icon), described by its `role="radiogroup"`. The `form-switch` rows are rendered through `Field` (whose `error` already exists).
- **`Card`** gains `titleRef?: Ref<HTMLHeadingElement>` and `focusableTitle?: boolean` (adds `tabIndex={-1}` to the heading), so a section jump can focus the title.

- **The field table (Task 8b's rows).** Control names are the accessible names e2e uses. Every check runs at Save.

  | Path                                                        | Section                    | Control (label)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Check at Save (= server rule)                                                                                                                                                                                                                                                                                                                  | Unit / reset                                                                                                                                        | Secret                                                                                                                                                                                                                                                                                                                                                                                               |
  | ----------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `name`                                                      | General                    | New: `Field` `Name`, mono text. Edit: no control; the h1, with the hint `A stream can't be renamed: create one with the new name, then delete this one.`                                                                                                                                                                                                                                                                                                                                                                                                | `validName`, `NAME_RULE`; empty: `Give the stream a name.`                                                                                                                                                                                                                                                                                     | none                                                                                                                                                | –                                                                                                                                                                                                                                                                                                                                                                                                    |
  | `template`                                                  | General                    | `Template`, mono text with a `datalist`. The list holds the template names seen in `useStreams()` (`streams[].template`, `runtime[].template`), deduped and sorted. It is partial: a template no stream uses yet is not in it, because reading `/config` would put the YAML parser on this page. The hint as today, plus `The list shows the templates streams use. Config lists them all.` and the link `Open Config`                                                                                                                                  | empty, or `validName`                                                                                                                                                                                                                                                                                                                          | none. Changing it is confirmed in the review (`templateLines`), and refused with `TEMPLATE_FIRST`                                                   | –                                                                                                                                                                                                                                                                                                                                                                                                    |
  | `disabled`                                                  | General                    | `form-check form-switch` `Disabled: kept in the config, not running`, hint `A disabled stream is not checked against this server (listeners, transcoder, assets) until it is enabled, and Enable can then refuse it.`                                                                                                                                                                                                                                                                                                                                   | –                                                                                                                                                                                                                                                                                                                                              | none                                                                                                                                                | –                                                                                                                                                                                                                                                                                                                                                                                                    |
  | `inputs[].url`                                              | Inputs                     | per row `Input {i+1} URL`, mono text                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `Give this input a URL, or remove it.` when empty; at most 2048 bytes. With 1 to 8 inputs (effective; skipped when unknown): `Give the stream an input, or a template that has one.`, and above 8, `At most 8 inputs.` on the list                                                                                                             | `inputs`                                                                                                                                            | `url`: shown as the API sends it (`xxxxx` in place of a password or key). Hint `Parts that end in xxxxx are kept as stored: leave them as they are. Change anything else in this URL and type the secret again.` (a stored RTMP key shows by its first two characters, then `xxxxx`) Two rows that show the same URL get the order warning; removing one of them gets the count warning on the other |
  | `inputs[].timeout_sec`                                      | Inputs                     | `Start limit (s)`, text with `inputMode="numeric"`, hint `Empty or 0: 10 s`                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | a whole number 0–300: `A whole number from 0 to 300.`                                                                                                                                                                                                                                                                                          | `inputs`                                                                                                                                            | –                                                                                                                                                                                                                                                                                                                                                                                                    |
  | `inputs[].program`, `inputs[].pids`, `inputs[].headers`     | Inputs                     | Task 8c. Until then, a read-only line per row: `Advanced options: {program}, {pids}, {n} headers. Edit these in Advanced (JSON) for now.` (header names only)                                                                                                                                                                                                                                                                                                                                                                                           | Task 8c                                                                                                                                                                                                                                                                                                                                        | `inputs`                                                                                                                                            | headers: names only                                                                                                                                                                                                                                                                                                                                                                                  |
  | (row actions)                                               | Inputs                     | In the row's header, outside any `details`: `Move input {i+1} up` (`arrow-up`), `Move input {i+1} down` (`arrow-down`), `Remove input {i+1}`. Under the list, `Add input`, never disabled. Each row's options and headers move with it. Rows are keyed by their ids. **Focus after a move:** it stays on the moved row's same button at its new place, or goes to its other move button when the row reached an end (an end's button is disabled). **After a remove:** it goes to the next row's `Input {k} URL`, or to **Add input** when none follows | –                                                                                                                                                                                                                                                                                                                                              | `inputs`                                                                                                                                            | –                                                                                                                                                                                                                                                                                                                                                                                                    |
  | `layout`                                                    | Tracks                     | `Segmented` `Tracks`: `Video and audio`, `Video only`, `Audio only`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | – (writing both with a template writes `[video, audio]`, the unit's off value; without a template it leaves the key out, unless the base stores `[video, audio]`: `toDoc`'s off-value rule)                                                                                                                                                    | `layout`                                                                                                                                            | –                                                                                                                                                                                                                                                                                                                                                                                                    |
  | `audio_language`                                            | Tracks                     | `Language tag`, mono text, hint `A BCP 47 tag such as en or vi. Empty: not declared. With a template, this also stops its language.` (the last sentence only when the draft has a template)                                                                                                                                                                                                                                                                                                                                                             | empty, or at most 35 bytes matching `^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$` (`media.ValidLanguage`, `internal/media/language.go`: subtags of 1 to 8 alphanumerics, singletons such as `-u-` included): `A BCP 47 tag such as en or vi.` With the effective layout lacking audio: `The layout has no audio.` (skipped when the layout is unknown) | `audio_language`. Under a template, an empty field writes `""` (`toDoc`), which stops the template's language; Reset to template leaves the key out | –                                                                                                                                                                                                                                                                                                                                                                                                    |
  | `outputs.hls`, `.dash`, `.httpts`, `.rtmp`, `.rtsp`, `.srt` | Outputs                    | six `form-switch`es named `HLS`, `DASH`, `HTTP-TS`, `RTMP`, `RTSP`, `SRT`, each with `OUTPUT_HINT` as its hint. While a switch is on and its listener is missing, `listenerGap` (plus `LISTENER_REFUSED` for RTMP, RTSP and SRT) shows as a live note, `p.text-warning` with the `warn` icon and a link `Open Config`. It is a fact about the server, not a check, and never blocks                                                                                                                                                                     | – (the server's `Check` refuses RTMP, RTSP and SRT for an enabled stream, and its 422 lands on the switch)                                                                                                                                                                                                                                     | `outputs`                                                                                                                                           | –                                                                                                                                                                                                                                                                                                                                                                                                    |
  | `outputs.play_auth`, `outputs.srt_passphrase`               | Play protection            | Task 8c                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Task 8c                                                                                                                                                                                                                                                                                                                                        | `outputs`                                                                                                                                           | –                                                                                                                                                                                                                                                                                                                                                                                                    |
  | `outputs.push[].url`                                        | Push destinations          | Task 8c                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Task 8c                                                                                                                                                                                                                                                                                                                                        | `outputs`                                                                                                                                           | –                                                                                                                                                                                                                                                                                                                                                                                                    |
  | `transcode.*`                                               | Transcoder, Watermark      | Task 8d                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Task 8d                                                                                                                                                                                                                                                                                                                                        | Task 8d                                                                                                                                             | –                                                                                                                                                                                                                                                                                                                                                                                                    |
  | `dvr.*`, `thumbnail.*`                                      | Recording (DVR), Thumbnail | Task 8c                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Task 8c                                                                                                                                                                                                                                                                                                                                        | Task 8c                                                                                                                                             | –                                                                                                                                                                                                                                                                                                                                                                                                    |
  - **An inherited unit** shows the template's values in its controls, and its first edit seeds it (`edit`).
  - **For a new stream with a template typed,** today's warning on writing outputs is kept on the Outputs card.
  - **Removing the last input:**
    - With a template, the key is left out, so the stream uses the template's inputs again. The Inputs card's `UnitHead` hint says so while the draft has one row: `Removing this input makes the stream use {t}'s inputs again.`
    - Without a template, Save refuses it (1 to 8 inputs).

- **`sections/Advanced.tsx`** (`AdvancedSection`, moved from `JsonTab.tsx` with its `parseDoc`): a `Card` titled `Advanced (JSON)`. The form and the JSON are two ways to edit the same draft, one at a time, so neither can show a stale copy of the other.
  - **In the form,** the card shows `Edit the whole document as JSON.` and the button **Edit as JSON**.
  - **`toJson()`:**
    - Header rows with an empty name, or a name repeated in one input with its case ignored, can't be held by a JSON object. So those rows get their errors (the same as at Save), the summary says `Fix these before editing as JSON.`, and the switch is refused.
    - Otherwise the JSON pin is taken from the form's edit (above), `jsonText` is `toDoc(draft, pin.base)` pretty-printed (a number field holding other text shows as a JSON string), and the page switches to JSON.
  - **While in JSON**, a clean text follows the stored record and a dirty one keeps its pin (`useStreamEditor`, above). The status and the leave guard read `dirty` from the text against that pin.
  - **In JSON**, the card holds the lazy `CodeEditor` labelled `Stream document (JSON)`, today's note (`The whole document as stored. Secrets show as xxxxx: leave them as they are to keep them.`), the `RebuildHint` line, and **Back to the form**. A parse error shows under the editor as `p.field-error[role=status]`.
  - **`toForm()`:**
    - On a parse error, it refuses with `The JSON has an error: fix it, or undo it, before going back to the form.`, and focus stays in the editor.
    - It refuses on what the form can't show. `formGaps(doc): { unknown: string[]; types: Record<string, string> }` gives:
      - `unknown`: every key outside `FIELD_PATHS` (and their parents);
      - `types`: every value of another type than the schema's, keyed by its index path, with `Expected a whole number.`, `Expected true or false.`, `Expected text.`, `Expected a list.` or `Expected an object.`

      The refusal reads `The form can't show {paths}. Fix them here, or save from here.` (Save from here still runs the type checks; only unknown keys go to the server as they are.)
    - Otherwise the draft becomes `fromDoc(parsed)`, the form's edit takes the JSON pin, and the page returns to the form.
    - **It clears the errors and warnings set in JSON.** They are keyed by index paths, and there are no rows to map them through. The next Save checks again, on the form.
  - **There is no hidden state.** The JSON is never hidden while it holds an error: going back refuses, and **Discard changes** returns to the form with the stored document. So Save can never be refused by an error out of sight.
  - **Save works in JSON** too, with the same first press, review and second press.
  - **Secrets:** typed secrets show in the JSON as typed, as today's JSON tab shows them; stored ones show as `xxxxx`. The review never shows a typed secret (`reviewDoc`).
  - After a successful save the page returns to the form.

- **`sections/Pending.tsx`:** `Pending({ model, id, note })` renders the section's `ConfigView` card body for the **effective draft value**: the draft's own unit (`toDoc(draft, base)`) when it writes it, else `model.resolved`. So a change made in Advanced (JSON) shows there before it is saved. Its `note` is `Edit these in Advanced (JSON) for now.`. It also shows any `model.errors` placed on the section's paths or its unit root, in `Field`'s error markup (`p.field-error` with the `warn` icon). Task 8d deletes it.

- **`ConfigView`** (Task 8's) gains, for an editor on a configured stream, an `a.btn.btn-sm` **Edit** in each card's actions, named `Edit {title}`, to `/streams/<name>/edit?section=<id>`.

- **The routes** stay `/streams/:name/edit` (editor) and `/new-stream` (editor); both render `EditorPage`. `?input=` on `/new-stream` still prefills `Input 1 URL` and leaves the address (deep-links).

- [ ] **Step 1: Write the failing tests**
  - **`draft.test.ts`:**
    - `fromDoc then toDoc gives the document back` (a fixture with every 8b field, headers and pushes included).
    - `toDoc keeps an empty row, a half-typed number as its text, and a unit with all fields empty as {}`.
    - `sameDraft ignores ids; two drafts that differ only by an empty row differ`.
    - `prepare: "abc" in Start limit gives "A whole number from 0 to 300." on inputs.@id.timeout_sec`.
    - `prepare: an empty URL gives "Give this input a URL, or remove it." on that row's key`.
    - `toKey maps inputs.2.url to the third row's id, and inputs.0.headers.Host to that input's first row named Host, else host`.
    - `an error keyed by row id stays with its row after Move input 2 up`.
    - `audio_language "" under a template round-trips and stays written`.
    - `with no template, an empty tag leaves the key out; a stored "" is written back as stored`.
    - `with no template, HLS on then off leaves outputs out; a stored outputs {} is written back` (and the same for `dvr`, `thumbnail` and `renditions: []`).
    - `under a template, HLS on then off writes outputs {}`.
    - `settle: an inputs unit with no rows is absent; with no template a unit at its off value is absent unless the base stores it so; rows and ids are untouched`.
    - `sameDraft: with no template, a draft that only turned HLS on then off equals fromDoc(base)`.
  - **`actions.test.ts`:**
    - `fieldOf reads inputs[0].headers["Host"] as inputs.0.headers.Host`.
    - `fieldOf reads a header name with a dot, and an Unmask refusal of a header`.
    - `errorsByField puts inputs[1].headers["X-A"] on inputs.1.headers.X-A when listed, else on inputs.1`.
    - `outcomeText: stopped with the stream disabled before and after reads "Saved: the stream stays disabled."; stopped from an enabled stream reads "Disabled: the stream stopped"; every other value reads OUTCOME_TEXT's`.
  - **`fields.test.ts`:**
    - `FIELD_SPECS covers FIELD_PATHS exactly once each`.
    - `every 8b spec has its control; 8c and 8d specs are listed with their task`.
    - `editorFields expands indexes for the document`. With 2 inputs it includes `inputs.1.headers` and not `inputs.2.url`. With a header `X-Osc` on input 0 it includes `inputs.0.headers.X-Osc`.
    - `errorsByField puts inputs[1].pids[0] on inputs.1.pids, outputs.push[0].url on outputs.push.0.url, and thumbnail: … on thumbnail`.
    - `placeCheck puts 'stream "cam1": check: transcode: transcode: new: watermark: …' on transcode.watermark, 'stream "cam1": check: transcode: transcode: new: thumbnail: …' on thumbnail, and another transcode check on transcode` (the fixtures are the server's real texts).
  - **`effective.test.ts`:**
    - `an own unit is the draft's; no template is absent; an inherited unit is resolved's`.
    - `a new stream with a template is unknown; a changed template is unknown`.
    - `a unit the base writes and the draft resets is unknown`.
    - `a unit the base inherits and the draft leaves alone is resolved's`.
  - **`validate.test.ts`:** one case per rule in the table, at the limits:
    - `timeout_sec 300 passes, 301 fails`;
    - `no input and no template fails; no input with an inherited one passes; a 9th input fails with "At most 8 inputs."`;
    - `audio_language with layout video only fails`;
    - `audio_language with an inherited video-only layout fails`;
    - `Reset layout to the template, then a language tag: no client error` (the base writes `layout: [video]`, and `/resolved` holds it too);
    - `removing every own input of a stream with a template: no client error` (left to the server);
    - `audio_language accepts en, vi, zh-Hant-TW and en-u-ca-gregory; refuses e, a 36-byte tag and en_US`;
    - `new stream with a template: no check across units on the client`;
    - `two inputs that show the same masked URL get the order warning, and the save is not blocked`;
    - `removing one of two inputs that show the same masked URL gives the other the count warning, and the save is not blocked`.
  - **`redact.test.ts`**, add (`redactTyped`):
    - `an rtmp URL's stream key is cut to 2 characters: rtmp://h/live/abcdef reads rtmp://h/live/abxxxxx; a key of 2 characters reads xxxxx`;
    - `it is idempotent: rtmp://h/live/abxxxxx, rtmp://h/live/xxxxx and rtmp://h/live/=xxxxx are unchanged`;
    - `a typed key that ends in xxxxx is still cut: rtmp://h/live/S3cretKeyxxxxx reads rtmp://h/live/S3xxxxx`;
    - `a nested rtmp URL in a query value hides its key: http://gw/f?url=rtmp://h/live/key reads http://gw/f?url=rtmp://h/live/kexxxxx`;
    - `a percent-escaped nested rtmp URL is hidden whole: ?url=rtmp%3A%2F%2Fh%2Flive%2Fkey reads ?url=xxxxx`;
    - `a nested URL with a password in the path or the fragment is masked where it stands`;
    - `rtsp:/user:pw@h/x?a=1 reads rtsp:xxxxx; rtsp://h/x and rtsp:?a and rtsp:#a are not rule 6's`;
    - `rtmps+insecure and RTMP in capitals are cut too; an http URL's last segment is not`;
    - `streamid=publish:live/key reads streamid=publish:live/kexxxxx, raw and percent-escaped`;
    - `#!::r=live/key,m=publish cuts the r value's key; with m=request it does not`;
    - `rtsp:/user:pw@h/x reads rtsp:xxxxx`;
    - `a URL with a network scheme that does not parse reads {scheme}://xxxxx`;
    - `a password and a token= pair are masked as redactUrl masks them`.
  - **`review.test.ts`:**
    - `reviewDoc: a typed passphrase, header value and URL password read "(replaced)"; xxxxx stays xxxxx`.
    - `reviewDoc: an rtmp push URL typed with a key reads rtmp://h/live/abxxxxx (replaced)`.
    - `reviewDoc: a typed srt input with streamid=publish:live/key is masked and marked (replaced)`.
    - `reviewDoc: a stored URL (in known) is unchanged, its abxxxxx included`.
    - `changeLines: a typed rtmp push reads "Push 1 added: rtmp://h/live/abxxxxx (replaced)"; clearing an inherited tag reads "Language tag: en → Not declared"`.
    - `prettyDoc sorts keys, so two documents that differ only in key order give equal text`.
    - `changeLines: "HLS: Off → On", "Input 3 added: …", "Input 2 removed: …", "Input 1 moved to 2", a URL change redacted, "SRT passphrase: replaced" and no line for a kept secret`.
    - `changeLines for a new stream lists every set field`.
    - `changeLines words an absent leaf as its zero value: adding audio_language "en" to a stream that stores none reads "Language tag: Not declared → en"`.
    - `changeLines with no template gives no "from {t} again" line for a unit left out; its leaves read "HLS: On → Off"`.
    - `effectsOf mirrors spec.Diff: an outputs-only change is "Applied in place"; an input change is "Applied to the running stream"; a ladder change is "rebuilt" with "The transcoder restarts."; layout [video, audio] against none is no change; an unknown unit says the server decides`.
    - `effectsOf: disabled to disabled stays disabled; enabled to disabled stops; disabled to enabled starts; new disabled is created disabled`.
  - **`model.test.tsx`:**
    - `the first edit of an inherited unit seeds it from /resolved, masks included`.
    - `Reset to template makes the unit not written`.
    - `Reset an own unit: its controls give way to "This comes from {t} after the save" and Undo reset; Undo reset puts the base's value back`.
    - `a template change makes each unit the draft does not write show "This comes from {t} after the save." with no Undo reset; setting the template back shows the controls again`.
    - `typing never runs a check: a half-typed number and an empty URL show no error until Save`.
    - `editing a control clears its own error and no other`.
    - `the first Save sends no request and opens the review`.
    - `Save with no change says "Nothing to save." and opens no review`.
    - `Confirm save sends exactly one PUT, with If-Match`.
    - `Back to edit keeps the draft, and focus returns to Save`.
    - `a client check blocks the first Save: no request, errors on the controls, the summary focused`.
    - `a 422 after Confirm save closes the review and places its errors by row id; the unplaced ones stay in the summary and the banner`.
    - `TEMPLATE_FIRST refuses at the first press, with no review`.
    - `an inherited unit written opens the review with its stop-inheriting text; Keep inheriting outputs drops the unit; with nothing left the review closes with "Nothing to save: every unit keeps inheriting."` (kept from `StreamForm`'s and `SaveFlow`'s cases).
    - `a template change opens the review with the template lines`.
    - `a 412 after Confirm save opens the merge; Overwrite with mine opens the review against the fresh record, whose ETag the next Confirm sends`.
    - `in JSON, a parse error refuses Save and sends nothing; Discard changes returns to the form`.
    - `clearing an inherited tag writes "" and opens the review with "Language tag: en → Not declared"`.
    - `Save with no change on a stream that stores "" says "Nothing to save."` (with a template, and without one).
    - `a JSON-only edit is dirty: the status reads "Unsaved changes in Advanced (JSON)", Discard changes shows, and leaving asks`.
    - `a parse error on an otherwise clean draft is dirty: Discard changes returns to the form with the stored document`.
    - `JSON edited back to the stored document is not dirty`.
    - `in JSON, "timeout_sec": "abc" is refused at Save with no request, and the summary names inputs 1`.
    - `errors set by a Save in JSON are cleared by Back to the form; the next Save checks again`.
    - `after a 412, the merge view shows a typed passphrase and a typed rtmp key as (replaced), never their values; a stored URL as it is`.
    - `with no template, HLS on then off is not dirty (No unsaved changes, no edited mark) and Save says "Nothing to save."`.
    - `in JSON with no edit, a refetch with a new stored record replaces the text and stays clean (No unsaved changes)`.
    - `in JSON with an edit, a refetch keeps the text and the pin: the behind note shows, and Confirm save sends the old ETag and opens the merge on 412` (the review's change lines are against the pinned base, so the other editor's change is not shown reversed as this user's).
    - `a JSON edit begun after the record moved is pinned at its first keystroke` (the record moves while the JSON is clean, the user types, the record moves again: Confirm sends the second ETag).
    - `the JSON rescue holds the pinned base and ETag, not the latest`.
    - `Edit as JSON from a dirty form takes the form's pin; Back to the form carries the JSON pin into the form's edit`.
  - **`sections.test.tsx`:** for each 8b section, `its controls show the resolved values with the unit's mark`, `an edit sets the right draft field`, and `a 422 error at its path shows on that control with aria-invalid`.
    - **Inputs:**
      - `Move up/down reorders, with the row's options and headers; Remove; Add input is never disabled`;
      - `adding two inputs and leaving both empty keeps both rows; Save gives each "Give this input a URL, or remove it."`;
      - `after Move input 2 up, focus is on Move input 1 down` (the row reached the top); `after Remove input 1, focus is on Input 1 URL`;
      - `an error on input 2 moves with it to input 1 after Move input 2 up`;
      - `Remove input 3 drops its errors from the summary and the nav's count` (after a refused Save with errors on inputs 3 and 4, removing input 3 leaves only input 4's lines, and every summary line still focuses a control);
      - `the advanced options show read-only, names only, until Task 8c`;
      - `removing the last input with a template says the template's inputs come back`.
    - **Outputs:** `each switch has its hint; a missing listener shows its note with Open Config while the switch is on; RTMP's adds that an enabled stream is refused`.
    - **Tracks:** `Video and audio with a template writes [video, audio]; without one leaves layout out`, and `a 422 at layout shows on the Tracks radiogroup`.
    - **Pending:** `Play protection, Push, Transcoder, Watermark, DVR and Thumbnail show their read-only card with the JSON note, and a transcode error`; and `a change made in Advanced (JSON) shows on its Pending card before the save`.
  - **`Segmented.test.tsx`**, add: `an error describes the radiogroup`.
  - **`Card.test.tsx`**, add: `focusableTitle makes the heading focusable; titleRef reaches it`.
  - **`ErrorSummary.test.tsx`:**
    - `"2 problems to fix before saving", in section order; a line's button focuses its control`.
    - `an error with no control is plain text with its section's title`.
  - **`ReviewStep.test.tsx`:**
    - `the diff's sides are labelled Stored and To be saved, and show the changed field`.
    - `a typed value is in no text node or attribute of the review` (the fixture types a passphrase-like URL password; the scan looks for it).
    - `a new stream's left side is "Nothing yet"`.
    - `warnings show under "Check these"`.
    - `the behind note shows when the stored record changed since the draft began`.
  - **`ConflictDialog.test.tsx`**, add:
    - `both sides pass through reviewDoc: a typed passphrase, header value and rtmp key are in no text node or attribute; a stored URL shows as it is`.
  - **`SectionNav.test.tsx`:**
    - `one item per section plus Advanced (JSON), in order`.
    - `an edited section says "edited"; a section with errors says "1 error"`.
    - `a click focuses the section's title and replaces ?section=`.
    - `in JSON the section items are disabled, and Advanced (JSON) says "1 error" with a JSON error`.
  - **`UnitHead.test.tsx`:**
    - `inherited shows the mark and the hint; own with a template shows Reset to template; no template shows nothing`.
  - **`EditorPage.test.tsx`:**
    - `the title is "Edit <name>"; the status says "No unsaved changes", then "Unsaved changes in Outputs"`.
    - `?section=outputs focuses the Outputs card's title on mount`.
    - `a 409 config_changed after Confirm save offers Reload from disk`.
    - `Edit as JSON, change a field, Back to the form: the control shows it`.
    - `Edit as JSON with two header rows named alike refuses, with the errors on the rows` (the fixture's draft holds them; the header controls are Task 8c's, so the rows are put in the draft directly).
    - `Back to the form refuses on a parse error, and on an unknown key, naming it`.
    - `the page has one Save and one Discard changes, in the form and in JSON`.
    - `the leave guard asks while dirty, and while the review shows` (as `leaveGuard.test` drives it).
    - `a runtime name shows "A runtime stream has nothing to edit"`.
    - `saving an already-disabled stream says it stays disabled` (the server's answer is `stopped`; the toast reads `Saved: the stream stays disabled.`).
    - `saving a disabled stream as enabled toasts "Enabled: the stream started"`.
  - **`StreamEdit.test.tsx`** (Task 8's cases, now on `EditorPage`):
    - Keep every case. The rescue case types into `Language tag` in the Tracks and language section, and the status case keeps `getByText(/^Unsaved changes/)`.
    - Its three SecretField cases move to Task 8c's `sections.test.tsx` (the passphrase has no control until then).
    - Its two JSON cases are restated for Advanced (JSON): `one Save and one Discard changes`, and `a JSON parse error refuses Save with "The JSON has an error: fix it, or undo it, before saving."`.
    - Add `a JSON-only edit comes back after a forced sign-out, in JSON with the text as typed`.
  - **`StreamNew.test.tsx`**, moved onto the editor:
    - Keep the name rule, the taken banner (configured and runtime), the `?input=` prefill, and the 422 placement.
    - Add `New stream has the same sections and nav, without Reset buttons`.
    - Add `New stream starts with no input row, and Add input makes Input 1 URL`.
    - Add `Create stream shows the review first, and Create stream in the review sends the PUT`.
    - Add `the name is probed at both presses: taken between them, the review closes with the taken banner and no PUT`.
    - Add `a dirty New stream asks before leaving`.
    - Add `create navigates without asking` (a successful create lands on `/streams/{n}` with no leave dialog).
    - Add `a ?input= prefill is not dirty: leaving does not ask`.
  - **`StreamDetail.test.tsx`:**
    - `an editor sees Edit <section> on each card, linking ?section=<id>; a viewer sees none`.
    - `Disable from the stream page still says "Disabled: the stream stopped"` (StateAction keeps `OUTCOME_TEXT`; Task 8's `StateAction.test` has the same case at unit level).
  - **`routes.test.tsx`:**
    - Keep Task 8's `/streams/:name/edit is for editors only`.

- [ ] **Step 2: Run them and watch them fail**

  Run: `G-unit src/features/streams src/ui src/lib/redact.test.ts src/pages/Stream*.test.tsx src/app/routes.test.tsx`. Expected: FAIL.

- [ ] **Step 3: Implement**
  - Build `draft`, `fields`, `effective`, `validate`, `review`, `model`, `create`, the sections, `Pending`, `UnitHead`, `SectionNav`, `ErrorSummary`, `ReviewStep`, `SaveBar`, `EditorPage` and the two pages.
  - Make the `Segmented`, `Card`, `icons`, `fieldOf`, `outcomeText`, `SaveFlow`, `ConflictDialog` and `redactTyped` changes.
  - Move `JsonTab.tsx` to `editor/sections/Advanced.tsx`. Delete `StreamForm`, `cleanNew` and `EditorBar`.
  - `editor.css` styles only the console's own classes (`.editor-savebar`, `.editor-status`, the nav's sticky rule, the input rows, the review's diff height). Everything else is Tabler's classes.
  - Labels and hints are written in the table's words.

- [ ] **Step 4: Run them and watch them pass**

  Run: `G-unit src`. Expected: PASS.

- [ ] **Step 5: e2e**
  - **`e2e/stream-editor.spec.ts`** (new; by feature). Every test that writes makes its own stream, named `osc-ed-<Date.now() base 36>`, and deletes it through `otherEditor` in `afterEach`. No other spec's stream is touched. Every test counts the PUTs to `/api/v1/streams/` with `page.on('request')`.
    - **The stream of the tests after the round trip.** A `beforeEach` (for every test but the round trip, which creates its own through New stream) has `otherEditor` create `osc-ed-<Date.now() base 36>`, disabled, with two inputs (`${await firstMount(otherEditor)}://${VOD_FILE}`, then `http://127.0.0.1:9/osc.m3u8`) and HLS on; `afterEach` deletes it. "The stream" below is that one.
    - **`New stream, then the 8b sections round-trip, in two steps`:**
      1. As the editor, open `/new-stream`. Fill `Name`, press **Add input**, set `Input 1 URL` to `${await firstMount(otherEditor)}://${VOD_FILE}`, and turn `Disabled` on (nothing runs, so no listener or input is opened).
      2. Press **Create stream**. No PUT is made. The review shows `Nothing yet`, and the change list holds `Input 1 added`.
      3. Press **Create stream** in the review. One PUT is made, and the page lands on `/streams/<n>`.
      4. Click **Edit**. Then edit one field in each 8b section:
         - **General:** `Template` stays empty; `Disabled` stays on.
         - **Inputs:** **Add input** `http://127.0.0.1:9/osc.m3u8` with `Start limit (s)` 7, then press **Move input 2 up**.
         - **Tracks and language:** `Language tag` `vi`.
         - **Outputs:** `HLS` and `DASH` on.
      5. Press **Save**. No PUT is made. The review's change list holds `Input 1 moved to 2` and `HLS: Off → On`, and the region `The document` contains `"audio_language": "vi"`.
      6. Press **Back to edit**. `Language tag` still reads `vi`, and the status still matches `/^Unsaved changes/`.
      7. Press **Save**, then **Confirm save**. Exactly one PUT is made. The toast reads `Saved: the stream stays disabled.` (the server answers `stopped` for any change to a disabled stream; `outcomeText` words it), and the status reads `No unsaved changes`.
      8. `page.reload()`, then check every control: `Input 1 URL` is the http URL with `Start limit (s)` 7, `Language tag` is `vi`, and `HLS` and `DASH` are checked.
      9. `otherEditor.get('/api/v1/streams/<n>')` agrees: the input order, `timeout_sec: 7`, `audio_language: 'vi'` and the outputs.
    - **`Save with no change sends nothing`:** open the stream's editor and press **Save**. The SaveBar says `Nothing to save.`, no review opens, and no PUT is made.
    - **`a client check sends nothing; removing the bad rows leaves nothing to save`:**
      1. Open the stream's editor. **Add input** twice (the stream already has Input 1 and Input 2), leave both new URLs empty, and type `abc` into the first **new** row's `Start limit (s)` (`Input 3`'s). Input 1 and Input 2 are not touched.
      2. Press **Save**. No PUT is made. The summary reads `3 problems to fix before saving` and has focus.
      3. Both new URL fields (`Input 3 URL`, `Input 4 URL`) have `aria-invalid="true"` with `Give this input a URL, or remove it.`, and Input 3's `Start limit (s)` shows `A whole number from 0 to 300.`. The nav's `Inputs` says `3 errors`.
      4. The summary's first line focuses `Input 3 URL`.
      5. **Remove input 4**: the summary reads `2 problems to fix before saving` and the nav's `Inputs` says `2 errors`. Then **Remove input 3**: the summary is gone. Press **Save**: `Nothing to save.`, and no PUT is made.
    - **`a 422 lands on its control`:**
      1. Open the stream's editor, and set `Input 1 URL` and `Input 2 URL` both to `publish://`. The client leaves that rule to the server, whose `spec.Validate` answers `inputs[1].url: publish:// is repeated` whether the stream runs or not.
      2. **Save**, then **Confirm save**. The PUT answers 422.
      3. The review has closed. `Input 2 URL` has `aria-invalid="true"`, and its described-by text holds the message. The nav item `Inputs` says `1 error`, and focus is on the summary.
      4. **Discard changes** clears it.
    - **`Advanced (JSON) saves in two steps`:** open the stream's editor, **Edit as JSON**, add `"audio_language": "en"` at the top level of `Stream document (JSON)`, and **Save**. No PUT is made, and the review lists `Language tag: Not declared → en`. **Confirm save** makes one PUT, the page returns to the form, and `Language tag` reads `en`.
    - **`Advanced (JSON) meets the merge when another editor saved meanwhile`:** open the stream's editor, **Edit as JSON**, add `"audio_language": "en"`, then have `otherEditor` turn `dash` on through the API, and wait for the page's next `GET /api/v1/streams/<n>` response (`page.waitForResponse`; the live feed's stream event invalidates the query). The text still holds `"en"` and not `dash`. **Save**: the review shows the behind note, and its change list holds `Language tag: Not declared → en` and no DASH line. **Confirm save**: one PUT, answered 412, and the merge dialog opens. **Discard mine**: the form shows `DASH` on. (The other editor's change is never reverted silently.)
    - **`Edit <section> opens the editor at that section`:**
      1. From the stream page, click `Edit Outputs`.
      2. The URL holds `?section=outputs`, and the focused element is the Outputs card's title.
    - **`a viewer can't open the editor`:** as a viewer, `go('/streams/<open>/edit')` lands on the Dashboard, and the open stream's page has no `Edit` link.
  - **`e2e/streams.spec.ts`:**
    - The outputs edit and the 412 race find `DASH`/`HTTP-TS` in the Outputs card. They are still `getByRole('checkbox', …)`, because the switches stay native checkboxes. Each save is now **Save**, then **Confirm save**. The 412 race meets the conflict after **Confirm save**.
    - The header-secret test uses **Edit as JSON** before `Stream document (JSON)`, and its two presses.
    - The C-2 test is kept as it is.
  - **`e2e/leave-guard.spec.ts`:** Task 8's version, unchanged (same names; `dirtyEdit` and `dirtyHere` flip `HTTP-TS` in the Outputs card).
  - **`e2e/deep-links.spec.ts`:** unchanged (`Input 1 URL` is made by the prefill).
  - **`e2e/a11y.spec.ts`:**
    - Keep Task 8's `the stream editor` entry; it now scans the full editor.
    - Add `{ name: 'new stream with errors', path: () => '/new-stream', open: (p) => p.getByRole('button', { name: 'Create stream' }).click(), ready: (p) => p.getByText('Give the stream a name.').first() }`.
    - Add `{ name: 'the stream editor, the review', path: () => `/streams/${streams.edit()}/edit?section=outputs`, open: async (p) => { await p.getByRole('checkbox', { name: 'HTTP-TS' }).click(); await p.getByRole('button', { name: 'Save' }).click(); }, ready: (p) => p.getByRole('heading', { name: 'Review the save' }) }`. It is not confirmed; the page is left with the leave guard's Leave.

- [ ] **Step 6: Update README and CHANGELOG**
  - **README's Pages table:**
    - **Stream editor:** `#/streams/<name>/edit`, editor: "One page for the fields of a stream, in sections with a section nav. Each unit is marked as its own or inherited, with Reset to template. You edit freely; Save checks everything and shows each error on its field and in a summary. Save then shows a review (what changes, what should happen, and a diff of the stored document against yours, secrets hidden); Confirm save sends it. Advanced (JSON) edits the same draft as JSON. Opened from the stream page's Edit, or a card's Edit."
    - **New stream:** "Create a stream on the same editor, with the same review."
    - **Stream:** append "Each configuration card has Edit for editors."
  - **CHANGELOG `### Added`:** "**The stream editor**: one page with a section nav for a stream's inputs, tracks and outputs (with hints and listener warnings), with Reset to template and Advanced (JSON). Checks run when you save, and every error shows on its field. Save shows a review with a diff before anything is sent, as in v1. New stream uses it too."

- [ ] **Step 7: Run the gates**

  Run `G-fast`, then `G-e2e e2e/stream-editor.spec.ts e2e/streams.spec.ts e2e/leave-guard.spec.ts e2e/deep-links.spec.ts --project main --project webkit`, then `G-a11y`. Expected: green.

  With `G-fast`, run `npm run budget`, and record the entry JS before and after this task in the commit body. If it grew by more than 8 KiB gzip, render `EditorPage` through `lazy()`, as Config's heavy part is, and run again. `DiffView` and `CodeEditor` are already lazy.

- [ ] **Step 8: Look**

  Screens:
  - the editor's top, with the nav;
  - Inputs, with two rows and their move buttons;
  - Outputs, with a listener note if the harness lacks a listener;
  - a refused Save: the summary, with the errors on their fields and the nav's counts;
  - the 422 state: two `publish://` inputs, with `Input 2 URL` marked;
  - the review step, with its change list, its effects and the diff, and the inheritance part on the inherit stream (not confirmed);
  - New stream's review, with `Nothing yet`;
  - Advanced (JSON) open;
  - a Pending section (Transcoder).

  Both themes. The editor and the review narrow too, with the nav above. The accessibility checklist (Look procedure 6) must also cover:
  - the nav's keyboard reach;
  - focus on the section title after a jump;
  - focus on the summary after a refused Save or a 422, and each summary line reaching its control;
  - focus on the review's heading when it opens, and on Save after Back to edit;
  - the diff's two sides reachable by keyboard, with their labels;
  - that the sticky SaveBar never covers the focused control.

- [ ] **Step 9: Commit**

  `feat(streams): a stream editor page that checks at Save, reviews a diff before sending, and keeps Advanced (JSON)` with the Co-Authored-By line.

**Size:** about 2.5 days of agent work.

- The draft, its conversions and keys, `prepare`, and the checks are about half a day.
- The model with the reworked `SaveFlow` (the JSON-mode dirty and type checks, and the JSON surface's pin, included), and the review (`review.ts`, `redactTyped`, `ReviewStep`, the masked merge view, the effects) are about a day.
- The page, nav, summary, SaveBar, UnitHead and the JSON mode are about half a day.
- The four sections, the moved tests and the e2e take the rest.

It is not split further. The review is the save flow, and the draft is what it saves, so a commit with one and not the other could not save; and the review's masking (`reviewDoc`, `redactTyped`, the merge view) must land with the first review that can show a typed URL. The sections that hold secrets, DVR and thumbnail went to Task 8c to keep it at this size. Round 5's fixes (the language tag, the typed-URL masking, the JSON-mode dirty and type checks, the merge view) added a quarter day, and round 6's (the JSON surface's pin, the nested-URL and `streamKey` rules, the off-value rule and `settle`, removed rows' errors) another quarter. The JSON pin must land with the first JSON save, for the same reason the masking must land with the first review.

---

### Task 8c: Play protection, input advanced options and headers, push destinations, DVR and thumbnail in the stream editor

This task adds the sections and row parts that carry secrets or live inside a list row, and the two small units left:

- Play protection;
- each input's advanced options (MPEG-TS program, PIDs, headers);
- Push destinations;
- Recording (DVR);
- Thumbnail.

It follows Task 8b's structures and editing model: a local draft edited freely, with every check at Save and the two-step Save.

**Files:**

- Create: `src/features/streams/editor/{HeadersEditor.tsx,HeadersEditor.test.tsx}`, `editor/sections/{Protection,Push,Dvr,Thumbnail}.tsx`.
- Modify:
  - `editor/{draft.ts,draft.test.ts,fields.ts,fields.test.ts,effective.ts,effective.test.ts,validate.ts,validate.test.ts,review.test.ts,model.test.tsx,EditorPage.tsx}`, `editor/sections/{Inputs.tsx,sections.test.tsx}`;
  - `src/ui/SecretField.tsx` and `SecretField.test.tsx`: `error`, `aria-invalid`, `aria-describedby` and an `inputRef`;
  - `e2e/stream-editor.spec.ts`, `e2e/streams.spec.ts` (the header-secret test may use the form), `e2e/a11y.spec.ts`;
  - `README.md`, `CHANGELOG.md`.

**Interfaces:**

- **Consumes:** Task 8b's `EditorModel`, `Draft` and its rows, `edit`, `shown`, `effectiveUnit`, `storedInputUrls`, `maskCountWarnings`, `prepare`, `FIELD_SPECS`, `editorFields`, `validate`, `warnings`, `knownUrls`, `reviewDoc` and `redactTyped`; Task 8's controlled `SecretField` (with `stored`); `redactUrl` and `MASK`.
- **`SecretField`** gains:
  - `error?: string`, shown as `Field` shows one: `p.field-error` with the `warn` icon and an id (`Field.tsx`; styled as `.invalid-feedback` in `ui.css`), plus `aria-invalid` and `aria-describedby` (hint, then error);
  - `inputRef?: Ref<HTMLInputElement>`, so the summary can focus it.

  The editor never keys a SecretField to reset it. Every way the draft changes under one shows correctly, because the field has no state about the value:
  - a save, or a 412 Overwrite (the refetched record holds `xxxxx`, and `stored` is true);
  - **Discard changes**, the 412 dialog's **Discard mine**, **Reload from disk**;
  - **Back to the form** from Advanced (JSON);
  - a row moved or removed.
- **`effective.ts` gains:**
  - `storedPassphrase(ctx): boolean`, which is `ctx.resolved?.outputs?.srt_passphrase === MASK`. The server unmasks against its resolved stream, so a stored passphrase, own or seeded from the template, is kept when `xxxxx` is sent back.
  - `storedPushUrls(ctx): string[]`, which is `ctx.resolved?.outputs?.push?.map((p) => p.url) ?? []`.
  - `storedHeader(ctx, url: string, name: string): boolean`. It is true when some input of `ctx.resolved` has exactly this `url` (compared as text, in the masked form both sides use) and holds a header `name`, its ASCII case ignored. That is `spec.KeepHeaders`' candidate rule (`internal/spec/unmask.go`, `storedHeader`). The client can't see whether several candidates hold distinct values; that rare case is left to the server's 422 on the row.
  - With a template changed in the draft (`effectiveUnit` step 3), these still read `ctx.resolved`. That is harmless: the units the base inherits are unknown then and show no controls, and the units the draft writes are judged by the server against the same stored stream.

- **The Inputs rows** gain a `details` `Advanced options for input {i+1}`, which replaces 8b's read-only line.
  - It sits in the row's body. The row's move and remove buttons stay in its header, outside the `details`.
  - Keyed by the row's id, its open state moves with the row.
  - The summary's link to a control inside it opens it first.

- **`HeadersEditor.tsx`:** `HeadersEditor({ model, input })` edits `input.headers`, an array of `HeaderRow`s.
  - **Each row** has:
    - `Header name {k}` (mono text);
    - `SecretField` `Value of header {k}`, with `stored={storedHeader(ctx, input.url, row.name)}`, read from the row's current name and the input's current URL;
    - `Remove header {k}`.

    Rows are numbered by position, so their names stay unique while names are empty or repeated.
  - **Add header** adds a row `{ id, name: '', value: '' }`. It is never disabled.
  - **Typing changes only the row typed in.** An empty name, two empty rows, or a name that passes through another row's name while being typed (`X-AB` to `X-A` beside an `X-A`) are all held as they are. Nothing is merged, dropped or cleared.
  - **The list's hint:** `Sent only to this URL's host and port.` (inventory 2.5, Inputs), then `Values are write-only: a stored one shows as xxxxx.`
  - **A stored value** stays `xxxxx` unless replaced, so the mask is sent back and the server keeps the value. **Keep** shows when the row's name and the input's URL are stored and the value is not the mask.
  - **A renamed header, or a changed URL,** keeps its `xxxxx` on screen: nothing is cleared while typing. Save then refuses a mask the server would refuse:
    - a row whose value is `xxxxx` and whose name, under the input's current URL, is not stored gives `xxxxx keeps a stored value only under its stored name: type the value, or set the name back.`;
    - when the input's URL equals none of `storedInputUrls(ctx)`, compared as text in the masked form both sides use (as `storedHeader` compares), each such row gives `This input's URL changed: type this header's value again, or set the URL back.` instead.

    Setting the name or URL back makes `stored` true again, and the error goes at the next Save. **Discard changes** also brings every mask back.
  - **Errors:**
    - an error on a row (its draft key `inputs.@{i}.headers.@{h}.name` or `.value`) shows under the row, with `aria-invalid` and `aria-describedby` on the control it names;
    - a 422 at `inputs.{i}.headers.{name}` is placed on the row with that name by `toKey`;
    - errors at `inputs.{i}.headers` (a name that is not a token, or more than 16) show under the list.
  - The value is never shown in clear once saved, nor in the review (`reviewDoc`).

- **`sections/Protection.tsx`:** the Play protection card (unit `outputs`, `Part of outputs: {mark}`):
  - the switch `Require a play token on every output`;
  - `SecretField` `SRT passphrase`, with `stored={storedPassphrase(ctx)}`.
- **`sections/Push.tsx`:** the Push destinations card (unit `outputs`, `Part of outputs: {mark}`).
  - Each row has `Push {i+1} URL` (mono text) and `Remove push {i+1}`; under the list, `Add push destination`, never disabled.
  - The hint is `The part ending in xxxxx (the stream key, shown by its first two characters) is kept as stored: leave it as it is. Change anything else in this URL and type the key again. Removing one of two destinations that show the same URL needs the other's key typed again.`
  - **The warnings** come from Task 8b's `maskCountWarnings`, run at Save on the push URLs against `storedPushUrls(ctx)`. They are the order warning and the count warning, with `key` in place of `secret` (`This URL showed {k} times when loaded. If they were different keys, the server can't tell which one this is and refuses it: type this one's key again.`).
    - `spec.KeepSecrets` gives one distinct stored value to every mask of its form, and n distinct values only to exactly n masks. The client can't see whether the stored keys were distinct, so it warns rather than refuses.
  - The live state per row is `ConfigView`'s (matched in order among equal redacted forms), shown as read-only text under the row.
- **`sections/Dvr.tsx`** and **`sections/Thumbnail.tsx`**: the cards of their units, with the rows below.

- **The field table, Task 8c's rows** (they replace Task 8b's placeholder rows). Number fields are text with `inputMode="numeric"`. Every check runs at Save.

  | Path                     | Section           | Control (label)                                                                                                                                                                     | Check at Save (= server rule, `internal/spec/validate.go` unless named)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Unit / reset | Secret                                                                                                                                                   |
  | ------------------------ | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `outputs.play_auth`      | Play protection   | switch `Require a play token on every output`, hint `The config needs sessions.token_secret. Turning it on ends the viewers who have no token.`                                     | –                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `outputs`    | –                                                                                                                                                        |
  | `outputs.srt_passphrase` | Play protection   | `SecretField` `SRT passphrase`, `stored={storedPassphrase(ctx)}`, hint `Asked of SRT players: 10 to 79 of A–Z, a–z, 0–9, . _ ~ -. Empty: none. xxxxx alone keeps the stored value.` | empty, or `MASK` when `storedPassphrase(ctx)`, or 10–79 bytes of `[A-Za-z0-9._~-]`: `10 to 79 of A–Z, a–z, 0–9, . _ ~ -.` Set (the mask included) with SRT off: `Turn SRT on, or leave this empty.` A mask with no stored passphrase is left to the server, whose refusal (`outputs.srt_passphrase: holds the redaction mask …`) lands on the field                                                                                                                                                                                                                                                                                                      | `outputs`    | write-only: `xxxxx` with Replace/Keep; never in clear after a save, nor in the review                                                                    |
  | `inputs[].program`       | Inputs            | in the row's `details`: `MPEG-TS program`, hint `Empty or 0: the first program. MPEG-TS inputs only (udp, srt, http, https, a .ts file).`                                           | a whole number 0–65535                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `inputs`     | –                                                                                                                                                        |
  | `inputs[].pids`          | Inputs            | same `details`: `PIDs to keep`, mono text, a comma list, hint `Empty: every PID of the program.`                                                                                    | each a whole number 0–8191, no repeats, at most 32                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `inputs`     | –                                                                                                                                                        |
  | `inputs[].headers`       | Inputs            | same `details`, for `http:`/`https:` URLs or when the row has headers: `HeadersEditor`                                                                                              | **name:** not empty (`Give the header a name, or remove the row.`); an RFC 9110 token; at most 64 bytes; no repeat in the input with its case ignored (`{name} is already a header of this input.`, on the later rows). **value:** 1–2048 bytes of visible ASCII, spaces and tabs, with no space or tab at either end, and no `xxxxx` as one word beside other text (`A value can't hold xxxxx beside other text: type the whole value.`); a mask must be stored under the row's name and the input's URL (above). At most 16 per input. Forbidden names (such as `Host`) and the rare multi-candidate mask are the server's; their 422 lands on the row | `inputs`     | value: `SecretField` per row (stored values `xxxxx` with Replace/Keep; a new value is a password field)                                                  |
  | `outputs.push[].url`     | Push destinations | per row `Push {i+1} URL`, mono text; `Remove push {i+1}`; `Add push destination`                                                                                                    | not empty (`Give this destination a URL, or remove it.`), at most 2048 bytes, at most 8, distinct. Two URLs that are equal and both contain `xxxxx` are not compared: they may be two stored keys on one app, which the server tells apart by order (`spec.KeepSecrets`). Only the server judges them                                                                                                                                                                                                                                                                                                                                                    | `outputs`    | as an input URL: the stored stream key shows as its first two characters then `xxxxx` (`RTMPKey`); a typed one shows in the review through `redactTyped` |
  | `dvr.retention_hours`    | Recording (DVR)   | `Keep for (hours)`, hint `Empty or 0: no recording. Turning it off keeps what was recorded until it ages out.`                                                                      | a whole number 0–8760                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `dvr`        | –                                                                                                                                                        |
  | `dvr.max_size_mb`        | Recording (DVR)   | `Size cap (MB)`, hint `Empty or 0: no cap. Past the cap the oldest recordings are pruned.`                                                                                          | 0, or 100–104857600; above 0 needs `Keep for` above 0                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `dvr`        | –                                                                                                                                                        |
  | `thumbnail.interval_sec` | Thumbnail         | `Seconds between shots`, hint `Empty or 0: no thumbnail.` + `RebuildHint`                                                                                                           | a whole number 0–3600 (`picture.Thumbnail.Validate`, at edit time). A thumbnail that is on needs the transcoder: the server's `thumbnails need the transcoder` lands on the Thumbnail card                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `thumbnail`  | –                                                                                                                                                        |
  | `thumbnail.height`       | Thumbnail         | `Height (px)`, hint `Empty or 0: 180 px.`                                                                                                                                           | 0, or an even whole number 2–720                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `thumbnail`  | –                                                                                                                                                        |
  | `thumbnail.quality`      | Thumbnail         | `JPEG quality`, hint `Empty or 0: 80.`                                                                                                                                              | a whole number 0–100                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `thumbnail`  | –                                                                                                                                                        |

- [ ] **Step 1: Write the failing tests**
  - **`draft.test.ts`**, add:
    - `headers become rows in key order, and rows become the object in row order`;
    - `pids "1, 2,3" become [1, 2, 3] at Save; "1,,x" gives the number error`.
  - **`validate.test.ts`**, add:
    - `passphrase 9 and 80 bytes fail, 10 and 79 pass, a "!" fails, set with SRT off fails`;
    - `a stored passphrase "xxxxx" passes; "xxxxx" with no stored passphrase is left to the server` (no client error);
    - `max_size_mb 50 fails, 100 passes, needs retention_hours`;
    - `thumbnail height 181 and 722 fail, 0 and 720 pass`;
    - `pids 8191 passes, 8192 and a repeat fail, 33 PIDs fail`;
    - `program 65536 fails`;
    - `a header name with a space fails; a 65-byte name fails; a value with a trailing space fails; "Bearer xxxxx" fails; "xxxxx" alone passes when stored`;
    - `a 17th header fails`;
    - `a push repeat fails; a 9th push fails`;
    - `two pushes that redact the same both pass`;
    - `removing one of two pushes that show the same masked URL warns on the other, and the save is not blocked`.
  - **`fields.test.ts`:** `no 8c spec is left pending`.
  - **`effective.test.ts`:**
    - `storedPassphrase reads resolved's outputs`.
    - `storedHeader matches the URL as text and the name with its case ignored; another URL or name is not stored`.
  - **`HeadersEditor.test.tsx`:**
    - `adding two headers before naming either keeps both rows`.
    - `typing X-Api-Key in a new row beside a stored X-Api keeps X-Api as xxxxx with Replace, and the new row as typed`.
    - `backspacing a name through a sibling's name (X-AB to X-A beside X-A) keeps both rows and both values`.
    - `Save with an empty name, or a name repeated with its case ignored, shows the error on that row and sends nothing; fixing it and saving round-trips` (the save is driven through the model, to the review, then Confirm save; one PUT, holding both headers).
    - `a stored value shows xxxxx with Replace; Keep sends xxxxx back; a new value is a password field; the value text is never in the DOM after Keep`.
    - `renaming a stored header keeps xxxxx on screen; Save refuses it with "xxxxx keeps a stored value only under its stored name …"; setting the name back saves`.
    - `Remove header 1 of 2: header 2 keeps its display` (a stored header 2 still shows `xxxxx` with Replace; a typed one stays a password field holding its text, without Replace).
    - `the list says "Sent only to this URL's host and port."`.
    - `Add header is never disabled; Save with 17 refuses with the count under the list`.
  - **`sections.test.tsx`:**
    - **Protection:**
      - `the passphrase is write-only`: a typed value is in no text node or `value` attribute after the save's re-render with the API's `xxxxx`, which then shows as stored, with Replace.
      - `Replace, type, then Discard changes shows xxxxx with Replace again` (the field follows the draft; no remount).
      - `Replace, type, then a 412's Discard mine, and Reload from disk, each show xxxxx with Replace again`.
      - `in Advanced (JSON), removing srt_passphrase and going back to the form shows the SRT passphrase field empty, without Replace` (moved from Task 8's `StreamEdit.test`).
      - `a value typed in the JSON shows in the field as typed, not as xxxxx, after Back to the form`.
      - `Replace and then Keep in the form writes xxxxx, and Edit as JSON shows it`.
      - `saving twice on a stream with a stored passphrase sends a PUT each time`. The first save sets a new passphrase; the refetched record holds `xxxxx`; the second save, of another field, is sent.
    - **Inputs:**
      - `Advanced options holds program, PIDs and headers; a summary link to an error inside it opens it`.
      - `after Move input 2 up, input 1's Advanced options are open if input 2's were`.
      - `a 422 on a header name marks that row` (the error text `inputs[0].headers["Host"]: may not be set …`).
      - `changing the URL of an input with stored headers keeps xxxxx on screen; Save refuses each with "This input's URL changed …"; setting the URL back saves with xxxxx sent`.
      - `Move input 2 up: each header shows as it did on its own row`. Input 1 has a stored header `X-A` (`xxxxx`); input 2 has a new header whose value is being typed. After the move, row 1's value is a password field holding the typed text, without Replace, and row 2's `X-A` shows `xxxxx` with Replace.
      - `Keep on a header is offered only where the stored input with that URL holds that name`.
    - **Push:** `Add push destination is never disabled; Remove; a 422 at outputs.push.1.url marks Push 2 URL`, and `the hint says removing one of two same-looking destinations needs the other's key again`.
    - **DVR and Thumbnail:** `their controls show the resolved values with the unit's mark; an edit sets the draft; a 422 at their path marks the control`.
  - **`review.test.ts`**, add: `a typed header value and push key read "(replaced)" in the review, the push URL as rtmp://127.0.0.1:9/live/abxxxxx (replaced); a renamed header's line reads "removed" and "added"`.
  - **`model.test.tsx`**, add:
    - `a save with an unnamed or repeated header row sends nothing, and the summary's line focuses that row's name`.
    - `after a 412, the merge view shows typed header values, the typed passphrase and a typed push key as (replaced); a stored push URL shows as it is` (the values are looked for in every text node and attribute of the dialog).
  - **`SecretField.test.tsx`**, add:
    - `an error sets aria-invalid and describes the input`.
    - `inputRef reaches the input`.

- [ ] **Step 2: Run them and watch them fail**

  Run: `G-unit src/features/streams src/ui/SecretField.test.tsx`. Expected: FAIL.

- [ ] **Step 3: Implement**

  Build `HeadersEditor`, the advanced options, `Protection`, `Push`, `Dvr` and `Thumbnail`, their checks and `FIELD_SPECS` rows, and the `SecretField` additions. Remove the Inputs read-only line and those sections' `Pending`.

- [ ] **Step 4: Run them and watch them pass**

  Run: `G-unit src`. Expected: PASS.

- [ ] **Step 5: e2e**
  - **`e2e/stream-editor.spec.ts`:** the round trip keeps Task 8b's steps and expectations (two presses, one PUT, each save toasting `Saved: the stream stays disabled.`). It gains these, before **Save** (step 4):
    - **Play protection:** `SRT` on (Outputs), and `SRT passphrase` set to a random 16-character value V2, made in the test and never printed.
    - **Inputs:** in the http input's Advanced options, **Add header** twice. Type `X-Osc` into `Header name 1` and a random 24-character value V1 into `Value of header 1`. Leave header 2 empty, and set `MPEG-TS program` to 1.
    - **Push destinations:** **Add push destination** `rtmp://127.0.0.1:9/live/` followed by a random key V3 (a target, never connected: the stream is disabled).
    - **Recording (DVR):** `Keep for (hours)` 2, `Size cap (MB)` 200.
    - **Thumbnail:** `Seconds between shots` 30, `Height (px)` 240, `JPEG quality` 70.

    Then the round trip continues:
    - The first **Save** is refused: `Header name 2` shows `Give the header a name, or remove the row.`, and no PUT is made. **Remove header 2**, then **Save**: the review opens.
    - **No secret in the review:** one `page.evaluate((vs) => …, [V1, V2, V3])` compares in the page and returns only booleans: whether `document.documentElement.outerHTML` contains any of them, and whether any element of the review region contains one in its `textContent`. Both must be `false`. The review's change list holds `SRT passphrase: set` and `Input 1, header X-Osc: added`.
    - **Confirm save:** one PUT.
    - After the reload:
      - the header `X-Osc` shows `xxxxx` with Replace, and `MPEG-TS program` is 1;
      - `Push 1 URL` ends with `xxxxx` (the server keeps V3's first two characters before it), the boolean check finds no V3, and `SRT passphrase` is `xxxxx` with **Replace**;
      - the DVR values are 2 and 200, and the thumbnail values are 30, 240 and 70.
    - **A second save keeps the secrets:** set `JPEG quality` to 71, **Save**, then **Confirm save**. The PUT answers 200, and the toast reads `Saved: the stream stays disabled.`.
    - The API shows `headers: { 'X-Osc': 'xxxxx' }`, `program: 1`, the push URL masked, `srt_passphrase: 'xxxxx'`, `dvr`, and `thumbnail` with quality 71.
    - **The no-echo check** (the same booleans for the whole page and every `input` and `textarea`'s `value` property) runs after each save and after the reload, for V1, V2 and V3. Nothing reads the page's HTML into Node, so a failing assertion can't print a secret into the test output.
    - **The last step, `a changed URL keeps the mask until Save`:** change the http input's URL to `http://127.0.0.1:9/other.m3u8`. `Value of header 1` still shows `xxxxx`. **Save** refuses it with `This input's URL changed …` and makes no PUT. **Discard changes** brings the stored URL back.
  - **New, `a header refused by the server lands on its row`:**
    - `otherEditor` creates its own stream `osc-ed-<Date.now() base 36>`, disabled, with the one input `http://127.0.0.1:9/x.m3u8` (`HeadersEditor` shows only for an http or https URL or when headers exist), and deletes it in `afterEach`.
    - In its editor, open `Advanced options for input 1`, add a header named `Host` with a value, and press **Save**, then **Confirm save**. The PUT answers 422.
    - The `Host` row's name input has `aria-invalid="true"`, the nav's `Inputs` says `1 error`, and the summary's line focuses that row's name.
  - **`e2e/a11y.spec.ts`:** add `{ name: 'the stream editor, inputs advanced', path: () => `/streams/${streams.edit()}/edit?section=inputs`, open: (p) => p.getByText('Advanced options for input 1').click(), ready: (p) => p.getByLabel('PIDs to keep').first() }`.

- [ ] **Step 6: Update README and CHANGELOG**
  - **README's Stream editor row** adds "play protection with a write-only SRT passphrase, each input's program, PIDs and headers (write-only), push destinations, recording and thumbnail".
  - **CHANGELOG:** extend Task 8b's bullet with "play protection, each input's advanced options and headers, push destinations, recording and thumbnail".

- [ ] **Step 7: Run the gates**

  Run `G-fast` (with the entry JS recorded, as in Task 8b), then `G-e2e e2e/stream-editor.spec.ts e2e/streams.spec.ts --project main --project webkit`, then `G-a11y`. Expected: green.

- [ ] **Step 8: Look**

  Screens:
  - Play protection with a stored passphrase (`xxxxx`, Replace);
  - Inputs, with one input's advanced options open, a stored header (`xxxxx`, Replace) and an unnamed row refused at Save;
  - a header 422 on its row;
  - Push destinations with two rows;
  - DVR and Thumbnail;
  - the review with `SRT passphrase: set` and a header line.

  Both themes, and Inputs narrow. The accessibility checklist covers the `details` keyboard use, the header rows' names, and the SecretField's Replace and Keep focus moves.

- [ ] **Step 9: Commit**

  `feat(streams): play protection, input options and write-only headers, push destinations, DVR and thumbnail in the stream editor` with the Co-Authored-By line.

**Size:** about 1.25 days of agent work. The headers are about half a day: the rows, the mask rules at Save, and the tests the user asked for. Play protection with its moved secret tests, Push, and DVR and Thumbnail (ports of `StreamForm`'s controls) take the rest.

---

### Task 8d: Transcoder and watermark in the stream editor

This task adds the last two sections of the editor: Transcoder (the ladder with quality presets, and the audio) and Watermark. After it, every field of the v2 `Stream` has a control. It follows Task 8b's structures and editing model: rungs are draft rows with ids, numbers are text, and every check runs at Save.

**Files:**

- Create: `src/features/streams/editor/sections/{Transcoder.tsx,Watermark.tsx}`, `editor/presets.ts`, `presets.test.ts`, `editor/sections/transcode.test.tsx`, `src/features/assets/AssetPreview.tsx`, `AssetPreview.test.tsx`.
- Modify:
  - `editor/{draft.ts,draft.test.ts,fields.ts,fields.test.ts,validate.ts,validate.test.ts,review.test.ts,EditorPage.tsx}`, `editor/sections/sections.test.tsx`; delete `editor/sections/Pending.tsx`;
  - `e2e/stream-editor.spec.ts`, `e2e/a11y.spec.ts`, `src/styles/editor.css`;
  - `README.md`, `CHANGELOG.md`.

**Interfaces:**

- **Consumes:**
  - Task 8b's `EditorModel`, `Draft` and `RungRow`, `edit`, `resetUnit`, `shown`, `effectiveUnit`, `UnitHead`, `FIELD_SPECS`, `placeCheck`, `prepare` and `validate`;
  - `validName` (rendition labels share the name rule);
  - `useAssets()` (`/api/v1/assets`, `kind` `image` or `font`) and `apiBlob`;
  - `Segmented`, `Field` and `Card`.
- **`presets.ts`:**
  - `export const QUALITY_PRESETS = [{ id: '2160p', height: 2160, bitrate_kbps: 15000 }, { id: '1440p', height: 1440, bitrate_kbps: 8000 }, { id: '1080p', height: 1080, bitrate_kbps: 4500 }, { id: '720p', height: 720, bitrate_kbps: 2500 }, { id: '480p', height: 480, bitrate_kbps: 1200 }, { id: '360p', height: 360, bitrate_kbps: 800 }] as const`.
  - `presetOf(r: RungRow): PresetId | 'custom'` matches the height and bitrate texts together.
  - `applyPreset(r: RungRow, id: PresetId): RungRow` sets both, and keeps the label and the rest.
  - `X264_PRESETS` is the ten x264 preset names, `ultrafast` to `placebo`, and `NVENC_PRESETS` is `p1`–`p7`. Both are datalist suggestions.
  - `nextLabel(rows: RungRow[], height?: number): string` gives `{height}p`, or `copy`, made distinct with `-2`, `-3` and so on.
  - `export const WATERMARK_DIRECTIVES = ['%Y', '%m', '%d', '%H', '%M', '%S', '%%']`.
- **`AssetPreview.tsx`:** `AssetPreview({ name, size })` is a decorative preview (`alt=""`) of an image asset.
  - It is fetched with `apiBlob('/api/v1/assets/{name}')`. The object URL is revoked and the fetch aborted on unmount and on a name change.
  - It sits on a CSS checkerboard (`conic-gradient`), so a white logo shows in both themes.
  - A 404 shows the `assets` icon and `Not in Assets`. Task 11 reuses it.
- **The Transcoder section** (units `transcode.renditions` and `transcode.audio`, each with its own `UnitHead`):
  - **Card-level errors.** An error placed on `transcode` (the server's edit-time `Check`, such as `encoding needs the transcoder, which is not configured`) shows at the top of the card as `div.alert.alert-danger`, with the `warn` icon and the text redacted.
  - **Ladder.**
    - The intro is `Each rendition is served as <name>_<label>. No rendition: the source is served as it comes.`
    - Each rung is a `div.rung` with a header and a body.
      - The header holds the row actions `Move rendition {i+1} up`, `Move rendition {i+1} down` and `Remove rendition {i+1}`, named by position so they stay unique while labels are empty or equal.
      - The body is a `details` whose `summary` reads `{label} · {height}p · {bitrate} kbit/s`, or `{label} · copy of the source`, as typed.
      - Keyed by the row's id, the open state moves with the rung, and focus after a move follows Task 8b's rule for inputs.
      - The summary's link to an error inside a closed rung opens it.
    - **Add rendition** fills `QUALITY_PRESETS` 720p with `nextLabel`. It is never disabled: a 9th rung is refused at Save with `At most 8 renditions.`.
    - Removing the last rung:
      - with a template, writes `renditions: []` (the off value) and says `No ladder: the template's ladder is not used.`;
      - without one, leaves the key out, unless the base stores `renditions: []` (Task 8b's off-value rule).
    - **Reset to template** brings the template's ladder back.
  - **Explicit choices act at once** (Task 8b's model): the `Quality preset` select fills height and bitrate; turning `Copy` on clears the rung's other fields; choosing an encoder other than NVENC clears `no_fallback`. Typing never clears anything.
  - **Audio.**
    - It is a `form-switch` `Copy the source's audio`, then, when off, three controls. Their defaults are worded as the child runs them (`transcode.go:174`, `native/pipeline.go` `resolveAudio`: 0 runs as 128 kbit/s, 48000 Hz, stereo):
      - `Audio bitrate (kbit/s)`, hint `Empty or 0: 128 kbit/s.`;
      - `Channels`, a select of `Default (stereo)` (0), `1 (mono)`, `2 (stereo)`, `6 (5.1)` and `8 (7.1)`, the counts the child encodes (`native/audio.go` `channelLayout`);
      - `Sample rate`, a select of `Default (48000 Hz)` (0), `44100 Hz` and `48000 Hz`.
    - **A value the lists lack** (from JSON, a template or a migration, such as 3 channels or 32000 Hz) is added as one more option, `{n} (as stored)`, selected. The server's save accepts any value ≥ 0 (`transcode.New` checks only that, `internal/transcode/transcode.go:432–436`), so it stays savable.
    - **The channel warning** (`warnings`, at Save): a count other than 0, 1, 2, 6 or 8 gives `The transcoder can encode 1, 2, 6 or 8 channels.` It does not block: the PUT passes, and the stream fails when it runs (`unsupported channel count`).
    - **No ladder.** When the effective ladder is known and empty, the stream is passthrough. What the audio block shows depends on the **effective** audio unit (`effectiveUnit` on `transcode.audio`, own or inherited), because `spec.Validate` runs on the resolved stream (`Transcode.validate`: `!ladder && t.Audio != nil && !t.Audio.Copy`):
      - effective audio absent: the block shows only `No transcoder: the source's audio passes as it comes. Add a rendition to set the audio.` No switch or control is shown, and no check runs;
      - effective audio with Copy on: the switch shows, on, and passes;
      - an audio unit the draft writes, with Copy off: the controls show, and Save refuses it with `Without a ladder the audio can only be copied. Add a copy rendition to keep the source video.`;
      - an audio unit inherited from the template, with Copy off (for example after removing the last own rung under a template whose audio is encoded): the switch shows, and Save refuses it with `The template's audio is encoded: turn Copy the source's audio on.` Turning it on seeds the unit (`edit`) and writes `{ copy: true }`;
      - effective audio unknown (after a reset, or a template change): no check, left to the server's 422.
  - **The Advanced options** under the ladder are a single `details`, holding nothing but `Changing the ladder or the audio rebuilds the stream: its viewers reconnect.` (`RebuildHint`).
- **The Watermark section** (unit `transcode.watermark`):
  - **Card-level errors:** the errors `placeCheck` puts on `transcode.watermark` show at the top of the card, as on Transcoder.
  - `Segmented` `Watermark`: `Off`, `Image` and `Text`. The server takes exactly one of text and image, or nothing.
    - `Off` writes `{}` with a template (the off value), and leaves the key out without one, unless the base stores `watermark: {}` (Task 8b's off-value rule).
    - Choosing a kind clears the other kind's fields (an explicit choice).
  - **No control is disabled for another section's value.** Instead these notes show:
    - When the effective ladder is known and empty, `A watermark needs at least one rendition: add one in Transcoder.`. A ladder inherited from the template counts, and an unknown ladder (a new stream with a template) shows no note.
    - When the effective ladder has a copy rung, `A rendition that copies the source's video can't carry a watermark: {label} copies it.` (ruling R-C5, `internal/transcode/transcode.go:527–537`).

    Save then checks the rules (below).
  - **When `/assets` can't be read** (Assets.tsx's case: a 409 `assets_off`, or any other failure), the Image and Font selects still render:
    - a stored name stays selected, as `{name} (not in Assets)`;
    - the selects offer only that name (and `Built-in DejaVu Sans` for Font);
    - the note under them is `Assets are off on this server (server.assets_dir).` for `assets_off`, or `The asset list could not be read.` with a **Retry** button for another failure;
    - `AssetPreview` shows its placeholder (the `assets` icon and `Not in Assets`), and fetches nothing while the list is off.
    - The section stays savable: an asset the server can't find is its edit-time 422, placed on the card.
  - **The shared controls:**
    - `Position` is five radios: `Top left` (`tl`, the default for ""), `Top right`, `Bottom left`, `Bottom right` and `Centre` (`c`).
    - `Opacity (%)`, with the hint `Empty or 0: 100 %.`
    - `Size (% of the height)`, with the hint `Empty or 0: 5 % for text, 15 % for an image.`
  - **The Text hint:** `At most 256 bytes. A clock can be drawn with %Y %m %d %H %M %S (and %% for a %). The time zone applies only to them.`
- **The field table, Task 8d's rows** (they replace Task 8b's placeholder row). Number fields are text with `inputMode="numeric"`. Every check runs at Save.

  | Path                                      | Section    | Control (label)                                                                                                                                                                                          | Check at Save (= server rule)                                                                                                                                                                                                                                                                                                             | Unit / reset           | Secret |
  | ----------------------------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- | ------ |
  | `transcode.renditions[].label`            | Transcoder | `Label`, mono text                                                                                                                                                                                       | `validName`; distinct in the ladder; at most 8 rungs (spec)                                                                                                                                                                                                                                                                               | `transcode.renditions` | –      |
  | `transcode.renditions[].copy`             | Transcoder | switch `Copy of the source (no encode)`. Turning it on hides and clears every other field of the rung                                                                                                    | a copy rung sets nothing but its label (spec; met by the clearing)                                                                                                                                                                                                                                                                        | `transcode.renditions` | –      |
  | `transcode.renditions[].height`           | Transcoder | `Quality preset` select (`2160p` … `360p`, `Custom`), which fills height and bitrate; then `Height (px)`. Editing either field shows `Custom`                                                            | an even whole number 2–4320 (spec)                                                                                                                                                                                                                                                                                                        | `transcode.renditions` | –      |
  | `transcode.renditions[].bitrate_kbps`     | Transcoder | `Bitrate (kbit/s)`                                                                                                                                                                                       | a whole number above 0 for an encode (spec)                                                                                                                                                                                                                                                                                               | `transcode.renditions` | –      |
  | `transcode.renditions[].max_bitrate_kbps` | Transcoder | `Peak bitrate (kbit/s)`, hint `Empty or 0: the same as the bitrate.` (`resolveRung`)                                                                                                                     | a whole number ≥ 0 (`transcode.New`, edit time)                                                                                                                                                                                                                                                                                           | `transcode.renditions` | –      |
  | `transcode.renditions[].encoder`          | Transcoder | `Encoder` select: `Default (x264)` (""), `x264`, `NVENC` (`nvenc`) (`transcode.go:161–163`: "" is x264)                                                                                                  | one of those (spec)                                                                                                                                                                                                                                                                                                                       | `transcode.renditions` | –      |
  | `transcode.renditions[].preset`           | Transcoder | `Encoder preset`, mono text with a `datalist` (`X264_PRESETS` or `NVENC_PRESETS` by encoder), hint `Empty: veryfast for x264, p4 for NVENC.` (`native/encoder.go:24`, `resolveRung`)                     | with `nvenc`: empty or `p1`–`p7` (`transcode.New`'s `wireEncoder`, edit time). With x264 (or ""), a name outside `X264_PRESETS` is a warning, not a block: `x264 knows ultrafast to placebo; another name fails when the stream runs.` The server never checks an x264 preset, and the child's libx264 refuses an unknown one at run time | `transcode.renditions` | –      |
  | `transcode.renditions[].b_frames`         | Transcoder | `B-frames` select: `Encoder default (2)` (0), `None` (-1), `1`, `2`, `3`; a stored value outside them is added as `{n} (as stored)`                                                                      | -1 to 3 (`maxBFrames = 3`, `transcode.New`, edit time): `B-frames go from none to 3.`                                                                                                                                                                                                                                                     | `transcode.renditions` | –      |
  | `transcode.renditions[].no_fallback`      | Transcoder | checkbox `Fail instead of falling back to x264`, shown only for `NVENC`                                                                                                                                  | needs encoder `nvenc` (spec; hidden and cleared when another encoder is chosen)                                                                                                                                                                                                                                                           | `transcode.renditions` | –      |
  | `transcode.audio.copy`                    | Transcoder | switch `Copy the source's audio`                                                                                                                                                                         | –                                                                                                                                                                                                                                                                                                                                         | `transcode.audio`      | –      |
  | `transcode.audio.bitrate_kbps`            | Transcoder | `Audio bitrate (kbit/s)`, hint `Empty or 0: 128 kbit/s.`                                                                                                                                                 | a whole number ≥ 0 (edit time). An effective audio unit (own or inherited) with Copy off and an effective ladder known and empty fails (spec, whole stream). No effective audio unit passes                                                                                                                                               | `transcode.audio`      | –      |
  | `transcode.audio.channels`                | Transcoder | `Channels` select (`Default (stereo)`, 1, 2, 6, 8), plus `{n} (as stored)`                                                                                                                               | a whole number ≥ 0 (edit time); outside {0, 1, 2, 6, 8}: the channel warning                                                                                                                                                                                                                                                              | `transcode.audio`      | –      |
  | `transcode.audio.sample_rate`             | Transcoder | `Sample rate` select (`Default (48000 Hz)`, 44100, 48000), plus `{n} (as stored)`                                                                                                                        | a whole number ≥ 0 (edit time)                                                                                                                                                                                                                                                                                                            | `transcode.audio`      | –      |
  | `transcode.watermark.image`               | Watermark  | `Image` select of the `image` assets (`useAssets`), with `AssetPreview` at 96 px. A stored name that is not in Assets shows as `{name} (not in Assets)`                                                  | kind Image needs one; `^[a-z0-9][a-z0-9_-]{0,63}\.(png\|jpg\|jpeg)$` (spec). Not in Assets: a warning, not a block (the server decodes it at edit time)                                                                                                                                                                                   | `transcode.watermark`  | –      |
  | `transcode.watermark.text`                | Watermark  | `Text`, text, with the Text hint                                                                                                                                                                         | kind Text needs one (spec); at most 256 bytes; `%` only before `Y m d H M S %`, and not last; no control character (`picture.validateText`, edit time)                                                                                                                                                                                    | `transcode.watermark`  | –      |
  | `transcode.watermark.font`                | Watermark  | `Font` select: `Built-in DejaVu Sans` (""), then the `font` assets                                                                                                                                       | needs text; a ttf/otf asset name (spec). Not in Assets: a warning                                                                                                                                                                                                                                                                         | `transcode.watermark`  | –      |
  | `transcode.watermark.time_zone`           | Watermark  | `Time zone`, text with a `datalist` from `Intl.supportedValuesOf('timeZone')` (built in, no dependency), hint `An IANA zone such as Asia/Ho_Chi_Minh, for the clock directives in the text. Empty: UTC.` | `Local` fails (`Use an IANA name such as Asia/Ho_Chi_Minh, not Local.`). A zone the browser does not list is a warning, not a block: the server's `time.LoadLocation` judges it at edit time                                                                                                                                              | `transcode.watermark`  | –      |
  | `transcode.watermark.position`            | Watermark  | radios `Position`                                                                                                                                                                                        | one of `tl`, `tr`, `bl`, `br`, `c` (spec)                                                                                                                                                                                                                                                                                                 | `transcode.watermark`  | –      |
  | `transcode.watermark.opacity_pct`         | Watermark  | `Opacity (%)`                                                                                                                                                                                            | a whole number 0–100 (`picture.Watermark`, edit time)                                                                                                                                                                                                                                                                                     | `transcode.watermark`  | –      |
  | `transcode.watermark.size_pct`            | Watermark  | `Size (% of the height)`                                                                                                                                                                                 | a whole number 0–50 for text, 0–100 for an image (edit time)                                                                                                                                                                                                                                                                              | `transcode.watermark`  | –      |
  - **The rules across units** read the effective value (`effectiveUnit`) of **every** unit they involve: the ladder (`transcode.renditions`), the audio (`transcode.audio`) and the watermark (`transcode.watermark`), own or inherited, as `spec.Validate` reads the resolved stream. Each is skipped when any unit it involves is unknown:
    - a drawing effective watermark needs at least one rendition (spec, whole stream). On the section: `A watermark needs at least one rendition.` when the draft writes the watermark, or `The template's watermark draws: choose Off.` when it is inherited;
    - an effective audio unit with Copy off needs at least one rendition (spec, whole stream; `t.Audio != nil && !Copy`). On the audio block: `Without a ladder the audio can only be copied. Add a copy rendition to keep the source video.` when the draft writes it, or `The template's audio is encoded: turn Copy the source's audio on.` when it is inherited. With no effective audio unit, nothing is checked;
    - a drawing effective watermark with any copy rung in the effective ladder fails (R-C5, edit time): `{label} copies the source's video and can't carry a watermark.`, on the section.
    - So removing the last own rung under a template whose audio is encoded, or whose watermark draws, writes `renditions: []`, and Save refuses it with the template wording, as the server would.
  - **When the rules run on the server.**
    - Rules marked "spec" are refused at every save (`spec.Validate`).
    - Rules marked "edit time" are refused at save only for a stream the edit starts or changes (`judge` → `Check` builds `transcode.New` and checks the thumbnail). A disabled stream saves with them, and Enable then gets the 422 (Task 8's `StateAction` shows it).
    - The client checks both kinds at Save, before any request. The server's refusals still land on their cards through `placeCheck`, for the rules only the server can judge: assets, a transcoder that is not configured, and zones the browser does not know.
  - **The review** (Task 8b's `effectsOf`) says `The stream is rebuilt: its viewers reconnect.` and `The transcoder restarts.` for a ladder or audio change, and `Applied to the running stream` for a watermark change while both sides have a ladder (`spec.Diff`).

- [ ] **Step 1: Write the failing tests**
  - **`presets.test.ts`:**
    - `applyPreset 720p sets 720 and 2500 and keeps the label`.
    - `presetOf is custom when either differs`.
    - `nextLabel gives 720p, then 720p-2`.
  - **`draft.test.ts`**, add: `a ladder of two rungs round-trips through fromDoc and toDoc; no rung with a template writes renditions: []`.
  - **`validate.test.ts`**, add:
    - `height 4322 and an odd height fail; 4320 passes`.
    - `bitrate 0 fails for an encode, not for a copy`.
    - `no_fallback without nvenc fails`.
    - `a repeated label fails; two empty labels each fail the name rule`.
    - `a 9th rung fails with "At most 8 renditions."`.
    - `an audio unit with Copy off and no rung fails; copy passes`.
    - `no ladder and no audio unit passes`.
    - `encoded audio with an inherited ladder passes`.
    - `Reset an own renditions: [] to the template: the watermark and encoded audio pass` (the ladder is then unknown; left to the server).
    - `a watermark with both text and image fails; with neither and a position fails`.
    - `font without text fails`.
    - `a watermark with no rung fails`.
    - `a watermark on a stream that inherits its ladder passes`.
    - `own renditions: [] under a template with encoded audio fails with "The template's audio is encoded: turn Copy the source's audio on."; with audio copy written passes`.
    - `own renditions: [] under a template whose watermark draws fails with "The template's watermark draws: choose Off."; Off (writes {}) passes`.
    - `a watermark with a copy rung fails`.
    - `text size 51 fails, image size 100 passes, opacity 101 fails`.
    - `an NVENC preset p8 fails; p7 and empty pass; an x264 preset outside X264_PRESETS warns and passes; veryfast neither warns nor fails`.
    - `b_frames 4 fails; -1 and 3 pass`.
    - `text of 257 bytes fails; "%Q" fails; a lone "%" at the end fails; a tab fails; "%H:%M %%" passes`.
    - `time zone Local fails; an unknown zone passes with a warning`.
    - `8 channels passes with no warning; a stored 3 channels saves with the warning "The transcoder can encode 1, 2, 6 or 8 channels."`.
    - `new stream with a template: no ladder check on the client`.
  - **`review.test.ts`**, add: `a ladder change says the stream is rebuilt and the transcoder restarts; a watermark change with a ladder on both sides is applied to the running stream`.
  - **`transcode.test.tsx`:**
    - `Add rendition makes 720p at 2500 kbit/s; the summary reads "720p · 720p · 2500 kbit/s"`.
    - `Add rendition is never disabled; a 9th rung is refused at Save`.
    - `choosing 1080p fills height and bitrate; editing height shows Custom`.
    - `typing a label equal to another rung's keeps both rungs; Save marks the later one`.
    - `Copy hides and clears the other fields`.
    - `Move up/down reorders; Remove the last with a template writes renditions: []`.
    - `after Move rendition 2 up, rung 1's details are open if rung 2's were, and focus is on Move rendition 1 down`.
    - `NVENC shows "Fail instead of falling back to x264"; x264 hides and clears it`.
    - `B-frames offers Encoder default (2), None, 1, 2 and 3; a stored 4 shows as "4 (as stored)"`.
    - `audio: Copy hides the three controls; without a rung and with an audio unit, Save gives the hint`.
    - `without a rung and without an audio unit, the audio block reads "No transcoder: the source's audio passes as it comes." and shows no hint`.
    - `without an own rung and with the template's encoded audio, the switch shows, and Save gives "The template's audio is encoded: turn Copy the source's audio on."; turning it on writes { copy: true }`.
    - `Channels offers Default (stereo), 1 (mono), 2 (stereo), 6 (5.1) and 8 (7.1); Sample rate offers Default (48000 Hz), 44100 Hz and 48000 Hz; the Peak hint reads "Empty or 0: the same as the bitrate."; the Encoder select reads "Default (x264)"`.
    - `a stored 32000 Hz shows as "32000 (as stored)" and saves unchanged`.
    - `a 422 at transcode.renditions.1.height marks Height (px) of rung 2, and the summary's line opens it`.
    - `a transcode check error shows at the top of the card`.
    - `each unit has its own mark and Reset to template`.
  - **`sections.test.tsx` (Watermark):**
    - `Off/Image/Text: choosing one clears the other kind's fields`.
    - `Image lists image assets and previews the chosen one`.
    - `Font lists font assets after Built-in DejaVu Sans`.
    - `with the effective ladder empty, the note shows and the controls stay enabled; Save with Text refuses with "A watermark needs at least one rendition."`.
    - `the section has no note when the ladder is inherited`.
    - `Reset an own renditions: [] to the template: no note` (the ladder is unknown, not known and empty).
    - `a copy rung shows the R-C5 note`.
    - `Off with a template writes {}`.
    - `a "transcode: watermark:" check error shows at the top of the card`.
    - `with /assets answering 409 assets_off, a stored image stays selected as "logo.png (not in Assets)", the note reads "Assets are off on this server (server.assets_dir).", and the preview shows its placeholder without a fetch`.
    - `with /assets failing otherwise, the note offers Retry`.
  - **`AssetPreview.test.tsx`:**
    - `fetches once, revokes and aborts on unmount and on a name change`.
    - `a 404 says "Not in Assets"`.
  - **`fields.test.ts`:**
    - `FIELD_SPECS has no pending entry left: every path's control is implemented`.

- [ ] **Step 2: Run them and watch them fail**

  Run: `G-unit src/features/streams/editor src/features/assets`. Expected: FAIL.

- [ ] **Step 3: Implement `presets`, `AssetPreview`, the Transcoder and Watermark sections, their checks and `FIELD_SPECS` rows; delete `Pending`**

- [ ] **Step 4: Run them and watch them pass**

  Run: `G-unit src`. Expected: PASS.

- [ ] **Step 5: e2e**
  - **`e2e/stream-editor.spec.ts`:** the round trip gains two steps before **Save**. It runs on its own disabled stream, so no transcoder starts and no edit-time check runs, and each save is still two presses and still toasts `Saved: the stream stays disabled.` (Task 8b).
    - **Transcoder:**
      - **Add rendition** (labelled `720p`).
      - In that rung, choose `Quality preset` `480p`, which changes only the height and bitrate, then type `sd` into `Label` and set `Encoder` to `x264`.
      - Leave `Copy the source's audio` off (a ladder with no audio unit encodes with the defaults), and set `Audio bitrate (kbit/s)` to 128 and `Channels` to `2 (stereo)`, which writes the audio unit.
    - **Watermark:** choose `Text`, type `osc %H:%M`, choose `Bottom right`, and set `Opacity (%)` to 60.
    - The review lists the rendition and the watermark, and says `The transcoder restarts.` only if the stream were running. It is disabled here, so it says `It stays disabled …`.
    - After the reload:
      - the rung's summary reads `sd · 480p · 1200 kbit/s`;
      - the audio values are 128 and stereo;
      - the watermark is Text `osc %H:%M` at Bottom right, 60 %.
    - The API shows `transcode: { renditions: [{label:'sd', height:480, bitrate_kbps:1200, encoder:'x264'}], audio: {bitrate_kbps:128, channels:2}, watermark: {text:'osc %H:%M', position:'br', opacity_pct:60} }`.
  - **New, `a bad rung is refused before any request`:**
    1. **Add rendition**, then type `bad label` (with a space) into its `Label`, and press **Save**.
    2. No PUT is made and no review opens. The summary lists `Transcoder: Label: …`, and the nav's `Transcoder` says `1 error`.
    3. The summary's line opens the rung and focuses `Label`, which shows the name rule.

    A server 422 inside a rung is covered by the unit test `a 422 at transcode.renditions.1.height marks Height (px) of rung 2, and the summary's line opens it`. The client mirrors every save-time rule of the ladder, so the UI can't send one that the server's `spec.Validate` refuses.
  - **`e2e/a11y.spec.ts`:** add `{ name: 'the stream editor, a rung open', path: () => `/streams/${streams.edit()}/edit?section=transcoder`, open: async (p) => { await p.getByRole('button', { name: 'Add rendition' }).click(); }, ready: (p) => p.getByLabel('Quality preset').first() }`. It is not saved; the page is left with the leave guard's Leave.

- [ ] **Step 6: Update README and CHANGELOG**
  - **README's Stream editor row** adds: "the ladder with quality presets (2160p to 360p), the audio, and the watermark (an image from Assets with a preview, or text with a font and a clock)".
  - **CHANGELOG:** extend Task 8b's bullet with: "the transcoder ladder with quality presets, its audio, and the watermark with an asset preview".

- [ ] **Step 7: Run the gates**

  Run `G-fast` (with the entry JS recorded, as in Task 8b), then `G-e2e e2e/stream-editor.spec.ts e2e/streams.spec.ts --project main --project webkit`, then `G-a11y`. Expected: green.

- [ ] **Step 8: Look**

  Screens:
  - Transcoder with three rungs (one open, one copy) and the audio controls;
  - the preset select open;
  - Watermark Image, with a preview, if the harness has an image asset (else Text);
  - the Watermark with the R-C5 note (a copy rung), and the note with no rung;
  - a rung refused at Save, with the summary;
  - the review of a ladder change.

  Both themes, and the Transcoder section narrow. The accessibility checklist covers the rungs' `details` keyboard use, the row buttons' names, and the position radios' group name.

- [ ] **Step 9: Commit**

  `feat(streams): ladder with quality presets, audio and watermark in the stream editor` with the Co-Authored-By line.

**Size:** about 1.5 days of agent work. The rules across units on effective audio and watermark, and the assets-off state, take a quarter day of it. The move to Save-time checks takes none away: the checks were already written, and only run later.

---

## Resolutions (stream editor amendment, review round 1, 2026-12-14)

| Finding                                           | Resolution                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I1: client checks refuse masks the server accepts | Adopted. `storedPassphrase(ctx)` (resolved's outputs, which is what the server unmasks against: `internal/server/apply.go` passes `Manager().Resolved`) lets `xxxxx` pass. Without one, the client says nothing and the server's refusal lands on the control. The push-distinct check skips two equal URLs that both contain `xxxxx`. Tests: the two validate cases, `saving twice on a stream with a stored passphrase sends a PUT each time`, and an e2e second save.                                                                                                                                                                                                    |
| I2: rules across units read the draft             | Adopted. New `editor/effective.ts` (`effectiveUnit`: own, absent, resolved's, or unknown). The rules across units are skipped when a unit is unknown: a new stream with a template, or a changed template. Watermark is disabled only when the effective ladder is known and empty. All four tests added (8b and 8d).                                                                                                                                                                                                                                                                                                                                                       |
| I3: header errors and URL changes                 | Adopted. `fieldOf` reads `["Name"]` (8b); `editorFields` lists `inputs.{i}.headers.{name}`; HeadersEditor marks the row. A URL that matches no stored URL clears the masked values to empty password fields, with the hint. The URL hints add "Change anything else in this URL and type the secret again." Tests: `actions.test`, `sections.test` (both), and two e2e cases in 8c.                                                                                                                                                                                                                                                                                         |
| I4: Task 8c's list of server rules                | Adopted (now Task 8d). There is a "When the rules run on the server" paragraph, and each row cites spec or edit time. `transcode` is in `editorFields`, and `placeCheck` puts watermark checks on `transcode.watermark`; both cards show card-level errors. R-C5 is a check plus a note. b_frames, text, Local and `UTC (none set)` are fixed. Channels and sample rate accept any value ≥ 0, with `{n} (as stored)`. All the listed tests are added. Beyond the finding: b_frames 0 is the encoder default (2) and -1 is none (`transcode.Video`), so the wording and the control follow that. The opacity and size defaults are worded as the server's (100 %, 5 %/15 %). |
| I5: 44 paths, the scanner's notation              | Adopted. The count is 44, with both sums. The notation is specified (only arrays of schema refs get `[]`; primitive arrays and index-signature maps are leaves). The scanner does not descend into inline objects. There is a `schemaPaths.test.ts` fixture case.                                                                                                                                                                                                                                                                                                                                                                                                           |
| I6: Disable/Enable handles only a 412             | Adopted. Any other error keeps the dialog with an `ErrorBanner` (redacted); a 409 also refreshes. `StateAction.test.tsx` has the 422 and 409 cases. The optional e2e round trip was added to `streams.spec.ts`, on a stream the test creates.                                                                                                                                                                                                                                                                                                                                                                                                                               |
| I7: existing unit tests left homeless             | Adopted. `StreamEdit.test.tsx` is created in Task 8 and holds the rescue case (landing on `/edit`, and dropped elsewhere), the status case, and the runtime and gone-name texts. The runtime and viewer cases are restated as "no Edit link", and Task 5's two as "before the Configuration heading". The Overview-facts part is removed, its facts covered by NowCard and ConfigView. Task 8b keeps `StreamEdit.test` on `EditorPage`.                                                                                                                                                                                                                                     |
| I8: Back and Forward leave-guard e2e              | Adopted. The Back expectations are rewritten: events, `/edit$`, and Leave landing on the stream's h1. Forward uses `go('/streams/<name>/edit')` and `dirtyHere`. webkit stays in the gate.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Minor 1: SecretField                              | Adopted. `error`, `aria-invalid`, `aria-describedby` and `inputRef` are added. Segmented gets `error`, and the switches render through `Field`. Every SecretField is keyed on `model.version` (the ETag). The files are listed in 8b. Superseded in round 3 (I1): `SecretField` is controlled and nothing keys it.                                                                                                                                                                                                                                                                                                                                                          |
| Minor 2: push live state                          | Adopted: matched in order among equal redacted forms, with a `values.test` case.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Minor 3: headings                                 | Adopted. ConfigView uses `Card level={3}` and `h4` item blocks. `Card` gains `focusableTitle` and `titleRef`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Minor 4: stale mark and track icons               | Both adopted. `statusFailed` gives a `stale` badge with a title, and no point is pushed. Chips carry the `video` icon (new, Tabler `movie`) or `volume`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Minor 5: mismatched 422 states                    | Adopted. Look shows the two-`publish://` state. Focus moves after a server 422 too, as stated in `validate.ts`'s interface and tested in `model.test`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Minor 6: template datalist                        | Kept partial, and said so in the hint with an `Open Config` link. Reading `/config` would pull `@codemirror/lang-yaml` (`outline.ts`) into the editor's chunk.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Minor 7: scroll-padding                           | Adopted: `:root:has(.editor-savebar)`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Minor 8: removing the last input                  | Adopted: a UnitHead hint names the template's inputs coming back.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Minor 9: listenerGap text                         | Adopted: names `listen or tls_listen` as `Check` does, plus `LISTENER_REFUSED` for RTMP, RTSP and SRT.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Minor 10: list-page ADOPT items                   | Stated as deferred to a separate list amendment, neither sized nor tested here.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Minor 11: own preview session                     | Adopted: a note in the Sessions card, which is now in Task 10.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Minor 12: sizing                                  | Adopted. Task 8 is stated as 1.75 days after moving Sessions and Recent events to Task 10 (which restyles both tables anyway). The editor is split three ways: 8b is the shell and the simple sections (1.5 d); 8c is input options, headers and push (0.75 d); 8d is the transcoder and watermark (1.25 d).                                                                                                                                                                                                                                                                                                                                                                |
| Minor 13: provisional editor not in a11y PAGES    | Stated, with the reason, in Task 8's "What moves out".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

## Resolutions (stream editor amendment, review round 2, 2026-12-15)

| Finding                                                         | Resolution                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| N1: `effectiveUnit` uses `/resolved` for a unit the base writes | Adopted. `effectiveUnit` has a new step 4: when the base writes the unit and the draft does not, the value is unknown, so the checks across units are skipped and left to the server's 422; `/resolved` is used only when the base inherits the unit too. `shown` follows `effectiveUnit`: after Reset to template on an own unit, its controls give way to `This comes from {t} after the save. Its values show then.` with **Undo reset**, rather than showing the stream's old values. The Watermark section's disabling (`known && empty`) stays enabled after a reset. Tests: effective.test `a unit the base writes and the draft resets is unknown`; validate.test `Reset layout to the template, then a language tag: no client error` and `removing every own input of a stream with a template: no client error`; 8d's validate and sections cases for a reset `renditions: []`; model.test for Undo reset.                                                                                                                            |
| N2: transcoder defaults worded wrongly; audio choices           | Adopted. The read-only wording and the editor's options and hints say what runs: `2 (stereo, default)`, `48000 Hz (default)`, `128 kbit/s (default)`, `Same as the bitrate`, `x264 (default)`, `veryfast (default)` or `p4 (default)`. The selects read `Default (stereo)` and `Default (48000 Hz)`, and Channels adds `8 (7.1)`. `{n} (as stored)` is kept, with a non-blocking warning outside {1, 2, 6, 8}. With no ladder and no audio unit, the view reads `No transcoder: the source as it comes`, the editor's audio block says the audio passes as it comes, and no audio check runs; the refusal applies only to a written audio unit with Copy off. The schema-description mismatches (channels, sample_rate, max_bitrate_kbps, encoder, b_frames) are in the H3 edits as server doc fixes. Tests: the values.test, validate.test and transcode.test cases named in the finding, plus the options case. To carry the warnings, `validate.ts` gains `warnings()` (shown as `p.text-warning`, never blocking), which m3 and m13 use too. |
| N3: saving a disabled stream answers `stopped`                  | Adopted. `actions.ts` gains `outcomeText(applied, before, after)`: `Saved: the stream stays disabled.` when both are disabled and the answer is `stopped`, else `OUTCOME_TEXT`. `useStreamEditor`'s `put` uses it; StateAction's Disable keeps `Disabled: the stream stopped`. The 8b round trip's steps 3 and 5 expect the new text, and 8c and 8d say their saves keep that expectation. Tests: actions.test `outcomeText`, EditorPage.test `saving an already-disabled stream says it stays disabled`, StreamDetail.test `Disable from the stream page still says "Disabled: the stream stopped"`. The toast is set in `useStreamEditor`, not in `model.ts` as the finding suggested, because that is where every save of the page (the form and Advanced (JSON) alike) toasts today.                                                                                                                                                                                                                                                         |
| N4: R-CN13's stream-editing rules                               | Adopted. Part 1's H3 item now replaces H3's last bullet with replacement text for R-CN13's Stream detail row, a new Stream editor row, the New stream row, the Stream editing bullet (the three sentences about the JSON tab and units without fields restated or removed), the Saving bullet's 422 line and toast line, Enable/Disable, and Step 3's "A viewer sees the configuration cards and the documents."                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| m1: SecretField keying                                          | Adopted. Every SecretField is keyed on `secretKey(model)` = `${model.version}:${model.discards}`, `discards` being a counter bumped by Discard changes and the 412 dialog's Discard mine. HeadersEditor adds `urlChanged` and a renamed row's `cleared` flag to its key. The reason (SecretField's display comes from its own state) is in the interface text. Tests: sections.test `Replace, type, then Discard changes shows xxxxx with Replace again`, and 8c's URL-change and rename cases assert an empty password field without Replace. Superseded in round 3 (I1): `SecretField` is controlled, so `secretKey`, `discards`, `urlChanged` and `cleared` are gone.                                                                                                                                                                                                                                                                                                                                                                         |
| m2: New stream's guard on its own redirect                      | Adopted. The guard's `dirty` is `dirty && !created`; on success `create.ts` sets `created`, and an effect navigates after the guard is clean. The `?input=` prefill is part of the initial document. Tests: `create navigates without asking`, `a ?input= prefill is not dirty`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| m3: rows whose URLs redact the same                             | Adopted as warnings, not refusals: the client sees only masked forms, so it can't tell two distinct stored keys from one (`KeepSecrets` counts distinct stored values). The Push hint adds the finding's sentence, and a warning marks the remaining row when the draft has fewer masks of a form than the stored list. The Inputs rows warn when two rows show the same masked URL (moving one past the other swaps their secrets). Tests: a validate case in 8b (inputs) and 8c (push), and a sections case for the Push hint.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| m4: the 8c header e2e stream                                    | Adopted: its own disabled stream with input `http://127.0.0.1:9/x.m3u8`, created and deleted by `otherEditor`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| m5: Task 8's a11y reason                                        | Adopted the first option: Task 8 adds a PAGES entry `the stream editor` for the provisional page, and Task 8b keeps it for the full editor. The wrong reason is removed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| m6: audio_language regex                                        | Adopted: `^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$` and at most 35 bytes, with a test for `en-u-ca-gregory` and a 36-byte tag.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| m7: real wire texts                                             | Adopted. The StateAction fixture is `stream "cam1": check: outputs.rtmp: …`; `placeCheck`'s description and fixtures use `stream "cam1": check: transcode: …`; `placeCheck` sends `thumbnail:` to `thumbnail`, with a test.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| m8: one error markup                                            | Adopted: SecretField, Segmented and Pending render `Field`'s `p.field-error` with the `warn` icon.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| m9: inventory details                                           | Both adopted: HeadersEditor's hint `Sent only to this URL's host and port.`, and chips `Video H.264` through `CODEC_TEXT`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| m10: Task 10's gates                                            | Adopted in Part 1's Task 10 item.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| m11: sizing                                                     | Adopted: 8b is about 2 days (the editor about 4 days in all), with the reasons in its Size line.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| m12: the no-echo check                                          | Adopted: one `page.evaluate` compares in the page and returns booleans; nothing reads the HTML into Node.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| m13: x264 preset                                                | Adopted as a warning (`warnings`) when the preset is outside `X264_PRESETS`, with a validate case.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| m14: stale model context after a 412                            | Adopted: `ctx.base` is `ed.base` and `version` is `ed.etag`, stated in the model's interface, with a model.test case after Overwrite. In round 3 `version` went with `secretKey`; `ctx.base` stays `ed.base`, and the If-Match is `ed.etag`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

## Resolutions (stream editor amendment, review round 3, 2026-12-15)

| Finding                                                            | Resolution                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| I1: SecretField's mount-time state goes stale without a remount    | Adopted the suggested fix, and moved it to **Task 8**, because Task 8's provisional page already mounts `StreamForm` and `JsonTab` together. `SecretField` becomes controlled: the caller passes `stored`; the display follows `value` (masked when `value === MASK`); Replace calls `onChange('')`; Keep shows when `stored && value !== MASK` and calls `onChange(MASK)`. `stored` is `storedPassphrase(ctx)` for the passphrase (Task 8: `resolved?.outputs?.srt_passphrase === MASK`) and `storedHeader(ctx, url, name)` for a header (8c, `KeepHeaders`' candidate rule). `secretKey`, `version`, `discards`, `urlChanged` and `cleared` are removed; rows stay keyed by index, which is safe because no row keeps state about its values. A URL set back to a stored one now offers Keep on its cleared headers. Tests: Task 8's `SecretField.test` (display follows value, Keep only when stored, a mask with stored false) and `StreamEdit.test` (removing the passphrase in the JSON, a typed value, Replace then Keep); 8b's `EditorPage.test` (the same three on the full editor) and `sections.test` (Discard mine and Reload from disk); 8c's `sections.test` `Move input 2 up: each header shows as it did on its own row` and `HeadersEditor.test` `Remove header 1 of 2: header 2 keeps its display`. 8b also says where focus goes after a move or a remove, with a test. |
| m1: one EditorBar on Task 8's page                                 | Adopted. `JsonTab.tsx` is in Task 8's Modify list: it drops its `EditorBar` and reports its parse error through `onParseError`. `EditorBar` gains `blocked`, so Save is refused with `The JSON has an error: fix it, or undo it, before saving.` and sends nothing. In 8b, `EditorModel` gains `jsonError` and `setJsonError`; `save()` refuses while it is set, and `discard()` clears it. Tests: `StreamEdit.test` `the page has one Save and one Discard changes` and the parse-error case; 8b `EditorPage.test` and `model.test`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| m2: 8d's rules across units read the effective audio and watermark | Adopted. The rules read `effectiveUnit` on the ladder, the audio and the watermark. The inherited cases have their own wording: `The template's audio is encoded: turn Copy the source's audio on.` and `The template's watermark draws: choose Off.` The audio block shows the switch for an inherited encoded audio. The finding's two validate cases are added, plus a transcode.test case.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| m3: a thumbnail-only stream's counters                             | Adopted. Without an effective ladder, the Transcoder card has no process notes, and the Thumbnail card reads `Thumbnailer: Running · {spawns} starts, {exits} exits`. values.test case added.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| m4: draft resets that skip `discards`                              | Gone with I1: nothing counts resets now. `reload()` and `discardConflict` reset the draft, and the controlled fields follow it. A sections.test case covers both.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| m5: controls after a template change in edit mode                  | Adopted. Each unit the draft does not write shows `This comes from {t} after the save.` with no Undo reset; setting the template back restores the controls. This agrees with `TEMPLATE_FIRST`. model.test case added.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| m6: removing one of two inputs that show the same masked URL       | Adopted. 8b's `warnings` gains the count warning for inputs through one helper, `maskCountWarnings`, which 8c reuses for pushes. validate case added.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| m7: Image and Font when `/assets` is off or fails                  | Adopted. A stored name stays selected as `{name} (not in Assets)`. The note reads `Assets are off on this server (server.assets_dir).` for a 409 `assets_off`, or `The asset list could not be read.` with Retry for another failure. `AssetPreview` shows its placeholder without a fetch. Two sections.test cases added.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Nit: `put` has no `before`                                         | Adopted. `internals.put(doc, at: Against)` sends `at.etag` and toasts `outcomeText(applied, at.base, doc)`, and every caller passes its `at`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Nit: two homes for JsonSection                                     | Adopted. One home: `JsonTab.tsx` is moved with `git mv` to `editor/sections/Advanced.tsx` as `AdvancedSection`, with `parseDoc`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Nit: StreamDetail.test line numbers                                | Adopted. Cases are cited by title.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Nit: `formatDuration` takes seconds                                | Adopted. The badge uses `formatSince(since, now)`, which takes the timestamp.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Nit: `data-section` on Card                                        | Adopted. It goes on the column `div`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Nit: EditorBar unused after 8b                                     | Adopted. 8b deletes it, and `SaveBar` takes over its parts.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

## Resolutions (stream editor amendment, review round 4, 2026-12-15)

Round 4 found one Important issue and three Minor ones, plus nits. On the same day the user gave three requests:

- stream health on the list and the page;
- the editor works like a text editor, checked at Save;
- Save has two steps with a diff, as in v1.

Where the user's editing model and the reviewer's suggested fix differ, the user's model is applied, as the task said.

| Finding                                                                                              | Resolution                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I1: HeadersEditor's rows are the object's keys, so an empty, repeated or half-typed name merges rows | Adopted the user's model instead of the reviewer's commit-on-blur fix. The draft is local (Task 8b's `draft.ts`): headers, inputs, pushes and rungs are arrays of rows with their own ids, so empty, repeated and half-typed names are held as typed and never merge or drop. **Add header** adds a row and is never disabled. Nothing is checked, cleared or merged while typing. The rename and URL-change rules no longer clear a value: `xxxxx` stays on screen, and Save refuses a mask the server would refuse, with the row's error. Save checks the whole draft (`prepare`): empty and repeated names (case ignored), required fields, numbers, ranges, and the rules across units. It shows every error on its control (keyed by row id, so an error follows its row) and in a summary at the top, and sends nothing while any remains. The server's 422 is placed on the same controls through `toKey`. Tests, the user's list and the reviewer's: HeadersEditor.test `adding two headers before naming either keeps both rows`, `typing X-Api-Key in a new row beside a stored X-Api keeps X-Api as xxxxx with Replace…`, `backspacing a name through a sibling's name … keeps both rows`, and `Save with an empty name, or a name repeated …, shows the error on that row and sends nothing; fixing it and saving round-trips`; model.test `a save with an unnamed or repeated header row sends nothing, and the summary's line focuses that row's name`; the 8c e2e adds an unnamed second header that the first Save refuses. |
| m1: Advanced (JSON) hidden while it holds a parse error                                              | Resolved by making Advanced (JSON) an editing mode rather than a second view kept in sync. **Edit as JSON** switches the page to the JSON, and **Back to the form** switches back. Back refuses on a parse error, and on keys or types the form can't show, so the JSON is never hidden while invalid. **Discard changes** returns to the form with the stored document. A Save refused for the JSON moves focus to the editor. SectionNav's `Advanced (JSON)` item says `1 error` while one is set. Tests: model.test `in JSON, a parse error refuses Save …; Discard changes returns to the form`; EditorPage.test `Back to the form refuses on a parse error, and on an unknown key`; SectionNav.test for the error count. The live two-way sync of round 3, and its `jsonError` and `setJsonError`, are gone from 8b. Task 8's provisional page keeps them until 8b replaces it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| m2: `details` open state and move focus follow the index                                             | Adopted, through the row ids. React keys are row ids, so a `details`' open state and the focus inside it move with the row. The row actions sit in the row's header, outside the `details`, for inputs (8b, 8c) and rungs (8d). Focus after a move follows Task 8b's rule. Tests: sections.test `after Move input 2 up, input 1's Advanced options are open if input 2's were`; transcode.test `after Move rendition 2 up, rung 1's details are open if rung 2's were, and focus is on Move rendition 1 down`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| m3: the "Unsaved changes" matchers                                                                   | Adopted. Every test matches `/^Unsaved changes/`: Playwright's `filter({ hasText: /^Unsaved changes/ })`, and RTL's `getByText(/^Unsaved changes/)`. Task 8 says so once, under "Matching \"Unsaved changes\" in tests", and its e2e, leave-guard and `StreamEdit.test` lines use it. 8b's `StreamEdit.test` keeps the regex.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Nit: Pending shows the stored values                                                                 | Adopted. `Pending` renders the effective draft value: the draft's own unit when it writes it, else `/resolved`. Test: sections.test `a change made in Advanced (JSON) shows on its Pending card before the save`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Nit: a passphrase that begins with xxxxx can't be typed                                              | Adopted in Task 8's `SecretField`. A `typing` ref, set by the input's own `onChange`, keeps the password display while the user types. The hint says `xxxxx alone keeps the stored value.` Test: `typing xxxxxAb key by key keeps a password field holding it`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Nit: SecretField's focus ref can go stale                                                            | Adopted. The `moveFocus` ref is read in an effect that runs after every render, and cleared there whether or not it moved focus. Test: `after a Replace whose onChange the parent ignores, a later change from outside does not move focus`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Nit: rung buttons named by label                                                                     | Adopted: `Move rendition {i+1} up`, `Move rendition {i+1} down`, `Remove rendition {i+1}`. Header rows are likewise `Header name {k}`, `Value of header {k}` and `Remove header {k}`, numbered by position.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| User, 2026-12-15: stream health on the list and the page                                             | Added as **Task 8a** (0.75 day), after Task 8, so Task 8 stays at 2 days. It uses only the v2.0.0 `Status`. It shows the lamp and word, the last error with its part (`partOf`, from the server's prefixes in `internal/stream/status.go:49`), its relative and exact time, restarts and rebuilds, uptime, the input dots with switches, and each push's state, on both the list (State, Input and a new Health column) and the page (header, Now card, the Inputs and Push tables). **Exhausted:** the state is `no_input`, `backoff` or `starting`, no input is in use, and every input index has been seen failing in `last_error`'s `input N:` prefix across the console's reads since an input was last in use (`noteStatus`). **Degraded:** running on an input other than the first, or with `transcoder.encoder_fallbacks > 0`. `starting` is added to the user's `backoff or no_input`, because a generation whose inputs were dead from the start never leaves `starting` (`state()` in `internal/stream/status.go`), and such a stream should be marked. This is said in the task, and tested (`one input, starting, … Exhausted`, and the e2e on a dead input). The derivation's limits (a failure overwritten between two reads is missed) are said in the badge's `title`.                                                                                                                                                                                                                                                    |
| User, 2026-12-15: later APIs                                                                         | Task 8 notes that per-input state, bitrate and recent errors, the output tracks and the renditions come from server v2.0.1 APIs, which a later console task renders. Task 8 lays the Inputs, Push and ladder cards out as tables built from `INPUT_COLUMNS`, `PUSH_COLUMNS` and `RUNG_COLUMNS`, so a new column is one entry. ConfigView.test proves that an appended column renders without a layout change.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| User, 2026-12-15: the text-editor model                                                              | Applied across 8b, 8c and 8d. The local draft has row ids and text numbers. Nothing is checked, normalised or merged while typing. Add buttons are never disabled. Each control's error clears when it is edited, and every check runs at Save. The summary is at the top. Explicit choices (Reset, Undo reset, Copy, a watermark kind, a preset, an encoder) still act at once, and the listener note and inherited values stay live, because they are facts, not checks. Dropped from earlier rounds: the disabled Add buttons; the "checked again as it changes" rule; the header clearing on rename and on a URL change; the Watermark `fieldset disabled`; `cleanNew`'s silent dropping of empty input rows (New stream now starts with no row, and an empty row is a Save error). Unchanged: the secret rules (a stored secret keeps its mask until replaced or removed, and the mask is never shown or echoed), and the conflict and leave-guard flow.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| User, 2026-12-15: two-step Save                                                                      | Added to 8b. The first press checks the draft and, when clean, shows the review in place of the sections. The review has: what changes per section (`changeLines`); what should happen (`effectsOf`, mirroring `spec.Diff`'s classes and the enable and disable cases); the inheritance confirms (planSave's template and stop-inheriting dialogs move into the review, with **Keep inheriting {unit}**); the warnings; and `DiffView` of `Stored` against `To be saved`. Secrets in the diff are `xxxxx` when kept and `(replaced)` when new (`reviewDoc`). **Confirm save** sends one PUT with If-Match, and the outcome, 412, 409 and 422 flows run. A 422 returns to the form, with its errors on the controls. **Back to edit** keeps the draft. No change gives `Nothing to save.` New stream reviews against `Nothing yet` and probes the name at both presses. Advanced (JSON) uses the same two steps. After a 412, Overwrite with mine opens the review again against the fresh record. Tests: model.test (the first Save sends nothing; Confirm sends exactly one PUT; Back keeps the draft; Nothing to save), ReviewStep.test (the labels, the changed field, no typed value in the review), review.test, e2e (the PUT counts in the round trip, Nothing to save, the JSON round trip, and 8c's boolean no-secret check on the review). Task 8's provisional page keeps today's one-step save until 8b replaces it.                                                                                                             |
| Sizing                                                                                               | Task 8 stays about 2 days; the new Task 8a is 0.75. Task 8b stays about 2 days: the review and the draft model came in, and Play protection, DVR and Thumbnail moved out to Task 8c, which is now 1.25 days. Task 8d stays 1.5. The editor is about 4.75 days in all.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

## Resolutions (stream editor amendment, review round 5, 2026-12-15)

Round 5 found no Critical issue, three Important ones, three Minor ones and three nits. It confirmed the user's two-step Save as designed (the first press checks and opens the review, sending nothing; **Confirm save** sends one PUT with If-Match; nothing in the editor bypasses the review). Every finding is adopted.

| Finding                                                                                                           | Resolution                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I1: `toDoc` drops `audio_language: ""`, the unit's off value under a template                                     | Adopted. `toDoc` becomes `toDoc(d, base)` and gives `audio_language` its own rule, like `layout`'s: a present tag is written as its text, `""` included, when the draft has a template; without one, `""` leaves the key out, unless the base stores `""`, which is written back as stored so a save with no change still says `Nothing to save.` (a case the finding's rule alone would have turned into a change). Every caller passes the model's base. The field's hint adds `With a template, this also stops its language.`, the table's unit column says what an empty field writes, and `changeLines` words `""` as `Not declared` through `formatLeaf`. Tests: draft.test `audio_language "" under a template round-trips and stays written` and `with no template, an empty tag leaves the key out; a stored "" is written back as stored`; model.test `clearing an inherited tag writes "" and opens the review with "Language tag: en → Not declared"` and `Save with no change on a stream that stores "" says "Nothing to save."` (with and without a template); review.test's `changeLines` case.                                  |
| I2: the review masks typed URLs with `redactUrl`, which does not cut an RTMP stream key or a publish-resource key | Adopted. `redactTyped` is added to `src/lib/redact.ts` with its own tests. It runs `redactUrl`, then ports the server's rule 5 (the RTMP family's last segment cut as `RTMPKey` cuts it, idempotent on `…xxxxx`), rule 4 (a `read:`/`publish:` resource's key, and `r` values after `#!::` with `m=publish…`) and rule 6 (`{scheme}:xxxxx` with no authority), and hides a URL it can't parse. `reviewDoc(doc, known)` and `changeLines(base, doc, known)` show a URL that the API sent (`knownUrls` of the base, `/resolved` and a fresh stored record) as it is, and any other through `redactTyped` with ` (replaced)`. The input and push hints now say the stored key shows by its first two characters then `xxxxx`. Tests: redact.test (eight `redactTyped` cases), review.test `an rtmp push URL typed with a key reads rtmp://h/live/abxxxxx (replaced)`, `a typed srt input with streamid=publish:live/key is masked`, `a stored URL (in known) is unchanged`, and the `changeLines` case; 8c's review.test case names the masked push URL. The 8c e2e now expects `Push 1 URL` to end with `xxxxx`, and its boolean check finds no V3. |
| I3: `dirty` is false while editing as JSON                                                                        | Adopted, with one change. In JSON, `dirty` is true when the text does not parse or the parsed document differs from the base; `useStreamEditor` holds `surface` and `jsonText` so it can read them. The status reads `Unsaved changes in Advanced (JSON)`, Discard changes shows, and the guard asks and rescues in JSON with the text as typed. Not adopted: also counting the draft's dirtiness from before `toJson`. `toJson` writes `toDoc(draft, base)` into the text, so every form edit a save would carry is already in it, and counting the draft too would read `Unsaved changes` where Save says `Nothing to save.` (JSON edited back to the stored document). Tests: model.test `a JSON-only edit is dirty …`, `a parse error on an otherwise clean draft is dirty: Discard changes returns to the form with the stored document`, `JSON edited back to the stored document is not dirty`; StreamEdit.test `a JSON-only edit comes back after a forced sign-out, in JSON with the text as typed`.                                                                                                                                     |
| m1: Save in JSON can send a value the form refuses; JSON errors are lost at Back to the form                      | Adopted. `formGaps` returns `{ unknown, types }`. Save in JSON runs the type checks first (`types` become summary errors, keyed by index paths, and nothing is sent); unknown keys are left to the server. `toDoc`'s text promise now names both refusals. `toForm()` clears the errors and warnings set in JSON, and the next Save checks again. Tests: model.test `in JSON, "timeout_sec": "abc" is refused at Save with no request …` and `errors set by a Save in JSON are cleared by Back to the form …`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| m2: the 412 merge view shows typed secrets                                                                        | Adopted. `ConflictDialog` gains `known` and shows both sides through `reviewDoc` (with `redactTyped`), with `known = knownUrls(stored, base, resolved)`. Tests: ConflictDialog.test `both sides pass through reviewDoc …`; model.test (8b) for a typed passphrase and rtmp key; model.test (8c) for typed header values, the passphrase and a push key. The e2e is not extended to a provoked 412: the unit cases scan every text node and attribute of the dialog, and the 412 path itself stays covered by `streams.spec.ts`'s race.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| m3: the e2e client-check test does not save, and its row is ambiguous                                             | Adopted. It is renamed `a client check sends nothing; removing the bad rows leaves nothing to save`. The spec's tests after the round trip now share a `beforeEach` stream with two inputs, so `abc` goes into the first **new** row's (`Input 3`'s) `Start limit (s)`, the summary's first line focuses `Input 3 URL`, and removing inputs 4 and 3 leaves `Nothing to save.` with no PUT. The JSON e2e, which assumed the round trip's `vi`, now adds `"audio_language": "en"` and expects `Language tag: Not declared → en`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Nit: `sectionOf` and draft keys                                                                                   | Adopted in Task 8: a segment starting with `@` is read as an index, with a sections.test case.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Nit: the behind note is hidden during the review                                                                  | Adopted. `Review` carries `behind`, and ReviewStep repeats the SaveBar's note above the change list. Test: ReviewStep.test `the behind note shows when the stored record changed since the draft began`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Nit: 8c's Push hint                                                                                               | Adopted: `The part ending in xxxxx (the stream key, shown by its first two characters) is kept as stored …`. The field table's secret column says the same.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| User, 2026-12-15: stream error, status and input status as in v1                                                  | Already in Task 8a, checked again: the lamp with its word; the last error with its part, relative and exact time, redacted; restarts and rebuilds; uptime; the active input and input switches; each push's state with connects, failures and last error; Exhausted and Degraded, derived from `Status` only, with the derivation stated. Task 8's addendum still notes the server v2.0.1 columns and lays the Inputs table out from `INPUT_COLUMNS`. No change.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| User, 2026-12-15: the text-editor model and the two-step Save                                                     | Unchanged from round 4, which the review confirmed. The round 5 fixes keep them: nothing new is checked while typing (the JSON type checks run at Save), and every save still goes through the review.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Sizing                                                                                                            | Task 8b grows from 2 to about 2.25 days with these fixes; it is not split, because the review's masking must land with the first review that can show a typed URL. Task 8 (2), 8a (0.75), 8c (1.25) and 8d (1.5) are unchanged. The editor is about 5 days in all.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

## Resolutions (stream editor amendment, review round 6, 2026-12-15)

Round 6 found no Critical issue, one Important one, two Minor ones and three nits. It confirmed again the user's two-step Save (the first press checks and opens the review, sending nothing; **Confirm save** sends exactly one PUT with If-Match; New stream and Advanced (JSON) use the same two steps; after a 412, Overwrite with mine opens the review again). Every finding is adopted.

| Finding                                                                                                                                                  | Resolution                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I1: Advanced (JSON) has no pinned base or ETag, and its text does not follow the stored record, so a save can revert another editor's change with no 412 | Adopted as suggested. `useStreamEditor` holds `json: { text, base, etag }`. `toJson()` takes the pin from the form's current edit (pinned when dirty, else `raw` and `etag`); `setJsonText` keeps it. While the JSON is clean (parses and equals its pinned base), an effect keyed on the stored `etag` replaces the text with the new record and moves the pin, as today's JsonTab does, so a clean JSON view is never dirty by itself and a JSON edit is pinned to the record it was begun on. While dirty, the pin stays, `behind` reads `etag !== json.etag`, and `save()` judges against the pin, so `Review.at`, the change lines and the If-Match use it and another editor's save meets the 412 merge. `toForm()` carries the pin into the form's edit; Overwrite with mine in JSON moves the pin and keeps the text. The rescue holds the pin, not the latest record. Tests (model.test): the four the review named, plus `Edit as JSON from a dirty form takes the form's pin; Back to the form carries the JSON pin`. The e2e adds `Advanced (JSON) meets the merge when another editor saved meanwhile`: the text keeps the user's edit and not the other editor's, the review shows the behind note and no reversed DASH line, Confirm save meets 412, and Discard mine shows the other editor's DASH. |
| m1: `redactTyped`'s rule 6 wording, nested URLs, and the idempotence clause                                                                              | Adopted, all three. Rule 6 reads "whose rest after `:` is not empty and does not start with `//`, `?` or `#`", as `noAuthority` tests it; test `rtsp:/user:pw@h/x?a=1 reads rtsp:xxxxx`. Nested URLs: a raw nested URL (scheme and `://` to the end of its query piece, path or fragment) is replaced in place by `redactTyped` of itself, down to 8 levels, deeper hidden whole; a percent-escaped one with a network or RTMP-family scheme is hidden whole (`?url=xxxxx`), which hides at least what the server hides. So the sentence "the review never shows more of a typed URL than the server shows" now holds; tests `a nested rtmp URL in a query value hides its key`, the escaped case, and a nested password in the path or fragment. Idempotence: rule 5 ports `streamKey` exactly (only a name that is `xxxxx` or `=xxxxx` is left; everything else goes through `RTMPKey`, which is idempotent on `abxxxxx`); test `rtmp://h/live/S3cretKeyxxxxx reads rtmp://h/live/S3xxxxx`.                                                                                                                                                                                                                                                                                                                       |
| m2: with no template, an object unit turned on then off is written as `{}`; the status says Unsaved changes and the review lists nothing                 | Adopted as one rule for every unit. Each unit has an off value (`layout` both tracks, `audio_language` `""`, `outputs`/`transcode.audio`/`transcode.watermark`/`dvr`/`thumbnail` `{}`, `renditions` `[]`). Under a template the off value is written; with no template a unit at its off value leaves its key out unless the base stores it at its off value, which is written back. `layout`'s and `audio_language`'s own rules become this one, and 8d's ladder and watermark lines say so. `settle(d, base)` applies the same rule (and the empty-`inputs` rule) to the draft, and `sameDraft(a, b, base)` compares settled drafts, so `dirty`, the nav's `edited` marks and Save agree. `changeLines` gives the "from {t} again" and "written here" lines only with a template. Tests: draft.test `with no template, HLS on then off leaves outputs out; a stored outputs {} is written back` (and dvr, thumbnail, `renditions: []`), `under a template … writes outputs {}`, the `settle` and `sameDraft` cases; model.test `with no template, HLS on then off is not dirty … and Save says "Nothing to save."`; review.test's no-template `changeLines` case.                                                                                                                                                 |
| Nit: `formatLeaf` and an absent tag                                                                                                                      | Adopted in Task 8: an absent leaf is worded as its zero value (absent `audio_language` is `Not declared`, an absent boolean `Off`), with a values.test case; 8b's `changeLines` says so, and review.test adds `adding audio_language "en" to a stream that stores none reads "Language tag: Not declared → en"`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Nit: errors of removed rows                                                                                                                              | Adopted. Remove (input, header row, push, rung) drops every error and warning keyed by the row's key or under it, in the same update as the draft; the list root's own error stays until the next Save. Test: sections.test `Remove input 3 drops its errors from the summary and the nav's count`. The e2e client-check test now checks the summary after Remove input 4 (`2 problems …`, `Inputs` `2 errors`) and that it is gone after Remove input 3.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Nit: the changed-URL refusal compares "as text"                                                                                                          | Adopted in Task 8c: "when the input's URL equals none of `storedInputUrls(ctx)`, compared as text in the masked form both sides use (as `storedHeader` compares)".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| User, 2026-12-15: stream error, status and input status as in v1; Exhausted and Degraded; later v2.0.1 columns                                           | Already in Task 8a and Task 8's addendum, checked again: unchanged.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| User, 2026-12-15: the text-editor model and the two-step Save                                                                                            | Unchanged; round 6's fixes keep them. Nothing new is checked while typing (`settle` and the off-value rule only decide what a save writes and whether there is a change), and every save, in the form and in JSON, still goes through the review before its one PUT.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Sizing                                                                                                                                                   | Task 8b grows to about 2.5 days (the JSON pin a quarter day; m1, m2 and the nits about an hour each). It is still not split: the review's masking and the JSON pin must land with the first review and the first JSON save that can send. Task 8 (2), 8a (0.75), 8c (1.25) and 8d (1.5) are unchanged. The editor is about 5.25 days in all.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
