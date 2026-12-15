import { View } from 'react-native'
import { Clock } from '../icons'
import { useTheme, font } from '../theme'
import { useSay } from '../i18n'
import { T } from './ui'
import { MessageFooter } from './Transcript'

/**
 * The line under a new thread's first message while the host holds it, such as during an undo or other rewrite of its
 * checkout. The message itself is drawn as the sent one, so once delivered only this line changes.
 */
export function QueuedOpeningFooter() {
  const { c } = useTheme()
  const say = useSay()
  return (
    <MessageFooter
      end
      text=""
      copyLabel={say('Copy message')}
      status={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingRight: 2 }}>
          <Clock size={12} color={c.text2} />
          <T size={font.caption} tone="text2">
            {say('Queued')}
          </T>
        </View>
      }
    />
  )
}
