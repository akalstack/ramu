import { isToolPicture, parseToolPicture } from '@ramu/shared/chat/toolPictures'
import { inlineMedia } from '@ramu/shared/chat/agentContent'
import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Copy, Download, Image as ImageIcon } from '@/icons'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { invoke } from '../ipc'
import { useHost } from '../workspace/HostProvider'
import { copyImage } from './copyImage'
import { ImageCanvas } from './ImageCanvas'
import { ViewerAction, ViewerDialog } from './ViewerDialog'
import { useContextMenu, type MenuEntry } from '../Menu'
import { showInWindow } from './windowViewer'
import { t, useLanguage } from '../i18n'

const REMOTE = /^(https?:|data:image\/|blob:)/i

/** Only a plain picture type is drawn, as for one that comes with its event. */
const toolPictureSource = (image: { mimeType: string; data: string } | null) =>
  (image && inlineMedia(image.mimeType, image.data, 'image')) ?? null

/**
 * What an image in agent output can be drawn from: a web or inline address as is, a workspace path fetched from the
 * host, since the page cannot read the host's files itself. `undefined` while it loads, `null` when it cannot load.
 */
export function useChatImage(source: string | undefined, taskId?: string): string | null | undefined {
  const { invoke } = useHost()
  const [resolved, setResolved] = useState<{ source?: string; src: string | null } | null>(null)
  const direct = !source || REMOTE.test(source)
  useEffect(() => {
    if (direct) return
    let active = true
    if (isToolPicture(source!)) {
      const picture = parseToolPicture(source!)
      void (picture ? invoke('agent.picture', picture) : Promise.resolve(null)).then(
        (image) => active && setResolved({ source, src: toolPictureSource(image) }),
        () => active && setResolved({ source, src: null }),
      )
      return () => {
        active = false
      }
    }
    if (!taskId) {
      setResolved({ source, src: null })
      return
    }
    void invoke('files.resolveLink', taskId, source!)
      .then((file) => (file ? invoke('files.image', taskId, file.repoId, file.path) : null))
      .then(
        (image) => active && setResolved({ source, src: image || null }),
        () => active && setResolved({ source, src: null }),
      )
    return () => {
      active = false
    }
  }, [direct, source, taskId, invoke])
  if (!source) return null
  if (direct) return source
  return resolved?.source === source ? resolved.src : undefined
}

interface Shown {
  src: string
  alt: string
}

/**
 * The pictures in the same conversation as `opener`, in reading order, with where `opener`'s own is among them, so the
 * viewer can step through them. A picture outside a conversation stands alone.
 */
export function conversationImages(opener: HTMLElement | null, own: Shown): { images: Shown[]; index: number } {
  const scope = opener?.closest('[data-transcript-row]')?.closest('[role="region"]')
  const found = scope
    ? [...scope.querySelectorAll<HTMLImageElement>('img[data-chat-image]')].map((img) => ({
        element: img,
        src: img.currentSrc || img.src,
        alt: img.alt,
      }))
    : []
  const index = found.findIndex((entry) => opener?.contains(entry.element))
  if (index < 0) return { images: [own], index: 0 }
  return { images: found.map(({ src, alt }) => ({ src, alt })), index }
}

type Gallery = { images: Shown[]; index: number }

/** Right-click on a picture, in the thread or the viewer, offers what the viewer's bar does. */
const imageActions = (image: Shown, open?: () => void): MenuEntry[] => [
  ...(open ? [{ key: 'open', label: t('Open larger'), onSelect: open }] : []),
  { key: 'copy', label: t('Copy image'), onSelect: () => void copyImage(image.src).catch(() => {}) },
  ...(image.src.startsWith('data:image/')
    ? [
        {
          key: 'save',
          label: t('Save as…'),
          onSelect: () => void invoke('attachments.saveImage', image.alt || t('Image'), image.src).catch(() => {}),
        },
      ]
    : /^https?:/i.test(image.src)
      ? [
          {
            key: 'address',
            label: t('Copy image address'),
            onSelect: () => void navigator.clipboard.writeText(image.src).catch(() => {}),
          },
        ]
      : []),
]

/** The viewer a picture opens in, stepping through the others of its conversation. */
function ChatImageViewer({
  initial,
  opener,
  onClose,
}: {
  initial: Gallery
  opener: HTMLElement | null
  onClose: () => void
}) {
  useLanguage()
  const [gallery, setGallery] = useState(initial)
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)
  const shown = gallery.images[gallery.index]!
  const count = gallery.images.length
  const shownMenu = useContextMenu(t('Image actions'), imageActions(shown))
  // Steps chain from the latest index, so a held key or quick clicks never repeat a step before a render has caught up.
  const step = (direction: 1 | -1) => {
    setGallery((now) => {
      const index = now.index + direction
      return now.images[index] ? { ...now, index } : now
    })
    setSize(null)
  }
  return (
    <ViewerDialog
      title={shown.alt || t('Image')}
      facts={[size ? `${size.width} × ${size.height}` : '', count > 1 ? `${gallery.index + 1} / ${count}` : '']
        .filter(Boolean)
        .join(' · ')}
      fill
      finalFocus={() => (opener?.isConnected ? opener : false)}
      onClose={onClose}
      actions={
        <>
          <ViewerAction icon={<Copy size={14} />} label={t('Copy image')} run={() => copyImage(shown.src)} />
          {shown.src.startsWith('data:image/') && (
            <ViewerAction
              icon={<Download size={14} />}
              label={t('Save as…')}
              run={() => invoke('attachments.saveImage', shown.alt || t('Image'), shown.src)}
            />
          )}
        </>
      }
    >
      <div className="relative flex min-h-0 flex-1 flex-col" onContextMenu={shownMenu.onContextMenu}>
        {shownMenu.menu}
        <ImageCanvas
          key={`${gallery.index}:${shown.src}`}
          src={shown.src}
          alt={shown.alt || t('Image')}
          onSize={setSize}
          onStep={count > 1 ? step : undefined}
        />
        {count > 1 &&
          ([-1, 1] as const).map((direction) => (
            <Button
              key={direction}
              data-image-chrome
              variant="secondary"
              size="icon"
              className={cn(
                'absolute top-1/2 -translate-y-1/2 rounded-full [box-shadow:var(--shadow-float)] disabled:opacity-0',
                direction < 0 ? 'left-3' : 'right-3',
              )}
              aria-label={t(direction < 0 ? 'Previous image' : 'Next image')}
              title={t(direction < 0 ? 'Previous image' : 'Next image')}
              disabled={!gallery.images[gallery.index + direction]}
              onClick={() => step(direction)}
            >
              {direction < 0 ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}
            </Button>
          ))}
      </div>
    </ViewerDialog>
  )
}

/**
 * An image in agent output that opens larger when clicked, at its own size up to the window, so a screenshot or a
 * diagram can be read without saving it first. With other pictures in the conversation, the viewer steps to them with
 * its arrows or the arrow keys. The viewer opens in the window's layer, so it stays open while the reply around the
 * picture is still arriving and its row is drawn again.
 */
/** A chat picture's own look: at its size, up to the column's width and 320px tall. */
const CHAT_IMAGE_CLASS = 'block max-w-full max-h-80 object-contain rounded-(--radius-s) bg-fill'
/**
 * The frame a chat picture holds until it has loaded: 320px tall, the height a screenshot or photo wider than the column
 * settles at, so the text under it stays where it is as most pictures arrive.
 */
const CHAT_IMAGE_FRAME_CLASS = 'block h-80 max-w-full aspect-[8/5] rounded-(--radius-s) bg-fill'

/**
 * What each picture turned out to be, `null` when it could not be drawn, so a thread opened again lays it out at its
 * final size from the first frame instead of holding the standard frame and then shrinking.
 */
const drawn = new Map<string, { width: number; height: number } | null>()
function remember(key: string, size: { width: number; height: number } | null) {
  drawn.delete(key)
  drawn.set(key, size)
  if (drawn.size > 500) drawn.delete(drawn.keys().next().value!)
}
/** An inline picture's address is its whole contents, which the cache must not keep alive. */
const drawnKey = (source: string) => (source.length > 512 ? `${source.length}:${source.slice(-128)}` : source)
/** The box CHAT_IMAGE_CLASS gives a picture of this size. */
const drawnStyle = ({ width, height }: { width: number; height: number }) => ({
  width: Math.min(width, (320 * width) / height),
  aspectRatio: `${width} / ${height}`,
})

export function ChatImage({
  src,
  alt,
  className = CHAT_IMAGE_CLASS,
  onError,
  cacheKey = drawnKey(src),
}: {
  src: string
  alt?: string
  className?: string
  onError?: () => void
  /** Names the picture across loads; a fetched one is named by the address it was asked for. */
  cacheKey?: string
}) {
  useLanguage()
  const opener = useRef<HTMLButtonElement>(null)
  // A picture drawn at its own look holds its frame until it loads; one sized by its caller (a thumbnail) needs none.
  const [loaded, setLoaded] = useState<string | null>(null)
  const plain = className === CHAT_IMAGE_CLASS
  const known = plain ? drawn.get(cacheKey) : undefined
  const framed = plain && !known && loaded !== src
  // Only where the window has no viewer layer of its own.
  const [local, setLocal] = useState<Gallery | null>(null)
  const label = alt || t('Image')
  const open = () => {
    const element = opener.current
    const gallery = conversationImages(element, { src, alt: label })
    const shown = showInWindow(element, (close) => (
      <ChatImageViewer initial={gallery} opener={element} onClose={close} />
    ))
    if (!shown) setLocal(gallery)
  }
  const thumbMenu = useContextMenu(t('Image actions'), imageActions({ src, alt: label }, open))
  return (
    <>
      <Button
        ref={opener}
        variant="ghost"
        // Aligned to the top: on the text baseline it left room under the picture that its loading frame does not have.
        className="h-auto max-w-full cursor-zoom-in border-0 p-0 align-top hover:bg-transparent"
        aria-label={t('Open {0} larger', { '0': label })}
        title={t('Open larger')}
        onClick={open}
        onContextMenu={thumbMenu.onContextMenu}
        onKeyDown={thumbMenu.onKeyDown}
      >
        <img
          src={src}
          alt={label}
          data-chat-image
          className={framed ? CHAT_IMAGE_FRAME_CLASS : className}
          style={known ? drawnStyle(known) : undefined}
          onLoad={(event) => {
            const { naturalWidth: width, naturalHeight: height } = event.currentTarget
            if (plain && width && height) remember(cacheKey, { width, height })
            setLoaded(src)
          }}
          onError={onError}
        />
      </Button>
      {thumbMenu.menu}
      {local && <ChatImageViewer initial={local} opener={opener.current} onClose={() => setLocal(null)} />}
    </>
  )
}

/** A Markdown image in a reply: the workspace file it names is fetched from the host, and it opens larger on click. */
export function ChatMarkdownImage({
  src,
  alt,
  taskId,
  className,
}: {
  src?: string
  alt?: string
  taskId?: string
  /** The picture's own classes, such as a thumbnail's size; a chat image's otherwise. */
  className?: string
}) {
  useLanguage()
  const resolved = useChatImage(src, taskId)
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [resolved])
  const key = `${taskId ?? ''}\n${drawnKey(src ?? '')}`
  const known = className ? undefined : drawn.get(key)
  const unavailable = failed || resolved === null || (resolved === undefined && known === null)
  useEffect(() => {
    if (src && (failed || resolved === null)) remember(key, null)
  }, [src, key, failed, resolved])
  // Fetching from the host: the frame the picture will fill, so what follows does not move down when it arrives.
  if (resolved === undefined && !unavailable)
    return (
      <span
        role="img"
        aria-label={alt || src}
        className={className ?? (known ? 'block max-w-full rounded-(--radius-s) bg-fill' : CHAT_IMAGE_FRAME_CLASS)}
        style={known ? drawnStyle(known) : undefined}
      />
    )
  if (!resolved || unavailable)
    return (
      <span className="inline-flex items-center gap-2 rounded-(--radius-s) bg-fill p-2 text-caption text-muted-foreground">
        <ImageIcon size={14} />
        {alt || t('Image preview unavailable')}
      </span>
    )
  return <ChatImage src={resolved} alt={alt} className={className} cacheKey={key} onError={() => setFailed(true)} />
}
