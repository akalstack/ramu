// The desktop's brand marks, bundled at build time, so a plugin's tile shows the same mark Ramu's Browse does. The site
// is dark, so a mark's version for dark surfaces wins.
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

/** The mark for a plugin, connector or service name, or null when Ramu has none. */
export function brandMark(name: string): string | null {
  const brand = brandOf(name)
  if (!brand) return null
  return byFile.get(`${brand}-dark`) ?? byFile.get(brand) ?? null
}
