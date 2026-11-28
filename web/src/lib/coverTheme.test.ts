import { describe, expect, it } from 'vitest';
import {
  chroma,
  contrast,
  fitContrast,
  hslToRgb,
  luminance,
  rgbToHsl,
  toHex,
  toRgba,
  type Rgb,
} from './colour.ts';
import {
  FALLBACK_COLOUR,
  TEXT_CONTRAST,
  deriveBookTheme,
  extractCoverColours,
  parseHex,
  themeProperties,
  type CoverColours,
  type ThemeTokens,
} from './coverTheme.ts';

const rgb = (hex: string): Rgb => parseHex(hex);

/** RGBA pixels: `count` copies of each colour (alpha 255 unless given). */
function pixels(...runs: [hex: string, count: number, alpha?: number][]): number[] {
  const out: number[] = [];
  for (const [hex, count, alpha = 255] of runs) {
    const { r, g, b } = rgb(hex);
    for (let i = 0; i < count; i += 1) out.push(r, g, b, alpha);
  }
  return out;
}

describe('colour maths', () => {
  it('converts between RGB and HSL in every hue sector', () => {
    for (const hex of [
      '#ff0000',
      '#ffff00',
      '#00ff00',
      '#00ffff',
      '#0000ff',
      '#ff00ff',
      '#1f4e5a',
      '#e8735a',
      '#d9a527',
      '#5a2d5e',
      '#808080',
      '#000000',
      '#ffffff',
    ]) {
      expect(toHex(hslToRgb(rgbToHsl(rgb(hex))))).toBe(hex);
    }
    expect(rgbToHsl(rgb('#808080'))).toEqual({ h: 0, s: 0, l: 128 / 255 });
    expect(rgbToHsl(rgb('#ff0000')).h).toBe(0);
    expect(rgbToHsl(rgb('#ff00ff')).h).toBe(300);
    expect(hslToRgb({ h: -60, s: 1, l: 0.5 })).toEqual(rgb('#ff00ff'));
    expect(hslToRgb({ h: 120, s: 2, l: -1 })).toEqual(rgb('#000000'));
  });

  it('formats hex and translucent colours', () => {
    expect(toHex({ r: 1, g: 171, b: 255 })).toBe('#01abff');
    expect(toRgba({ r: 47, g: 93, b: 80 }, 0.555)).toBe('rgb(47 93 80 / 56%)');
    expect(parseHex('#2f5d50')).toEqual(FALLBACK_COLOUR);
  });

  it('measures luminance, contrast and chroma as WCAG does', () => {
    const black = rgb('#000000');
    const white = rgb('#ffffff');
    expect(luminance(black)).toBe(0);
    expect(luminance(white)).toBeCloseTo(1);
    expect(contrast(black, white)).toBeCloseTo(21);
    expect(contrast(white, black)).toBeCloseTo(21);
    expect(contrast(rgb('#767676'), white)).toBeCloseTo(4.54, 2);
    expect(chroma(rgb('#808080'))).toBe(0);
    expect(chroma(rgb('#ff0000'))).toBe(1);
  });

  it('shifts lightness until the contrast target is met', () => {
    const white = rgb('#ffffff');
    const black = rgb('#000000');
    const darker = fitContrast({ h: 10, s: 0.7, l: 0.6 }, [white], 4.5, 'darker');
    expect(contrast(darker, white)).toBeGreaterThanOrEqual(4.5);
    expect(rgbToHsl(darker).l).toBeLessThan(0.6);
    const lighter = fitContrast({ h: 10, s: 0.7, l: 0.3 }, [black], 4.5, 'lighter');
    expect(contrast(lighter, black)).toBeGreaterThanOrEqual(4.5);
    // Already enough: unchanged.
    expect(fitContrast({ h: 0, s: 0, l: 0 }, [white], 4.5, 'darker')).toEqual(black);
    // Unreachable targets end at black or white.
    expect(fitContrast({ h: 0, s: 0, l: 0.5 }, [white], 30, 'darker')).toEqual(black);
    expect(fitContrast({ h: 0, s: 0, l: 0.5 }, [black], 30, 'lighter')).toEqual(white);
  });
});

describe('extractCoverColours', () => {
  it('returns null without opaque pixels', () => {
    expect(extractCoverColours([])).toBeNull();
    expect(extractCoverColours(pixels(['#1f4e5a', 10, 0]))).toBeNull();
  });

  it('takes the most common colour as the ground and the most vivid as the accent', () => {
    const colours = extractCoverColours(
      pixels(['#1f4e5a', 700], ['#e8735a', 200], ['#f3ede4', 100], ['#000000', 5, 40]),
    );
    expect(colours).toEqual({ ground: rgb('#1f4e5a'), accent: rgb('#e8735a') });
  });

  it('averages a bucket so noise does not split a colour', () => {
    const colours = extractCoverColours(pixels(['#d9a527', 50], ['#dba728', 50]));
    expect(colours?.ground).toEqual({ r: 218, g: 166, b: 40 });
  });

  it('has no accent when the cover is grey, too dark or the colour is a speck', () => {
    expect(extractCoverColours(pixels(['#f0f0f0', 900], ['#202020', 100]))?.accent).toBeNull();
    // Vivid but almost black, and vivid but under 1% of the cover.
    expect(
      extractCoverColours(pixels(['#ffffff', 1000], ['#200008', 200], ['#ff0000', 5]))?.accent,
    ).toBeNull();
  });
});

/** Every pair of text and background a layout uses meets AA. */
function expectReadable(tokens: ThemeTokens) {
  const backgrounds = [tokens.bg, tokens.surface, tokens.surface2].map(rgb);
  for (const bg of backgrounds) {
    expect(contrast(rgb(tokens.text), bg)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
    expect(contrast(rgb(tokens.textMuted), bg)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
    expect(contrast(rgb(tokens.accentStrong), bg)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
  }
  expect(contrast(rgb(tokens.accentStrong), rgb(tokens.accentSoft))).toBeGreaterThanOrEqual(
    TEXT_CONTRAST,
  );
  expect(contrast(rgb(tokens.accentText), rgb(tokens.accent))).toBeGreaterThanOrEqual(
    TEXT_CONTRAST,
  );
  expect(contrast(rgb(tokens.bandInk), rgb(tokens.band))).toBeGreaterThanOrEqual(TEXT_CONTRAST);
  expect(contrast(rgb(tokens.bandMuted), rgb(tokens.band))).toBeGreaterThanOrEqual(TEXT_CONTRAST);
}

const COVERS: [string, CoverColours | null][] = [
  ['teal with coral', { ground: rgb('#1f4e5a'), accent: rgb('#e8735a') }],
  ['mustard', { ground: rgb('#d9a527'), accent: null }],
  ['lilac with plum', { ground: rgb('#b9a3c9'), accent: rgb('#5a2d5e') }],
  ['white with red', { ground: rgb('#ffffff'), accent: rgb('#d0202a') }],
  ['black, no accent', { ground: rgb('#000000'), accent: null }],
  ['mid grey', { ground: rgb('#777777'), accent: null }],
  ['bright yellow', { ground: rgb('#ffee00'), accent: rgb('#ffee00') }],
  ['no cover', null],
];

describe('deriveBookTheme', () => {
  it.each(COVERS)('keeps every text colour readable in light and dark (%s)', (_, colours) => {
    const theme = deriveBookTheme(colours);
    expectReadable(theme.light);
    expectReadable(theme.dark);
  });

  it('tints the page with the ground’s hue and uses the cover colour for the band', () => {
    const theme = deriveBookTheme({ ground: rgb('#1f4e5a'), accent: rgb('#e8735a') });
    expect(theme.light.band).toBe('#1f4e5a');
    expect(Math.round(rgbToHsl(rgb(theme.light.bg)).h)).toBe(
      Math.round(rgbToHsl(rgb('#1f4e5a')).h),
    );
    expect(Math.round(rgbToHsl(rgb(theme.light.accent)).h / 10)).toBe(1); // coral
    expect(rgbToHsl(rgb(theme.light.bg)).l).toBeGreaterThan(0.9);
    expect(rgbToHsl(rgb(theme.dark.bg)).l).toBeLessThan(0.1);
    expect(rgbToHsl(rgb(theme.dark.band)).l).toBeLessThanOrEqual(0.27);
    expect(theme.light.glow).toBe('rgb(31 78 90 / 55%)');
  });

  it('falls back to the app’s green for a colourless or missing cover', () => {
    const green = Math.round(rgbToHsl(FALLBACK_COLOUR).h);
    for (const colours of [null, { ground: rgb('#777777'), accent: null }]) {
      const theme = deriveBookTheme(colours);
      expect(Math.abs(Math.round(rgbToHsl(rgb(theme.light.accent)).h) - green)).toBeLessThan(3);
    }
    // A grey cover keeps a near-neutral page.
    const grey = deriveBookTheme({ ground: rgb('#777777'), accent: null });
    expect(rgbToHsl(rgb(grey.light.bg)).s).toBeLessThan(0.1);
  });

  it('uses a vivid ground as the accent when there is no other', () => {
    const theme = deriveBookTheme({ ground: rgb('#d9a527'), accent: null });
    // Darkening to reach the contrast target rounds the hue by a degree or so.
    expect(Math.abs(rgbToHsl(rgb(theme.light.accent)).h - rgbToHsl(rgb('#d9a527')).h)).toBeLessThan(
      3,
    );
  });
});

describe('deriveBookTheme on real-world covers', () => {
  it('deepens a pale ground so the band still shows against the page', () => {
    const theme = deriveBookTheme({ ground: rgb('#f0f2f5'), accent: rgb('#8c93b8') });
    expect(contrast(rgb(theme.light.band), rgb(theme.light.bg))).toBeGreaterThan(3);
    expect(rgbToHsl(rgb(theme.light.band)).l).toBeCloseTo(0.3, 1);
    expectReadable(theme.light);
    // A strong ground stays as it is.
    expect(deriveBookTheme({ ground: rgb('#1f4e5a'), accent: null }).light.band).toBe('#1f4e5a');
  });

  it('takes a muted colour as the accent rather than the app’s green', () => {
    const colours = extractCoverColours(pixels(['#f0f2f5', 800], ['#8c93b8', 200]));
    expect(colours?.accent).toEqual(rgb('#8c93b8'));
    // A faintly coloured ground lends its hue when nothing else is coloured.
    const theme = deriveBookTheme({ ground: rgb('#c9b8a6'), accent: null });
    expect(Math.abs(rgbToHsl(rgb(theme.light.accent)).h - rgbToHsl(rgb('#c9b8a6')).h)).toBeLessThan(
      3,
    );
  });

  it('glows in the ground’s colour, or the accent’s when the ground is greyish', () => {
    const black = deriveBookTheme({ ground: rgb('#050505'), accent: rgb('#c0602f') });
    expect(black.light.glow).toBe('rgb(192 96 47 / 55%)');
    const teal = deriveBookTheme({ ground: rgb('#1f4e5a'), accent: rgb('#8c93b8') });
    expect(teal.light.glow).toBe('rgb(31 78 90 / 55%)');
  });
});

describe('themeProperties', () => {
  it('names a light and a dark custom property per token', () => {
    const properties = themeProperties(deriveBookTheme(null));
    expect(Object.keys(properties)).toHaveLength(30);
    expect(properties['--book-light-surface-2']).toMatch(/^#[0-9a-f]{6}$/);
    expect(properties['--book-dark-accent-strong']).toMatch(/^#[0-9a-f]{6}$/);
    expect(properties['--book-light-glow']).toMatch(/^rgb\(/);
  });
});
