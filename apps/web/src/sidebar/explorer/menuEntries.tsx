import { pinEntry } from '../../workspace/pinned'
import {
  ClipboardPaste,
  Copy,
  CopyPlus,
  Download,
  FileText,
  FilePlus,
  FolderPlus,
  Pencil,
  Scissors,
  SquareTerminal,
  Trash2,
} from '@/icons'
import type { DirEntry, RepositoryBinding } from '@ramu/shared/types'
import { t } from '../../i18n'
import { invoke } from '../../ipc'
import type { MenuEntry } from '../../Menu'
import { fileActionEntries, fileActions } from '../../views/fileActions'
import { formatKeys } from '../../commands'
import type { useWorkspace } from '../../workspace/workspace'
import { baseName, fullPath, parentOf } from './paths'
import { explorerClipboard, type PlaceSource, type TreeAction } from './shared'

type Ctx = {
  ws: ReturnType<typeof useWorkspace>
  hostId: string
  taskId: string
  viewTaskId?: string
  binding: RepositoryBinding
  /** The right-clicked entry, and the whole selection when it is part of a multi-selection. */
  target: DirEntry
  targets: DirEntry[]
  multi: boolean
  busy: boolean
  isLocal?: boolean
  setClip: (paths: string[], cut: boolean) => void
  /** Copies items of a remote host to this computer. */
  download: (entries: DirEntry[]) => void
  copy: (text: string) => Promise<void>
  /** What changes the folder, in a thread's own folders. Left out where files are only read, outside them. */
  change?: {
    terminalTitle?: string
    pasteDir: string
    begin: (action: TreeAction) => void
    deletePicked: (clicked?: DirEntry) => void
    placeInto: (dir: string, source: PlaceSource) => Promise<boolean>
    paste: (dir: string) => Promise<void>
    /** Files the system clipboard held when the menu opened. */
    systemFiles: string[]
  }
}

/** Leaves out separators with nothing on one side, where a place has none of the items around them. */
const spaced = (entries: MenuEntry[]): MenuEntry[] => {
  const kept = entries.filter((entry, index) => {
    const next = entries[index + 1]
    return !entry.separator || (!!next && !next.separator)
  })
  return kept[0]?.separator ? kept.slice(1) : kept
}

/** The keys the tree answers to (`onTreeKey` in RepoTree), shown beside the items they run. */
const treeKeys = () => ({
  cut: formatKeys('mod+x'),
  copy: formatKeys('mod+c'),
  paste: formatKeys('mod+v'),
  rename: 'F2',
  // The tree deletes on ⌘⌫ on a Mac and on Delete elsewhere.
  delete: formatKeys('mod') === '⌘' ? '⌘⌫' : 'Delete',
})

/**
 * Context menu of a tree row or a tree's heading, in a thread's folders and outside them: a multi-selection gets bulk
 * actions, a single entry the full set. What the place doesn't allow is left out.
 */
export function explorerMenuEntries({
  ws,
  hostId,
  taskId,
  viewTaskId = taskId,
  binding,
  target,
  targets,
  multi,
  busy,
  isLocal = true,
  setClip,
  download,
  copy,
  change,
}: Ctx): MenuEntry[] {
  // The same choice paste makes: this window's copy, unless files were copied in another app after it.
  const clip = explorerClipboard.clip
  const systemFiles = change?.systemFiles ?? []
  const fromSystem =
    systemFiles.length > 0 && !(clip && (clip.systemFiles === undefined || systemFiles.join('\n') === clip.systemFiles))
  const pasting = fromSystem ? systemFiles : (clip?.paths ?? [])
  const KEYS = treeKeys()
  const downloadEntry = (entries: DirEntry[]) =>
    isLocal
      ? []
      : [
          {
            key: 'download',
            label: (
              <>
                <Download size={14} />
                {t('Download')}
              </>
            ),
            disabled: busy,
            onSelect: () => download(entries),
          },
        ]
  return spaced(
    multi
      ? [
          ...(change
            ? [
                {
                  key: 'cut',
                  label: (
                    <>
                      <Scissors size={14} />
                      {t('Cut ')}
                      {targets.length} {t(' items')}
                    </>
                  ),
                  keys: KEYS.cut,
                  onSelect: () =>
                    setClip(
                      targets.map((entry) => entry.path),
                      true,
                    ),
                },
              ]
            : []),
          {
            key: 'copy',
            label: (
              <>
                <Copy size={14} />
                {t('Copy ')}
                {targets.length} {t(' items')}
              </>
            ),
            keys: KEYS.copy,
            onSelect: () =>
              setClip(
                targets.map((entry) => entry.path),
                false,
              ),
          },
          {
            key: 'copy-paths',
            label: t('Copy paths'),
            onSelect: () => void copy(targets.map((entry) => fullPath(binding.cwd, entry.path)).join('\n')),
          },
          ...(change
            ? [
                {
                  key: 'copy-relative',
                  label: t('Copy relative paths'),
                  onSelect: () => void copy(targets.map((entry) => entry.path).join('\n')),
                },
              ]
            : []),
          ...downloadEntry(targets),
          { key: 'separator', separator: true as const },
          ...(change
            ? [
                {
                  key: 'delete',
                  label: (
                    <>
                      <Trash2 size={14} />
                      {t('Delete {0} items…', { '0': targets.length })}
                    </>
                  ),
                  keys: KEYS.delete,
                  disabled: busy,
                  danger: true,
                  onSelect: () => change.deletePicked(target),
                },
              ]
            : []),
        ]
      : [
          ...(target.kind === 'dir'
            ? !change
              ? []
              : [
                  {
                    key: 'new-file',
                    label: (
                      <>
                        <FilePlus size={14} />
                        {t('New file…')}
                      </>
                    ),
                    disabled: busy,
                    onSelect: () => change.begin({ type: 'create', parent: target.path, kind: 'file' }),
                  },
                  {
                    key: 'new-folder',
                    label: (
                      <>
                        <FolderPlus size={14} />
                        {t('New folder…')}
                      </>
                    ),
                    disabled: busy,
                    onSelect: () => change.begin({ type: 'create', parent: target.path, kind: 'dir' }),
                  },
                  {
                    key: 'terminal',
                    label: (
                      <>
                        <SquareTerminal size={14} />
                        {t('Open terminal in ')}
                        {binding.folderOnly ? 'folder' : t('repository')}
                      </>
                    ),
                    onSelect: () =>
                      ws.openView(viewTaskId, {
                        kind: 'terminal',
                        repoId: binding.repoId,
                        ...(viewTaskId !== taskId ? { taskId, title: change.terminalTitle ?? binding.repoName } : {}),
                      }),
                  },
                ]
            : [
                {
                  key: 'open',
                  label: (
                    <>
                      <FileText size={14} />
                      {t('Open in new tab')}
                    </>
                  ),
                  onSelect: () =>
                    ws.openView(viewTaskId, {
                      kind: 'file',
                      repoId: binding.repoId,
                      path: target.path,
                      ...(viewTaskId !== taskId ? { taskId } : {}),
                    }),
                },
                pinEntry(ws, viewTaskId, {
                  kind: 'file',
                  repoId: binding.repoId,
                  path: target.path,
                  ...(viewTaskId !== taskId ? { taskId } : {}),
                }),
              ]),
          { key: 'separator-edit', separator: true as const },
          ...(target.path
            ? [
                ...(change
                  ? [
                      {
                        key: 'cut',
                        label: (
                          <>
                            <Scissors size={14} />
                            {t('Cut')}
                          </>
                        ),
                        keys: KEYS.cut,
                        onSelect: () => setClip([target.path], true),
                      },
                    ]
                  : []),
                {
                  key: 'copy',
                  label: (
                    <>
                      <Copy size={14} />
                      {t('Copy')}
                    </>
                  ),
                  keys: KEYS.copy,
                  onSelect: () => setClip([target.path], false),
                },
              ]
            : []),
          ...(change
            ? [
                {
                  key: 'paste',
                  label: (
                    <>
                      <ClipboardPaste size={14} />
                      {pasting.length === 1
                        ? t('Paste {0}', { 0: baseName(pasting[0]!) })
                        : pasting.length
                          ? t('Paste {0} items', { 0: pasting.length })
                          : t('Paste')}
                    </>
                  ),
                  disabled: busy || !pasting.length,
                  keys: KEYS.paste,
                  onSelect: () => void change.paste(change.pasteDir),
                },
              ]
            : []),
          ...(change && target.path
            ? [
                {
                  key: 'duplicate',
                  label: (
                    <>
                      <CopyPlus size={14} />
                      {t('Duplicate')}
                    </>
                  ),
                  disabled: busy,
                  onSelect: () =>
                    void change.placeInto(parentOf(target.path), {
                      kind: 'tree',
                      hostId,
                      taskId,
                      repoId: binding.repoId,
                      cwd: binding.cwd,
                      paths: [target.path],
                      cut: false,
                    }),
                },
              ]
            : []),
          { key: 'separator-paths', separator: true as const },
          ...(target.path ? downloadEntry([target]) : []),
          // Finder shows only this computer's disk; another host's entry is already shown here, in its files.
          ...(isLocal
            ? fileActionEntries(
                fileActions({ id: hostId, isLocal, invoke }, taskId, binding.repoId, target.path).filter(
                  (action) => action.key === 'reveal' || target.kind === 'file',
                ),
              )
            : []),
          {
            key: 'copy-path',
            label: (
              <>
                <Copy size={14} />
                {t('Copy path')}
              </>
            ),
            onSelect: () => void copy(fullPath(binding.cwd, target.path)),
          },
          ...(change
            ? [{ key: 'copy-relative', label: t('Copy relative path'), onSelect: () => void copy(target.path || '.') }]
            : []),
          ...(change && target.path
            ? [
                { key: 'separator', separator: true as const },
                {
                  key: 'rename',
                  label: (
                    <>
                      <Pencil size={14} />
                      {t('Rename…')}
                    </>
                  ),
                  keys: KEYS.rename,
                  disabled: busy,
                  onSelect: () => change.begin({ type: 'rename', entry: target }),
                },
                {
                  key: 'delete',
                  label: (
                    <>
                      <Trash2 size={14} />
                      {t('Delete…')}
                    </>
                  ),
                  keys: KEYS.delete,
                  disabled: busy,
                  danger: true,
                  onSelect: () => change.deletePicked(target),
                },
              ]
            : []),
        ],
  )
}
