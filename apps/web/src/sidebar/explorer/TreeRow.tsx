import type { CSSProperties, DragEvent, MouseEvent, KeyboardEvent, Ref } from 'react'
import { Folder, FolderOpen } from '@/icons'
import { Button } from '@/components/desktop-button'
import { visibleName } from '@ramu/shared/text'
import type { DirEntry } from '@ramu/shared/types'
import { FileRowLabel } from '../FileRow'
import { TreeCaret } from './TreeCaret'
import { t } from '../../i18n'
import type { GitMark } from './gitMarks'

export type TreeRowHandlers = {
  onContextMenu: (event: MouseEvent<HTMLButtonElement>, entry: DirEntry) => void
  onContextKey: (event: KeyboardEvent<HTMLButtonElement>, entry: DirEntry) => void
  onDragOver: (event: DragEvent, entry: DirEntry) => void
  onDragLeave: () => void
  onDrop: (event: DragEvent, entry: DirEntry) => void
  onDragEnd: () => void
  onDragStart: (event: DragEvent, entry: DirEntry) => void
  onOpenPinned: (entry: DirEntry) => void
  onClick: (event: MouseEvent<HTMLButtonElement>, entry: DirEntry) => void
}

const MARK_LABEL = { added: 'Added', modified: 'Modified', deleted: 'Deleted' } as const

/** One file or folder line of a repository tree. */
export function TreeRow({
  entry: e,
  depth,
  repoId,
  isOpen,
  isSelected,
  isPicked,
  isDropTarget,
  isMade = false,
  mark,
  rowRef,
  handlers,
}: {
  entry: DirEntry
  depth: number
  repoId: string
  isOpen: boolean
  isSelected: boolean
  isPicked: boolean
  isDropTarget: boolean
  /** Ramu's chat made this file: a brand dot marks it, as its reply links it. */
  isMade?: boolean
  /** Its Git state, or a folder's when something below it changed. */
  mark?: GitMark
  rowRef?: Ref<HTMLButtonElement>
  handlers: TreeRowHandlers
}) {
  return (
    <Button
      variant="tree"
      ref={rowRef}
      data-path={`${repoId}:${e.path}`}
      className={`tree-row [&:hover:not(:disabled)]:bg-hover [&:hover:not(:disabled)]:[border:none] [&:focus-visible]:[outline-color:var(--line-2)] [&[draggable='true']]:[-webkit-user-drag:element] flex items-center h-7 min-h-7 rounded-(--radius-s) gap-1.5 whitespace-nowrap w-full bg-transparent [border:none] p-[3px_8px_3px_4px] text-left justify-start text-foreground${mark ? ` mark-${mark.tone}` : ''} [&.mark-added]:text-ok [&.mark-deleted]:text-bad [&.mark-added_svg]:text-ok [&.mark-deleted_svg]:text-bad [&.mark-deleted_.file+span]:line-through [&.mark-deleted_.file+span]:decoration-[color-mix(in_srgb,var(--bad)_50%,transparent)]${e.kind === 'dir' && isOpen ? ' tree-folder-sticky' : ''}${isSelected ? ' selected' : ''}${isPicked ? ' picked' : ''}${isDropTarget ? ' drop-target' : ''}`}
      aria-expanded={e.kind === 'dir' ? isOpen : undefined}
      aria-current={isSelected ? 'page' : undefined}
      onContextMenu={(event) => handlers.onContextMenu(event, e)}
      onKeyDown={(event) => handlers.onContextKey(event, e)}
      onDragOver={(event) => handlers.onDragOver(event, e)}
      onDragLeave={handlers.onDragLeave}
      onDrop={(event) => handlers.onDrop(event, e)}
      onDragEnd={handlers.onDragEnd}
      title={e.path}
      draggable
      onDragStart={(event) => handlers.onDragStart(event, e)}
      style={
        {
          paddingLeft: 8 + depth * 12,
          '--tree-sticky-top': `calc(${depth} * var(--tree-row-height))`,
          '--tree-sticky-layer': Math.max(2, 40 - depth),
          scrollMarginTop: `calc(${depth + 1} * var(--tree-row-height))`,
        } as CSSProperties
      }
      onDoubleClick={() => handlers.onOpenPinned(e)}
      onClick={(event) => handlers.onClick(event, e)}
    >
      <span className="tree-row-guides" aria-hidden="true">
        {Array.from({ length: depth }, (_, index) => (
          <span key={index} className="tree-row-guide" style={{ left: 14 + index * 12 }} />
        ))}
      </span>
      {e.kind === 'dir' ? (
        <>
          <TreeCaret open={isOpen} />
          {isOpen ? (
            <FolderOpen
              size={14}
              className="tree-icon [.commit-file-A_&]:text-ok [.commit-file-D_&]:text-bad flex-none text-muted-foreground"
            />
          ) : (
            <Folder
              size={14}
              className="tree-icon [.commit-file-A_&]:text-ok [.commit-file-D_&]:text-bad flex-none text-muted-foreground"
            />
          )}
          <span className="tree-name relative top-[-1px] min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">
            {visibleName(e.name)}
          </span>
        </>
      ) : (
        <FileRowLabel path={e.path} name={visibleName(e.name)} />
      )}
      {isMade && (
        <span className="ml-1.5 size-1.5 flex-none rounded-full bg-brand" title={t('Made by the chat')}>
          <span className="sr-only">{t('Made by the chat')}</span>
        </span>
      )}
      {mark && (
        <span
          className={`ml-auto flex-none pl-2 font-mono text-micro font-medium ${mark.tone === 'added' ? 'text-ok' : mark.tone === 'deleted' ? 'text-bad' : 'text-muted-foreground'}`}
          title={t(MARK_LABEL[mark.tone])}
        >
          {mark.letter}
        </span>
      )}
    </Button>
  )
}
