import type { MergedPullRequestRow } from '@ramu/shared/pullRequests'
import type { RamuTopic, Task } from '@ramu/shared/types'
import { mainChatTitle } from '@ramu/shared/workThreads'
import type { SettingsMenuId } from '@ramu/shared/settingsMenu'
import { threadStatus, statusKind } from '@ramu/shared/chat/threadStatus'
import { GitPullRequest, Hash, MessageSquare, Settings } from '@/icons'
import { StatusGlyph } from '@/components/status-glyph'
import { searchableChats } from '../chat/chatSearch'
import type { Command } from '../commands'
import { commandsSource } from './builtinSources'
import { t } from '../i18n'
import { fuzzy } from '../lib/fuzzy'
import { pageLabel, searchSettings } from '../settings/settingsSearch'
import { rankTop, type PaletteResult, type PaletteSource } from './sources'

/** One host as ⌘K searches it: its name, and its threads and topics once its store and list have loaded. */
export interface SearchedHost {
  id: string
  name: string
  tasks: readonly Task[]
  projects: readonly { id: string; name: string }[]
  topics: readonly RamuTopic[]
}

const typed = { debounceMs: 0, minLength: 1 }

/** Fuzzy-ranks `items` by `label`, keeping each match's highlighted characters. */
function ranked<T>(items: Iterable<T>, text: string, label: (item: T) => string, limit: number) {
  const hits = new Map<T, number[]>()
  const top = rankTop(
    items,
    (item) => {
      const match = fuzzy(text, label(item))
      if (!match) return null
      hits.set(item, match.hits)
      return match.score
    },
    limit,
  )
  return { ...top, hits }
}

/** The status glyph a thread shows in every list: running, needs you, failed, done or idle. */
const threadGlyph = (task: Task) => {
  const status = threadStatus(task, false)
  return status ? statusKind(status) : task.doneAt ? 'done' : 'idle'
}

/** Threads on every connected host by title, live ones before archived, each with its status and host; each opens on its own host. */
export function everyHostThreadsSource(
  hosts: readonly SearchedHost[],
  open: (host: string, taskId: string) => void,
): PaletteSource {
  return {
    id: 'chats',
    label: t('Threads'),
    priority: 10,
    modes: ['all'],
    ...typed,
    limit: 50,
    initialShow: 8,
    query(text) {
      const all = hosts.flatMap((host) => searchableChats([...host.tasks]).map((task) => ({ host, task })))
      const found = ranked(all, text, (entry) => entry.task.title, 50)
      return {
        limited: found.total > found.items.length,
        results: found.items.map((entry): PaletteResult => ({
          key: `${entry.host.id}:${entry.task.id}`,
          icon: <StatusGlyph status={threadGlyph(entry.task)} />,
          label: entry.task.title,
          hits: found.hits.get(entry),
          detail:
            [
              entry.host.projects.find((project) => project.id === entry.task.projectId)?.name,
              entry.host.name,
              entry.task.status === 'archived' ? t('Archived') : undefined,
            ]
              .filter(Boolean)
              .join(' · ') || undefined,
          run: () => open(entry.host.id, entry.task.id),
        })),
      }
    },
  }
}

/** Ramu's topics on every connected host; choosing one opens its chat. */
export function topicsSource(
  hosts: readonly SearchedHost[],
  open: (host: string, topicId: string | null) => void,
): PaletteSource {
  return {
    id: 'topics',
    label: t('Topics'),
    priority: 15,
    modes: ['all'],
    ...typed,
    limit: 20,
    initialShow: 5,
    query(text) {
      // Each host's main chat by the name it shows in the sidebar, then its topics.
      const all = hosts.flatMap((host) => [
        { host, topic: null, title: mainChatTitle([...host.tasks]) ?? t('Main chat') },
        ...host.topics.map((topic) => ({ host, topic, title: topic.title })),
      ])
      const found = ranked(all, text, (entry) => entry.title, 20)
      return {
        limited: found.total > found.items.length,
        results: found.items.map((entry) => ({
          key: `${entry.host.id}:${entry.topic?.id ?? 'main'}`,
          icon: entry.topic?.icon ? (
            <span className="text-[13px] leading-none">{entry.topic.icon}</span>
          ) : entry.topic ? (
            <Hash size={14} />
          ) : (
            <MessageSquare size={14} />
          ),
          label: entry.title,
          hits: found.hits.get(entry),
          detail: entry.host.name || undefined,
          run: () => open(entry.host.id, entry.topic?.id ?? null),
        })),
      }
    },
  }
}

/** Open pull requests from every host, by title, number or repository; each opens on the Pull requests page. */
export function pullRequestsSource(
  rows: readonly MergedPullRequestRow[],
  open: (row: MergedPullRequestRow) => void,
): PaletteSource {
  return {
    id: 'pulls',
    label: t('Pull requests'),
    priority: 40,
    modes: ['all'],
    ...typed,
    limit: 20,
    initialShow: 5,
    query(text) {
      const label = (row: MergedPullRequestRow) => row.pr.title
      const found = rankTop(
        rows,
        (row) => {
          const match = fuzzy(text, label(row)) ?? fuzzy(text, `#${row.pr.number} ${row.repoName}`)
          return match ? match.score : null
        },
        20,
      )
      return {
        limited: found.total > found.items.length,
        results: found.items.map((row) => ({
          key: row.pr.url,
          icon: <GitPullRequest size={14} />,
          label: label(row),
          hits: fuzzy(text, label(row))?.hits,
          detail: `${row.repoName} #${row.pr.number}`,
          run: () => open(row),
        })),
      }
    },
  }
}

/** Every setting by its title or search words; choosing one opens Settings on its row. */
export function settingsSource(
  open: (section: SettingsMenuId, title: string) => void,
  showArchived: () => void,
): PaletteSource {
  return {
    id: 'settings',
    label: t('Settings'),
    priority: 50,
    modes: ['all'],
    debounceMs: 0,
    minLength: 2,
    limit: 12,
    initialShow: 4,
    query(text) {
      return {
        results: searchSettings(text, t, pageLabel).map((result) => ({
          key: result.key,
          icon: <Settings size={14} />,
          label: result.title,
          hits: result.hits,
          detail: t(result.label),
          run: () => (result.kind === 'page' ? open(result.section, result.title) : showArchived()),
        })),
      }
    },
  }
}

/** Commands by name once something is typed, after what they could open, so ⌘K runs actions too without ">". */
export function actionsSource(commands: Command[], remember: (id: string) => void): PaletteSource {
  return {
    ...commandsSource(commands, [], remember),
    id: 'actions',
    label: t('Actions'),
    priority: 60,
    modes: ['all'],
    minLength: 2,
    limit: 20,
    initialShow: 5,
  }
}
