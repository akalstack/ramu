import { Check, ChevronDown, ChevronRight } from '@/icons'
import { useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ChangeFile } from '@ramu/shared/types'
import { CountBadge } from '@/components/count-badge'
import { Button } from '@/components/desktop-button'
import { t, useLanguage } from '../i18n'
import { SearchInput } from '../SearchInput'
import { VirtualList } from '../lib/VirtualList'
import { useKeptState } from '../lib/folds'
import { useAppSettings } from '../settings/AppSettings'

/** What the list needs of a file, shared by a run's changes and a pull request's files. */
export type ReviewTreeFile = Pick<ChangeFile, 'id' | 'path'> &
  Partial<Pick<ChangeFile, 'binary' | 'addedLines' | 'removedLines'>>

const ROW_CLASS =
  'review-tree-row [&:hover:not(:disabled)]:bg-hover [&:hover:not(:disabled)]:[border:0] [&.active]:bg-(--selected) [&_svg]:flex-none [&_svg]:text-text-3 [&_.review-tree-viewed]:text-ok flex items-center gap-1.5 w-full min-h-7 p-[0_8px] [border:0] rounded-(--radius-s) bg-transparent text-caption text-left cursor-pointer'

const NONE: ReadonlySet<string> = new Set()

/** File list beside the diffs: click to jump to a file, or to open it when the diff is shown one file at a time. */
export function ReviewFileTree({
  treeKey,
  files,
  counts,
  activeId,
  onPick,
  viewedFiles,
  children,
}: {
  /** What the files belong to, whose folders stay as the person left them. */
  treeKey: string
  files: ReviewTreeFile[]
  /** Comments waiting to be sent, by file id. */
  counts: Map<string, number>
  viewedFiles: Set<string>
  activeId?: string
  onPick: (fileId: string) => void
  /** Shown under the list, such as what changed outside this thread. */
  children?: React.ReactNode
}) {
  useLanguage()
  const [filter, setFilter] = useState('')
  const [closed, setClosed] = useKeptState<ReadonlySet<string>>(`review-tree:${treeKey}`, () => new Set())
  type Node = { name: string; path: string; dirs: Map<string, Node>; files: ReviewTreeFile[] }
  const { preferences } = useAppSettings()
  const needle = useDeferredValue(filter).trim().toLowerCase()
  // A filter opens every folder with a match; one closed while filtering stays closed for that filter only.
  const [filtered, setFiltered] = useState<{ needle: string; closed: ReadonlySet<string> }>({
    needle: '',
    closed: new Set(),
  })
  const shut = !needle ? closed : filtered.needle === needle ? filtered.closed : NONE
  const treeRoot = useRef<HTMLElement>(null)
  const [flat, setFlat] = useState(false)
  useLayoutEffect(() => {
    const element = treeRoot.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setFlat(entry.contentRect.width < 180)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const tree = useMemo(() => {
    const root: Node = { name: '', path: '', dirs: new Map(), files: [] }
    for (const file of files) {
      if (needle && !file.path.toLowerCase().includes(needle)) continue
      const parts = file.path.split('/')
      let node = root
      for (const part of parts.slice(0, -1)) {
        const path = node.path ? `${node.path}/${part}` : part
        if (!node.dirs.has(part)) node.dirs.set(part, { name: part, path, dirs: new Map(), files: [] })
        node = node.dirs.get(part)!
      }
      node.files.push(file)
    }
    return root
  }, [files, needle])
  type Row =
    | { key: string; depth: number; dir: Node; merged: string[]; open: boolean }
    | { key: string; depth: number; file: ReviewTreeFile }
  const rows = useMemo(() => {
    const result: Row[] = []
    if (flat)
      return files
        .filter((file) => !needle || file.path.toLowerCase().includes(needle))
        .sort((a, b) => a.path.localeCompare(b.path))
        .map((file) => ({ key: `file:${file.id}`, depth: 0, file }))
    const visit = (node: Node, depth: number) => {
      for (let dir of [...node.dirs.values()].sort((a, b) => a.name.localeCompare(b.name))) {
        // A folder whose only content is one folder shows as one row (apps/server/src), as editors compact them.
        const merged = [dir.path]
        let only = dir.dirs.size === 1 && !dir.files.length ? [...dir.dirs.values()][0] : undefined
        while (only) {
          merged.push(only.path)
          dir = { ...only, name: `${dir.name}/${only.name}` }
          only = dir.dirs.size === 1 && !dir.files.length ? [...dir.dirs.values()][0] : undefined
        }
        // A folder closed before a new file split or joined its row is still closed.
        const open = !merged.some((path) => shut.has(path))
        result.push({ key: `dir:${dir.path}`, depth, dir, merged, open })
        if (open) visit(dir, depth + 1)
      }
      for (const file of [...node.files].sort((a, b) => a.path.localeCompare(b.path)))
        result.push({ key: `file:${file.id}`, depth, file })
    }
    visit(tree, 0)
    return result
  }, [tree, shut, needle, flat, files])
  const render = (row: Row) =>
    'dir' in row ? (
      <Button
        variant="tree"
        type="button"
        className={`${ROW_CLASS} dir text-muted-foreground`}
        style={{ paddingLeft: 8 + row.depth * 12 }}
        aria-expanded={row.open}
        onClick={() => {
          const next = new Set(shut)
          if (row.open) next.add(row.dir.path)
          else for (const path of row.merged) next.delete(path)
          if (needle) setFiltered({ needle, closed: next })
          else setClosed(next)
        }}
      >
        {row.open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        <span className="review-tree-name flex-1 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">
          {row.dir.name}
        </span>
      </Button>
    ) : (
      <Button
        variant="tree"
        type="button"
        className={`${ROW_CLASS} file ${viewedFiles.has(row.file.id) ? 'text-muted-foreground' : 'text-foreground'}${activeId === row.file.id ? ' active' : ''}`}
        style={{ paddingLeft: flat ? 8 : 8 + row.depth * 12 + 17 }}
        title={row.file.path}
        onClick={() => onPick(row.file.id)}
      >
        <span className="review-tree-name flex-1 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">
          {row.file.path.slice(row.file.path.lastIndexOf('/') + 1)}
        </span>
        {counts.get(row.file.id) ? (
          <CountBadge
            count={counts.get(row.file.id)}
            aria-label={t('{0} comments', { '0': counts.get(row.file.id) })}
          />
        ) : null}
        {viewedFiles.has(row.file.id) && <Check size={13} className="review-tree-viewed" aria-label={t('Viewed')} />}
        {!row.file.binary && row.file.addedLines !== undefined && (
          <span className="review-tree-stat inline-flex flex-none gap-1.5 font-mono text-[length:11px]">
            <span className="lines-added text-ok">+{row.file.addedLines}</span>
            {!!row.file.removedLines && <span className="lines-removed text-bad">−{row.file.removedLines}</span>}
          </span>
        )}
      </Button>
    )
  return (
    <aside
      ref={treeRoot}
      data-flat={flat || undefined}
      className="review-tree flex min-h-0 min-w-0 flex-col gap-1.5 overflow-hidden p-2 [border-right:1px_solid_var(--line)] [&_.review-tree-filter]:m-0 [&_.search-input]:w-full [&_.search-input:not(:hover,:focus)]:bg-transparent!"
      aria-label={t('Changed files')}
    >
      <SearchInput
        className="review-tree-filter"
        aria-label={t('Filter files')}
        placeholder={t('Filter files…')}
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
        onClear={() => setFilter('')}
      />
      <VirtualList
        items={rows}
        rowHeight={Math.max(28, preferences.fontSize + 12)}
        itemKey={(row) => row.key}
        renderItem={render}
        overlay
        className="review-tree-list min-h-0 flex-1 [overflow-anchor:none]"
        resetKey={`${needle}:${flat}`}
        revealKey={activeId ? `file:${activeId}` : undefined}
      />
      {children}
    </aside>
  )
}
