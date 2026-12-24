import { toBase64 } from '@ramu/shared/accountCrypto'

/** A chosen file, which a browser hands over itself; its address stands in where a picker gave only that. */
interface Picked {
  uri: string
  file?: File
}

const blobOf = async (asset: Picked): Promise<Blob> => asset.file ?? (await fetch(asset.uri)).blob()

export const readPicked = async (asset: Picked): Promise<Uint8Array> =>
  new Uint8Array(await (await blobOf(asset)).arrayBuffer())

export const pickedBase64 = async (asset: Picked): Promise<string> => toBase64(await readPicked(asset))

/** Opens a chosen file to read it in order, a part at a time. */
export async function openPicked(asset: Picked) {
  const blob = await blobOf(asset)
  let offset = 0
  return {
    async read(length: number): Promise<Uint8Array> {
      const bytes = new Uint8Array(await blob.slice(offset, offset + length).arrayBuffer())
      offset += bytes.length
      return bytes
    },
    close() {},
  }
}
