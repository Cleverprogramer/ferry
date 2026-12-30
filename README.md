# ferry 🚢

[![CI](https://github.com/Cleverprogramer/ferry/actions/workflows/ci.yml/badge.svg)](https://github.com/Cleverprogramer/ferry/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-3fb950.svg)](LICENSE)
![Core bundle](https://img.shields.io/badge/core_gzipped-%3C8.5_kB-2f81f7)
![Zero dependencies](https://img.shields.io/badge/dependencies-0-3fb950)
![Tests](https://img.shields.io/badge/tests-195_unit_+_15_e2e-8957e5)

`import { copyToClipboard } from 'ferry'`

A tiny zero-dependency browser utility that ferries **text, rich HTML, JSON, images, and files** onto — and off of — the clipboard.

- ✍️ **Rich copies** — write `text/html` and `text/plain` slots in one shot (async `ClipboardItem` where available, `execCommand` fallback everywhere else)
- 🛡️ **Typed errors** — every rejection is a `FerryError` with a stable `code`; branch on codes, never message strings
- 🔍 **Real feature detection** — `getCapabilities()` + `queryPermission()` instead of user-agent sniffing
- 🪝 **React, Vue, and Svelte hooks** — same contract in all three, each an optional peer dependency
- ⏱️ **Retries, backoff, and deadlines** — built for kiosks and POS terminals with flaky clipboard access
- 📦 **Dual ESM + CJS** with TypeScript declarations, plus a no-build CDN global

🎮 **[Try the live playground →](https://cleverprogramer.github.io/ferry/)**

## Contents

- [Browser support](#browser-support)
- [Install](#install)
- [Quick start](#quick-start)
- [API](#api)
- [Framework adapters](#framework-adapters)
- [CDN / script tag](#cdn--script-tag)
- [Error handling](#error-handling)
- [Contributing](#contributing)
- [Development](#development)

## Browser support

| API | Chrome | Edge | Firefox | Safari |
|---|---|---|---|---|
| `copyToClipboard` (async API) | ✅ 66+ | ✅ 79+ | ✅ 63+ | ✅ 13.1+ |
| `copyToClipboard` rich slots (async `ClipboardItem`) | ✅ 76+ | ✅ 79+ | ⚠️ via fallback | ✅ 13.1+ |
| `isSupported`, `clear`, `copyJson`, `copyElement` | ✅ | ✅ | ✅ | ✅ |
| `readText` | ✅ 66+ | ✅ 79+ | ✅ 125+ | ✅ 13.1+ |
| `readHtml` (text/html slot) | ✅ 76+ | ✅ 79+ | ⚠️ limited | ✅ 13.1+ |
| `copyImage` / `readImage` (ClipboardItem) | ✅ 76+ | ✅ 79+ | ⚠️ limited | ✅ 13.1+ |
| `readFiles` | ✅ 76+ | ✅ 79+ | ⚠️ limited | ⚠️ partial |
| `timeout` / `retries` options | ✅ | ✅ | ✅ | ✅ |

Every write falls back to the hidden-textarea `execCommand('copy')` path automatically where the async Clipboard API is unavailable, and rich copies fall back from `ClipboardItem` to `execCommand` when `ClipboardItem` is missing. Clipboard **read** APIs additionally require a secure context (HTTPS/localhost) and, in some browsers, explicit user permission.

## Install

### npm

```bash
bun add ferry
npm i ferry
yarn add ferry
```

> **First publish (maintainers):** one-time setup on npmjs.com → package `ferry` → Trusted Publisher → owner `Cleverprogramer`, repo `ferry`, workflow `publish.yml`. Then run **Actions → Publish to npm** with the version from `package.json` — CI re-runs every gate and publishes with [provenance](https://docs.npmjs.com/generating-provenance-statements).

### From GitHub

```bash
bun add github:Cleverprogramer/ferry
npm i github:Cleverprogramer/ferry
yarn add github:Cleverprogramer/ferry
```

## Quick start

```ts
import { copyToClipboard, readText } from 'ferry';

await copyToClipboard('hello!');
const pasted = await readText();
```

## API

### `copyToClipboard(content: string, options?: boolean | CopyOptions): Promise<void>`

Copies `content` as plain text. With `options = true` (the rich sugar), `content` is copied as **both** `text/html` and `text/plain`. Rejects with a `FerryError` when copying fails or no strategy is available.

**`CopyOptions`** — every field is optional:

| Option | Type | Default | What it does |
|---|---|---|---|
| `html` | `string` | — | Markup for the `text/html` slot; `text` fills the plain slot |
| `text` | `string` | `content` | Override the plain-text slot independently |
| `signal` | `AbortSignal` | — | Cancel the operation (rejects with `ABORTED`) |
| `prefer` | `'auto' \| 'async' \| 'fallback'` | `'auto'` | Force the async Clipboard API or the `execCommand` path |
| `retries` | `number` | `0` | Extra attempts after the first failure |
| `retryDelay` | `number` | `100` | Base backoff in ms; doubles each attempt |
| `timeout` | `number` | `0` | Overall deadline in ms across **all** attempts (rejects `ABORTED`) |

```ts
// Rich editors get markup; plain editors get clean text
await copyToClipboard('<b>bold</b>', { html: '<b>bold</b>', text: 'bold' });
```

Flaky clipboard access (kiosks, POS, webviews) — opt into retries with exponential backoff. `ABORTED`, `UNSUPPORTED`, and `INVALID_PAYLOAD` always fail fast:

```ts
await copyToClipboard(text, { retries: 3, retryDelay: 100 });
```

Wedged clipboards shouldn't hang your UI — put the whole operation under a deadline (`ABORTED` rejects with `copy timed out after Nms`):

```ts
await copyToClipboard(text, { timeout: 3000, retries: 2, retryDelay: 100 });
```

Force a strategy when you need determinism (tests, CSP-restricted pages):

```ts
await copyToClipboard('text', { prefer: 'fallback' });
```

### `copyJson(value: unknown, pretty?: boolean): Promise<void>`

Serializes a value to JSON and copies it. `pretty = true` uses 2-space indentation. Rejects with `INVALID_PAYLOAD` for values JSON cannot represent.

```ts
await copyJson({ hello: 'world' }, true);
```

### `copyElement(element: Element): Promise<void>`

Copies a DOM element's markup as HTML and its text content as plain text. Optional copy options can override either representation. Rejects with `INVALID_PAYLOAD` for non-elements.

```ts
const chart = document.querySelector('#chart');
if (chart) await copyElement(chart);
```

### `copyImage(source: Blob | string, options?: { type?: string; signal?: AbortSignal }): Promise<void>`

Copies an image to the clipboard. Pass a `Blob` directly, or a URL string which ferry fetches and converts for you. Rejects when image copying is unsupported, the payload is not an image, or permission is denied.

```ts
await copyImage(canvasOrFileBlob);
await copyImage('https://example.com/cat.png');
```

Safari quirk: `ClipboardItem` must be constructed during the user gesture. Pass an async factory plus an explicit `type` and ferry hands the promise straight through:

```ts
await copyImage(() => renderCanvasToBlob(), { type: 'image/png' });
```

### `readText(options?: ReadOptions): Promise<string>`

Reads the clipboard's current text content. Rejects when reading is unsupported or permission is denied.

```ts
const pasted = await readText({ signal: controller.signal });
```

### `readJson<T = unknown>(options?: ReadOptions): Promise<T>`

Reads clipboard text and parses it as JSON. Invalid JSON rejects with
`INVALID_PAYLOAD`; clipboard permission and support errors are preserved. This
helper is also available from `ferry/typed`.

```ts
const settings = await readJson<{ theme: string }>();
```

### Markdown clipboard helpers

`copyMarkdown(markdown, options?)` writes `text/markdown` and `text/plain`
representations together when rich item writes are available, and otherwise
writes plain text. `readMarkdown(options?)` prefers `text/markdown`, then
`text/plain`, then the browser's plain-text read API. Both helpers accept
`signal` and `timeout` options and are exported from `ferry/typed`.

```ts
await copyMarkdown('# Release notes');
const markdown = await readMarkdown();
```

### `readHtml(options?: ReadOptions): Promise<string>`

Reads the clipboard's `text/html` slot (rich paste) — markup copied by ferry's rich path, or the HTML that browsers and docs apps place on the clipboard. Rejects with `UNSUPPORTED` where `ClipboardItem` is unavailable and `INVALID_PAYLOAD` when no html slot is present.

```ts
const markup = await readHtml();
editor.insertHTML(markup);
```

### `readImage(options?: ReadOptions): Promise<Blob>`

Returns the first image payload on the clipboard as a `Blob`. Rejects with `UNSUPPORTED`, `PERMISSION_DENIED`, or `INVALID_PAYLOAD` (no image present) as appropriate.

```ts
const blob = await readImage();
img.src = URL.createObjectURL(blob);
```

### `readImages(options?: ReadOptions): Promise<Blob[]>`

Returns every `image/*` payload from the clipboard in item order. Returns an
empty array when no images are present. This helper is also exported from
`ferry/media`.

```ts
const images = await readImages();
```

### `readFiles(options?: ReadOptions): Promise<File[]>`

Collects non-plain-text clipboard entries (images, HTML, custom formats) as `File` objects. Returns `[]` when only plain text is present.

```ts
for (const file of await readFiles()) {
  upload(file);
}
```

### `readTable(options?: ReadTableOptions): Promise<string[][]>`

Reads the clipboard and parses the first HTML table when available, otherwise
parses plain text as TSV when it contains tabs or CSV by default. Set
`format: 'csv'` or `format: 'tsv'` to choose explicitly. It is also available
from `ferry/tables`.

```ts
const rows = await readTable({ format: 'csv' });
```

### `clear(options?: ReadOptions): Promise<void>`

Overwrites the clipboard with an empty string. Rejects where the async Clipboard API is unavailable or denied; accepts `{ signal }` like every other API.

```ts
await clear({ signal: controller.signal });
```

### `isSupported(): boolean`

Returns `true` if any clipboard strategy (async Clipboard API or `execCommand` fallback) is available. Safe to call in SSR/Node environments.

### `getCapabilities(): FerryCapabilities`

Fine-grained support detection — branch on concrete features instead of user agents:

```ts
const caps = getCapabilities();
// { asyncWrite, asyncRead, asyncReadItems, asyncWriteItems, execCommand, permissionsApi }
if (!caps.asyncWriteItems) showToast('Rich copy needs a newer browser');
```

The legacy asyncItems flag remains available as an alias for asyncReadItems. New code should choose the explicit read or write flag.

### `diagnoseClipboard(): Promise<ClipboardDiagnostics>`

Get one report with secure-context state, available capabilities, read/write
permission states, and recovery suggestions. Missing browser APIs are reported
as unsupported, so the helper is safe to call during app startup and in SSR.

```ts
const report = await diagnoseClipboard();
if (report.recommendations.length) showClipboardHelp(report.recommendations);
```

### `queryPermission(action?: 'read' | 'write'): Promise<FerryPermissionState>`

Surfaces the #1 silent failure mode — a denied permission — before it bites:

```ts
const state = await queryPermission('write');
// 'granted' | 'denied' | 'prompt' | 'unsupported'
if (state === 'denied') showPermissionHelp();
```

Read-style APIs accept `{ signal }` for cancellation, and every API rejects with a `FerryError` (see [Error handling](#error-handling)).

## Framework adapters

All three hooks share one contract: `copy(content, options?)` returning `Promise<boolean>`, reactive `copied`, reactive `loading`, reactive `error`, and `reset()`. Options (including `retries` and `timeout`) pass straight through to the core.

### React (optional)

`react >=17` is an optional peer dependency — the core library stays zero-dependency without it.

```tsx
import { useClipboard } from 'ferry/react';

function CopyButton() {
  const { copy, copied, error } = useClipboard();
  return (
    <button onClick={() => copy('hello')}>
      {copied ? 'Copied!' : error ? 'Failed' : 'Copy'}
    </button>
  );
}
```

### Vue (optional)

`vue >=3.3` is an optional peer dependency — the core library stays zero-dependency without it.

```vue
<script setup lang="ts">
import { useClipboard } from 'ferry/vue';

const { copy, copied, error } = useClipboard();
</script>

<template>
  <button @click="copy('hello')">
    {{ copied ? 'Copied!' : error ? 'Failed' : 'Copy' }}
  </button>
</template>
```

### Svelte (optional)

`svelte >=3` is an optional peer dependency — plain `svelte/store` writables, so the same hook works across Svelte 3, 4, and 5.

```svelte
<script lang="ts">
  import { useClipboard } from 'ferry/svelte';

  const { copy, copied, error } = useClipboard();
</script>

<button on:click={() => copy('hello')}>
  {$copied ? 'Copied!' : $error ? 'Failed' : 'Copy'}
</button>
```

### Exports map

| Import | Ships | For |
|---|---|---|
| `ferry` | ESM + CJS + types | The core API |
| `ferry/react` | ESM + CJS + types | `useClipboard` hook |
| `ferry/vue` | ESM + CJS + types | `useClipboard` composable |
| `ferry/svelte` | ESM + CJS + types | `useClipboard` store hook |
| `dist/ferry.global.js` | IIFE | `window.Ferry` via CDN |

Framework packages are **optional peers** — install only the ones you use; the core never imports them.

## CDN / script tag

No bundler? Use the global build — the full API hangs off `window.Ferry`:

```html
<script src="https://cdn.jsdelivr.net/gh/Cleverprogramer/ferry@main/dist/ferry.global.js"></script>
<script>
  Ferry.copyToClipboard('hello!');
</script>
```

## Error handling

Every API rejects with a `FerryError` carrying a stable, switchable `code`:

| Code | Meaning | Common fix |
|---|---|---|
| `UNSUPPORTED` | No clipboard strategy in this environment | Feature-detect and show a fallback UI |
| `PERMISSION_DENIED` | The browser denied clipboard access | Ask again; link to browser permission settings |
| `COPY_FAILED` | The copy attempt itself failed | Retry (or enable `retries`) |
| `INVALID_PAYLOAD` | The value cannot go on a clipboard | Fix the input (JSON-safe, Element, image type) |
| `FETCH_FAILED` | A URL passed to `copyImage` could not be fetched | Check the URL / CORS |
| `ABORTED` | The caller's `signal` fired or `timeout` expired | Expected when cancelled — usually safe to ignore |

```ts
import { copyToClipboard, FerryError } from 'ferry';

try {
  await copyToClipboard(text);
} catch (err) {
  if (err instanceof FerryError && err.code === 'PERMISSION_DENIED') {
    showPermissionHelp();
  }
}
```

Use `getErrorGuidance()` to show short recovery steps without matching error
messages. It covers every Ferry error code and returns a safe generic result
for errors from other libraries or unknown values.

```ts
import { getErrorGuidance } from 'ferry';

try {
  await copyToClipboard(text);
} catch (error) {
  const guidance = getErrorGuidance(error);
  showClipboardError({
    title: guidance.title,
    description: guidance.description,
    actions: guidance.suggestions,
  });
}
```

## Contributing

The workflow is issue-first: open an issue describing the feature or fix, then reference it from your PR (`Fixes #12`).

Every meaningful PR should include a changeset so releases are generated automatically:

```bash
bunx changeset   # choose patch/minor/major and write a short summary
```

Commit the generated `.changeset/*.md` file with your PR. On merge to `main`, changesets accumulates entries, opens a **Version Packages PR** automatically, and merging that PR tags the release and drafts the GitHub release — no manual version surgery.

## Development

```bash
bun install
bun test                      # unit tests (85, happy-dom)
bun run test:e2e              # browser tests (14, Playwright + Chromium)
bun run build                 # emit dist/ (modules, CDN global, declarations)
bun scripts/check-size.ts     # gzip size budgets per bundle
bun scripts/check-package.ts  # npm tarball contents audit
bun run lint && bun run format:check
```

CI runs all of the above (plus `are-the-types-wrong` on the packed tarball) on every PR, and the release pipeline turns merged changesets into tags and draft releases hands-free.

## License

[MIT](LICENSE)

### Multi-format clipboard writes

Use `copyItems` to supply multiple representations of an item in one write.
Values can be strings or blobs. Browser support for MIME types and multiple
items varies.

```ts
import { copyItems } from 'ferry';

await copyItems([{ 'text/plain': 'Hello', 'text/html': '<b>Hello</b>' }]);
```

Pass `{ signal }` as the second argument to cancel waiting for the write.

### Read all clipboard formats

`readClipboard({ signal? })` returns an array of items. Each item maps MIME
types to blobs, preserving the grouping provided by the browser.

```ts
import { readClipboard } from 'ferry';

for (const item of await readClipboard()) {
  const html = await item['text/html']?.text();
  console.log(Object.keys(item), html);
}
```

### Handle a paste event

`parsePaste` reads the text, HTML, files and nonstandard MIME payloads already
supplied by a paste event. Custom string payloads are available by MIME type
in `custom`. Call it synchronously in the handler. `listenPaste` attaches a
handler and returns a cleanup function; the browser's default paste behavior
remains on unless you pass `preventDefault: true`.

```ts
import { listenPaste, parsePaste } from 'ferry';

editor.addEventListener('paste', (event) => {
  const { text, html, files, custom } = parsePaste(event);
  console.log(text, html, files, custom['application/x-example']);
});

const stopListening = listenPaste(editor, ({ text, html, files }) => {
  console.log(text, html, files);
}, { preventDefault: true });
stopListening();
```

Ferry does not choose an HTML security policy. Before inserting untrusted HTML,
pass it through a sanitizer selected by your application:

```ts
import DOMPurify from 'dompurify';
import { parsePaste, sanitizePaste } from 'ferry';

editor.addEventListener('paste', (event) => {
  const content = sanitizePaste(parsePaste(event), (html) => DOMPurify.sanitize(html));
  editor.insertAdjacentHTML('beforeend', content.html);
});
```

The adapters keep `loading` true until all overlapping copy calls settle.

### Shared operation options

Read and write operations accept `signal` and `timeout` in milliseconds.
A timeout rejects with `ABORTED`. Browser clipboard operations already in
progress may still complete after the promise rejects.

```ts
await readText({ signal: controller.signal, timeout: 1500 });
await copyJson({ hello: 'world' }, true, { timeout: 1500 });
await copyElement(element, { timeout: 1500 });
```

### Copy strategy results

Use `copyWithResult` when you need to know which strategy completed a copy.
It accepts the same options as `copyToClipboard`.

```ts
import { copyWithResult } from 'ferry';

const { strategy, attempts } = await copyWithResult('hello', { retries: 2 });
console.log(strategy, attempts); // 'async-text', 'async-items', or 'fallback'
```

### Browser test coverage

Run `bunx playwright install chromium firefox webkit` followed by
`bun run test:e2e`. Chromium runs the full clipboard suite. Firefox and WebKit
run the cross-browser gesture, paste and controlled clipboard tests because
clipboard permission grants differ across engines.

The E2E workflow also publishes a `clipboard-compatibility-report` artifact
with each Playwright test name, browser project and final pass/fail status. The
report is generated from Playwright's JSON output, including when an E2E test
fails.

### Copy and paste tables

`copyTable` writes an HTML table and tab-separated text by default. Choose
`format: 'csv'` for CSV text. `parseTable` accepts delimited text or the
result of `parsePaste`. HTML tables are preferred when available.

```ts
import { copyTable, parsePaste, parseTable } from 'ferry';

await copyTable([['Name', 'Count'], ['Apples', 3]]);
editor.addEventListener('paste', (event) => {
  const rows = parseTable(parsePaste(event));
  console.log(rows);
});
```

### Framework paste hooks

The React, Vue and Svelte subpaths also export `usePaste`. Attach
`handlePaste` to a paste event and read the reactive `content`. The optional
`onPaste` callback runs during the event and can call `preventDefault()`.

```tsx
import { usePaste } from 'ferry/react';

function PasteArea() {
  const { handlePaste, content, reset } = usePaste();
  return <textarea onPaste={handlePaste} placeholder={content?.text ?? 'Paste here'} />;
}
```

Vue exposes `content` as a ref and Svelte as a readable store. All three hooks
provide `reset()` to clear the last paste.

### Reusable clipboard client

Create a client to share retry, timeout and cancellation defaults. Options
passed to an individual call override the defaults.

```ts
import { createClipboard } from 'ferry';

const clipboard = createClipboard({ retries: 2, retryDelay: 100, timeout: 3000 });
await clipboard.copy('hello');
const text = await clipboard.readText({ timeout: 1000 });
const settings = await clipboard.readJson<{ theme: string }>();
```

### Copy a canvas

`copyCanvas` encodes a canvas as PNG and starts the browser clipboard write
during the current user gesture. It accepts the shared `signal` and
`timeout` options.

```ts
import { copyCanvas } from 'ferry';

button.addEventListener('click', () => copyCanvas(canvas));
```

### Optional in-memory copy history

Pass `historyLimit` to `createClipboard` to keep a bounded list of successful
text and rich-text copies in memory. History is disabled by default. Entries
are local to the client and can be replayed or cleared.

```ts
const clipboard = createClipboard({ historyLimit: 20 });
await clipboard.copy('hello');
const [latest] = clipboard.getHistory();
await clipboard.replay(latest.id);
clipboard.clearHistory();
```

Image copies are not retained. The history covers text operations, JSON,
elements, tables and string-based `text/plain` clipboard items.

### Local clipboard snapshots

The optional `ferry/snapshots` entry point provides `snapshotClipboard()` and
`restoreClipboard()`. Snapshots preserve MIME item boundaries with each
payload encoded as base64. Restore validates the version and payload size
before writing. Both helpers keep processing local; the snapshot remains in
your application unless you store or share it. Clipboard snapshots can contain
sensitive data, so treat them like the original clipboard. The combined payload
limit defaults to 5 MiB and can be changed with `maxBytes`.

```ts
import { restoreClipboard, snapshotClipboard } from 'ferry/snapshots';

const snapshot = await snapshotClipboard();
await restoreClipboard(snapshot);
```

React, Vue and Svelte `useClipboard` adapters also accept `historyLimit` and
return reactive history with `replay(id)` and `clearHistory()` methods. They
retain only successful text and rich-text copies and leave history off by
default. React exposes an array, Vue exposes a `Ref`, and Svelte exposes a
`Readable` store.

```ts
import { useClipboard } from 'ferry/react';

function CopyButton() {
  const { copy, history, replay, clearHistory } = useClipboard({ historyLimit: 10 });
  return <button onClick={() => history.at(-1) && replay(history.at(-1)!.id)}>Replay latest ({history.length})</button>;
}
```

### Clipboard mocks for tests

Import `createClipboardMock` from the optional `ferry/testing` subpath.
Install it for a test and restore the previous browser clipboard afterward.

```ts
import { createClipboardMock } from 'ferry/testing';

const clipboard = createClipboardMock();
clipboard.install();
try {
  await runAppAction();
  expect(clipboard.getText()).toBe('copied value');
} finally {
  clipboard.restore();
}
```

The mock supports text and multiple MIME items, and `setText` or `setItems`
can seed paste scenarios.

### Clipboard inspector playground

The live playground includes an inspector that reads formats after a deliberate
button press. It displays text previews as plain text, so clipboard markup is
never rendered as HTML.

The Compatibility Lab shows per-operation support and read/write permission
states, then lets you run text, rich HTML, image and custom-MIME round-trip
probes. Each probe writes a small local payload to the clipboard and displays
only its format and result.

### Copy and read arbitrary typed blobs

Use `copyBlob` and `readBlob` for MIME payloads such as PDF or custom
application formats. The browser may restrict which types it permits.

```ts
await copyBlob(new Blob([pdfBytes], { type: 'application/pdf' }));
const pdf = await readBlob('application/pdf');
```

### Typed custom clipboard data

`copyTyped` writes JSON under a namespaced custom MIME type and includes a
plain-text JSON fallback. `readTyped<T>` finds and parses that representation.
The generic type is a TypeScript assertion, so validate data from untrusted
clipboard sources in your application. Custom MIME support varies by browser.

```ts
await copyTyped('invoice', { id: 42, total: 19.5 });
const invoice = await readTyped<{ id: number; total: number }>('invoice');
```

### Framework hook defaults

React, Vue and Svelte useClipboard hooks accept common copy defaults at hook
creation. Options passed to copy override those defaults. For example,
useClipboard({ retries: 2, timeout: 3000 }) sets defaults for every call.

### Optional feature entry points

Import the table, typed-data, media or snapshot helpers from dedicated subpaths. Each
entry includes only its selected feature and the core operations it needs.

```ts
import { copyTable, listenPaste, parsePaste, parseTable } from 'ferry/tables';
import { copyTyped, readTyped } from 'ferry/typed';
import { copyCanvas } from 'ferry/media';
```

The tables entry point includes the paste helpers used to extract data before
passing it to `parseTable`. The existing root exports continue to provide the
full API.

### Reactive clipboard reads

React, Vue and Svelte expose `useReadClipboard()` with explicit `read()`,
`data`, `loading`, `error` and `reset()` state. Pass default read options
when creating the hook, then override them for an individual read if needed.
When calls overlap, the latest-started call controls the result state while
loading stays true until every call settles.
