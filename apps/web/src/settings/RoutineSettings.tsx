import { useMemo } from 'react'
import { countryChoices } from '@ramu/shared/countries'
import type { AppPreferences } from '@ramu/shared/types'
import { Combobox } from '@/components/combobox'
import { SettingsGroupTitle, SettingsLabel, SettingsRow } from '@/components/settings-row'
import { formatLocale, t, useLanguage } from '../i18n'
import { SETTINGS_FORM_CLASS, type DraftSetter } from './constants'

// The Combobox needs a value for the automatic choice; it is stored as null.
const AUTOMATIC = 'auto'

/**
 * Settings → Routines: what every routine shares by default. Each routine's own prompt, timing and scope are edited on
 * the routine itself.
 */
export function RoutineSettings({ draft, onChange }: { draft: AppPreferences; onChange: DraftSetter }) {
  useLanguage()
  const locale = formatLocale()
  const options = useMemo(
    () => [
      { value: AUTOMATIC, label: t('Automatic (from this computer’s region)') },
      ...countryChoices(locale).map(({ code, name }) => ({ value: code, label: name, keywords: code })),
    ],
    [locale],
  )
  return (
    <div className={SETTINGS_FORM_CLASS}>
      <SettingsGroupTitle>{t('Working days')}</SettingsGroupTitle>
      <SettingsRow setting="holidayCountry">
        <SettingsLabel
          title={t('Holiday country')}
          help={t('Routines that run on working days skip this country’s public holidays.')}
        />
        <Combobox
          label={t('Holiday country')}
          value={draft.holidayCountry ?? AUTOMATIC}
          options={options}
          searchPlaceholder={t('Search countries…')}
          className="w-[260px]"
          onChange={(value) =>
            onChange((current) => ({ ...current, holidayCountry: value === AUTOMATIC ? null : value }))
          }
        />
      </SettingsRow>
    </div>
  )
}
