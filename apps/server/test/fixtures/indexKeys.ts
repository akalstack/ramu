import { createHash } from 'node:crypto'

/** A key list as the index holds it, from SSH public key lines. A key signs commits and lists unless `uses` says so. */
export const keyList = (version: number, keys: { line: string; uses?: string[] }[]) => ({
  format: 1,
  version,
  keys: keys.map(({ line, uses = ['index', 'keys'] }) => {
    const [algorithm, key] = line.split(' ') as [string, string]
    const digest = createHash('sha256').update(Buffer.from(key, 'base64')).digest('base64')
    return { id: `SHA256:${digest.replace(/=+$/, '')}`, algorithm, key, uses }
  }),
})
