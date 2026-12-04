/** A response's text, refused once it grows past `limit` bytes so a service cannot fill the host's memory. */
export async function readBounded(response: Response, limit: number): Promise<string> {
  const reader = response.body?.getReader()
  if (!reader) return ''
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await reader.cancel().catch(() => {})
      throw new Error(`The answer was larger than ${Math.round(limit / 1024 / 1024)} MB.`)
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString('utf8')
}
