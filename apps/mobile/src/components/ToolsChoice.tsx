import { useState } from 'react'
import { Alert, View } from 'react-native'
import {
  sharedToolChoice,
  toolsOff,
  toolsOffText,
  type McpConnectorManagement,
  type McpServerChoice,
} from '@ramu/shared/mcp'
import { useSay } from '../i18n'
import { messageOf } from '../runtime/customize'
import { useStore } from '../runtime/store'
import { showError, showToast } from '../runtime/toast'
import { font, space } from '../theme'
import { SectionLabel, Segmented, T } from './ui'

/**
 * One choice for every tool that is on, of one server or of all: by the thread's access mode, or always allowed. Where
 * tools differ neither is chosen, and picking one replaces them all, with Undo. Tools turned off stay off.
 */
export function ToolsChoice({
  hostId,
  entries,
  every = false,
  disabled,
  onChanged,
}: {
  hostId: string
  entries: McpConnectorManagement['connections']
  /** All servers of the host rather than the ones given: always allowing them asks once. */
  every?: boolean
  disabled: boolean
  onChanged: () => void
}) {
  const say = useSay()
  const store = useStore()
  const [busy, setBusy] = useState(false)
  const shared = sharedToolChoice(entries.flatMap((entry) => entry.granted ?? []))
  if (!shared) return null
  const off = toolsOffText(toolsOff(entries), say)
  const failed = (reason: unknown) => showError(messageOf(reason), { again: true })
  const set = (choice: McpServerChoice) => {
    setBusy(true)
    void store
      .invoke(hostId, 'mcpConnectors.setApprovals', every ? null : entries.map((entry) => entry.connection.id), choice)
      .then((before) => {
        onChanged()
        showToast(say(choice === 'allow' ? 'Tools always allowed' : 'Tools follow the access mode'), {
          label: 'Undo',
          run: () => void store.invoke(hostId, 'mcpConnectors.restoreApprovals', before).then(onChanged, failed),
        })
      }, failed)
      .then(() => setBusy(false))
  }
  const pick = (choice: McpServerChoice | 'mixed') => {
    if (choice === 'mixed' || disabled || busy) return
    if (!every || choice === 'ask') return set(choice)
    Alert.alert(
      say('Always allow the tools of every server?'),
      [say('They run without asking in every access mode, tools that change or delete things included.'), off]
        .filter(Boolean)
        .join(' '),
      [
        { text: say('Cancel'), style: 'cancel' },
        { text: say('Always allow'), onPress: () => set('allow') },
      ],
    )
  }
  return (
    <View>
      <SectionLabel>{shared === 'mixed' ? `${say('All tools')} · ${say('Mixed')}` : say('All tools')}</SectionLabel>
      <Segmented<McpServerChoice | 'mixed'>
        style={{ marginHorizontal: space.l, opacity: disabled ? 0.5 : 1 }}
        value={shared}
        onChange={pick}
        options={[
          { key: 'ask', label: say('Follow access mode') },
          { key: 'allow', label: say('Always allow') },
        ]}
      />
      {off ? (
        <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l, paddingTop: space.s }}>
          {off}
        </T>
      ) : null}
    </View>
  )
}
