import { useState } from 'react'
import { Alert, View } from 'react-native'
import { displayName } from '@ramu/shared/browseCatalog'
import {
  claudeCodeAvailability,
  claudeCodeProviderNote,
  type ClaudeCodeBatchResult,
  type ClaudeCodeInstalledPlugin,
} from '@ramu/shared/claudeCodePlugins'
import { pluginLabel, shownOrigin, versionText } from '@ramu/shared/pluginOrigin'
import { canInstallFor, pluginUseEqual, pluginUseOf, type PluginUse } from '@ramu/shared/pluginUse'
import { shareAsk, type ReviewAsk } from '@ramu/shared/pluginReviews'
import { AGENT_PROVIDERS, providerName } from '@ramu/shared/providers/providers'
import type { InstalledPlugin } from '@ramu/shared/plugins'
import type { Project } from '@ramu/shared/types'
import { useSay } from '../i18n'
import { useAccountLabel } from '../runtime/accountNames'
import { messageOf } from '../runtime/customize'
import { useStore } from '../runtime/store'
import { font, space } from '../theme'
import { ClaudeBatchStatus } from './ClaudeBatchStatus'
import { ExtensionIcon } from './ExtensionIcon'
import { PluginUsePicker } from './PluginUsePicker'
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

function initialUseFor(
  plugin: ClaudeCodeInstalledPlugin,
  allClaudeAccounts: readonly string[],
  mirrorPlugin: InstalledPlugin | null,
): PluginUse {
  const installedClaude = plugin.accounts ?? (allClaudeAccounts.length ? [allClaudeAccounts[0]!] : [])
  const claudeOn = installedClaude.length > 0
  const otherProviders = mirrorPlugin
    ? pluginUseOf(mirrorPlugin).providers.filter((provider) => provider !== 'claude-code')
    : (plugin.mirror?.providers ?? []).filter((provider) => provider !== 'claude-code')
  const providers = AGENT_PROVIDERS.filter((provider) =>
    provider === 'claude-code' ? claudeOn : otherProviders.includes(provider),
  )
  const mirrorUse = mirrorPlugin ? pluginUseOf(mirrorPlugin) : null
  const logins = { ...(mirrorUse?.logins ?? {}) }
  if (claudeOn && allClaudeAccounts.length > 1 && installedClaude.length < allClaudeAccounts.length) {
    logins['claude-code'] = [...installedClaude]
  } else {
    delete logins['claude-code']
  }
  return {
    providers,
    ...(Object.keys(logins).length ? { logins } : {}),
    projects: mirrorUse?.projects ?? { all: true },
  }
}

/** A plugin Claude Code has, on the phone: edit who gets it, switch it on/off, update, or remove everywhere. */
export function ClaudeCodeDetailBody({
  hostId,
  plugin,
  mirrorPlugin = null,
  allClaudeAccounts = [],
  multiLogin = false,
  projects = [],
  canAdminister,
  onReview,
  onRemove,
  onChanged,
}: {
  hostId: string
  plugin: ClaudeCodeInstalledPlugin
  mirrorPlugin?: InstalledPlugin | null
  allClaudeAccounts?: readonly string[]
  multiLogin?: boolean
  projects?: readonly Project[]
  canAdminister: boolean
  onReview: (ask: ReviewAsk) => void
  /** The confirmation that names what removing it takes out; absent where it cannot be removed. */
  onRemove: (() => void) | undefined
  onChanged: () => void
}) {
  const say = useSay()
  const store = useStore()
  const label = useAccountLabel(hostId, 'picker')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [batchResult, setBatchResult] = useState<ClaudeCodeBatchResult | null>(null)
  const [batchKind, setBatchKind] = useState<'use' | 'remove'>('use')
  const { mirror } = plugin
  const savedUse = initialUseFor(plugin, allClaudeAccounts, mirrorPlugin)
  const [draftUse, setDraftUse] = useState<PluginUse>(savedUse)
  const useDirty = !pluginUseEqual(draftUse, savedUse)
  const useAllowed = canInstallFor(draftUse)

  const loginLabel = (accountId: string) =>
    label('claude-code', accountId) ?? (accountId === 'default' ? say('Default login') : accountId)

  const installedSet = new Set(plugin.accounts ?? allClaudeAccounts.slice(0, 1))
  const addsClaudeLogin =
    draftUse.providers.includes('claude-code') &&
    allClaudeAccounts.some(
      (id) =>
        !installedSet.has(id) &&
        (draftUse.logins?.['claude-code'] === undefined || draftUse.logins['claude-code'].includes(id)),
    )

  /** Resolves with whether the host did it. */
  const act = (run: () => Promise<unknown>, then: () => void): Promise<boolean> => {
    setBusy(true)
    setError('')
    return run().then(
      () => {
        setBusy(false)
        then()
        return true
      },
      (reason: unknown) => {
        setBusy(false)
        setError(messageOf(reason))
        return false
      },
    )
  }

  const runSetUse = (retryAccounts?: string[], confirmed = false) => {
    if (addsClaudeLogin && !confirmed && !retryAccounts) {
      Alert.alert(
        say('Install a community plugin?'),
        say(
          'Nobody has reviewed {name}. It comes from a Claude Code marketplace and Ramu has not checked what it does. Install it only if you trust {author}.',
          { name: displayName(plugin.name), author: plugin.marketplace },
        ),
        [
          { text: say('Cancel'), style: 'cancel' },
          { text: say('Install anyway'), style: 'destructive', onPress: () => runSetUse(undefined, true) },
        ],
      )
      return
    }
    setBusy(true)
    setError('')
    void store
      .invoke(hostId, 'claudePlugins.setUse', {
        id: plugin.id,
        use: draftUse,
        community: addsClaudeLogin ? true : undefined,
        ...(retryAccounts ? { claudeAccounts: retryAccounts } : {}),
      })
      .then(
        (result) => {
          setBusy(false)
          const merged =
            retryAccounts && batchResult
              ? {
                  ...result,
                  results: [
                    ...batchResult.results.filter((entry) => !retryAccounts.includes(entry.accountId)),
                    ...result.results,
                  ],
                }
              : result
          setBatchKind('use')
          setBatchResult(merged)
          onChanged()
        },
        (reason: unknown) => {
          setBusy(false)
          setError(messageOf(reason))
        },
      )
  }

  const runRemove = (retryAccounts?: string[]) => {
    setBusy(true)
    setError('')
    void store
      .invoke(hostId, 'claudePlugins.uninstall', {
        id: plugin.id,
        ...(retryAccounts ? { accounts: retryAccounts } : {}),
      })
      .then(
        (result) => {
          setBusy(false)
          const merged =
            retryAccounts && batchResult
              ? {
                  ...result,
                  results: [
                    ...batchResult.results.filter((entry) => !retryAccounts.includes(entry.accountId)),
                    ...result.results,
                  ],
                }
              : result
          setBatchKind('remove')
          setBatchResult(merged)
          onChanged()
        },
        (reason: unknown) => {
          setBusy(false)
          setError(messageOf(reason))
        },
      )
  }

  const remove = () =>
    Alert.alert(
      multiLogin
        ? say('Remove {name}?', { name: displayName(plugin.name) })
        : say('Stop using {name} on other providers?', { name: displayName(plugin.name) }),
      multiLogin
        ? say(
            'Removes this plugin everywhere it was installed: every Claude login that has it and every other provider it was added to.',
          )
        : say(
            'Its skills and MCP servers are taken out of the other providers. Claude Code keeps the plugin as it is.',
          ),
      [
        { text: say('Cancel'), style: 'cancel' },
        {
          text: multiLogin ? say('Remove') : say('Stop using'),
          style: 'destructive',
          onPress: () =>
            multiLogin
              ? runRemove()
              : mirror
                ? act(() => store.invoke(hostId, 'plugins.uninstall', mirror.id), onChanged)
                : undefined,
        },
      ],
    )

  const availability = claudeCodeAvailability(plugin)
  const counts = {
    skills: plugin.parts.skills.length + plugin.parts.commands.length + plugin.parts.agents.length,
    mcp: plugin.parts.mcp.length,
  }
  const canEditUse = multiLogin && !plugin.unshareable
  const frozen = !canAdminister || busy
  const origin = shownOrigin(plugin.origin, plugin.id)
  const trustLabel = pluginLabel('community', origin)
  return (
    <View style={{ paddingBottom: space.l, gap: space.s }}>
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
          {say(trustLabel.help, trustLabel.values)}
        </T>
      </View>
      {batchResult ? (
        <ClaudeBatchStatus
          result={batchResult}
          labelFor={loginLabel}
          busy={busy}
          onRetry={(failedAccounts) => (batchKind === 'remove' ? runRemove(failedAccounts) : runSetUse(failedAccounts))}
        />
      ) : null}
      {error ? (
        <ActionError size={font.caption} style={{ paddingHorizontal: space.l }}>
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
      {canEditUse ? (
        <>
          <PluginUsePicker
            hostId={hostId}
            value={draftUse}
            onChange={setDraftUse}
            projects={projects}
            disabled={frozen}
            providerNote={(provider) => claudeCodeProviderNote(counts, plugin.parts.claudeOnly, provider, say)}
            claudeNote={say(
              'Repositories apply to other providers. Claude Code loads its own copy on the chosen Claude logins.',
            )}
          />
          {canAdminister && useDirty ? (
            <View style={{ paddingHorizontal: space.l, gap: space.s }}>
              {!useAllowed.ok ? (
                <T size={font.caption} tone="text2">
                  {say(useAllowed.reason)}
                </T>
              ) : null}
              <Button
                size="lg"
                title={say('Save')}
                busy={busy}
                disabled={!useAllowed.ok || busy}
                onPress={() => runSetUse()}
              />
            </View>
          ) : null}
        </>
      ) : (
        <SheetGroup title={say('Where it works')}>
          {AGENT_PROVIDERS.map((provider) => (
            <Row key={provider} style={{ paddingVertical: space.s }}>
              <RowLabel
                title={providerName(provider)}
                help={
                  provider === 'claude-code'
                    ? plugin.enabled === false
                      ? say('Off')
                      : claudeCodeProviderNote(counts, plugin.parts.claudeOnly, provider, say)
                    : !mirror
                      ? say('Not added')
                      : !mirror.enabled
                        ? say('Off')
                        : claudeCodeProviderNote(availability.counts, plugin.parts.claudeOnly, provider, say)
                }
              />
            </Row>
          ))}
        </SheetGroup>
      )}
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
        <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l }}>
          {plugin.unshareable === 'name'
            ? say('Its name is not one Ramu can use, so only Claude Code has it.')
            : say('It has no skills, commands, agents or MCP servers other providers could use.')}
        </T>
      ) : canAdminister && (mirror?.stale || (!multiLogin && !mirror)) ? (
        <View style={{ paddingHorizontal: space.l, gap: space.s }}>
          <T size={font.caption} tone="text2">
            {mirror
              ? say('Claude Code updated this plugin. Review the new version for other providers.')
              : say('Add it to give Codex, OpenCode, Grok Build and Antigravity its skills and MCP servers.')}
          </T>
          <Button
            size="lg"
            title={mirror ? say('Review update') : say('Use on other providers')}
            disabled={busy}
            onPress={() => onReview(shareAsk(plugin))}
          />
        </View>
      ) : null}
      {canAdminister && (multiLogin || mirror || onRemove) ? (
        <SheetGroup>
          {multiLogin ? (
            <SheetOption title={say('Remove')} danger disabled={busy} onPress={remove} />
          ) : (
            <>
              {mirror ? (
                <SheetOption title={say('Stop using on other providers')} danger disabled={busy} onPress={stop} />
              ) : null}
              {onRemove ? <SheetOption title={say('Remove')} danger disabled={busy} onPress={onRemove} /> : null}
            </>
          )}
        </SheetGroup>
      ) : null}
    </View>
  )
}
