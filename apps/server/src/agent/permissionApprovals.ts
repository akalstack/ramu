import { matchesCommand } from './permissionCommands'
export { commandPatterns, matchesCommand } from './permissionCommands'
import { AUTO_COMMAND_DEFAULTS, matchesAutoCommandRule } from './autoCommandRules'
import { createHash } from 'node:crypto'
import {
  NO_PROJECT,
  type AgentProvider,
  type PermissionRemoval,
  type SavedPermissionRule,
  type PermissionScope,
} from '@ramu/shared/types'
import { savedToolCall } from '@ramu/shared/toolNames'
import type { Db } from '../db'

/**
 * Match complete inputs, not truncated display text or a broad tool-name allowlist. A Ramu tool that was renamed keeps
 * the key it had, so a rule saved for its old name still covers it.
 */
export function permissionKey(tool: string, input: unknown): string {
  const stable = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(stable)
      : value && typeof value === 'object'
        ? Object.fromEntries(
            Object.entries(value)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([key, item]) => [key, stable(item)]),
          )
        : value
  const saved = savedToolCall(tool, input)
  return createHash('sha256')
    .update(JSON.stringify([saved.tool, stable(saved.input)]))
    .digest('hex')
}

const destinationAction = (destinationKey: string) =>
  `destination:${createHash('sha256').update(destinationKey).digest('hex')}`

/** Ramu-owned approvals are scoped to this installation's user, optionally one project. */
export class PermissionApprovals {
  constructor(private db: Db) {}
  ensureAntigravityDefaults(): void {
    // Set up once per profile, so a predefined rule the person removes stays removed.
    const marker = 'permission-defaults:v2:antigravity-auto'
    if (this.db.prepare('SELECT 1 FROM app_state WHERE key = ?').get(marker)) return
    this.db.exec('SAVEPOINT permission_defaults')
    try {
      for (const rule of AUTO_COMMAND_DEFAULTS)
        this.remember('antigravity', `builtin:${rule.id}`, 'user', undefined, {
          ...rule,
          builtin: rule.id,
          autoOnly: true,
        })
      this.db.prepare('INSERT INTO app_state (key, value) VALUES (?, ?)').run(marker, 'initialized')
      this.db.exec('RELEASE permission_defaults')
    } catch (error) {
      this.db.exec('ROLLBACK TO permission_defaults; RELEASE permission_defaults')
      throw error
    }
  }
  clear(removal: PermissionRemoval = { scope: 'all' }, { includeBuiltins = true } = {}): void {
    if (removal.scope === 'project' && !removal.projectId) throw new Error('Choose a repository.')
    for (const rule of this.list()) {
      if (!includeBuiltins && rule.builtin) continue
      if (
        removal.scope === 'all' ||
        (rule.scope === removal.scope && (removal.scope !== 'project' || rule.projectId === removal.projectId)) ||
        (removal.scope === 'projects' && rule.scope === 'project')
      )
        this.remove(rule.id)
    }
  }
  list(): SavedPermissionRule[] {
    const rows = this.db
      .prepare("SELECT key, value FROM app_state WHERE key LIKE 'permission-approval:v1:%'")
      .all() as { key: string; value: string }[]
    return rows.flatMap(({ key, value }) => {
      try {
        const [provider, , scope, projectId] = JSON.parse(key.slice('permission-approval:v1:'.length))
        const meta = JSON.parse(value)
        const project = projectId
          ? (this.db.prepare('SELECT name FROM projects WHERE id = ?').get(projectId) as { name: string } | undefined)
          : undefined
        return [
          {
            id: key,
            provider,
            scope,
            ...(projectId ? { projectId, projectName: project?.name ?? projectId } : {}),
            label: meta.label,
            pattern: meta.pattern,
            behavior: meta.behavior,
            autoOnly: meta.autoOnly,
            builtin: meta.builtin,
            ...(meta.destination ? { destination: true as const } : {}),
            createdAt: meta.createdAt,
          },
        ]
      } catch {
        return []
      }
    })
  }
  listSaved(): SavedPermissionRule[] {
    return this.list().filter((rule) => !rule.builtin)
  }
  removeSaved(id: string): void {
    if (this.list().some((rule) => rule.id === id && rule.builtin))
      throw new Error('Predefined Auto rules are managed by Ramu.')
    this.remove(id)
  }
  remove(id: string): void {
    if (!id.startsWith('permission-approval:v1:')) throw new Error('Invalid approval rule.')
    this.db.prepare('DELETE FROM app_state WHERE key = ?').run(id)
  }
  find(
    provider: AgentProvider,
    action: string,
    project?: string,
    command?: string,
    access?: 'edits' | 'auto' | 'full',
  ): SavedPermissionRule | undefined {
    const rules = this.list().filter(
      (rule) =>
        rule.provider === provider &&
        (rule.scope === 'user' || rule.projectId === project) &&
        (!rule.autoOnly || access === 'auto'),
    )
    const matches = (rule: SavedPermissionRule) =>
      rule.builtin
        ? !!command && matchesAutoCommandRule(rule.builtin, command)
        : rule.id === this.key(provider, action, rule.scope, project) ||
          (!!rule.pattern && matchesCommand(rule.pattern, command))
    return (
      rules.find((rule) => rule.behavior === 'ask' && matches(rule)) ??
      rules.find((rule) => rule.scope === 'project' && matches(rule)) ??
      rules.find(matches)
    )
  }
  project(taskId: string): string | undefined {
    const row = this.db.prepare('SELECT project_id FROM tasks WHERE id = ?').get(taskId) as
      { project_id: string } | undefined
    return row?.project_id && row.project_id !== NO_PROJECT ? row.project_id : undefined
  }
  private key(
    provider: AgentProvider,
    action: string,
    scope: Exclude<PermissionScope, 'once' | 'thread' | 'server'>,
    project?: string,
  ) {
    if (scope === 'project' && !project) throw new Error('Choose a repository to save a repository approval.')
    return `permission-approval:v1:${JSON.stringify([provider, action, scope, scope === 'project' ? project : null])}`
  }
  remember(
    provider: AgentProvider,
    action: string,
    scope: Exclude<PermissionScope, 'once' | 'thread' | 'server'>,
    project?: string,
    metadata?: {
      label: string
      pattern?: string
      behavior?: 'allow' | 'ask'
      autoOnly?: boolean
      builtin?: string
      destination?: true
    },
  ): string {
    const id = this.key(
      provider,
      metadata?.builtin
        ? `builtin:${metadata.builtin}`
        : metadata?.pattern
          ? permissionKey('command-prefix', metadata.pattern)
          : action,
      scope,
      project,
    )
    this.db
      .prepare('INSERT OR REPLACE INTO app_state (key, value) VALUES (?, ?)')
      .run(id, JSON.stringify({ createdAt: Date.now(), ...metadata }))
    return id
  }
  /**
   * Always allow an outward action's exact destination: its kind, where it goes and every recipient. Saved with the
   * other approvals, so Settings lists it and Remove takes it back, and it applies whichever provider runs the thread.
   */
  rememberDestination(provider: AgentProvider, destinationKey: string, label: string): string {
    return this.remember(provider, destinationAction(destinationKey), 'user', undefined, { label, destination: true })
  }
  /** The saved rule that always allows this exact destination, if any. */
  destinationRule(destinationKey: string): SavedPermissionRule | undefined {
    const action = destinationAction(destinationKey)
    return this.list().find((rule) => {
      if (!rule.destination) return false
      try {
        return JSON.parse(rule.id.slice('permission-approval:v1:'.length))[1] === action
      } catch {
        return false
      }
    })
  }
  match(
    provider: AgentProvider,
    action: string,
    project?: string,
  ): Exclude<PermissionScope, 'once' | 'thread' | 'server'> | undefined {
    for (const scope of ['project', 'user'] as const) {
      if (scope === 'project' && !project) continue
      if (this.db.prepare('SELECT 1 FROM app_state WHERE key = ?').get(this.key(provider, action, scope, project)))
        return scope
    }
    return undefined
  }
  forget(
    provider: AgentProvider,
    action: string,
    scope: Exclude<PermissionScope, 'once' | 'thread' | 'server'>,
    project?: string,
  ): void {
    this.db.prepare('DELETE FROM app_state WHERE key = ?').run(this.key(provider, action, scope, project))
  }
}
