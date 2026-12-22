import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Button } from '@/components/desktop-button'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Check,
  FileDiff,
  Files,
  Globe,
  MessageCircleDashed,
  Monitor,
  Plug,
  Plus,
  Smartphone,
  SquareTerminal,
} from '@/icons'
import { formatKeys } from '../commands'
import { FileIcon } from '../editor/FileIcon'
import { ownHostId } from '../hosts'
import { t, useLanguage } from '../i18n'
import { useHost } from './HostProvider'
import { useWorkspace } from './workspace'
import { PANEL_PLACES, openPlaceViews, panelMenuResults, type PanelMenuResult, type PanelPlace } from './workspaceModel'

const PLACE_META: Record<PanelPlace, { label: string; icon: ReactNode; keys?: string }> = {
  changes: { label: 'Changes', icon: <FileDiff size={14} />, keys: 'ctrl+shift+g' },
  files: { label: 'Files', icon: <Files size={14} />, keys: 'mod+shift+e' },
  terminal: { label: 'Terminal', icon: <SquareTerminal size={14} />, keys: 'ctrl+`' },
  browser: { label: 'Browser', icon: <Globe size={14} />, keys: 'mod+shift+l' },
  aside: { label: 'Aside', icon: <MessageCircleDashed size={14} />, keys: 'mod+shift+a' },
  computer: { label: 'Computer', icon: <Monitor size={14} />, keys: 'mod+alt+m' },
  device: { label: 'Test device', icon: <Smartphone size={14} /> },
  sources: { label: 'Sources', icon: <Plug size={14} /> },
}

/**
 * Compact menu at the workspace panel's `+` button: searches files in the active folder or opens a web address,
 * and lists every place with its shortcut and an open mark when its tab is already present.
 */
export function PanelPlusMenu({
  taskId,
  filesTaskId = taskId,
  sessionId,
  onOpenPlace,
  onOpenUrl,
  onOpenFile,
}: {
  taskId: string
  /** Whose files search looks in (differs from `taskId` when a chat views a project or worktree). */
  filesTaskId?: string
  sessionId?: string
  onOpenPlace: (place: PanelPlace, alreadyOpen: boolean) => void
  onOpenUrl: (url: string) => void
  onOpenFile: (file: { repoId: string; path: string }) => void
}) {
  useLanguage()
  const ws = useWorkspace()
  const { id: host, invoke } = useHost()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [files, setFiles] = useState<{ repoId: string; path: string }[]>([])
  const [activeKey, setActiveKey] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  // The browser runs in this computer's desktop app, so it is offered only for this computer's threads.
  const browser = typeof window.ramu?.invoke === 'function' && host === ownHostId()
  const places = useMemo(() => PANEL_PLACES.filter((place) => place !== 'browser' || browser), [browser])
  const openPlaces = useMemo(
    () => openPlaceViews(ws.taskUi[taskId]?.views ?? [], sessionId),
    [ws.taskUi, taskId, sessionId],
  )
  const many = (ws.bindings[filesTaskId] ?? []).length > 1

  useEffect(() => {
    if (!open) return
    setQuery('')
    requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }))
    let disposed = false
    void invoke('files.all', filesTaskId).then(
      (value) => !disposed && setFiles(value),
      () => !disposed && setFiles([]),
    )
    return () => {
      disposed = true
    }
  }, [open, filesTaskId, invoke])

  const results = useMemo(
    () => panelMenuResults({ query, places, files, labelOf: (place) => t(PLACE_META[place].label) }),
    [query, places, files],
  )
  const isDisabled = (result: PanelMenuResult) => result.kind === 'place' && result.place === 'aside' && !sessionId
  const firstEnabledKey = results.find((result) => !isDisabled(result))?.key ?? ''

  // Keep keyboard Enter aimed at the first enabled match whenever the query or list changes.
  useEffect(() => {
    setActiveKey((current) =>
      results.some((result) => result.key === current && !isDisabled(result)) ? current : firstEnabledKey,
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `isDisabled` only depends on `sessionId`
  }, [results, firstEnabledKey, sessionId])

  const choose = (result: PanelMenuResult) => {
    if (isDisabled(result)) return
    setOpen(false)
    setQuery('')
    if (result.kind === 'url') onOpenUrl(result.url)
    else if (result.kind === 'place') onOpenPlace(result.place, openPlaces.has(result.place))
    else onOpenFile({ repoId: result.repoId, path: result.path })
  }

  const placeResults = results.filter((result) => result.kind !== 'file')
  const fileResults = results.filter(
    (result): result is Extract<PanelMenuResult, { kind: 'file' }> => result.kind === 'file',
  )

  const renderRow = (result: PanelMenuResult) => {
    const disabled = isDisabled(result)
    if (result.kind === 'url') {
      return (
        <CommandItem
          key={result.key}
          value={result.key}
          className="min-h-7 gap-2 rounded-(--radius-s) px-2 py-1 text-control data-selected:bg-hover data-selected:text-foreground"
          onSelect={() => choose(result)}
        >
          <Globe size={14} className="text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">{result.url}</span>
          <span className="ml-auto flex-none pl-2 text-caption text-(--text-3)">{t('Open in browser')}</span>
        </CommandItem>
      )
    }
    if (result.kind === 'file') {
      const repoName = many ? ws.binding(filesTaskId, result.repoId)?.repoName : undefined
      return (
        <CommandItem
          key={result.key}
          value={result.key}
          className="min-h-7 gap-2 rounded-(--radius-s) px-2 py-1 text-control data-selected:bg-hover data-selected:text-foreground"
          title={repoName ? `${repoName}/${result.path}` : result.path}
          onSelect={() => choose(result)}
        >
          <FileIcon path={result.path} size={14} />
          <span className="min-w-0 flex-1 truncate">{result.path}</span>
          {repoName && <span className="ml-auto flex-none pl-2 text-caption text-(--text-3)">{repoName}</span>}
        </CommandItem>
      )
    }
    const meta = PLACE_META[result.place]
    const isOpen = openPlaces.has(result.place)
    const keys = meta.keys ? formatKeys(meta.keys) : undefined
    return (
      <CommandItem
        key={result.key}
        value={result.key}
        disabled={disabled}
        className="min-h-7 gap-2 rounded-(--radius-s) px-2 py-1 text-control data-selected:bg-hover data-selected:text-foreground"
        title={disabled ? t('Start a conversation first') : undefined}
        onSelect={() => choose(result)}
      >
        <span className="flex flex-none items-center text-muted-foreground">{meta.icon}</span>
        <span className="min-w-0 flex-1 truncate">{t(meta.label)}</span>
        <span className="ml-auto flex flex-none items-center gap-2 pl-3">
          {isOpen && <Check size={13} className="text-foreground" aria-label={t('Already open')} />}
          {keys && (
            <span aria-hidden="true" className="text-caption text-(--text-3) tabular-nums">
              {keys}
            </span>
          )}
        </span>
      </CommandItem>
    )
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setQuery('')
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover icon p-0 size-(--action-size) flex-none justify-center"
            aria-label={t('Open tab')}
            title={t('Open tab')}
          >
            <Plus />
          </Button>
        }
      />
      <PopoverContent
        align="start"
        sideOffset={4}
        data-panel-plus-menu=""
        className="w-72 max-w-[calc(100vw-1rem)] gap-0 rounded-(--radius-m) border-0 bg-[var(--float-bg)] p-0 shadow-(--shadow-float) ring-0 [-webkit-backdrop-filter:var(--float-blur)] [backdrop-filter:var(--float-blur)]"
      >
        <Command
          label={t('Open tab')}
          shouldFilter={false}
          loop
          value={activeKey}
          onValueChange={setActiveKey}
          className="bg-transparent p-1"
        >
          <CommandInput
            ref={inputRef}
            placeholder={t('Search files or enter a URL')}
            aria-label={t('Search files or enter a URL')}
            value={query}
            onValueChange={setQuery}
          />
          <CommandList className="max-h-80 pt-1">
            {!results.length && (
              <CommandEmpty className="px-2 py-3 text-caption text-muted-foreground">
                {t('No matching files')}
              </CommandEmpty>
            )}
            {placeResults.map(renderRow)}
            {fileResults.length > 0 && (
              <div className={placeResults.length > 0 ? 'mt-1 border-t border-(--line) pt-1' : undefined}>
                {fileResults.map(renderRow)}
              </div>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
