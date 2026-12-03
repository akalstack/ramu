/**
 * The smallest ZIP Ramu needs for theme packages: entries stored without compression (pictures are already compressed),
 * UTF-8 names, no folders, comments or extras. Reading accepts only what writing makes, within the caller's bounds,
 * and checks each entry's CRC, so a damaged or crafted file is refused rather than half read.
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

export type ZipEntries = Record<string, Uint8Array>

const LOCAL = 0x04034b50
const CENTRAL = 0x02014b50
const END = 0x06054b50
/** 1980-01-01, the earliest DOS date; entry times carry no meaning here, so files of equal content are equal. */
const DOS_DATE = 0x21

export function writeZip(entries: ZipEntries): Uint8Array {
  const encoder = new TextEncoder()
  const files = Object.entries(entries).map(([name, data]) => ({ name: encoder.encode(name), data, crc: crc32(data) }))
  const size =
    files.reduce((total, file) => total + 30 + file.name.length + file.data.length + 46 + file.name.length, 0) + 22
  const out = new Uint8Array(size)
  const view = new DataView(out.buffer)
  let at = 0
  const u16 = (value: number) => {
    view.setUint16(at, value, true)
    at += 2
  }
  const u32 = (value: number) => {
    view.setUint32(at, value, true)
    at += 4
  }
  const bytes = (value: Uint8Array) => {
    out.set(value, at)
    at += value.length
  }
  const offsets: number[] = []
  for (const file of files) {
    offsets.push(at)
    u32(LOCAL)
    u16(20)
    u16(0x0800)
    u16(0)
    u16(0)
    u16(DOS_DATE)
    u32(file.crc)
    u32(file.data.length)
    u32(file.data.length)
    u16(file.name.length)
    u16(0)
    bytes(file.name)
    bytes(file.data)
  }
  const central = at
  files.forEach((file, index) => {
    u32(CENTRAL)
    u16(20)
    u16(20)
    u16(0x0800)
    u16(0)
    u16(0)
    u16(DOS_DATE)
    u32(file.crc)
    u32(file.data.length)
    u32(file.data.length)
    u16(file.name.length)
    u16(0)
    u16(0)
    u16(0)
    u16(0)
    u32(0)
    u32(offsets[index]!)
    bytes(file.name)
  })
  const centralSize = at - central
  u32(END)
  u16(0)
  u16(0)
  u16(files.length)
  u16(files.length)
  u32(centralSize)
  u32(central)
  u16(0)
  return out
}

export const isZip = (bytes: Uint8Array) =>
  bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4

/** Reads a stored ZIP's entries, refusing compression, more than `maxEntries` entries or any entry over `maxEntry`. */
export function readZip(bytes: Uint8Array, limits: { maxEntries: number; maxEntry: number }): ZipEntries {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const end = bytes.length - 22
  if (end < 0 || view.getUint32(end, true) !== END) throw new Error('This is not a theme package.')
  const count = view.getUint16(end + 10, true)
  let at = view.getUint32(end + 16, true)
  if (count > limits.maxEntries) throw new Error('This theme package has too many files.')
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const entries: ZipEntries = {}
  for (let index = 0; index < count; index++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== CENTRAL)
      throw new Error('This theme package is damaged.')
    const method = view.getUint16(at + 10, true)
    const crc = view.getUint32(at + 16, true)
    const size = view.getUint32(at + 20, true)
    const nameLength = view.getUint16(at + 28, true)
    const skip = view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
    const local = view.getUint32(at + 42, true)
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength))
    at += 46 + nameLength + skip
    if (method !== 0) throw new Error('This theme package was changed outside Ramu. Export it from Ramu again.')
    if (size > limits.maxEntry) throw new Error('A file in this theme package is too large.')
    if (local + 30 > bytes.length || view.getUint32(local, true) !== LOCAL)
      throw new Error('This theme package is damaged.')
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
    if (start + size > bytes.length) throw new Error('This theme package is damaged.')
    const data = bytes.slice(start, start + size)
    if (crc32(data) !== crc) throw new Error('This theme package is damaged.')
    entries[name] = data
  }
  return entries
}
