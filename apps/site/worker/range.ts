/**
 * Answers a request for part of a file. Cloudflare sends a static file whole whatever part is asked for, and Safari, on
 * the Mac and the iPhone, plays no video from a server that does: it asks for the first two bytes and expects just those.
 */
export async function partOf(whole: Response, range: string | null, ifRange: string | null) {
  if (whole.status !== 200) return whole
  const headers = new Headers(whole.headers)
  headers.set('Accept-Ranges', 'bytes')
  const asked = /^bytes=(\d*)-(\d*)$/.exec(range ?? '')
  // An `If-Range` that names another version of the file asks for all of this one.
  if (!asked || (!asked[1] && !asked[2]) || (ifRange && ifRange !== whole.headers.get('ETag')))
    return new Response(whole.body, { status: 200, headers })

  const file = await whole.arrayBuffer()
  const last = file.byteLength - 1
  // `bytes=-500` is the last 500 bytes, `bytes=500-` everything from there.
  const start = asked[1] ? Number(asked[1]) : Math.max(0, file.byteLength - Number(asked[2]))
  const end = asked[1] && asked[2] ? Math.min(last, Number(asked[2])) : last
  if (start > end) {
    headers.delete('Content-Length')
    headers.set('Content-Range', `bytes */${file.byteLength}`)
    return new Response(null, { status: 416, headers })
  }
  headers.set('Content-Range', `bytes ${start}-${end}/${file.byteLength}`)
  headers.set('Content-Length', String(end - start + 1))
  return new Response(file.slice(start, end + 1), { status: 206, headers })
}
