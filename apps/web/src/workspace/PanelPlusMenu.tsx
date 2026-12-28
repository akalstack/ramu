import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/desktop-button'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Check, ChevronLeft, ChevronRight, Globe, Plus } from '@/icons'
import { openSection, type OpenPlace } from '@ramu/shared/chat/openPlaces'
import type { TerminalPlace } from '@ramu/shared/workspace/terminalPlaces'
import { matchesWords } from '@ramu/shared/search/matchWords'
import { FileIcon } from '../editor/FileIcon'
import { t, useLanguage } from '../i18n'
import { useHost } from './HostProvider'
import type { PlaceEntry } from './panelPlaces'
import { placeName, PlaceText } from './terminalPlaces'
import { useWorkspace } from './workspace'
import { openPlaceViews, panelMenuResults, type PanelMenuResult } from './workspaceModel'

/**
 * Compact menu at the workspace panel's `+` button: searches files in the active folder or opens a web address,
 * and lists the same places as the panel's start list, each with its shortcut and an open mark when its tab is already present.
 */
export function PanelPlusMenu({
  taskId,
  filesTaskId = taskId,
  sessionId,
  places: entries,
  onOpenPlace,
  terminalPlaces,
  onOpenTerminal,
  onOpenUrl,
  onOpenFile,
}: {
  taskId: string
  /** Whose files search looks in (differs from `taskId` when a chat views a project or worktree). */
  filesTaskId?: string
  sessionId?: string
  places: readonly PlaceEntry[]
  onOpenPlace: (place: OpenPlace, alreadyOpen: boolean) => void
  /** Where a terminal can open, the default first; with more than one, the Terminal row leads to the list. */
  terminalPlaces: readonly TerminalPlace[]
  onOpenTerminal: (place: TerminalPlace) => void
  onOpenUrl: (url: string) => void
  onOpenFile: (file: { repoId: string; path: string }) => void
}) {
  useLanguage()
  const ws = useWorkspace()
  const { invoke } = useHost()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [files, setFiles] = useState<{ repoId: string; path: string }[]>([])
  const [activeKey, setActiveKey] = useState('')
  /** The Terminal row's arrow was chosen: the list is where one can open. */
  const [choosing, setChoosing] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const openPlaces = useMemo(
    () => openPlaceViews(ws.taskUi[taskId]?.views ?? [], sessionId),
    [ws.taskUi, taskId, sessionId],
  )
  const many = (ws.bindings[filesTaskId] ?? []).length > 1

  useEffect(() => {
    if (!open) return
    setQuery('')
    setChoosing(false)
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
    () =>
      panelMenuResults({
        query,
        places: entries.map((entry) => entry.place),
        files,
        labelOf: (place) => entries.find((entry) => entry.place === place)!.label,
      }),
    [query, entries, files],
  )
  const canChoose = terminalPlaces.length > 1
  const shownPlaces = terminalPlaces.filter((place) => matchesWords(`${placeName(place)} ${place.path ?? ''}`, query))
  const rowKeys = (
    choosing ? shownPlaces.map((place) => `terminal:${place.key}`) : results.map((result) => result.key)
  ).join('\n')

  // Keep keyboard Enter aimed at the first match whenever the query or list changes.
  useEffect(() => {
    const keys = rowKeys.split('\n')
    setActiveKey((current) => (keys.includes(current) ? current : keys[0]!))
  }, [rowKeys])

  const showTerminalPlaces = (show: boolean) => {
    setChoosing(show)
    setQuery('')
    setActiveKey(show ? `terminal:${terminalPlaces[0]!.key}` : 'place:terminal')
    inputRef.current?.focus({ preventScroll: true })
  }
  const choose = (result: PanelMenuResult) => {
    setOpen(false)
    setQuery('')
    if (result.kind === 'url') onOpenUrl(result.url)
    else if (result.kind === 'place') onOpenPlace(result.place, openPlaces.has(result.place))
    else onOpenFile({ repoId: result.repoId, path: result.path })
  }

  const placeResults = results.filter((result) => result.kind !== 'file')
  // Unsearched, what the work made is apart from what it works with, as in the start list.
  const used = (result: PanelMenuResult) => result.kind === 'place' && openSection(result.place) === 'used'
  const placeGroups = (
    query.trim() ? [placeResults] : [placeResults.filter((row) => !used(row)), placeResults.filter(used)]
  ).filter((group) => group.length)
  const fileResults = results.filter(
    (result): result is Extract<PanelMenuResult, { kind: 'file' }> => result.kind === 'file',
  )

  const renderRow = (result: PanelMenuResult) => {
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
    const { label, icon, keys } = entries.find((entry) => entry.place === result.place)!
    const isOpen = openPlaces.has(result.place)
    return (
      <CommandItem
        key={result.key}
        value={result.key}
        className="min-h-7 gap-2 rounded-(--radius-s) px-2 py-1 text-control data-selected:bg-hover data-selected:text-foreground"
        onSelect={() => choose(result)}
      >
        <span className="flex flex-none items-center text-muted-foreground">{icon}</span>
        <span className="min-w-0 truncate">{label}</span>
        {isOpen && <Check size={13} className="flex-none text-foreground" aria-label={t('Already open')} />}
        <span className="ml-auto flex flex-none items-center gap-2 pl-3">
          {keys && (
            <span aria-hidden="true" className="text-caption text-(--text-3) tabular-nums">
              {keys}
            </span>
          )}
          {result.place === 'terminal' && canChoose && (
            <Button
              variant="ghost"
              size="icon-xs"
              tabIndex={-1}
              className="-mr-1 flex-none text-muted-foreground"
              aria-label={t('Choose where the terminal opens')}
              title={t('Choose where the terminal opens')}
              onClick={(event) => {
                event.stopPropagation()
                showTerminalPlaces(true)
              }}
            >
              <ChevronRight size={13} />
            </Button>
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
            className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground popup-open:bg-hover icon p-0 size-(--action-size) flex-none justify-center"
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
          onKeyDown={(event) => {
            const enter =
              !choosing && canChoose && event.key === 'ArrowRight' && activeKey === 'place:terminal' && !query
            const leave =
              choosing && (event.key === 'Escape' || (!query && ['ArrowLeft', 'Backspace'].includes(event.key)))
            if (!enter && !leave) return
            // Escape goes back to the menu's own list first; the next one closes it.
            event.preventDefault()
            event.stopPropagation()
            showTerminalPlaces(enter)
          }}
          className="bg-transparent p-1"
        >
          <CommandInput
            ref={inputRef}
            placeholder={choosing ? t('Where to open the terminal') : t('Search files or enter a URL')}
            aria-label={choosing ? t('Where to open the terminal') : t('Search files or enter a URL')}
            value={query}
            onValueChange={setQuery}
          />
          <CommandList className="max-h-80 pt-1">
            {choosing ? (
              <>
                <CommandItem
                  value="terminal-back"
                  className="min-h-7 gap-2 rounded-(--radius-s) px-2 py-1 text-control text-muted-foreground data-selected:bg-hover data-selected:text-foreground"
                  onSelect={() => showTerminalPlaces(false)}
                >
                  <ChevronLeft size={14} />
                  {t('Back')}
                </CommandItem>
                {shownPlaces.map((place) => (
                  <CommandItem
                    key={place.key}
                    value={`terminal:${place.key}`}
                    disabled={place.missing}
                    title={place.path}
                    className="min-h-7 items-baseline gap-3 rounded-(--radius-s) px-2 py-1 text-control data-selected:bg-hover data-selected:text-foreground"
                    onSelect={() => {
                      setOpen(false)
                      onOpenTerminal(place)
                    }}
                  >
                    <PlaceText place={place} />
                  </CommandItem>
                ))}
              </>
            ) : (
              <>
                {!results.length && (
                  <CommandEmpty className="px-2 py-3 text-caption text-muted-foreground">
                    {t('No matching files')}
                  </CommandEmpty>
                )}
                {placeGroups.map((group, at) => (
                  <div key={group[0]!.key} className={at ? 'mt-1 border-t border-(--line) pt-1' : undefined}>
                    {group.map(renderRow)}
                  </div>
                ))}
                {fileResults.length > 0 && (
                  <div className={placeResults.length > 0 ? 'mt-1 border-t border-(--line) pt-1' : undefined}>
                    {fileResults.map(renderRow)}
                  </div>
                )}
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
