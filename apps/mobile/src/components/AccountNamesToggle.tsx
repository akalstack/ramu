import {
  SHOW_ACCOUNT_NAMES_HELP,
  accountNamesToggleText,
  type AccountTogglePlace,
} from '@ramu/shared/providers/accountLabel'
import { Eye, EyeOff } from '../icons'
import { useSay } from '../i18n'
import {
  setAccountNamesShownIn,
  setShowAccountNames,
  useAccountNamesShown,
  useShowAccountNames,
} from '../runtime/accountNames'
import { ToggleRow } from './SettingRows'
import { Chip } from './ui'

/** The toggle of a place whose content is the logins: the same small chip with the eye and words, as on the desktop. */
export function AccountNamesToggle({ place }: { place: AccountTogglePlace }) {
  const say = useSay()
  const shown = useAccountNamesShown(place)
  const words = accountNamesToggleText(shown)
  return (
    <Chip
      small
      icon={shown ? Eye : EyeOff}
      label={say(words.text)}
      accessibilityLabel={say(words.full)}
      onPress={() => setAccountNamesShownIn(place, !shown)}
    />
  )
}

/** The global setting's row, in Settings › About › Privacy. */
export function ShowAccountNamesRow() {
  const say = useSay()
  const shown = useShowAccountNames()
  return (
    <ToggleRow
      title={say('Show account names')}
      help={say(SHOW_ACCOUNT_NAMES_HELP)}
      value={shown}
      onChange={setShowAccountNames}
    />
  )
}
