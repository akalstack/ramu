/** A file on this phone on its way to the host. */
export interface PickedFile {
  uri: string
  name: string
  size?: number
  file?: File
  base64?: string
}

/** What the photo library and the camera return for one photo or video. */
interface PickedMedia {
  uri: string
  type?: string | null
  fileName?: string | null
  fileSize?: number
  /** The file itself, which only a browser hands over. */
  file?: File
}

/** The photo library lets the person choose as many as the message still has room for, in the order they are sent. */
export const photoLibraryOptions = (room: number) => ({
  mediaTypes: ['images' as const, 'videos' as const],
  quality: 0.8,
  allowsMultipleSelection: true,
  selectionLimit: room,
  orderedSelection: true,
})

/** One the phone gives no name gets its own, so several chosen at once do not share one. */
export function pickedMedia(media: readonly PickedMedia[], now = Date.now()): PickedFile[] {
  return media.map((item, index) => ({
    uri: item.uri,
    name: item.fileName ?? (item.type === 'video' ? `video-${now + index}.mov` : `photo-${now + index}.jpg`),
    size: item.fileSize ?? item.file?.size,
    ...(item.file ? { file: item.file } : {}),
  }))
}

/** Whether a picked file is a picture the phone can show while it uploads. */
export const isPicture = (file: PickedFile) => /\.(png|jpe?g|gif|webp|heic|heif)$/i.test(file.name)

/** Why some files of several did not attach, each by its name; a lone file needs no name. */
export function attachmentFailures(failures: readonly { name?: string; message: string }[], chosen: number): string {
  return failures.map(({ name, message }) => (name && chosen > 1 ? `${name}: ${message}` : message)).join('\n')
}
