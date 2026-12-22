/**
 * HAND-KEPT COPY of acheva-nestjs/src/partners/utils/brand-colours.ts, so
 * the Branding page can preview and judge colours as they are picked. The
 * API judges again on save and its answer is the one that counts: change
 * one, change both.
 */
/**
 * A partner's two brand colours (white-label §3). Pure.
 *
 * A colour is exactly `#RRGGBB`. Nothing else is accepted, because these
 * values are written into every app's CSS: a looser rule would let a
 * "colour" carry `red; background: url(…)` into a stylesheet.
 */

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Acheva's own brand, the default partner's and every app's fallback. */
export const ACHEVA_PRIMARY = '#2793FF';
export const ACHEVA_SECONDARY = '#77BBFF';

const WHITE = '#FFFFFF';
/** The text colour the apps use on light backgrounds. */
export const INK = '#111827';

/** Below this, white text on the primary (or the primary on white) is refused. */
export const CONTRAST_FLOOR = 3;
/** WCAG AA for ordinary text: below it the partner is warned, not refused. */
export const CONTRAST_AA = 4.5;

/** `#2793ff` → `#2793FF`; anything that is not a six-digit hex colour → null. */
export function normaliseHex(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return HEX.test(trimmed) ? trimmed.toUpperCase() : null;
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = normaliseHex(hex);
  if (!clean) throw new Error(`Not a colour: ${String(hex).slice(0, 20)}`);
  return [1, 3, 5].map((at) => parseInt(clean.slice(at, at + 2), 16)) as [number, number, number];
}

/** "39, 147, 255": what `rgba(var(--brand-primary-rgb), 0.08)` reads. */
export const rgbTriplet = (hex: string): string => hexToRgb(hex).join(', ');

const channel = (value: number): number => {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** WCAG relative luminance, 0 (black) to 1 (white). */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map(channel);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [light, dark] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/**
 * The text colour for this background: white wherever white passes the
 * floor (button labels are white, as on Acheva's own blue), the apps' ink
 * otherwise.
 */
export const textOn = (hex: string): string => (contrastRatio(hex, WHITE) >= CONTRAST_FLOOR ? WHITE : INK);

const toHex = (rgb: number[]): string =>
  `#${rgb.map((value) => Math.round(Math.min(255, Math.max(0, value))).toString(16).padStart(2, '0')).join('')}`.toUpperCase();

/**
 * The same colour, darkened towards black only as far as it takes to reach
 * `target` against white. Offered when a primary is refused.
 */
export function darkenTo(hex: string, target = CONTRAST_AA): string {
  const rgb = hexToRgb(hex);
  for (let step = 0; step <= 100; step += 2) {
    const candidate = toHex(rgb.map((value) => value * (1 - step / 100)));
    if (contrastRatio(candidate, WHITE) >= target) return candidate;
  }
  return '#000000';
}

export interface IColourVerdict {
  readonly level: 'ERROR' | 'WARNING';
  readonly field: 'primary' | 'secondary';
  readonly message: string;
  /** A colour close to the one given that would pass. */
  readonly suggestion?: string;
}

const ratio = (value: number): string => `${(Math.floor(value * 10) / 10).toFixed(1)} : 1`;

/**
 * What is wrong with a pair of brand colours, worst first.
 *
 * The primary carries white button labels and is used as link text on
 * white, so its contrast against white decides: under 3 : 1 it is refused,
 * under 4.5 : 1 (WCAG AA) the partner is warned. Acheva's own #2793FF is
 * 3.1 : 1, which is why the floor is not 4.5. The secondary is a tint
 * behind dark text; any colour has one readable text colour, so it is only
 * checked for being a colour.
 */
export function colourVerdicts(primary: unknown, secondary: unknown): IColourVerdict[] {
  const verdicts: IColourVerdict[] = [];
  const p = normaliseHex(primary);
  const s = normaliseHex(secondary);
  if (!p) {
    verdicts.push({ level: 'ERROR', field: 'primary', message: 'The main colour must be a colour like #2793FF.' });
  }
  if (!s) {
    verdicts.push({ level: 'ERROR', field: 'secondary', message: 'The second colour must be a colour like #77BBFF.' });
  }
  if (p) {
    const against = contrastRatio(p, WHITE);
    if (against < CONTRAST_FLOOR) {
      verdicts.push({
        level: 'ERROR',
        field: 'primary',
        message: `${p} is too light: white text on it reads at ${ratio(against)}, and it needs at least 3 : 1. Try ${darkenTo(p, CONTRAST_FLOOR)} or darker.`,
        suggestion: darkenTo(p, CONTRAST_FLOOR),
      });
    } else if (against < CONTRAST_AA) {
      verdicts.push({
        level: 'WARNING',
        field: 'primary',
        message: `White text on ${p} reads at ${ratio(against)}. Small text is easiest to read at 4.5 : 1, for example ${darkenTo(p)}.`,
        suggestion: darkenTo(p),
      });
    }
  }
  if (p && s && contrastRatio(p, s) < 1.1) {
    verdicts.push({
      level: 'WARNING',
      field: 'secondary',
      message: 'The two colours are almost the same, so highlights will not stand out.',
    });
  }
  return verdicts;
}

/** The CSS variables every app sets from a brand. */
export function brandVariables(primary: string, secondary: string): Record<string, string> {
  return {
    '--brand-primary': normaliseHex(primary) ?? ACHEVA_PRIMARY,
    '--brand-primary-rgb': rgbTriplet(normaliseHex(primary) ?? ACHEVA_PRIMARY),
    '--brand-on-primary': textOn(normaliseHex(primary) ?? ACHEVA_PRIMARY),
    '--brand-secondary': normaliseHex(secondary) ?? ACHEVA_SECONDARY,
    '--brand-secondary-rgb': rgbTriplet(normaliseHex(secondary) ?? ACHEVA_SECONDARY),
    '--brand-on-secondary': textOn(normaliseHex(secondary) ?? ACHEVA_SECONDARY),
  };
}
