import { z } from 'zod'
import type { ArtifactCapabilities } from '@ramu/shared/artifacts'
import type { InteractiveInput } from './store'

const name = z.string().regex(/^[a-z][a-zA-Z0-9_-]{0,39}$/, 'Use a short name that starts with a lowercase letter.')
const field = z.enum([
  'string',
  'number',
  'boolean',
  'date',
  'file',
  'json',
  'string?',
  'number?',
  'boolean?',
  'date?',
  'file?',
  'json?',
])
const json: z.ZodType<unknown> = z.unknown()

export const pageCapabilitiesSchema = z
  .object({
    records: z
      .record(
        name,
        z.object({
          fields: z.record(name, field).refine((fields) => Object.keys(fields).length <= 40, 'At most 40 fields'),
          migrate: z.record(name, z.object({ from: name.optional(), default: json.optional() })).optional(),
        }),
      )
      .refine((records) => Object.keys(records).length <= 12, 'At most 12 collections')
      .optional(),
    ai: z
      .object({
        purpose: z.string().trim().min(3).max(200),
        quality: z.enum(['fast', 'smart']).optional(),
        daily: z.number().int().min(1).max(500).optional(),
        web: z.boolean().optional(),
        mcp: z.array(z.string().max(80)).max(8).optional(),
      })
      .optional(),
    camera: z.object({ purpose: z.string().trim().min(3).max(200) }).optional(),
    notify: z
      .object({ purpose: z.string().trim().min(3).max(200), daily: z.number().int().min(1).max(5).optional() })
      .optional(),
    runs: z
      .record(name, z.object({ label: z.string().trim().min(1).max(60), prompt: z.string().trim().min(3).max(2000) }))
      .refine((runs) => Object.keys(runs).length <= 8, 'At most 8 runs')
      .optional(),
    folder: z
      .object({
        path: z
          .string()
          .min(1)
          .max(200)
          .refine(
            // Both separators and drive letters, so a Windows path cannot name a folder outside the project either.
            (path) => !/^([/\\]|[a-z]:)/i.test(path) && !path.split(/[/\\]/).includes('..'),
            'Use a folder inside the repository',
          ),
      })
      .optional(),
    ramu: z
      .object({
        purpose: z.string().trim().min(3).max(200),
        sources: z
          .array(z.enum(['activity', 'threads', 'pullRequests']))
          .min(1)
          .max(3),
      })
      .optional(),
    /** Ignored. Older artifacts declared plugin data sources here; their pages keep every other capability. */
    services: z.unknown().optional(),
    mail: z
      .object({ purpose: z.string().trim().min(3).max(200) })
      .strict()
      .optional(),
    calendar: z
      .object({ purpose: z.string().trim().min(3).max(200) })
      .strict()
      .optional(),
    summary: z
      .object({ stats: z.array(z.string().trim().min(1).max(60)).min(1).max(4) })
      .strict()
      .optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.runs && !value.ai)
      ctx.addIssue({ code: 'custom', message: 'Runs use a model; declare ai with its purpose' })
  })
  .transform(({ services: _services, ...capabilities }) => capabilities)

/** What an artifact once ran by itself; a routine does it now. */
const TIMED = ['schedules', 'triggers', 'webhook', 'widget']

const decode = (text: string) =>
  text
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')

/**
 * What a document declares it uses: ramu.json in a project, or a ramu-capabilities meta tag in a single file. A
 * declaration that does not validate fails preview, so a broken capability never reaches publication.
 */
export function pageCapabilitiesOf(input: Pick<InteractiveInput, 'html' | 'files'>): ArtifactCapabilities {
  let raw: string | undefined
  const manifest = input.files?.find((file) => file.path === 'ramu.json')
  if (manifest) raw = manifest.content
  else {
    const source = input.html ?? input.files?.find((file) => file.path.endsWith('.html'))?.content ?? ''
    const tag = /<meta\s+name=["']ramu-capabilities["']\s+content=(?:"([^"]*)"|'([^']*)')\s*\/?>/i.exec(source)
    if (tag) raw = decode(tag[1] ?? tag[2] ?? '')
  }
  if (!raw?.trim()) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('ramu capabilities are not valid JSON.')
  }
  const own = parsed && typeof parsed === 'object' ? Object.keys(parsed).filter((key) => TIMED.includes(key)) : []
  if (own.length)
    throw new Error(
      `ramu capabilities: an artifact has no ${own.join(' or ')} of its own. Make a routine that changes it on a schedule or trigger instead.`,
    )
  const result = pageCapabilitiesSchema.safeParse(parsed)
  if (!result.success)
    throw new Error(
      `ramu capabilities: ${result.error.issues
        .slice(0, 3)
        .map((issue) => `${issue.path.join('.') || 'declaration'}: ${issue.message}`)
        .join('; ')}`,
    )
  return result.data as ArtifactCapabilities
}
