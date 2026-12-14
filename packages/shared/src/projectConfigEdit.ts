import { z } from 'zod'
import { FULL_SUITE_LABEL, FULL_SUITE_PLACES } from './landing'
import { PROJECT_CONFIG_SCHEMA_URL } from './projectConfig'
import { FINISH_LINES, FINISH_LINE_LABEL, MAX_SHIP_ROUNDS, SHIP_OPTION_LABEL } from './ship'
import type { ProjectEditPreview, ProjectRepository, RepositoryRules } from './types/ship'

/**
 * The delivery settings a project's settings can write to `ramu.json` (the Project scope), by their path in the file.
 * The permission ones only take `false`: `ramu.json` can keep a step with a person, never grant it.
 */
export const PROJECT_SETTING_VALUES = {
  'deliver.mode': z.enum(['pr', 'merge', 'push']),
  'ship.finishLine': z.enum(FINISH_LINES),
  'deliver.fullSuite': z.enum(FULL_SUITE_PLACES),
  'deliver.autoFix': z.boolean(),
  'ship.maxCiFixes': z.number().int().min(0).max(MAX_SHIP_ROUNDS),
  'ship.maxReviewRounds': z.number().int().min(0).max(MAX_SHIP_ROUNDS),
  'ship.autoShip': z.literal(false),
  'ship.sendReplies': z.literal(false),
  'ship.autoMerge': z.literal(false),
  'ship.push': z.literal(false),
  'ship.autoDeploy': z.literal(false),
  'ship.archive': z.literal(false),
} as const
export type ProjectSettingKey = keyof typeof PROJECT_SETTING_VALUES
export const PROJECT_SETTING_KEYS = Object.keys(PROJECT_SETTING_VALUES) as ProjectSettingKey[]

/** One change to a repository's `ramu.json`: set a key, or remove it (null) so the personal value applies again. */
export const projectSettingEditSchema = z.discriminatedUnion(
  'key',
  PROJECT_SETTING_KEYS.map((key) =>
    z.object({ key: z.literal(key), value: PROJECT_SETTING_VALUES[key].nullable() }).strict(),
  ) as unknown as [z.ZodObject<{ key: z.ZodLiteral<ProjectSettingKey>; value: z.ZodType }>],
)
export interface ProjectSettingEdit {
  key: ProjectSettingKey
  value: string | number | boolean | null
}

/** The values of the Project scope's keys in a parsed `ramu.json`; keys it doesn't set are left out. */
export function projectSettingValues(config: unknown): Partial<Record<ProjectSettingKey, string | number | boolean>> {
  const values: Partial<Record<ProjectSettingKey, string | number | boolean>> = {}
  if (!config || typeof config !== 'object') return values
  for (const key of PROJECT_SETTING_KEYS) {
    const [section, name] = key.split('.') as [string, string]
    const value = ((config as Record<string, unknown>)[section] as Record<string, unknown> | undefined)?.[name]
    if (PROJECT_SETTING_VALUES[key].safeParse(value).success) values[key] = value as string | number | boolean
  }
  return values
}

/** A JSON value's end, from its first character; throws on text that isn't JSON. */
function valueEnd(text: string, at: number): number {
  const char = text[at]
  if (char === '"') {
    let i = at + 1
    while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1
    if (i >= text.length) throw new Error('Unterminated string')
    return i + 1
  }
  if (char === '{' || char === '[') {
    const close = char === '{' ? '}' : ']'
    let i = skipSpace(text, at + 1)
    if (text[i] === close) return i + 1
    for (;;) {
      if (char === '{') {
        i = skipSpace(text, valueEnd(text, i))
        if (text[i] !== ':') throw new Error('Expected a colon')
        i = skipSpace(text, i + 1)
      }
      i = skipSpace(text, valueEnd(text, i))
      if (text[i] === close) return i + 1
      if (text[i] !== ',') throw new Error('Expected a comma')
      i = skipSpace(text, i + 1)
    }
  }
  const match = /^(-?\d+(\.\d+)?([eE][+-]?\d+)?|true|false|null)/.exec(text.slice(at))
  if (!match) throw new Error('Unexpected character')
  return at + match[0].length
}

const skipSpace = (text: string, at: number): number => {
  let i = at
  while (i < text.length && /\s/.test(text[i]!)) i++
  return i
}

interface Member {
  key: string
  /** Where the key's string starts and its value ends. */
  start: number
  valueStart: number
  valueEnd: number
}

/** The members of the object starting at `open`, and where it closes. */
function members(text: string, open: number): { list: Member[]; close: number } {
  const list: Member[] = []
  let i = skipSpace(text, open + 1)
  if (text[i] === '}') return { list, close: i }
  for (;;) {
    const keyEnd = valueEnd(text, i)
    const key = JSON.parse(text.slice(i, keyEnd)) as string
    const valueStart = skipSpace(text, skipSpace(text, keyEnd) + 1)
    const end = valueEnd(text, valueStart)
    list.push({ key, start: i, valueStart, valueEnd: end })
    i = skipSpace(text, end)
    if (text[i] === '}') return { list, close: i }
    i = skipSpace(text, i + 1)
  }
}

/** The whitespace a line starts with, for the line holding `at`. */
const indentAt = (text: string, at: number): string =>
  /^[ \t]*/.exec(text.slice(text.lastIndexOf('\n', at - 1) + 1))![0]

/** One level of the file's indentation, as its first indented line uses; two spaces when it has none. */
const indentUnit = (text: string): string => /\n([ \t]+)\S/.exec(text)?.[1] ?? '  '

const eol = (text: string): string => (text.includes('\r\n') ? '\r\n' : '\n')

/** Adds `"key": value` (value already JSON) as the last member of the object at `open`. */
function addMember(text: string, open: number, key: string, json: string, unit: string): string {
  const { list, close } = members(text, open)
  const entry = `${JSON.stringify(key)}: ${json}`
  if (!list.length) {
    const outer = indentAt(text, open)
    const line = eol(text)
    return `${text.slice(0, open + 1)}${line}${outer}${unit}${entry}${line}${outer}${text.slice(close)}`
  }
  const last = list.at(-1)!
  return `${text.slice(0, last.valueEnd)},${eol(text)}${indentAt(text, last.start)}${entry}${text.slice(last.valueEnd)}`
}

/** Removes a member, with the comma that joined it to its neighbour, leaving the rest of the file as it was. */
function removeMember(text: string, list: Member[], index: number, close: number): string {
  const member = list[index]!
  if (list.length === 1) {
    // The object becomes empty: keep its braces on the opening line.
    const open = text.lastIndexOf('{', member.start)
    return `${text.slice(0, open + 1)}${text.slice(close)}`
  }
  if (index === list.length - 1) return `${text.slice(0, list[index - 1]!.valueEnd)}${text.slice(member.valueEnd)}`
  // From this member's line start up to the next member's line start.
  const from = text.lastIndexOf('\n', member.start - 1) + 1
  const next = list[index + 1]!
  const to = text.lastIndexOf('\n', next.start - 1) + 1
  return to > from
    ? `${text.slice(0, from)}${text.slice(to)}`
    : `${text.slice(0, member.start)}${text.slice(next.start)}`
}

/**
 * The file's text with one Project setting set or removed, leaving every other key, the formatting and `$schema` as
 * they were. A file that doesn't exist yet is created with `$schema`. A section left empty by a removal goes too.
 * Throws when the current text isn't a JSON object, so a file the team broke is never overwritten.
 */
export function editProjectConfig(current: string | null, edit: ProjectSettingEdit): string {
  const [section, name] = edit.key.split('.') as [string, string]
  if (current === null || !current.trim()) {
    if (edit.value === null) return current ?? ''
    return `${JSON.stringify({ $schema: PROJECT_CONFIG_SCHEMA_URL, [section]: { [name]: edit.value } }, null, 2)}\n`
  }
  const parsed: unknown = JSON.parse(current)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    throw new Error('The project configuration is not a JSON object.')
  const unit = indentUnit(current)
  const root = skipSpace(current, 0)
  const top = members(current, root)
  // A key written twice reads as its last value, so that is the one to change.
  const sectionAt = top.list.findLastIndex((member) => member.key === section)
  const json = JSON.stringify(edit.value)
  let next: string
  if (sectionAt < 0) {
    if (edit.value === null) return current
    const line = eol(current)
    next = addMember(
      current,
      root,
      section,
      `{${line}${unit}${unit}${JSON.stringify(name)}: ${json}${line}${unit}}`,
      unit,
    )
  } else {
    const holder = top.list[sectionAt]!
    if (current[holder.valueStart] !== '{')
      throw new Error('A section in the configuration file is not an object, so Ramu leaves it as it is.')
    const inner = members(current, holder.valueStart)
    const at = inner.list.findLastIndex((member) => member.key === name)
    if (edit.value === null) {
      if (at < 0) return current
      next =
        inner.list.length === 1
          ? removeMember(current, top.list, sectionAt, top.close)
          : removeMember(current, inner.list, at, inner.close)
    } else if (at >= 0) {
      const member = inner.list[at]!
      next = `${current.slice(0, member.valueStart)}${json}${current.slice(member.valueEnd)}`
    } else next = addMember(current, holder.valueStart, name, json, unit)
  }
  JSON.parse(next)
  return next
}

type Translate = (key: string, values?: Record<string, string | number>) => string
type SettingValue = ProjectSettingEdit['value']

const MODE_LABEL = { pr: 'Pull request', merge: 'Land on main here', push: 'Land on main and push' } as const
const ROUND_CHOICES = [0, 1, 2, 3, 5, 10, MAX_SHIP_ROUNDS]

/** Each Project setting's title and the values it takes, in the order the settings show them; English copy keys. */
function settingShape(
  key: ProjectSettingKey,
  current: SettingValue,
): { title: string; values: [SettingValue, string][] } {
  const rounds = (title: string) => ({
    title,
    values: [...new Set([...ROUND_CHOICES, ...(typeof current === 'number' ? [current] : [])])]
      .sort((a, b) => a - b)
      .map((value): [SettingValue, string] => [value, String(value)]),
  })
  const off = (title: string) => ({ title, values: [[false, 'Off for everyone']] as [SettingValue, string][] })
  switch (key) {
    case 'deliver.mode':
      return {
        title: 'Delivery mode',
        values: (['pr', 'merge', 'push'] as const).map((value) => [value, MODE_LABEL[value]]),
      }
    case 'ship.finishLine':
      return { title: 'Finish line', values: FINISH_LINES.map((value) => [value, FINISH_LINE_LABEL[value]]) }
    case 'deliver.fullSuite':
      return {
        title: 'Full suite before main',
        values: FULL_SUITE_PLACES.map((value) => [value, FULL_SUITE_LABEL[value].title]),
      }
    case 'deliver.autoFix':
      return {
        title: 'Fix a failed delivery automatically',
        values: [
          [true, 'On'],
          [false, 'Off'],
        ],
      }
    case 'ship.maxCiFixes':
      return rounds('Check fixes before asking')
    case 'ship.maxReviewRounds':
      return rounds('Review rounds before asking')
    default:
      return off(SHIP_OPTION_LABEL[key.slice('ship.'.length) as keyof typeof SHIP_OPTION_LABEL].title)
  }
}

/** One setting of a repository's `ramu.json` as the Project scope shows it, the same on every device. */
export interface ProjectSettingRow {
  key: ProjectSettingKey
  title: string
  /** The value in the checkout's file, as a choice's id; empty when the file doesn't set it. */
  value: string
  choices: { id: string; value: SettingValue; label: string }[]
  /** The file sets it, so it can be removed. */
  set: boolean
  /** The checkout and the default branch differ: what still applies, and when this change does. */
  pending: string | null
}

export function projectSettingRows(repository: ProjectRepository, t: Translate): ProjectSettingRow[] {
  const branch = repository.defaultBranch ?? t('the default branch')
  return PROJECT_SETTING_KEYS.map((key) => {
    const current = repository.values[key] ?? null
    const shape = settingShape(key, current)
    const choices = shape.values.map(([value, label]) => ({
      id: String(value),
      value,
      label: typeof value === 'number' ? label : t(label),
    }))
    return {
      key,
      title: t(shape.title),
      value: current === null ? '' : String(current),
      choices,
      set: current !== null,
      pending:
        repository.values[key] === repository.committed[key]
          ? null
          : repository.edited
            ? t('Not committed yet. It applies once {0} has it.', { 0: branch })
            : t('Not on {0} yet. It applies once it is there.', { 0: branch }),
    }
  })
}

/** What `ramu.json` sets for delivery that is changed in the file itself, shown read-only. */
export function projectRuleRows(rules: RepositoryRules, t: Translate): { key: string; title: string; value: string }[] {
  return [
    {
      key: 'checks',
      title: t('Checks before landing'),
      value: rules.checks.length
        ? `${rules.checks.join(', ')}${rules.checksFrom === 'stack' ? ` (${t('from the stack’s commands')})` : ''}`
        : rules.checksSkipped
          ? t('None, as you chose on this computer')
          : t('None'),
    },
    {
      key: 'stages',
      title: t('Deploy after landing'),
      value: rules.stages.length
        ? rules.stages
            .map((stage) => `${stage.target} ${stage.env}${stage.approve ? ` (${t('asks first')})` : ''}`)
            .join(', ')
        : t('None'),
    },
  ]
}

/** What the confirm dialog says before `ramu.json` is written, the same on every device. */
export function projectEditNotes(preview: ProjectEditPreview, t: Translate): string[] {
  const branch = preview.defaultBranch ?? t('the default branch')
  return [
    t('This changes {0} in {1}, a file shared with your team.', { 0: preview.file, 1: preview.repo }),
    ...(preview.edited ? [t('The file already has changes that are not committed. They stay.')] : []),
    t('Ramu does not commit or push it. The change applies once {0} has it.', { 0: branch }),
  ]
}
