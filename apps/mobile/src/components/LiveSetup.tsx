import { useCallback, useEffect, useState } from 'react'
import { Alert, View } from 'react-native'
import type { LocalAppStatus, UptimeStatus } from '@ramu/shared/types/deploy'
import type { Repository } from '@ramu/shared/types'
import { Copy, Database, Globe, Laptop } from '../icons'
import { useSay } from '../i18n'
import { copyText } from '../runtime/feedback'
import { liveAddressProblem, localAppLine, localAppOn, migrationsText, uptimeHistory } from '../runtime/liveSetup'
import type { LiveSetting } from '../runtime/liveSetup'
import { optimistic } from '../runtime/optimistic'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { font, space } from '../theme'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Button, IconButton, T, TextField, tap } from './ui'

const time = (at: number) => new Date(at).toLocaleString()
const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** Each setting's mark in the Live card's menu. */
export const LIVE_SETTING_ICON = { address: Globe, local: Laptop, database: Database } as const

/** One of the Live card's settings, drawn inside its menu sheet one level down. */
export function LiveSettingPanel({
  host,
  projectId,
  setting,
}: {
  host: string
  projectId: string
  setting: LiveSetting
}) {
  if (setting === 'address') return <LiveAddressPanel host={host} projectId={projectId} />
  if (setting === 'local') return <LocalAppPanel host={host} projectId={projectId} />
  return <ProductionDatabasePanel host={host} projectId={projectId} />
}

/**
 * The live address people use the app at, which the host checks every five minutes while the watch is on, and how
 * those checks went: the last one, a failing run, the open incident and any span the host was asleep.
 */
export function LiveAddressPanel({ host, projectId }: { host: string; projectId: string }) {
  const say = useSay()
  const { invoke } = useStore()
  const [status, setStatus] = useState<UptimeStatus | null>(null)
  const [draft, setDraft] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let current = true
    invoke(host, 'deploy.uptime', projectId).then(
      (value) => current && setStatus(value),
      (error: unknown) => current && showError(message(error)),
    )
    return () => {
      current = false
    }
  }, [invoke, host, projectId])
  // The field shows the address watched (saved, or found on the Git host) until the person edits it.
  const shown = draft ?? status?.address ?? ''
  const next = shown.trim()
  const changed = !!status && next !== (status.address ?? '')
  const problem = liveAddressProblem(shown, say)
  const save = () => {
    if (!status || !changed || problem || busy) return
    const commit = () => {
      tap()
      setBusy(true)
      void optimistic<UptimeStatus>({
        set: setStatus,
        previous: status,
        next: { ...status, address: next || null, source: next ? 'saved' : null },
        call: () => invoke(host, 'deploy.setLiveAddress', projectId, next || null),
        fail: (reason) => showError(reason, { again: true }),
      })
        .then((held) => held && setDraft(null))
        .finally(() => setBusy(false))
    }
    if (next) return commit()
    // Forgetting stops the watch on an address people may rely on, so it asks first.
    Alert.alert(say('Forget the live address?'), say('Ramu stops checking it until you save an address again.'), [
      { text: say('Cancel'), style: 'cancel' },
      { text: say('Forget'), style: 'destructive', onPress: commit },
    ])
  }
  const history = status ? uptimeHistory(status, say, time) : []
  return (
    <View style={{ paddingHorizontal: space.l, paddingTop: space.m, gap: space.m }}>
      <TextField
        label={say('Live address')}
        help={
          status?.source === 'git-host' && !changed
            ? say('Found from the production deployment on your Git host. Type another address to use that instead.')
            : undefined
        }
        error={changed ? problem : null}
        value={shown}
        placeholder="https://"
        keyboardType="url"
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        maxLength={2000}
        returnKeyType="done"
        disabled={busy || !status}
        onChangeText={setDraft}
        onSubmitEditing={save}
      />
      <Button
        title={busy ? say('Saving…') : next || !status?.address ? say('Save') : say('Forget')}
        kind={next || !status?.address ? 'primary' : 'destructive'}
        size="lg"
        busy={busy}
        disabled={!changed || !!problem}
        onPress={save}
      />
      {status && !status.enabled ? (
        <T size={font.caption} tone="text2">
          {say('Not watched')}
        </T>
      ) : null}
      {history.length ? (
        <View accessibilityRole="summary" accessibilityLabel={say('Uptime')} style={{ gap: space.xs }}>
          <T size={font.caption} weight="600" tone="text2">
            {say('Uptime')}
          </T>
          {history.map((line) => (
            <T key={line.key} size={font.caption} tone={line.bad ? 'bad' : 'text2'}>
              {line.text}
            </T>
          ))}
        </View>
      ) : null}
    </View>
  )
}

/**
 * Run on this computer, for demos and home use: the host builds the app and gives it a public address of its own,
 * which reaches only the app. Its state is read again every few seconds while the sheet is open.
 */
function LocalAppPanel({ host, projectId }: { host: string; projectId: string }) {
  const say = useSay()
  const { invoke } = useStore()
  const [status, setStatus] = useState<LocalAppStatus | null>(null)
  const [repos, setRepos] = useState<Repository[]>([])
  const [repoId, setRepoId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const read = useCallback(
    () =>
      invoke(host, 'deploy.localStatus', projectId).then(
        (value) => setStatus(value),
        () => {},
      ),
    [invoke, host, projectId],
  )
  useEffect(() => {
    void read()
    // The address appears once the tunnel is up, a few seconds after the app starts.
    const timer = setInterval(() => void read(), 5_000)
    return () => clearInterval(timer)
  }, [read])
  useEffect(() => {
    let current = true
    invoke(host, 'repos.list', projectId).then(
      (list) => {
        if (!current) return
        setRepos(list)
        setRepoId((chosen) => chosen ?? list[0]?.id ?? null)
      },
      () => {},
    )
    return () => {
      current = false
    }
  }, [invoke, host, projectId])
  const on = localAppOn(status)
  const change = (next: LocalAppStatus, call: () => Promise<LocalAppStatus | void>) => {
    if (!status || busy) return
    setBusy(true)
    void optimistic<LocalAppStatus>({
      set: setStatus,
      previous: status,
      next,
      call,
      fail: (reason) => showError(reason, { again: true }),
    }).finally(() => setBusy(false))
  }
  const publish = (mode: 'container' | 'process') => {
    if (!status || !repoId) return
    change({ ...status, state: 'building', mode, url: null, error: null, since: Date.now() }, () =>
      invoke(host, 'deploy.localPublish', projectId, repoId, mode),
    )
  }
  // Publishing puts the app on the internet, so the phone says so before it does.
  const confirmPublish = () =>
    Alert.alert(
      say('Publish from this computer?'),
      say(
        'Anyone with its address can open the app. It goes offline while this computer sleeps or Ramu is not running.',
      ),
      [
        { text: say('Cancel'), style: 'cancel' },
        { text: say('Publish'), onPress: () => publish('container') },
      ],
    )
  const confirmWithoutDocker = () =>
    Alert.alert(
      say('Run without Docker'),
      say(
        'Without Docker, Ramu runs the app’s start script (a Node app) as a program on this computer. It has your own permissions: it can read your files and anything else you can. Run only code you trust.',
      ),
      [
        { text: say('Cancel'), style: 'cancel' },
        { text: say('Run without Docker'), style: 'destructive', onPress: () => publish('process') },
      ],
    )
  const confirmStop = () =>
    Alert.alert(say('Stop running on this computer?'), say('Its public address stops answering.'), [
      { text: say('Cancel'), style: 'cancel' },
      {
        text: say('Stop'),
        style: 'destructive',
        onPress: () =>
          status &&
          change({ ...status, state: 'off', url: null, error: null, since: null }, () =>
            invoke(host, 'deploy.localStop', projectId),
          ),
      },
    ])
  const line = status ? localAppLine(status, say) : null
  return (
    <View style={{ paddingTop: space.m, gap: space.m }}>
      <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l }}>
        {say(
          'For demos and home use. The app runs in a Docker container here and gets its own public address, which reaches only the app. It goes offline while this computer sleeps or Ramu is not running.',
        )}
      </T>
      {line ? (
        <View
          accessibilityRole="summary"
          style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, paddingHorizontal: space.l }}
        >
          <T tone={status?.state === 'failed' ? 'bad' : 'text'} style={{ flex: 1 }} selectable>
            {line}
          </T>
          {status?.url ? (
            <IconButton
              icon={Copy}
              size={44}
              label={say('Copy address')}
              onPress={() => {
                tap()
                void copyText(status.url!)
              }}
            />
          ) : null}
        </View>
      ) : null}
      {on && status?.error ? (
        <T mono size={font.caption} tone="bad" selectable style={{ paddingHorizontal: space.l }} numberOfLines={12}>
          {status.error}
        </T>
      ) : null}
      {on && status?.mode === 'process' ? (
        <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l }}>
          {say('Running without Docker, with your permissions.')}
        </T>
      ) : null}
      {status?.lasting ? (
        <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l }}>
          {say('Lasting address: https://{0}', { 0: status.lasting })}
        </T>
      ) : null}
      {!on && repos.length > 1 ? (
        <SheetGroup title={say('Repository')}>
          {repos.map((repo) => (
            <SheetOption
              key={repo.id}
              title={repo.name}
              selected={repo.id === repoId}
              onPress={() => setRepoId(repo.id)}
            />
          ))}
        </SheetGroup>
      ) : null}
      <View style={{ paddingHorizontal: space.l, gap: space.s }}>
        {on ? (
          <Button title={say('Stop')} kind="secondary" size="lg" disabled={busy} onPress={confirmStop} />
        ) : (
          <>
            <Button
              title={busy ? say('Building the app…') : say('Publish from this computer')}
              size="lg"
              busy={busy}
              disabled={!status || !repoId}
              onPress={confirmPublish}
            />
            <Button
              title={say('Run without Docker…')}
              kind="ghost"
              size="lg"
              disabled={busy || !status || !repoId}
              onPress={confirmWithoutDocker}
            />
          </>
        )}
      </View>
    </View>
  )
}

/**
 * The production database a deploy's migrations run against: typed into a masked field, saved on the host and never
 * read back. The sheet says which migrate command runs and whether an address is saved.
 */
function ProductionDatabasePanel({ host, projectId }: { host: string; projectId: string }) {
  const say = useSay()
  const { invoke } = useStore()
  const [plan, setPlan] = useState<{ command: string | null; addressSaved: boolean } | null>(null)
  const [editing, setEditing] = useState(false)
  const [address, setAddress] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let current = true
    invoke(host, 'deploy.migrations', projectId).then(
      (value) => current && setPlan(value),
      (error: unknown) => current && showError(message(error)),
    )
    return () => {
      current = false
    }
  }, [invoke, host, projectId])
  const save = (value: string | null) => {
    if (!plan || busy) return
    tap()
    setBusy(true)
    setEditing(false)
    void optimistic({
      set: setPlan,
      previous: plan,
      next: { ...plan, addressSaved: value !== null },
      call: () => invoke(host, 'deploy.setProductionDatabase', projectId, value),
      fail: (reason) => {
        showError(reason, { again: true })
        // The typed address stays in the field to correct, never shown in the toast.
        if (value !== null) setEditing(true)
      },
    })
      .then((held) => held && setAddress(''))
      .finally(() => setBusy(false))
  }
  const forget = () =>
    Alert.alert(
      say('Forget the production database address?'),
      say('Production deploys stop running migrations until you add an address again.'),
      [
        { text: say('Cancel'), style: 'cancel' },
        { text: say('Forget'), style: 'destructive', onPress: () => save(null) },
      ],
    )
  return (
    <View style={{ paddingHorizontal: space.l, paddingTop: space.m, gap: space.m }}>
      {plan ? (
        <T size={font.caption} tone="text2" accessibilityRole="summary">
          {migrationsText(plan, say)}
        </T>
      ) : null}
      {editing ? (
        <>
          <TextField
            label={say('Production database address')}
            help={say('Saved on this computer and never shown again.')}
            value={address}
            placeholder="postgres://"
            secureTextEntry
            autoComplete="off"
            textContentType="none"
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            autoFocus
            maxLength={2000}
            returnKeyType="done"
            disabled={busy}
            onChangeText={setAddress}
            onSubmitEditing={() => address.trim() && save(address.trim())}
          />
          <View style={{ flexDirection: 'row', gap: space.s, justifyContent: 'flex-end' }}>
            <Button
              title={say('Cancel')}
              kind="ghost"
              onPress={() => {
                setEditing(false)
                setAddress('')
              }}
            />
            <Button title={say('Save')} busy={busy} disabled={!address.trim()} onPress={() => save(address.trim())} />
          </View>
        </>
      ) : plan ? (
        <View style={{ flexDirection: 'row', gap: space.s, flexWrap: 'wrap' }}>
          <Button
            title={plan.addressSaved ? say('Replace address') : say('Add address')}
            kind="secondary"
            disabled={busy}
            onPress={() => setEditing(true)}
          />
          {plan.addressSaved ? <Button title={say('Forget')} kind="ghost" disabled={busy} onPress={forget} /> : null}
        </View>
      ) : null}
    </View>
  )
}
