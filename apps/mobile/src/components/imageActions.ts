import { File, Paths } from 'expo-file-system'
import * as MediaLibrary from 'expo-media-library'
import * as Sharing from 'expo-sharing'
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

/** Opens the system share sheet with the image, which also offers Save Image and the other apps it can go to. */
export async function shareImage(uri: string): Promise<boolean> {
  if (!(await Sharing.isAvailableAsync())) return false
  const file = await localImage(uri)
  const extension = imageExtension(uri)
  await Sharing.shareAsync(file, { mimeType: `image/${extension === 'jpg' ? 'jpeg' : extension}` })
  return true
}

/** Adds the image to Photos, asking only for permission to add (never to read the library). */
export async function saveImage(uri: string): Promise<'saved' | 'denied'> {
  const permission = await MediaLibrary.requestPermissionsAsync(true)
  if (!permission.granted) return 'denied'
  await MediaLibrary.saveToLibraryAsync(await localImage(uri))
  return 'saved'
}
