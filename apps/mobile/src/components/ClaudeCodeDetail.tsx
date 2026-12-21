import { useState } from 'react'
import { Alert, View } from 'react-native'
import { displayName } from '@ramu/shared/browseCatalog'
import { claudeCodeAvailability, type ClaudeCodeInstalledPlugin } from '@ramu/shared/claudeCodePlugins'
import { pluginLabel, shownOrigin, versionText } from '@ramu/shared/pluginOrigin'
import { shareAsk, type ReviewAsk } from '@ramu/shared/pluginReviews'
import { AGENT_PROVIDERS, providerName } from '@ramu/shared/providers/providers'
import { useSay } from '../i18n'
import { messageOf } from '../runtime/customize'
import { useStore } from '../runtime/store'
import { font, space } from '../theme'
import { ExtensionIcon } from './ExtensionIcon'
import { ActionError } from './Screen'
import { RowLabel } from './SettingRows'
import { SheetGroup, SheetOption } from './SheetOptions'
import { TrustPill } from './TrustPill'
import { Button, Row, T, Toggle } from './ui'

const PART_ROWS = [
  { key: 'skills', label: 'Skills', as: 'Skills' },
  { key: 'commands', label: 'Commands', as: 'Skills named like the command' },
  { key: 'agents', label: 'Agents', as: 'Helper skills' },
  { key: 'mcp', label: 'MCP servers', as: 'MCP servers' },
] as const

/**
 * A plugin Claude Code has, on the phone: where it works provider by provider and what each part becomes on the
 * others. One switch turns it off or on everywhere; adding it for other providers opens the permission screen first.
 */
export function ClaudeCodeDetailBody({
  hostId,
  plugin,
  canAdminister,
  onReview,
  onRemove,
  onChanged,
}: {
  hostId: string
  plugin: ClaudeCodeInstalledPlugin
  canAdminister: boolean
  onReview: (ask: ReviewAsk) => void
  /** The confirmation that names what removing it takes out; absent where it cannot be removed. */
  onRemove: (() => void) | undefined
  onChanged: () => void
}) {
  const say = useSay()
  const store = useStore()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { mirror } = plugin
  const act = (run: () => Promise<unknown>, then: () => void) => {
    setBusy(true)
    setError('')
    void run().then(
      () => {
        setBusy(false)
        then()
      },
      (reason: unknown) => {
        setBusy(false)
        setError(messageOf(reason))
      },
    )
  }
  const availability = claudeCodeAvailability(plugin)
  const own = plugin.parts.skills.length + plugin.parts.commands.length + plugin.parts.agents.length
  const status = (provider: (typeof AGENT_PROVIDERS)[number]) => {
    if (provider === 'claude-code') {
      const text = [
        own ? say('Skills {count}', { count: own }) : '',
        plugin.parts.mcp.length ? say('MCP {count}', { count: plugin.parts.mcp.length }) : '',
        ...plugin.parts.claudeOnly.map((part) => say(part)),
      ].filter(Boolean)
      return plugin.enabled === false ? say('Off') : text.join(' · ') || say('On')
    }
    if (!mirror) return say('Not added')
    if (!mirror.enabled) return say('Off')
    return (
      [
        availability.counts.skills ? say('Skills {count}', { count: availability.counts.skills }) : '',
        availability.counts.mcp ? say('MCP {count}', { count: availability.counts.mcp }) : '',
      ]
        .filter(Boolean)
        .join(' · ') || say('On')
    )
  }
  const stop = () =>
    Alert.alert(
      say('Stop using {name} on other providers?', { name: displayName(plugin.name) }),
      say('Its skills and MCP servers are taken out of the other providers. Claude Code keeps the plugin as it is.'),
      [
        { text: say('Cancel'), style: 'cancel' },
        {
          text: say('Stop using'),
          style: 'destructive',
          onPress: () => act(() => store.invoke(hostId, 'plugins.uninstall', mirror!.id), onChanged),
        },
      ],
    )
  const frozen = !canAdminister || busy
  const origin = shownOrigin(plugin.origin, plugin.id)
  const label = pluginLabel('community', origin)
  return (
    <View style={{ paddingBottom: space.l }}>
      <View style={{ paddingHorizontal: space.l, gap: space.s }}>
        <View style={{ flexDirection: 'row', gap: space.m }}>
          <ExtensionIcon name={plugin.name} size={44} />
          <View style={{ flex: 1, gap: 4, alignItems: 'flex-start' }}>
            <TrustPill trust="community" origin={origin} />
            <T size={font.caption} tone="text2">
              {versionText(say, plugin.version, plugin.commit)}
            </T>
          </View>
        </View>
        {plugin.description ? <T>{plugin.description}</T> : null}
        <T size={font.caption} tone="text2">
          {say(label.help, label.values)}
        </T>
      </View>
      {error ? (
        <ActionError size={font.caption} style={{ paddingHorizontal: space.l, paddingTop: space.s }}>
          {error}
        </ActionError>
      ) : null}
      <SheetGroup>
        <SheetOption
          title={say('On')}
          help={
            mirror
              ? say('Turns it off or on in Claude Code and every provider you added it to.')
              : say('Turns it off or on in Claude Code.')
          }
          trailing={
            <Toggle
              accessibilityLabel={say('Use {name}', { name: displayName(plugin.name) })}
              value={plugin.enabled !== false && (!mirror || mirror.enabled)}
              disabled={frozen}
              onValueChange={(on) =>
                act(() => store.invoke(hostId, 'claudePlugins.setEnabled', plugin.id, on), onChanged)
              }
            />
          }
        />
      </SheetGroup>
      <SheetGroup title={say('Where it works')}>
        {AGENT_PROVIDERS.map((provider) => (
          <Row key={provider} style={{ paddingVertical: space.s }}>
            <RowLabel title={providerName(provider)} help={status(provider)} />
          </Row>
        ))}
      </SheetGroup>
      <SheetGroup title={say('What it brings')}>
        {PART_ROWS.filter((row) => plugin.parts[row.key].length > 0).map((row) => (
          <Row key={row.key} style={{ paddingVertical: space.s }}>
            <RowLabel
              title={plugin.parts[row.key].join(', ')}
              help={`${say(row.label)} · ${say('On other providers: {0}', { 0: say(row.as) })}`}
            />
          </Row>
        ))}
        {plugin.parts.claudeOnly.map((part) => (
          <Row key={part} style={{ paddingVertical: space.s }}>
            <RowLabel title={say(part)} help={say('Claude Code only')} />
          </Row>
        ))}
      </SheetGroup>
      {plugin.unshareable ? (
        <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l, paddingTop: space.s }}>
          {plugin.unshareable === 'name'
            ? say('Its name is not one Ramu can use, so only Claude Code has it.')
            : say('It has no skills, commands, agents or MCP servers other providers could use.')}
        </T>
      ) : canAdminister ? (
        <View style={{ paddingHorizontal: space.l, paddingTop: space.m, gap: space.s }}>
          <T size={font.caption} tone="text2">
            {mirror
              ? mirror.stale
                ? say('Claude Code updated this plugin. Review the new version for other providers.')
                : say('Claude Code and other providers use the same files.')
              : say('Add it to give Codex, OpenCode, Cursor and Antigravity its skills and MCP servers.')}
          </T>
          {!mirror || mirror.stale ? (
            <Button
              size="lg"
              title={mirror ? say('Review update') : say('Use on other providers')}
              disabled={busy}
              onPress={() => onReview(shareAsk(plugin))}
            />
          ) : null}
        </View>
      ) : null}
      {canAdminister && (mirror || onRemove) ? (
        <SheetGroup>
          {mirror ? (
            <SheetOption title={say('Stop using on other providers')} danger disabled={busy} onPress={stop} />
          ) : null}
          {onRemove ? <SheetOption title={say('Remove')} danger disabled={busy} onPress={onRemove} /> : null}
        </SheetGroup>
      ) : null}
    </View>
  )
}
