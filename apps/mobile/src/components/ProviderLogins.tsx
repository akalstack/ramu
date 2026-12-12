import { useState } from 'react'
import { useAccountLabel, useAccountNamesShown } from '../runtime/accountNames'
import { Alert, Linking, Pressable, View } from 'react-native'
import {
  ACCOUNT_NAME_MAX,
  accountCustomName,
  changeLogins,
  maskEmail,
  onlyLoginOn,
  planName,
  providerAccountRows,
  type LoginChange,
  type ProviderAccount,
  type ProviderConfiguration,
  type ProviderStatus,
} from '@ramu/shared/providers/providers'
import {
  ArrowDown,
  ArrowUp,
  Ellipsis,
  ExternalLink,
  KeyRound,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Trash2,
  Undo2,
} from '../icons'
import { useSay } from '../i18n'
import { correlationId } from '../runtime/correlationId'
import { keyChoices, phoneSignInOf } from '../runtime/providerSignIn'
import { useSetupCommand } from '../runtime/setupCommand'
import { useStore } from '../runtime/store'
import type { useHostSettings } from '../runtime/useHostSettings'
import { TOUCH_TARGET, font, space } from '../theme'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Button, Divider, IconButton, Pill, Sheet, T, tap, TextField } from './ui'
import { AntigravitySheet, ApiKeySheet } from './ProviderSignIn'

/** The setting paths one login change writes, the same fields the desktop saves. */
export function loginEdits(
  config: ProviderConfiguration,
  provider: ProviderStatus['provider'],
  change: LoginChange,
): [path: string, value: unknown][] {
  const base = `providerBinaries.${provider}`
  const next = changeLogins(config, provider, change)
  // The default login's name is written only when it changes, so a host from before it had one is not sent it.
  const named = next.defaultAccountName !== accountCustomName(config, provider, 'default')
  return [
    [`${base}.accounts`, next.accounts],
    [`${base}.accountOrder`, next.accountOrder],
    [`${base}.defaultAccountEnabled`, next.defaultAccountEnabled],
    [`${base}.defaultAccountRemoved`, next.defaultAccountRemoved],
    [`${base}.accountId`, next.accountId],
    ...(named ? [[`${base}.defaultAccountName`, next.defaultAccountName ?? ''] as [string, unknown]] : []),
  ]
}

/** The room between the menu button's edge and its dots, taken back so the dots line up with the switches. */
const MENU_INSET = 9

/** How long a sheet takes to close before another opens or an alert shows over it. */
const SHEET_GAP_MS = 300

/**
 * A provider's logins in the order they are tried, each with how it signs in and a menu to sign in again, rename,
 * reorder, turn off or remove it, as on the desktop. Signing in runs the provider's own login in a terminal on the
 * host, which the phone opens, or for Antigravity finishes Google's page in the phone's browser; a login can also run
 * on an API key, typed into a secure field and kept on the host. Every change saves at once, with Undo.
 */
export function ProviderLogins({
  status,
  settings,
  disabled,
  onSignIn,
  onSignedIn,
}: {
  status: ProviderStatus
  settings: ReturnType<typeof useHostSettings>
  disabled: boolean
  /** Told when a sign-in starts, so the list reads every login again once the person comes back. */
  onSignIn(): void
  /** Told when a sign-in or key finished on the phone itself, so the list reads the login again now. */
  onSignedIn?(): void
}) {
  const say = useSay()
  const store = useStore()
  const setup = useSetupCommand()
  const [acting, setActing] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [keying, setKeying] = useState<string | null>(null)
  const [googling, setGoogling] = useState<string | null>(null)
  const provider = status.provider
  const base = `providerBinaries.${provider}`
  const accounts = (settings.read(`${base}.accounts`) as ProviderAccount[] | undefined) ?? []
  const defaultOn = settings.read(`${base}.defaultAccountEnabled`) !== false
  const config: ProviderConfiguration = {
    [provider]: {
      binary: '',
      accounts,
      accountOrder: settings.read(`${base}.accountOrder`) as string[] | undefined,
      defaultAccountEnabled: defaultOn,
      defaultAccountRemoved: settings.read(`${base}.defaultAccountRemoved`) === true,
      defaultAccountName: (settings.read(`${base}.defaultAccountName`) as string | undefined) || undefined,
    },
  }
  // A host from before the default login could be named has nowhere to keep its name.
  const canName = (id: string) =>
    id !== 'default' ||
    (settings.state.status === 'ready' &&
      settings.state.settings.some((setting) => setting.path === `${base}.defaultAccountName`))
  /** What a login is called without a name of the person's own, shown as the rename field's placeholder. */
  const unnamed: ProviderConfiguration = {
    [provider]: {
      ...config[provider]!,
      defaultAccountName: undefined,
      accounts: accounts.map(({ name: _name, ...account }) => account),
    },
  }
  const ids = providerAccountRows(config, provider)
  const loginLabel = useAccountLabel(undefined, 'accounts')
  const namesShown = useAccountNamesShown('accounts')
  const on = (id: string) => (id === 'default' ? defaultOn : accounts.find((a) => a.id === id)?.enabled !== false)
  const inUse = changeLogins(config, provider, { kind: 'order', order: ids }).accountId
  const ready = settings.state.status === 'ready'
  const editable = ready && !disabled
  const way = editable ? phoneSignInOf(provider) : null
  const phoneSignIn = way === 'terminal' || way === 'antigravity'
  // Antigravity picks its key in its own sign-in sheet, as on the desktop.
  const keyed = editable && provider !== 'antigravity' && keyChoices(provider).length > 0
  const defaultGone = !ids.includes('default')
  const apply = (change: LoginChange) => settings.setAll(loginEdits(config, provider, change))
  const signIn = (accountId: string, logins = accounts) => {
    if (way === 'antigravity') return setGoogling(accountId)
    if (way === 'api-key') return setKeying(accountId)
    onSignIn()
    // The login's own folder and variables come from this; the executable stays the one the host already uses.
    const configuration = {
      [provider]: {
        binary: (settings.read(`${base}.binary`) as string | undefined) ?? '',
        accounts: logins,
        accountId,
      },
    }
    void setup(
      settings.computerId,
      store.invoke(settings.computerId, 'providers.loginCommand', provider, configuration, true),
    )
  }
  const add = () => {
    const id = correlationId()
    const edits = loginEdits(config, provider, { kind: 'add', id })
    settings.setAll(edits)
    signIn(id, edits[0]![1] as ProviderAccount[])
  }
  // Settings always names each login; hidden, by its masked email or its place.
  const nameOf = (id: string) =>
    loginLabel(provider, id, { email: status.signIn?.[id]?.email, apiKey: status.signIn?.[id]?.apiKey }, config)!
  /** Runs once the menu has closed, so an alert or the next sheet is not drawn under it. */
  const after = (run: () => void) => {
    setActing(null)
    setTimeout(run, SHEET_GAP_MS)
  }
  const remove = (id: string) =>
    Alert.alert(
      say('Remove {0}?', { 0: nameOf(id) }),
      say(
        id === 'default'
          ? 'It is removed from the list and no longer used. Threads on it need another account. The CLI stays signed in on the computer, and you can add it back here.'
          : 'It is removed from the list and no longer used. Threads on it need another account. Its sign-in stays on the computer.',
      ),
      [
        { text: say('Cancel'), style: 'cancel' },
        {
          text: say('Remove'),
          style: 'destructive',
          onPress: () => {
            apply({ kind: 'remove', id })
            // Its MCP sharing goes with it; a host without connectors has nothing to forget.
            void store.invoke(settings.computerId, 'mcpConnectors.removeAccount', provider, id).catch(() => {})
          },
        },
      ],
    )

  const actingIndex = acting ? ids.indexOf(acting) : -1
  const actingLogin = acting ? status.signIn?.[acting] : undefined
  const actingOnly = acting ? onlyLoginOn(config, provider, acting) : false
  return (
    <View>
      {ids.map((id, index) => {
        const login = status.signIn?.[id]
        const label = nameOf(id)
        const off = !on(id)
        const state = off
          ? say('Off')
          : !login
            ? ''
            : !login.signedIn
              ? say('Not signed in')
              : login.apiKey
                ? `${say('Signed in')} · ${say('API key')}`
                : // Under a name the person gave, the email still says which sign-in it is; masked while names are hidden.
                  `${say('Signed in')}${
                    login.email && accountCustomName(config, provider, id)
                      ? ` · ${namesShown ? login.email : maskEmail(login.email)}`
                      : ''
                  }${login.plan ? ` · ${planName(login.plan)}` : ''}`
        return (
          <View key={id}>
            {index ? <Divider end={space.m} /> : null}
            <View
              style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 56, paddingRight: space.m }}
            >
              <Pressable
                // The row's menu, as the dots open it.
                accessibilityHint={say('Long press for more actions')}
                disabled={!ready}
                onLongPress={() => {
                  tap()
                  setActing(id)
                }}
                delayLongPress={350}
                style={{ flex: 1, gap: 3, paddingVertical: space.s, opacity: off ? 0.55 : 1 }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                  <T size={font.control} numberOfLines={1} style={{ flexShrink: 1 }}>
                    {label}
                  </T>
                  {/* Which login new threads use, once there is more than one to choose from. */}
                  {ids.length > 1 && id === inUse ? <Pill tone="accent">{say('Used first')}</Pill> : null}
                </View>
                {state ? (
                  <T size={font.caption} tone={!off && login?.signedIn ? 'accent' : 'text2'} numberOfLines={1}>
                    {state}
                  </T>
                ) : null}
              </Pressable>
              {way && !off && login && !login.signedIn ? (
                <Button kind="secondary" size="sm" title={say('Sign in')} onPress={() => signIn(id)} />
              ) : null}
              <IconButton
                icon={Ellipsis}
                label={say('Options for {0}', { 0: label })}
                disabled={!ready}
                onPress={() => setActing(id)}
                // The dots end where the provider switches above do.
                style={{ marginRight: -MENU_INSET }}
              />
            </View>
          </View>
        )
      })}
      {way || (editable && defaultGone) ? <Divider end={space.m} /> : null}
      {way ? (
        <Button
          kind="link"
          size="sm"
          icon={Plus}
          title={say('Add account')}
          onPress={() => {
            tap()
            add()
          }}
          style={{ minHeight: TOUCH_TARGET, alignSelf: 'flex-start' }}
        />
      ) : null}
      {editable && defaultGone ? (
        // The CLI's own login is not a new account, so it comes back as itself rather than through Add account.
        <Button
          kind="link"
          size="sm"
          icon={Undo2}
          title={say(provider === 'antigravity' ? 'Add the default account back' : 'Add the default CLI account back')}
          onPress={() => {
            tap()
            apply({ kind: 'restore-default' })
          }}
          style={{ minHeight: TOUCH_TARGET, alignSelf: 'flex-start' }}
        />
      ) : null}

      <Sheet open={!!acting} onClose={() => setActing(null)} title={acting ? nameOf(acting) : undefined}>
        {acting ? (
          <>
            <SheetGroup>
              {phoneSignIn ? (
                <SheetOption
                  icon={RefreshCw}
                  title={actingLogin?.signedIn ? say('Switch login') : say('Sign in')}
                  help={
                    way === 'antigravity'
                      ? say('Choose how this account signs in.')
                      : say('Opens the provider’s sign-in in a terminal on the computer.')
                  }
                  onPress={() => {
                    const id = acting
                    after(() => signIn(id))
                  }}
                />
              ) : null}
              {keyed ? (
                <SheetOption
                  icon={KeyRound}
                  title={actingLogin?.apiKey ? say('Change or remove the API key') : say('Use an API key')}
                  onPress={() => {
                    const id = acting
                    after(() => setKeying(id))
                  }}
                />
              ) : null}
              {actingLogin?.signedIn && actingLogin.upgradeUrl ? (
                <SheetOption
                  icon={ExternalLink}
                  title={say('Upgrade plan')}
                  onPress={() => {
                    const url = actingLogin.upgradeUrl!
                    after(() => void Linking.openURL(url).catch(() => {}))
                  }}
                />
              ) : null}
              {canName(acting) ? (
                <SheetOption
                  icon={Pencil}
                  title={say('Rename…')}
                  disabled={!editable}
                  onPress={() => {
                    const id = acting
                    after(() => {
                      setName(accountCustomName(config, provider, id) ?? '')
                      setRenaming(id)
                    })
                  }}
                />
              ) : null}
            </SheetGroup>
            {ids.length > 1 ? (
              <SheetGroup
                title={say('Order')}
                footer={say('New threads use the first login that is on; when it reaches its limit, the next one.')}
              >
                <SheetOption
                  icon={ArrowUp}
                  title={say('Move up')}
                  disabled={!editable || actingIndex <= 0}
                  onPress={() => {
                    apply({ kind: 'move', id: acting, by: -1 })
                    setActing(null)
                  }}
                />
                <SheetOption
                  icon={ArrowDown}
                  title={say('Move down')}
                  disabled={!editable || actingIndex >= ids.length - 1}
                  onPress={() => {
                    apply({ kind: 'move', id: acting, by: 1 })
                    setActing(null)
                  }}
                />
              </SheetGroup>
            ) : null}
            <SheetGroup>
              <SheetOption
                icon={Power}
                title={on(acting) ? say('Turn off') : say('Turn on')}
                help={actingOnly ? say('This is the only login turned on. Turn on another first.') : undefined}
                disabled={!editable || actingOnly}
                onPress={() => {
                  apply({ kind: 'toggle', id: acting, enabled: !on(acting) })
                  setActing(null)
                }}
              />
              <SheetOption
                icon={Trash2}
                danger
                title={say('Remove')}
                help={
                  actingOnly ? say('This is the only login turned on. Turn on another before removing it.') : undefined
                }
                disabled={!editable || actingOnly}
                onPress={() => {
                  const id = acting
                  after(() => remove(id))
                }}
              />
            </SheetGroup>
          </>
        ) : null}
      </Sheet>

      {keying ? (
        <ApiKeySheet
          hostId={settings.computerId}
          provider={provider}
          accountId={keying}
          account={nameOf(keying)}
          saved={!!status.signIn?.[keying]?.apiKey}
          onDone={() => onSignedIn?.()}
          onClose={() => setKeying(null)}
        />
      ) : null}
      {googling ? (
        <AntigravitySheet
          hostId={settings.computerId}
          accountId={googling}
          current={status.signIn?.[googling]?.detail}
          onDone={() => onSignedIn?.()}
          onClose={() => setGoogling(null)}
        />
      ) : null}

      <Sheet open={!!renaming} onClose={() => setRenaming(null)} title={say('Rename account')}>
        <View style={{ paddingHorizontal: space.l, gap: space.m }}>
          <TextField
            value={name}
            onChangeText={setName}
            autoFocus
            maxLength={ACCOUNT_NAME_MAX}
            placeholder={
              renaming
                ? (loginLabel(
                    provider,
                    renaming,
                    { email: status.signIn?.[renaming]?.email, apiKey: status.signIn?.[renaming]?.apiKey },
                    unnamed,
                  ) ?? undefined)
                : undefined
            }
            accessibilityLabel={say('Account name')}
            returnKeyType="done"
            onSubmitEditing={() => {
              if (renaming) apply({ kind: 'rename', id: renaming, name })
              setRenaming(null)
            }}
          />
          <T size={font.caption} tone="text2">
            {say(
              'Only how Ramu shows this account; its sign-in stays the same. Leave it empty to use the default name.',
            )}
          </T>
          <Button
            title={say('Rename')}
            onPress={() => {
              if (renaming) apply({ kind: 'rename', id: renaming, name })
              setRenaming(null)
            }}
          />
        </View>
      </Sheet>
    </View>
  )
}
