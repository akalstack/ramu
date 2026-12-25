import { NO_PROJECT, type Computer, type Project } from '@ramu/shared/types'
import { t } from '../i18n'
import type { MenuEntry } from '../Menu'

/** Where New thread starts: a project on a host, or no project. */
export type NewThreadTarget = { host: string; projectId: string }

/** A host's projects, as New thread lists them. */
export interface NewThreadSource {
  host: string
  projects: Pick<Project, 'id' | 'name'>[]
}

/**
 * New thread's choices: each reachable host's projects (under the host's name when more than one host is paired),
 * then No project on `noProjectHost`. Projects on a host that is away are left out, since nothing could start there.
 */
export function newThreadItems({
  sources,
  computers,
  noProjectHost,
  start,
}: {
  sources: NewThreadSource[]
  computers: Pick<Computer, 'id' | 'name' | 'status'>[]
  noProjectHost: string
  start: (target: NewThreadTarget) => void
}): MenuEntry[] {
  const many = computers.length > 1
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
            onSelect: () => start({ host: source.host, projectId: entry.id }),
          })),
        ]
      : [],
  )
  return [
    ...projects,
    ...(projects.length ? [{ key: 'separator', separator: true as const }] : []),
    {
      key: 'none',
      label: t('No repository'),
      onSelect: () => start({ host: noProjectHost, projectId: NO_PROJECT }),
    },
  ]
}
