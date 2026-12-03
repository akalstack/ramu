/** Color arithmetic on `#rrggbb` values, shared by the theme model and its background checks. */

function channel(value: number) {
  const c = value / 255
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

/** WCAG relative luminance of a `#rrggbb` color, from 0 (black) to 1 (white). */
export function luminance(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
}

/** WCAG contrast ratio between two `#rrggbb` colors, from 1 to 21. */
export function contrastRatio(a: string, b: string) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (high + 0.05) / (low + 0.05)
}

/** `#rrggbb` blended `amount` (0..1) of the way from `from` to `to`. */
export function mixColors(from: string, to: string, amount: number): string {
  const [a, b] = [parseInt(from.slice(1), 16), parseInt(to.slice(1), 16)]
  return `#${[16, 8, 0]
    .map((shift) => {
      const start = (a >> shift) & 255
      return Math.round(start + (((b >> shift) & 255) - start) * amount)
        .toString(16)
        .padStart(2, '0')
    })
    .join('')}`
}
