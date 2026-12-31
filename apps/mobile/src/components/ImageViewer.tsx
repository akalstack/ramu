import { Spinner } from './Spinner'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Image, Modal, PixelRatio, Pressable, StatusBar, useWindowDimensions, View } from 'react-native'
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler'
import Reanimated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withDecay,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated'
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ChevronLeft, ChevronRight, Copy, Download, Share as ShareIcon, RotateCw, X, type LucideIcon } from '../icons'
import { useSay } from '../i18n'
import {
  backdropOpacity,
  clamp,
  detailScale,
  dismisses,
  doubleTapScale,
  clampScale,
  fitBox,
  focalOffset,
  maxScale,
  pageAfterRelease,
  pageAtOffset,
  panLimit,
  restBox,
  settleZoom,
  splitPastEdge,
  zoomAt,
  type GalleryImage,
} from '../runtime/imageGallery'
import { RELEASE_SPRING, rubberband, SETTLE_SPRING } from '../runtime/motionPhysics'
import { font, radius, space } from '../theme'
import { copyImage, saveImage, shareImage } from './imageActions'
import { shareMedia } from '../runtime/mediaKeep'
import { failed } from '../runtime/feedback'
import { showToast } from '../runtime/toast'
import { T, succeeded, tap } from './ui'
import { UndoToast } from './UndoToast'
import { SmoothImage } from './SmoothImage'
import { usePresentation } from '../runtime/usePresentation'

/** Eases to a stop without going past it. */
const SETTLE = { duration: 200, easing: Easing.out(Easing.cubic) }
/** A page turn and a dismissal carry on at the speed the finger let go, and stop without passing their edge. */
const PAGE_TURN = { ...SETTLE_SPRING, reduceMotion: ReduceMotion.System }

const TOP_BAR = 52
const BOTTOM_BAR = 64
/** Invisible over the black around a picture at rest, and still readable over a zoomed one. */
const BAR_COLOR = 'rgba(0,0,0,0.78)'

type Size = { width: number; height: number }
/** What the gestures measure the current image against, kept on the UI thread. */
type Frame = { width: number; height: number; fitWidth: number; fitHeight: number; fill: number; most: number }

/** What a one-finger drag does, decided when it starts. */
const NONE = 0
const LOOK = 1
const PAGE = 2
const CLOSE = 3
const IDLE = 4

/** One picture of the viewer. A folder's is read as the viewer nears it, so its address arrives later, or never. */
export type ViewerImage = Pick<GalleryImage, 'alt'> & {
  uri: string | null
  /** What keeps a picture itself across a list that changes and an address that arrives; its address otherwise. */
  key?: string
  /** Why it cannot be shown. */
  failed?: string
}

const keyOf = (image: ViewerImage | undefined) => image?.key ?? image?.uri ?? ''

/**
 * The same viewer inside a screen, for a folder's pictures: the screen's header names the picture on screen, so only the
 * bottom bar is drawn, and it stays.
 */
export function ImagePager(props: PagerProps) {
  const [box, setBox] = useState<Size | null>(null)
  return (
    <View
      style={{ flex: 1, backgroundColor: '#000' }}
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout
        setBox((now) => (now?.width === width && now.height === height ? now : { width, height }))
      }}
    >
      {box ? <ImageViewer {...props} box={box} /> : null}
    </View>
  )
}

type PagerProps = {
  images: readonly ViewerImage[]
  index: number
  /** The page turned to, by swipe or arrow. */
  onIndex(index: number): void
  /** Offered beside share, copy and save, for the picture on screen. */
  action?: { icon: LucideIcon; label: string; text: string; disabled?: boolean; onPress(): void }
  /** Reads the picture on screen again after it could not be. */
  onRetry(): void
}

/**
 * A thread's images full screen: each rests between a bar that names it and one with what can be done with it. Swipe
 * sideways between them or tap the arrows at the sides, pinch or double-tap to zoom and drag to look around; tap for the
 * bars, and swipe down to close.
 * The bars change only when tapped, never because of a zoom or a drag.
 */
export function ImageViewer({
  images,
  index,
  onClose,
  box,
  onIndex,
  action,
  onRetry,
}: Partial<PagerProps> & {
  images: readonly ViewerImage[]
  index: number
  onClose?(): void
  /** The room inside a screen; without it the viewer takes the window, over everything. */
  box?: Size
}) {
  const screen = useWindowDimensions()
  const { width } = box ?? screen
  const embedded = !!box
  const say = useSay()
  const insets = useSafeAreaInsets()
  const [page, setPage] = useState(() => Math.min(Math.max(0, index), images.length - 1))
  const [chrome, setChrome] = useState(true)
  const [busy, setBusy] = useState(false)
  const [sizes, setSizes] = useState<Record<string, Size | null>>({})
  const current = images[page] ?? images[0]
  usePresentation('screen', !!current && !embedded, onClose ?? nothing)
  // Hiding the status bar takes its inset away on some phones; the room for it stays, so the image does not move.
  const [edges, setEdges] = useState({ width, top: insets.top, bottom: insets.bottom })
  if (edges.width !== width) setEdges({ width, top: insets.top, bottom: insets.bottom })
  else if (insets.top > edges.top || insets.bottom > edges.bottom)
    setEdges({ width, top: Math.max(insets.top, edges.top), bottom: Math.max(insets.bottom, edges.bottom) })
  const bottomBar = edges.bottom + BOTTOM_BAR
  // Inside a screen the bar stays, so the picture has its own room above it and fills that, with none kept free on top.
  const height = box ? Math.max(1, box.height - bottomBar) : screen.height
  const rest = restBox(
    { width, height },
    {
      top: embedded ? 0 : edges.top + TOP_BAR,
      bottom: embedded ? 0 : bottomBar,
      left: insets.left,
      right: insets.right,
    },
  )
  const restWidth = rest.width
  const restHeight = rest.height
  const view = useViewer(index, width, images.length)
  const size = current?.uri ? sizes[current.uri] : undefined
  // The gestures read the current image's bounds from here; a late size or a turn of the phone changes only the
  // bounds, never the zoom the person left.
  useEffect(() => {
    const fit = fitBox({ width: restWidth, height: restHeight }, size ?? null)
    const fill = width / fit.width
    const native = size ? size.width / PixelRatio.getPixelSizeForLayoutSize(fit.width) : Infinity
    view.frame.value = {
      width,
      height,
      fitWidth: fit.width,
      fitHeight: fit.height,
      fill,
      most: maxScale(fill, native),
    }
  }, [view.frame, width, height, restWidth, restHeight, size])
  // A folder's list changes under the viewer (read after the first picture, a file added or removed): the strip moves
  // with the picture on screen, keeping its zoom.
  const shownKey = useRef(keyOf(images[page]))
  const listed = useRef(images)
  listed.current = images
  const keys = images.map(keyOf).join('\n')
  useEffect(() => {
    const found = listed.current.findIndex((image) => keyOf(image) === shownKey.current)
    const at = found < 0 ? Math.min(view.page.value, listed.current.length - 1) : found
    shownKey.current = keyOf(listed.current[at])
    scheduleOnUI(
      (to: number, offset: number, count: number) => {
        'worklet'
        // With the page, so a shorter list never turns it to another picture first.
        view.count.value = count
        if (view.page.value === to) return
        cancelAnimation(view.pager)
        view.page.value = to
        view.heading.value = to
        view.pager.value = offset
      },
      at,
      -at * width,
      listed.current.length,
    )
    setPage(at)
  }, [keys, view, width])
  const turned = useRef(onIndex)
  turned.current = onIndex
  const onPage = useCallback((next: number) => {
    shownKey.current = keyOf(listed.current[next])
    setPage(next)
    turned.current?.(next)
  }, [])
  const onSize = useCallback((uri: string, measured: Size | null) => {
    setSizes((known) => (uri in known ? known : { ...known, [uri]: measured }))
  }, [])
  // Turning the phone keeps the same page in view. The strip itself decides the page, and React hears of it a moment
  // later, possibly after a new swipe has begun, so only a change of width moves the strip.
  const placed = useRef(width)
  useEffect(() => {
    if (placed.current === width) return
    placed.current = width
    cancelAnimation(view.pager)
    view.pager.value = -view.page.value * width
    view.heading.value = view.page.value
  }, [view.pager, view.page, view.heading, width])
  // The pages just past the ones drawn are measured ahead (and fetched, when remote), so a quick run of swipes finds
  // each picture's size known and its bytes close.
  useEffect(() => {
    for (const at of [page - 2, page + 2]) {
      const uri = images[at]?.uri
      if (!uri || uri in sizes) continue
      if (/^https?:/i.test(uri)) void Image.prefetch(uri).catch(() => {})
      Image.getSize(
        uri,
        (w, h) => w && h && onSize(uri, { width: w, height: h }),
        () => {},
      )
    }
  }, [images, page, sizes, onSize])
  const close = useRef(onClose)
  close.current = onClose
  const { gesture: gestures, turn } = useViewerGestures(
    view,
    onPage,
    useCallback(() => setChrome((shown) => !!embedded || !shown), [embedded]),
    useCallback(() => close.current?.(), []),
    !embedded,
  )
  const backdrop = useAnimatedStyle(() => ({ opacity: backdropOpacity(view.drag.value, height) }))
  const bars = useAnimatedStyle(() => ({ opacity: view.drag.value > 4 ? 0 : 1 }))
  const strip = useAnimatedStyle(() => ({ transform: [{ translateX: view.pager.value }] }))
  const run = async (action: 'share' | 'copy' | 'save') => {
    const uri = current?.uri
    if (!uri || busy) return
    setBusy(true)
    try {
      if (action === 'share') {
        // A folder's picture is shared under the type its own name says.
        const shared = current.key ? shareMedia(uri, current.alt ?? '') : shareImage(uri)
        if (!(await shared)) failed(say('Sharing is not available on this device.'))
      } else if (action === 'copy') {
        await copyImage(uri)
        showToast('copied', undefined, { success: true })
      } else if ((await saveImage(uri)) === 'saved') {
        succeeded()
        showToast(say('Saved to Photos'), undefined, { success: true })
      } else failed(say('Allow Ramu to add photos in Settings to save images.'))
    } catch (error) {
      failed(say(error instanceof Error ? error.message : String(error)))
    } finally {
      setBusy(false)
    }
  }
  if (!current) return null
  const waiting = busy || !current.uri
  // Only this page and the ones beside it are drawn: each holds its picture at full size.
  const shown = [page - 1, page, page + 1].filter((at) => at >= 0 && at < images.length)
  // With several pictures, the previous and next are a tap away at the sides. Each shows only while there is a picture
  // that way, and comes and goes with the bars. They are outside the picture's gestures, so a press only turns the page.
  const step = (direction: 1 | -1) =>
    chrome && images[page + direction] ? (
      <Reanimated.View
        pointerEvents="box-none"
        style={[
          {
            position: 'absolute',
            // Drawn over the picture though a screen reader reaches the previous one before it.
            zIndex: 1,
            top: height / 2 - 22,
            ...(direction < 0 ? { left: insets.left + space.s } : { right: insets.right + space.s }),
          },
          bars,
        ]}
      >
        <StepButton
          icon={direction < 0 ? ChevronLeft : ChevronRight}
          label={say(direction < 0 ? 'Previous image' : 'Next image')}
          onPress={() => turn(direction)}
        />
      </Reanimated.View>
    ) : null
  const content = (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <Reanimated.View
        pointerEvents="none"
        style={[{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: '#000' }, backdrop]}
      />
      {step(-1)}
      <GestureDetector gesture={gestures}>
        <View collapsable={false} style={{ flex: 1, overflow: 'hidden', marginBottom: embedded ? bottomBar : 0 }}>
          <Reanimated.View style={[{ position: 'absolute', top: 0, left: 0, width, height }, strip]}>
            {shown.map((at) => {
              const image = images[at]!
              return (
                <ZoomableImage
                  key={image.key ?? `${at}:${image.uri?.slice(0, 120)}`}
                  image={image}
                  left={at * width}
                  width={width}
                  height={height}
                  restWidth={restWidth}
                  restHeight={restHeight}
                  active={at === page}
                  view={view}
                  onSize={onSize}
                />
              )
            })}
          </Reanimated.View>
        </View>
      </GestureDetector>
      {step(1)}
      {chrome ? (
        <>
          {embedded ? null : (
            /* The bars take a touch only on their buttons: a pinch begun over them still reaches the image. */
            <Reanimated.View
              pointerEvents="box-none"
              style={[
                {
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  flexDirection: 'row',
                  alignItems: 'center',
                  height: edges.top + TOP_BAR,
                  paddingTop: edges.top,
                  paddingLeft: insets.left + space.s,
                  paddingRight: insets.right + space.s,
                  backgroundColor: BAR_COLOR,
                },
                bars,
              ]}
            >
              <BarButton icon={X} label={say('Close')} onPress={onClose ?? nothing} />
              <View pointerEvents="none" style={{ flex: 1, alignItems: 'center', paddingHorizontal: space.s }}>
                {current.alt ? (
                  <T size={font.control} weight="600" numberOfLines={1} style={{ color: '#fff' }}>
                    {current.alt}
                  </T>
                ) : null}
                {images.length > 1 ? (
                  <T
                    size={current.alt ? font.caption : font.control}
                    weight={current.alt ? undefined : '600'}
                    style={{ color: current.alt ? QUIET : '#fff', fontVariant: ['tabular-nums'] }}
                  >
                    {say('{0} of {1}', { 0: page + 1, 1: images.length })}
                  </T>
                ) : null}
              </View>
              {/* As wide as Close, so the name stays centred. */}
              <View pointerEvents="none" style={{ width: 44 }} />
            </Reanimated.View>
          )}
          <Reanimated.View
            pointerEvents="box-none"
            style={[
              {
                position: 'absolute',
                bottom: 0,
                left: 0,
                right: 0,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-evenly',
                height: edges.bottom + BOTTOM_BAR,
                paddingBottom: edges.bottom,
                paddingLeft: insets.left + space.s,
                paddingRight: insets.right + space.s,
                backgroundColor: BAR_COLOR,
              },
              bars,
            ]}
          >
            {current.failed && onRetry ? (
              <BarButton icon={RotateCw} label={say('Retry')} text={say('Retry')} onPress={onRetry} />
            ) : (
              <>
                <BarButton
                  icon={ShareIcon}
                  label={say('Share')}
                  text={say('Share')}
                  disabled={waiting}
                  onPress={() => void run('share')}
                />
                <BarButton
                  icon={Copy}
                  label={say('Copy image')}
                  text={say('Copy')}
                  disabled={waiting}
                  onPress={() => void run('copy')}
                />
                <BarButton
                  icon={Download}
                  label={say('Save to Photos')}
                  text={say('Save')}
                  disabled={waiting}
                  onPress={() => void run('save')}
                />
                {action ? <BarButton {...action} /> : null}
              </>
            )}
          </Reanimated.View>
        </>
      ) : null}
      {/* A modal covers the app's own toasts, so what a save or share says is drawn in here too. */}
      {embedded ? null : <UndoToast />}
    </GestureHandlerRootView>
  )
  if (embedded) return content
  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
      supportedOrientations={['portrait', 'landscape', 'landscape-left', 'landscape-right']}
    >
      <StatusBar hidden={!chrome} barStyle="light-content" />
      {/* A modal is its own window, so gestures inside it need their own root. */}
      {content}
    </Modal>
  )
}

const nothing = () => {}

/** The viewer's state on the UI thread: the current image's zoom, the page strip, and the drag that closes it. */
type Viewer = {
  scale: SharedValue<number>
  x: SharedValue<number>
  y: SharedValue<number>
  /** The page strip's offset; at rest, minus the page's index times the screen's width. */
  pager: SharedValue<number>
  /** The page nearest the strip: the one the title names, and the one a zoom belongs to. */
  page: SharedValue<number>
  /** The page the strip is turning to, which a button press or a flick carries on from. */
  heading: SharedValue<number>
  count: SharedValue<number>
  drag: SharedValue<number>
  frame: SharedValue<Frame>
}

function useViewer(index: number, width: number, count: number): Viewer {
  const scale = useSharedValue(1)
  const x = useSharedValue(0)
  const y = useSharedValue(0)
  const pager = useSharedValue(-index * width)
  const page = useSharedValue(index)
  const heading = useSharedValue(index)
  const shared = useSharedValue(count)
  const drag = useSharedValue(0)
  const frame = useSharedValue<Frame>({ width, height: 0, fitWidth: 1, fitHeight: 1, fill: 1, most: 5 })
  return useMemo(
    () => ({ scale, x, y, pager, page, heading, count: shared, drag, frame }),
    [scale, x, y, pager, page, heading, shared, drag, frame],
  )
}

/**
 * Pinch, drag and taps for the whole viewer, made once so a render never drops a gesture in progress. Everything runs
 * on the UI thread; React hears only of a page turned, a tap for the bars, and a close.
 */
function useViewerGestures(
  view: Viewer,
  onPage: (page: number) => void,
  onTap: () => void,
  onDismiss: () => void,
  /** Whether a drag down closes it. */
  closable: boolean,
) {
  const start = useSharedValue({ scale: 1, x: 0, y: 0, focalX: 0, focalY: 0 })
  const focal = useSharedValue({ x: 0, y: 0 })
  const pinching = useSharedValue(false)
  const rebase = useSharedValue(true)
  const mode = useSharedValue(NONE)
  const from = useSharedValue({ x: 0, y: 0 })
  const { scale, x, y, pager, page, count, frame } = view
  // The page follows the strip, not the end of its animation: it changes as the strip passes halfway, so the title
  // is right at once and a swipe begun mid-turn counts from where the strip is. Not while looking around a zoomed
  // picture, whose drag past its edge only leans the strip.
  useAnimatedReaction(
    () => (mode.value === LOOK ? page.value : pageAtOffset(pager.value, count.value, frame.value.width)),
    (now) => {
      if (now === page.value) return
      // The page left is mostly off screen by now, so its zoom goes back to fit, as Photos does.
      page.value = now
      scale.value = 1
      x.value = 0
      y.value = 0
      scheduleOnRN(onPage, now)
    },
  )
  return useMemo(() => {
    const { scale, x, y, pager, page, heading, count, drag, frame } = view
    const turnTo = (next: number, velocity = 0) => {
      'worklet'
      const target = -next * frame.value.width
      heading.value = next
      pager.value = withSpring(target, { ...PAGE_TURN, velocity })
    }
    const zoomTo = (to: { scale: number; x: number; y: number }) => {
      'worklet'
      scale.value = withTiming(to.scale, SETTLE)
      x.value = withTiming(to.x, SETTLE)
      y.value = withTiming(to.y, SETTLE)
    }
    const pinch = Gesture.Pinch()
      .onStart((event) => {
        const f = frame.value
        pinching.value = true
        cancelAnimation(scale)
        cancelAnimation(x)
        cancelAnimation(y)
        // A swipe or a drag down already under way gives way to the pinch.
        if (pager.value !== -page.value * f.width) turnTo(page.value)
        if (drag.value !== 0) drag.value = withTiming(0, SETTLE)
        mode.value = NONE
        start.value = {
          scale: scale.value,
          x: x.value,
          y: y.value,
          focalX: event.focalX - f.width / 2,
          focalY: event.focalY - f.height / 2,
        }
        focal.value = { x: start.value.focalX, y: start.value.focalY }
      })
      .onUpdate((event) => {
        // With one finger lifted the focal point jumps; the pinch picks up again from where it is when the finger returns.
        if (event.numberOfPointers < 2) {
          rebase.value = true
          return
        }
        const f = frame.value
        const fx = event.focalX - f.width / 2
        const fy = event.focalY - f.height / 2
        // The start is chosen so this update leaves the zoom where it is, under the fingers where they are now.
        if (rebase.value) {
          rebase.value = false
          start.value = { scale: scale.value / event.scale, x: x.value, y: y.value, focalX: fx, focalY: fy }
        }
        const s = start.value
        // The zoom stops at its limits instead of stretching past them and springing back.
        const next = clampScale(s.scale * event.scale, f.most)
        const nextX = focalOffset(s.x, s.focalX, fx, s.scale, next)
        const nextY = focalOffset(s.y, s.focalY, fy, s.scale, next)
        scale.value = next
        x.value = clamp(nextX, panLimit(f.fitWidth, f.width, next))
        y.value = clamp(nextY, panLimit(f.fitHeight, f.height, next))
        focal.value = { x: fx, y: fy }
      })
      .onEnd(() => {
        const f = frame.value
        zoomTo(
          settleZoom(
            { scale: scale.value, x: x.value, y: y.value },
            focal.value,
            { width: f.fitWidth, height: f.fitHeight },
            f,
            f.most,
          ),
        )
      })
      .onFinalize(() => {
        pinching.value = false
        // A finger left on the screen carries on as a drag from where the pinch left the image.
        rebase.value = true
      })
    const pan = Gesture.Pan()
      .minDistance(8)
      .averageTouches(true)
      .onStart(() => {
        mode.value = NONE
        rebase.value = true
      })
      .onUpdate((event) => {
        if (pinching.value) return
        const f = frame.value
        const base = -page.value * f.width
        if (mode.value === NONE) {
          if (scale.value > 1.01) mode.value = LOOK
          else if (
            Math.abs(pager.value + heading.value * f.width) > 1 ||
            Math.abs(event.translationX) > Math.abs(event.translationY)
          )
            mode.value = PAGE
          // Android's first report of a drag has not moved yet, which says nothing of where it goes.
          else if (!event.translationX && !event.translationY) return
          else mode.value = closable && event.translationY > 0 ? CLOSE : IDLE
          rebase.value = true
        }
        if (rebase.value) {
          rebase.value = false
          cancelAnimation(x)
          cancelAnimation(y)
          cancelAnimation(pager)
          if (mode.value === LOOK)
            from.value = { x: x.value + pager.value - base - event.translationX, y: y.value - event.translationY }
          else if (mode.value === PAGE) from.value = { x: pager.value - event.translationX, y: 0 }
          else from.value = { x: 0, y: drag.value - event.translationY }
        }
        const first = page.value === 0
        const last = page.value >= count.value - 1
        if (mode.value === LOOK) {
          // The image moves to its edge; a drag on past it turns the page, or stops there at the first and last.
          const wanted = from.value.x + event.translationX
          const limit = panLimit(f.fitWidth, f.width, scale.value)
          const { offset, past } = splitPastEdge(wanted, limit)
          if ((past > 0 && first) || (past < 0 && last)) {
            // Nothing further that way: the picture resists instead of stopping dead, and springs back on release.
            x.value = offset
            pager.value = base + rubberband(past, f.width)
          } else {
            x.value = offset
            pager.value = base + past
          }
          y.value = clamp(from.value.y + event.translationY, panLimit(f.fitHeight, f.height, scale.value))
        } else if (mode.value === PAGE) {
          // The strip's own offset, so a page passing halfway under the finger changes nothing about the drag.
          const moved = from.value.x + event.translationX
          const lowest = -(count.value - 1) * f.width
          pager.value =
            moved > 0
              ? rubberband(moved, f.width)
              : moved < lowest
                ? lowest + rubberband(moved - lowest, f.width)
                : moved
        } else if (mode.value === CLOSE) {
          const down = from.value.y + event.translationY
          drag.value = down >= 0 ? down : rubberband(down, f.height)
        }
      })
      .onEnd((event) => {
        const f = frame.value
        const base = -page.value * f.width
        if (mode.value === LOOK || mode.value === PAGE) {
          const swiped = pager.value - base
          if (Math.abs(swiped) > 0.5 || mode.value === PAGE) {
            turnTo(
              pageAfterRelease(pager.value, count.value, event.translationX, event.velocityX, f.width),
              event.velocityX,
            )
            if (mode.value === PAGE) return
          }
          // Let go, the image glides on and stops at its edges.
          const glide = (value: SharedValue<number>, velocity: number, limit: number) => {
            if (Math.abs(value.value) > limit) value.value = withTiming(clamp(value.value, limit), SETTLE)
            else value.value = withDecay({ velocity, clamp: [-limit, limit] })
          }
          glide(x, Math.abs(swiped) > 0.5 ? 0 : event.velocityX, panLimit(f.fitWidth, f.width, scale.value))
          glide(y, event.velocityY, panLimit(f.fitHeight, f.height, scale.value))
        } else if (mode.value === CLOSE) {
          if (dismisses(drag.value, event.velocityY, f.height)) {
            drag.value = withSpring(f.height, { ...PAGE_TURN, velocity: event.velocityY })
            scheduleOnRN(onDismiss)
          } else drag.value = withSpring(0, { ...RELEASE_SPRING, velocity: event.velocityY })
        }
      })
      .onFinalize(() => {
        mode.value = NONE
      })
    const doubleTap = Gesture.Tap()
      .numberOfTaps(2)
      .maxDistance(24)
      .onEnd((event, success) => {
        if (!success) return
        const f = frame.value
        if (scale.value > 1.01) {
          zoomTo({ scale: 1, x: 0, y: 0 })
          return
        }
        cancelAnimation(x)
        cancelAnimation(y)
        zoomTo(
          zoomAt(
            { x: event.x - f.width / 2, y: event.y - f.height / 2 },
            doubleTapScale(1, f.fill),
            { width: f.fitWidth, height: f.fitHeight },
            f,
          ),
        )
      })
    // Waits for a second tap to fail, and loses to any pinch or drag, so only a lone tap shows or hides the bars.
    const singleTap = Gesture.Tap()
      .maxDistance(10)
      .onEnd((_event, success) => {
        if (success) scheduleOnRN(onTap)
      })
    // A button press turns the page from React; the turn itself runs where the swipes do.
    const step = (direction: 1 | -1) => {
      'worklet'
      const next = Math.min(count.value - 1, Math.max(0, heading.value + direction))
      if (next !== heading.value) turnTo(next)
    }
    return {
      gesture: Gesture.Race(Gesture.Simultaneous(pinch, pan), Gesture.Exclusive(doubleTap, singleTap)),
      turn: (direction: 1 | -1) => scheduleOnUI(step, direction),
    }
  }, [view, onTap, onDismiss, closable, start, focal, pinching, rebase, mode, from])
}

/** Steps to the previous or next picture: round, so it reads over the picture as well as over the black around it. */
function StepButton({ icon: I, label, onPress }: { icon: LucideIcon; label: string; onPress(): void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={() => {
        tap()
        onPress()
      }}
      style={({ pressed }) => ({
        width: 44,
        height: 44,
        borderRadius: radius.full,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: BAR_COLOR,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <I size={22} color="#fff" strokeWidth={1.8} />
    </Pressable>
  )
}

/** The bars are black in both themes, so their quiet text is not the theme's. */
const QUIET = 'rgba(255,255,255,0.66)'

/** A bar's control; `text` names it under its icon. */
function BarButton({
  icon: I,
  label,
  text,
  onPress,
  disabled,
}: {
  icon: LucideIcon
  label: string
  text?: string
  onPress(): void
  disabled?: boolean
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      hitSlop={4}
      onPress={() => {
        tap()
        onPress()
      }}
      style={({ pressed }) => ({
        minWidth: text ? 80 : 44,
        height: text ? 52 : 44,
        gap: 4,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: disabled ? 0.4 : pressed ? 0.6 : 1,
      })}
    >
      <I size={22} color="#fff" strokeWidth={1.8} />
      {text ? (
        <T size={font.caption} style={{ color: QUIET }}>
          {text}
        </T>
      ) : null}
    </Pressable>
  )
}

/**
 * One page of the strip: the image fitted between the bars. The current page follows the viewer's zoom; the ones beside
 * it rest at fit.
 */
const ZoomableImage = memo(function ZoomableImage({
  image,
  left,
  width,
  height,
  restWidth,
  restHeight,
  active,
  view,
  onSize,
}: {
  image: ViewerImage
  left: number
  width: number
  height: number
  /** The room the image fits when it is not zoomed, clear of the bars and the notch. */
  restWidth: number
  restHeight: number
  active: boolean
  view: Viewer
  onSize(uri: string, size: Size | null): void
}) {
  const say = useSay()
  const [size, setSize] = useState<Size | null>(null)
  // The picture is drawn only once its size is known: one drawn first at a guessed size keeps that blurred copy when it
  // grows.
  const [measured, setMeasured] = useState(false)
  const [state, setState] = useState<'loading' | 'shown' | 'failed'>('loading')
  useEffect(() => {
    if (!image.uri) return
    const uri = image.uri
    let alive = true
    Image.getSize(
      uri,
      (w, h) => {
        if (!alive) return
        const known = w && h ? { width: w, height: h } : null
        setSize(known)
        setMeasured(true)
        onSize(uri, known)
      },
      () => {
        if (!alive) return
        setMeasured(true)
        onSize(uri, null)
      },
    )
    return () => {
      alive = false
    }
  }, [image.uri, onSize])
  const fit = fitBox({ width: restWidth, height: restHeight }, size)
  // Every page is laid out at the picture's own size and shrunk to fit by its transform, so a pinch has its pixels to
  // show: a picture that grows after it was drawn keeps its first, smaller copy and shows blurred.
  const detail = size ? detailScale(size.width, PixelRatio.getPixelSizeForLayoutSize(fit.width)) : 1
  const { scale, x, y, drag } = view
  const moved = useAnimatedStyle(() => {
    if (!active) return { transform: [{ translateX: 0 }, { translateY: 0 }, { scale: 1 / detail }] }
    const down = Math.max(0, drag.value)
    return {
      transform: [
        { translateX: x.value },
        { translateY: y.value + down },
        { scale: (scale.value * (down > 0 ? Math.max(0.75, 1 - down / (height * 2)) : 1)) / detail },
      ],
    }
  })
  return (
    <View style={{ position: 'absolute', left, top: 0, width, height, overflow: 'hidden' }}>
      {/* Placed by its own size rather than centred by layout, which pins a box wider than the screen to the left. */}
      <Reanimated.View
        style={[
          {
            position: 'absolute',
            left: (width - fit.width * detail) / 2,
            top: (height - fit.height * detail) / 2,
            width: fit.width * detail,
            height: fit.height * detail,
          },
          moved,
        ]}
      >
        {measured && image.uri && !image.failed ? (
          <SmoothImage
            uri={image.uri}
            fit="contain"
            accessibilityLabel={image.alt}
            onLoad={() => setState('shown')}
            onError={() => setState((now) => (now === 'shown' ? now : 'failed'))}
            style={{ width: '100%', height: '100%' }}
          />
        ) : null}
      </Reanimated.View>
      {state === 'shown' && !image.failed ? null : (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            alignItems: 'center',
            justifyContent: 'center',
            padding: space.l,
          }}
        >
          {state === 'loading' && !image.failed ? (
            <Spinner color="#fff" />
          ) : (
            <T size={font.control} style={{ color: QUIET, textAlign: 'center' }}>
              {image.failed ?? say('This image could not be loaded.')}
            </T>
          )}
        </View>
      )}
    </View>
  )
})
