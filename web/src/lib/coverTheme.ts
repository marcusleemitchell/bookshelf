/**
 * Per-book colours for Book detail (ADR 0013). `extractCoverColours` reads a
 * downscaled cover's pixels and keeps two colours: the ground (the cover's
 * most common colour) and the accent (its most vivid colour that covers a
 * meaningful area). `deriveBookTheme` turns them into a light and a dark set
 * of the app's colour tokens, shifting lightness until every text colour
 * reaches WCAG AA (4.5:1) against the backgrounds it is used on. A missing
 * or colourless cover falls back to the app's own green.
 */
import {
  chroma,
  contrast,
  fitContrast,
  hslToRgb,
  rgbToHsl,
  toHex,
  toRgba,
  type Hsl,
  type Rgb,
} from './colour.ts';

export interface CoverColours {
  ground: Rgb;
  /** Null when the cover has no colour vivid enough to be an accent. */
  accent: Rgb | null;
}

/** The app's colour tokens (styles.css) plus the hero tokens the layouts use. */
export interface ThemeTokens {
  bg: string;
  surface: string;
  surface2: string;
  text: string;
  textMuted: string;
  border: string;
  track: string;
  accent: string;
  accentText: string;
  accentSoft: string;
  accentStrong: string;
  /** Band layout: the hero block (the cover's ground colour) and the text on it. */
  band: string;
  bandInk: string;
  bandMuted: string;
  /** Halo layout: the coloured shadow under the cover. */
  glow: string;
}

export interface BookTheme {
  light: ThemeTokens;
  dark: ThemeTokens;
}

/** AA contrast for normal text. */
export const TEXT_CONTRAST = 4.5;

/** The app's own green (`--accent`), used when a cover offers no colour. */
export const FALLBACK_COLOUR: Rgb = { r: 0x2f, g: 0x5d, b: 0x50 };

/** Pixels more transparent than this are ignored. */
const MIN_ALPHA = 128;
/** Below this chroma a colour reads as grey and is never an accent. */
const MIN_ACCENT_CHROMA = 0.12;
/** An accent must cover at least this share of the cover. */
const MIN_ACCENT_SHARE = 0.01;
/** A ground below this chroma tints the page with the accent's hue instead. */
const MIN_TINT_CHROMA = 0.08;
/** A band closer than this to the light page would vanish, so it is deepened. */
const MIN_BAND_CONTRAST = 1.6;

/**
 * The ground and accent of a cover from its RGBA pixels (as `ImageData.data`),
 * or null when no pixel is opaque. Colours are bucketed at 3 bits per channel
 * and each bucket's mean is used, so JPEG noise does not split a colour.
 */
export function extractCoverColours(pixels: ArrayLike<number>): CoverColours | null {
  const buckets = new Map<number, { count: number; r: number; g: number; b: number }>();
  let total = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const r = pixels[i] ?? 0;
    const g = pixels[i + 1] ?? 0;
    const b = pixels[i + 2] ?? 0;
    const a = pixels[i + 3] ?? 0;
    if (a < MIN_ALPHA) continue;
    total += 1;
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.count += 1;
      bucket.r += r;
      bucket.g += g;
      bucket.b += b;
    } else {
      buckets.set(key, { count: 1, r, g, b });
    }
  }
  let ground: { rgb: Rgb; count: number } | null = null;
  let accent: { rgb: Rgb; score: number } | null = null;
  for (const bucket of buckets.values()) {
    const rgb = {
      r: Math.round(bucket.r / bucket.count),
      g: Math.round(bucket.g / bucket.count),
      b: Math.round(bucket.b / bucket.count),
    };
    if (!ground || bucket.count > ground.count) ground = { rgb, count: bucket.count };
    const share = bucket.count / total;
    const c = chroma(rgb);
    const { l } = rgbToHsl(rgb);
    if (share < MIN_ACCENT_SHARE || c < MIN_ACCENT_CHROMA || l < 0.15 || l > 0.9) continue;
    const score = c * Math.sqrt(share);
    if (!accent || score > accent.score) accent = { rgb, score };
  }
  if (!ground) return null;
  return { ground: ground.rgb, accent: accent?.rgb ?? null };
}

const hex = (hsl: Hsl) => toHex(hslToRgb(hsl));

/** The text colour for a solid block: light or dark ink, whichever reads. */
function inkFor(block: Rgb, hue: number): { ink: Rgb; muted: Rgb } {
  const lightInk = fitContrast({ h: hue, s: 0.2, l: 0.97 }, [block], TEXT_CONTRAST, 'lighter');
  const darkInk = fitContrast({ h: hue, s: 0.3, l: 0.1 }, [block], TEXT_CONTRAST, 'darker');
  const useLight = contrast(lightInk, block) >= contrast(darkInk, block);
  const ink = useLight ? lightInk : darkInk;
  const muted = useLight
    ? fitContrast({ h: hue, s: 0.25, l: 0.8 }, [block], TEXT_CONTRAST, 'lighter')
    : fitContrast({ h: hue, s: 0.3, l: 0.3 }, [block], TEXT_CONTRAST, 'darker');
  return { ink, muted };
}

/** Light and dark tokens for a book, from its cover colours (or the fallback). */
export function deriveBookTheme(colours: CoverColours | null): BookTheme {
  const groundRgb = colours?.ground ?? FALLBACK_COLOUR;
  const accentRgb =
    colours?.accent ??
    (colours && chroma(colours.ground) >= MIN_TINT_CHROMA ? colours.ground : FALLBACK_COLOUR);
  const ground = rgbToHsl(groundRgb);
  const accent = rgbToHsl(accentRgb);
  // A grey cover tints the page with the accent's hue, very faintly.
  const tintFromGround = chroma(groundRgb) >= MIN_TINT_CHROMA;
  const tintHue = tintFromGround ? ground.h : accent.h;
  const tint = tintFromGround ? Math.min(ground.s, 0.35) : 0.06;
  const accentSat = Math.min(Math.max(accent.s, 0.35), 0.75);
  // The glow is the ground, unless the ground is greyish (a black or white
  // cover glows in its accent rather than casting a grey shadow).
  const glowRgb = chroma(groundRgb) >= MIN_ACCENT_CHROMA ? groundRgb : accentRgb;
  const glow = rgbToHsl(glowRgb);
  // A pale ground keeps its hue in the band but deepens, so the band shows.
  const bandHue = ground.s >= 0.1 ? ground.h : accent.h;
  const deepBand = hslToRgb({ h: bandHue, s: Math.min(Math.max(ground.s, 0.25), 0.5), l: 0.3 });

  const light = (): ThemeTokens => {
    const bg = { h: tintHue, s: tint * 0.6, l: 0.955 };
    const surface = { h: tintHue, s: tint * 0.5, l: 0.99 };
    const surface2 = { h: tintHue, s: tint * 0.6, l: 0.925 };
    const accentSoft = { h: accent.h, s: Math.min(accent.s, 0.6) * 0.6, l: 0.92 };
    const backgrounds = [bg, surface, surface2].map(hslToRgb);
    const white: Rgb = { r: 255, g: 255, b: 255 };
    const accentFill = fitContrast(
      { h: accent.h, s: accentSat, l: Math.min(accent.l, 0.5) },
      [white],
      TEXT_CONTRAST,
      'darker',
    );
    const accentStrong = fitContrast(
      { h: accent.h, s: accentSat, l: rgbToHsl(accentFill).l },
      [...backgrounds, hslToRgb(accentSoft)],
      TEXT_CONTRAST,
      'darker',
    );
    const band = contrast(groundRgb, hslToRgb(bg)) < MIN_BAND_CONTRAST ? deepBand : groundRgb;
    const { ink, muted } = inkFor(band, bandHue);
    return {
      bg: hex(bg),
      surface: hex(surface),
      surface2: hex(surface2),
      text: hex({ h: tintHue, s: Math.min(tint, 0.3), l: 0.12 }),
      textMuted: toHex(
        fitContrast(
          { h: tintHue, s: Math.min(tint, 0.15), l: 0.42 },
          backgrounds,
          TEXT_CONTRAST,
          'darker',
        ),
      ),
      border: hex({ h: tintHue, s: tint * 0.5, l: 0.86 }),
      track: hex({ h: tintHue, s: tint * 0.5, l: 0.9 }),
      accent: toHex(accentFill),
      accentText: toHex(white),
      accentSoft: hex(accentSoft),
      accentStrong: toHex(accentStrong),
      band: toHex(band),
      bandInk: toHex(ink),
      bandMuted: toHex(muted),
      glow: toRgba(glowRgb, 0.55),
    };
  };

  const dark = (): ThemeTokens => {
    const bg = { h: tintHue, s: tint * 0.5, l: 0.075 };
    const surface = { h: tintHue, s: tint * 0.45, l: 0.115 };
    const surface2 = { h: tintHue, s: tint * 0.45, l: 0.15 };
    const accentSoft = { h: accent.h, s: Math.min(accent.s, 0.6) * 0.5, l: 0.2 };
    const backgrounds = [bg, surface, surface2].map(hslToRgb);
    const accentText = hslToRgb({ h: accent.h, s: 0.5, l: 0.1 });
    const accentFill = fitContrast(
      { h: accent.h, s: accentSat, l: Math.max(accent.l, 0.65) },
      [accentText],
      TEXT_CONTRAST,
      'lighter',
    );
    const accentStrong = fitContrast(
      { h: accent.h, s: accentSat, l: Math.max(rgbToHsl(accentFill).l, 0.72) },
      [...backgrounds, hslToRgb(accentSoft)],
      TEXT_CONTRAST,
      'lighter',
    );
    const band = hslToRgb({
      h: bandHue,
      s: Math.min(ground.s, 0.55),
      l: Math.min(ground.l, 0.26),
    });
    const { ink, muted } = inkFor(band, bandHue);
    return {
      bg: hex(bg),
      surface: hex(surface),
      surface2: hex(surface2),
      text: hex({ h: tintHue, s: Math.min(tint, 0.2), l: 0.92 }),
      textMuted: toHex(
        fitContrast(
          { h: tintHue, s: Math.min(tint, 0.15), l: 0.66 },
          backgrounds,
          TEXT_CONTRAST,
          'lighter',
        ),
      ),
      border: hex({ h: tintHue, s: tint * 0.4, l: 0.21 }),
      track: hex({ h: tintHue, s: tint * 0.4, l: 0.2 }),
      accent: toHex(accentFill),
      accentText: toHex(accentText),
      accentSoft: hex(accentSoft),
      accentStrong: toHex(accentStrong),
      band: toHex(band),
      bandInk: toHex(ink),
      bandMuted: toHex(muted),
      glow: toRgba(hslToRgb({ ...glow, l: Math.max(glow.l, 0.45) }), 0.45),
    };
  };

  return { light: light(), dark: dark() };
}

const TOKEN_NAMES: Record<keyof ThemeTokens, string> = {
  bg: 'bg',
  surface: 'surface',
  surface2: 'surface-2',
  text: 'text',
  textMuted: 'text-muted',
  border: 'border',
  track: 'track',
  accent: 'accent',
  accentText: 'accent-text',
  accentSoft: 'accent-soft',
  accentStrong: 'accent-strong',
  band: 'band',
  bandInk: 'band-ink',
  bandMuted: 'band-muted',
  glow: 'glow',
};

/**
 * CSS custom properties carrying both palettes: `--book-light-<token>` and
 * `--book-dark-<token>`. styles.css maps them onto the app's tokens for the
 * colour scheme in use, so the page follows light and dark mode live.
 */
export function themeProperties(theme: BookTheme): Record<string, string> {
  const properties: Record<string, string> = {};
  for (const [key, name] of Object.entries(TOKEN_NAMES) as [keyof ThemeTokens, string][]) {
    properties[`--book-light-${name}`] = theme.light[key];
    properties[`--book-dark-${name}`] = theme.dark[key];
  }
  return properties;
}

/** Parses a `#rrggbb` token back to RGB. */
export function parseHex(value: string): Rgb {
  return {
    r: parseInt(value.slice(1, 3), 16),
    g: parseInt(value.slice(3, 5), 16),
    b: parseInt(value.slice(5, 7), 16),
  };
}
