import { administerRefusal } from '@ramu/shared/devicePermissions'
import { useEffect, useRef, useState } from 'react'
import { Alert, View } from 'react-native'
import {
  MAX_ENVIRONMENT_VARIABLES,
  type EnvironmentScope,
  type EnvironmentVariable,
  type ProviderEnvironmentStatus,
  type ProviderEnvironmentValues,
  mergeEnvironment,
} from '@ramu/shared/providers/environment'
import { providerEnabled, providerName } from '@ramu/shared/providers/providers'
import { CLAUDE_CREDENTIAL_PROBLEM, claudeCredential } from '@ramu/shared/providers/claudeCredentials'
import { ChevronRight, Eye, EyeOff, Plus } from '../icons'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import {
  environmentScopes,
  maskedValue,
  putVariable,
  removeVariable,
  variableProblem,
} from '../runtime/environmentVariables'
import { control, font, space, useTheme } from '../theme'
import { ChoiceRow, Hint } from './SettingRows'
import { SettingHighlight } from './SettingHighlight'
import { RowLabel } from './SettingRowContent'
import { Button, Card, Divider, IconButton, Row, SectionLabel, Sheet, T, TextField } from './ui'
import { useHostChanges } from '../runtime/useHostChanges'

/** The variable a sheet edits: `at` null adds one. */
type Editing = { at: number | null; key: string; value: string }

/**
 * Permissions → Environment variables on the selected host, as the desktop edits them: one row per variable
 * in the chosen scope, values hidden until Show values, each opening its own sheet. A change saves at once, shows
 * before the host answers, and goes back with an error if the host refuses it. Only a device allowed to change this
 * host's settings sees values; others see the names.
 */
export function EnvironmentSettings({ hostId, locked }: { hostId: string; locked: boolean }) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const online = store.isOnline(hostId)
  const [status, setStatus] = useState<ProviderEnvironmentStatus | null>(null)
  const [values, setValues] = useState<ProviderEnvironmentValues>({})
  const [scope, setScope] = useState<EnvironmentScope>('global')
  const [reveal, setReveal] = useState(false)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [revealOne, setRevealOne] = useState(false)
  const [loadError, setLoadError] = useState('')
  // What the host last confirmed, which a refused save goes back to; saves run one after another against it.
  const confirmed = useRef<ProviderEnvironmentValues>({})
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const live = useRef(hostId)
  live.current = hostId

  const load = async (retry = false) => {
    const asked = hostId
    try {
      const next = await store.invoke(hostId, 'providers.environment', retry)
      if (live.current !== asked) return
      setStatus(next)
      confirmed.current = next.values ?? {}
      setValues(next.values ?? {})
      setLoadError('')
    } catch (error) {
      if (live.current === asked) setLoadError(error instanceof Error ? error.message : String(error))
    }
  }
  const loadRef = useRef(load)
  loadRef.current = load
  useEffect(() => {
    setStatus(null)
    setValues({})
    confirmed.current = {}
    if (online) void loadRef.current()
  }, [hostId, online])

  // Edited on the desktop while the phone was away.
  useHostChanges(hostId, [], () => void loadRef.current())

  const save = (next: ProviderEnvironmentValues) => {
    const asked = hostId
    const base = values
    setValues(next)
    queue.current = queue.current.then(async () => {
      try {
        // The host takes the whole set, so what another device saved since this page read it is kept.
        const fresh = await store.invoke(asked, 'providers.environment', false)
        const merged = mergeEnvironment(next, base, fresh.values ?? base)
        const saved = await store.invoke(asked, 'providers.setEnvironment', merged)
        if (live.current !== asked) return
        confirmed.current = saved.values ?? merged
        setValues((shown) => (shown === next ? confirmed.current : shown))
        setStatus(saved)
      } catch (error) {
        if (live.current !== asked) return
        setValues(confirmed.current)
        showError(`${say('Could not save')}: ${say(error instanceof Error ? error.message : String(error))}`, {
          again: true,
        })
      }
    })
  }

  if (!online) return null
  const preferences = store.appPreferences[hostId]
  const editable = !locked && !!status?.canAdminister && status.state !== 'unavailable'
  const scopes = environmentScopes(values, (provider) => providerEnabled(preferences?.providerBinaries, provider))
  const scopeName = (item: EnvironmentScope) => (item === 'global' ? say('All providers') : providerName(item))
  // Without values (a device that may not administer the host), the names alone are listed.
  const rows: EnvironmentVariable[] = status?.values
    ? (values[scope] ?? [])
    : (status?.keys[scope] ?? []).map((key) => ({ key, value: '' }))
  const problem = editing
    ? variableProblem(values, scope, editing.at, { key: editing.key, value: editing.value })
    : null
  const close = () => {
    setEditing(null)
    setRevealOne(false)
  }
  const commit = () => {
    if (!editing || problem) return
    save(putVariable(values, scope, editing.at, { key: editing.key, value: editing.value }))
    close()
  }
  const remove = (at: number, key: string) =>
    Alert.alert(say('Remove {0}?', { 0: key }), say('Agents Ramu starts on this host no longer get it.'), [
      { text: say('Cancel'), style: 'cancel' },
      {
        text: say('Remove'),
        style: 'destructive',
        onPress: () => {
          close()
          save(removeVariable(values, scope, at))
        },
      },
    ])

  return (
    <>
      <SectionLabel
        right={
          editable && rows.length ? (
            <Button
              kind="ghost"
              size="sm"
              icon={reveal ? EyeOff : Eye}
              title={reveal ? say('Hide values') : say('Show values')}
              onPress={() => setReveal(!reveal)}
            />
          ) : undefined
        }
      >
        {say('Environment variables')}
      </SectionLabel>
      {status && !status.canAdminister ? (
        <Hint>
          {say(administerRefusal(status.administerBlock))} {say('Only the names are shown here.')}
        </Hint>
      ) : null}
      <Card style={{ marginHorizontal: space.l }}>
        <ChoiceRow
          title={say('Applies to')}
          help={
            scope === 'global'
              ? say('Used by every provider. A provider’s own variable with the same name wins.')
              : say('Used only by {0}, for every account. Wins over a variable with the same name in All providers.', {
                  0: providerName(scope),
                })
          }
          value={scope}
          options={scopes.map((item) => ({ value: item, label: scopeName(item) }))}
          onChange={(next) => setScope(next as EnvironmentScope)}
        />
        {rows.map((row, index) => (
          <View key={`${index}:${row.key}`}>
            <Divider inset={space.l} />
            <SettingHighlight title={row.key}>
              <Row
                accessibilityLabel={
                  status?.values ? `${row.key}, ${reveal ? row.value || say('Empty') : say('Value hidden')}` : row.key
                }
                disabled={!editable}
                style={{ paddingVertical: space.m }}
                onPress={editable ? () => setEditing({ at: index, key: row.key, value: row.value }) : undefined}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <T mono size={font.control} weight="500" numberOfLines={1}>
                    {row.key}
                  </T>
                  {status?.values ? (
                    <T mono size={font.caption} tone={row.value ? 'text2' : 'text3'} numberOfLines={1}>
                      {reveal ? row.value || say('Empty') : maskedValue(row.value) || say('Empty')}
                    </T>
                  ) : null}
                  {claudeCredential(row.key, row.value) ? (
                    <T size={font.caption} tone="bad">
                      {say(CLAUDE_CREDENTIAL_PROBLEM)}
                    </T>
                  ) : null}
                </View>
                {editable ? <ChevronRight size={16} color={c.text2} /> : null}
              </Row>
            </SettingHighlight>
          </View>
        ))}
        {editable ? (
          <>
            <Divider inset={space.l} />
            <Row
              accessibilityLabel={say('Add variable')}
              disabled={rows.length >= MAX_ENVIRONMENT_VARIABLES}
              style={{
                paddingVertical: space.m,
                opacity: rows.length >= MAX_ENVIRONMENT_VARIABLES ? control.disabledOpacity : 1,
              }}
              onPress={() => setEditing({ at: null, key: '', value: '' })}
            >
              <Plus size={17} color={c.primary} />
              <T tone="accent" style={{ flex: 1 }}>
                {say('Add variable')}
              </T>
            </Row>
          </>
        ) : null}
        {!rows.length && !editable ? (
          <>
            <Divider inset={space.l} />
            <Row>
              <RowLabel title={say('No variables')} />
            </Row>
          </>
        ) : null}
      </Card>
      <Hint>
        {say(
          'Added to agent processes Ramu starts on this host, overriding your shell environment. Values are kept in the host’s credential store. New threads get changes, and running threads keep theirs.',
        )}
      </Hint>
      {status?.state === 'unavailable' || loadError ? (
        <View style={{ paddingHorizontal: space.l + 4, paddingTop: space.s, gap: space.s, alignItems: 'flex-start' }}>
          <T size={font.caption} tone="bad" accessibilityRole="alert">
            {loadError ||
              say('Saved variables could not be read. Unlock the credential store on this host, then try again.')}
          </T>
          <Button
            kind="secondary"
            size="sm"
            title={say('Try again')}
            disabled={locked}
            onPress={() => void load(true)}
          />
        </View>
      ) : null}
      <Sheet
        open={!!editing}
        onClose={close}
        title={editing?.at === null ? say('Add variable') : (editing?.key ?? say('Environment variables'))}
      >
        {editing ? (
          <View style={{ paddingHorizontal: space.l, gap: space.m }}>
            <TextField
              label={say('Name')}
              value={editing.key}
              onChangeText={(key) => setEditing({ ...editing, key: key.trim() })}
              placeholder="ANTHROPIC_BASE_URL"
              autoCapitalize="characters"
              autoCorrect={false}
              spellCheck={false}
              maxLength={128}
              autoFocus={editing.at === null}
              error={editing.key && problem ? say(problem, { 0: MAX_ENVIRONMENT_VARIABLES }) : null}
            />
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.s }}>
              <View style={{ flex: 1 }}>
                <TextField
                  label={say('Value')}
                  value={editing.value}
                  onChangeText={(value) => setEditing({ ...editing, value })}
                  placeholder={say('value')}
                  secureTextEntry={!revealOne}
                  autoCapitalize="none"
                  autoCorrect={false}
                  spellCheck={false}
                  maxLength={32 * 1024}
                  accessibilityLabel={say('Value of {0}', { 0: editing.key || say('new variable') })}
                />
              </View>
              <IconButton
                icon={revealOne ? EyeOff : Eye}
                label={revealOne ? say('Hide value') : say('Show value')}
                onPress={() => setRevealOne(!revealOne)}
              />
            </View>
            <View style={{ flexDirection: 'row', gap: space.m, alignItems: 'center' }}>
              {editing.at !== null ? (
                <Button
                  kind="destructive"
                  title={say('Remove')}
                  onPress={() => remove(editing.at!, rows[editing.at!]?.key ?? editing.key)}
                />
              ) : null}
              <View style={{ flex: 1 }} />
              <Button title={say('Cancel')} kind="secondary" onPress={close} />
              <Button title={say('Save')} disabled={!!problem} onPress={commit} />
            </View>
          </View>
        ) : null}
      </Sheet>
    </>
  )
}
