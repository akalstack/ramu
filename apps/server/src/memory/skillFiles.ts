import { createHash, randomUUID } from 'node:crypto'
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { parse, stringify } from 'yaml'
import type { AgentEvent, AgentModel, ManagedSkill, ReasoningEffort, SkillHelper } from '@ramu/shared/types'
import { findModelByHandle, modelHandle, modelHandles } from '@ramu/shared/chat/modelChoice'
import { containsSecret } from '@ramu/shared/secrets'
import {
  isScriptFile,
  isSkillScript,
  SKILL_FILE_BYTES,
  SKILL_FILE_COUNT,
  SKILL_FILES_BYTES,
  skillFileText,
  type SkillFiles,
  type SkillTextFile,
} from '@ramu/shared/skillBundle'

/** Provider skill names are bounded to 64 characters; retain identity when the Ramu prefix needs room. */
export function skillExportName(name: string): string {
  const full = `ramu-${name}`
  return full.length <= 64
    ? full
    : `ramu-${name.slice(0, 50).replace(/-+$/, '')}-${createHash('sha256').update(name).digest('hex').slice(0, 8)}`
}

/** Kept by Ramu's learning: neither installed from a source nor written by the person. */
export const learnedSkill = (skill: ManagedSkill) =>
  !skill.installation && !(skill.changedBy === 'user' && !skill.sourceSessionId)

/**
 * The skills `events` show an agent loading or reading: a provider's skill tool or a file read naming the exported
 * folder (`ramu-<name>`), or one of Ramu's skill tools naming its ID. A name only counts whole, so `ramu-deploy` is not
 * `ramu-deploy-staging`.
 */
export function usedSkills(events: readonly AgentEvent[], skills: readonly ManagedSkill[]): ManagedSkill[] {
  const calls = events
    .flatMap((event) =>
      event.kind === 'tool-use'
        ? [
            event.name,
            event.summary,
            event.title ?? '',
            event.input ?? '',
            ...(event.locations ?? []).map((l) => l.path),
          ]
        : [],
    )
    .join('\n')
  if (!calls) return []
  return skills.filter((skill) => {
    const name = skillExportName(skill.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return calls.includes(skill.id) || new RegExp(`(^|[^a-z0-9-])${name}($|[^a-z0-9-])`).test(calls)
  })
}

export function safeSkillPath(path: string): boolean {
  return (
    path.length > 0 &&
    path.length < 500 &&
    !path.includes('\\') &&
    !path.includes(':') &&
    !path.includes('\0') &&
    path.split('/').every((part) => part !== '' && part !== '.' && part !== '..' && !part.startsWith('.'))
  )
}
export function readSkillFolder(
  root: string,
  /** Skip dot-files such as `.DS_Store` instead of refusing the folder, for copies of a person's own skills. */
  options: { skipHidden?: boolean } = {},
): {
  markdown: string
  files: Record<string, string>
  scripts: Set<string>
  /** Files with an executable bit, which every copy keeps. */
  executable: string[]
} {
  const files: Record<string, string> = {},
    scripts = new Set<string>(),
    executable: string[] = []
  let bytes = 0,
    count = 0
  function walk(dir: string, prefix = '', depth = 0) {
    if (depth > 16) throw new Error('Skill folders are nested too deeply.')
    for (const name of readdirSync(dir)) {
      if (options.skipHidden && name.startsWith('.')) continue
      const path = prefix ? `${prefix}/${name}` : name
      if (!safeSkillPath(path)) throw new Error(`Unsafe skill path: ${path}`)
      const full = join(dir, name),
        stat = lstatSync(full)
      if (++count > 1000) throw new Error('Skill exceeds 1000 entries.')
      if (stat.isSymbolicLink() || (!stat.isDirectory() && !stat.isFile()))
        throw new Error('Skill folders cannot contain symlinks or special files.')
      if (stat.isDirectory()) {
        walk(full, path, depth + 1)
        continue
      }
      if (stat.size > 10 * 1024 * 1024 || (bytes += stat.size) > 25 * 1024 * 1024)
        throw new Error('Skill exceeds download limits (10 MiB per file, 25 MiB total, 1000 files).')
      files[path] = readFileSync(full).toString('base64')
      if (isSkillScript(path, stat.mode)) scripts.add(path)
      if (stat.mode & 0o111) executable.push(path)
    }
  }
  if (!lstatSync(root).isDirectory() || lstatSync(root).isSymbolicLink()) throw new Error('Invalid skill folder.')
  walk(root)
  scripts.delete('SKILL.md')
  if (!files['SKILL.md']) throw new Error('Skill is missing SKILL.md.')
  return { markdown: Buffer.from(files['SKILL.md'], 'base64').toString('utf8'), files, scripts, executable }
}

export type SkillBundle = NonNullable<ManagedSkill['bundle']>

/** Written text files as they are stored; one that starts with a shebang can be run by its path. */
export function textSkillFiles(files: readonly SkillTextFile[]): SkillFiles {
  return {
    files: Object.fromEntries(files.map((file) => [file.path, Buffer.from(file.content).toString('base64')])),
    executable: files.filter((file) => file.content.startsWith('#!')).map((file) => file.path),
  }
}

/** Whether saving `set` over a skill's files adds or changes a program, which the person reads before it is saved. */
export function changesScripts(base: SkillBundle | undefined, set: readonly SkillTextFile[]): boolean {
  return set.some(
    (file) =>
      isScriptFile(file.path, file.content) && base?.files[file.path] !== textSkillFiles([file]).files[file.path],
  )
}

/**
 * A skill's supporting files after writing `set` and dropping `remove`, refusing anything outside its folder, over the
 * limits or holding a credential. Undefined when a skill has none. `replace` drops every file not in `set`.
 */
export function withSkillFiles(
  base: SkillBundle | undefined,
  skill: { name: string; description: string },
  { set, remove = [], replace = false }: { set?: SkillFiles; remove?: readonly string[]; replace?: boolean },
): SkillBundle | undefined {
  const incoming = Object.entries(set?.files ?? {})
  if (!incoming.length && !remove.length && !replace) return base
  const files = replace ? {} : { ...base?.files }
  for (const path of remove) {
    if (path === 'SKILL.md' || !(path in files)) throw new Error(`The skill has no file ${path}.`)
    delete files[path]
  }
  let total = 0
  for (const [path, data] of incoming) {
    if (!safeSkillPath(path) || path.length > 200 || path.toLowerCase() === 'skill.md')
      throw new Error(
        `Unsafe skill file path: ${path}. Use a relative path inside the skill folder, such as scripts/run.sh.`,
      )
    const bytes = Buffer.from(data, 'base64')
    total += bytes.length
    if (bytes.length > SKILL_FILE_BYTES || total > SKILL_FILES_BYTES)
      throw new Error(
        `Skill files are limited to ${SKILL_FILE_BYTES / 1024} KB each and ${SKILL_FILES_BYTES / 1024} KB together.`,
      )
    const text = skillFileText(data)
    if (text !== null && containsSecret(text))
      throw new Error(`${path} looks like it holds a credential; never store secrets in a skill.`)
    files[path] = data
  }
  const paths = Object.keys(files).filter((path) => path !== 'SKILL.md')
  if (paths.length > Math.max(SKILL_FILE_COUNT, Object.keys(base?.files ?? {}).length))
    throw new Error(`A skill holds at most ${SKILL_FILE_COUNT} supporting files.`)
  // Case-insensitive disks would merge two such paths, or need one name to be both a file and a folder.
  const lower = paths.map((path) => path.toLowerCase())
  if (new Set(lower).size !== lower.length || lower.some((path) => lower.some((other) => other.startsWith(`${path}/`))))
    throw new Error('Skill file paths clash: each needs its own name, apart from letter case.')
  if (!paths.length && !base) return undefined
  const marked = new Set([...(replace ? [] : (base?.executable ?? [])), ...(set?.executable ?? [])])
  for (const [path] of incoming) if (!set?.executable?.includes(path)) marked.delete(path)
  const executable = paths.filter((path) => marked.has(path))
  return {
    markdown: base?.markdown ?? `---\n${stringify({ name: skill.name, description: skill.description })}---\n`,
    files,
    ...(executable.length ? { executable } : {}),
  }
}

export function skillMetadata(markdown: string) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/.exec(markdown)
  if (!match) throw new Error('SKILL.md must have name and description in YAML frontmatter.')
  const metadata = parse(match[1]!, { maxAliasCount: 0 }) as Record<string, unknown>
  if (
    !metadata ||
    typeof metadata.name !== 'string' ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(metadata.name) ||
    metadata.name.length > 64 ||
    typeof metadata.description !== 'string' ||
    !metadata.description.trim() ||
    metadata.description.length > 4000
  )
    throw new Error('Skill needs a short kebab-case name and a description.')
  return { name: metadata.name, description: metadata.description.trim(), content: match[2]!, metadata }
}

const EFFORTS: readonly string[] = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']

/**
 * How a SKILL.md asks to run as a helper: its frontmatter's `model` (a model handle), `effort` and `read-only`. A value
 * of `inherit`, or one Ramu can't read, is the same as leaving the key out.
 */
export function skillHelperFrontmatter(metadata: Record<string, unknown> | null | undefined): SkillHelper {
  const text = (key: string) => {
    const value = metadata?.[key]
    return typeof value === 'string' && value.trim().toLowerCase() !== 'inherit' ? value.trim() : undefined
  }
  const model = text('model'),
    effort = text('effort')?.toLowerCase(),
    readOnly = metadata?.['read-only']
  return {
    ...(model && model.length <= 120 && /^[\w.:/[\]@-]+$/.test(model) ? { model } : {}),
    ...(effort && EFFORTS.includes(effort) ? { effort: effort as ReasoningEffort } : {}),
    ...(readOnly === true || readOnly === 'true' ? { readOnly: true } : {}),
  }
}

/** The helper settings and instructions of a SKILL.md's text; a file without readable frontmatter has neither setting. */
export function skillHelperOf(markdown: string): { helper: SkillHelper; content: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/.exec(markdown)
  if (!match) return { helper: {}, content: markdown }
  try {
    return {
      helper: skillHelperFrontmatter(parse(match[1]!, { maxAliasCount: 0 }) as Record<string, unknown> | null),
      content: match[2]!,
    }
  } catch {
    return { helper: {}, content: match[2]! }
  }
}

/**
 * A helper choice checked against this host's models: a model becomes the handle agent_models lists, `inherit` (or
 * nothing) follows the asking thread, and an effort must be one the chosen model offers.
 */
export function checkedSkillHelper(
  input: { model?: string | null; effort?: string | null; readOnly?: boolean | null },
  models: readonly AgentModel[],
): SkillHelper {
  const wanted = input.model?.trim()
  const model = wanted && wanted.toLowerCase() !== 'inherit' ? findModelByHandle(models, wanted) : undefined
  if (wanted && wanted.toLowerCase() !== 'inherit' && !model)
    throw new Error(
      `Name a model from: ${modelHandles(models).join(', ') || 'none signed in'}. agent_models lists them.`,
    )
  const effort = input.effort && input.effort !== 'inherit' ? input.effort : undefined
  if (effort && !EFFORTS.includes(effort)) throw new Error(`Choose an effort from: ${EFFORTS.join(', ')}, or inherit.`)
  if (effort && model && !model.efforts.includes(effort as ReasoningEffort))
    throw new Error(
      `${model.name || model.id} takes ${model.efforts.length ? model.efforts.join(', ') : 'no effort'}; choose one of those or inherit.`,
    )
  return helperFields({
    ...(model ? { model: modelHandle(model) } : {}),
    ...(effort ? { effort: effort as ReasoningEffort } : {}),
    ...(input.readOnly ? { readOnly: true } : {}),
  })
}

/**
 * A skill in a folder Ramu found (its SKILL.md), as its helper runs it: the instructions after the frontmatter, cut to
 * the size a managed skill holds. Null when the file can't be read.
 */
export function folderHelperSkill(
  path: string,
  name: string,
): (SkillHelper & { name: string; content: string }) | null {
  try {
    const stat = statSync(path)
    if (!stat.isFile() || stat.size > 1024 * 1024) return null
    const { helper, content } = skillHelperOf(readFileSync(path, 'utf8'))
    return { name, content: content.trim().slice(0, 24_000), ...helper }
  } catch {
    return null
  }
}

/** Only the helper fields a skill sets, for copying them between records. */
export const helperFields = ({ model, effort, readOnly }: SkillHelper): SkillHelper => ({
  ...(model ? { model } : {}),
  ...(effort ? { effort } : {}),
  ...(readOnly ? { readOnly } : {}),
})

/** Reconcile Ramu-owned files without rewriting unchanged references during provider reads. */
export function writeBundledSkill(dir: string, name: string, skill: ManagedSkill, footer = ''): void {
  const bundle = skill.installation ?? skill.bundle
  if (!bundle) {
    const text = `---\nname: ${name}\ndescription: ${JSON.stringify(skill.description)}\n---\n${skill.content}\n${footer}`
    writeSkillFolder(dir, new Map([['SKILL.md', Buffer.from(text)]]))
    return
  }
  const { metadata } = skillMetadata(bundle.markdown)
  const wanted = new Map<string, Buffer>()
  for (const [path, data] of Object.entries(bundle.files)) {
    if (!safeSkillPath(path)) throw new Error('Invalid skill bundle path.')
    if (path !== 'SKILL.md') wanted.set(path, Buffer.from(data, 'base64'))
  }
  wanted.set(
    'SKILL.md',
    Buffer.from(
      `---\n${stringify({ ...metadata, name, description: skill.description })}---\n${skill.content}\n${footer}`,
    ),
  )
  writeSkillFolder(dir, wanted, new Set(bundle.executable))
}

function writeSkillFolder(dir: string, wanted: Map<string, Buffer>, executable: ReadonlySet<string> = new Set()) {
  try {
    if (lstatSync(dir).isSymbolicLink()) throw new Error('Skill destination cannot be a link.')
  } catch (error) {
    if (!(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')) throw error
  }
  mkdirSync(dir, { recursive: true })
  const clean = (folder: string, prefix = '') => {
    for (const entry of readdirSync(folder)) {
      const path = prefix ? `${prefix}/${entry}` : entry,
        full = join(folder, entry),
        stat = lstatSync(full)
      const keep = stat.isDirectory() ? [...wanted.keys()].some((key) => key.startsWith(`${path}/`)) : wanted.has(path)
      if (stat.isSymbolicLink() || !keep) rmSync(full, { recursive: true, force: true })
      else if (stat.isDirectory()) clean(full, path)
    }
  }
  clean(dir)
  for (const [path, bytes] of wanted) {
    const target = join(dir, path),
      mode = executable.has(path) ? 0o700 : 0o600
    try {
      if (readFileSync(target).equals(bytes)) {
        if ((statSync(target).mode & 0o777) !== mode) chmodSync(target, mode)
        continue
      }
    } catch {
      /* Missing or changed. */
    }
    mkdirSync(dirname(target), { recursive: true })
    const temporary = join(dirname(target), `.${randomUUID()}.tmp`)
    writeFileSync(temporary, bytes, { mode })
    renameSync(temporary, target)
  }
}

/**
 * Copies a person's own skill folder into a Ramu export under `name`, renaming it in SKILL.md so providers list the copy
 * by its export folder. Bounded like an install; links and special files are refused. Unchanged copies are left alone.
 */
export function copySharedSkill(source: string, dir: string, name: string): void {
  const { files, markdown, executable } = readSkillFolder(source, { skipHidden: true })
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(markdown)
  const renamed = front
    ? markdown.replace(
        front[1]!,
        /^name:.*$/m.test(front[1]!) ? front[1]!.replace(/^name:.*$/m, `name: ${name}`) : `name: ${name}\n${front[1]}`,
      )
    : `---\nname: ${name}\n---\n${markdown}`
  files['SKILL.md'] = Buffer.from(renamed).toString('base64')
  const digest = createHash('sha256')
    .update(JSON.stringify([Object.entries(files).sort(), executable.sort()]))
    .digest('hex')
  const marker = join(dir, '.ramu-source')
  try {
    if (readFileSync(marker, 'utf8') === digest) return
  } catch {
    /* First copy, or the export was cleared. */
  }
  rmSync(dir, { recursive: true, force: true })
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), Buffer.from(data, 'base64'), { mode: executable.includes(path) ? 0o700 : 0o600 })
  }
  writeFileSync(marker, digest)
}

/** The MCP tools a skill's `allowed-tools` asks for (`mcp__<server>__<tool>`); built-in tool names are ignored. Bounded. */
export function skillMcpTools(markdown: string): string[] {
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(markdown)?.[1]
  if (!front) return []
  let allowed: unknown
  try {
    allowed = (parse(front, { maxAliasCount: 0 }) as Record<string, unknown> | null)?.['allowed-tools']
  } catch {
    return []
  }
  const names = Array.isArray(allowed) ? allowed : typeof allowed === 'string' ? allowed.split(/[\s,]+/) : []
  return [
    ...new Set(
      names.filter(
        (name): name is string => typeof name === 'string' && /^mcp__[^\s]{1,200}__[^\s]{1,200}$/.test(name),
      ),
    ),
  ].slice(0, 50)
}
