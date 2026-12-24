import { imageExtension, imageSource } from '../runtime/imageGallery'
import { saveInBrowser } from '../runtime/saveInBrowser'

/** Puts the picture itself on the clipboard. Browsers take only PNG there, so any other kind is drawn as one first. */
export async function copyImage(uri: string): Promise<void> {
  const image = new Image()
  image.crossOrigin = 'anonymous'
  image.src = uri
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  canvas.getContext('2d')!.drawImage(image, 0, 0)
  const png = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('The picture could not be copied.'))),
      'image/png',
    ),
  )
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
}

/** Saves through the browser's own downloads. A picture on another site opens there, where the browser can save it. */
export async function saveImage(uri: string): Promise<'saved' | 'denied'> {
  if (imageSource(uri) === 'remote') window.open(uri, '_blank', 'noopener,noreferrer')
  else saveInBrowser(uri, `image.${imageExtension(uri)}`)
  return 'saved'
}

export async function shareImage(uri: string): Promise<boolean> {
  return (await saveImage(uri)) === 'saved'
}
