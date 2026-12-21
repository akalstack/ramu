import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { fuzzy } from '@ramu/shared/fuzzy'
import { isConversation } from '@ramu/shared/chat/conversations'
import { Button } from '@/components/desktop-button'
import { Input } from '@/components/desktop-input'
import {
  FileDiff,
  Files,
  FolderOpen,
  MessageCircleDashed,
  Globe,
  Monitor,
  MoreHorizontal,
  Plug,
  Pin,
  RotateCcw,
  Search,
  Smartphone,
  SquareTerminal,
} from '@/icons'
import { formatKeys } from '../commands'
import { deviceStorage } from '../deviceStorage'
import { FileIcon } from '../editor/FileIcon'
import { t, useLanguage } from '../i18n'
import { Menu, type MenuEntry } from '../Menu'
import { rankTop } from '../palette/sources'
import { useHost } from './HostProvider'
import { ownHostId } from '../hosts'
import { useWorkspace } from './workspace'
import { threadsOf } from '@ramu/shared/chat/threadSummary'
import { DEFAULT_PINS, LAUNCHER_ITEMS, launcherPins, launcherUrl, type LauncherItem } from './workspaceModel'

const PINS_KEY = 'ramu.panel.launcher-pins'

const ITEMS: Record<LauncherItem, { label: string; icon: ReactNode; keys?: string; hint?: string }> = {
  changes: { label: 'Changes', icon: <FileDiff />, keys: 'ctrl+shift+g' },
  files: { label: 'Files', icon: <Files />, keys: 'mod+shift+e' },
  terminal: { label: 'Terminal', icon: <SquareTerminal />, keys: 'ctrl+`' },
  browser: { label: 'Browser', icon: <Globe />, keys: 'mod+shift+l' },
  aside: { label: 'Aside', icon: <MessageCircleDashed />, keys: 'mod+shift+a', hint: 'Ask without interrupting' },
  computer: { label: 'Computer', icon: <Monitor />, keys: 'mod+alt+m' },
  device: { label: 'Test device', icon: <Smartphone /> },
  sources: { label: 'Sources', icon: <Plug /> },
}

/**
 * The workspace panel's New tab: one field that finds a file of the thread or opens a web address, and the places it
 * opens, as tiles for the pinned ones and a list of them all.
 */
export function PanelLauncher({
  taskId,
  visible,
  open,
}: {
  taskId: string
  visible: boolean
  /** Opens one of the places; a browser opens on `url` when given. */
  open: (item: LauncherItem, url?: string) => void
}) {
  useLanguage()
  const ws = useWorkspace()
  const { id: host, invoke } = useHost()
  const [query, setQuery] = useState('')
  const [files, setFiles] = useState<{ repoId: string; path: string }[]>([])
  const [selected, setSelected] = useState(0)
  const [pins, setPins] = useState(() => launcherPins(deviceStorage.getItem(PINS_KEY)))
  const input = useRef<HTMLInputElement>(null)
  // The browser runs in this computer's desktop app, so it is offered only for this computer's threads.
  const browser = typeof window.ramu?.invoke === 'function' && host === ownHostId()
  const items = LAUNCHER_ITEMS.filter((item) => item !== 'browser' || browser)
  useEffect(() => {
    if (!visible) return
    setQuery('')
    requestAnimationFrame(() => input.current?.focus({ preventScroll: true }))
    let disposed = false
    void invoke('files.all', taskId).then(
      (value) => !disposed && setFiles(value),
      () => !disposed && setFiles([]),
    )
    return () => {
      disposed = true
    }
  }, [visible, taskId, invoke])
  useEffect(
    () =>
      deviceStorage.subscribe((key) => {
        if (key === PINS_KEY) setPins(launcherPins(deviceStorage.getItem(PINS_KEY)))
      }),
    [],
  )
  const savePins = (next: LauncherItem[]) => {
    deviceStorage.setItem(PINS_KEY, JSON.stringify(next))
    setPins(next)
  }
  // A chat works through the threads it starts; its projects open on their own checkout, never a thread's worktree.
  const task = ws.task(taskId)
  const projects = useMemo(() => {
    if (!task || !isConversation(task)) return []
    const ids = new Set(threadsOf(taskId, ws.tasks).map((entry) => entry.projectId))
    return ws.projects.filter((project) => ids.has(project.id))
  }, [task, ws.tasks, ws.projects, taskId])
  const url = launcherUrl(query)
  const many = (ws.bindings[taskId] ?? []).length > 1
  const matches = useMemo(
    () => (query.trim() ? rankTop(files, (file) => fuzzy(query.trim(), file.path)?.score ?? null, 8).items : []),
    [files, query],
  )
  const projectMatches = query.trim() ? projects.filter((project) => fuzzy(query.trim(), project.name)) : []
  const results = [
    ...projectMatches.map((project) => ({
      key: `project:${project.id}`,
      run: () => ws.openProject(project.id),
      icon: <FolderOpen />,
      label: project.name,
      detail: t('Project'),
    })),
    ...(url
      ? [
          {
            key: `url:${url}`,
            run: () => open('browser', url),
            icon: <Globe />,
            label: url,
            detail: t('Open in browser'),
          },
        ]
      : []),
    ...matches.map((file) => ({
      key: `${file.repoId}:${file.path}`,
      run: () => ws.openView(taskId, { kind: 'file', repoId: file.repoId, path: file.path, preview: false }),
      icon: <FileIcon path={file.path} />,
      label: file.path,
      detail: many ? ws.binding(taskId, file.repoId)?.repoName : undefined,
    })),
  ]
  const current = Math.min(selected, Math.max(0, results.length - 1))
  const listId = `launcher-results-${taskId}`
  const pinned = items.filter((item) => pins.includes(item))
  const menu: MenuEntry[] = [
    ...items.map((item) => ({
      key: item,
      label: (
        <>
          {ITEMS[item].icon}
          {t(ITEMS[item].label)}
          {ITEMS[item].hint && <span className="text-caption text-muted-foreground">{t(ITEMS[item].hint)}</span>}
          {pins.includes(item) && <Pin className="text-muted-foreground" aria-label={t('Pinned')} />}
        </>
      ),
      keys: ITEMS[item].keys ? formatKeys(ITEMS[item].keys) : undefined,
      onSelect: () => open(item),
    })),
    { key: 'sep', separator: true },
    {
      key: 'pin',
      label: (
        <>
          <Pin />
          {t('Pin to New tab')}
        </>
      ),
      submenu: items.map((item) => ({
        key: `pin:${item}`,
        label: t(ITEMS[item].label),
        selected: pins.includes(item),
        onSelect: () => savePins(pins.includes(item) ? pins.filter((pin) => pin !== item) : [...pins, item]),
      })),
    },
    {
      key: 'reset',
      label: (
        <>
          <RotateCcw />
          {t('Reset to default')}
        </>
      ),
      disabled: pins.length === DEFAULT_PINS.length && DEFAULT_PINS.every((item) => pins.includes(item)),
      onSelect: () => savePins([...DEFAULT_PINS]),
    },
  ]
  return (
    <div className="panel-launcher flex flex-1 min-h-0 min-w-0 overflow-auto">
      <div className="m-auto flex w-full max-w-[560px] flex-col gap-6 p-6 pb-[12vh]">
        <div className="flex flex-col gap-1">
          <div className="relative">
            <Search
              size={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              ref={input}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setSelected(0)
              }}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault()
                  if (results.length)
                    setSelected((current + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length)
                } else if (event.key === 'Enter' && results[current]) {
                  event.preventDefault()
                  results[current].run()
                } else if (event.key === 'Escape' && query) {
                  event.preventDefault()
                  setQuery('')
                }
              }}
              placeholder={t('Search files or enter a URL')}
              aria-label={t('Search files or enter a URL')}
              role="combobox"
              aria-expanded={results.length > 0}
              aria-controls={listId}
              aria-activedescendant={results[current] ? `${listId}-${current}` : undefined}
              className="h-9 pl-8"
            />
          </div>
          {query.trim() && (
            <ul id={listId} role="listbox" aria-label={t('Results')} className="m-0 flex list-none flex-col p-0">
              {results.map((result, index) => (
                <li key={result.key} id={`${listId}-${index}`} role="option" aria-selected={index === current}>
                  <Button
                    variant="ghost"
                    size="sm"
                    tabIndex={-1}
                    className={`w-full justify-start gap-2 font-normal ${index === current ? 'bg-hover' : ''}`}
                    onMouseEnter={() => setSelected(index)}
                    onClick={result.run}
                  >
                    {result.icon}
                    <span className="min-w-0 truncate">{result.label}</span>
                    {result.detail && (
                      <span className="ml-auto flex-none text-caption text-muted-foreground">{result.detail}</span>
                    )}
                  </Button>
                </li>
              ))}
              {!results.length && (
                <li className="px-2 py-1.5 text-caption text-muted-foreground">{t('No matching files')}</li>
              )}
            </ul>
          )}
        </div>
        {projects.length > 0 && (
          <section className="flex flex-col gap-1" aria-label={t('Projects in this chat')}>
            <span className="text-caption text-muted-foreground">{t('Projects')}</span>
            {projects.map((project) => (
              <Button
                key={project.id}
                variant="ghost"
                size="sm"
                className="justify-start gap-2 font-normal"
                title={t('Open the project’s own checkout')}
                onClick={() => ws.openProject(project.id)}
              >
                <FolderOpen />
                <span className="min-w-0 truncate">{project.name}</span>
              </Button>
            ))}
          </section>
        )}
        <section className="flex flex-col gap-2" aria-label={t('Open')}>
          <header className="flex items-center justify-between">
            <span className="text-caption text-muted-foreground">{t('Open')}</span>
            <Menu label={t('All places to open')} icon={<MoreHorizontal />} align="end" items={menu} />
          </header>
          {pinned.length > 0 ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-2">
              {pinned.map((item) => (
                <Button
                  key={item}
                  variant="secondary"
                  className="h-auto min-h-[76px] flex-col items-start justify-between gap-3 p-3 text-left font-normal [&_svg]:size-4"
                  title={ITEMS[item].keys ? `${t(ITEMS[item].label)} (${formatKeys(ITEMS[item].keys!)})` : undefined}
                  onClick={() => open(item)}
                >
                  {ITEMS[item].icon}
                  <span className="flex w-full min-w-0 flex-col gap-0.5 whitespace-normal">
                    {t(ITEMS[item].label)}
                    {ITEMS[item].hint && (
                      <span className="text-caption font-normal text-muted-foreground">{t(ITEMS[item].hint)}</span>
                    )}
                  </span>
                </Button>
              ))}
            </div>
          ) : (
            <p className="m-0 text-caption text-muted-foreground">{t('Pin places from the list to show them here.')}</p>
          )}
        </section>
      </div>
    </div>
  )
}
