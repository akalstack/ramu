import { File } from 'expo-file-system'

/** A chosen file, where the phone put its copy. */
interface Picked {
  uri: string
}

export const readPicked = (asset: Picked): Promise<Uint8Array> => new File(asset.uri).bytes()

export const pickedBase64 = (asset: Picked): Promise<string> => new File(asset.uri).base64()

/** Opens a chosen file to read it in order, a part at a time. */
export async function openPicked(asset: Picked) {
  const handle = new File(asset.uri).open()
  return {
    read: async (length: number): Promise<Uint8Array> => handle.readBytes(length),
    close: () => handle.close(),
  }
}
