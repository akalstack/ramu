import { View } from 'react-native'
import { SvgXml } from 'react-native-svg'
import type { AgentProvider } from '@ramu/shared/types'
import type { BrandId } from '@ramu/shared/brands'
import { svgs } from '../assets/svgs'
import { useTheme } from '../theme'
import type { LucideProps } from '../icons'
import type { Icon } from './ui'

const marks: Readonly<Record<string, string>> = svgs

/** A mark in its own colors, with its version for dark surfaces when the mark is black, as the desktop shows it. */
export function markXml(key: string, scheme: 'light' | 'dark'): string | undefined {
  return (scheme === 'dark' ? marks[`${key}:dark`] : undefined) ?? marks[key]
}

/** A provider's own mark in its own colors. `muted` fades it, for an agent that worked in a thread earlier and no longer leads it. */
export function ProviderIcon({
  provider,
  size = 14,
  muted,
}: {
  provider: AgentProvider
  size?: number
  muted?: boolean
}) {
  const { scheme } = useTheme()
  return (
    <View style={muted ? { opacity: 0.4 } : undefined}>
      <SvgXml xml={markXml(provider, scheme)!} width={size} height={size} />
    </View>
  )
}

const markIcons = new Map<AgentProvider, Icon>()

/** A provider's mark where an icon is expected, such as a sheet row, so a model shows its provider's logo. Stable per provider. */
export function providerMarkIcon(provider: AgentProvider): Icon {
  const known = markIcons.get(provider)
  if (known) return known
  const Mark = ({ size }: LucideProps) => (
    <ProviderIcon provider={provider} size={typeof size === 'number' ? size : 16} />
  )
  markIcons.set(provider, Mark)
  return Mark
}

/**
 * A mark as the desktop's agent stack draws it: an earlier agent greyed, and every mark but the leading one with a round
 * gap cut where the next mark overlaps it (centred just past its right edge), so marks stay apart without a ring.
 */
export function stackedMarkXml(xml: string, { cut, grey }: { cut: boolean; grey: boolean }): string {
  const open = /<svg\b[^>]*>/.exec(xml)
  const close = xml.lastIndexOf('</svg>')
  const box = open && /viewBox="([-\d.\s]+)"/.exec(open[0])?.[1]?.trim().split(/\s+/).map(Number)
  if (!open || close < 0 || !box || box.length !== 4 || box.some((value) => !Number.isFinite(value))) return xml
  const [x, y, width, height] = box as [number, number, number, number]
  const unit = width / 12
  const defs = [
    grey ? '<filter id="ramu-grey"><feColorMatrix type="saturate" values="0"/></filter>' : '',
    cut
      ? `<mask id="ramu-cut" maskUnits="userSpaceOnUse" x="${x}" y="${y}" width="${width}" height="${height}">` +
        `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="#fff"/>` +
        `<circle cx="${x + 13 * unit}" cy="${y + height / 2}" r="${7.25 * unit}" fill="#000"/></mask>`
      : '',
  ].join('')
  const attributes = `${cut ? ' mask="url(#ramu-cut)"' : ''}${grey ? ' filter="url(#ramu-grey)"' : ''}`
  const start = open.index + open[0].length
  return `${xml.slice(0, start)}<defs>${defs}</defs><g${attributes}>${xml.slice(start, close)}</g>${xml.slice(close)}`
}

/** A forge, hosting platform or service's own mark in its own colors, beside its name. */
export function BrandIcon({ brand, size = 14 }: { brand: BrandId | undefined; size?: number }) {
  const { scheme } = useTheme()
  const xml = brand ? markXml(`brand:${brand}`, scheme) : undefined
  // A service without a mark here shows none; its name sits beside the space.
  if (!xml) return <View style={{ width: size, height: size }} />
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <SvgXml xml={xml} width={size} height={size} />
    </View>
  )
}
