import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { DEFAULT_THEME, THEME_ROLES, type RamuTheme, type ThemeAssetSources } from '@ramu/shared/theme'
import { NO_LOCKED_ROLES, ROLE_MEANING, readGeneratedTheme } from '@ramu/shared/themeGeneration'
import { BACKDROP_FORMS, DEFAULT_BACKDROP, parseBackgrounds } from '@ramu/shared/themeBackdrop'
import { parseStyle } from '@ramu/shared/themeStyle'
import { THEMEABLE_ICONS, THEME_ICON_MAX_BYTES, parseIcons } from '@ramu/shared/themeIcons'

const variant = (overlay: 'black' | 'white') =>
  z.object({
    overlay: z.literal(overlay),
    colors: z.record(z.string().max(40), z.string().max(16)),
  })

/** A picture this thread holds: an attachment id (an image the person sent or generate_image made) or a file path. */
const picture = z.string().min(1).max(1000)

const backdrop = z.object({
  picture: picture.optional(),
  seeThrough: z.boolean().optional(),
  fit: z.enum(['cover', 'contain', 'tile']).optional(),
  focus: z.tuple([z.number(), z.number()]).optional(),
  blur: z.number().optional(),
  dim: z.number().optional(),
  panels: z.object({ sidebar: z.number(), canvas: z.number(), code: z.number() }).partial().optional(),
})

const GUIDE = `Draft a theme for Ramu when the person asks for one in this conversation. It appears as a card the person previews and keeps themselves; you cannot apply it. Call again with changes as they refine it.
Colors: give a name and both appearances (light uses overlay "black", dark uses "white"). Every color is a lowercase #rrggbb value, and every role is required:
${THEME_ROLES.map((role) => `- ${role}: ${ROLE_MEANING[role]}`).join('\n')}
Readability is checked: text on canvas at least 7:1; body, secondary, muted text and accent on canvas at least 4.5:1; text on primary at least 4.5:1; placeholder, success, warning and error on canvas at least 3:1. Success, warning and error must stay recognisably green, amber and red and differ from each other. If the result lists failures, fix only those and call again.
Backgrounds (optional): desktop and phone each have their own, since a wide window and a tall phone need different framing. A background is a picture (an image attachment id this thread holds, such as one generate_image made or the person sent, or a PNG, JPEG, WebP or GIF file in this thread's folder) or, on desktop only, seeThrough to show the desktop behind the window. Make wallpapers with generate_image: wide (16:10) for desktop and tall (9:19.5) for phone. fit, focus (0..1 each), blur (px, up to 40), dim (0..0.9) and panels (how solid sidebar, canvas and code are, 0.2..1) are optional; panels are raised automatically to keep text readable.
Style (optional): font and codeFont (an installed font's family name, letters, digits, spaces and hyphens), iconWeight (thin, regular, bold), iconShape (classic, soft, sharp), iconTint (muted, accent), logoTint (text, accent).
Icons (optional): replace app icons by name with your own pictures, keyed by these names: ${THEMEABLE_ICONS.join(', ')}. Give each an svg (a complete <svg> document with viewBox="0 0 24 24", at most ${THEME_ICON_MAX_BYTES / 1024} KB) or a picture as above. mode "shape" (default) shows the icon in the surrounding text color, so draw on a transparent background and use currentColor for every stroke and fill in an svg; mode "color" shows it in its own colors. An svg must be self-contained: one that links to anything outside itself is not drawn. Keep a consistent style across the set and replace the most visible icons first (PanelLeft, Plus, Search, Settings, Archive, MessageSquare, Folder, GitBranch, Send, Paperclip, Mic, X, Check, ChevronDown, ChevronRight, Ellipsis, House, Inbox, GitPullRequest, SquarePen). The same icons show on desktop and phone.`

type Picture = { bytes: Buffer; attachment?: string; name: string }
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')

/**
 * Lets an agent offer a theme draft in a thread. The draft is validated like any other, then recorded as a card with
 * where its pictures are; this tool cannot apply or save a theme, so the person's appearance only changes through
 * their own Preview and Keep. Pictures are only ever drawn as images on the device, where they run no script.
 */
export function registerThemeTools(
  server: McpServer,
  propose: (theme: RamuTheme, assets: ThemeAssetSources) => void,
  /** Resolves a picture reference to its bytes, and to an attachment the device can fetch when it is one. */
  resolvePicture: (ref: string) => Promise<Picture>,
) {
  server.registerTool(
    'propose_theme',
    {
      description: GUIDE,
      inputSchema: {
        name: z.string().min(1).max(80),
        light: variant('black'),
        dark: variant('white'),
        backgrounds: z.object({ desktop: backdrop.optional(), phone: backdrop.optional() }).optional(),
        style: z
          .object({
            font: z.string().max(60),
            codeFont: z.string().max(60),
            iconWeight: z.enum(['thin', 'regular', 'bold']),
            iconShape: z.enum(['classic', 'soft', 'sharp']),
            iconTint: z.enum(['muted', 'accent']),
            logoTint: z.enum(['text', 'accent']),
          })
          .partial()
          .optional(),
        icons: z
          .record(
            z.string().max(60),
            z.object({
              svg: z.string().max(THEME_ICON_MAX_BYTES).optional(),
              picture: picture.optional(),
              mode: z.enum(['shape', 'color']).optional(),
            }),
          )
          .optional(),
      },
    },
    async ({ name, light, dark, backgrounds, style, icons }) => {
      const text = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }] })
      const fail = (value: unknown) => ({ ...text({ ok: false, ...(value as object) }), isError: true })
      const read = readGeneratedTheme(
        JSON.stringify({ name, light, dark }),
        DEFAULT_THEME,
        NO_LOCKED_ROLES,
        `ai-${randomUUID().slice(0, 8)}`,
      )
      if (!read.ok) return fail({ error: read.error })

      const assets: ThemeAssetSources = {}
      const problems: string[] = []
      const keepPicture = async (ref: string, label: string) => {
        try {
          const found = await resolvePicture(ref)
          const id = sha256(found.bytes)
          assets[id] = found.attachment
            ? { attachment: found.attachment }
            : { data: `data:${mime(found.name)};base64,${found.bytes.toString('base64')}` }
          return id
        } catch (error) {
          problems.push(`${label}: ${error instanceof Error ? error.message : String(error)}`)
          return undefined
        }
      }

      const rawBackgrounds: Record<string, unknown> = {}
      for (const form of BACKDROP_FORMS) {
        const wanted = backgrounds?.[form]
        if (!wanted) continue
        const { picture: ref, seeThrough, ...settings } = wanted
        const image = ref ? await keepPicture(ref, `backgrounds.${form}`) : undefined
        if (image) rawBackgrounds[form] = { ...DEFAULT_BACKDROP, ...settings, source: 'image', image }
        else if (seeThrough && form === 'desktop')
          rawBackgrounds[form] = { ...DEFAULT_BACKDROP, ...settings, source: 'window' }
      }

      const rawIcons: Record<string, unknown> = {}
      for (const [icon, wanted] of Object.entries(icons ?? {})) {
        if (!(THEMEABLE_ICONS as readonly string[]).includes(icon)) {
          problems.push(`icons.${icon}: not an icon name Ramu has`)
          continue
        }
        let image: string | undefined
        if (wanted.svg) {
          if (!/<svg[\s>]/.test(wanted.svg)) problems.push(`icons.${icon}: svg is not an <svg> document`)
          else {
            const bytes = Buffer.from(wanted.svg)
            image = sha256(bytes)
            assets[image] = { data: `data:image/svg+xml;base64,${bytes.toString('base64')}` }
          }
        } else if (wanted.picture) image = await keepPicture(wanted.picture, `icons.${icon}`)
        if (image) rawIcons[icon] = { image, mode: wanted.mode ?? 'shape' }
      }

      const theme: RamuTheme = { ...read.theme }
      const parsedBackgrounds = parseBackgrounds(rawBackgrounds)
      const parsedStyle = parseStyle(style)
      const parsedIcons = parseIcons(rawIcons)
      if (parsedBackgrounds) theme.backgrounds = parsedBackgrounds
      if (parsedStyle) theme.style = parsedStyle
      if (parsedIcons) theme.icons = parsedIcons
      if (read.issues.length)
        return fail({ failures: read.issues.map((issue) => `${issue.variant}.${issue.role}: ${issue.message}`) })
      if (problems.length) return fail({ failures: problems })
      propose(theme, assets)
      return text({
        ok: true,
        shown: 'The person can preview it from the card; it is not applied.',
        ...(parsedBackgrounds && { note: 'Panels over a background are made as solid as readability needs.' }),
      })
    },
  )
}

const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
}
const mime = (name: string) => MIME[name.slice(name.lastIndexOf('.')).toLowerCase()] ?? 'image/png'

/** Reads a picture file a thread may use, bounded so a theme card stays small. */
export function readPicture(path: string, name: string, attachment?: string): Picture {
  const bytes = readFileSync(path)
  if (!bytes.length || bytes.length > 6 * 1024 * 1024) throw new Error('A picture must be nonempty and at most 6 MB.')
  return { bytes, name, ...(attachment && { attachment }) }
}
