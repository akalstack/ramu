import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/desktop-button'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  wantsNativeGoal,
  type AgentProvider,
  NO_PROJECT,
  type FileContext,
  type ProviderCatalog,
  type PullRequestSummary,
  type SkillInfo,
} from '@ramu/shared/types'
import { helperMentions } from './helperMentions'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'
import { NEW_CHAT } from '../workspace/workspaceModel'
import { readBuffer } from '../editor/editorBuffers'
import { buildComposerContext } from '@ramu/shared/chat/composerContext'
import { acceptComposerTrigger, composerTrigger } from '@ramu/shared/chat/composerTrigger'
import { slashCommand, type CommandLabel } from '@ramu/shared/chat/composerCommands'
import { byNoun, threadNoun } from '@ramu/shared/chat/threadNoun'
import { pullRequestChipSource, pullRequestOptions, threadChipSource, threadOptions } from '@ramu/shared/chat/linkChips'
import { PULL_REQUEST_STAGE_LABEL, pullRequestStage } from '@ramu/shared/pullRequests'
import { notifyError } from '../chat/Notifications'
import { useAppSettings } from '../settings/AppSettings'
import { openReview } from '../git/reviews'

/** Drag payload for a file dragged from the Explorer into a composer: JSON `{ repoId, path }`. */
export const FILE_DRAG_TYPE = 'application/x-ramu-file'
/** Most files that can ride along as dropped context on one message. */
export const MAX_PINNED_FILES = 20
/** Threads `@` lists after the files, kept in view however many files match. */
const THREADS_SHOWN = 8

type Choice = {
  id: string
  description: string
  insertion?: string
  file?: { repoId: string; path: string }
  action?: () => void
  // A command's label is built by `slashCommand`, so every command offered is one the draft shows as a chip.
} & (
  | { kind: 'Command'; label: CommandLabel }
  | { kind: 'Skill' | 'Learned skill' | 'File' | 'Model' | 'Thread' | 'Chat' | 'Pull request'; label: string }
)
/** A chat or a thread `@` links to. */
const linksTask = (choice: Choice) => choice.kind === 'Thread' || choice.kind === 'Chat'
/** What the thread's provider supports beyond the common commands. */
export interface ComposerHelpers {
  /** The thread's provider summarizes its own context when sent `/compact`. */
  compact?: boolean
}

export function useComposerSuggestions(
  value: string,
  caret: number,
  scopeId?: string,
  chat = false,
  helpers?: ComposerHelpers,
  /** Opens the masked secret entry for `/secret`; absent where the person cannot send. */
  onSecret?: () => void,
  /** Offers /goal and its controls; off where there is no goal to set, such as a parked thread's brief. */
  goals = true,
  /** The provider the message goes to; /goal is offered only where it has a goal mode. */
  provider?: AgentProvider,
) {
  const language = useLanguage()

  const listId = useId()
  const ws = useWorkspace(),
    scope = scopeId ?? ws.ui.activeTaskId
  const { preferences } = useAppSettings()
  const offersGoal = goals && (!provider || wantsNativeGoal(preferences.goals, provider))
  const { invoke } = useHost()
  const [files, setFiles] = useState<{ repoId: string; path: string }[]>([]),
    [skills, setSkills] = useState<SkillInfo[]>([]),
    [catalogs, setCatalogs] = useState<ProviderCatalog[]>([]),
    [pullRequests, setPullRequests] = useState<PullRequestSummary[]>([])
  const [loading, setLoading] = useState(false),
    [loadError, setLoadError] = useState<string | null>(null)
  const [selected, setSelected] = useState(0),
    [dismissed, setDismissed] = useState<string | null>(null)
  const [mentions, setMentions] = useState<{ file: { repoId: string; path: string }; insertion: string }[]>([])
  // Files dropped on the chat ride along as chips above the text, not as text in the box.
  const [pinned, setPinned] = useState<{ repoId: string; path: string }[]>([])
  const trigger = composerTrigger(value, caret)
  // The project whose pull requests `#` lists: the thread's, or the project or worktree a new thread starts in.
  const projectId = !scope
    ? undefined
    : scope.startsWith('project:')
      ? scope.slice('project:'.length)
      : scope.startsWith('worktree:')
        ? ws.workspaces.find((entry) => `worktree:${entry.id}` === scope)?.projectId
        : ws.task(scope)?.projectId
  const mode = trigger?.mode,
    query = trigger?.query.toLowerCase() ?? ''
  const signature = `${scope}:${caret}:${mode}:${query}`,
    visible = !!mode && dismissed !== signature
  useEffect(() => {
    setSelected(0)
    setDismissed(null)
  }, [scope, mode, query])
  useEffect(() => {
    setFiles([])
    setSkills([])
    setMentions([])
    setPinned([])
    setPullRequests([])
  }, [scope])
  useEffect(() => {
    if (!visible || !scope) return
    let disposed = false
    setLoading(true)
    setLoadError(null)
    // A skills failure must not hide files (and slash commands need no file scan).
    const loadSkills = () =>
      invoke('skills.list', scope).then((skills) => {
        if (!disposed) setSkills(skills)
      })
    // Closed and merged ones too, so an older pull request can be named; the host keeps each repository's list briefly.
    const loadPullRequests = () =>
      projectId && projectId !== NO_PROJECT
        ? invoke('forge.allPullRequests', true, false).then((repositories) => {
            if (!disposed)
              setPullRequests(
                repositories.filter((repo) => repo.projectId === projectId).flatMap((repo) => repo.pullRequests),
              )
          })
        : Promise.resolve()
    const request =
      mode === '#'
        ? loadPullRequests()
        : mode === '@'
          ? Promise.all([
              invoke('files.all', scope).then((files) => {
                if (!disposed) setFiles(files)
              }),
              // Models and skills `@` can ask as helpers; without them, files still list.
              invoke('agent.catalog').then(
                (catalogs) => {
                  if (!disposed) setCatalogs(catalogs)
                },
                () => {},
              ),
              loadSkills().catch(() => {}),
            ])
          : loadSkills()
    void request
      .then(undefined, (e) => {
        if (!disposed) setLoadError(errorText(e))
      })
      .finally(() => {
        if (!disposed) setLoading(false)
      })
    return () => {
      disposed = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [scope, mode, invoke, projectId] by design; the values it reads beyond these are current as of that run
  }, [scope, mode, invoke, projectId])
  const repoName = (repoId: string) =>
    Object.values(ws.repos)
      .flat()
      .find((r) => r.id === repoId)?.name ?? repoId
  const choices = useMemo(() => {
    // In one of the person's chats, /new starts another chat and the words say chat.
    const here = scope ? ws.task(scope) : undefined
    const noun = here ? threadNoun(here) : 'thread'
    const commands: Choice[] = [
      {
        id: 'new',
        label: slashCommand('new'),
        description: byNoun(noun, t('Start a new chat'), t('Start a new thread')),
        kind: 'Command',
        action: () => (noun === 'chat' ? ws.newTask(NEW_CHAT) : ws.newTask()),
      },
      ...(offersGoal
        ? [
            {
              id: 'goal',
              label: slashCommand('goal'),
              description: t('Keep working until a goal is complete'),
              kind: 'Command' as const,
              insertion: `${slashCommand('goal')} `,
            },
          ]
        : []),
      ...(chat && offersGoal
        ? [
            {
              id: 'goal-pause',
              label: slashCommand('goal', 'pause'),
              description: t('Pause goal'),
              kind: 'Command' as const,
              insertion: slashCommand('goal', 'pause'),
            },
            {
              id: 'goal-resume',
              label: slashCommand('goal', 'resume'),
              description: t('Resume goal'),
              kind: 'Command' as const,
              insertion: slashCommand('goal', 'resume'),
            },
            {
              id: 'goal-clear',
              label: slashCommand('goal', 'clear'),
              description: t('Clear goal'),
              kind: 'Command' as const,
              insertion: slashCommand('goal', 'clear'),
            },
          ]
        : []),
      ...(onSecret
        ? [
            {
              id: 'secret',
              label: slashCommand('secret'),
              description: t('Give the agent a secret without putting it in the message'),
              kind: 'Command' as const,
              insertion: '',
              action: onSecret,
            },
          ]
        : []),
      {
        id: 'routine',
        label: slashCommand('routine'),
        description: t('Create a routine through the agent'),
        kind: 'Command',
        insertion: 'Create a routine for: ',
      },
      {
        id: 'routines',
        label: slashCommand('routines'),
        description: t('Open routines and run history'),
        kind: 'Command',
        action: () => ws.setSidebar('routines'),
      },
      {
        id: 'changes',
        label: slashCommand('changes'),
        description: t("Open the thread's changed files"),
        kind: 'Command',
        action: () => {
          void invoke('reviews.list').then((reviews) => {
            const review = reviews.find((r) => r.taskId === scope)
            if (review) openReview(ws, { id: review.id, taskId: review.taskId })
            else notifyError('This thread has no recorded file changes yet.', 'Changes')
          })
        },
      },
      {
        id: 'settings',
        label: slashCommand('settings'),
        description: t('Open app settings'),
        kind: 'Command',
        action: () => window.dispatchEvent(new Event('ramu:settings')),
      },
      ...(preferences.memory.enabled
        ? [
            {
              id: 'remember',
              label: slashCommand('remember'),
              description: t('Save something to shared memory'),
              kind: 'Command' as const,
              insertion: 'Remember this for future threads: ',
            },
            {
              id: 'forget',
              label: slashCommand('forget'),
              description: t('Ask the agent to forget a memory'),
              kind: 'Command' as const,
              insertion: 'Forget this memory: ',
            },
            {
              id: 'memory',
              label: slashCommand('memory'),
              description: t('Open saved memories'),
              kind: 'Command' as const,
              action: () =>
                window.dispatchEvent(
                  new CustomEvent('ramu:settings', { detail: { section: 'memory', target: 'Saved memories' } }),
                ),
            },
          ]
        : []),
      ...(preferences.intelligence.learning !== 'off'
        ? [
            {
              id: 'learn',
              label: slashCommand('learn'),
              description: t('Review recent threads for lessons and skills now'),
              kind: 'Command' as const,
              action: () => {
                void invoke('learning.run').catch((e) => notifyError(errorText(e), 'Learning'))
              },
            },
          ]
        : []),
      // A chat's composer only: the question goes to an aside, never to the agent.
      ...(chat
        ? [
            {
              id: 'clear',
              label: slashCommand('clear'),
              description: byNoun(
                noun,
                t('Start this chat over; the earlier conversation is kept under Archived'),
                t('Start this thread over; the earlier conversation is kept under Archived'),
              ),
              kind: 'Command' as const,
              insertion: slashCommand('clear'),
            },
            {
              id: 'mcp',
              label: slashCommand('mcp'),
              description: t('Show MCP connection status'),
              kind: 'Command' as const,
              action: () => window.dispatchEvent(new CustomEvent('ramu:mcp-status')),
            },
            ...(helpers?.compact
              ? [
                  {
                    id: 'compact',
                    label: slashCommand('compact'),
                    description: t('Summarize the conversation to free up context'),
                    kind: 'Command' as const,
                    insertion: slashCommand('compact'),
                  },
                ]
              : []),
            {
              id: 'aside',
              label: slashCommand('aside'),
              description: byNoun(
                noun,
                t('Ask a side question without interrupting the chat'),
                t('Ask a side question without interrupting the thread'),
              ),
              kind: 'Command' as const,
              insertion: `${slashCommand('aside')} `,
            },
            {
              id: 'btw',
              label: slashCommand('btw'),
              description: byNoun(
                noun,
                t('Same as /aside: ask without interrupting the chat'),
                t('Same as /aside: ask without interrupting the thread'),
              ),
              kind: 'Command' as const,
              insertion: `${slashCommand('btw')} `,
            },
          ]
        : []),
    ]
    const options: Choice[] =
      mode === '#'
        ? pullRequestOptions(pullRequests, query).map((pr): Choice => ({
            id: `pr:${pr.url}`,
            label: `#${pr.number} ${pr.title}`,
            description: t(PULL_REQUEST_STAGE_LABEL[pullRequestStage(pr)]),
            kind: 'Pull request',
            insertion: `${pullRequestChipSource(pr)} `,
          }))
        : mode === '@'
          ? [
              ...helperMentions(query, catalogs, skills, t),
              ...files.map((file): Choice => ({
                id: `${file.repoId}:${file.path}`,
                label: `${repoName(file.repoId)}/${file.path}`,
                description: t('Add file context'),
                kind: 'File',
                insertion: `@"${repoName(file.repoId)}/${file.path}" `,
                file,
              })),
              ...threadOptions(ws.tasks, query, scope ?? undefined).map((task): Choice => ({
                id: `thread:${task.id}`,
                label: task.title,
                ...(threadNoun(task) === 'chat'
                  ? { description: t('Link this chat'), kind: 'Chat' as const }
                  : { description: t('Link this thread'), kind: 'Thread' as const }),
                insertion: `${threadChipSource(task.title, task.id)} `,
              })),
            ]
          : [
              ...(mode === '/' ? commands : []),
              ...skills.map((s): Choice => ({
                id: `skill:${s.path}`,
                label: `${mode}${s.name}`,
                description: s.description,
                kind: s.learned ? 'Learned skill' : 'Skill',
                insertion: `$${s.name} `,
              })),
            ]
    // Threads and pull requests matched their words already; the rest match the text typed as it is.
    const matched = options.filter(
      (c) => linksTask(c) || c.kind === 'Pull request' || `${c.label} ${c.description}`.toLowerCase().includes(query),
    )
    const threads = matched.filter(linksTask).slice(0, THREADS_SHOWN)
    return [...matched.filter((c) => !linksTask(c)).slice(0, 30 - threads.length), ...threads]
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on [mount only] by design; the values it reads beyond these are current as of that run
  }, [
    mode,
    query,
    files,
    skills,
    catalogs,
    pullRequests,
    scope,
    ws,
    invoke,
    language,
    chat,
    offersGoal,
    preferences.memory.enabled,
    preferences.intelligence.learning,
    helpers,
    trigger?.start,
    onSecret,
  ])
  const hydrate = (): FileContext[] => {
    return buildComposerContext(
      [
        ...pinned,
        ...mentions.filter((mention) => value.includes(mention.insertion.trim())).map((mention) => mention.file),
      ],
      (file) => (scope ? readBuffer(ws.workspaceOf(scope), file.repoId, file.path) : undefined),
    )
  }
  const mention = (file: { repoId: string; path: string }): string => {
    const insertion = `@"${repoName(file.repoId)}/${file.path}" `
    setMentions((m) => (m.some((entry) => entry.insertion === insertion) ? m : [...m, { file, insertion }]))
    return insertion
  }
  const pinnedNow = useRef(pinned)
  pinnedNow.current = pinned
  /** Adds files up to the limit and says how many did not fit. */
  const pinMany = (files: { repoId: string; path: string }[]): number => {
    const next = [...pinnedNow.current]
    let dropped = 0
    for (const file of files) {
      if (next.some((entry) => entry.repoId === file.repoId && entry.path === file.path)) continue
      if (next.length >= MAX_PINNED_FILES) {
        dropped++
        continue
      }
      next.push(file)
    }
    pinnedNow.current = next
    setPinned(next)
    return dropped
  }
  const unpin = (file: { repoId: string; path: string }) =>
    setPinned((current) => current.filter((entry) => entry.repoId !== file.repoId || entry.path !== file.path))
  return {
    listId,
    // `$` and `#` are ordinary text unless a skill or pull request matches, so they never show an empty picker.
    visible: visible && !((mode === '$' || mode === '#') && !loading && choices.length === 0),
    choices,
    /** The project's pull requests as `#` last listed them, open first, so a typed `#12` can become its chip. */
    pullRequests: pullRequestOptions(pullRequests, ''),
    mention,
    pinned,
    pinMany,
    scope,
    unpin,
    clearPinned: () => setPinned([]),
    selected: Math.min(selected, Math.max(0, choices.length - 1)),
    loading,
    loadError,
    hydrate,
    repoName,
    move: (delta: number) => setSelected((i) => (i + delta + choices.length) % Math.max(1, choices.length)),
    dismiss: () => setDismissed(signature),
    choose: (choice: Choice) => {
      const insertion = choice.insertion ?? ''
      if (choice.file) setMentions((m) => [...m, { file: choice.file!, insertion }])
      choice.action?.()
      setDismissed(signature)
      return trigger ? acceptComposerTrigger(value, caret, trigger, insertion) : { value, caret }
    },
  }
}
export function ComposerSuggestions({
  suggestions,
  onChoose,
}: {
  suggestions: ReturnType<typeof useComposerSuggestions>
  onChoose: (index: number) => void
}) {
  useLanguage()

  const listRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const list = listRef.current
    const option = document.getElementById(`${suggestions.listId}-${suggestions.selected}`)
    if (!list || !option) return
    // Scroll only the popup, keeping the composer and transcript in place.
    const top = option.getBoundingClientRect().top - list.getBoundingClientRect().top - list.clientTop
    if (top < 0) list.scrollTop += top
    else if (top + option.offsetHeight > list.clientHeight)
      list.scrollTop += top + option.offsetHeight - list.clientHeight
  }, [suggestions.listId, suggestions.selected, suggestions.choices])
  return (
    <div
      ref={listRef}
      className="composer-suggestions [animation:arrive_120ms_var(--ease)] [background:var(--float-bg)] [-webkit-backdrop-filter:var(--float-blur)] [backdrop-filter:var(--float-blur)] absolute z-100 bottom-[calc(100%_+_8px)] left-0 right-0 max-h-[330px] overflow-x-hidden overflow-y-auto bg-raised [border:0] rounded-(--radius-m) [box-shadow:var(--shadow-float),_var(--float-highlight)] p-[5px]"
      role="listbox"
      id={suggestions.listId}
      aria-label={t('Commands, skills, and files')}
    >
      {suggestions.loading && (
        <div className="suggestion-status p-3 muted text-muted-foreground small text-caption">
          {t('Loading commands, skills and files…')}
        </div>
      )}
      {suggestions.loadError && (
        <div className="suggestion-status p-3 error text-bad small text-caption">{suggestions.loadError}</div>
      )}
      {suggestions.choices.map((choice, i) => (
        <Button
          variant="secondary"
          type="button"
          key={choice.id}
          id={`${suggestions.listId}-${i}`}
          role="option"
          aria-selected={i === suggestions.selected}
          title={choice.label}
          className="w-full min-w-0 justify-between gap-3.5 border-0 bg-transparent p-[10px_12px] text-left aria-selected:bg-hover hover:bg-hover"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onChoose(i)}
        >
          <span className="min-w-0 flex-1">
            <strong className="block truncate text-caption font-medium">
              {choice.file ? choice.file.path.split('/').pop() : choice.label}
            </strong>
            <span className="mt-[3px] block truncate text-muted-foreground text-caption">
              {choice.file ? choice.label : choice.description}
            </span>
          </span>
          <Badge
            variant="outline"
            className="shrink-0 chip tabular-nums text-caption bg-hover rounded-full p-[1px_8px] text-muted-foreground whitespace-nowrap"
          >
            {t(choice.kind)}
          </Badge>
        </Button>
      ))}
      {!suggestions.loading && !suggestions.choices.length && (
        <div className="suggestion-status p-3 muted text-muted-foreground">
          {t('No matching commands, skills, or files.')}
        </div>
      )}
    </div>
  )
}
