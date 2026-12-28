import { z } from 'zod'
import { FINISHED_WORK_CHOICES } from '@ramu/shared/projectSettings'
import { sameValue, type SettingEdit, type SettingSchema, type SharedSetting } from '@ramu/shared/settingsCompatibility'
import { cleanLabel } from '@ramu/shared/text'
import type { FinishedWork } from '@ramu/shared/types'
import { finishedWorkChoice, setProjectFinishedWork } from '../workspace/finishedWork'
import type { Workspace } from '../workspace/workspace'

const PREFIX = 'repository.'

interface Row {
  key: string
  /** The row's title in Settings → Repositories, an English copy key. */
  title: string
  help: string
  schema: z.ZodType
  read(workspace: Workspace, id: string): unknown
  write(workspace: Workspace, id: string, value: unknown): void
}

const routing = (workspace: Workspace, id: string) => {
  const project = workspace.listProjects().find((entry) => entry.id === id)
  return { aliases: project?.aliases ?? [], description: project?.description ?? '' }
}

/** What an agent may change on one repository; its name, folder and removal stay with the person. */
const ROWS: readonly Row[] = [
  {
    key: 'finishedWork',
    title: 'Finished work',
    help: `What threads do with a finished code change. ${FINISHED_WORK_CHOICES.map(({ value, help }) => `${value}: ${help}`).join(' ')} null follows the default.`,
    schema: z.enum(['pull-request', 'branch']).nullable(),
    read: finishedWorkChoice,
    write: (workspace, id, value) => setProjectFinishedWork(workspace, id, value as FinishedWork | null),
  },
  {
    key: 'aliases',
    title: 'Other names',
    help: 'Other names for the repository, which Choose for me reads when it picks where a message goes.',
    schema: z.array(z.string().trim().min(1).max(80)).max(8),
    read: (workspace, id) => routing(workspace, id).aliases,
    write: (workspace, id, value) =>
      void workspace.setProjectRouting(id, value as string[], routing(workspace, id).description),
  },
  {
    key: 'description',
    title: 'What it is for',
    help: 'What the repository is for, which Choose for me reads when it picks where a message goes.',
    schema: z.string().trim().max(280),
    read: (workspace, id) => routing(workspace, id).description,
    write: (workspace, id, value) =>
      void workspace.setProjectRouting(id, routing(workspace, id).aliases, value as string),
  },
]

/** The settings of one repository as agents name them: `repository.<id>.finishedWork`, beside the host's own rows. */
export class RepositorySettings {
  constructor(private readonly workspace: Workspace) {}

  /** The repository a path belongs to; null for one of the host's own settings. */
  static owner(path: string): string | null {
    return path.startsWith(PREFIX) ? path.slice(PREFIX.length, path.lastIndexOf('.')) : null
  }

  /** What a path names, or null when it names nothing here. */
  entry(path: string): { id: string; repository: string; row: Row } | null {
    const id = RepositorySettings.owner(path)
    const row = ROWS.find(({ key }) => path === `${PREFIX}${id}.${key}`)
    const project = row && this.workspace.listProjects().find((entry) => entry.id === id)
    return row && project ? { id: project.id, repository: project.name, row } : null
  }

  /** A value as it is kept, so a later Undo compares like with like; one its row does not take is left as it is. */
  kept(path: string, value: unknown): unknown {
    const parsed = this.entry(path)?.row.schema.safeParse(value)
    if (!parsed?.success) return value
    return Array.isArray(parsed.data)
      ? [...new Set((parsed.data as string[]).map((name) => cleanLabel(name)))]
      : parsed.data
  }

  settings(ids = this.workspace.listProjects().map(({ id }) => id)): SharedSetting[] {
    return ids.flatMap((id) =>
      ROWS.map((row) => ({
        path: `${PREFIX}${id}.${row.key}`,
        schema: z.toJSONSchema(row.schema) as SettingSchema,
        value: row.read(this.workspace, id),
        agentMayChange: true,
      })),
    )
  }

  /** Refuses a value its row does not take, or a row changed since `before` was read. */
  check(edits: readonly SettingEdit[]): void {
    for (const { path, before, value } of edits) {
      const found = this.entry(path)
      if (!found) throw new Error(`There is no setting “${path}”.`)
      const parsed = found.row.schema.safeParse(value)
      if (!parsed.success)
        throw new Error(`“${found.row.title}” does not take that value: ${z.prettifyError(parsed.error)}`)
      if (!sameValue(found.row.read(this.workspace, found.id), before))
        throw new Error(`“${found.row.title}” changed since. Read it again.`)
    }
  }

  save(edits: readonly SettingEdit[]): void {
    this.check(edits)
    for (const { path, value } of edits) {
      const { id, row } = this.entry(path)!
      row.write(this.workspace, id, row.schema.parse(value))
    }
  }
}
