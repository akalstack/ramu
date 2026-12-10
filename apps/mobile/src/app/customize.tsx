import { useState } from 'react'
import { View } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { space } from '../theme'
import { PageScrollView, Screen, LargeTitle, useScrolledUnderBar } from '../components/Screen'
import { SettingsHeader } from '../components/SettingsChrome'
import { Segmented } from '../components/ui'
import { ConnectorSettings } from '../components/ConnectorSettings'
import { McpServers } from '../components/McpServers'
import { ManagedSkills } from '../components/ManagedSkills'
import { AgentSetupSettings } from '../components/AgentSetupSettings'

type Part = 'connectors' | 'mcp' | 'skills'
const PARTS: readonly Part[] = ['connectors', 'mcp', 'skills']

/**
 * Customize, from More: what agents on the chosen host can use beyond the prompt, as the desktop's Customize rail
 * section. Connectors (services built into Ramu), MCP servers and Skills, each added, signed in to, turned on and off
 * and removed here. `?section=` opens one part, so older Settings links to Connectors or Skills land on it.
 */
export default function CustomizeScreen() {
  const say = useSay()
  const edge = useScrolledUnderBar()
  const { selected, mayUse } = useStore()
  const { section } = useLocalSearchParams<{ section?: string }>()
  const [part, setPart] = useState<Part>(() => (PARTS.includes(section as Part) ? (section as Part) : 'connectors'))
  // Without the host's Change settings permission the skills read only, with a request instead of saves it would refuse.
  const locked = !mayUse(selected, 'settings')
  return (
    <Screen>
      <SettingsHeader host large scrollEdge collapsed={edge.scrolled} title={say('Customize')} />
      <PageScrollView
        fullWidth
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: space.xl * 2 }}
        keyboardShouldPersistTaps="handled"
        onScroll={edge.onScroll}
        scrollEventThrottle={16}
      >
        <LargeTitle>{say('Customize')}</LargeTitle>
        <View style={{ paddingHorizontal: space.l, paddingTop: space.s }}>
          <Segmented
            value={part}
            onChange={setPart}
            options={[
              { key: 'connectors', label: say('Connectors') },
              { key: 'mcp', label: say('MCP servers') },
              { key: 'skills', label: say('Skills') },
            ]}
          />
        </View>
        {part === 'connectors' ? <ConnectorSettings key={`ConnectorSettings:${selected}`} hostId={selected} /> : null}
        {part === 'mcp' ? (
          <>
            <McpServers key={`McpServers:${selected}`} hostId={selected} />
            <AgentSetupSettings key={`AgentSetup:mcp:${selected}`} hostId={selected} kind="mcp" />
          </>
        ) : null}
        {part === 'skills' ? (
          <>
            <ManagedSkills key={`ManagedSkills:${selected}`} hostId={selected} locked={locked} />
            <AgentSetupSettings key={`AgentSetup:skills:${selected}`} hostId={selected} kind="skills" />
          </>
        ) : null}
      </PageScrollView>
    </Screen>
  )
}
