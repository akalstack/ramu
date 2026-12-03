import { z } from 'zod'
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv'
import type { JsonSchemaType } from '@modelcontextprotocol/sdk/validation/types'

/**
 * The `returns` schema a helper's result must match: a small JSON Schema subset (an object of typed properties), so a
 * parent can rely on its shape without a schema language the helper's model would misread.
 */
export type ResultSchema = { type: 'object' } & Record<string, unknown>

/** Larger schemas are a prompt, not a shape; the bound also keeps the brief and the validator cheap. */
const MAX_SCHEMA_CHARS = 8000
const MAX_DEPTH = 4
/** Only this much of the helper's last message is searched for the result. */
const MAX_REPLY_CHARS = 200_000

const text = z.string().max(500)
const leaf = z
  .object({
    type: z.enum(['string', 'number', 'integer', 'boolean']),
    description: text.optional(),
    enum: z
      .array(z.union([z.string().max(200), z.number(), z.boolean()]))
      .min(1)
      .max(50)
      .optional(),
  })
  .strict()

type Property =
  | z.infer<typeof leaf>
  | { type: 'array'; items: Property; description?: string; maxItems?: number }
  | {
      type: 'object'
      properties: Record<string, Property>
      required?: string[]
      description?: string
      additionalProperties?: boolean
    }

const property: z.ZodType<Property> = z.lazy(() => z.union([leaf, array, object]))
const array = z
  .object({
    type: z.literal('array'),
    items: property,
    description: text.optional(),
    maxItems: z.number().int().positive().max(1000).optional(),
  })
  .strict()
const object = z
  .object({
    type: z.literal('object'),
    properties: z.record(z.string().min(1).max(80), property).refine((value) => Object.keys(value).length <= 40, {
      message: 'An object takes at most 40 properties.',
    }),
    required: z.array(z.string().min(1).max(80)).max(40).optional(),
    description: text.optional(),
    additionalProperties: z.boolean().optional(),
  })
  .strict()

function depth(value: unknown): number {
  if (!value || typeof value !== 'object') return 0
  return 1 + Math.max(0, ...Object.values(value).map(depth))
}

/** Checks a `returns` schema the agent sent and returns it, or throws a sentence saying what to change. */
export function parseResultSchema(value: unknown): ResultSchema {
  const size = JSON.stringify(value ?? null).length
  if (size > MAX_SCHEMA_CHARS)
    throw new Error(`returns is too large (${size} characters; at most ${MAX_SCHEMA_CHARS}).`)
  // Each level of properties adds two levels of JSON (properties, then the property itself).
  if (depth(value) > MAX_DEPTH * 2 + 1) throw new Error(`returns nests too deeply; keep it to ${MAX_DEPTH} levels.`)
  const parsed = object.safeParse(value)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    const where = issue?.path.length ? ` at ${issue.path.join('.')}` : ''
    throw new Error(
      `returns must be {"type":"object","properties":{…}} whose properties are string, number, integer, boolean, array (with items) or object: ${issue?.message ?? 'invalid'}${where}.`,
    )
  }
  return parsed.data as ResultSchema
}

/** What the helper is told so its last message carries the result. */
export function resultBrief(schema: ResultSchema): string {
  return `When you finish, end your final message with your report followed by a JSON object in a \`\`\`json fenced block that matches this JSON Schema: ${JSON.stringify(schema)}`
}

/** The follow-up a helper gets once when its result is missing or does not match. */
export function resultFixPrompt(error: string): string {
  return `Your result did not match the requested schema (${error}). Reply with only the corrected JSON object in a \`\`\`json fenced block.`
}

const NO_RESULT = 'no JSON object was found in the last message'
const FENCE = /```(?:json)?[ \t]*\n([\s\S]*?)\n?```/g

/** The candidate JSON texts in a reply, most likely first: the last fenced block, then the whole reply, then its outermost braces. */
function candidates(reply: string): { json: string; block: string }[] {
  const fenced = [...reply.matchAll(FENCE)].reverse().map((match) => ({ json: match[1]!, block: match[0] }))
  const start = reply.indexOf('{')
  const end = reply.lastIndexOf('}')
  const braces = reply.slice(start, end + 1)
  return [
    ...fenced,
    { json: reply, block: reply },
    ...(start >= 0 && end > start ? [{ json: braces, block: braces }] : []),
  ]
}

/**
 * Reads the structured result from a helper's last message and checks it against the schema. The report is the reply
 * without the block that carried the result.
 */
export function readResult(
  reply: string,
  schema: ResultSchema,
): { ok: true; result: Record<string, unknown>; report: string } | { ok: false; error: string; missing: boolean } {
  const validate = new AjvJsonSchemaValidator().getValidator(schema as JsonSchemaType)
  let firstError: string | undefined
  const text = reply.slice(-MAX_REPLY_CHARS)
  for (const candidate of candidates(text)) {
    let value: unknown
    try {
      value = JSON.parse(candidate.json)
    } catch {
      continue
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue
    const checked = validate(value)
    if (checked.valid)
      return {
        ok: true,
        result: value as Record<string, unknown>,
        report: text.replace(candidate.block, '').trim(),
      }
    firstError ??= checked.errorMessage
  }
  return firstError ? { ok: false, error: firstError, missing: false } : { ok: false, error: NO_RESULT, missing: true }
}
