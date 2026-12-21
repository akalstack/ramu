import { pluginLabel, type PluginMark, type PluginOrigin } from '@ramu/shared/pluginOrigin'
import type { PluginTrust } from '@ramu/shared/plugins'
import { CircleHelp, ShieldCheck, Sparkles, Box, TriangleAlert, Wrench } from '../icons'
import { useSay } from '../i18n'
import { providerMarkIcon } from './Logos'
import { Pill, type Icon, type Tone } from './ui'

const LOOK: Record<PluginMark, { icon: Icon; tone: Tone }> = {
  official: { icon: Sparkles, tone: 'accent' },
  verified: { icon: ShieldCheck, tone: 'ok' },
  community: { icon: TriangleAlert, tone: 'need' },
  development: { icon: Wrench, tone: 'text2' },
  claude: { icon: providerMarkIcon('claude-code'), tone: 'text' },
  marketplace: { icon: Box, tone: 'text2' },
  unknown: { icon: CircleHelp, tone: 'text2' },
}

/** How far to trust a plugin, or where one of Claude Code's comes from: the same words as the desktop's badge. */
export function TrustPill({ trust, origin = null }: { trust: PluginTrust; origin?: PluginOrigin | null }) {
  const say = useSay()
  const { mark, title, values } = pluginLabel(trust, origin)
  const { icon, tone } = LOOK[mark]
  return (
    <Pill tone={tone} icon={icon} shrink={mark === 'marketplace'}>
      {say(title, values)}
    </Pill>
  )
}
