import { invoke } from '../ipc'

/** The picture at `src` as a PNG, the one form every app takes from the clipboard. */
async function pngOf(src: string): Promise<string> {
  const image = new Image()
  image.src = src
  await image.decode()
  const canvas = document.createElement('canvas')
  // A vector picture may have no size of its own.
  canvas.width = image.naturalWidth || 1024
  canvas.height = image.naturalHeight || 1024
  const context = canvas.getContext('2d')
  if (!context) throw new Error('This image could not be copied')
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/png')
}

/** Puts the picture itself on this computer's clipboard, at its own size, whichever host it came from. */
export const copyImage = async (src: string): Promise<void> => invoke('clipboard.writeImage', await pngOf(src))
