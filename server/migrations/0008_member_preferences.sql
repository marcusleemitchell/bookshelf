-- Member preferences (ADR 0013): each member chooses how Book detail is laid
-- out. `band`, `ambient` and `halo` tint the page with colours taken from the
-- book's cover; `classic` is the original untinted page. Every existing
-- member starts on the default, `band`.
-- Adding a column with a constant default needs no table rebuild.

ALTER TABLE members ADD COLUMN book_layout TEXT NOT NULL DEFAULT 'band'
  CHECK (book_layout IN ('band', 'ambient', 'halo', 'classic'));
