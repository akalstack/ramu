// Pictures the phone shows often or large (screen frames, screenshots, pasted images) decode off the main thread through
// expo-image, so a stream of frames or a long transcript of screenshots no longer stalls scrolling and typing. Builds made
// before expo-image was added keep React Native's Image: the module is loaded only once its native half is present.
import type { ComponentType } from 'react'
import { Image, Platform, type ImageStyle, type StyleProp } from 'react-native'
import { requireOptionalNativeModule } from 'expo'

export interface SmoothImageProps {
  uri: string
  fit: 'cover' | 'contain'
  style?: StyleProp<ImageStyle>
  accessibilityLabel?: string
  /** A live screen frame: replaced many times a second, so it is never cached and the last frame stays until the next is ready. */
  live?: boolean
  pointerEvents?: 'none'
  onLoad?: () => void
  onError?: () => void
}

interface ExpoImageProps {
  source: { uri: string }
  contentFit: 'cover' | 'contain'
  cachePolicy?: 'none'
  transition?: number
  style?: StyleProp<ImageStyle>
  accessibilityLabel?: string
  accessibilityIgnoresInvertColors?: boolean
  pointerEvents?: 'none'
  onLoad?: () => void
  onError?: () => void
}

/** expo-image's component, or null on the web and on builds without its native module. */
function expoImage(): ComponentType<ExpoImageProps> | null {
  if (Platform.OS === 'web' || !requireOptionalNativeModule('ExpoImage')) return null
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only when its native module exists
    return (require('expo-image') as { Image: ComponentType<ExpoImageProps> }).Image
  } catch {
    return null
  }
}

const Expo = expoImage()

export function SmoothImage({
  uri,
  fit,
  style,
  accessibilityLabel,
  live,
  pointerEvents,
  onLoad,
  onError,
}: SmoothImageProps) {
  if (Expo) {
    return (
      <Expo
        source={{ uri }}
        contentFit={fit}
        cachePolicy={live ? 'none' : undefined}
        transition={0}
        style={style}
        accessibilityLabel={accessibilityLabel}
        accessibilityIgnoresInvertColors
        pointerEvents={pointerEvents}
        onLoad={onLoad ? () => onLoad() : undefined}
        onError={onError ? () => onError() : undefined}
      />
    )
  }
  return (
    <Image
      source={{ uri }}
      resizeMode={fit}
      style={style}
      accessibilityLabel={accessibilityLabel}
      accessibilityIgnoresInvertColors
      pointerEvents={pointerEvents}
      onLoad={onLoad ? () => onLoad() : undefined}
      onError={onError ? () => onError() : undefined}
    />
  )
}
