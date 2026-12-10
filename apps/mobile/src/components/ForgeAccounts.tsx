import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, View } from 'react-native'
import type { BrandId } from '@ramu/shared/brands'
import { forgeStatusText } from '@ramu/shared/forgeStatus'
import { RAMU_GITHUB_APP_INSTALL_URL } from '@ramu/shared/pullRequestEvents'
import type {
  AzureSummary,
  BitbucketSummary,
  ForgeAccessReport,
  ForgeConnectionSummary,
  ForgeSavedConnection,
  ForgeServiceAccount,
  GitlabSummary,
  LivePullRequestStatus,
} from '@ramu/shared/types'
import { ChevronRight, ExternalLink } from '../icons'
import { ago, useSay } from '../i18n'
import { openLink } from '../runtime/feedback'
import {
  TOKEN_FORMS,
  gitlabHeadline,
  liveConnectionText,
  liveRepoText,
  repositoryAccountChoices,
  sharesGroup,
  tokenHeadline,
  tokenInput,
  tokenLink,
  type TokenService,
} from '../runtime/forgeAccounts'
import { useStore } from '../runtime/store'
import { showError, showToast } from '../runtime/toast'
import { control, font, space, useTheme } from '../theme'
import { BrandIcon } from './Logos'
import { ChoiceRow, Hint, RowLabel, ToggleRow } from './SettingRows'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Button, Card, Divider, Row, SectionLabel, Sheet, T, TextField } from './ui'

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

type Action = { title: string; danger?: boolean; run: () => void }
/**
 * The token form open: which service, the GitHub connection or saved account whose credential it replaces, and whether
 * the host keeps several accounts of the service.
 */
type Form = { service: TokenService; replace?: ForgeSavedConnection; account?: ForgeServiceAccount; several?: boolean }
type Service = Exclude<TokenService, 'github'>

/**
 * Settings → Git → Hosting accounts on the selected host, as the desktop lists them: GitHub's saved tokens and CLI
 * sign-ins, GitLab, Bitbucket Cloud and Azure DevOps with each account saved for them, each a row whose actions open
 * on a sheet, then live pull request updates. Which identity an account is for is chosen in Settings → Identities. A
 * token is typed into a secure field on its own sheet, checked by the host before it is saved, and never shown again.
 * Adding or removing one needs a device the host lets administer its accounts; others see where each stands.
 */
export function ForgeAccounts({ hostId, locked }: { hostId: string; locked: boolean }) {
  const say = useSay()
  const store = useStore()
  const words = forgeStatusText((key, values) => say(key, values))
  const online = store.isOnline(hostId)
  const [github, setGithub] = useState<ForgeConnectionSummary | null>(null)
  const [gitlab, setGitlab] = useState<GitlabSummary | null>(null)
  const [bitbucket, setBitbucket] = useState<BitbucketSummary | null>(null)
  const [azure, setAzure] = useState<AzureSummary | null>(null)
  const [live, setLive] = useState<LivePullRequestStatus | null>(null)
  const [failed, setFailed] = useState<Partial<Record<TokenService, string>>>({})
  const [busy, setBusy] = useState(false)
  const [actions, setActions] = useState<{ title: string; items: Action[] } | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const generation = useRef(0)
  const runtime = useRef(store)
  runtime.current = store

  const load = useCallback(
    (check: boolean) => {
      const mine = ++generation.current
      const call = runtime.current.invoke
      const settle = <T,>(service: TokenService, work: Promise<T>, done: (value: T) => void) =>
        work.then(
          (value) => {
            if (mine !== generation.current) return
            done(value)
            setFailed((previous) => ({ ...previous, [service]: undefined }))
          },
          (error: unknown) => {
            if (mine === generation.current) setFailed((previous) => ({ ...previous, [service]: message(error) }))
          },
        )
      void settle('github', Promise.resolve(call(hostId, 'forge.connections')), setGithub)
      void settle('gitlab', Promise.resolve(call(hostId, 'forge.gitlab', check)), setGitlab)
      void settle('bitbucket', Promise.resolve(call(hostId, 'forge.bitbucket', check)), setBitbucket)
      void settle('azure', Promise.resolve(call(hostId, 'forge.azure', check)), setAzure)
      // A host without live updates says so by refusing; the switch then stays hidden, as on the desktop.
      Promise.resolve(call(hostId, 'forge.livePullRequests')).then(
        (next) => mine === generation.current && setLive(next),
        () => mine === generation.current && setLive(null),
      )
    },
    [hostId],
  )
  useEffect(() => {
    setGithub(null)
    setGitlab(null)
    setBitbucket(null)
    setAzure(null)
    setLive(null)
    setFailed({})
    setForm(null)
    setActions(null)
    if (online) load(false)
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps -- a counter that invalidates in-flight work; it is not a DOM ref
      ++generation.current
    }
  }, [hostId, online, load])

  if (!online) return null
  const canAdminister = !locked && github?.canAdminister !== false
  const storeLocked = github?.credentialStore === 'unavailable'
  const act = async (work: () => Promise<unknown>, done?: string) => {
    setBusy(true)
    try {
      await work()
      if (done) showToast(done)
    } catch (error) {
      showError(message(error))
    } finally {
      setBusy(false)
      load(false)
    }
  }
  const disconnect = (name: string, run: () => Promise<unknown>) =>
    Alert.alert(
      say('Disconnect {0}?', { 0: name }),
      say(
        'Ramu deletes its saved token from the host. To revoke the token itself, delete it on the service’s own settings page.',
      ),
      [
        { text: say('Cancel'), style: 'cancel' },
        { text: say('Disconnect'), style: 'destructive', onPress: () => void act(run) },
      ],
    )

  const saved = github?.saved ?? []
  const savedActions = (connection: ForgeSavedConnection): Action[] => [
    {
      title: say('Check connection'),
      run: () => void act(() => store.invoke(hostId, 'forge.checkConnection', connection.id)),
    },
    ...(canAdminister && !connection.selected && connection.enabled
      ? [
          {
            title: say('Use by default'),
            run: () => void act(() => store.invoke(hostId, 'forge.selectAccount', connection.origin, connection.id)),
          },
        ]
      : []),
    ...(canAdminister
      ? [
          ...(storeLocked
            ? []
            : [{ title: say('Replace credential'), run: () => setForm({ service: 'github', replace: connection }) }]),
          {
            title: connection.enabled ? say('Disable') : say('Enable'),
            run: () =>
              void act(() => store.invoke(hostId, 'forge.setConnectionEnabled', connection.id, !connection.enabled)),
          },
          {
            title: say('Disconnect'),
            danger: true,
            run: () =>
              disconnect(connection.login ?? connection.origin, () =>
                store.invoke(hostId, 'forge.removeConnection', connection.id),
              ),
          },
        ]
      : []),
  ]
  // A CLI sign-in is chosen for its server when several are signed in there, or over the server's saved tokens.
  const cliActions = (login: string, host: string): Action[] =>
    canAdminister && github && github.selection?.[host] !== `cli:${login}`
      ? [
          {
            title: say('Use {0} for {1}', { 0: login, 1: host }),
            run: () => void act(() => store.invoke(hostId, 'forge.selectAccount', host, `cli:${login}`)),
          },
        ]
      : []

  /**
   * A token service's actions: check it and add an account, or on a host that keeps one account per service, connect
   * or replace its token and remove a saved one.
   */
  const tokenActions = (
    service: Service,
    connected: boolean,
    hasSaved: boolean,
    name: string,
    several: boolean,
  ): Action[] => [
    ...(connected
      ? [
          {
            title: say('Check connection'),
            run: () =>
              void act(() =>
                service === 'gitlab'
                  ? store.invoke(hostId, 'forge.gitlab', true).then(setGitlab)
                  : service === 'bitbucket'
                    ? store.invoke(hostId, 'forge.bitbucket', true).then(setBitbucket)
                    : store.invoke(hostId, 'forge.azure', true).then(setAzure),
              ),
          },
        ]
      : []),
    ...(canAdminister && !storeLocked
      ? [
          {
            title: hasSaved && !several ? say('Replace credential') : connected ? say('Add account') : say('Connect'),
            run: () => setForm({ service, several }),
          },
        ]
      : []),
    ...(canAdminister && hasSaved && !several
      ? [
          {
            title: say('Disconnect'),
            danger: true,
            run: () =>
              disconnect(name, () =>
                store.invoke(
                  hostId,
                  service === 'gitlab'
                    ? 'forge.removeGitlab'
                    : service === 'bitbucket'
                      ? 'forge.removeBitbucket'
                      : 'forge.removeAzure',
                ),
              ),
          },
        ]
      : []),
  ]
  /** A saved account's actions: make it the default where others share its server, replace its token, remove it. */
  const accountActions = (service: Service, account: ForgeServiceAccount, accounts: ForgeServiceAccount[]): Action[] =>
    canAdminister
      ? [
          ...(!account.selected && sharesGroup(service, account, accounts)
            ? [
                {
                  title: say('Use by default'),
                  run: () => void act(() => store.invoke(hostId, 'forge.selectServiceAccount', service, account.id)),
                },
              ]
            : []),
          ...(storeLocked
            ? []
            : [
                {
                  title: say('Replace credential'),
                  run: () => setForm({ service, account, several: true }),
                },
              ]),
          {
            title: say('Disconnect'),
            danger: true,
            run: () =>
              disconnect(account.login ?? account.name ?? say('Unknown account'), () =>
                store.invoke(hostId, 'forge.removeServiceAccount', service, account.id),
              ),
          },
        ]
      : []
  const open = (title: string, items: Action[]) => items.length && setActions({ title, items })

  const services: {
    key: Service
    brand: BrandId
    title: string
    detail: string
    connected: boolean
    hasSaved: boolean
    /** Each saved account, on a host that keeps several. */
    saved?: ForgeServiceAccount[]
  }[] = [
    {
      key: 'gitlab',
      brand: 'gitlab',
      title: 'GitLab',
      detail: gitlabHeadline(say, gitlab, failed.gitlab ?? null),
      connected: !!gitlab?.accounts.length,
      hasSaved: !!gitlab?.accounts.some((account) => account.source === 'saved'),
      saved: gitlab?.saved,
    },
    {
      key: 'bitbucket',
      brand: 'bitbucket',
      title: 'Bitbucket Cloud',
      detail: tokenHeadline(
        say,
        bitbucket,
        failed.bitbucket ?? null,
        'Not connected. Connect to work with pull requests, builds and issues.',
        bitbucket?.email ?? null,
      ),
      connected: !!bitbucket?.source,
      hasSaved: bitbucket?.source === 'saved',
      saved: bitbucket?.saved,
    },
    {
      key: 'azure',
      brand: 'azure-devops',
      title: 'Azure DevOps',
      detail: tokenHeadline(
        say,
        azure,
        failed.azure ?? null,
        'Not connected. Connect to work with pull requests, builds and work items.',
        azure?.organization ?? null,
      ),
      connected: !!azure?.source,
      hasSaved: azure?.source === 'saved',
      saved: azure?.saved,
    },
  ]

  return (
    <>
      <SectionLabel>{say('Hosting accounts')}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        {[
          ...saved.map((connection) => (
            <AccountRow
              key={connection.id}
              brand="github"
              title={`${connection.login ?? say('Unknown account')} · ${connection.origin}`}
              detail={words.savedDetail(connection)}
              need={connection.state !== 'connected'}
              disabled={busy}
              onPress={() => open(connection.login ?? connection.origin, savedActions(connection))}
            />
          )),
          ...(github?.accounts ?? []).map((account) => {
            const items = cliActions(account.login, account.host)
            return (
              <AccountRow
                key={`cli:${account.host}:${account.login}`}
                brand="github"
                title={`${account.login} · ${account.host}`}
                detail={`${say('GitHub CLI')} · ${words.accountDetail(account)}`}
                need={account.state !== 'ok'}
                disabled={busy || !items.length}
                onPress={items.length ? () => open(account.login, items) : undefined}
              />
            )
          }),
          ...(canAdminister && github && !storeLocked
            ? [
                <Row
                  key="connect-github"
                  accessibilityRole="button"
                  disabled={busy}
                  style={{ paddingVertical: space.m }}
                  onPress={() => setForm({ service: 'github' })}
                >
                  <BrandIcon brand="github" size={16} />
                  <T tone="accent" style={{ flex: 1 }}>
                    {saved.length || github.accounts.length ? say('Add GitHub account') : say('Connect GitHub')}
                  </T>
                </Row>,
              ]
            : []),
          ...services.flatMap((service) => {
            const items = tokenActions(service.key, service.connected, service.hasSaved, service.title, !!service.saved)
            const accounts = service.saved ?? []
            return [
              <AccountRow
                key={service.key}
                brand={service.brand}
                title={service.title}
                detail={service.detail}
                need={!!failed[service.key]}
                disabled={busy || !items.length}
                onPress={items.length ? () => open(service.title, items) : undefined}
              />,
              ...accounts.map((account) => {
                const name = account.login ?? account.name ?? say('Unknown account')
                const accountItems = accountActions(service.key, account, accounts)
                return (
                  <AccountRow
                    key={`${service.key}:${account.id}`}
                    brand={service.brand}
                    title={account.login && account.name ? `${name} · ${account.name}` : name}
                    detail={words.serviceAccountDetail(account, sharesGroup(service.key, account, accounts))}
                    need={account.state === 'failed'}
                    disabled={busy || !accountItems.length}
                    onPress={accountItems.length ? () => open(name, accountItems) : undefined}
                  />
                )
              }),
            ]
          }),
        ].map((row, index) => (
          <View key={row.key}>
            {index ? <Divider inset={space.l} /> : null}
            {row}
          </View>
        ))}
      </Card>
      {storeLocked ? (
        <Hint>
          {say(
            'The credential store on this host is locked or unavailable, so tokens cannot be saved. Unlock it on that machine and check again. Existing GitHub CLI sign-ins keep working.',
          )}
        </Hint>
      ) : github && !canAdminister ? (
        <Hint>{say(ADMINISTER_HINT)}</Hint>
      ) : null}
      {live ? (
        <LivePullRequests
          status={live}
          disabled={locked || busy}
          onChange={(enabled) =>
            void act(() => store.invoke(hostId, 'forge.setLivePullRequests', enabled).then(setLive))
          }
        />
      ) : null}
      <Sheet open={!!actions} onClose={() => setActions(null)} title={actions?.title}>
        <SheetGroup>
          {(actions?.items ?? []).map((item) => (
            <SheetOption
              key={item.title}
              title={item.title}
              danger={item.danger}
              onPress={() => {
                setActions(null)
                item.run()
              }}
            />
          ))}
        </SheetGroup>
      </Sheet>
      {form ? (
        <TokenSheet
          key={`${form.service}:${form.replace?.id ?? form.account?.id ?? 'new'}`}
          form={form}
          onClose={() => setForm(null)}
          onSave={async (method, input) => {
            await store.invoke(hostId, method as 'forge.saveConnection', input as never)
            setForm(null)
            showToast(say('Connected'))
            load(false)
          }}
        />
      ) : null}
    </>
  )
}

const ADMINISTER_HINT =
  'Add, replace or remove tokens on the host, or from a device with full access and Change settings over an encrypted connection.'

/** One hosting account: its mark, name and state, opening its actions when it has any. */
function AccountRow({
  brand,
  title,
  detail,
  need,
  disabled,
  onPress,
}: {
  brand: BrandId
  title: string
  detail: string
  need?: boolean
  disabled?: boolean
  onPress?: () => void
}) {
  const { c } = useTheme()
  return (
    <Row
      accessibilityLabel={`${title}, ${detail}`}
      disabled={disabled}
      onPress={onPress}
      style={{ paddingVertical: space.m, opacity: disabled && onPress ? control.disabledOpacity : 1 }}
    >
      <BrandIcon brand={brand} size={16} />
      <View style={{ flex: 1, gap: 2 }}>
        <T weight="500">{title}</T>
        <T size={font.caption} tone={need ? 'need' : 'text2'} style={{ lineHeight: 18 }}>
          {detail}
        </T>
      </View>
      {onPress ? <ChevronRight size={16} color={c.text2} /> : null}
    </Row>
  )
}

/**
 * A service's token form on a sheet of its own: open the service's token page, paste the token into a secure field,
 * Connect. The host checks it before saving, so a refusal stays on the sheet to correct; the token is never echoed and
 * is dropped when the sheet closes.
 */
function TokenSheet({
  form,
  onClose,
  onSave,
}: {
  form: Form
  onClose: () => void
  onSave: (method: string, input: object) => Promise<void>
}) {
  const say = useSay()
  const copy = TOKEN_FORMS[form.service]
  const replacing = form.replace ?? form.account
  const [field, setField] = useState(form.replace?.origin ?? form.account?.name ?? copy.field.initial)
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const request = tokenInput(
    form.service,
    field,
    token,
    form.several ? { ...(form.account ? { replaceId: form.account.id } : {}) } : undefined,
  )
  const link = tokenLink(form.service, field)
  const save = async () => {
    if (!request || busy) return
    setBusy(true)
    setError(null)
    try {
      await onSave(request.method, request.input)
    } catch (reason) {
      setError(message(reason))
      setBusy(false)
    }
  }
  const close = () => {
    if (!busy) onClose()
  }
  return (
    <Sheet open onClose={close} title={replacing ? say('Replace credential') : say(copy.title)}>
      <View style={{ paddingHorizontal: space.l, gap: space.m }}>
        <T size={font.caption} tone="text2" style={{ lineHeight: 18 }}>
          {say(copy.instructions)}
        </T>
        <Button
          kind="secondary"
          icon={ExternalLink}
          title={say(copy.linkLabel)}
          disabled={!link}
          onPress={() => link && void openLink(link)}
        />
        <TextField
          label={copy.field.required ? say(copy.field.label) : `${say(copy.field.label)} · ${say('optional')}`}
          help={copy.field.hint ? say(copy.field.hint) : undefined}
          value={field}
          onChangeText={setField}
          placeholder={copy.field.placeholder}
          disabled={busy || !!replacing}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType={copy.field.email ? 'email-address' : 'url'}
          maxLength={320}
        />
        <TextField
          label={say(copy.tokenLabel)}
          value={token}
          onChangeText={setToken}
          placeholder={say('Paste the token')}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          textContentType="none"
          disabled={busy}
          autoFocus={!copy.field.required || !!replacing}
          maxLength={4096}
          error={error}
          returnKeyType="done"
          onSubmitEditing={() => void save()}
        />
        <T size={font.caption} tone="text2" style={{ lineHeight: 18 }}>
          {say('The host checks the token, keeps it in its credential store and sends it only to {0}.', {
            0: say('this server'),
          })}
        </T>
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.m }}>
          <Button title={say('Cancel')} kind="secondary" disabled={busy} onPress={close} />
          <Button
            title={busy ? say('Checking…') : replacing ? say('Save') : say('Connect')}
            disabled={!request}
            busy={busy}
            onPress={() => void save()}
          />
        </View>
      </View>
    </Sheet>
  )
}

/** Live pull request updates: the switch, what it waits on, and where each repository's updates come from. */
function LivePullRequests({
  status,
  disabled,
  onChange,
}: {
  status: LivePullRequestStatus
  disabled: boolean
  onChange: (enabled: boolean) => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const waiting = liveConnectionText(say, status)
  return (
    <>
      <Card style={{ marginHorizontal: space.l, marginTop: space.l }}>
        <ToggleRow
          title={say('Live pull request updates')}
          help={say(
            'Reviews, finished checks and merges show at once instead of at the next check. Uses the Ramu GitHub App where it is installed, and otherwise adds a webhook to the repository, which needs admin rights there and a public address for this computer (Ramu Link).',
          )}
          value={status.enabled}
          disabled={disabled}
          onChange={onChange}
        />
        {status.enabled
          ? status.repos.map((repo) => (
              <View key={repo.slug}>
                <Divider inset={space.l} />
                <View style={{ paddingHorizontal: space.l, paddingVertical: space.s, gap: 2 }}>
                  <T size={font.control} numberOfLines={1}>
                    {repo.name}
                  </T>
                  <T size={font.caption} tone={repo.state === 'problem' ? 'need' : 'text2'}>
                    {liveRepoText(say, repo, ago)}
                  </T>
                </View>
              </View>
            ))
          : null}
        {status.enabled && status.repos.some((repo) => repo.state !== 'live') ? (
          <>
            <Divider inset={space.l} />
            <Row style={{ paddingVertical: space.m }} onPress={() => void openLink(RAMU_GITHUB_APP_INSTALL_URL)}>
              <RowLabel
                title={say('Install the GitHub App')}
                help={say(
                  'Install the Ramu GitHub App on the repositories that are not live yet. It only reads pull requests, checks and statuses, and needs no admin rights on the repository.',
                )}
              />
              <ExternalLink size={16} color={c.text2} />
            </Row>
          </>
        ) : null}
      </Card>
      {waiting ? <Hint>{waiting}</Hint> : null}
    </>
  )
}

/**
 * One repository's access, as the desktop's changes panel checks it: which account it uses and whether reading, opening
 * pull requests and fetching work, nothing pushed. Where a server has several accounts, the one this repository uses is
 * chosen here. It needs the thread's checkout, so it belongs on a thread's Git screen.
 */
export function RepositoryAccess({
  hostId,
  taskId,
  repoId,
  locked,
}: {
  hostId: string
  taskId: string
  repoId: string
  locked: boolean
}) {
  const say = useSay()
  const store = useStore()
  const words = forgeStatusText((key, values) => say(key, values))
  const [report, setReport] = useState<ForgeAccessReport | null>(null)
  const [summary, setSummary] = useState<ForgeConnectionSummary | null>(null)
  const [busy, setBusy] = useState(false)
  const request = useRef(0)
  useEffect(() => {
    setReport(null)
    setSummary(null)
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps -- a counter that invalidates in-flight work; it is not a DOM ref
      ++request.current
    }
  }, [hostId, taskId, repoId])
  const check = async () => {
    const mine = ++request.current
    setBusy(true)
    try {
      const [next, accounts] = await Promise.all([
        store.invoke(hostId, 'forge.checkAccess', taskId, repoId),
        Promise.resolve(store.invoke(hostId, 'forge.connections')).catch(() => null),
      ])
      if (mine !== request.current) return
      setReport(next)
      setSummary(accounts)
    } catch (error) {
      if (mine === request.current) showError(message(error))
    } finally {
      if (mine === request.current) setBusy(false)
    }
  }
  const { options, chosen } = repositoryAccountChoices(say, report, summary)
  return (
    <Card style={{ marginHorizontal: space.l }}>
      <Row accessibilityRole="button" disabled={busy} style={{ paddingVertical: space.m }} onPress={() => void check()}>
        <T tone="accent" style={{ flex: 1 }} accessibilityLiveRegion="polite">
          {busy ? say('Checking…') : say('Check access')}
        </T>
      </Row>
      {report
        ? words.accessLines(report).map((line) => (
            <View key={line.label}>
              <Divider inset={space.l} />
              <View style={{ paddingHorizontal: space.l, paddingVertical: space.s, gap: 2 }}>
                <T size={font.caption} tone="text2">
                  {line.label}
                </T>
                <T size={font.control}>{line.text}</T>
              </View>
            </View>
          ))
        : null}
      {report && options.length > 1 && summary?.canAdminister !== false ? (
        <>
          <Divider inset={space.l} />
          <ChoiceRow
            title={say('Account for this repository')}
            value={chosen}
            options={chosen ? options : [{ value: '', label: say('Choose an account') }, ...options]}
            disabled={locked || busy}
            onChange={(account) =>
              void (async () => {
                try {
                  await store.invoke(
                    hostId,
                    'forge.setRepositoryAccount',
                    taskId,
                    repoId,
                    typeof account === 'string' && account ? account : null,
                  )
                  await check()
                } catch (error) {
                  showError(message(error))
                }
              })()
            }
          />
        </>
      ) : null}
    </Card>
  )
}
