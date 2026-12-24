import { useEffect, useState } from 'react'
import { Button } from '@/components/desktop-button'
import type { RepositoryBinding, ViewDescriptor } from '@ramu/shared/types'
import { t, useLanguage } from '../i18n'
import { useHost } from '../workspace/HostProvider'
import { useHostRuntime, useWorkspace } from '../workspace/workspace'
import { FileProblem } from './FileProblem'
import { notifyError } from '../chat/Notifications'
import { errorText } from '../lib/errors'
import { isModelPath, ModelViewer } from '../interactive/ModelViewer'
import { ImageCanvas } from '../chat/ImageCanvas'
import { copyImage } from '../chat/copyImage'
import { ViewerAction } from '../chat/ViewerDialog'
import { useContextMenu } from '../Menu'
import { Copy, FolderOpen } from '@/icons'
import { isDocumentKind, isOldOfficeFile, mediaKind } from '@ramu/shared/mediaFile'
import { DocumentProblem, DocumentView, type DocumentKind } from '../documents/DocumentView'
import { readFileBytes } from '../documents/fileBytes'
import { useFolderImages, useMedia } from './folderMedia'

/**
 * Video a phone plays and this window's browser does not. A HEIC picture opens here all the same: the canvas says it
 * cannot show it, and the folder's other pictures stay a step away.
 */
const NOT_HERE = /\.m4v$/i
/** Whether a file opens in a viewer of its own rather than as text. */
export const isMedia = (path: string) => mediaKind(path) !== null && !NOT_HERE.test(path)
/** Text that also reads as a table. */
export const isTable = (path: string) => /\.(csv|tsv)$/i.test(path)
export const isSvg = (path: string) => /\.svg$/i.test(path)

const size = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.ceil(bytes / 1024))} KB`

/** Read-only preview of non-text files opened from the explorer; it reloads when the file changes on disk. */
export function MediaFileView({
  taskId,
  view,
  binding,
  onViewSource,
}: {
  taskId: string
  view: Extract<ViewDescriptor, { kind: 'file' }>
  binding: RepositoryBinding
  /** Offered for SVG and CSV, which open as an image or a table but stay editable as text. */
  onViewSource?: () => void
}) {
  useLanguage()
  if (isModelPath(view.path)) return <ModelFileView taskId={taskId} view={view} binding={binding} />
  const media = mediaKind(view.path)
  const kind = isTable(view.path) ? 'table' : isDocumentKind(media) ? media : null
  if (kind)
    return (
      <DocumentFileView
        key={`${binding.repoId}:${view.path}`}
        taskId={taskId}
        view={view}
        binding={binding}
        kind={kind}
        onViewSource={onViewSource}
      />
    )
  return <MediaPreview taskId={taskId} view={view} binding={binding} onViewSource={onViewSource} />
}

const KIND_NAMES: Record<DocumentKind, string> = {
  pdf: 'PDF',
  word: 'Word document',
  sheet: 'Excel workbook',
  table: 'Table',
}

/** A PDF, Word, Excel or CSV file, reloaded in place when it changes on disk. */
function DocumentFileView({
  taskId,
  view,
  binding,
  kind,
  onViewSource,
}: {
  taskId: string
  view: Extract<ViewDescriptor, { kind: 'file' }>
  binding: RepositoryBinding
  kind: DocumentKind
  onViewSource?: () => void
}) {
  const { invoke, isLocal } = useHost()
  const { on } = useHostRuntime()
  const [revision, setRevision] = useState(0)
  const [bytes, setBytes] = useState<number | null>(null)
  const [problem, setProblem] = useState<{ error: unknown } | null>(null)
  useEffect(
    () =>
      on('fs:changed', ({ cwd, path }) => {
        if (cwd !== binding.cwd || path !== view.path) return
        setProblem(null)
        setRevision((value) => value + 1)
      }),
    [on, binding.cwd, view.path],
  )
  const name = view.path.split('/').at(-1) ?? view.path
  // Finder shows only this computer's disk; from there the file opens in its own app.
  const reveal = isLocal ? () => invoke('files.reveal', taskId, binding.repoId, view.path) : null
  const onReveal = reveal && (() => void reveal().catch((error) => notifyError(errorText(error), t('Show in folder'))))
  if (problem)
    return (
      <FileProblem
        error={problem.error}
        taskId={taskId}
        viewId={view.id}
        binding={binding}
        path={view.path}
        onRetry={() => {
          setProblem(null)
          setRevision((value) => value + 1)
        }}
      />
    )
  return (
    <div className="media-view flex flex-col h-full min-h-0 min-w-0">
      <div className="flex items-center gap-2 p-[6px_12px] text-caption text-muted-foreground [border-bottom:1px_solid_var(--line)]">
        <span className="truncate">{name}</span>
        {/* In a narrow pane these give way before the name does. */}
        <span className="min-w-0 shrink-[99] truncate tabular-nums">
          {[t(KIND_NAMES[kind]), bytes === null ? '' : size(bytes)].filter(Boolean).join(' · ')}
        </span>
        <span className="ml-auto flex flex-none items-center gap-1">
          {reveal && <ViewerAction icon={<FolderOpen size={14} />} label={t('Show in folder')} run={reveal} />}
          {onViewSource && (
            <Button variant="ghost" size="sm" onClick={onViewSource}>
              {t('View source')}
            </Button>
          )}
        </span>
      </div>
      {isOldOfficeFile(name) ? (
        <DocumentProblem problem="old" onReveal={onReveal} />
      ) : (
        <DocumentView
          id={view.path}
          kind={kind}
          name={name}
          revision={revision}
          load={async (signal, onProgress) => {
            const loaded = await readFileBytes(
              (offset) => invoke('files.chunk', taskId, binding.repoId, view.path, offset),
              { signal, onProgress, whole: () => invoke('files.media', taskId, binding.repoId, view.path) },
            )
            setBytes(loaded.length)
            return loaded
          }}
          onError={(error) => setProblem({ error })}
          onReveal={onReveal}
        />
      )}
    </div>
  )
}

/** A model in the project, reloaded when it changes on disk. */
function ModelFileView({
  taskId,
  view,
  binding,
}: {
  taskId: string
  view: Extract<ViewDescriptor, { kind: 'file' }>
  binding: RepositoryBinding
}) {
  const { invoke } = useHost()
  const { on } = useHostRuntime()
  const [revision, setRevision] = useState(0)
  useEffect(
    () =>
      on('fs:changed', ({ cwd, path }) => {
        if (cwd === binding.cwd && path === view.path) setRevision((value) => value + 1)
      }),
    [on, binding.cwd, view.path],
  )
  const name = view.path.split('/').at(-1) ?? view.path
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col overflow-auto p-3">
      <ModelViewer
        source={`${binding.cwd}/${view.path}#${revision}`}
        title={name}
        load={(labels) => invoke('files.modelViewer', taskId, binding.repoId, view.path, labels)}
      />
    </div>
  )
}

function MediaPreview({
  taskId,
  view,
  binding,
  onViewSource,
}: {
  taskId: string
  view: Extract<ViewDescriptor, { kind: 'file' }>
  binding: RepositoryBinding
  onViewSource?: () => void
}) {
  const ws = useWorkspace()
  const image = mediaKind(view.path) === 'image'
  const images = useFolderImages(taskId, binding, view.path, image)
  const { media, problem, retry } = useMedia(taskId, binding, view.path, images)
  // The picture that could not be drawn, and the size of the one that was.
  const [broken, setBroken] = useState<string | null>(null)
  const [dimensions, setDimensions] = useState<{ url: string; text: string } | null>(null)
  const name = view.path.split('/').at(-1) ?? view.path
  const url = media?.url
  // The same actions as the image viewer, on a right-click of the picture.
  const imageMenu = useContextMenu(t('Image actions'), [
    { key: 'copy', label: t('Copy image'), onSelect: () => void (url && copyImage(url).catch(() => {})) },
    ...(onViewSource ? [{ key: 'source', label: t('View source'), onSelect: onViewSource }] : []),
  ])
  const fileProblem = problem !== null && (
    <FileProblem error={problem} taskId={taskId} viewId={view.id} binding={binding} path={view.path} onRetry={retry} />
  )
  if (!image && fileProblem) return fileProblem
  if (!image && !media) return null
  const kind = image ? 'image' : media!.mimeType.split('/')[0]
  const index = images.indexOf(view.path)
  return (
    <div className="media-view flex flex-col h-full min-h-0 min-w-0">
      <div className="flex items-center gap-2 p-[6px_12px] text-caption text-muted-foreground [border-bottom:1px_solid_var(--line)]">
        <span className="truncate">{name}</span>
        <span className="tabular-nums">
          {media &&
            [media.mimeType, size(media.size), dimensions?.url === media.url ? dimensions.text : '']
              .filter(Boolean)
              .join(' · ')}
        </span>
        <span className="ml-auto flex flex-none items-center gap-1">
          {kind === 'image' && url && (
            <ViewerAction key={url} icon={<Copy size={14} />} label={t('Copy image')} run={() => copyImage(url)} />
          )}
          {onViewSource && (
            <Button variant="ghost" size="sm" onClick={onViewSource}>
              {t('View source')}
            </Button>
          )}
        </span>
      </div>
      {kind === 'image' ? (
        // The image viewer's own canvas: fit, zoom with the bar or the wheel, rotate, and drag to move a zoomed picture.
        <div className="relative flex min-h-0 flex-1 flex-col bg-surface" onContextMenu={imageMenu.onContextMenu}>
          {imageMenu.menu}
          <ImageCanvas
            src={url && url !== broken ? url : null}
            alt={name}
            arrowsNeedFocus
            notice={
              fileProblem ||
              (url && url === broken ? (
                <p className="m-auto text-bad" role="alert">
                  {t('This image could not be displayed.')}
                </p>
              ) : null)
            }
            onSize={(natural) => url && setDimensions({ url, text: `${natural.width}×${natural.height}` })}
            onError={() => setBroken(url ?? null)}
            navigation={
              index < 0 || images.length < 2
                ? undefined
                : {
                    index,
                    count: images.length,
                    previousLabel: t('Previous image'),
                    nextLabel: t('Next image'),
                    onStep: (by) => {
                      const next = images[index + by]
                      if (next) ws.showFileInView(view.id, next)
                    },
                  }
            }
          />
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-auto grid place-items-center p-3 bg-surface">
          {kind === 'video' ? (
            <video controls src={url} className="max-w-full max-h-full" aria-label={name} />
          ) : (
            <audio controls src={url} className="w-full max-w-xl" aria-label={name} />
          )}
        </div>
      )}
    </div>
  )
}
