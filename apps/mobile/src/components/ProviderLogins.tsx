import { useState } from 'react'
import { defaultLoginName } from '@ramu/shared/providers/accountLabel'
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
  type LoginMethod,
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
  SquareTerminal,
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
import { NameForm } from './NameForm'
import { Button, Divider, IconButton, Pill, Sheet, T, tap } from './ui'
import { SheetSlot } from './SheetSlot'
import { AntigravitySheet, ApiKeySheet } from './ProviderSignIn'
import { afterDismissals } from '../runtime/presentation'

/** The setting paths one login change writes, the same fields the desktop saves. */
export function loginEdits(
  config: ProviderConfiguration,
  provider: ProviderStatus['provider'],
  change: LoginChange,
): [path: string, value: unknown][] {
  const base = `providerBinaries.${provider}`
  const next = changeLogins(config, provider, change)
  return [
    [`${base}.accounts`, next.accounts],
    [`${base}.accountOrder`, next.accountOrder],
    [`${base}.defaultAccountEnabled`, next.defaultAccountEnabled],
    [`${base}.defaultAccountRemoved`, next.defaultAccountRemoved],
    [`${base}.accountId`, next.accountId],
    [`${base}.defaultAccountName`, next.defaultAccountName ?? ''],
  ]
}

/** The room between the menu button's edge and its dots, taken back so the dots line up with the switches. */
const MENU_INSET = 9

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
  /** The Grok Build login being signed in, with the logins it was just added to, while the person picks how. */
  const [choosing, setChoosing] = useState<{ id: string; logins: ProviderAccount[] } | null>(null)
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
  const ids = providerAccountRows(config, provider)
  const loginLabel = useAccountLabel(undefined, 'accounts')
  const namesShown = useAccountNamesShown('accounts')
  const on = (id: string) => (id === 'default' ? defaultOn : accounts.find((a) => a.id === id)?.enabled !== false)
  const inUse = changeLogins(config, provider, { kind: 'order', order: ids }).accountId
  const ready = settings.state.status === 'ready'
  const editable = ready && !disabled
  const way = editable ? phoneSignInOf(provider) : null
  const phoneSignIn = way === 'terminal' || way === 'antigravity' || way === 'grok-build'
  // Antigravity picks its key in its own sign-in sheet, as on the desktop.
  const keyed = editable && provider !== 'antigravity' && keyChoices(provider).length > 0
  const defaultGone = !ids.includes('default')
  const apply = (change: LoginChange) => settings.setAll(loginEdits(config, provider, change))
  const signIn = (accountId: string, logins = accounts, method?: LoginMethod) => {
    if (way === 'antigravity') return setGoogling(accountId)
    if (way === 'grok-build' && !method) return setChoosing({ id: accountId, logins })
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
      method
        ? store.invoke(settings.computerId, 'providers.loginCommand', provider, configuration, true, method)
        : store.invoke(settings.computerId, 'providers.loginCommand', provider, configuration, true),
    )
  }
  const add = () => {
    const id = correlationId()
    const edits = loginEdits(config, provider, { kind: 'add', id })
    settings.setAll(edits)
    signIn(id, edits[0]![1] as ProviderAccount[])
  }
  const defaultNameOf = (id: string) => defaultLoginName(config, provider, id, say, status.signIn?.[id]?.apiKey)
  // Settings always names each login by its custom name (with email when shown) or its default name.
  const nameOf = (id: string) => {
    const custom = accountCustomName(config, provider, id)
    if (!custom) return defaultNameOf(id)
    return loginLabel(provider, id, { email: status.signIn?.[id]?.email, apiKey: status.signIn?.[id]?.apiKey }, config)!
  }
  /** Runs once the menu has closed, so an alert or the next sheet is not drawn under it. */
  const after = (run: () => void) => {
    setActing(null)
    afterDismissals(run)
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
        const autoOnly = login?.autoModelOnly ? ` · ${say('Auto model only')}` : ''
        const state = off
          ? say('Off')
          : !login
            ? ''
            : !login.signedIn
              ? say('Not signed in')
              : login.apiKey
                ? `${say('Signed in')} · ${say('API key')}${autoOnly}`
                : // Keep the email on the secondary line whenever it is not already in the title; masked while hidden.
                  `${say('Signed in')}${
                    login.email && !(namesShown && accountCustomName(config, provider, id))
                      ? ` · ${namesShown ? login.email : maskEmail(login.email)}`
                      : ''
                  }${login.plan ? ` · ${planName(login.plan)}` : ''}${autoOnly}`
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
                    way === 'antigravity' || way === 'grok-build'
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
              <SheetOption
                icon={Pencil}
                title={say('Rename…')}
                disabled={!editable}
                onPress={() => {
                  const id = acting
                  after(() => {
                    setName(accountCustomName(config, provider, id) ?? defaultNameOf(id))
                    setRenaming(id)
                  })
                }}
              />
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

      <Sheet open={!!choosing} onClose={() => setChoosing(null)} title={say('Sign in to Grok Build')}>
        {choosing ? (
          <SheetGroup footer={say('To sign in with your browser instead, use Ramu on the computer.')}>
            <SheetOption
              icon={SquareTerminal}
              title={say('With the grok command')}
              help={say(
                'Ramu asks before commands and edits. Opens a terminal that runs grok login; needs Grok Build 2 or newer on the host.',
              )}
              onPress={() => {
                const { id, logins } = choosing
                setChoosing(null)
                afterDismissals(() => signIn(id, logins, 'grok-command'))
              }}
            />
            <SheetOption
              icon={KeyRound}
              title={say('Use an API key')}
              onPress={() => {
                const { id } = choosing
                setChoosing(null)
                afterDismissals(() => setKeying(id))
              }}
            />
          </SheetGroup>
        ) : null}
      </Sheet>
      <SheetSlot>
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
      </SheetSlot>
      <SheetSlot>
        {googling ? (
          <AntigravitySheet
            hostId={settings.computerId}
            accountId={googling}
            current={status.signIn?.[googling]?.detail}
            onDone={() => onSignedIn?.()}
            onClose={() => setGoogling(null)}
          />
        ) : null}
      </SheetSlot>

      <Sheet open={!!renaming} onClose={() => setRenaming(null)} title={say('Rename account')}>
        {renaming ? (
          <NameForm
            key={renaming}
            current={name}
            label={say('Account name (shown when account is hidden)')}
            placeholder={defaultNameOf(renaming)}
            maxLength={ACCOUNT_NAME_MAX}
            allowEmpty
            note={say(
              'Only how Ramu shows this account; its sign-in stays the same. Leave it empty to use the default name.',
            )}
            onSave={async (next) => {
              const trimmed = next.trim()
              const custom = accountCustomName(config, provider, renaming)
              if (!custom && trimmed === defaultNameOf(renaming)) {
                setRenaming(null)
                return
              }
              apply({ kind: 'rename', id: renaming, name: trimmed })
              setRenaming(null)
            }}
            onCancel={() => setRenaming(null)}
          />
        ) : null}
      </Sheet>
    </View>
  )
}
