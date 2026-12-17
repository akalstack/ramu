import { SettingsGroupTitle, SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Switch } from '@/components/ui/switch'
import { t } from '../i18n'
import type { GoalPreferences } from '@ramu/shared/types'

/** Settings → Goals and advisor: how goals start. */
export function GoalSettings({
  value,
  onChange,
}: {
  value: GoalPreferences
  onChange: (value: GoalPreferences) => void
}) {
  return (
    <div className="settings-form [&_p]:m-[0_0_8px] [&_>_p.muted]:m-[12px_0] [&_>_p.muted]:leading-[1.55] flex flex-col gap-0">
      <SettingsGroupTitle>{t('Goals')}</SettingsGroupTitle>
      <SettingsRow setting="goals.mode">
        <SettingsLabel
          title={t('Automatic goals')}
          help={t('Let the agent set a goal for longer tasks. When off, start one with /goal.')}
        />
        <Switch
          aria-label={t('Automatic goals')}
          checked={value.mode === 'auto'}
          onCheckedChange={(checked) => onChange({ ...value, mode: checked ? 'auto' : 'manual' })}
        />
      </SettingsRow>
      <p className="muted text-muted-foreground small text-caption">
        {t('A goal runs on the provider’s own goal mode.')}
      </p>
    </div>
  )
}
