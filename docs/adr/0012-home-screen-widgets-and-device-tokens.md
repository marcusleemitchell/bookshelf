# 0012. Home Screen widgets through device tokens and a small widget API

- Status: proposed
- Date: 28/11/2026
- Amends: ADR 0010 (a second way to authenticate, limited to widget routes)

## Context

The user wants iPhone Home Screen widgets that show the current book's progress and start, pause and log a reading session.

- **iOS 27 has no widgets for Home Screen web apps.** WebKit's Safari 27 release notes add nothing for web app widgets, and current guides list widgets as unavailable to PWAs on iOS 27, pointing to a native app or a native shell instead. A widget therefore has to come from a native app: our own (SwiftUI + WidgetKit, whose interactive widgets run App Intents) or a scripting app such as **Scriptable** (widgets written in JavaScript) or **Shortcuts** (a widget of shortcut buttons whose actions can call an HTTP API with "Get Contents of URL").
- **None of these can use the app's sign-in.** The API accepts only the `bookshelf_session` cookie (`HttpOnly; Secure; SameSite=Strict; Path=/api`) that PIN sign-in sets in the web app (ADR 0010, SPEC §5.2). Scriptable, Shortcuts and a widget extension have their own HTTP stacks and no access to the web app's cookies. A Home Screen web app also has cookies separate from Safari, so a link opened from a widget lands in Safari signed out.
- **The existing API is awkward for a widget.** Showing progress and timer state takes `GET /api/books` (the whole shelf) plus `GET /api/timer`. Starting the timer needs a `bookId` and `formatId` (`PUT /api/timer`), and "Stop & log" is a client-side flow: `GET /api/timer`, then `POST /api/sessions` with the progress reached, then `DELETE /api/timer` (SPEC §6). A shortcut button cannot choose IDs or run that flow reliably.
- **Rules that stay:** the server binds `127.0.0.1` only and is reached through `tailscale serve` (ADR 0002); every API route except health and the sign-in routes needs authentication, and nothing is added to `PUBLIC_API_PATHS`; tokens are never logged.

## Decision

### 1. Device tokens (auth)

- **What:** a long-lived, revocable bearer token that a member creates for one device or app ("Alex's iPhone widgets") and that acts as that member on **widget routes only**.
- **Storage:** a new table (migration `0008_device_tokens.sql`): `id` (UUID), `member_id` → `members`, `name` (1–50 characters), `token_hash` (SHA-256 of the token, unique), `created_at`, `last_used_at` (null until first use; updated at most once an hour), `revoked_at`. As with `auth_sessions`, only the hash is stored.
- **Format:** `bsd_` + 32 random bytes in base64url, sent as `Authorization: Bearer <token>`. The prefix makes a leaked token easy to recognise and grep for.
- **Scope (least privilege):** a token is accepted only on `/api/widget/*` and `GET /api/covers/:bookId`. Every other route keeps requiring the session cookie, so a stolen token cannot read notes, export a backup, change the catalogue or manage members. Widget routes also accept the session cookie, so the web app can use them too.
- **Lifecycle:**
  - Created in **Settings → Widgets** by the signed-in member, for themselves only. The token is shown **once**, with a copy button; afterwards only its name, creation date and last use are shown.
  - At most 5 live tokens per member.
  - Revoked from the same list, or all at once. Revocation takes effect on the next request.
  - Changing a member's PIN revokes their tokens, as it ends their other sessions (open question 2). Deleting a member makes their tokens stop working, like their sessions.
  - No expiry date: widgets should not break silently after months. The last-used date lets a member spot and revoke stale tokens (open question 5).
- **Not in backups:** like `auth_sessions`, device tokens are server state. A restore keeps the tokens of members who still exist.
- **Logging:** token use is logged with the token ID and member ID only, never the token or its hash.
- **API:** `GET /api/auth/devices` (the member's tokens, without hashes), `POST /api/auth/devices` (body `{ name }` → `{ device, token }`, the only response that ever contains the token), `DELETE /api/auth/devices/:id`. All three need the session cookie: a token cannot mint or list tokens.

### 2. Widget API

All three routes work on the authenticated member's own data, like every other route (SPEC §5.3). Schemas go in `shared/schemas.ts`, and responses are validated as usual.

- **`GET /api/widget`:** everything a widget draws, in one small response:
  - `member`: `{ name }`.
  - `reading`: up to 3 books with status `reading`, most recently read first. Each has `{ bookId, title, authors, progressPercent, coverSrc, format }`.
  - `timer`: `{ bookId, title, running, elapsedSeconds, startedAt, resumedAt }` or null.
  - `today`: `{ minutes, goalMinutes }`, with the goal null when none is set.
  - `serverTime`.
- **`POST /api/widget/timer`:** body `{ action: 'toggle' | 'start' | 'pause' | 'resume', bookId? }`. `toggle` is what a single button needs: with no timer it starts one, when running it pauses, when paused it resumes.
  - **Which book starts:** `bookId` if given, otherwise the first book in `reading`.
  - **Which format:** that book's format used in its most recent session, else its first live format.
  - **Errors:** `409` "Nothing to time: no book is on your Reading shelf" when there is no book to start. `pause` and `resume` follow the existing timer rules.
  - **Response:** the same shape as `GET /api/widget`, so the widget can redraw at once.
- **`POST /api/widget/stop`:** body `{ endValue?, endPercent? }` (the page or audiobook position, or a percentage, as Log session accepts).
  - **One transaction:** it creates the session from the timer (start time, `serverTime` as the end, the timer's elapsed seconds as the duration, the start progress where the last session ended) and discards the timer, with the same read bookkeeping as `POST /api/sessions`.
  - **Without progress:** the session is saved with no end progress and can be completed later in the app.
  - **Errors:** `409` "No timer is running" without a timer.
  - **Response:** `{ session, widget }`.

### 3. Clients (no Bookshelf dependency added)

- **Scriptable widget**, committed as `ops/widgets/bookshelf.js` and documented in the README:
  - **Setup:** the server URL and device token are stored with Scriptable's Keychain on first run, never in the script.
  - **Small widget:** cover, title and a progress bar.
  - **Medium widget:** also the timer state. A running timer's elapsed time uses Scriptable's timer-style date text, so it keeps counting between refreshes (to verify against the current Scriptable API).
  - **Tapping** runs the script in Scriptable, which offers **Pause/Resume** and **Stop & log** (asks for the page or percentage), calling the widget API.
  - **Offline:** when the server can't be reached (Tailscale off, Mac asleep), the widget shows the last data with "Offline · updated hh:mm".
- **Shortcuts recipes** in the README: **Start/Pause** (`POST /api/widget/timer` with `toggle`) and **Stop & log** ("Ask for Number" → `POST /api/widget/stop`), added to the Home Screen with the Shortcuts widget or to the Lock Screen and Action button. Each recipe uses one "Get Contents of URL" action with the token in a header.
- **A native SwiftUI/WidgetKit app** is left for later. It would use the same token and API: interactive widget buttons (App Intents) calling `/api/widget/timer`, which Scriptable cannot offer. Its cost (Xcode, Swift, an Apple Developer account to avoid re-signing every 7 days) is not justified until the scripted widgets prove useful.

### Alternatives rejected

- **Make widget routes public, or trust the tailnet:** breaks ADR 0010. Devices are not people, and Tailscale identity cannot say which family member is reading.
- **Store the PIN in the script and sign in for a cookie:** puts a PIN, which is also used to sign in to the app, in a script and an automation app, and depends on cookie handling in each client. A token is scoped, revocable and never reused.
- **Tokens with full API access:** a phone widget does not need backups, notes or catalogue edits, so a leaked token should not grant them.
- **A widget that opens the web app:** iOS opens such links in Safari, whose cookies are separate from the Home Screen web app, so the member would have to sign in again in Safari.

## Consequences

- One migration (`0008`), a second auth path (bearer token, limited to four route patterns), three widget routes, three device routes and a Settings section. Each needs the user's approval under the global rules (schema, API and security changes).
- Tests:
  - The isolation tests (`server/routes/isolation.test.ts`) gain token cases:
    - A token reaches only widget routes and covers.
    - It acts only as its member.
    - It stops working when revoked, after a PIN change and after the member is deleted.
    - It cannot manage tokens.
  - Route tests cover `toggle`, the format choice, and stop-and-log in one transaction.
- Widgets refresh when iOS allows (typically every 15 minutes or more) and need the phone on the tailnet. Timer counts stay live through timer-style text; progress catches up on the next refresh or after an action.
- Scriptable and Shortcuts are third-party or Apple apps outside this repo. The script and recipes are documentation the user installs by hand, and a change to their APIs can break them without our tests noticing.
- SPEC.md (§5, §5.2, §6 Settings) and the README change with the implementation, not with this ADR.

## Delivery (each step ships working, with tests and docs)

1. **Device tokens:** migration 0008, service and middleware, device routes, Settings → Widgets, isolation tests, SPEC §5.2.
2. **Widget API:** `GET /api/widget`, `POST /api/widget/timer`, `POST /api/widget/stop`, SPEC §5.
3. **Clients:** the Scriptable script in `ops/widgets/`, Shortcuts recipes and a README section, then a manual check on the iPhone.

## Open questions

1. Can children create device tokens for their own data, or only with a parent's approval? Proposed: they can, since a token gives no more than their own app access.
2. Should a PIN change revoke device tokens? Proposed: yes, for consistency with sessions; widgets then need a new token.
3. Which book should Start pick when none is given: the first `reading` book (proposed), or the book of the most recent session?
4. Should Stop & log without progress be allowed? Proposed: yes, the session can be completed in the app later.
5. Should tokens expire (for example after a year) in addition to being revocable? Proposed: no expiry, with last use shown.
