import type { IssueToLink } from '@ramu/shared/issues'
import type { ChatContextItem } from '@ramu/shared/chat/chatContext'
import { splitHiddenContext, withHiddenContext } from '@ramu/shared/chat/visibleMessage'
import { issueProjectTitle, type ProjectIssue } from '@ramu/shared/issueStart'
import type { Attachment, FileContext } from '@ramu/shared/types'
import type { ModelChoice } from '../components/Composer'
import { projectIssues } from './issueProject'
import { newChatDraftKey } from './newChat'
import { newChatContext, setNewChatContext } from './newChatContext'
import type { OutboxItem, useStore } from './store'
import { STANDALONE } from './types'
import { returnUnsent } from './unsentDraft'

type Store = ReturnType<typeof useStore>
type Invoke = Store['invoke']

/** What a waiting first message starts, when that is a project rather than a thread. */
export interface ProjectStart {
  /** Its name, when that is not the message's own first words. */
  title?: string
  /** The repositories and folders it works with, there before its agent starts. */
  works?: readonly ChatContextItem[]
  /** The issue it starts from: it names the project, and its text goes to the agent with the first message. */
  issue?: ProjectIssue | null
  /** What Choose for me started it for; the project says so and offers to go on in one repository instead. */
  chosen?: { id: string; name: string }[]
  /** The host's own project, once it has made it: a retry goes on in that one. */
  taskId?: string
}

/**
 * Makes a project with its first message and returns its id on this phone, at once: it lists and opens from there while
 * the message waits in the outbox like any other, so a slow or lost connection holds up nothing on screen.
 */
export function startChat(
  store: Pick<Store, 'createChat'>,
  host: string,
  message: {
    text: string
    attachments?: string[]
    context?: FileContext[]
    model: ModelChoice
    /** An issue it is linked to by its address, with its details for a host that does not list it. */
    trackedIssue?: string
    issueToLink?: IssueToLink
  } & Omit<ProjectStart, 'title' | 'taskId'>,
): Promise<string> {
  const { text, attachments, context, model, works, issue, chosen, trackedIssue, issueToLink } = message
  return store.createChat({
    computerId: host,
    projectId: STANDALONE,
    mode: 'current',
    text: withHiddenContext(text, issue?.hidden ?? ''),
    attachments,
    context,
    ...model,
    ...(trackedIssue ? { trackedIssue, ...(issueToLink ? { issueToLink } : {}) } : {}),
    project: {
      ...(issue ? { title: issueProjectTitle(issue.row.issue), issue } : {}),
      ...(works?.length ? { works } : {}),
      ...(chosen ? { chosen } : {}),
    },
  })
}

/**
 * Makes a waiting project on its host and starts its agent. What it works with and its name are set together, before
 * the agent reads them. `made` keeps the host's id the moment it is known, for a retry.
 */
export async function deliverProject(
  invoke: Invoke,
  item: Pick<OutboxItem, 'computerId' | 'text' | 'settings' | 'attachments' | 'context'> & { project: ProjectStart },
  messageId: string,
  made: (taskId: string) => void,
): Promise<{ taskId: string; sessionId: string }> {
  const { computerId: host, project } = item
  let taskId = project.taskId
  if (!taskId) {
    taskId = (await invoke(host, 'chats.start')).taskId
    made(taskId)
  }
  const { works, chosen, title, issue } = project
  await Promise.all([
    works?.length ? invoke(host, 'chats.setContext', taskId, [...works]) : null,
    // Without the line the project works the same.
    chosen ? invoke(host, 'chats.chosen', taskId, chosen).catch(() => {}) : null,
    title ? invoke(host, 'tasks.rename', taskId, title) : null,
  ])
  const session = await invoke(
    host,
    'agent.start',
    taskId,
    item.text,
    item.settings,
    item.attachments,
    item.context,
    undefined,
    messageId,
  )
  if (issue) {
    const { id, url, key, tracker } = issue.row.issue
    // Without the link the project still works; only the issue's button would not open it.
    void invoke(host, 'issues.attach', taskId, id, { url, key, tracker }).catch(() => {})
  }
  return { taskId, sessionId: session.id }
}

/** Puts a project its host refused back on the New project page, with everything it was to start with. */
export function takeBackProject(
  store: Pick<Store, 'drafts' | 'setDraft' | 'cancelOutbox'>,
  item: OutboxItem & { project: ProjectStart },
) {
  const { computerId: host, project } = item
  returnUnsent(
    newChatDraftKey(host),
    {
      text: splitHiddenContext(item.text).typed,
      attachments: (item.files ?? []) as Attachment[],
      context: item.context ?? [],
      mentions: [],
    },
    () => store.drafts,
    store.setDraft,
  )
  if (project.works && !newChatContext(host).length) setNewChatContext(host, project.works)
  if (project.issue && !projectIssues.get(host)) projectIssues.set(host, project.issue)
  store.cancelOutbox(item.id)
}

interface ListedTask {
  id: string
  title: string
  projectId: string
}

/**
 * The host's list without what this phone is still starting: that keeps the row it was sent with until its agent runs,
 * so one that arrives before the host's answer is not listed twice. A project is known by its id; a thread, whose id
 * comes with that answer, by its name and repository, and only when this phone has not listed it before.
 */
export function withoutStarting<T extends ListedTask>(
  tasks: readonly T[],
  outbox: readonly OutboxItem[],
  chats: readonly { id: string; taskId: string; title: string; computerId: string; projectId: string }[],
  host: string,
): T[] {
  const starting = outbox.flatMap((item) => {
    if (item.kind !== 'chat' || item.computerId !== host || item.state === 'accepted') return []
    const chat = chats.find((entry) => entry.id === item.chatId)
    return chat && !chat.taskId ? [{ item, chat }] : []
  })
  if (!starting.length) return [...tasks]
  const known = new Set(chats.flatMap((chat) => (chat.computerId === host && chat.taskId ? [chat.taskId] : [])))
  return tasks.filter(
    (task) =>
      !starting.some(({ item, chat }) =>
        item.project
          ? item.project.taskId === task.id
          : item.state === 'sending' &&
            !known.has(task.id) &&
            task.title === chat.title &&
            (task.projectId === STANDALONE ? STANDALONE : `${host}:${task.projectId}`) === chat.projectId,
      ),
  )
}
