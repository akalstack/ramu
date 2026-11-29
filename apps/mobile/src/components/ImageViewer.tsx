import { useEffect, useRef, useState } from 'react'
import { FlatList, Image, Modal, Pressable, StatusBar, useWindowDimensions, View } from 'react-native'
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
import { Download, Share as ShareIcon, X, type LucideIcon } from 'lucide-react-native'
import { useSay } from '../i18n'
import {
  backdropOpacity,
  clamp,
  clampScale,
  dismisses,
  doubleTapScale,
  panLimit,
  type GalleryImage,
} from '../runtime/imageGallery'
import { font, space } from '../theme'
import { saveImage, shareImage } from './imageActions'
import { failed } from '../runtime/feedback'
import { showToast } from '../runtime/toast'
import { T, succeeded, tap } from './ui'
import { UndoToast } from './UndoToast'

/** Eases to a stop without going past it: the viewer moves but never bounces. */
const SETTLE = { duration: 200, easing: Easing.out(Easing.cubic) }

/**
 * A thread's images full screen, as Photos shows them: swipe sideways between them, pinch or double-tap to zoom and drag
 * to look around a zoomed one, swipe down to close, tap to hide the bars, and share or save the one on screen.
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
  const backdrop = useAnimatedStyle(() => ({ opacity: backdropOpacity(drag.value, height) }))
  const bars = useAnimatedStyle(() => ({ opacity: drag.value > 4 ? 0 : 1 }))
  const run = async (action: 'share' | 'save') => {
    if (!current || busy) return
    setBusy(true)
    try {
      if (action === 'share') {
        if (!(await shareImage(current.uri))) failed(say('Sharing is not available on this device.'))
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
              active={at === page}
              drag={drag}
              onZoom={setZoomed}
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
                  top: insets.top + space.xs,
                  left: space.m,
                  right: space.m,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                },
                bars,
              ]}
            >
              <ChromeButton icon={X} label={say('Close')} onPress={onClose} />
              {images.length > 1 ? (
                <T size={font.control} weight="600" style={{ color: '#fff' }}>
                  {say('{0} of {1}', { 0: page + 1, 1: images.length })}
                </T>
              ) : null}
              <View style={{ width: 44 }} />
            </Reanimated.View>
            <Reanimated.View
              style={[
                {
                  position: 'absolute',
                  bottom: insets.bottom + space.s,
                  left: space.l,
                  right: space.l,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                },
                bars,
              ]}
            >
              <ChromeButton icon={ShareIcon} label={say('Share')} disabled={busy} onPress={() => void run('share')} />
              {current.alt ? (
                <T size={font.caption} numberOfLines={2} style={{ color: '#ddd', flex: 1, textAlign: 'center' }}>
                  {current.alt}
                </T>
              ) : null}
              <ChromeButton
                icon={Download}
                label={say('Save to Photos')}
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

function ChromeButton({
  icon: I,
  label,
  onPress,
  disabled,
}: {
  icon: LucideIcon
  label: string
  onPress(): void
  disabled?: boolean
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      hitSlop={8}
      onPress={() => {
        tap()
        onPress()
      }}
      style={({ pressed }) => ({
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? 'rgba(255,255,255,0.28)' : 'rgba(40,40,40,0.6)',
        opacity: disabled ? 0.5 : 1,
      })}
    >
      <I size={20} color="#fff" strokeWidth={1.9} />
    </Pressable>
  )
}

/** One page: the image fitted to the screen, zoomed and moved by its own gestures. */
function ZoomableImage({
  image,
  width,
  height,
  active,
  drag,
  onZoom,
  onToggleChrome,
  onDismiss,
}: {
  image: Pick<GalleryImage, 'uri' | 'alt'>
  width: number
  height: number
  active: boolean
  drag: SharedValue<number>
  onZoom(zoomed: boolean): void
  onToggleChrome(): void
  onDismiss(): void
}) {
  const [ratio, setRatio] = useState<number | null>(null)
  useEffect(() => {
    Image.getSize(
      image.uri,
      (w, h) => {
        if (w && h) setRatio(w / h)
      },
      () => setRatio(width / height),
    )
  }, [image.uri, width, height])
  // The image's size when it fits the screen; zoom and pan are measured against it.
  const fit = ratio
    ? ratio > width / height
      ? { width, height: width / ratio }
      : { width: height * ratio, height }
    : { width, height }
  const scale = useSharedValue(1)
  const startScale = useSharedValue(1)
  const x = useSharedValue(0)
  const y = useSharedValue(0)
  const startX = useSharedValue(0)
  const startY = useSharedValue(0)
  const [zoomed, setZoomed] = useState(false)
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
      const next = clampScale(startScale.value * event.scale)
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
      const target = doubleTapScale(scale.value)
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
      { scale: scale.value * (active && drag.value > 0 ? Math.max(0.75, 1 - drag.value / (height * 2)) : 1) },
    ],
  }))
  return (
    <GestureDetector gesture={gestures}>
      <View style={{ width, height, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
        <Reanimated.View style={[{ width: fit.width, height: fit.height }, moved]}>
          <Image
            source={{ uri: image.uri }}
            resizeMode="contain"
            accessibilityLabel={image.alt}
            accessibilityIgnoresInvertColors
            style={{ width: '100%', height: '100%' }}
          />
        </Reanimated.View>
      </View>
    </GestureDetector>
  )
}
