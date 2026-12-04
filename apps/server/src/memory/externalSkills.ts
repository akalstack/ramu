import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, mkdirSync, readdirSync, lstatSync, rmSync } from 'node:fs'
import { dirname, join, resolve, isAbsolute } from 'node:path'
import { tmpdir } from 'node:os'
import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import {
  NO_PROJECT,
  type AgentProvider,
  type ManagedSkill,
  type SkillInstallPreview,
  type SkillCopyUpdate,
} from '@ramu/shared/types'
import { AGENT_PROVIDERS } from '@ramu/shared/providers/providers'
import type { ToolAuditFile, ToolCleanup } from '@ramu/shared/toolAudit'
import type { LearningService } from './learning'
import type { Workspace } from '../workspace/workspace'
import type { AgentService } from '../agent'
import { ensureToolsOnPath, findExecutable } from '../providers/providerBinaries'
import { readSkillFolder, skillMetadata } from './skillFiles'
import { toolKey } from '@ramu/shared/toolSync'
import { setToolAvailability } from '../toolSync'
import { containsSecret } from '@ramu/shared/secrets'
import { codeFence, markdownDiff } from '@ramu/shared/review/lineDiff'

export const SKILLS_CLI_VERSION = '1.7.2'

/** A skill file as text; null for a binary or very large one. */
const textOf = (data: string) => {
  const bytes = Buffer.from(data, 'base64')
  return bytes.length > 256 * 1024 || bytes.includes(0) ? null : bytes.toString('utf8')
}
export const skillInstallInput = z.object({
  source: z
    .string()
    .trim()
    .min(1)
    .max(2000)
    .refine((s) => !s.startsWith('-'), 'Invalid skill source'),
  skill: z
    .string()
    .min(1)
    .max(100)
    .refine((s) => !s.startsWith('-'))
    .optional(),
  projectId: z.string().min(1).max(100).nullable(),
  updatingId: z.string().max(100).optional(),
})
type Input = z.infer<typeof skillInstallInput>
type AuthoredSkillInput = { name: string; description: string; content: string; projectId: string | null }
type Staged = {
  preview: SkillInstallPreview
  files: Record<string, string>
  expires: number
  expectedRevision?: number
  owner?: string
}

export class ExternalSkills {
  private staged = new Map<string, Staged>()
  /** Called after a skill is kept on all hosts, so connected devices send it to the others for review. */
  toolsChanged?: () => void
  constructor(
    private learning: LearningService,
    private workspace: Workspace,
  ) {}
  availability() {
    return { available: !!findExecutable('npx'), installUrl: 'https://nodejs.org/en/download' }
  }
  private async run(args: string[], cwd: string): Promise<string> {
    // npx is looked for once the person's tools are on PATH, so one only their shell knows of is found too.
    await ensureToolsOnPath()
    const npx = findExecutable('npx')
    if (!npx) throw new Error('Install Node.js to get npx: https://nodejs.org/en/download')
    const entry =
      process.platform === 'win32' && /\.cmd$/i.test(npx)
        ? join(dirname(npx), 'node_modules', 'npm', 'bin', 'npx-cli.js')
        : null
    if (entry && !existsSync(entry))
      throw new Error('Reinstall Node.js so npx-cli.js is available: https://nodejs.org/en/download')
    return new Promise((resolve, reject) =>
      execFile(
        entry ? process.execPath : npx,
        [...(entry ? [entry] : []), '--yes', `skills@${SKILLS_CLI_VERSION}`, ...args],
        {
          cwd,
          encoding: 'utf8',
          timeout: 120_000,
          maxBuffer: 2 * 1024 * 1024,
          windowsHide: true,
          env: {
            ...process.env,
            DISABLE_TELEMETRY: '1',
            DO_NOT_TRACK: '1',
            CI: '1',
            GIT_TERMINAL_PROMPT: '0',
            NO_COLOR: '1',
          },
        },
        (error, stdout, stderr) =>
          error
            ? reject(new Error((stderr || error.message).slice(-2000)))
            : // eslint-disable-next-line no-control-regex -- CLI color escape sequences.
              resolve(stdout.replace(/\x1b\[[0-9;]*m/g, '')),
      ),
    )
  }
  async find(query: string): Promise<string> {
    const dir = mkdtempSync(join(tmpdir(), 'ramu-skill-find-'))
    try {
      return await this.run(['find', query], dir)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
  async stage(raw: Input, owner?: string): Promise<SkillInstallPreview> {
    const input = skillInstallInput.parse(raw)
    if (input.projectId === NO_PROJECT) throw new Error('Choose a project or use user scope.')
    if (input.projectId && !this.workspace.listProjects().some((p) => p.id === input.projectId))
      throw new Error('Unknown project.')
    const existing = input.updatingId ? this.installed(input.updatingId) : undefined
    if (existing && (existing.projectId !== input.projectId || existing.installation!.source !== input.source))
      throw new Error('The skill scope or source changed. Refresh before updating.')
    const source = input.source.startsWith('.') || isAbsolute(input.source) ? resolve(input.source) : input.source
    if (isAbsolute(source)) {
      // Reject local links before the CLI can dereference them while copying.
      let scanned = 0
      const check = (path: string, depth: number) => {
        if (++scanned > 20000 || depth > 32)
          throw new Error('Local source is too large to inspect. Use the individual skill folder.')
        const stat = lstatSync(path)
        if (stat.isSymbolicLink()) throw new Error('Local skill sources cannot contain symlinks.')
        if (stat.isDirectory())
          for (const name of readdirSync(path))
            if (!['.git', 'node_modules'].includes(name)) check(join(path, name), depth + 1)
      }
      check(source, 0)
    }
    const dir = mkdtempSync(join(tmpdir(), 'ramu-skill-stage-'))
    try {
      // A marker prevents the CLI from mistaking a parent directory for the project root.
      mkdirSync(join(dir, '.git'))
      await this.run(['add', source, '-s', input.skill ?? '*', '-a', 'codex', '--copy', '-y'], dir)
      const roots = [join(dir, '.agents', 'skills'), join(dir, '.codex', 'skills')]
      const folders = new Map<string, string>()
      for (const parent of ['.agents', '.codex']) {
        try {
          if (lstatSync(join(dir, parent)).isSymbolicLink())
            throw new Error('Skill staging parent cannot be a symlink.')
        } catch (error) {
          if (!(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')) throw error
        }
      }
      for (const root of roots) {
        let entries: string[] = []
        try {
          entries = readdirSync(root)
        } catch {
          continue
        }
        if (lstatSync(root).isSymbolicLink()) throw new Error('Skill staging folder cannot be a symlink.')
        for (const entry of entries) if (!folders.has(entry)) folders.set(entry, join(root, entry))
      }
      if (folders.size !== 1)
        throw new Error(`Choose one skill by name. Found: ${[...folders.keys()].slice(0, 50).join(', ') || 'none'}`)
      const folder = [...folders.values()][0]!
      const { markdown, files, scripts } = readSkillFolder(folder),
        { name, description } = skillMetadata(markdown)
      const prior = existing?.installation!.files ?? {}
      const preview: SkillInstallPreview = {
        id: randomUUID(),
        source,
        projectId: input.projectId,
        name,
        description,
        markdown,
        files: Object.entries(files).map(([path, data]) => ({
          path,
          bytes: Buffer.from(data, 'base64').length,
          script: scripts.has(path),
        })),
        updatingId: existing?.id,
        changes: {
          added: Object.keys(files).filter((p) => !(p in prior)),
          changed: Object.keys(files).filter((p) => p in prior && files[p] !== prior[p]),
          removed: Object.keys(prior).filter((p) => !(p in files)),
        },
      }
      for (const [id, staged] of this.staged) if (staged.expires < Date.now()) this.staged.delete(id)
      if (this.staged.size >= 20) throw new Error('Too many pending skill installs. Confirm or cancel one first.')
      this.staged.set(preview.id, {
        preview,
        files,
        expires: Date.now() + 30 * 60_000,
        expectedRevision: existing?.revision,
        owner,
      })
      return preview
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
  /**
   * Saves a reviewed skill with every file it came with, scripts included, since a skill that calls its scripts does
   * not work without them; Ramu never runs them itself. A new install takes the project and agents chosen in the
   * review; an update keeps the ones it has.
   */
  confirm(
    id: string,
    options: { projectId?: string | null; providers?: AgentProvider[] } = {},
    owner?: string,
  ): ManagedSkill {
    const staged = this.staged.get(id)
    if (!staged || staged.expires < Date.now() || staged.owner !== owner)
      throw new Error('This preview expired or belongs to another request. Stage the skill again.')
    const { preview, files } = staged
    const old = preview.updatingId ? this.installed(preview.updatingId) : undefined
    if (old && old.revision !== staged.expectedRevision)
      throw new Error('Skill changed while awaiting approval. Preview it again.')
    const projectId = old || options.projectId === undefined ? preview.projectId : options.projectId
    if (projectId === NO_PROJECT) throw new Error('Choose a project or use user scope.')
    if (projectId && !this.workspace.listProjects().some((p) => p.id === projectId)) throw new Error('Unknown project.')
    const chosen = options.providers && AGENT_PROVIDERS.filter((provider) => options.providers!.includes(provider))
    if (chosen && !chosen.length) throw new Error('Choose at least one agent to use it.')
    const providers = old ? old.providers : chosen && chosen.length < AGENT_PROVIDERS.length ? chosen : undefined
    if (this.learning.skills().some((s) => s.name === preview.name && s.projectId === projectId && s.id !== old?.id))
      throw new Error('A skill with this name already exists in that scope.')
    const { content } = skillMetadata(preview.markdown),
      now = Date.now()
    const skill: ManagedSkill = {
      id: old?.id ?? randomUUID(),
      projectId,
      name: preview.name,
      description: preview.description,
      content,
      pinned: true,
      status: old?.status ?? 'active',
      revision: (old?.revision ?? 0) + 1,
      createdAt: old?.createdAt ?? now,
      updatedAt: now,
      lastUsedAt: old?.lastUsedAt ?? null,
      useCount: old?.useCount ?? 0,
      sourceSessionId: '',
      sourceSeq: 0,
      changedBy: 'user',
      installation: {
        source: preview.source,
        skill: preview.name,
        cliVersion: SKILLS_CLI_VERSION,
        markdown: preview.markdown,
        files,
      },
      ...(providers ? { providers } : {}),
    }
    this.learning.write(skill)
    this.staged.delete(id)
    return skill
  }
  private checkName(name: string, projectId: string | null, except?: string) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) || name.length > 64)
      throw new Error('A skill name is short, lowercase and uses hyphens, like review-checklist.')
    if (projectId && !this.workspace.listProjects().some((p) => p.id === projectId)) throw new Error('Unknown project.')
    if (this.learning.skills().some((s) => s.id !== except && s.name === name && s.projectId === projectId))
      throw new Error('A skill with this name already exists in that scope.')
  }

  /** A skill the person wrote (or copied) themselves: pinned, so learning never rewrites it, and not tied to a source. */
  private authored(id: string): ManagedSkill {
    const skill = this.learning.skills().find((s) => s.id === id)
    if (!skill || skill.installation || skill.changedBy !== 'user' || skill.sourceSessionId)
      throw new Error('Only a skill you created or copied can be edited here. Copy it first.')
    return skill
  }

  /** Writes a new skill authored by the person. It is delivered like any managed skill and never changed by learning. */
  create(input: AuthoredSkillInput): ManagedSkill {
    return this.createAuthored(input)
  }
  private createAuthored(
    input: AuthoredSkillInput,
    extras: Pick<ManagedSkill, 'bundle' | 'providers' | 'copiedFrom'> = {},
  ): ManagedSkill {
    const description = input.description.trim()
    if (!description || description.length > 4000)
      throw new Error('Describe when to use the skill in 1 to 4000 characters.')
    const content = input.content.trim()
    if (!content || content.length > 24_000) throw new Error('Instructions must be 1 to 24,000 characters.')
    this.checkName(input.name, input.projectId)
    const now = Date.now()
    const skill: ManagedSkill = {
      id: randomUUID(),
      projectId: input.projectId,
      name: input.name,
      description,
      content,
      pinned: true,
      status: 'active',
      revision: 1,
      createdAt: now,
      updatedAt: now,
      lastUsedAt: null,
      useCount: 0,
      sourceSessionId: '',
      sourceSeq: 0,
      changedBy: 'user',
      ...extras,
    }
    this.learning.write(skill)
    return skill
  }

  /**
   * Edit a copy: an installed or learned skill is never edited in place. The copy is a separate, pinned skill named
   * `name` (default `<name>-copy`) with the same instructions, approved files and provider selection. The original
   * keeps updating from its source untouched; a copy owns its snapshot, including when copied again.
   */
  fork(id: string, name?: string): ManagedSkill {
    const source = this.learning.skills().find((s) => s.id === id)
    if (!source) throw new Error('Unknown skill.')
    // Pick a free `-copy`, `-copy-2`, ... name unless the person gave one.
    let chosen = name
    if (!chosen) {
      const taken = new Set(
        this.learning
          .skills()
          .filter((s) => s.projectId === source.projectId)
          .map((s) => s.name),
      )
      for (let n = 1; ; n++) {
        const suffix = n === 1 ? '-copy' : `-copy-${n}`
        chosen = `${source.name.slice(0, 64 - suffix.length).replace(/-+$/, '')}${suffix}`
        if (!taken.has(chosen)) break
      }
    }
    const bundle = source.installation ?? source.bundle
    return this.createAuthored(
      { name: chosen, description: source.description, content: source.content, projectId: source.projectId },
      {
        copiedFrom: { id: source.id, revision: source.revision },
        ...(source.providers ? { providers: [...source.providers] } : {}),
        ...(bundle ? { bundle: { markdown: bundle.markdown, files: { ...bundle.files } } } : {}),
      },
    )
  }

  /** Saves a new revision of a skill the person created or copied, refusing if it changed since they opened it. */
  edit(id: string, changes: { description?: string; content?: string }, expectedRevision: number): ManagedSkill {
    const skill = this.authored(id)
    if (skill.revision !== expectedRevision)
      throw new Error('This skill changed since you opened it. Reload and try again.')
    const description = (changes.description ?? skill.description).trim()
    const content = (changes.content ?? skill.content).trim()
    if (!description || description.length > 4000)
      throw new Error('Describe when to use the skill in 1 to 4000 characters.')
    if (!content || content.length > 24_000) throw new Error('Instructions must be 1 to 24,000 characters.')
    const next = { ...skill, description, content, revision: skill.revision + 1, updatedAt: Date.now() }
    this.learning.write(next)
    return next
  }

  private copySource(id: string) {
    const copy = this.authored(id)
    const origin = copy.copiedFrom
    if (!origin) throw new Error('This copy has no recorded source revision. Update its instructions manually.')
    const source = this.learning.skills().find((skill) => skill.id === origin.id)
    if (!source) throw new Error('The source skill was removed. This copy can still be edited independently.')
    if (source.projectId !== copy.projectId)
      throw new Error('The source skill moved to another scope. Update this copy manually.')
    if (source.content.trim().length > 24_000)
      throw new Error('The updated source exceeds the editable copy instruction limit. Update this copy manually.')
    const base = this.learning.history(source.id).find((skill) => skill.revision === origin.revision)
    if (!base) throw new Error('The original source revision is unavailable. Update this copy manually.')
    return { copy, source, base }
  }

  copyUpdate(id: string): SkillCopyUpdate {
    const { copy, source, base } = this.copySource(id)
    const files = this.mergeCopyFiles(copy, source, base)
    let remaining = 64 * 1024
    const version = (skill: ManagedSkill, path: string) => {
      const bundle = skill.installation ?? skill.bundle
      const data = path === 'SKILL.md' ? bundle?.markdown : bundle?.files[path]
      if (data === undefined) return null
      const bytes = Buffer.from(data, path === 'SKILL.md' ? 'utf8' : 'base64')
      const text = bytes.length <= 8192 && bytes.length <= remaining ? bytes.toString('utf8') : undefined
      // eslint-disable-next-line no-control-regex -- Binary control bytes cannot be displayed as skill text.
      const binary = text !== undefined && /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)
      const readable = text !== undefined && Buffer.from(text).equals(bytes) && !binary
      if (readable) remaining -= bytes.length
      return { bytes: bytes.length, ...(readable ? { text } : {}) }
    }
    const fileVersions = Object.fromEntries(
      files.changes.map(({ path }) => [
        path,
        {
          before: version(base, path),
          local: version(copy, path),
          source: version(source, path),
        },
      ]),
    )
    return {
      id,
      revision: copy.revision,
      sourceRevision: source.revision,
      sourceName: source.name,
      description: mergeCopyText(base.description, copy.description, source.description),
      content: mergeCopyText(base.content.trim(), copy.content.trim(), source.content.trim()),
      files: files.changes,
      fileVersions,
    }
  }

  private mergeCopyFiles(
    copy: ManagedSkill,
    source: ManagedSkill,
    base: ManagedSkill,
    choices: Record<string, 'copy' | 'source'> = {},
  ) {
    const bundle = (skill: ManagedSkill) => skill.installation ?? skill.bundle
    const old = bundle(base),
      local = bundle(copy),
      incoming = bundle(source)
    const changes: SkillCopyUpdate['files'] = []
    const merge = (path: string, before: string | undefined, mine: string | undefined, theirs: string | undefined) => {
      const conflict = mine !== before && theirs !== before && mine !== theirs
      const value = conflict ? (choices[path] === 'source' ? theirs : mine) : mine === before ? theirs : mine
      if (mine !== value || conflict)
        changes.push({
          path,
          conflict,
          change: value === undefined ? 'removed' : mine === undefined ? 'added' : 'changed',
        })
      return value
    }
    const markdown = merge('SKILL.md', old?.markdown, local?.markdown, incoming?.markdown)
    const files: Record<string, string> = {}
    const paths = new Set([
      ...Object.keys(old?.files ?? {}),
      ...Object.keys(local?.files ?? {}),
      ...Object.keys(incoming?.files ?? {}),
    ])
    for (const path of paths) {
      if (path === 'SKILL.md') continue
      const value = merge(path, old?.files[path], local?.files[path], incoming?.files[path])
      if (value !== undefined) files[path] = value
    }
    return { bundle: markdown ? { markdown, files } : undefined, changes }
  }

  applyCopyUpdate(
    id: string,
    revision: number,
    sourceRevision: number,
    changes: { description: string; content: string; files: Record<string, 'copy' | 'source'> },
  ): ManagedSkill {
    const { copy, source, base } = this.copySource(id)
    if (copy.revision !== revision || source.revision !== sourceRevision)
      throw new Error('The copy or source changed during review. Review the update again.')
    const merged = this.mergeCopyFiles(copy, source, base, changes.files)
    for (const file of merged.changes)
      if (file.conflict && !Object.hasOwn(changes.files, file.path))
        throw new Error('Choose which version to keep for each conflicting file.')
    const description = changes.description.trim(),
      content = changes.content.trim()
    if (!description || description.length > 4000 || !content || content.length > 24_000)
      throw new Error('Provide a description up to 4000 characters and instructions up to 24000 characters.')
    const next: ManagedSkill = {
      ...copy,
      description,
      content,
      bundle: merged.bundle,
      copiedFrom: { id: source.id, revision: source.revision },
      revision: copy.revision + 1,
      updatedAt: Date.now(),
      changedBy: 'user',
    }
    this.learning.write(next)
    return next
  }

  /**
   * A staged skill with an AI cleanup applied, staged again under a new id so the person reviews the cleaned copy, and
   * can check it again, before it is installed. The source's version is dropped; staging again brings it back.
   */
  restage(id: string, cleanup: ToolCleanup, owner?: string): SkillInstallPreview {
    const staged = this.staged.get(id)
    if (!staged || staged.expires < Date.now() || staged.owner !== owner)
      throw new Error('This preview expired. Stage the skill again.')
    const files = { ...staged.files }
    for (const path of cleanup.removed) {
      if (path === 'SKILL.md' || !(path in files)) throw new Error(`The cleanup cannot remove ${path}.`)
      delete files[path]
    }
    for (const { path, text } of cleanup.changed) {
      if (!(path in files) || textOf(files[path]!) === null) throw new Error(`The cleanup cannot change ${path}.`)
      files[path] = Buffer.from(text, 'utf8').toString('base64')
    }
    const markdown = textOf(files['SKILL.md']!) ?? ''
    const { name, description } = skillMetadata(markdown)
    if (name !== staged.preview.name) throw new Error('The cleanup renamed the skill. Try again.')
    const prior = staged.preview.updatingId ? (this.installed(staged.preview.updatingId).installation?.files ?? {}) : {}
    const preview: SkillInstallPreview = {
      ...staged.preview,
      id: randomUUID(),
      description,
      markdown,
      files: staged.preview.files
        .filter((file) => file.path in files)
        .map((file) => ({ ...file, bytes: Buffer.from(files[file.path]!, 'base64').length })),
      changes: {
        added: Object.keys(files).filter((p) => !(p in prior)),
        changed: Object.keys(files).filter((p) => p in prior && files[p] !== prior[p]),
        removed: Object.keys(prior).filter((p) => !(p in files)),
      },
      cleaned: {
        summary: cleanup.summary,
        changed: cleanup.changed.map((file) => file.path),
        removed: cleanup.removed,
      },
    }
    this.staged.delete(id)
    this.staged.set(preview.id, { ...staged, preview, files })
    return preview
  }

  cancel(id: string, owner?: string) {
    if (this.staged.get(id)?.owner === owner) this.staged.delete(id)
  }
  /**
   * One file of a skill as text, so it can be read before installing or after: a staged install's, or a saved skill's.
   * Null for a binary file or one too large to show.
   */
  fileText(ref: { stageId: string } | { skillId: string }, path: string, owner?: string): string | null {
    let files: Record<string, string> | undefined
    if ('stageId' in ref) {
      const staged = this.staged.get(ref.stageId)
      if (!staged || staged.expires < Date.now() || staged.owner !== owner)
        throw new Error('This preview expired. Stage the skill again.')
      files = staged.files
    } else {
      const skill = this.learning.skills().find((entry) => entry.id === ref.skillId)
      if (!skill) throw new Error('That skill is no longer here.')
      files = (skill.installation ?? skill.bundle)?.files
    }
    const data = files?.[path]
    if (data === undefined) throw new Error('That file is not part of this skill.')
    return textOf(data)
  }

  /** A staged or saved skill's instructions and every text file it carries, for a safety read. */
  auditFiles(ref: { stageId: string } | { skillId: string }, owner?: string): { name: string; files: ToolAuditFile[] } {
    let name: string, markdown: string, files: Record<string, string>
    if ('stageId' in ref) {
      const staged = this.staged.get(ref.stageId)
      if (!staged || staged.expires < Date.now() || staged.owner !== owner)
        throw new Error('This preview expired. Stage the skill again.')
      ;({ name, markdown } = staged.preview)
      files = staged.files
    } else {
      const skill = this.learning.skills().find((entry) => entry.id === ref.skillId)
      if (!skill) throw new Error('That skill is no longer here.')
      const bundle = skill.installation ?? skill.bundle
      name = skill.name
      markdown = bundle?.markdown ?? skill.content
      files = bundle?.files ?? {}
    }
    return {
      name,
      files: [
        { path: 'SKILL.md', text: markdown },
        ...Object.entries(files).flatMap(([path, data]) => {
          if (path === 'SKILL.md') return []
          const text = textOf(data)
          return text === null ? [] : [{ path, text }]
        }),
      ],
    }
  }

  installed(id: string): ManagedSkill {
    const skill = this.learning.skills().find((s) => s.id === id && s.installation)
    if (!skill) throw new Error('Unknown installed skill.')
    return skill
  }
  move(id: string, projectId: string | null) {
    const skill = this.installed(id)
    if (projectId && !this.workspace.listProjects().some((p) => p.id === projectId)) throw new Error('Unknown project.')
    if (this.learning.skills().some((s) => s.id !== id && s.name === skill.name && s.projectId === projectId))
      throw new Error('A skill with that name already exists in the destination.')
    this.learning.write({ ...skill, projectId, revision: skill.revision + 1, updatedAt: Date.now() })
  }
  remove(id: string) {
    if (!this.learning.skills().some((s) => s.id === id && s.installation)) this.authored(id)
    this.learning.remove(id)
  }
  update(id: string, owner?: string) {
    const skill = this.installed(id)
    return this.stage(
      {
        source: skill.installation!.source,
        skill: skill.installation!.skill,
        projectId: skill.projectId,
        updatingId: id,
      },
      owner,
    )
  }

  register(server: McpServer, agents: AgentService, sessionId: string) {
    const project = this.workspace.projectIdOf(agents.get(sessionId).taskId)
    const accessible = (id: string) => {
      const skill = this.installed(id)
      if (skill.projectId && skill.projectId !== project) throw new Error('Skill belongs to another project.')
      return skill
    }
    // Every Ramu skill this thread can use: installed, the person's own and learned ones.
    const visible = (id: string) => {
      const skill = this.learning.skills().find((s) => s.id === id)
      if (!skill) throw new Error('Unknown skill. Use skill_list to see the skills.')
      if (skill.projectId && skill.projectId !== project) throw new Error('Skill belongs to another project.')
      return skill
    }
    const kind = (skill: ManagedSkill) =>
      skill.installation ? 'installed' : skill.changedBy === 'user' && !skill.sourceSessionId ? 'yours' : 'learned'
    const result = async (op: () => unknown) => {
      try {
        return { content: [{ type: 'text' as const, text: JSON.stringify(await op()) }] }
      } catch (e) {
        return { isError: true, content: [{ type: 'text' as const, text: e instanceof Error ? e.message : String(e) }] }
      }
    }
    // The question stays one line; what it is about (a change, the files) goes in its detail, drawn below it.
    const ask = async (question: string, options: string[], signal?: AbortSignal, detail?: string) => {
      const reply = await agents.askQuestion(
        sessionId,
        {
          blocking: true,
          questions: [
            {
              id: 'choice',
              question,
              ...(detail ? { detail } : {}),
              header: 'Skills',
              multiSelect: false,
              options: options.map((label) => ({ label, description: '' })),
            },
          ],
        },
        signal,
      )
      return reply.answers.choice
    }
    const approve = async (preview: SkillInstallPreview, signal?: AbortSignal, everywhere = false) => {
      try {
        if (
          (await ask(
            `Install the skill ${preview.name}?`,
            ['Install', 'Cancel'],
            signal,
            [
              preview.description,
              `**Source:** ${preview.source}  \n**Scope:** ${preview.projectId ? 'this project' : 'all projects'}${everywhere ? '  \nAlso on all your hosts: each one reviews it there.' : ''}`,
              `**Files:**\n\n${preview.files.map((f) => `- \`${f.path}\`${f.script ? ' (a script: copied, Ramu does not run it)' : ''}`).join('\n')}`,
              `**Changes:** \`${JSON.stringify(preview.changes)}\``,
            ].join('\n\n'),
          )) !== 'Install'
        )
          return { cancelled: true }
        const skill = this.confirm(preview.id, {}, sessionId)
        if (everywhere) {
          setToolAvailability(this.workspace, toolKey({ kind: 'skill', name: skill.name }), { all: true })
          this.toolsChanged?.()
        }
        return {
          id: skill.id,
          name: skill.name,
          description: skill.description,
          projectId: skill.projectId,
          status: skill.status,
          source: skill.installation!.source,
          files: Object.keys(skill.installation!.files),
        }
      } finally {
        this.cancel(preview.id, sessionId)
      }
    }
    server.registerTool(
      'skill_find',
      {
        description:
          'Find external skills by keyword with the pinned skills.sh CLI. Requires npx; does not install anything.',
        inputSchema: {
          query: z
            .string()
            .trim()
            .min(1)
            .max(300)
            .refine((s) => !s.startsWith('-')),
        },
      },
      ({ query }) => result(() => this.find(query)),
    )
    server.registerTool(
      'skill_inspect',
      {
        description:
          'Read a Ramu skill available to this project by ID (from skill_list): its instructions, scope and revision, and for an installed skill its source and files.',
        inputSchema: { id: z.string() },
      },
      ({ id }) =>
        result(() => {
          const skill = visible(id)
          return {
            id: skill.id,
            name: skill.name,
            kind: kind(skill),
            description: skill.description,
            projectId: skill.projectId,
            status: skill.status,
            revision: skill.revision,
            content: skill.content,
            ...(skill.installation
              ? {
                  source: skill.installation.source,
                  markdown: skill.installation.markdown,
                  files: Object.keys(skill.installation.files),
                }
              : {}),
          }
        }),
    )
    server.registerTool(
      'skill_install',
      {
        description:
          'Stage one external skill from owner/repo, URL, git address or an absolute local path, when the person asked for it (otherwise suggest it with tool_suggest). Ask the user scope when omitted, then show files and wait for user approval. Scripts come with the skill; Ramu never runs them.',
        inputSchema: {
          source: skillInstallInput.shape.source,
          skill: skillInstallInput.shape.skill,
          scope: z.enum(['user', 'project']).optional(),
          hosts: z
            .enum(['this', 'all'])
            .optional()
            .describe('"all" when the person asked for it on all their hosts; only for skills for all projects.'),
        },
      },
      (input, extra) =>
        result(async () => {
          const scope =
            input.scope ??
            (await ask(
              'Where should this skill be available?',
              ['This project', 'All projects', 'Cancel'],
              extra.signal,
            ))
          if (scope === 'Cancel') return { cancelled: true }
          if (!['user', 'project', 'All projects', 'This project'].includes(scope ?? ''))
            throw new Error('Choose user or project scope explicitly.')
          const user = scope === 'user' || scope === 'All projects'
          if (!user && project === NO_PROJECT) throw new Error('Open a project thread to install project skills.')
          if (input.hosts === 'all' && !user) throw new Error('Only skills for all projects can be kept on all hosts.')
          return approve(
            await this.stage(
              {
                source: input.source.startsWith('.') ? resolve(agents.get(sessionId).cwd, input.source) : input.source,
                skill: input.skill,
                projectId: user ? null : project,
              },
              sessionId,
            ),
            extra.signal,
            input.hosts === 'all',
          )
        }),
    )
    server.registerTool(
      'skill_create',
      {
        description:
          'Write a new skill of the person\'s own, when they asked for one ("save this as a skill"): a name, when to use it, and the instructions. A skill is a procedure of several steps that will recur; a single fact or preference belongs in memory (memory_save). Check skill_list first: when a skill covers the same task, change it with skill_update instead of writing a near-duplicate. Ask the user scope when omitted, then show the text and wait for user approval. Learning never changes it; change it later with skill_update. For a skill that exists elsewhere use skill_install.',
        inputSchema: {
          name: z
            .string()
            .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
            .max(64)
            .describe('Lowercase words joined by hyphens, such as review-checklist.'),
          description: z.string().trim().min(1).max(1000).describe('When to use the skill.'),
          content: z.string().trim().min(1).max(8000).describe('The instructions, as Markdown without frontmatter.'),
          scope: z.enum(['user', 'project']).optional(),
        },
      },
      (input, extra) =>
        result(async () => {
          if (containsSecret(`${input.description}\n${input.content}`))
            throw new Error('This looks like a credential; never store secrets in a skill.')
          const scope =
            input.scope ??
            (await ask(
              'Where should this skill be available?',
              ['This project', 'All projects', 'Cancel'],
              extra.signal,
            ))
          if (scope === 'Cancel') return { cancelled: true }
          if (!['user', 'project', 'All projects', 'This project'].includes(scope ?? ''))
            throw new Error('Choose user or project scope explicitly.')
          const user = scope === 'user' || scope === 'All projects'
          if (!user && project === NO_PROJECT) throw new Error('Open a project thread to write project skills.')
          const projectId = user ? null : project
          // Refuse a bad or taken name before the person is asked to read the text.
          this.checkName(input.name, projectId)
          if (
            (await ask(
              `Add the skill ${input.name}?`,
              ['Add', 'Cancel'],
              extra.signal,
              [
                `**When to use:** ${input.description}  \n**Scope:** ${user ? 'all projects' : 'this project'}`,
                codeFence(input.content, 'markdown'),
              ].join('\n\n'),
            )) !== 'Add'
          )
            return { cancelled: true }
          const skill = this.create({ ...input, projectId })
          return {
            id: skill.id,
            name: skill.name,
            description: skill.description,
            projectId: skill.projectId,
            status: skill.status,
          }
        }),
    )
    server.registerTool(
      'skill_list',
      {
        description:
          'List the Ramu skills available to this project: installed ones, the person\'s own ("yours") and those learned from threads, with scope, status and revision. Read one with skill_inspect and change it with skill_update.',
        inputSchema: {},
      },
      () =>
        result(() =>
          this.learning
            .skills()
            .filter((s) => s.status !== 'archived' && (!s.projectId || s.projectId === project))
            .map((s) => ({
              id: s.id,
              name: s.name,
              kind: kind(s),
              description: s.description,
              projectId: s.projectId,
              status: s.status,
              revision: s.revision,
              ...(s.installation ? { source: s.installation.source } : {}),
            })),
        ),
    )
    server.registerTool(
      'skill_update',
      {
        description:
          "Change a Ramu skill's instructions or when-to-use description by ID (from skill_list), when the person asked for the change. Shows the new text and waits for their approval. A skill of their own is changed in place; an installed or learned skill is saved as their own copy, so its source or learning never overwrites the change. Never edit SKILL.md files in Ramu's data folder directly.",
        inputSchema: {
          id: z.string(),
          description: z.string().trim().min(1).max(1000).optional().describe('When to use the skill.'),
          content: z
            .string()
            .trim()
            .min(1)
            .max(24_000)
            .optional()
            .describe('The full new instructions, as Markdown without frontmatter.'),
          expectedRevision: z
            .number()
            .int()
            .positive()
            .optional()
            .describe('The revision you read with skill_inspect.'),
        },
      },
      ({ id, description, content, expectedRevision }, extra) =>
        result(async () => {
          if (description === undefined && content === undefined) throw new Error('Give a new description or content.')
          if (containsSecret(`${description ?? ''}\n${content ?? ''}`))
            throw new Error('This looks like a credential; never store secrets in a skill.')
          const skill = visible(id)
          if (expectedRevision !== undefined && expectedRevision !== skill.revision)
            throw new Error(`The skill changed (now revision ${skill.revision}); read it again with skill_inspect.`)
          const own = kind(skill) === 'yours'
          // Only what changes, so a long skill is reviewed by its changed lines rather than read again in full.
          const shown = [
            description !== undefined && description.trim() !== skill.description.trim()
              ? `**When to use**\n\n${markdownDiff(skill.description, description)}`
              : null,
            content !== undefined && content.trim() !== skill.content.trim()
              ? `**Instructions**\n\n${markdownDiff(skill.content, content)}`
              : null,
          ]
            .filter(Boolean)
            .join('\n\n')
          const question = own
            ? `Change the skill ${skill.name}?`
            : `${skill.name} is ${kind(skill) === 'installed' ? 'installed from a source' : 'kept by learning'}. Save this change as your own copy?`
          if (
            (await ask(
              question,
              [own ? 'Save' : 'Save as copy', 'Cancel'],
              extra.signal,
              shown || 'Nothing changes.',
            )) === 'Cancel'
          )
            return { cancelled: true }
          const target = own ? skill : this.fork(skill.id)
          const next = this.edit(target.id, { description, content }, target.revision)
          return {
            id: next.id,
            name: next.name,
            revision: next.revision,
            ...(own ? {} : { copiedFrom: skill.id }),
          }
        }),
    )
    server.registerTool(
      'skill_improve',
      {
        description:
          "Fix a skill Ramu learned (kind learned in skill_list) that you followed in this thread, when one of its steps turned out wrong, outdated or missing and you found what works here. Read it with skill_inspect first, then pass its revision and the whole corrected procedure, keeping everything in it that still holds. It is saved as the person set Automatic learning: at once, which they can undo, or after they apply it. The person's own and installed skills change with skill_update instead. Use it after the step works, not for guesses or for this task's one-off details.",
        inputSchema: {
          id: z.string(),
          expectedRevision: z.number().int().positive().describe('The revision you read with skill_inspect.'),
          content: z
            .string()
            .trim()
            .min(1)
            .max(12_000)
            .describe('The full corrected instructions, as Markdown without frontmatter.'),
          description: z.string().trim().min(1).max(500).optional().describe('When to use the skill, if that changed.'),
          reason: z
            .string()
            .trim()
            .min(1)
            .max(500)
            .describe('What went wrong with the old step in this thread and what worked instead.'),
        },
      },
      (input) =>
        result(() => {
          visible(input.id)
          return this.learning.improveInUse(sessionId, input)
        }),
    )
    server.registerTool(
      'skill_update_from_source',
      {
        description: 'Stage an installed skill from its original source, show changed files, and ask for approval.',
        inputSchema: { id: z.string() },
      },
      ({ id }, extra) =>
        result(async () => {
          accessible(id)
          return approve(await this.update(id, sessionId), extra.signal)
        }),
    )
    server.registerTool(
      'skill_remove',
      {
        description:
          "Remove an installed skill or one of the person's own from Ramu and its provider exports after user confirmation. A learned skill is turned off with skill_disable.",
        inputSchema: { id: z.string() },
      },
      ({ id }, extra) =>
        result(async () => {
          const skill = visible(id)
          if (kind(skill) === 'learned') throw new Error('A learned skill is turned off with skill_disable instead.')
          if (
            (await ask(
              `Remove ${skill.name} from Ramu and all provider exports?`,
              ['Remove', 'Cancel'],
              extra.signal,
            )) === 'Remove'
          )
            this.remove(id)
          return { removed: !this.learning.skills().some((s) => s.id === id) }
        }),
    )
    server.registerTool(
      'skill_disable',
      {
        description: 'Disable or enable a Ramu skill. Its instructions, source and files are kept.',
        inputSchema: { id: z.string(), disabled: z.boolean() },
      },
      ({ id, disabled }) =>
        result(() => {
          visible(id)
          return this.learning.control(id, disabled ? 'disable' : 'restore')
        }),
    )
    server.registerTool(
      'skill_move',
      {
        description: 'Move an installed external skill between this project and all projects, after user confirmation.',
        inputSchema: { id: z.string(), scope: z.enum(['user', 'project']) },
      },
      ({ id, scope }, extra) =>
        result(async () => {
          const skill = accessible(id)
          if (scope === 'project' && project === NO_PROJECT) throw new Error('Open a project first.')
          const approved =
            (await ask(`Move ${skill.name} to ${scope} scope?`, ['Move', 'Cancel'], extra.signal)) === 'Move'
          if (approved) this.move(id, scope === 'user' ? null : project)
          return { moved: approved }
        }),
    )
  }
}

function mergeCopyText(before: string, local: string, source: string) {
  const conflict = local !== before && source !== before && local !== source
  return { before, local, source, conflict, proposed: local === before ? source : local }
}
