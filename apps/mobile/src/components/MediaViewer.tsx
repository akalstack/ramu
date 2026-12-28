import { Spinner } from './Spinner'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Modal, ScrollView, View } from 'react-native'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { FileQuestion, Share } from '../icons'
import { useSay } from '../i18n'
import { formatSize } from '@ramu/shared/formatSize'
import { isDocumentKind, mediaKind, type MediaKind } from '@ramu/shared/mediaFile'
import { openMedia, type MediaRequest, type MediaSource } from '../runtime/mediaSource'
import { keepDataUrl, keepDownload, keepMedia, shareMedia, stillKept } from '../runtime/mediaKeep'
import { failed } from '../runtime/feedback'
import { useStore } from '../runtime/store'
import { font, radius, space, useTheme } from '../theme'
import { checkModelSize } from '../runtime/modelSize'
import { HostModelFrame } from './ModelViewer'
import { SmoothImage } from './SmoothImage'
import MediaPlayer from './MediaPlayer'
import PdfView from './PdfView'
import { ControlPill, ViewerHeader } from './ViewerChrome'
import { Button, T } from './ui'

/** What a file opened from a host is doing: waiting, being copied to this phone, ready, or not available. */
export type OpenedMedia =
  | { phase: 'idle' }
  | { phase: 'loading'; copied: number; size: number }
  | { phase: 'ready'; source: MediaSource }
  | { phase: 'failed'; message: string }

/** A file being brought to the phone to be shared, and how much of it is here. */
export interface Sharing {
  copied: number
  size: number
}

const percentOf = ({ copied, size }: Sharing) => Math.min(100, Math.round((copied / size) * 100))

/** What a share button says: its action, or how far the copy it waits for is. */
export const shareLabel = (sharing: Sharing | null, say: ReturnType<typeof useSay>) =>
  !sharing
    ? say('Share or save')
    : sharing.size > 0
      ? say('Copying to this device… {0}%', { 0: String(percentOf(sharing)) })
      : say('Opening…')

/**
 * Opens a host file for a viewer: `auto` starts at once (a video, a picture, a PDF) and otherwise nothing is copied
 * until it is asked for (a file that cannot be shown, which is only copied to be shared). `share` copies the file to
 * this phone if it is only streaming, then offers it to the share sheet, which also saves it. What is on screen, such as
 * a video that plays, goes on meanwhile, and `sharing` says how far the copy is.
 */
export function useOpenedMedia(computerId: string, request: MediaRequest, auto: boolean) {
  const store = useStore()
  const say = useSay()
  const latest = useRef(store)
  latest.current = store
  const [state, setState] = useState<OpenedMedia>({
    phase: auto ? 'loading' : 'idle',
    copied: 0,
    size: 0,
  } as OpenedMedia)
  const [sharing, setSharing] = useState<Sharing | null>(null)
  const [attempt, setAttempt] = useState(0)
  const opening = useRef<Promise<MediaSource | null>>(Promise.resolve(null))
  /** The copy being shared; a second tap starts no other. */
  const copying = useRef<AbortController | null>(null)
  const copied = useRef<MediaSource | null>(null)
  const identity = JSON.stringify([computerId, request])
  const sealed = !!store.computers.find((host) => host.id === computerId)?.sealKey

  /** Opens the file, copied whole to this phone when `copy` is set. */
  const open = (copy: boolean, signal: AbortSignal, onProgress: (copied: number, size: number) => void) => {
    const host = latest.current.computers.find((entry) => entry.id === computerId)
    if (!host) throw new Error('This host is not available.')
    return openMedia(
      {
        computerId,
        invoke: (method, ...args) =>
          (latest.current.invoke as (id: string, method: string, ...args: unknown[]) => Promise<unknown>)(
            computerId,
            method,
            ...args,
          ),
        address: host.address,
        sealed: !!host.sealKey,
        keep: (read, copyOf) => keepMedia({ name: request.name, copyOf, read, onProgress, signal }),
        keepDataUrl: (dataUrl, copyOf) => keepDataUrl(request.name, copyOf, dataUrl),
        keepDownload: (url, copyOf) => keepDownload(request.name, copyOf, url),
      },
      request,
      { copy },
    )
  }
  const words = (error: unknown) => say(error instanceof Error ? error.message : String(error))

  useEffect(() => {
    if (!auto) {
      setState({ phase: 'idle' })
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    const show = (next: OpenedMedia) => {
      if (!signal.aborted) setState(next)
    }
    show({ phase: 'loading', copied: 0, size: 0 })
    const run = async () => {
      try {
        const source = await open(false, signal, (copied, size) => show({ phase: 'loading', copied, size }))
        show({ phase: 'ready', source })
        return signal.aborted ? null : source
      } catch (error) {
        show({ phase: 'failed', message: words(error) })
        return null
      }
    }
    opening.current = run()
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [file, auto, retry] by design; the store and the words are read at call time
  }, [identity, auto, attempt])
  useEffect(
    () => () => {
      copying.current?.abort()
      copying.current = copied.current = null
      opening.current = Promise.resolve(null)
      setSharing(null)
    },
    [identity],
  )

  const share = useCallback(async () => {
    if (copying.current) return
    const controller = (copying.current = new AbortController())
    const { signal } = controller
    try {
      setSharing({ copied: 0, size: 0 })
      const here = (source: MediaSource | null) => (source && !source.streamed && stillKept(source.uri) ? source : null)
      const source =
        here(copied.current) ??
        here(await opening.current) ??
        (signal.aborted
          ? null
          : await open(true, signal, (copied, size) => {
              if (!signal.aborted) setSharing({ copied, size })
            }))
      if (!source || signal.aborted) return
      copied.current = source
      if (!(await shareMedia(source.uri, request.name)))
        failed(new Error(say('Sharing is not available on this device.')))
    } catch (error) {
      if (!signal.aborted) failed(words(error))
    } finally {
      if (copying.current === controller) {
        copying.current = null
        setSharing(null)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs per file; the store and the words are read at call time
  }, [identity])

  return { state, sealed, sharing, retry: () => setAttempt((value) => value + 1), share }
}

/** A bar and the share done so far, for a file that is being brought to the phone. */
function CopyProgress({ copied, size }: Sharing) {
  const say = useSay()
  const { c } = useTheme()
  const percent = size > 0 ? percentOf({ copied, size }) : 0
  return (
    <View style={{ width: '100%', maxWidth: 320, gap: space.s, alignItems: 'center' }}>
      <Spinner color={c.text2} />
      <View
        accessibilityRole="progressbar"
        accessibilityValue={{ min: 0, max: 100, now: percent }}
        style={{ width: '100%', height: 4, borderRadius: 2, backgroundColor: c.fill }}
      >
        <View style={{ width: `${percent}%`, height: 4, borderRadius: 2, backgroundColor: c.text }} />
      </View>
      <T size={font.caption} tone="text2">
        {size > 0 ? say('Copying to this device… {0}%', { 0: String(percent) }) : say('Opening…')}
      </T>
    </View>
  )
}

/** What a file looks like when this phone cannot show it: what it is, why, and the one thing to do with it. */
function CannotShow({
  computerId,
  request,
  tooLarge,
  sharing,
  share,
}: {
  computerId: string
  request: MediaRequest
  tooLarge: boolean
  sharing: Sharing | null
  share(): void
}) {
  const say = useSay()
  const store = useStore()
  const { c } = useTheme()
  const { name } = request
  const taskId = request.from === 'file' ? request.taskId : ''
  const repoId = request.from === 'file' ? request.repoId : ''
  const path = request.from === 'file' ? request.path : ''
  const [size, setSize] = useState<number | null>(null)
  const latest = useRef(store)
  useEffect(() => {
    latest.current = store
  })
  useEffect(() => {
    setSize(null)
    if (!path) return
    let alive = true
    latest.current.invoke(computerId, 'files.info', taskId, repoId, path).then(
      (info) => alive && setSize(info.size),
      // A host from before this call: the page is as useful without the size.
      () => {},
    )
    return () => {
      alive = false
    }
  }, [computerId, taskId, repoId, path])
  const host = store.computers.find((entry) => entry.id === computerId)?.name
  const facts = [
    name.includes('.', 1) ? name.slice(name.lastIndexOf('.') + 1).toUpperCase() : '',
    size === null ? '' : formatSize(size),
    host ? say('on {0}', { 0: host }) : '',
  ].filter(Boolean)
  return (
    <View style={{ alignItems: 'center', gap: space.m, padding: space.l }}>
      <FileQuestion size={40} color={c.text2} />
      <T weight="600" style={{ textAlign: 'center' }}>
        {say('This file can’t be shown here')}
      </T>
      <View style={{ gap: space.xs }}>
        <T style={{ textAlign: 'center' }}>{name}</T>
        {facts.length ? (
          <T size={font.caption} tone="text2" style={{ textAlign: 'center' }}>
            {facts.join(' · ')}
          </T>
        ) : null}
      </View>
      <T tone="text2" style={{ textAlign: 'center' }}>
        {tooLarge ? say('It’s too large to open in Ramu.') : say('Ramu has no viewer for this kind of file.')}
      </T>
      {sharing ? <CopyProgress {...sharing} /> : <Button icon={Share} title={say('Share or save')} onPress={share} />}
    </View>
  )
}

/**
 * The body of the viewer for one kind of file: a player for audio and video, a zoomable picture, a PDF, the host's 3D
 * viewer, or a plain way to share what cannot be shown. Nothing here fetches unless the kind needs the file at once.
 */
export function MediaBody({
  computerId,
  request,
  kind,
  tooLarge = false,
  opened,
  sharing,
  bottomRoom = 0,
  retry,
  share,
}: {
  computerId: string
  request: MediaRequest
  kind: MediaKind | null
  /** Of a kind this app shows, but more of it than it can. */
  tooLarge?: boolean
  opened: OpenedMedia
  sharing: Sharing | null
  /** Room under what is shown for a control that floats there. A document scrolls through it. */
  bottomRoom?: number
  retry(): void
  share(): void
}) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  if (kind === 'model')
    return (
      <HostModelFrame
        instance={request.from === 'file' ? `${request.taskId}:${request.path}` : `model:${request.id}`}
        title={request.name}
        load={async (labels) => {
          if (request.from === 'attachment')
            return store.invoke(computerId, 'attachments.modelViewer', request.id, labels)
          const { taskId, repoId, path } = request
          // A host from before this call refuses a model too large for it in its own words.
          const info = await store.invoke(computerId, 'files.info', taskId, repoId, path).catch(() => null)
          if (info) checkModelSize(info.size)
          return store.invoke(computerId, 'files.modelViewer', taskId, repoId, path, labels)
        }}
      />
    )
  if (!kind)
    return <CannotShow computerId={computerId} request={request} tooLarge={tooLarge} sharing={sharing} share={share} />
  if (opened.phase === 'failed')
    return (
      <View style={{ alignItems: 'center', gap: space.m, padding: space.l }}>
        <T tone="bad" style={{ textAlign: 'center' }}>
          {opened.message}
        </T>
        <Button kind="secondary" title={say('Retry')} onPress={retry} />
      </View>
    )
  if (opened.phase !== 'ready')
    return (
      <View style={{ alignItems: 'center', padding: space.l }}>
        <CopyProgress
          copied={opened.phase === 'loading' ? opened.copied : 0}
          size={opened.phase === 'loading' ? opened.size : 0}
        />
      </View>
    )
  const { uri } = opened.source
  if (kind === 'video' || kind === 'audio')
    return (
      <View
        style={{
          padding: space.l,
          alignItems: 'center',
          justifyContent: 'center',
          flex: 1,
          paddingBottom: space.l + bottomRoom,
        }}
      >
        <MediaPlayer uri={uri} kind={kind} name={request.name} />
      </View>
    )
  if (isDocumentKind(kind))
    return (
      <PdfView
        kind={kind}
        uri={uri}
        name={request.name}
        bottomRoom={bottomRoom}
        sharing={sharing && shareLabel(sharing, say)}
        onShare={share}
      />
    )
  return (
    <ScrollView
      maximumZoomScale={5}
      minimumZoomScale={1}
      bouncesZoom
      centerContent
      style={{ flex: 1, borderRadius: radius.m, backgroundColor: c.code }}
      contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center' }}
    >
      <SmoothImage
        uri={uri}
        fit="contain"
        accessibilityLabel={request.name}
        style={{ width: '100%', aspectRatio: 1, minHeight: 240 }}
      />
    </ScrollView>
  )
}

/** A file sent in a thread, opened full screen from its tile: close on the left, share on the right. */
export function MediaModal({
  computerId,
  request,
  mimeType,
  onClose,
}: {
  computerId: string
  request: MediaRequest
  mimeType?: string
  onClose(): void
}) {
  const say = useSay()
  const { c } = useTheme()
  const kind = mediaKind(request.name, mimeType)
  const { state, sharing, retry, share } = useOpenedMedia(computerId, request, kind !== null)
  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      {/* Its own fill: until the insets are known it draws nothing else, and the bare native modal is white. */}
      <SafeAreaProvider style={{ backgroundColor: c.window }}>
        <ModalContent
          title={request.name}
          onClose={onClose}
          right={
            kind && kind !== 'model' ? (
              <ControlPill
                icon={Share}
                label={shareLabel(sharing, say)}
                disabled={!!sharing}
                onPress={() => void share()}
                size={44}
              />
            ) : undefined
          }
          background={c.window}
        >
          <MediaBody
            computerId={computerId}
            request={request}
            kind={kind}
            opened={state}
            sharing={sharing}
            retry={retry}
            share={() => void share()}
          />
        </ModalContent>
      </SafeAreaProvider>
    </Modal>
  )
}

function ModalContent({
  title,
  onClose,
  right,
  background,
  children,
}: {
  title: string
  onClose(): void
  right?: React.ReactNode
  background: string
  children: React.ReactNode
}) {
  const say = useSay()
  const insets = useSafeAreaInsets()
  return (
    <View style={{ flex: 1, backgroundColor: background, paddingTop: insets.top, paddingBottom: insets.bottom }}>
      <ViewerHeader title={title} closeLabel={say('Close')} onClose={onClose} right={right} />
      <View style={{ flex: 1 }}>{children}</View>
    </View>
  )
}
