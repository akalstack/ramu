import { randomUUID } from 'node:crypto'
import { resolveWorkModel, upkeepChoice, withWorkModel } from '@ramu/shared/providers/workModel'
import { z } from 'zod'
import { DEFAULT_AGENT_SETTINGS, type ModelPreferences } from '@ramu/shared/types'
import { parseTheme, type ThemeIssue, type RamuTheme } from '@ramu/shared/theme'
import { NO_LOCKED_ROLES, readGeneratedTheme, themePrompt } from '@ramu/shared/themeGeneration'
import { NO_PROJECT } from '@ramu/shared/types'
import type { RegisterHandlers } from '../types'

/** The first message of a theme thread. The wish is the person's own words, passed as data. */
function themeThreadPrompt(wish: string, seed: RamuTheme | null, images: number) {
  return [
    'Design a Ramu theme with me. Use propose_theme to show each draft as a card I can preview on the whole app; I keep the one I like myself. Then refine it from my replies, calling propose_theme again with each change.',
    'Go beyond colors when it fits the wish: wallpapers made with generate_image for desktop (wide) and phone (tall), a see-through desktop window, fonts, icon style, logo tint, and your own icons for the most visible app icons, all in one consistent look. Keep text readable and icons recognisable.',
    images
      ? `${images === 1 ? 'The attached picture is' : 'The attached pictures are'} a reference for mood and palette, and can be used as a wallpaper.`
      : '',
    seed
      ? `Start from my current theme:\n<current-theme>\n${JSON.stringify({ name: seed.name, light: seed.light, dark: seed.dark, ...(seed.style && { style: seed.style }) })}\n</current-theme>`
      : '',
    `My wish, in my words:\n<wish>\n${JSON.stringify(wish)}\n</wish>`,
  ]
    .filter(Boolean)
    .join('\n\n')
}

/** One draft plus at most this many repair rounds; a draft that still fails is returned with its failures. */
const REPAIR_ROUNDS = 2

/** The directions `theme.candidates` asks for, so its drafts differ on purpose. */
const DIRECTIONS = [
  'Keep the wish faithful and balanced.',
  'Take the wish in a softer, lower-contrast-feeling direction (still readable).',
  'Take the wish in a bolder, more saturated direction.',
]

const roles = z.array(z.string().max(40)).max(40)
type LockedArg = { light: string[]; dark: string[] }

const brief = z.string().trim().min(1).max(2000)
const lockedRoles = z.object({ light: roles, dark: roles }).optional()
const references = z.array(z.string().min(1).max(100)).max(3).optional()
const GENERATE_ARGS = z.tuple([brief, z.unknown(), lockedRoles, z.string().max(2000).optional(), references])
const CANDIDATE_ARGS = z.tuple([brief, z.unknown(), lockedRoles, references])

/**
 * Theme drafts from the host's provider. This only makes candidate data: the device validates, previews and applies it,
 * and nothing here touches an installed theme or any file.
 */
export const registerThemeHandlers: RegisterHandlers = (ctx) => {
  const { workspace, agents, storedPreferences, attachmentStore } = ctx
  const model = () =>
    withWorkModel(
      DEFAULT_AGENT_SETTINGS,
      resolveWorkModel(upkeepChoice(storedPreferences().intelligence), {
        models: workspace.getAppState<ModelPreferences | null>('model-preferences', null),
      }),
    )

  const draft = async (
    brief: string,
    rawSeed: unknown,
    rawLocked?: LockedArg,
    feedback?: string,
    referenceIds: string[] = [],
  ) => {
    // Only images count: a reference is a picture to take a mood from, never a document to read instructions from.
    const images = attachmentStore.resolve(referenceIds).filter((file) => file.mimeType.startsWith('image/'))
    const seed = parseTheme(rawSeed)
    if (!seed.ok) throw new Error(seed.error)
    const locked = rawLocked ? (rawLocked as typeof NO_LOCKED_ROLES) : NO_LOCKED_ROLES
    const settings = model()
    const id = `ai-${randomUUID().slice(0, 8)}`
    let previous: RamuTheme | undefined
    let issues: ThemeIssue[] = []
    let last: { theme: RamuTheme; provider: string; model: string } | undefined
    for (let round = 0; round <= REPAIR_ROUNDS; round++) {
      const reply = await agents.analyze(
        themePrompt({ brief, seed: seed.theme, locked, feedback, previous, issues, images: images.length }),
        settings,
        40_000,
        { timeoutMs: 90_000, defer: false, purpose: 'theme', ...(images.length ? { attachments: images } : {}) },
      )
      const read = readGeneratedTheme(reply.message, seed.theme, locked, id)
      if (!read.ok) {
        if (round === REPAIR_ROUNDS) throw new Error(last ? 'The model stopped returning a usable theme.' : read.error)
        continue
      }
      last = { theme: read.theme, provider: reply.provider, model: reply.model }
      previous = read.theme
      issues = read.issues
      if (!issues.length) break
    }
    if (!last) throw new Error('The model did not return a theme.')
    return { ...last, issues }
  }

  return {
    /**
     * Starts a thread, in no project, where an agent designs a theme with the person: it replies with theme cards the
     * person previews and keeps themselves, and refining is the conversation. `seed` is the theme to start from.
     */
    'theme.startThread': {
      args: z.tuple([brief, z.unknown().optional(), references]),
      run: async (wish: string, rawSeed?: unknown, referenceIds: string[] = []) => {
        if (!ctx.agentThreads) throw new Error('Starting threads is unavailable on this host.')
        const settings = ctx.pageAi?.settingsFor('smart') ?? model()
        await agents.validateSettings(settings)
        const seed = rawSeed === undefined ? null : parseTheme(rawSeed)
        const images = attachmentStore.resolve(referenceIds).filter((file) => file.mimeType.startsWith('image/'))
        return ctx.agentThreads.startInProject(
          {
            projectId: NO_PROJECT,
            title: `Theme: ${wish.slice(0, 60)}`,
            prompt: themeThreadPrompt(wish, seed?.ok ? seed.theme : null, images.length),
          },
          settings,
          images.map((file) => file.id),
        )
      },
    },
    'theme.generate': {
      args: GENERATE_ARGS,
      run: (brief: string, rawSeed: unknown, rawLocked?: LockedArg, feedback?: string, referenceIds?: string[]) =>
        draft(brief, rawSeed, rawLocked, feedback, referenceIds),
    },
    /** Three differently-directed drafts at once, to choose between. Each costs a draft's usage. */
    'theme.candidates': {
      args: CANDIDATE_ARGS,
      run: (brief: string, rawSeed: unknown, rawLocked?: LockedArg, referenceIds?: string[]) =>
        Promise.allSettled(
          DIRECTIONS.map((direction) => draft(brief, rawSeed, rawLocked, direction, referenceIds)),
        ).then((results) => results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []))),
    },
  }
}
