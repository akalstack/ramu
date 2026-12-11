import { SHOW_ACCOUNT_NAMES_HELP, type AccountTogglePlace } from '@ramu/shared/providers/accountLabel'
import { Eye, EyeOff } from '../icons'
import { useSay } from '../i18n'
import {
  setAccountNamesShownIn,
  setShowAccountNames,
  useAccountNamesShown,
  useShowAccountNames,
} from '../runtime/accountNames'
import { ToggleRow } from './SettingRows'
import { IconButton } from './ui'

/** The eye toggle of a place whose content is the logins: the same round icon button wherever it is, as on the desktop. */
export function AccountNamesToggle({ place }: { place: AccountTogglePlace }) {
  const say = useSay()
  const shown = useAccountNamesShown(place)
  return (
    <IconButton
      icon={shown ? Eye : EyeOff}
      size={32}
      label={shown ? say('Hide account names') : say('Show account names')}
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
