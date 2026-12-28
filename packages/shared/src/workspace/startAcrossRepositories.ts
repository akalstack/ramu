import type { RamuBridge } from '../api'
import { withHiddenContext } from '../chat/visibleMessage'
import { threadIdentity, type IdentitySnapshot } from '../identities'
import type { AgentSettings, Attachment, FileContext, Task } from '../types'
import { resolveCheckoutMode } from '../workspaceDefaults'

export type Invoke = RamuBridge['invoke']

/** A repository Choose for me picked, on the host that has it. */
export interface ChosenRepository {
  host: string
  id: string
  name: string
}

/** Why repositories that need changes together do not start as one project by themselves. */
export type NotTogether = 'hosts' | 'identities' | 'off'

/**
 * Whether one project can work with all of them, and why not: it leads threads in repositories of its own host only,
 * works as one identity, and needs a host that has projects on.
 */
export async function notTogether(
  repositories: readonly ChosenRepository[],
  projectsOn: (host: string) => boolean,
  identities: (host: string) => Promise<IdentitySnapshot>,
): Promise<NotTogether | null> {
  const host = repositories[0]!.host
  if (repositories.some((repository) => repository.host !== host)) return 'hosts'
  if (!projectsOn(host)) return 'off'
  // A host from before identities has none to mix.
  const snapshot = await identities(host).catch(() => null)
  return new Set(repositories.map(({ id }) => threadIdentity(snapshot, id))).size > 1 ? 'identities' : null
}

/** What New thread says above the choices when it does not start the project by itself. English source text. */
export const NOT_TOGETHER_TEXT: Record<NotTogether, string> = {
  hosts: 'This needs repositories on different hosts, which one project can’t work with. Choose where to start.',
  identities: 'This needs repositories of different identities. Choose where to start.',
  off: 'This needs several repositories, and projects are turned off on that host. Choose where to start.',
}

const bytesOf = (base64: string) => (base64.length / 4) * 3 - (/=*$/.exec(base64)?.[0].length ?? 0)

/** Copies files attached on one host to another, in parts, and returns their ids there. */
async function copyAttachments(from: Invoke, to: Invoke, files: readonly Pick<Attachment, 'id' | 'name'>[]) {
  const ids: string[] = []
  for (const { id, name } of files) {
    let part = await from('attachments.chunk', id, 0)
    const token = await to('attachments.begin', name, part.size)
    let sent = 0
    for (let index = 0; ; index++) {
      await to('attachments.part', token, index, part.data)
      sent += bytesOf(part.data)
      if (sent >= part.size) break
      part = await from('attachments.chunk', id, sent)
      if (!part.data) throw new Error(`Could not read all of ${name}.`)
    }
    ids.push((await to('attachments.finish', token)).id)
  }
  return ids
}

/** Whether a project leads a thread already, so it no longer gives way to a single thread. */
export const hasStartedThreads = (
  taskId: string,
  tasks: readonly Pick<Task, 'id' | 'startedFrom' | 'reportsTo' | 'startedElsewhere'>[],
): boolean =>
  tasks.some(
    (task) =>
      task.startedFrom?.taskId === taskId ||
      task.reportsTo === taskId ||
      (task.id === taskId && !!task.startedElsewhere?.length),
  )

/** A message as the host it starts on takes it. */
export interface MessageThere {
  text: string
  attachments: string[]
  context: FileContext[]
}

/**
 * A message written for one host, for another: its files are copied over, and files it points at in the first host's
 * repositories go along as text for the agent, since the other host can't open them.
 */
export async function messageElsewhere(
  from: Invoke,
  to: Invoke,
  message: { text: string; attachments: readonly Pick<Attachment, 'id' | 'name'>[]; context: readonly FileContext[] },
): Promise<MessageThere> {
  const files = message.context.map(({ path, content }) => (content ? `${path}\n\`\`\`\n${content}\n\`\`\`` : path))
  return {
    text: files.length
      ? withHiddenContext(message.text, `Files the person added, from another host:\n${files.join('\n')}`)
      : message.text,
    attachments: await copyAttachments(from, to, message.attachments),
    context: [],
  }
}

/** Starts a thread in a repository of another host than the one New thread is on, in the way that repository starts one. */
export async function startThreadElsewhere(
  invoke: Invoke,
  start: { projectId: string; title: string; requestId: string },
  message: MessageThere,
  settings: AgentSettings,
): Promise<Task> {
  const options = await invoke('tasks.workspaceOptions', start.projectId)
  const { mode } = resolveCheckoutMode({
    defaultMode: options.defaultCheckoutMode ?? 'current',
    worktreeUnavailable: options.worktreeUnavailable,
  })
  const { task } = await invoke(
    'thread.begin',
    {
      ...start,
      mode,
      messageId: start.requestId,
      ...(mode === 'worktree'
        ? {
            branchPrefix: options.branchPrefix,
            branchNaming: {
              strategy: options.branchNaming ?? 'fixed',
              instructions: options.branchInstructions ?? '',
              prompt: message.text.slice(0, 6000),
            },
          }
        : {}),
    },
    undefined,
    message.text,
    settings,
    message.attachments,
    message.context,
  )
  return task
}
