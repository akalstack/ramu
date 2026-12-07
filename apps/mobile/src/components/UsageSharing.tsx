import { useState } from 'react'
import { View } from 'react-native'
import { useSay } from '../i18n'
import { ChevronRight } from '../icons'
import { useStore } from '../runtime/store'
import { PHONE_USAGE_KEY, phoneUsagePreview, setUsageSharing, useUsageSharing } from '../runtime/usageSharing'
import { font, space, useTheme } from '../theme'
import { RowLabel, ToggleRow } from './SettingRows'
import { Divider, Row, Sheet, T } from './ui'

const USAGE_SHARING_TITLE = 'Share anonymous usage to help improve Ramu'
const HELP =
  'Once a day, this phone sends its appearance, text size, language and number of hosts. Never names, addresses, messages or your account.'

/** This phone's opt-in and "Show what's sent", as rows of a card. */
export function UsageSharingRows() {
  const say = useSay()
  const on = useUsageSharing()
  if (!PHONE_USAGE_KEY)
    return (
      <T size={font.control} tone="text2" style={{ padding: space.m }}>
        {say('This build of Ramu doesn’t send usage data.')}
      </T>
    )
  return (
    <>
      <ToggleRow title={say(USAGE_SHARING_TITLE)} help={say(HELP)} value={on} onChange={setUsageSharing} />
      <Divider inset={space.l} />
      <UsageSharingPreviewRow />
    </>
  )
}

/** "Show what's sent": the exact JSON of this phone's next daily send, in a sheet. */
export function UsageSharingPreviewRow() {
  const say = useSay()
  const { c } = useTheme()
  const { language, computers } = useStore()
  const [preview, setPreview] = useState<string | null>(null)
  return (
    <>
      <Row onPress={() => setPreview(phoneUsagePreview(language, computers.length))}>
        <RowLabel title={say('Show what’s sent')} />
        <ChevronRight size={16} color={c.text2} />
      </Row>
      <Sheet open={preview !== null} onClose={() => setPreview(null)} title={say('What’s sent')}>
        <View style={{ paddingHorizontal: space.l, gap: space.m }}>
          <T size={font.control} tone="text2">
            {say(
              'The next daily send, exactly as it leaves this phone. The ID is random, made for this install, and replaced if you turn sharing off and on again.',
            )}
          </T>
          <T size={font.caption} mono copyable={preview ?? ''}>
            {preview}
          </T>
        </View>
      </Sheet>
    </>
  )
}
