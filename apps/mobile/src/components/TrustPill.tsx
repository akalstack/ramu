import { TRUST_LABEL, type PluginTrust } from '@ramu/shared/plugins'
import { ShieldCheck, Sparkles, TriangleAlert, Wrench } from '../icons'
import { useSay } from '../i18n'
import { Pill, type Tone } from './ui'

const LOOK: Record<PluginTrust, { icon: typeof Sparkles; tone: Tone }> = {
  official: { icon: Sparkles, tone: 'accent' },
  verified: { icon: ShieldCheck, tone: 'ok' },
  community: { icon: TriangleAlert, tone: 'need' },
  development: { icon: Wrench, tone: 'text2' },
}

/** How far to trust a plugin, the same words and colour as the desktop's badge. */
export function TrustPill({ trust }: { trust: PluginTrust }) {
  const say = useSay()
  const { icon, tone } = LOOK[trust]
  return (
    <Pill tone={tone} icon={icon} shrink={false}>
      {say(TRUST_LABEL[trust].title)}
    </Pill>
  )
}
