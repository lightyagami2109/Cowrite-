# CoWrite

A real-time collaborative document editor (a mini Google Docs), built end to end in TypeScript.

Several people edit the same document at once, see each other's cursors live, comment on text,
keep working offline, and restore older versions. Concurrent edits merge automatically using a CRDT (Yjs).

## Features

- **Live editing** with live cursors, names and colours, and an "who's here" list
- **Conflict-free merging** (Yjs CRDT): two people typing at the same spot never lose text
- **Accounts**: sign up / sign in, JWT access tokens + rotating refresh tokens (httpOnly cookie, reuse detection)
- **Roles**: owner, editor, viewer. Viewers are read-only, enforced by the server, not just the UI
- **Sharing**: edit and view-only invite links, change roles, remove people (they are disconnected instantly)
- **Comments**: comment on selected text, reply, resolve, delete. Stored in the Yjs doc, so they sync live and offline
- **Offline mode**: documents are kept in IndexedDB; keep editing without a connection, changes merge on reconnect
- **Version history**: automatic snapshots every 10 min while editing, named versions, preview and restore (restore is live for everyone and backed up first)
- **Writing tools** (Google Docs / Notion level):
  - Text: bold, italic, underline, strikethrough, inline code, superscript, subscript, 9 text colours, 7 highlight colours, 3 fonts, clear formatting
  - Paragraphs: headings 1–3, alignment (left, center, right, justify), bullet, numbered and checklists with indent/outdent, quotes, code blocks, dividers
  - Insert: tables (add/remove rows and columns, header row, merge/split cells, resizable columns), images (upload, paste or drag in; PNG/JPEG/GIF/WebP up to 3 MB), links with an inline editor
  - Type `/` for a block menu, find and replace (⌘F, match case, replace all), document outline, smart quotes and dashes, keyboard shortcut guide (⌘/), live word count and reading time
- **Export**: Word (.docx, with tables and images), PDF (print), Markdown, web page (.html), plain text

## Stack

| Part | Tech |
| --- | --- |
| Frontend | React 19, Vite, Tailwind CSS, Tiptap 3 |
| Real-time | Yjs, y-websocket client, y-indexeddb, Yjs Awareness |
| Backend | Node.js, Fastify 5, hand-written WebSocket sync server on `ws` |
| Database | PostgreSQL (Neon) with Drizzle ORM and migrations; PGlite for tests and offline development |
| Auth | jose (JWT, HS256), bcryptjs, @fastify/cookie, @fastify/rate-limit |
| Validation | Zod schemas shared by frontend and backend (`packages/shared`) |
| Tests | Vitest (45 server tests, run on PGlite or real Postgres), Playwright (Chromium, Firefox, WebKit) |
| Deploy | Vercel + Render + Neon, all free tiers (see [DEPLOY.md](DEPLOY.md)) |

## How it works

```
Browser A                                  Browser B
Tiptap ⇄ Y.Doc ⇄ IndexedDB                Tiptap ⇄ Y.Doc ⇄ IndexedDB
          │                                          │
          └─ wss /collab/<docId>?token=<jwt> ─┐ ┌────┘
                                              ▼ ▼
                        Fastify + ws server (SharedDoc per open document)
                          - checks JWT + role on connect
                          - ignores edits from viewers
                          - saves 2 s after edits stop, snapshots every 10 min
                                              │
                                     PostgreSQL (Neon)
                users · documents (Yjs state) · members · share_links · versions · refresh_tokens
```

1. On connect, client and server exchange "sync step 1 / step 2" so both have every change.
2. Each edit is a small binary Yjs update; the server applies it and forwards it to everyone else.
3. Cursors and names travel separately through Yjs Awareness.
4. A document is in server RAM only while someone has it open; it is unloaded 30 s after the last person leaves.
5. If your role changes, the server closes your socket with code 4000 and you reconnect with the new permissions.
   Removed users get 4403 and stop reconnecting.

## Project structure

```
cowrite/
├── apps/
│   ├── web/                      React frontend
│   │   ├── src/pages/            Auth, Dashboard, Document, Join
│   │   ├── src/components/       Editor, Toolbar, Share dialog, Comments, History
│   │   ├── src/hooks/            useCollaboration (WebSocket + IndexedDB), usePresence
│   │   ├── src/lib/              auth (token refresh), api client, comments, markdown export
│   │   └── e2e/                  Playwright tests
│   └── server/                   Fastify API + WebSocket server
│       ├── src/collab/           shared-doc (protocol), doc-manager (RAM), ws-server (auth)
│       ├── src/auth/             tokens, AuthService, requireAuth
│       ├── src/docs/             DocsService (documents, members, links, versions)
│       ├── src/db/               Drizzle schema + client (Neon or PGlite)
│       ├── drizzle/              SQL migrations
│       └── test/                 Vitest tests
├── packages/shared/              Zod schemas + types used by both sides
├── render.yaml                   Render Blueprint
└── DEPLOY.md                     Free deployment guide + demo video plan
```

## Run it locally

Needs Node.js 20+ and pnpm (`npm install -g pnpm`).

```bash
pnpm install
cp apps/server/.env.example apps/server/.env
pnpm dev
```

The server runs on port 4000 and the web app on port 5173.

Open http://localhost:5173 and create an account. Open the same app in a private window with a second
account, then share a link from the first one.

**Database:** for the lowest RAM use, put a free Neon connection string in `apps/server/.env` (`DATABASE_URL=`).
Left empty, the server uses PGlite, an embedded Postgres in `.data/pglite`: no account needed and works
offline, but it takes about 300–500 MB of RAM.

## Tests

Server tests (Vitest, in-memory database):

```bash
pnpm test
```

The same tests against a real Postgres (the driver used with Neon). Use an empty database, it gets wiped:

```bash
TEST_DATABASE_URL=postgres://user:pass@localhost:5432/cowrite_test pnpm test
```

Browser tests. The first command downloads Chromium, Firefox and WebKit once (about 1 GB):

```bash
pnpm --filter @cowrite/web test:e2e:install
pnpm test:e2e
```

## Security notes

- Access tokens (15 min) live only in memory; refresh tokens are random, stored as SHA-256 hashes, rotated on every use, and a reused token revokes the whole session.
- Two tabs refreshing at the same moment do not log you out: tabs take turns (Web Locks), and the server accepts an old token for 30 s after rotation unless the session was logged out or flagged.
- Refresh/logout need a custom header (`x-cowrite-csrf`) and the cookie is `SameSite=Lax`, `httpOnly`, `Secure` in production.
- The name and colour on every cursor come from the account on the server; a client cannot pose as someone else or take over another person's cursor.
- Signing in with an unknown email sends you to sign-up with the email filled in. This tells people whether an email has an account (like Google or Notion do), so login and sign-up are rate limited (10 tries per minute per IP).
- Non-members get 404 (not 403) so document ids cannot be probed.
- WebSocket: origin check, max message size, heartbeat, server-side read-only enforcement for viewers.
- All input is validated with the same Zod schemas on both sides; data from other clients (presence, comments) is validated before display.
- Saves never run out of order, failed saves are retried with backoff, and a document with unsaved changes is never dropped from memory. Shutdown closes sockets first, then saves everything.
- Share-link tokens and WebSocket tokens are redacted from server logs. API responses are `no-store`.

Known limits (planned for Phase 9): comment author names are written by the editor's browser, so an editor could fake one; the WebSocket access token travels in the URL (short-lived, redacted from our logs, but a proxy could log it); a single server process holds open documents, so it does not scale across machines yet.

## Roadmap

- [x] Phase 1–4: Monorepo, Tiptap editor, Yjs sync, own WebSocket server
- [x] Phase 5: PostgreSQL (Neon) + Drizzle, migrations
- [x] Phase 6: Auth (JWT + refresh tokens), roles, share links
- [x] Phase 7: Presence, offline editing, version history, comments, export
- [x] Phase 8: Deployment setup (Render + Vercel + Neon) and demo plan
- [ ] Phase 9: Redis pub/sub across servers, load balancer, Docker, CI, load tests, Go server
