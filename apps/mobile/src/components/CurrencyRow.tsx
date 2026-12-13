import { CURRENCY_CODES, CURRENCY_KEY, localCurrency } from '@ramu/shared/usageCost'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { regionLocale } from '../runtime/useCurrency'
import { ChoiceRow } from './SettingRows'

const AUTOMATIC = 'auto'

/** Settings › Appearance › Currency: the same choice as the Cost page's, the region's by default. */
export function CurrencyRow() {
  const say = useSay()
  const { drafts, setDraft } = useStore()
  const choice = drafts[CURRENCY_KEY]
  return (
    <ChoiceRow
      title={say('Currency')}
      help={say(
        'Costs show in this currency where a host has today’s rate, else in US dollars. Saved on this device only.',
      )}
      value={choice && /^[A-Z]{3}$/.test(choice) ? choice : AUTOMATIC}
      onChange={(value) => setDraft(CURRENCY_KEY, value === AUTOMATIC ? '' : String(value))}
      options={[
        { value: AUTOMATIC, label: say('Automatic (from region): {0}', { 0: localCurrency(regionLocale()) }) },
        ...CURRENCY_CODES.map((code) => ({ value: code, label: code })),
      ]}
    />
  )
}
