// The desktop's brand marks, bundled at build time, so a plugin's tile shows the same mark Ramu's Browse does.
import { brandOf } from '../../../../packages/shared/src/brands.ts'

const MARKS = import.meta.glob<string>('../../../web/src/assets/brands/*.svg', {
  query: '?url',
  import: 'default',
  eager: true,
})
const byFile = new Map(
  Object.entries(MARKS).map(([path, url]) => [
    path
      .split('/')
      .pop()!
      .replace(/\.svg$/, ''),
    url,
  ]),
)

/** The mark for a plugin, connector or service name on dark and light pages, or null when Ramu has none. */
export function brandMark(name: string): { logo: string; logoLight?: string } | null {
  const brand = brandOf(name)
  if (!brand) return null
  const light = byFile.get(brand)
  const logo = byFile.get(`${brand}-dark`) ?? light
  return logo ? { logo, logoLight: light } : null
}
