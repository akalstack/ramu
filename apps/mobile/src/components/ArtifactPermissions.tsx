import { useEffect, useState } from 'react'
import { View } from 'react-native'
import {
  declaredCapabilities,
  type ArtifactAccount,
  type ArtifactInfo,
  type RamuDataSource,
} from '@ramu/shared/artifacts'
import { grantsFromChoices, savedGrantChoices } from '@ramu/shared/artifactGrants'
import { useLatestStore, useStore } from '../runtime/store'
import { useSay } from '../i18n'
import { showError, showToast } from '../runtime/toast'
import { font, space } from '../theme'
import { grantText } from './artifactGrantText'
import { Button, SectionLabel, Segmented, T, TextField, Toggle } from './ui'

const SOURCES: Record<RamuDataSource, string> = {
  activity: 'Token use by day and provider',
  threads: 'Thread titles and states',
  pullRequests: 'Pull requests on threads',
}

/** What the artifact may use, changed and saved as the desktop's Artifact settings does it. */
export function ArtifactPermissions({
  computerId,
  page,
  writable,
  onChanged,
}: {
  computerId: string
  page: ArtifactInfo
  writable: boolean
  onChanged: () => void
}) {
  const store = useStore()
  const latest = useLatestStore()
  const say = useSay()
  const [chosen, setChosen] = useState(() => savedGrantChoices(page))
  const [model, setModel] = useState<'fast' | 'smart'>((page.grants.ai && page.grants.ai.model) || 'fast')
  const [daily, setDaily] = useState(String((page.grants.ai && page.grants.ai.daily) || 200))
  // Null until the host said which accounts it has.
  const [accounts, setAccounts] = useState<ArtifactAccount[] | null>(null)
  const [busy, setBusy] = useState(false)
  const wanted = !!(page.capabilities.mail || page.capabilities.calendar)
  const online = store.isOnline(computerId)
  useEffect(() => {
    if (!wanted || !online) return
    void latest()
      .invoke(computerId, 'artifacts.accounts')
      .then(setAccounts)
      .catch(() => {})
  }, [wanted, online, computerId, latest])
  const choice = (key: string, label: string, inner = false, fallback = false) => (
    <View
      key={key}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingLeft: inner ? space.l : 0 }}
    >
      <T size={inner ? font.caption : font.control} style={{ flex: 1 }}>
        {label}
      </T>
      <Toggle
        accessibilityLabel={label}
        disabled={!writable || busy}
        value={chosen[key] ?? fallback}
        onValueChange={(value) => setChosen((now) => ({ ...now, [key]: value }))}
      />
    </View>
  )
  // The list of accounts has to be read before saving, or saving would take back every one of them.
  const unread = wanted && !accounts && !!(chosen.mail || chosen.calendar)
  const save = () => {
    setBusy(true)
    const limit = Math.max(1, Math.min(500, Number(daily) || 1))
    void latest()
      .invoke(
        computerId,
        'artifacts.grant',
        page.id,
        grantsFromChoices(chosen, model, limit, page, accounts ?? [], false),
      )
      .then(() => {
        setDaily(String(limit))
        showToast(say('Saved'), undefined, { success: true })
        onChanged()
      })
      .catch((error: unknown) => showError(error instanceof Error ? error.message : String(error)))
      .finally(() => setBusy(false))
  }
  return (
    <>
      <SectionLabel>{say('Allowed')}</SectionLabel>
      <View style={{ paddingHorizontal: space.l, gap: space.m }}>
        {declaredCapabilities(page.capabilities).map((name) => (
          <View key={name} style={{ gap: space.s }}>
            {choice(name, grantText(say, name, page))}
            {name === 'ai' && chosen.ai ? (
              <>
                <Segmented
                  small
                  value={model}
                  onChange={setModel}
                  options={[
                    { key: 'fast', label: say('Fast') },
                    { key: 'smart', label: say('Smart') },
                  ]}
                />
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
                  <T size={font.caption} style={{ flex: 1 }}>
                    {say('Requests a day')}
                  </T>
                  <TextField
                    accessibilityLabel={say('Requests a day')}
                    disabled={!writable}
                    keyboardType="number-pad"
                    maxLength={3}
                    value={daily}
                    onChangeText={setDaily}
                    style={{ width: 96 }}
                  />
                </View>
                {page.capabilities.ai?.web ? choice('ai:web', say('Let its runs search the web'), true) : null}
                {(page.capabilities.ai?.mcp ?? []).map((server) => (
                  <View key={server} style={{ gap: space.s }}>
                    {choice(
                      `ai:mcp:${server}`,
                      say('Let its runs use {server}; each call asks you first').replace('{server}', server),
                      true,
                    )}
                    {chosen[`ai:mcp:${server}`]
                      ? choice(
                          `ai:mcpReads:${server}`,
                          say('Run {server}’s read-only tools without asking, so routine runs keep going').replace(
                            '{server}',
                            server,
                          ),
                          true,
                        )
                      : null}
                  </View>
                ))}
              </>
            ) : null}
            {name === 'ramu' && chosen.ramu
              ? (page.capabilities.ramu?.sources ?? []).map((source) =>
                  choice(`ramu:${source}`, say(SOURCES[source]), true),
                )
              : null}
            {(name === 'mail' || name === 'calendar') && chosen[name] && accounts ? (
              accounts.some((account) => account[name]) ? (
                accounts
                  .filter((account) => account[name])
                  .map((account) =>
                    choice(
                      `${name}:${account.id}`,
                      account.label === account.service ? account.label : `${account.label} · ${account.service}`,
                      true,
                    ),
                  )
              ) : (
                <T size={font.caption} tone="text2">
                  {say('No Google or Microsoft account is signed in with this on. Add one in Customize → Connectors.')}
                </T>
              )
            ) : null}
          </View>
        ))}
        <Button
          kind="secondary"
          title={say('Save permissions')}
          disabled={!writable || busy || unread}
          onPress={save}
        />
      </View>
    </>
  )
}
