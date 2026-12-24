import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { Button } from '@/components/desktop-button'
import { cn } from 'cn'
import {
  Attachment as AttachmentCard,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
  AttachmentTrigger,
} from '@/components/ui/attachment'
import { Box, CircleAlert, Copy, Download, FolderOpen, Image as ImageIcon, RotateCcw, X } from '@/icons'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { FileIcon } from '../editor/FileIcon'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Attachment } from '@ramu/shared/types'
import { glimpsedFile } from '@ramu/shared/chat/queueActions'
// Copying, saving and revealing happen on this computer (main process); what is copied or saved comes from the host.
import { copyText, invoke } from '../ipc'
import { LOCAL_HOST } from '../hosts'
import { useContextMenu } from '../Menu'
import { copyImage } from '../chat/copyImage'
import { ImageCanvas } from '../chat/ImageCanvas'
import { ViewerAction, ViewerDialog, ViewerNavButton, ViewerToolbar } from '../chat/ViewerDialog'
import { HostProvider, useHost } from '../workspace/HostProvider'
import { attachmentImage, forgetAttachmentImage, loadAttachmentImage } from './attachmentImages'
import { showInWindow } from '../chat/windowViewer'
import { playableMedia } from '@ramu/shared/playableMedia'
import { notifyError } from '../chat/Notifications'
import { isModelFile, ModelViewer } from '../interactive/ModelViewer'
import { isDocumentKind, isOldOfficeFile, mediaKind } from '@ramu/shared/mediaFile'
import { DocumentView, type DocumentKind } from '../documents/DocumentView'
import { readFileBytes } from '../documents/fileBytes'

const isImage = (file: Attachment) => file.mimeType.startsWith('image/')
/** The viewer a PDF, Word or Excel file opens in, or null for any other file. */
const documentKind = (file: Attachment): DocumentKind | null => {
  const kind = isOldOfficeFile(file.name) ? null : mediaKind(file.name, file.mimeType)
  return isDocumentKind(kind) ? kind : null
}
/**
 * Only a picture's own bytes, already read on this device, are drawn: the desktop's content policy allows `data:`
 * images and refuses `blob:` ones, which showed the browser's broken-image icon with its alt text.
 */
const drawable = (source: string | null | undefined): source is string => !!source && source.startsWith('data:image/')
const kb = (file: Attachment) => `${Math.max(1, Math.ceil(file.size / 1024))} KB`

/** Text longer than this comes from the host cut short, so it is saved rather than copied. */
const WHOLE_TEXT = 400 * 1024

/** What can be done with an attachment on this computer, wherever its host is. */
function useAttachmentActions(file: Attachment) {
  const host = useHost()
  return {
    copyImage: async () => {
      const source = await loadAttachmentImage(host.id, file.id, () => host.invoke('attachments.preview', file.id))
      if (!source) throw new Error(t('This image could not be copied'))
      await copyImage(source)
    },
    save: () => invoke('attachments.saveFrom', host.id, file.id, file.name),
    // Only a file on this computer is in a folder here.
    reveal: host.id === LOCAL_HOST ? () => invoke('attachments.reveal', file.id) : null,
  }
}

function AttachmentPreview({
  files,
  index,
  onIndexChange,
  onClose,
  opener,
}: {
  files: Attachment[]
  index: number
  onIndexChange: (index: number) => void
  onClose: () => void
  opener: HTMLElement | null
}) {
  useLanguage()
  const host = useHost()
  const file = files[index]!
  const document = documentKind(file)
  const kept = () => (isImage(file) ? attachmentImage(host.id, file.id) : undefined)
  // A picture already in this window shows at once; only one not seen here waits on the host.
  const [content, setContent] = useState<{
    image?: string | null
    text?: string | null
    model?: true
    media?: string
  } | null>(() => {
    const image = kept()
    return image ? { image } : null
  })
  const [loadError, setLoadError] = useState(false)
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)
  const actions = useAttachmentActions(file)
  useEffect(() => {
    let active = true
    setLoadError(false)
    setSize(null)
    const image = kept()
    if (image) {
      setContent({ image })
      return
    }
    setContent(null)
    const load = document
      ? Promise.resolve({})
      : isModelFile(file)
        ? Promise.resolve({ model: true as const })
        : playableMedia(file.mimeType)
          ? // Streamed, so seeking works without a download: another host's file through this app, which reads it over
            // that host's own encrypted connection, and this computer's from its service.
            host.isLocal
            ? host.invoke('attachments.stream', file.id).then(({ local }) => {
                if (!local) throw new Error('No address for this host')
                return { media: local }
              })
            : Promise.resolve({
                media: `ramu-media://attachment/${encodeURIComponent(host.id)}/${file.id}?type=${encodeURIComponent(file.mimeType)}`,
              })
          : isImage(file)
            ? loadAttachmentImage(host.id, file.id, () => host.invoke('attachments.preview', file.id)).then(
                (image) => ({
                  image,
                }),
              )
            : host.invoke('attachments.text', file.id).then((text) => ({ text }))
    void load.then(
      (value) => {
        if (active) setContent(value)
      },
      () => {
        if (active) {
          setContent({})
          setLoadError(true)
        }
      },
    )
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [file.id, host.invoke] by design; the values it reads beyond these are current as of that run
  }, [file.id, host.invoke])
  const failed = () => {
    forgetAttachmentImage(host.id, file.id)
    setContent({})
    setLoadError(true)
  }
  const step = (direction: 1 | -1) => {
    const next = index + direction
    if (files[next]) onIndexChange(next)
  }
  const navigation =
    files.length > 1
      ? {
          index,
          count: files.length,
          previousLabel: t('Previous attachment'),
          nextLabel: t('Next attachment'),
          onStep: step,
        }
      : undefined
  const text = content?.text
  const facts = [
    size ? `${size.width} × ${size.height}` : '',
    text != null ? t('{0} lines', { '0': text.split('\n').length.toLocaleString() }) : '',
    kb(file),
    files.length > 1 ? `${index + 1} / ${files.length}` : '',
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <ViewerDialog
      title={file.name}
      facts={facts}
      // Kept while a picture loads, so going from one to the next does not resize the window.
      fill={(isImage(file) || !!document) && !loadError}
      // A message that went from sending to sent drew its files again; focus returns to the same file there.
      finalFocus={() =>
        opener?.isConnected
          ? opener
          : (window.document.querySelector<HTMLElement>(`[data-attachment-id="${CSS.escape(file.id)}"]`) ?? false)
      }
      onClose={onClose}
      onKeyDown={(event) => {
        // A picture's own canvas takes the arrows: they move it once it is zoomed.
        if (isImage(file) && content?.image) return
        if (event.target instanceof Element && event.target.closest('input, textarea, video, audio, pre')) return
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        event.preventDefault()
        step(event.key === 'ArrowRight' ? 1 : -1)
      }}
      actions={
        <>
          {isImage(file) && <ViewerAction icon={<Copy size={14} />} label={t('Copy image')} run={actions.copyImage} />}
          {text != null && file.size <= WHOLE_TEXT && (
            <ViewerAction icon={<Copy size={14} />} label={t('Copy text')} run={() => copyText(text)} />
          )}
          <ViewerAction icon={<Download size={14} />} label={t('Save as…')} run={actions.save} />
          {actions.reveal && (
            <ViewerAction icon={<FolderOpen size={14} />} label={t('Show in folder')} run={actions.reveal} />
          )}
        </>
      }
    >
      <div className="group/viewer relative flex min-h-0 flex-1 flex-col">
        {document && !loadError ? (
          <DocumentView
            id={file.id}
            kind={document}
            name={file.name}
            navigation={navigation}
            load={(signal, onProgress) =>
              readFileBytes((offset) => host.invoke('attachments.chunk', file.id, offset), { signal, onProgress })
            }
            onError={() => setLoadError(true)}
          />
        ) : content?.image ? (
          <ImageCanvas
            key={file.id}
            src={content.image}
            alt={file.name}
            onSize={setSize}
            onError={failed}
            navigation={navigation}
          />
        ) : content?.text != null ? (
          <pre
            tabIndex={0}
            aria-label={t('Attachment contents')}
            className="m-0 min-h-0 flex-1 overflow-auto p-4 font-mono text-caption leading-[1.65] whitespace-pre-wrap text-foreground select-text [overflow-wrap:anywhere]"
          >
            {content.text}
          </pre>
        ) : (
          <div className="flex min-h-[160px] flex-1 items-center justify-center overflow-auto p-4">
            {content === null ? (
              <p className="text-muted-foreground" role="status">
                {t('Loading…')}
              </p>
            ) : content.media ? (
              file.mimeType.startsWith('audio/') ? (
                <audio
                  src={content.media}
                  controls
                  autoPlay
                  aria-label={file.name}
                  className="w-[min(520px,_90%)]"
                  onError={failed}
                />
              ) : (
                <video
                  src={content.media}
                  controls
                  autoPlay
                  aria-label={file.name}
                  className="max-h-[76vh] max-w-full rounded-(--radius-m) bg-black"
                  onError={failed}
                />
              )
            ) : content.model ? (
              <ModelViewer
                source={file.id}
                title={file.name}
                load={(labels) => host.invoke('attachments.modelViewer', file.id, labels)}
              />
            ) : (
              <p className="text-muted-foreground" role={loadError ? 'alert' : undefined}>
                {loadError
                  ? t('Could not load this preview. Save the attachment to open it.')
                  : t('No preview for this file type. Save it to open in another app.')}
              </p>
            )}
          </div>
        )}
        {files.length > 1 && !content?.image && (!document || loadError) && (
          <ViewerToolbar label={t('Attachments')}>
            <ViewerNavButton
              direction={-1}
              label={t('Previous attachment')}
              disabled={index <= 0}
              onClick={() => step(-1)}
            />
            <ViewerNavButton
              direction={1}
              label={t('Next attachment')}
              disabled={index >= files.length - 1}
              onClick={() => step(1)}
            />
          </ViewerToolbar>
        )}
      </div>
    </ViewerDialog>
  )
}

/** A picture's preview from this window or its host, and whether one is still on its way. */
function useThumbnail(file: Attachment) {
  const host = useHost()
  const [thumb, setThumb] = useState<string | null>(() => (isImage(file) && attachmentImage(host.id, file.id)) || null)
  const [broken, setBroken] = useState(false)
  // Until the host's preview arrives a picture shows a neutral placeholder; once it is known to have none, its icon.
  const [loading, setLoading] = useState(() => isImage(file) && !thumb)
  useEffect(() => {
    setBroken(false)
    let active = true
    if (isImage(file))
      void loadAttachmentImage(host.id, file.id, () => host.invoke('attachments.preview', file.id))
        .then(
          (image) => {
            if (active) setThumb(image)
          },
          () => {},
        )
        .finally(() => {
          if (active) setLoading(false)
        })
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [file.id, file.mimeType, host.id, host.invoke] by design; the values it reads beyond these are current as of that run
  }, [file.id, file.mimeType, host.id, host.invoke])
  return { thumb, loading, broken, setBroken }
}

function AttachmentItem({
  file,
  onRemove,
  size,
  names,
  onPreview,
}: {
  file: Attachment
  onRemove?: () => void
  size: 'normal' | 'small'
  /** Show the file name under an image (files always show it). */
  names: boolean
  onPreview: (opener: HTMLElement) => void
}) {
  useLanguage()
  const host = useHost()
  const { thumb, loading, broken, setBroken } = useThumbnail(file)
  const actions = useAttachmentActions(file)
  const card = useRef<HTMLDivElement>(null)
  const act = (label: string, run: () => Promise<unknown>) => () =>
    void run().catch((error) => notifyError(errorText(error), label))
  const context = useContextMenu(t('Attachment'), [
    {
      key: 'preview',
      label: t('Preview'),
      onSelect: () => {
        const trigger = card.current?.querySelector<HTMLElement>('[data-slot=attachment-trigger]')
        if (trigger) onPreview(trigger)
      },
    },
    ...(isImage(file)
      ? [{ key: 'copy', label: t('Copy image'), onSelect: act(t('Copy image'), actions.copyImage) }]
      : []),
    { key: 'copy-name', label: t('Copy filename'), onSelect: act(t('Copy filename'), () => copyText(file.name)) },
    { key: 'save', label: t('Save as…'), onSelect: act(t('Save as…'), actions.save) },
    ...(actions.reveal
      ? [{ key: 'reveal', label: t('Show in folder'), onSelect: act(t('Show in folder'), actions.reveal) }]
      : []),
    ...(onRemove ? [{ key: 'remove', label: t('Remove attachment'), onSelect: onRemove }] : []),
  ])
  const image = isImage(file)
  const showThumb = image && drawable(thumb) && !broken
  const tile = image && size === 'normal'
  return (
    <>
      <AttachmentCard
        ref={card}
        size={size === 'small' ? 'xs' : 'default'}
        orientation={tile ? 'vertical' : 'horizontal'}
        className={
          // A small thumbnail strip, so a few pictures leave the message box room for the words.
          tile ? 'w-14 gap-0 overflow-hidden has-data-[slot=attachment-content]:w-24' : 'max-w-60 flex-nowrap'
        }
        style={tile ? { padding: 0 } : undefined}
        onContextMenu={context.onContextMenu}
        onKeyDown={context.onKeyDown}
      >
        <AttachmentMedia variant={showThumb ? 'image' : 'icon'} className={tile ? 'rounded-[inherit]' : undefined}>
          {showThumb ? (
            <img
              src={thumb!}
              alt=""
              onError={() => {
                forgetAttachmentImage(host.id, file.id)
                setBroken(true)
              }}
            />
          ) : image && loading && !broken ? (
            <Skeleton className="size-full rounded-none bg-fill" aria-hidden />
          ) : image ? (
            <ImageIcon />
          ) : isModelFile(file) ? (
            <Box />
          ) : (
            // Its type at a glance (a spreadsheet, a PDF, code), drawn as the file tree draws it.
            <FileIcon path={file.name} size={size === 'small' ? 14 : 16} />
          )}
        </AttachmentMedia>
        {(!image || size === 'small' || names) && (
          <AttachmentContent className={tile ? 'px-2 py-1.5' : undefined}>
            <AttachmentTitle>{file.name}</AttachmentTitle>
            {size === 'normal' && <AttachmentDescription>{kb(file)}</AttachmentDescription>}
          </AttachmentContent>
        )}
        <AttachmentTrigger
          aria-label={t('Preview {0}', { '0': file.name })}
          title={`${file.name} · ${kb(file)}`}
          aria-haspopup="dialog"
          data-attachment-id={file.id}
          className="rounded-[inherit] focus-visible:ring-2 focus-visible:ring-ring/50"
          onClick={(event) => onPreview(event.currentTarget)}
        />
        {onRemove && (
          <AttachmentActions style={tile ? { top: 4, right: 4 } : undefined}>
            <AttachmentAction
              variant="secondary"
              size="icon-xs"
              aria-label={t('Remove attachment {0}', { '0': file.name })}
              title={t('Remove')}
              className={cn(
                'rounded-full border border-(--line-2) p-0 opacity-0 transition-opacity group-focus-within/attachment:opacity-100 group-hover/attachment:opacity-100',
                tile && 'size-5 [&_svg]:size-3',
              )}
              onClick={(event) => {
                event.stopPropagation()
                onRemove()
              }}
            >
              <X />
            </AttachmentAction>
          </AttachmentActions>
        )}
      </AttachmentCard>
      {context.menu}
    </>
  )
}

export function Attachments({
  files,
  onRemove,
  size = 'normal',
  names = false,
  className,
  trailing,
}: {
  files: Attachment[]
  onRemove?: (id: string) => void
  size?: 'normal' | 'small'
  names?: boolean
  className?: string
  /** Files still on their way, after the attached ones in the same row, so a new one lands at the end. */
  trailing?: ReactNode
}) {
  useLanguage()
  const host = useHost()
  const [previewId, setPreviewId] = useState<string | null>(null)
  const opener = useRef<HTMLElement | null>(null)
  const index = files.findIndex((file) => file.id === previewId)
  return (
    <AttachmentGroup
      className={cn('flex-wrap items-start gap-2 overflow-visible py-0 pt-1 [mask-image:none]', className)}
      role="group"
      aria-label={t('Attachments')}
    >
      {files.map((file) => (
        <AttachmentItem
          key={file.id}
          file={file}
          size={size}
          names={names}
          onRemove={onRemove ? () => onRemove(file.id) : undefined}
          onPreview={(element) => {
            const shown = showInWindow(element, (close) => (
              <WindowAttachmentPreview hostId={host.id} files={files} id={file.id} opener={element} onClose={close} />
            ))
            if (shown) return
            opener.current = element
            setPreviewId(file.id)
          }}
        />
      ))}
      {trailing}
      {index >= 0 && (
        <AttachmentPreview
          files={files}
          index={index}
          onIndexChange={(next) => setPreviewId(files[next]?.id ?? null)}
          onClose={() => setPreviewId(null)}
          opener={opener.current}
        />
      )}
    </AttachmentGroup>
  )
}

/** A waiting message's files on its own line: one small picture or file icon, the rest counted, opening the preview. */
export function AttachmentGlimpse({ files }: { files: Attachment[] }) {
  useLanguage()
  const host = useHost()
  const [previewId, setPreviewId] = useState<string | null>(null)
  const opener = useRef<HTMLElement | null>(null)
  const file = glimpsedFile(files)!
  const { thumb, broken, setBroken } = useThumbnail(file)
  const index = files.findIndex((entry) => entry.id === previewId)
  const names = files.map((entry) => entry.name).join(', ')
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className="queued-files h-6 min-h-6 gap-1 px-1 text-caption text-muted-foreground"
        aria-label={t('Preview {0}', { '0': names })}
        title={names}
        aria-haspopup="dialog"
        onClick={(event) => {
          const element = event.currentTarget
          const shown = showInWindow(element, (close) => (
            <WindowAttachmentPreview hostId={host.id} files={files} id={file.id} opener={element} onClose={close} />
          ))
          if (shown) return
          opener.current = element
          setPreviewId(file.id)
        }}
      >
        {isImage(file) && drawable(thumb) && !broken ? (
          <img
            src={thumb}
            alt=""
            className="size-5 rounded-(--radius-s) object-cover"
            onError={() => {
              forgetAttachmentImage(host.id, file.id)
              setBroken(true)
            }}
          />
        ) : isImage(file) ? (
          <ImageIcon size={14} />
        ) : isModelFile(file) ? (
          <Box size={14} />
        ) : (
          <FileIcon path={file.name} size={14} />
        )}
        {files.length > 1 && <span>+{files.length - 1}</span>}
      </Button>
      {index >= 0 && (
        <AttachmentPreview
          files={files}
          index={index}
          onIndexChange={(next) => setPreviewId(files[next]?.id ?? null)}
          onClose={() => setPreviewId(null)}
          opener={opener.current}
        />
      )}
    </>
  )
}

/** The viewer opened in the window's layer: it keeps its own place in `files`, as the files it came from may be gone. */
function WindowAttachmentPreview({
  hostId,
  files,
  id,
  opener,
  onClose,
}: {
  hostId: string
  files: Attachment[]
  id: string
  opener: HTMLElement
  onClose: () => void
}) {
  const [shownId, setShownId] = useState(id)
  const index = files.findIndex((file) => file.id === shownId)
  if (index < 0) return null
  return (
    <HostProvider hostId={hostId}>
      <AttachmentPreview
        files={files}
        index={index}
        onIndexChange={(next) => setShownId(files[next]?.id ?? shownId)}
        onClose={onClose}
        opener={opener}
      />
    </HostProvider>
  )
}

/** A file still on its way to the host, or one that failed to get there. */
export interface ArrivingFile {
  key: string
  name: string
  isImage: boolean
  /** The picture as read on this device, shown while it uploads. */
  preview?: string
  /** Why it did not reach the host; it stays here with Retry until removed. */
  error?: string
}

/**
 * A file being added to the message, drawn as it will look once attached: a picture as a tile with a placeholder, then
 * its own preview read on this device, under a spinner; any other file as its row. A failed one says so, with Retry.
 */
export function ArrivingAttachment({
  file,
  onRetry,
  onRemove,
}: {
  file: ArrivingFile
  onRetry?: () => void
  onRemove?: () => void
}) {
  useLanguage()
  const [broken, setBroken] = useState(false)
  const failed = !!file.error
  const tile = file.isImage
  const thumb = drawable(file.preview) && !broken ? file.preview : null
  return (
    <AttachmentCard
      size="default"
      orientation={tile ? 'vertical' : 'horizontal'}
      state={failed ? 'error' : 'uploading'}
      // An uploading picture is the very tile it becomes, so nothing moves when it lands; a failed one makes room to
      // say which file did not.
      className={cn(
        tile ? 'w-14 gap-0 overflow-hidden has-data-[slot=attachment-content]:w-24' : 'max-w-60 flex-nowrap',
      )}
      style={tile ? { padding: 0 } : undefined}
      role={failed ? 'alert' : 'status'}
      aria-busy={!failed}
      aria-label={failed ? `${file.name}: ${file.error}` : t('Adding {0}…', { 0: file.name })}
      title={failed ? file.error : file.name}
      data-arriving={failed ? 'failed' : 'uploading'}
    >
      <AttachmentMedia
        variant={thumb ? 'image' : 'icon'}
        className={cn(tile && 'rounded-[inherit]', tile && failed && 'rounded-b-none', !thumb && !failed && 'bg-fill')}
      >
        {thumb ? (
          <img src={thumb} alt="" onError={() => setBroken(true)} />
        ) : tile && !failed ? (
          <Skeleton className="absolute inset-0 size-full rounded-none bg-fill" aria-hidden />
        ) : !failed ? (
          <FileIcon path={file.name} size={16} />
        ) : null}
        {failed ? (
          <CircleAlert aria-hidden />
        ) : (
          tile && (
            <span className="absolute inset-0 flex items-center justify-center">
              <span className="flex size-7 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--raised)_80%,transparent)]">
                <Spinner
                  aria-hidden
                  role={undefined}
                  aria-label={undefined}
                  className="size-4! text-muted-foreground"
                />
              </span>
            </span>
          )
        )}
      </AttachmentMedia>
      {(!tile || failed) && (
        <AttachmentContent className={tile ? 'px-2 py-1.5' : undefined}>
          <AttachmentTitle className="text-caption">{file.name}</AttachmentTitle>
          <AttachmentDescription>{failed ? t('Not attached') : t('Adding…')}</AttachmentDescription>
        </AttachmentContent>
      )}
      {failed && (onRetry || onRemove) && (
        <AttachmentActions style={tile ? { top: 4, right: 4 } : undefined} className="gap-1">
          {onRetry && (
            <AttachmentAction
              variant="secondary"
              size="icon-xs"
              aria-label={t('Retry adding {0}', { 0: file.name })}
              title={t('Retry')}
              className={cn('rounded-full border border-(--line-2) p-0', tile && 'size-5 [&_svg]:size-3')}
              onClick={onRetry}
            >
              <RotateCcw />
            </AttachmentAction>
          )}
          {onRemove && (
            <AttachmentAction
              variant="secondary"
              size="icon-xs"
              aria-label={t('Remove attachment {0}', { '0': file.name })}
              title={t('Remove')}
              className={cn('rounded-full border border-(--line-2) p-0', tile && 'size-5 [&_svg]:size-3')}
              onClick={onRemove}
            >
              <X />
            </AttachmentAction>
          )}
        </AttachmentActions>
      )}
    </AttachmentCard>
  )
}
