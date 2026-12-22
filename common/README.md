# `@fails-components/webtransport-common`

> **Internal package:** This is an internal package of `@fails-components/webtransport` with an **unstable API** that may change without notice. It is not intended for direct external use.

Internal implementation of some of the W3C Webtransport objects.
Also implements `createWebTransportSession`, which lets you wrap a compatible session (`creator`) and WebTransport control stream (`control`) — such as Node.js's `QuicSession`/`QuicStream` or a capsule-based equivalent — into a W3C `WebTransportSession` object.

## Development

```bash
npm run lint
```

### Syncing with Node.js Core (`lib/internal/webtransport/common`)

This package shares its core implementation with Node.js's `lib/internal/webtransport/` directory. Each shared `.js` file keeps its environment-specific imports at the top, followed by the marker comment:

```js
// === SHARED CAPSULE CODE ===
```

Everything from that marker to EOF is kept identical between `lib/` and Node.js's `lib/internal/webtransport/common`.

To sync shared code from a Node.js checkout into this package:

```bash
node sync.mjs <path/to/node/lib/internal/webtransport/common> [--check] [--dry-run]
```

- `--check`: Verify all shared files are in sync without modifying anything (exits non-zero if out of sync).
- `--dry-run`: Show which files would be updated without writing changes.
