import { contrastRatio, mixColors } from './color'
import type { ThemeVariant } from './theme'
import { withAlpha, type ColorRoles } from './tokens'

/** `color` moved toward `toward` just far enough to reach `min` contrast on `surface`. */
export function readableOn(color: string, surface: string, min: number, toward: string): string {
  for (let step = 0; step <= 20; step++) {
    const candidate = mixColors(color, toward, step / 20)
    if (contrastRatio(candidate, surface) >= min) return candidate
  }
  return toward
}

/**
 * The quiet recessed surface cards, wells and inputs sit on. It is the theme's bubble while secondary text stays
 * readable on it; a strongly colored bubble only colors the person's messages, and the wells use a step from the page.
 */
export function sunkenSurface({ overlay, colors: c }: ThemeVariant): string {
  if (contrastRatio(c.muted, c.bubble) >= 4.5 && contrastRatio(c.placeholder, c.bubble) >= 3) return c.bubble
  return overlay === 'white' ? mixColors(c.canvas, '#000000', 0.3) : mixColors(c.canvas, c.subtle, 0.5)
}

/** Secondary and tertiary text recolored toward the main text until they read on the person's message bubble. */
export const bubbleText = ({ colors: c }: ThemeVariant) => ({
  text2: readableOn(c.muted, c.bubble, 4.5, c.text),
  text3: readableOn(c.placeholder, c.bubble, 3, c.text),
})

/**
 * Maps a theme appearance onto the roles. A theme keeps its stored roles, so every theme made before the redesign
 * draws with the same hierarchy: canvas is the surface, muted and placeholder are the second and third text, primary
 * is the accent and the theme's accent marks running work.
 */
export function colorRoles({ overlay, colors: c }: ThemeVariant): ColorRoles {
  const dark = overlay === 'white'
  const ink = dark ? '#ffffff' : '#111118'
  return {
    window: c.window,
    surface: c.canvas,
    raised: c.raised,
    sunken: sunkenSurface({ overlay, colors: c }),
    code: c.codeBackground,
    text: c.text,
    text2: c.muted,
    text3: c.placeholder,
    line: withAlpha(ink, dark ? 0.07 : 0.08),
    line2: withAlpha(ink, dark ? 0.12 : 0.13),
    hover: withAlpha(ink, dark ? 0.045 : 0.04),
    selected: withAlpha(ink, dark ? 0.075 : 0.06),
    accent: c.primary,
    onAccent: c.primaryInk,
    run: c.accent,
    need: c.warn,
    ok: c.ok,
    bad: c.bad,
    runWash: withAlpha(c.accent, dark ? 0.16 : 0.1),
    needWash: withAlpha(c.warn, dark ? 0.14 : 0.12),
    okWash: withAlpha(c.ok, dark ? 0.1 : 0.08),
    badWash: withAlpha(c.bad, dark ? 0.1 : 0.07),
  }
}
