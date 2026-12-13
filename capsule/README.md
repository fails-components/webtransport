# `@fails-components/webtransport-capsules`

> **Internal package:** This is an internal package of `@fails-components/webtransport` with an **unstable API** that may change without notice. It is not intended for direct external use.

WebTransport-over-capsules implementation for Node.js and browsers (supporting `Http2Stream`, `Socket`, `QuicStream`, and WebSocket framing).

## Development

```bash
npm run lint
```

### Syncing with Node.js Core (`lib/internal/capsules`)

This package shares its core implementation with Node.js's `lib/internal/capsules/` directory. Each shared `.js` file keeps its environment-specific imports at the top, followed by the marker comment:

```js
// === SHARED CAPSULE CODE ===
```

Everything from that marker to EOF is kept identical between `lib/` and Node.js's `lib/internal/capsules/`.

To sync shared code from a Node.js checkout into this package:

```bash
node sync.mjs <path/to/node/lib/internal/capsules> [--check] [--dry-run]
```

- `--check`: Verify all shared files are in sync without modifying anything (exits non-zero if out of sync).
- `--dry-run`: Show which files would be updated without writing changes.
