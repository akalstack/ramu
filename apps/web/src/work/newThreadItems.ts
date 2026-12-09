import { NO_PROJECT, type Computer, type Project } from '@ramu/shared/types'
import { t } from '../i18n'
import type { MenuEntry } from '../Menu'

/**
 * Where New thread starts: a project on a host, or no project, and the chat the thread belongs to there: a topic, or the
 * main chat with null.
 */
export type NewThreadTarget = { host: string; projectId: string; topicId: string | null }

/** The chat New thread puts threads in on `host`; every other host's threads go to that host's main chat. */
export type NewThreadChat = { host: string; topicId: string | null }

/** A host's projects, as New thread lists them. */
export interface NewThreadSource {
  host: string
  projects: Pick<Project, 'id' | 'name'>[]
}

/**
 * New thread's choices: each reachable host's projects (under the host's name when more than one host is paired),
 * then No project on `noProjectHost`, each in `chat` on its host and in the main chat elsewhere. Projects on a host that is away are left out, since nothing could start there.
 */
export function newThreadItems({
  sources,
  computers,
  noProjectHost,
  chat,
  start,
}: {
  sources: NewThreadSource[]
  computers: Pick<Computer, 'id' | 'name' | 'status'>[]
  noProjectHost: string
  chat?: NewThreadChat
  start: (target: NewThreadTarget) => void
}): MenuEntry[] {
  const many = computers.length > 1
  const topicOn = (host: string) => (chat?.host === host ? chat.topicId : null)
  const reachable = (id: string) => computers.find((computer) => computer.id === id)?.status === 'connected'
  const projects = sources.flatMap((source): MenuEntry[] =>
    source.projects.length && reachable(source.host)
      ? [
          ...(many
            ? [
                {
                  key: `heading:${source.host}`,
                  heading: computers.find((computer) => computer.id === source.host)?.name ?? source.host,
                },
              ]
            : []),
          ...source.projects.map((entry) => ({
            key: `${source.host}:${entry.id}`,
            label: entry.name,
            onSelect: () => start({ host: source.host, projectId: entry.id, topicId: topicOn(source.host) }),
          })),
        ]
      : [],
  )
  return [
    ...projects,
    ...(projects.length ? [{ key: 'separator', separator: true as const }] : []),
    {
      key: 'none',
      label: t('No project'),
      onSelect: () => start({ host: noProjectHost, projectId: NO_PROJECT, topicId: topicOn(noProjectHost) }),
    },
  ]
}
