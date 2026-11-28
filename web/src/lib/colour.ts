/**
 * Small colour maths for the cover-tinted book page (ADR 0013): sRGB ↔ HSL,
 * hex formatting and the WCAG 2 contrast ratio. Channels are 0–255; hue is
 * 0–360 and saturation/lightness 0–1.
 */

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface Hsl {
  h: number;
  s: number;
  l: number;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

export function rgbToHsl({ r, g, b }: Rgb): Hsl {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === rn) h = ((gn - bn) / d) % 6;
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { h, s: clamp01(s), l };
}

export function hslToRgb({ h, s, l }: Hsl): Rgb {
  const sat = clamp01(s);
  const light = clamp01(l);
  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const [r1, g1, b1] =
    hp < 1
      ? [c, x, 0]
      : hp < 2
        ? [x, c, 0]
        : hp < 3
          ? [0, c, x]
          : hp < 4
            ? [0, x, c]
            : hp < 5
              ? [x, 0, c]
              : [c, 0, x];
  const m = light - c / 2;
  return {
    r: Math.round((r1 + m) * 255),
    g: Math.round((g1 + m) * 255),
    b: Math.round((b1 + m) * 255),
  };
}

export function toHex({ r, g, b }: Rgb): string {
  return `#${[r, g, b].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}

/** `rgb(r g b / a%)` for translucent colours. */
export function toRgba({ r, g, b }: Rgb, alpha: number): string {
  return `rgb(${String(r)} ${String(g)} ${String(b)} / ${String(Math.round(alpha * 100))}%)`;
}

/** WCAG 2 relative luminance. */
export function luminance({ r, g, b }: Rgb): number {
  const linear = (channel: number) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** WCAG 2 contrast ratio between two colours, 1–21. */
export function contrast(a: Rgb, b: Rgb): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Chroma (max − min channel) on a 0–1 scale: how far from grey a colour is. */
export function chroma({ r, g, b }: Rgb): number {
  return (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
}

/**
 * Moves `colour`'s lightness one percent at a time in `direction` until it
 * reaches `target` contrast against every one of `against`, returning the
 * first such colour (or the end of the range, black or white, if none does).
 */
export function fitContrast(
  colour: Hsl,
  against: readonly Rgb[],
  target: number,
  direction: 'lighter' | 'darker',
): Rgb {
  const step = direction === 'lighter' ? 0.01 : -0.01;
  let l = colour.l;
  for (;;) {
    const rgb = hslToRgb({ ...colour, l });
    if (against.every((bg) => contrast(rgb, bg) >= target)) return rgb;
    if (l <= 0 || l >= 1) return hslToRgb({ ...colour, l: clamp01(l) });
    l = clamp01(l + step);
  }
}
