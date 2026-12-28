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
  type SkillHelper,
} from '@ramu/shared/types'
import { AGENT_PROVIDERS } from '@ramu/shared/providers/providers'
import type { ToolAuditFile, ToolCleanup } from '@ramu/shared/toolAudit'
import { SKILL_LEARNING_RULE, type LearningService } from './learning'
import { REPOSITORY_INPUT, type RepositoryReach } from '../workspace/agentRepositories'
import type { Workspace } from '../workspace/workspace'
import type { AgentService } from '../agent'
import { ensureToolsOnPath, findExecutable } from '../providers/providerBinaries'
import {
  checkedSkillHelper,
  helperFields,
  readSkillFolder,
  skillHelperFrontmatter,
  skillMetadata,
  textSkillFiles,
  withSkillFiles,
} from './skillFiles'
import {
  isScriptFile,
  SKILL_FILES_RULE,
  skillRemovedFilesSchema,
  skillTextFilesSchema,
  type SkillFiles,
  type SkillTextFile,
} from '@ramu/shared/skillBundle'
import { agentSettings } from '../ipc/schemas'
import { toolKey } from '@ramu/shared/toolSync'
import { setToolAvailability } from '../toolSync'
import { containsSecret } from '@ramu/shared/secrets'
import { hasSkillTrigger, SKILL_TRIGGER_RULE } from '@ramu/shared/skillTriggers'
import { codeFence, markdownDiff } from '@ramu/shared/review/lineDiff'

export const SKILLS_CLI_VERSION = '1.7.2'

// Refused before the person is asked, so the agent rewrites it and the approval card shows a description that works.
const weakTrigger = `This description says what the skill does but not when to use it, so agents would rarely pick it up on their own. ${SKILL_TRIGGER_RULE}`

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
const repositoryInput = z.string().trim().min(1).max(200).optional().describe(REPOSITORY_INPUT)
type AuthoredSkillInput = {
  name: string
  description: string
  content: string
  projectId: string | null
  /** Supporting files to write beside SKILL.md. */
  files?: SkillFiles
} & SkillHelper
type Staged = {
  preview: SkillInstallPreview
  files: Record<string, string>
  executable: string[]
  expires: number
  expectedRevision?: number
  owner?: string
}

export class ExternalSkills {
  private staged = new Map<string, Staged>()
  /** Called after a skill is kept on all hosts, so connected devices send it to the others for review. */
  toolsChanged?: () => void
  /** The repositories a session's skill tools may name, and those they work on unasked. */
  reach: (sessionId: string) => RepositoryReach = () => {
    throw new Error('The repositories of this thread are not known yet.')
  }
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
    if (input.projectId === NO_PROJECT) throw new Error('Choose a repository or use user scope.')
    if (input.projectId && !this.workspace.listProjects().some((p) => p.id === input.projectId))
      throw new Error('Unknown repository.')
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
      const { markdown, files, scripts, executable } = readSkillFolder(folder),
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
        executable,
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
    const executable = staged.executable.filter((path) => path in files)
    const old = preview.updatingId ? this.installed(preview.updatingId) : undefined
    if (old && old.revision !== staged.expectedRevision)
      throw new Error('Skill changed while awaiting approval. Preview it again.')
    const projectId = old || options.projectId === undefined ? preview.projectId : options.projectId
    if (projectId === NO_PROJECT) throw new Error('Choose a repository or use user scope.')
    if (projectId && !this.workspace.listProjects().some((p) => p.id === projectId))
      throw new Error('Unknown repository.')
    const chosen = options.providers && AGENT_PROVIDERS.filter((provider) => options.providers!.includes(provider))
    if (chosen && !chosen.length) throw new Error('Choose at least one agent to use it.')
    const providers = old ? old.providers : chosen && chosen.length < AGENT_PROVIDERS.length ? chosen : undefined
    if (this.learning.skills().some((s) => s.name === preview.name && s.projectId === projectId && s.id !== old?.id))
      throw new Error('A skill with this name already exists in that scope.')
    const { content, metadata } = skillMetadata(preview.markdown),
      now = Date.now()
    // A new install runs as its SKILL.md asks; an update keeps how the person set it to run, as it keeps its agents.
    const helper = old ? helperFields(old) : skillHelperFrontmatter(metadata)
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
        ...(executable.length ? { executable } : {}),
      },
      ...(providers ? { providers } : {}),
      ...helper,
    }
    this.learning.write(skill)
    this.staged.delete(id)
    return skill
  }
  private checkName(name: string, projectId: string | null, except?: string) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) || name.length > 64)
      throw new Error('A skill name is short, lowercase and uses hyphens, like review-checklist.')
    if (projectId && !this.workspace.listProjects().some((p) => p.id === projectId))
      throw new Error('Unknown repository.')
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
    const bundle = withSkillFiles(extras.bundle, { name: input.name, description }, { set: input.files })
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
      ...helperFields(input),
      ...extras,
      ...(bundle ? { bundle } : {}),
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
      {
        name: chosen,
        description: source.description,
        content: source.content,
        projectId: source.projectId,
        ...helperFields(source),
      },
      {
        copiedFrom: { id: source.id, revision: source.revision },
        ...(source.providers ? { providers: [...source.providers] } : {}),
        ...(bundle
          ? {
              bundle: {
                markdown: bundle.markdown,
                files: { ...bundle.files },
                ...(bundle.executable ? { executable: [...bundle.executable] } : {}),
              },
            }
          : {}),
      },
    )
  }

  /** Saves a new revision of a skill the person created or copied, refusing if it changed since they opened it. */
  edit(
    id: string,
    changes: {
      description?: string
      content?: string
      helper?: SkillHelper
      files?: SkillFiles
      removeFiles?: readonly string[]
      /** Drop every supporting file not in `files`, as when another host's version replaces this one. */
      replaceFiles?: boolean
    },
    expectedRevision: number,
  ): ManagedSkill {
    const skill = this.authored(id)
    if (skill.revision !== expectedRevision)
      throw new Error('This skill changed since you opened it. Reload and try again.')
    const description = (changes.description ?? skill.description).trim()
    const content = (changes.content ?? skill.content).trim()
    if (!description || description.length > 4000)
      throw new Error('Describe when to use the skill in 1 to 4000 characters.')
    if (!content || content.length > 24_000) throw new Error('Instructions must be 1 to 24,000 characters.')
    const bundle = withSkillFiles(
      skill.bundle,
      { name: skill.name, description },
      { set: changes.files, remove: changes.removeFiles, replace: changes.replaceFiles },
    )
    const { model: _model, effort: _effort, readOnly: _readOnly, ...rest } = skill
    const next: ManagedSkill = {
      ...(changes.helper ? { ...rest, ...helperFields(changes.helper) } : skill),
      ...(bundle ? { bundle } : {}),
      description,
      content,
      revision: skill.revision + 1,
      updatedAt: Date.now(),
    }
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
    const marked = new Set([...(local?.executable ?? []), ...(incoming?.executable ?? [])])
    const executable = Object.keys(files).filter((path) => marked.has(path))
    return {
      bundle: markdown ? { markdown, files, ...(executable.length ? { executable } : {}) } : undefined,
      changes,
    }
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
    if (projectId && !this.workspace.listProjects().some((p) => p.id === projectId))
      throw new Error('Unknown repository.')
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
    const reach = () => this.reach(sessionId)
    /**
     * Whose repository skills a call sees: the one it names, else this thread's own or the project's Context's. A skill
     * learned in a repository of an identity is kept for all of that identity's, so it comes with them.
     */
    const homes = (repository?: string) =>
      (repository ? [reach().named(repository)] : reach().usual).flatMap(({ id }) => {
        const identity = this.learning.identityOf(id)
        return identity ? [id, `identity:${identity}`] : [id]
      })
    const reached = (skill: ManagedSkill, repository?: string) => {
      if (skill.projectId && !homes(repository).includes(skill.projectId))
        throw new Error('Skill belongs to another repository. Name that repository with repository.')
      return skill
    }
    const nameOf = (id: string) => this.workspace.listProjects().find((project) => project.id === id)?.name ?? id
    /** Where a new skill is kept: null for all repositories, else the one repository; undefined when cancelled. */
    const placeOf = async (
      { scope, repository }: { scope?: 'user' | 'repository' | undefined; repository?: string | undefined },
      signal: AbortSignal,
    ): Promise<string | null | undefined> => {
      if (scope === 'user') return null
      // A project with no Context, or with several repositories in it, names the one it means.
      if (scope === 'repository' || repository) return reach().one(repository).id
      const { own, usual } = reach()
      const here = own ? 'This repository' : usual.length === 1 ? `Only ${usual[0]!.name}` : null
      const choice = await ask(
        'Where should this skill be available?',
        [...(here ? [here] : []), 'All repositories', 'Cancel'],
        signal,
      )
      if (choice === 'Cancel') return undefined
      if (choice === 'All repositories') return null
      if (!here || choice !== here) throw new Error('Choose user or repository scope explicitly.')
      return usual[0]!.id
    }
    const accessible = (id: string, repository?: string) => reached(this.installed(id), repository)
    // Every Ramu skill this thread can use: installed, the person's own and learned ones.
    const visible = (id: string, repository?: string) => {
      const skill = this.learning.skills().find((s) => s.id === id)
      if (!skill) throw new Error('Unknown skill. Use skill_find to see the skills.')
      return reached(skill, repository)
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
    // Every program a skill brings is read before it is installed; a very long one is named with its size.
    const scriptsShown = (preview: SkillInstallPreview) => {
      let room = 64_000
      return preview.files
        .filter((file) => file.script && file.path !== 'SKILL.md')
        .map((file) => {
          const text = this.fileText({ stageId: preview.id }, file.path, sessionId)
          if (text === null || text.length > room)
            return `**\`${file.path}\`**: ${file.bytes} B, too long or binary to show here.`
          room -= text.length
          return `**\`${file.path}\`**\n\n${codeFence(text)}`
        })
    }
    // What a change to a skill's supporting files does, for the person to read before it is saved.
    const filesShown = (
      before: Record<string, string> | undefined,
      files: SkillTextFile[] = [],
      removed: string[] = [],
    ) => [
      ...files.flatMap((file) => {
        const old = before?.[file.path]
        const prior = old === undefined ? null : Buffer.from(old, 'base64').toString('utf8')
        if (prior === file.content) return []
        const label = `**\`${file.path}\`**${isScriptFile(file.path, file.content) ? ' (a script; Ramu does not run it)' : ''}`
        return [`${label}\n\n${prior === null ? codeFence(file.content) : markdownDiff(prior, file.content)}`]
      }),
      ...removed.map((path) => `Removes \`${path}\``),
    ]
    const approve = async (preview: SkillInstallPreview, signal?: AbortSignal, everywhere = false) => {
      try {
        if (
          (await ask(
            `Install the skill ${preview.name}?`,
            ['Install', 'Cancel'],
            signal,
            [
              preview.description,
              `**Source:** ${preview.source}  \n**Scope:** ${preview.projectId ? 'this repository' : 'all repositories'}${everywhere ? '  \nAlso on all your hosts: each one reviews it there.' : ''}`,
              `**Files:**\n\n${preview.files.map((f) => `- \`${f.path}\`${f.script ? ' (a script: copied, Ramu does not run it)' : ''}`).join('\n')}`,
              `**Changes:** \`${JSON.stringify(preview.changes)}\``,
              ...scriptsShown(preview),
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
          repositoryId: skill.projectId,
          status: skill.status,
          source: skill.installation!.source,
          files: Object.keys(skill.installation!.files),
        }
      } finally {
        this.cancel(preview.id, sessionId)
      }
    }
    // Where a skill's supporting files are, so relative paths in its instructions can be read or run.
    const skillFiles = (skill: ManagedSkill) => {
      const bundle = skill.installation ?? skill.bundle
      return bundle ? { files: Object.keys(bundle.files), folder: this.learning.folder(skill) } : {}
    }
    const brief = (s: ManagedSkill) => ({
      id: s.id,
      name: s.name,
      kind: kind(s),
      description: s.description,
      repositoryId: s.projectId,
      ...(s.projectId && !s.projectId.startsWith('identity:') ? { repository: nameOf(s.projectId) } : {}),
      status: s.status,
      revision: s.revision,
      ...(s.installation ? { source: s.installation.source } : {}),
      ...helperFields(s),
    })
    // How a skill runs when a message names it with @ and its name, checked against this host's models.
    const helperInput = {
      model: z
        .string()
        .trim()
        .min(1)
        .max(120)
        .optional()
        .describe(
          'As a helper (@ and its name): a model handle from agent_models to run on; "inherit" runs on the asking thread\'s.',
        ),
      effort: z
        .enum([...agentSettings.shape.effort.unwrap().options, 'inherit'])
        .optional()
        .describe('As a helper: an effort that model takes; "inherit" keeps the asking thread\'s.'),
      readOnly: z
        .boolean()
        .optional()
        .describe('As a helper: true when it only reads and changes nothing, such as a reviewer; false lifts it.'),
    }
    const checkHelper = async (input: { model?: string; effort?: string; readOnly?: boolean }) =>
      checkedSkillHelper(
        input,
        input.model && input.model.toLowerCase() !== 'inherit'
          ? (await agents.catalog()).flatMap((catalog) => catalog.models)
          : [],
      )
    const helperLine = (helper: SkillHelper) =>
      `**Runs as a helper on:** ${helper.model ?? "the asking thread's model"}${helper.effort ? `, ${helper.effort} effort` : ''}${helper.readOnly ? ', read-only' : ''}`
    server.registerTool(
      'skill_find',
      {
        description:
          'Find skills. With no input, list the Ramu skills available to this repository (in a project, to those in its Context; repository names another): installed ones, the person\'s own ("yours") and those learned from threads, with scope, status and revision. With query, list the matching ones and also search the skills.sh catalog for external skills to install (needs npx; installs nothing). With id, read one in full: its instructions, scope and revision, and for an installed skill its source and files.',
        inputSchema: {
          query: z
            .string()
            .trim()
            .min(1)
            .max(300)
            .refine((s) => !s.startsWith('-'))
            .optional(),
          id: z.string().min(1).max(200).optional().describe('A skill ID from the list, to read that skill in full.'),
          limit: z.number().int().min(1).max(100).optional().describe('The most Ramu skills; more counts the rest.'),
          catalog: z.boolean().optional().describe('false skips the skills.sh search.'),
          repository: repositoryInput,
        },
      },
      ({ query, id, limit, catalog: searchCatalog, repository }) =>
        result(async () => {
          if (id) {
            const skill = visible(id, repository)
            return {
              ...brief(skill),
              content: skill.content,
              ...(skill.installation ? { markdown: skill.installation.markdown } : {}),
              ...skillFiles(skill),
            }
          }
          const words = query?.toLowerCase()
          const here = homes(repository)
          const skills = this.learning
            .skills()
            .filter(
              (s) =>
                s.status !== 'archived' &&
                (!s.projectId || here.includes(s.projectId)) &&
                (!words || `${s.name}\n${s.description}`.toLowerCase().includes(words)),
            )
            .map(brief)
          const listed = {
            skills: skills.slice(0, limit),
            ...(limit && skills.length > limit ? { more: skills.length - limit } : {}),
          }
          if (!query || searchCatalog === false) return listed
          // The catalog needs npx and the network; Ramu's own skills still answer without them.
          const catalog = await this.find(query).then(
            (text) => ({ catalog: text }),
            (e: unknown) => ({ catalogError: e instanceof Error ? e.message : String(e) }),
          )
          return { ...listed, ...catalog }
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
          scope: z.enum(['user', 'repository']).optional(),
          repository: repositoryInput,
          hosts: z
            .enum(['this', 'all'])
            .optional()
            .describe('"all" when the person asked for it on all their hosts; only for skills for all repositories.'),
        },
      },
      (input, extra) =>
        result(async () => {
          const projectId = await placeOf(input, extra.signal)
          if (projectId === undefined) return { cancelled: true }
          if (input.hosts === 'all' && projectId)
            throw new Error('Only skills for all repositories can be kept on all hosts.')
          return approve(
            await this.stage(
              {
                source: input.source.startsWith('.') ? resolve(agents.get(sessionId).cwd, input.source) : input.source,
                skill: input.skill,
                projectId,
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
          'Write a new skill of the person\'s own, when they asked for one ("save this as a skill"): a name, when to use it, and the instructions. A skill is a procedure of several steps that will recur; a single fact or preference belongs in memory (memory_save). Check skill_find first: when a skill covers the same task, change it with skill_update instead of writing a near-duplicate. Ask the user scope when omitted, then show the text and wait for user approval. Agents never change it on their own; change it later with skill_update. What you learned yourself goes through skill_update with fix instead. For a skill that exists elsewhere use skill_install. A message or brief line starting with @ and the skill\'s name runs it as a helper: model, effort and readOnly say how (as the person asked, such as "a reviewer on Opus that only reads"); left out, the helper follows the asking thread.',
        inputSchema: {
          name: z
            .string()
            .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
            .max(64)
            .describe('Lowercase words joined by hyphens, such as review-checklist.'),
          description: z.string().trim().min(1).max(1000).describe(SKILL_TRIGGER_RULE),
          content: z.string().trim().min(1).max(8000).describe('The instructions, as Markdown without frontmatter.'),
          files: skillTextFilesSchema.optional().describe(SKILL_FILES_RULE),
          scope: z.enum(['user', 'repository']).optional(),
          repository: repositoryInput,
          ...helperInput,
        },
      },
      ({ model, effort, readOnly, files, scope, repository, ...input }, extra) =>
        result(async () => {
          if (containsSecret(`${input.description}\n${input.content}`))
            throw new Error('This looks like a credential; never store secrets in a skill.')
          if (!hasSkillTrigger(input.description)) throw new Error(weakTrigger)
          const helper = await checkHelper({ model, effort, readOnly })
          const projectId = await placeOf({ scope, repository }, extra.signal)
          if (projectId === undefined) return { cancelled: true }
          // Refuse a bad or taken name, or a file that cannot be saved, before the person is asked to read them.
          this.checkName(input.name, projectId)
          const supporting = files?.length ? textSkillFiles(files) : undefined
          withSkillFiles(undefined, input, { set: supporting })
          if (
            (await ask(
              `Add the skill ${input.name}?`,
              ['Add', 'Cancel'],
              extra.signal,
              [
                `**When to use:** ${input.description}  \n**Scope:** ${projectId ? (projectId === reach().own?.id ? 'this repository' : nameOf(projectId)) : 'all repositories'}${Object.keys(helper).length ? `  \n${helperLine(helper)}` : ''}`,
                codeFence(input.content, 'markdown'),
                ...filesShown(undefined, files),
              ].join('\n\n'),
            )) !== 'Add'
          )
            return { cancelled: true }
          const skill = this.create({ ...input, projectId, files: supporting, ...helper })
          return {
            id: skill.id,
            name: skill.name,
            description: skill.description,
            repositoryId: skill.projectId,
            status: skill.status,
            ...helperFields(skill),
          }
        }),
    )
    server.registerTool(
      'skill_update',
      {
        description: `Change a Ramu skill by ID (from skill_find), one way per call. New instructions or when-to-use description, when the person asked for the change: shows the new text and waits for their approval; a skill of their own is changed in place, an installed or learned skill is saved as their own copy, so its source or a later fix never overwrites the change. ${SKILL_LEARNING_RULE} fromSource: bring an installed skill up to date from its source, showing the changed files for approval. scope: move an installed skill between one repository and all repositories, after the person confirms. model, effort and readOnly change how the skill runs as a helper when a message names it with @ and its name, on the skill itself, after the person approves; they may come with new text. Never edit SKILL.md files in Ramu's data folder directly.`,
        inputSchema: {
          id: z
            .string()
            .min(1)
            .max(200)
            .optional()
            .describe('The skill to change. Left out only to save a new learned skill.'),
          name: z
            .string()
            .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
            .max(64)
            .optional()
            .describe(
              'With fix and no id: the new learned skill, named for the kind of task, such as release-desktop-app.',
            ),
          description: z.string().trim().min(1).max(1000).optional().describe(SKILL_TRIGGER_RULE),
          content: z
            .string()
            .trim()
            .min(1)
            .max(24_000)
            .optional()
            .describe('The full new instructions, as Markdown without frontmatter.'),
          files: skillTextFilesSchema
            .optional()
            .describe(`Supporting files to add or replace, whole; others are kept. ${SKILL_FILES_RULE}`),
          removeFiles: skillRemovedFilesSchema.optional().describe('Paths of supporting files to delete.'),
          expectedRevision: z
            .number()
            .int()
            .positive()
            .optional()
            .describe('The revision you read with skill_find; required with fix.'),
          fix: z
            .boolean()
            .optional()
            .describe(
              'true to save what you learned: with id, content, reason and expectedRevision to correct a learned skill; with name, description, content and reason for a new one.',
            ),
          reason: z
            .string()
            .trim()
            .min(1)
            .max(500)
            .optional()
            .describe(
              'With fix: what in this thread shows it, such as the step that went wrong and what worked instead.',
            ),
          fromSource: z.boolean().optional().describe('true to update an installed skill from its source.'),
          scope: z
            .enum(['user', 'repository'])
            .optional()
            .describe('Move an installed skill: user for all repositories, repository for one of them.'),
          repository: repositoryInput,
          ...helperInput,
        },
      },
      (
        {
          id,
          name,
          description,
          content,
          files,
          removeFiles,
          expectedRevision,
          fix,
          reason,
          fromSource,
          scope,
          repository,
          model,
          effort,
          readOnly,
        },
        extra,
      ) =>
        result(async () => {
          const helperAsked = model !== undefined || effort !== undefined || readOnly !== undefined
          if (description !== undefined && !hasSkillTrigger(description)) throw new Error(weakTrigger)
          const filesAsked = !!files?.length || !!removeFiles?.length
          const ways = [
            !!fix,
            !!fromSource,
            scope !== undefined,
            !fix && ((description ?? content) !== undefined || helperAsked || filesAsked),
          ]
          if (ways.filter(Boolean).length !== 1 || (helperAsked && (fix || fromSource)) || (filesAsked && fromSource))
            throw new Error('Make one change per call: new text or how it runs as a helper, fix, fromSource or scope.')
          if (name !== undefined && (id !== undefined || !fix))
            throw new Error('name is only for a new learned skill, with fix and no id.')
          if (fix) {
            if (!content || !reason) throw new Error('Saving a learned skill needs its whole content and the reason.')
            if (content.length > 12_000) throw new Error('Learned skills hold at most 12000 characters.')
            if (description && description.length > 500)
              throw new Error('Keep the when-to-use description within 500 characters.')
            if (id === undefined) {
              if (!name || !description)
                throw new Error(
                  'Name the learned skill to correct by id, or give a name and description for a new one.',
                )
              if (removeFiles?.length) throw new Error('A new skill has no files to remove.')
              return this.learning.learnSkill(sessionId, { name, description, content, reason, files })
            }
            if (expectedRevision === undefined)
              throw new Error('Pass the revision you read with skill_find as expectedRevision.')
            visible(id, repository)
            return this.learning.improveInUse(sessionId, {
              id,
              expectedRevision,
              content,
              description,
              reason,
              files,
              removeFiles,
            })
          }
          if (id === undefined) throw new Error('Name the skill to change by id (from skill_find).')
          if (fromSource) {
            accessible(id, repository)
            return approve(await this.update(id, sessionId), extra.signal)
          }
          if (scope) {
            const skill = accessible(id, scope === 'user' ? repository : undefined)
            const target = scope === 'user' ? null : reach().one(repository)
            const approved =
              (await ask(
                target && target.id !== reach().own?.id
                  ? `Move ${skill.name} to ${target.name}?`
                  : `Move ${skill.name} to ${scope === 'user' ? 'all repositories' : 'this repository'}?`,
                ['Move', 'Cancel'],
                extra.signal,
              )) === 'Move'
            if (approved) this.move(id, target?.id ?? null)
            return { moved: approved }
          }
          if (containsSecret(`${description ?? ''}\n${content ?? ''}`))
            throw new Error('This looks like a credential; never store secrets in a skill.')
          const skill = visible(id, repository)
          if (expectedRevision !== undefined && expectedRevision !== skill.revision)
            throw new Error(`The skill changed (now revision ${skill.revision}); read it again with skill_find.`)
          const helper = helperAsked
            ? await checkHelper({
                model: model ?? skill.model,
                effort: effort ?? skill.effort,
                readOnly: readOnly ?? skill.readOnly,
              })
            : undefined
          // How a skill runs as a helper is the person's setting on it, which a source update or learning keeps, so
          // it changes on the skill itself rather than on a copy.
          if (helper && description === undefined && content === undefined && !filesAsked) {
            if (
              (await ask(
                `Change how ${skill.name} runs as a helper?`,
                ['Save', 'Cancel'],
                extra.signal,
                helperLine(helper),
              )) === 'Cancel'
            )
              return { cancelled: true }
            this.learning.setHelper(skill.id, helper)
            return { id: skill.id, name: skill.name, revision: skill.revision + 1, ...helper }
          }
          const own = kind(skill) === 'yours'
          const current = skill.installation ?? skill.bundle
          const supporting = files?.length ? textSkillFiles(files) : undefined
          withSkillFiles(current, skill, { set: supporting, remove: removeFiles })
          // Only what changes, so a long skill is reviewed by its changed lines rather than read again in full.
          const shown = [
            description !== undefined && description.trim() !== skill.description.trim()
              ? `**When to use**\n\n${markdownDiff(skill.description, description)}`
              : null,
            content !== undefined && content.trim() !== skill.content.trim()
              ? `**Instructions**\n\n${markdownDiff(skill.content, content)}`
              : null,
            helper ? helperLine(helper) : null,
            ...filesShown(current?.files, files, removeFiles),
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
          const next = this.edit(
            target.id,
            { description, content, helper, files: supporting, removeFiles },
            target.revision,
          )
          return {
            id: next.id,
            name: next.name,
            revision: next.revision,
            ...helperFields(next),
            ...(own ? {} : { copiedFrom: skill.id }),
          }
        }),
    )
    server.registerTool(
      'skill_remove',
      {
        description:
          "Remove an installed skill or one of the person's own from Ramu and its provider exports after the person confirms. disable: true turns a skill off instead, keeping its instructions, source and files; a learned skill can only be turned off. The person turns a skill back on in Settings.",
        inputSchema: {
          id: z.string().min(1).max(200),
          disable: z.boolean().optional().describe('true to turn the skill off instead of removing it.'),
          repository: repositoryInput,
        },
      },
      ({ id, disable, repository }, extra) =>
        result(async () => {
          const skill = visible(id, repository)
          if (disable) {
            this.learning.control(id, 'disable')
            return { disabled: true }
          }
          if (kind(skill) === 'learned') throw new Error('A learned skill is turned off with disable: true instead.')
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
  }
}

function mergeCopyText(before: string, local: string, source: string) {
  const conflict = local !== before && source !== before && local !== source
  return { before, local, source, conflict, proposed: local === before ? source : local }
}
