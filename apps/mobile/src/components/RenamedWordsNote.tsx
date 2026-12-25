import { Pressable, View } from 'react-native'
import { RENAMED_WORDS, RENAMED_WORDS_KEY, tellsRenamedWords } from '@ramu/shared/chat/renamedWords'
import { useSay } from '../i18n'
import { X } from '../icons'
import { useStore } from '../runtime/store'
import { TOUCH_TARGET, font, radius, space, useTheme } from '../theme'
import { T } from './ui'

const KEY = `pref-device:${RENAMED_WORDS_KEY}`

/** Tells somebody who used Ramu before that Chats became Projects and projects became Repositories, once per phone. */
export function RenamedWordsNote() {
  const say = useSay()
  const { c } = useTheme()
  const { chats, drafts, setDraft } = useStore()
  if (!tellsRenamedWords(drafts?.[KEY] === '1', chats)) return null
  return (
    <View
      style={{
        marginHorizontal: space.l,
        marginBottom: space.m,
        paddingLeft: space.m,
        borderRadius: radius.m,
        backgroundColor: c.fill,
        flexDirection: 'row',
        alignItems: 'center',
      }}
    >
      <T size={font.caption} tone="text2" style={{ flex: 1, minWidth: 0, paddingVertical: space.s }}>
        {say(RENAMED_WORDS)}
      </T>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={say('Dismiss')}
        onPress={() => setDraft(KEY, '1')}
        style={({ pressed }) => ({
          width: TOUCH_TARGET,
          height: TOUCH_TARGET,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: pressed ? 0.6 : 1,
        })}
      >
        <X size={15} color={c.text2} />
      </Pressable>
    </View>
  )
}
