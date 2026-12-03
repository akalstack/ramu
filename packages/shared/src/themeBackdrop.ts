/**
 * A theme's background: a picture, or on the desktop what lies behind the window, under partly see-through panels.
 * Desktop and phone each have their own, because a wide window and a tall phone need different pictures and framing.
 * Panels only become as see-through as their text allows: every check runs against the darkest and lightest color the
 * background can show, so a busy picture can never make the app unreadable.
 */

import { contrastRatio, luminance, mixColors } from './color'
import type { RamuTheme, ThemeIssue, ThemeRole, ThemeVariant } from './theme'

export const BACKDROP_FORMS = ['desktop', 'phone'] as const
export type BackdropForm = (typeof BACKDROP_FORMS)[number]

export const BACKDROP_PANELS = ['sidebar', 'canvas', 'code'] as const
export type BackdropPanel = (typeof BACKDROP_PANELS)[number]

export interface ThemeBackdrop {
  /** `window` lets the desktop behind the window show through, blurred by the system; only a desktop can do it. */
  source: 'image' | 'window'
  /** SHA-256 of the stored picture's bytes, for `image`. */
  image?: string
  /**
   * The picture's darkest and lightest colors, sampled where it was chosen. A device that cannot read pixels still
   * checks readability against them; a device that can samples again and replaces them.
   */
  tones?: [string, string]
  fit: 'cover' | 'contain' | 'tile'
  /** The point of the picture kept in view when it is cropped, each 0..1 from the top left. */
  focus: [number, number]
  /** Blur radius in CSS pixels. */
  blur: number
  /** How far the picture is tinted toward the theme's window color, 0..MAX_DIM. */
  dim: number
  /** How opaque each panel is drawn over the background, MIN_PANEL..1. */
  panels: Record<BackdropPanel, number>
}

export type ThemeBackgrounds = Partial<Record<BackdropForm, ThemeBackdrop>>

export const MAX_BLUR = 40
export const MAX_DIM = 0.9
export const MIN_PANEL = 0.2

export const DEFAULT_BACKDROP: ThemeBackdrop = {
  source: 'image',
  fit: 'cover',
  focus: [0.5, 0.5],
  blur: 12,
  dim: 0.2,
  panels: { sidebar: 0.35, canvas: 0.55, code: 0.6 },
}

const HEX = /^#[0-9a-f]{6}$/
export const BACKDROP_IMAGE_ID = /^[0-9a-f]{64}$/

const clamp = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback
const round = (value: number) => Math.round(value * 1000) / 1000

/** Reads one untrusted background, clamping numbers into range; null when it cannot be shown at all. */
export function parseBackdrop(value: unknown, form: BackdropForm): ThemeBackdrop | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const source = raw.source === 'window' && form === 'desktop' ? 'window' : raw.source === 'image' ? 'image' : null
  if (!source) return null
  const image = typeof raw.image === 'string' && BACKDROP_IMAGE_ID.test(raw.image) ? raw.image : undefined
  if (source === 'image' && !image) return null
  const tones = Array.isArray(raw.tones) ? raw.tones.map((tone) => String(tone).toLowerCase()) : []
  const focus = Array.isArray(raw.focus) ? raw.focus : []
  const panels = (raw.panels && typeof raw.panels === 'object' ? raw.panels : {}) as Record<string, unknown>
  return {
    source,
    ...(source === 'image' && { image }),
    ...(source === 'image' &&
      tones.length === 2 &&
      tones.every((tone) => HEX.test(tone)) && { tones: tones as [string, string] }),
    fit: raw.fit === 'contain' || raw.fit === 'tile' ? raw.fit : 'cover',
    focus: [round(clamp(focus[0], 0, 1, 0.5)), round(clamp(focus[1], 0, 1, 0.5))],
    blur: Math.round(clamp(raw.blur, 0, MAX_BLUR, DEFAULT_BACKDROP.blur)),
    dim: round(clamp(raw.dim, 0, MAX_DIM, DEFAULT_BACKDROP.dim)),
    panels: Object.fromEntries(
      BACKDROP_PANELS.map((panel) => [
        panel,
        round(clamp(panels[panel], MIN_PANEL, 1, DEFAULT_BACKDROP.panels[panel])),
      ]),
    ) as Record<BackdropPanel, number>,
  }
}

export function parseBackgrounds(value: unknown): ThemeBackgrounds | undefined {
  if (!value || typeof value !== 'object') return undefined
  const found: ThemeBackgrounds = {}
  for (const form of BACKDROP_FORMS) {
    const backdrop = parseBackdrop((value as Record<string, unknown>)[form], form)
    if (backdrop) found[form] = backdrop
  }
  return Object.keys(found).length ? found : undefined
}

/** Fixed key order, so equal backgrounds serialize and hash identically. */
export function canonicalBackgrounds(backgrounds: ThemeBackgrounds) {
  return Object.fromEntries(
    BACKDROP_FORMS.flatMap((form) => {
      const b = backgrounds[form]
      if (!b) return []
      return [
        [
          form,
          {
            source: b.source,
            ...(b.image && { image: b.image }),
            ...(b.tones && { tones: b.tones }),
            fit: b.fit,
            focus: b.focus,
            blur: b.blur,
            dim: b.dim,
            panels: Object.fromEntries(BACKDROP_PANELS.map((panel) => [panel, b.panels[panel]])),
          },
        ],
      ]
    }),
  )
}

/** The pictures a theme's backgrounds use. */
export const backdropImages = (backgrounds: ThemeBackgrounds | undefined): string[] => [
  ...new Set(BACKDROP_FORMS.flatMap((form) => backgrounds?.[form]?.image ?? [])),
]

/**
 * The darkest and lightest colors the background can show. The system material behind a see-through window follows
 * the appearance and is strongly tinted toward it, so it spans half the range; a picture without sampled tones is
 * assumed to span all of it.
 */
export function backdropTones(variant: ThemeVariant, backdrop: ThemeBackdrop): [string, string] {
  if (backdrop.source === 'window') return variant.overlay === 'white' ? ['#000000', '#808080'] : ['#808080', '#ffffff']
  return backdrop.tones ?? ['#000000', '#ffffff']
}

const PANEL_SURFACE: Record<BackdropPanel, ThemeRole> = { sidebar: 'window', canvas: 'canvas', code: 'codeBackground' }

/** What must stay readable on each panel: the same thresholds as the solid theme's checks for that surface. */
const PANEL_CHECKS: Record<BackdropPanel, { role: ThemeRole; min: number }[]> = {
  sidebar: [
    { role: 'text', min: 4.5 },
    { role: 'muted', min: 3 },
  ],
  canvas: [
    { role: 'text', min: 7 },
    { role: 'textBody', min: 4.5 },
    { role: 'soft', min: 4.5 },
    { role: 'muted', min: 4.5 },
    { role: 'accent', min: 4.5 },
    { role: 'placeholder', min: 3 },
    { role: 'ok', min: 3 },
    { role: 'warn', min: 3 },
    { role: 'bad', min: 3 },
  ],
  code: [{ role: 'textBody', min: 4.5 }],
}

/**
 * The color a panel ends up as over one background tone. Panels stack as the app draws them: the picture tinted
 * toward the window color, the window (sidebar) layer over the whole of it, the work area over that, and code inside
 * the work area.
 */
export function panelOver(variant: ThemeVariant, backdrop: ThemeBackdrop, panel: BackdropPanel, tone: string): string {
  let color = mixColors(tone, variant.colors.window, backdrop.dim)
  for (const layer of BACKDROP_PANELS) {
    color = mixColors(color, variant.colors[PANEL_SURFACE[layer]], backdrop.panels[layer])
    if (layer === panel) break
  }
  return color
}

function panelIssues(variant: ThemeVariant, name: 'light' | 'dark', backdrop: ThemeBackdrop, panel: BackdropPanel) {
  const issues: ThemeIssue[] = []
  for (const tone of backdropTones(variant, backdrop)) {
    const surface = panelOver(variant, backdrop, panel, tone)
    for (const { role, min } of PANEL_CHECKS[panel]) {
      const ratio = contrastRatio(variant.colors[role], surface)
      if (ratio < min && !issues.some((issue) => issue.role === role))
        issues.push({
          variant: name,
          role,
          message: `${role} over the ${panel} background is ${ratio.toFixed(1)}:1; it needs ${min}:1.`,
        })
    }
  }
  return issues
}

/** Readability failures of a background in one appearance. */
export function checkBackdrop(variant: ThemeVariant, name: 'light' | 'dark', backdrop: ThemeBackdrop): ThemeIssue[] {
  return BACKDROP_PANELS.flatMap((panel) => panelIssues(variant, name, backdrop, panel))
}

/**
 * The same background with each panel made just opaque enough to pass in both appearances. Settings people choose are
 * kept where they already pass, so turning a slider only ever stops at the readable limit.
 */
export function readableBackdrop(backdrop: ThemeBackdrop, light: ThemeVariant, dark: ThemeVariant): ThemeBackdrop {
  const panels = { ...backdrop.panels }
  for (const panel of BACKDROP_PANELS) {
    const passes = (opacity: number) => {
      const trial = { ...backdrop, panels: { ...panels, [panel]: opacity } }
      return !panelIssues(light, 'light', trial, panel).length && !panelIssues(dark, 'dark', trial, panel).length
    }
    if (passes(panels[panel])) continue
    // Opacity only adds the panel's own color, so readability rises with it; find the lowest passing value.
    let [low, high] = [panels[panel], 1]
    for (let step = 0; step < 12; step++) {
      const middle = (low + high) / 2
      if (passes(middle)) high = middle
      else low = middle
    }
    panels[panel] = Math.ceil(high * 100) / 100
  }
  return { ...backdrop, panels }
}

/** A theme whose backgrounds were raised to the readable limit for its current colors, after a color change. */
export function withReadableBackgrounds(theme: RamuTheme): RamuTheme {
  if (!theme.backgrounds) return theme
  const backgrounds: ThemeBackgrounds = {}
  for (const form of BACKDROP_FORMS) {
    const backdrop = theme.backgrounds[form]
    if (backdrop) backgrounds[form] = readableBackdrop(backdrop, theme.light, theme.dark)
  }
  return { ...theme, backgrounds }
}

/**
 * The darkest and lightest of a picture's pixels, ignoring the extreme 2% at each end so a few specks do not decide it.
 * `pixels` is RGBA bytes, as a canvas returns them.
 */
export function sampleTones(pixels: Uint8ClampedArray | Uint8Array): [string, string] {
  const colors: { hex: string; light: number }[] = []
  for (let index = 0; index + 3 < pixels.length; index += 4) {
    if (pixels[index + 3]! < 16) continue
    const hex = `#${[pixels[index]!, pixels[index + 1]!, pixels[index + 2]!].map((v) => v.toString(16).padStart(2, '0')).join('')}`
    colors.push({ hex, light: luminance(hex) })
  }
  if (!colors.length) return ['#000000', '#ffffff']
  colors.sort((a, b) => a.light - b.light)
  const at = (fraction: number) => colors[Math.min(colors.length - 1, Math.floor(colors.length * fraction))]!.hex
  return [at(0.02), at(0.98)]
}

/** The CSS a panel's see-through color is drawn with. */
export const panelColor = (variant: ThemeVariant, panel: BackdropPanel, opacity: number) =>
  `color-mix(in srgb, ${variant.colors[PANEL_SURFACE[panel]]} ${Math.round(opacity * 100)}%, transparent)`

/**
 * The one layer a phone page paints over its background: the window and work-area panels a desktop stacks, folded into a
 * single color and opacity that gives the same result over any picture tone, so the desktop's readability checks hold.
 */
export function pageLayer(variant: ThemeVariant, backdrop: ThemeBackdrop): { color: string; opacity: number } {
  const { sidebar, canvas } = backdrop.panels
  const opacity = 1 - (1 - sidebar) * (1 - canvas)
  // Over a tone t the stack gives t(1 - opacity) + window·sidebar(1 - canvas) + canvas color·canvas; that remainder is
  // the folded color at this opacity.
  const color = mixColors(variant.colors.window, variant.colors.canvas, opacity ? canvas / opacity : 0)
  return { color, opacity: Math.ceil(opacity * 1000) / 1000 }
}
