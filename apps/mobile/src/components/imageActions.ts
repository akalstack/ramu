import * as Clipboard from 'expo-clipboard'
import { File, Paths } from 'expo-file-system'
// The package's main entry still exports these save calls, but there they only throw; this entry holds the real ones.
import { requestPermissionsAsync, saveToLibraryAsync } from 'expo-media-library/legacy'
import * as Sharing from 'expo-sharing'
import { Platform } from 'react-native'
import { imageExtension, imageSource } from '../runtime/imageGallery'

/**
 * A file on this phone holding the image, for the share sheet or Photos: inline data is written out, a web address
 * downloaded, and the phone's own file used as it is. One replaceable cache file keeps shares from piling up.
 */
async function localImage(uri: string): Promise<string> {
  const source = imageSource(uri)
  if (source === 'local') return uri
  const file = new File(Paths.cache, `ramu-image.${imageExtension(uri)}`)
  if (file.exists) file.delete()
  if (source === 'data') {
    file.create()
    await file.write(uri.slice(uri.indexOf(',') + 1), { encoding: 'base64' })
    return file.uri
  }
  return (await File.downloadFileAsync(uri, file, { idempotent: true })).uri
}

/** Puts the picture itself on the clipboard, ready to paste into another app or a message. */
export async function copyImage(uri: string): Promise<void> {
  const base64 =
    imageSource(uri) === 'data' ? uri.slice(uri.indexOf(',') + 1) : await new File(await localImage(uri)).base64()
  await Clipboard.setImageAsync(base64)
}

/** Opens the system share sheet with the image, which also offers Save Image and the other apps it can go to. */
export async function shareImage(uri: string): Promise<boolean> {
  if (!(await Sharing.isAvailableAsync())) return false
  const file = await localImage(uri)
  const extension = imageExtension(uri)
  await Sharing.shareAsync(file, { mimeType: `image/${extension === 'jpg' ? 'jpeg' : extension}` })
  return true
}

/** From Android 13 an app may add its own pictures without asking; only reading other apps' needs a permission. */
const ANDROID_ADDS_FREELY = 33

/** Adds the image to Photos, asking only for permission to add (never to read the library). */
export async function saveImage(uri: string): Promise<'saved' | 'denied'> {
  const free = Platform.OS === 'android' && Number(Platform.Version) >= ANDROID_ADDS_FREELY
  if (!free && !(await requestPermissionsAsync(true)).granted) return 'denied'
  await saveToLibraryAsync(await localImage(uri))
  return 'saved'
}
