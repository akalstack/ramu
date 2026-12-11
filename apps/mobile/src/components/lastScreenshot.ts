import { Platform } from 'react-native'

/** A screenshot older than this is not about what just went wrong. */
const RECENT_MS = 30 * 60_000
/** Wide enough to read a phone screen, small enough to send over a slow connection. */
const WIDTH = 900

export interface Screenshot {
  /** For the thumbnail. */
  uri: string
  data: string
  type: 'image/jpeg'
}

/**
 * The newest screenshot in the phone's photos from the last half hour, shrunk to a JPEG, or null when there is none.
 * `ask` asks for photo access when it was not given yet; without it, only access already given is used.
 */
export async function lastScreenshot(ask: boolean): Promise<Screenshot | null> {
  if (Platform.OS === 'web') return null
  const library = await import('expo-media-library/legacy')
  const permission = await library.getPermissionsAsync()
  if (!permission.granted && !(ask && (await library.requestPermissionsAsync()).granted)) return null
  // iOS marks screenshots; Android keeps them in their own album.
  const album = Platform.OS === 'android' ? await library.getAlbumAsync('Screenshots').catch(() => null) : null
  if (Platform.OS === 'android' && !album) return null
  const page = await library.getAssetsAsync({
    first: 1,
    mediaType: 'photo',
    sortBy: [['creationTime', false]],
    createdAfter: Date.now() - RECENT_MS,
    ...(Platform.OS === 'ios' ? { mediaSubtypes: ['screenshot' as const] } : {}),
    ...(album ? { album } : {}),
  })
  const asset = page.assets[0]
  if (!asset) return null
  const info = await library.getAssetInfoAsync(asset)
  const uri = info.localUri ?? asset.uri
  const { ImageManipulator, SaveFormat } = await import('expo-image-manipulator')
  const image = await ImageManipulator.manipulate(uri)
    .resize({ width: Math.min(WIDTH, asset.width) })
    .renderAsync()
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.7, base64: true })
  if (!saved.base64) return null
  return { uri: saved.uri, data: saved.base64, type: 'image/jpeg' }
}
