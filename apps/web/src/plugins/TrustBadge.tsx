import { ShieldCheck, Sparkle, TriangleAlert, Wrench } from '@/icons'
import { TRUST_LABEL, type PluginTrust } from '@ramu/shared/plugins'
import { cn } from 'cn'
import { BADGE_SHAPE } from '../components/tone'
import { t, useLanguage } from '../i18n'

const ICON = { official: Sparkle, verified: ShieldCheck, community: TriangleAlert, development: Wrench }
const TONE: Record<PluginTrust, string> = {
  official: 'text-(--accent) bg-(--accent-wash)',
  verified: 'text-ok bg-(--ok-wash)',
  community: 'text-need bg-fill',
  development: 'text-muted-foreground bg-fill',
}

/** How far to trust a plugin, the same words and colour wherever a plugin or its connector appears. */
export function TrustBadge({ trust, compact = false }: { trust: PluginTrust; compact?: boolean }) {
  useLanguage()
  const Icon = ICON[trust]
  const label = TRUST_LABEL[trust]
  return (
    <span className={cn(BADGE_SHAPE, TONE[trust])} title={t(label.help)}>
      <Icon size={11} aria-hidden="true" />
      {compact ? <span className="sr-only">{t(label.title)}</span> : t(label.title)}
    </span>
  )
}
