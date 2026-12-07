import { useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  FlatList,
  Image,
  Modal,
  PixelRatio,
  Pressable,
  StatusBar,
  useWindowDimensions,
  View,
} from 'react-native'
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler'
import Reanimated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Copy, Download, Share as ShareIcon, X, type LucideIcon } from '../icons'
import { useSay } from '../i18n'
import {
  backdropOpacity,
  clamp,
  clampScale,
  detailScale,
  dismisses,
  doubleTapScale,
  maxScale,
  panLimit,
  restBox,
  type GalleryImage,
} from '../runtime/imageGallery'
import { font, space } from '../theme'
import { copyImage, saveImage, shareImage } from './imageActions'
import { failed } from '../runtime/feedback'
import { showToast } from '../runtime/toast'
import { T, succeeded, tap } from './ui'
import { UndoToast } from './UndoToast'

/** Eases to a stop without going past it: the viewer moves but never bounces. */
const SETTLE = { duration: 200, easing: Easing.out(Easing.cubic) }

const TOP_BAR = 52
const BOTTOM_BAR = 64
/** Invisible over the black around a picture at rest, and still readable over a zoomed one. */
const BAR_COLOR = 'rgba(0,0,0,0.78)'

/**
 * A thread's images full screen: each rests between a bar that names it and one with what can be done with it. Swipe
 * sideways between them, pinch or double-tap to zoom, which clears the bars away, and drag to look around; tap for the
 * bars, and swipe down to close.
 */
export function ImageViewer({
  images,
  index,
  onClose,
}: {
  images: readonly Pick<GalleryImage, 'uri' | 'alt'>[]
  index: number
  onClose(): void
}) {
  const say = useSay()
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const [page, setPage] = useState(index)
  const [zoomed, setZoomed] = useState(false)
  const [chrome, setChrome] = useState(true)
  const [busy, setBusy] = useState(false)
  // The drag of the image on screen, which fades the backdrop and the bars as it closes.
  const drag = useSharedValue(0)
  const list = useRef<FlatList>(null)
  const current = images[page] ?? images[0]
  // Hiding the status bar takes its inset away on some phones; the room for it stays, so the image does not move.
  const [edges, setEdges] = useState({ width, top: insets.top, bottom: insets.bottom })
  if (edges.width !== width) setEdges({ width, top: insets.top, bottom: insets.bottom })
  else if (insets.top > edges.top || insets.bottom > edges.bottom)
    setEdges({ width, top: Math.max(insets.top, edges.top), bottom: Math.max(insets.bottom, edges.bottom) })
  const rest = restBox(
    { width, height },
    { top: edges.top + TOP_BAR, bottom: edges.bottom + BOTTOM_BAR, left: insets.left, right: insets.right },
  )
  const zoom = (next: boolean) => {
    if (next === zoomed) return
    setZoomed(next)
    setChrome(!next)
  }
  const backdrop = useAnimatedStyle(() => ({ opacity: backdropOpacity(drag.value, height) }))
  const bars = useAnimatedStyle(() => ({ opacity: drag.value > 4 ? 0 : 1 }))
  const run = async (action: 'share' | 'copy' | 'save') => {
    if (!current || busy) return
    setBusy(true)
    try {
      if (action === 'share') {
        if (!(await shareImage(current.uri))) failed(say('Sharing is not available on this device.'))
      } else if (action === 'copy') {
        await copyImage(current.uri)
        showToast('copied', undefined, { success: true })
      } else if ((await saveImage(current.uri)) === 'saved') {
        succeeded()
        showToast(say('Saved to Photos'), undefined, { success: true })
      } else failed(say('Allow Ramu to add photos in Settings to save images.'))
    } catch (error) {
      failed(error)
    } finally {
      setBusy(false)
    }
  }
  if (!current) return null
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
      <GestureHandlerRootView style={{ flex: 1 }}>
        <Reanimated.View
          pointerEvents="none"
          style={[{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: '#000' }, backdrop]}
        />
        <FlatList
          ref={list}
          data={images}
          horizontal
          pagingEnabled
          bounces={false}
          overScrollMode="never"
          scrollEnabled={!zoomed && images.length > 1}
          initialScrollIndex={index}
          // Each page holds its picture at full size, so only this page and the ones beside it stay drawn.
          windowSize={3}
          initialNumToRender={1}
          maxToRenderPerBatch={1}
          getItemLayout={(_, item) => ({ length: width, offset: width * item, index: item })}
          keyExtractor={(image, item) => `${item}:${image.uri.slice(0, 120)}`}
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={(event) => {
            const next = Math.round(event.nativeEvent.contentOffset.x / width)
            if (next !== page) {
              setPage(next)
              setZoomed(false)
            }
          }}
          renderItem={({ item, index: at }) => (
            <ZoomableImage
              image={item}
              width={width}
              height={height}
              rest={rest}
              active={at === page}
              drag={drag}
              onZoom={zoom}
              onToggleChrome={() => setChrome((shown) => !shown)}
              onDismiss={onClose}
            />
          )}
        />
        {chrome ? (
          <>
            <Reanimated.View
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
              <BarButton icon={X} label={say('Close')} onPress={onClose} />
              <View style={{ flex: 1, alignItems: 'center', paddingHorizontal: space.s }}>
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
              <View style={{ width: 44 }} />
            </Reanimated.View>
            <Reanimated.View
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
                  paddingLeft: insets.left,
                  paddingRight: insets.right,
                  backgroundColor: BAR_COLOR,
                },
                bars,
              ]}
            >
              <BarButton
                icon={ShareIcon}
                label={say('Share')}
                text={say('Share')}
                disabled={busy}
                onPress={() => void run('share')}
              />
              <BarButton
                icon={Copy}
                label={say('Copy image')}
                text={say('Copy')}
                disabled={busy}
                onPress={() => void run('copy')}
              />
              <BarButton
                icon={Download}
                label={say('Save to Photos')}
                text={say('Save')}
                disabled={busy}
                onPress={() => void run('save')}
              />
            </Reanimated.View>
          </>
        ) : null}
        {/* A modal covers the app's own toasts, so what a save or share says is drawn in here too. */}
        <UndoToast />
      </GestureHandlerRootView>
    </Modal>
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

/** One page: the image fitted between the bars, zoomed over the whole screen and moved by its own gestures. */
function ZoomableImage({
  image,
  width,
  height,
  rest,
  active,
  drag,
  onZoom,
  onToggleChrome,
  onDismiss,
}: {
  image: Pick<GalleryImage, 'uri' | 'alt'>
  width: number
  height: number
  /** The room the image fits when it is not zoomed, clear of the bars and the notch. */
  rest: { width: number; height: number }
  active: boolean
  drag: SharedValue<number>
  onZoom(zoomed: boolean): void
  onToggleChrome(): void
  onDismiss(): void
}) {
  const say = useSay()
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)
  // The picture is drawn only once its size is known: one drawn first at a guessed size keeps that blurred copy when it
  // grows.
  const [measured, setMeasured] = useState(false)
  const [state, setState] = useState<'loading' | 'shown' | 'failed'>('loading')
  useEffect(() => {
    let alive = true
    Image.getSize(
      image.uri,
      (w, h) => {
        if (!alive) return
        if (w && h) setSize({ width: w, height: h })
        setMeasured(true)
      },
      () => alive && setMeasured(true),
    )
    return () => {
      alive = false
    }
  }, [image.uri])
  const ratio = size ? size.width / size.height : rest.width / rest.height
  // The image's size at rest; zoom and pan are measured against it.
  const fit =
    ratio > rest.width / rest.height
      ? { width: rest.width, height: rest.width / ratio }
      : { width: rest.height * ratio, height: rest.height }
  const fill = width / fit.width
  // The zoom at which one of the picture's pixels fills one of the screen's.
  const native = size ? size.width / PixelRatio.getPixelSizeForLayoutSize(fit.width) : Infinity
  const closest = maxScale(fill, native)
  const scale = useSharedValue(1)
  const startScale = useSharedValue(1)
  const x = useSharedValue(0)
  const y = useSharedValue(0)
  const startX = useSharedValue(0)
  const startY = useSharedValue(0)
  const [zoomed, setZoomed] = useState(false)
  // Every page is laid out at the picture's own size from the start and shrunk to fit by its transform, so a pinch has
  // its pixels to show. The size never changes while the page is mounted: a picture that grows after it was drawn keeps
  // its first, smaller copy and shows blurred. The list keeps only the pages beside this one, which bounds the memory.
  const detail = size ? detailScale(size.width, PixelRatio.getPixelSizeForLayoutSize(fit.width)) : 1
  const report = (next: boolean) => {
    setZoomed(next)
    onZoom(next)
  }
  // Leaving a page puts its image back to fit, as Photos does.
  useEffect(() => {
    if (active) return
    scale.value = 1
    x.value = 0
    y.value = 0
    setZoomed(false)
  }, [active, scale, x, y])
  // The image's edges stay at the screen's, so a drag or a pinch never has to bring them back.
  const move = (nextX: number, nextY: number) => {
    'worklet'
    x.value = clamp(nextX, panLimit(fit.width, width, scale.value))
    y.value = clamp(nextY, panLimit(fit.height, height, scale.value))
  }
  const pinch = Gesture.Pinch()
    .onStart(() => {
      startScale.value = scale.value
      startX.value = x.value
      startY.value = y.value
    })
    .onUpdate((event) => {
      const next = clampScale(startScale.value * event.scale, closest)
      // The point between the fingers stays under them while the image grows around it.
      const focusX = event.focalX - width / 2
      const focusY = event.focalY - height / 2
      const grow = next / startScale.value
      scale.value = next
      move(focusX - (focusX - startX.value) * grow, focusY - (focusY - startY.value) * grow)
    })
    .onEnd(() => scheduleOnRN(report, scale.value > 1.01))
  // Zoomed, a drag looks around the image; at fit, a vertical drag closes it and a sideways one turns the page.
  const pan = zoomed
    ? Gesture.Pan()
        .averageTouches(true)
        .onStart(() => {
          startX.value = x.value
          startY.value = y.value
        })
        .onUpdate((event) => {
          move(startX.value + event.translationX, startY.value + event.translationY)
        })
    : Gesture.Pan()
        .activeOffsetY([-12, 12])
        .failOffsetX([-12, 12])
        .maxPointers(1)
        .onUpdate((event) => {
          drag.value = event.translationY
        })
        .onEnd((event) => {
          if (dismisses(event.translationY, event.velocityY, height)) {
            drag.value = withTiming(height, { duration: 180 })
            scheduleOnRN(onDismiss)
          } else drag.value = withTiming(0, SETTLE)
        })
  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd((event) => {
      const target = doubleTapScale(scale.value, fill)
      if (target === 1) {
        x.value = withTiming(0, SETTLE)
        y.value = withTiming(0, SETTLE)
      } else {
        // Zooms in on the spot tapped, as far as the image's edges allow.
        x.value = withTiming(clamp(-(event.x - width / 2) * (target - 1), panLimit(fit.width, width, target)), SETTLE)
        y.value = withTiming(
          clamp(-(event.y - height / 2) * (target - 1), panLimit(fit.height, height, target)),
          SETTLE,
        )
      }
      scale.value = withTiming(target, SETTLE)
      scheduleOnRN(report, target > 1)
    })
  const singleTap = Gesture.Tap().onEnd(() => scheduleOnRN(onToggleChrome))
  const gestures = Gesture.Simultaneous(pinch, pan, Gesture.Exclusive(doubleTap, singleTap))
  const moved = useAnimatedStyle(() => ({
    transform: [
      { translateX: x.value },
      { translateY: y.value + (active ? Math.max(0, drag.value) : 0) },
      {
        scale: (scale.value * (active && drag.value > 0 ? Math.max(0.75, 1 - drag.value / (height * 2)) : 1)) / detail,
      },
    ],
  }))
  return (
    <GestureDetector gesture={gestures}>
      <View style={{ width, height, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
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
          {measured ? (
            <Image
              source={{ uri: image.uri }}
              resizeMode="contain"
              accessibilityLabel={image.alt}
              accessibilityIgnoresInvertColors
              onLoad={() => setState('shown')}
              onError={() => setState((now) => (now === 'shown' ? now : 'failed'))}
              style={{ width: '100%', height: '100%' }}
            />
          ) : null}
        </Reanimated.View>
        {state === 'shown' ? null : (
          <View pointerEvents="none" style={{ position: 'absolute', padding: space.l }}>
            {state === 'loading' ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <T size={font.control} style={{ color: QUIET, textAlign: 'center' }}>
                {say('This image could not be loaded.')}
              </T>
            )}
          </View>
        )}
      </View>
    </GestureDetector>
  )
}
