import { CircleHelp, ShieldCheck, Sparkle, Box, TriangleAlert, Wrench } from '@/icons'
import { pluginLabel, type PluginMark, type PluginOrigin } from '@ramu/shared/pluginOrigin'
import type { PluginTrust } from '@ramu/shared/plugins'
import { cn } from 'cn'
import { BADGE_SHAPE, BADGE_WORDS } from '../components/tone'
import { t, useLanguage } from '../i18n'
import { ProviderIcon } from '../models/ProviderIcon'

const ICON = {
  official: Sparkle,
  verified: ShieldCheck,
  community: TriangleAlert,
  development: Wrench,
  marketplace: Box,
  unknown: CircleHelp,
}
const TONE: Record<PluginMark, string> = {
  official: 'text-(--accent) bg-(--accent-wash)',
  verified: 'text-ok bg-(--ok-wash)',
  community: 'text-need bg-fill',
  development: 'text-muted-foreground bg-fill',
  claude: 'text-foreground bg-fill',
  marketplace: 'text-muted-foreground bg-fill',
  unknown: 'text-muted-foreground bg-fill',
}

/**
 * How far to trust a plugin, or for one of Claude Code's (`origin`) where it comes from: the same words and colour
 * wherever a plugin or its connector appears.
 */
export function TrustBadge({
  trust,
  origin = null,
  compact = false,
}: {
  trust: PluginTrust
  origin?: PluginOrigin | null
  compact?: boolean
}) {
  useLanguage()
  const { mark, title, help, values } = pluginLabel(trust, origin)
  const Icon = mark === 'claude' ? null : ICON[mark]
  return (
    <span className={cn(BADGE_SHAPE, TONE[mark], 'max-w-56')} title={t(help, values)}>
      {Icon ? <Icon size={11} aria-hidden="true" /> : <ProviderIcon provider="claude-code" size={11} />}
      <span className={compact ? 'sr-only' : BADGE_WORDS}>{t(title, values)}</span>
    </span>
  )
}
