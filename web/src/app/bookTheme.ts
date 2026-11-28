/**
 * The member's book-page layout and the per-book colours that go with it
 * (ADR 0013). The layout comes from `GET /api/me/preferences` (cached in the
 * read model, so it holds offline). For the tinted layouts the cover is
 * sampled once per cover URL and session, and both palettes are set as
 * custom properties on `<html>` while Book detail is open, so the whole
 * screen — header, page and tab bar — follows the book and the colour scheme.
 */
import { useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_BOOK_LAYOUT,
  preferencesSchema,
  type BookLayout,
  type Preferences,
} from '../../../shared/index.ts';
import {
  deriveBookTheme,
  extractCoverColours,
  themeProperties,
  type BookTheme,
} from '../lib/coverTheme.ts';
import { cacheKeys } from '../offline/cache.ts';
import { useResource, useServices, type Resource } from './hooks.ts';
import type { Services } from './services.ts';

export function usePreferences(): Resource<Preferences> {
  return useResource(cacheKeys.preferences, preferencesSchema, (api) => api.getPreferences());
}

/** The signed-in member's book-page layout; the default until it is known. */
export function useBookLayout(): BookLayout {
  return usePreferences().data?.bookLayout ?? DEFAULT_BOOK_LAYOUT;
}

/** Themes already worked out, per services instance and cover URL. */
const themeCache = new WeakMap<Services, Map<string, Promise<BookTheme>>>();

/** The book's theme for `coverSrc`, sampling the cover at most once per URL. */
export function loadBookTheme(services: Services, coverSrc: string): Promise<BookTheme> {
  let themes = themeCache.get(services);
  if (!themes) {
    themes = new Map();
    themeCache.set(services, themes);
  }
  let theme = themes.get(coverSrc);
  if (!theme) {
    theme = services.sampleImage(coverSrc).then(
      (pixels) => deriveBookTheme(pixels ? extractCoverColours(pixels) : null),
      () => deriveBookTheme(null),
    );
    themes.set(coverSrc, theme);
  }
  return theme;
}

/**
 * The theme for a book page: null for the classic layout and until the book
 * has loaded; the fallback theme for a book without a cover; otherwise the
 * cover's colours once they have been read.
 */
export function useBookTheme(
  coverSrc: string | null | undefined,
  layout: BookLayout,
): BookTheme | null {
  const services = useServices();
  const [sampled, setSampled] = useState<{ src: string; theme: BookTheme } | null>(null);
  const tinted = layout !== 'classic';
  const fallback = useMemo(() => deriveBookTheme(null), []);

  useEffect(() => {
    if (!tinted || !coverSrc) return;
    let cancelled = false;
    void loadBookTheme(services, coverSrc).then((theme) => {
      if (!cancelled) setSampled({ src: coverSrc, theme });
    });
    return () => {
      cancelled = true;
    };
  }, [services, coverSrc, tinted]);

  if (!tinted || coverSrc === undefined) return null;
  if (coverSrc === null) return fallback;
  return sampled?.src === coverSrc ? sampled.theme : null;
}

/** Sets the theme's custom properties on `<html>` while mounted. */
export function useApplyBookTheme(theme: BookTheme | null): void {
  useEffect(() => {
    if (!theme) return;
    const root = document.documentElement;
    const properties = themeProperties(theme);
    for (const [name, value] of Object.entries(properties)) root.style.setProperty(name, value);
    root.dataset['bookTheme'] = '';
    return () => {
      for (const name of Object.keys(properties)) root.style.removeProperty(name);
      delete root.dataset['bookTheme'];
    };
  }, [theme]);
}
