# 0013. Book detail tinted with the cover's colours, in a layout each member chooses

- Status: accepted
- Date: 28/11/2026

## Context

Book detail used the same warm neutral palette for every book: clean, but flat. Covers are the most distinctive thing about a book, and every saved book already has one served from our own origin (`/api/covers/:id?v=<token>`, ADR 0011). The family wanted each book's page to carry its cover's character in both light and dark mode, without losing the clean look or readability, and to be able to choose how bold that is.

Three directions were explored on a design canvas: **Band** (a block in the cover's main colour), **Ambient** (the cover blurred behind the top of the page) and **Halo** (a quiet page with a coloured glow under the cover). People preferred different ones, so all three are kept alongside the original page.

## Decision

- **Colours are taken on the device.** The web app draws the cover into a 40 × 60 canvas and reads its pixels. It keeps the **ground** (the most common colour, from 3-bit-per-channel buckets) and the **accent** (the most vivid colour covering at least 1% of the cover). Doing this on the server would need an image decoder, which is a new dependency; the browser already decodes the image it shows. The covers are same-origin, so the canvas is readable. A redirect to a remote cover taints the canvas, which falls back like a missing cover.
- **Two palettes, derived rather than picked.** `deriveBookTheme` (`web/src/lib/coverTheme.ts`) makes a light and a dark set of the app's existing colour tokens:
  - page, cards and borders get a faint tint of the ground's hue;
  - buttons, progress and links take the accent;
  - the Band hero uses the ground itself;
  - every text colour has its lightness shifted until it reaches WCAG AA (4.5:1) against each background it is used on.

  A muted cover lends its own hue before anything falls back: a pale band deepens in its hue, and a black or white cover glows in its accent. Only a missing, unreadable or colourless cover falls back to the app's green. These rules were tuned on real covers (white, black and photographic) after the first build.

- **Applied as custom properties on `<html>`.** Both palettes are set as `--book-light-*` and `--book-dark-*` while Book detail is open. `styles.css` maps the pair that matches `prefers-color-scheme` onto the app's tokens. The header, cards, controls, chart and tab bar all follow without per-component changes, and switching the device between light and dark updates the page live. The properties are removed when the page closes.
- **The layout is a member preference on the server.** Migration 0008 adds `members.book_layout` (`band`, `ambient`, `halo` or `classic`, default `band`). `GET`/`PUT /api/me/preferences` reads and saves the member's own preferences, and Settings → Appearance changes them. It is stored per member, not per device, so it follows each family member across devices and travels in backups. Older backups restore as `band`. The app reads it through the read model, so it holds offline; changing it needs the server.
- **Same facts in every layout.** The layouts change only the top of the page and its colours. The rest of Book detail is shared and is tinted through the tokens.

## Consequences

- No new dependencies and no cover data on the server beyond what was there. Sampling costs one small canvas draw per cover URL per session, and the covers are already cached by the service worker, so it works offline.
- A theme appears just after the page renders, once the cover has decoded. The body background fades between palettes, except with reduced motion.
- `classic` never samples the cover, for anyone who prefers the original page.
- The preferences route is the first per-member setting. Further display preferences can join `preferencesSchema` and `members` the same way.
- Contrast is guaranteed by construction and covered by tests across light, dark, grey, black, white and saturated covers. The visual result for unusual covers (for example, two-tone or photographic ones) still depends on which colour wins the bucket count.
