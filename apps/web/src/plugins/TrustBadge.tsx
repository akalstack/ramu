import { ShieldCheck, Sparkle, TriangleAlert, Wrench } from '@/icons'
import { TRUST_LABEL, type PluginTrust } from '@ramu/shared/plugins'
import { cn } from 'cn'
import { t, useLanguage } from '../i18n'

const ICON = { official: Sparkle, verified: ShieldCheck, community: TriangleAlert, development: Wrench }
const TONE: Record<PluginTrust, string> = {
  official: 'text-(--accent) bg-(--accent-wash)',
  verified: 'text-ok bg-(--ok-wash)',
  community: 'text-need bg-(--need-wash)',
  development: 'text-muted-foreground bg-fill',
}

/** How far to trust a plugin, the same words and colour wherever a plugin or its connector appears. */
export function TrustBadge({ trust, compact = false }: { trust: PluginTrust; compact?: boolean }) {
  useLanguage()
  const Icon = ICON[trust]
  const label = TRUST_LABEL[trust]
  return (
    <span
      className={cn(
        'inline-flex h-5 flex-none items-center gap-1 rounded-full px-2 text-micro font-medium whitespace-nowrap',
        TONE[trust],
      )}
      title={t(label.help)}
    >
      <Icon size={11} aria-hidden="true" />
      {compact ? <span className="sr-only">{t(label.title)}</span> : t(label.title)}
    </span>
  )
}
