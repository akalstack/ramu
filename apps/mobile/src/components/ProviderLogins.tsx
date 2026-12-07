import { useState } from 'react'
import { Alert, Linking, Pressable, TextInput, View } from 'react-native'
import {
  accountDisplayName,
  changeLogins,
  onlyLoginOn,
  unnamedLogin,
  planName,
  providerAccountRows,
  type LoginChange,
  type ProviderAccount,
  type ProviderConfiguration,
  type ProviderStatus,
} from '@ramu/shared/providers/providers'
import { ArrowDown, ArrowUp, Ellipsis, ExternalLink, Pencil, Plus, Power, RefreshCw, Trash2, Undo2 } from '../icons'
import { useSay } from '../i18n'
import { correlationId } from '../runtime/correlationId'
import { useSetupCommand } from '../runtime/setupCommand'
import { useStore } from '../runtime/store'
import type { useHostSettings } from '../runtime/useHostSettings'
import { font, space, useTheme } from '../theme'
import { SheetGroup, SheetOption, useSheetInputStyle } from './SheetOptions'
import { Button, Divider, IconButton, Pill, Sheet, T, tap } from './ui'

/**
 * Providers whose login is a terminal command that shows a link and then a code to paste or type, so it can be finished
 * from the phone's browser. Cursor and Antigravity sign in through a browser on the host itself.
 */
const PHONE_SIGN_IN = new Set<ProviderStatus['provider']>(['claude-code', 'codex', 'opencode'])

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
  ]
}

/** The room between the menu button's edge and its dots, taken back so the dots line up with the switches. */
const MENU_INSET = 9

/** How long a sheet takes to close before another opens or an alert shows over it. */
const SHEET_GAP_MS = 300

/**
 * A provider's logins in the order they are tried, each with how it signs in and a menu to sign in again, rename,
 * reorder, turn off or remove it, as on the desktop. Signing in runs the provider's own login in a terminal on the
 * host, which the phone opens; API keys stay on the host, since they are secrets. Every change saves at once, with Undo.
 */
export function ProviderLogins({
  status,
  settings,
  disabled,
  onSignIn,
}: {
  status: ProviderStatus
  settings: ReturnType<typeof useHostSettings>
  disabled: boolean
  /** Told when a sign-in starts, so the list reads every login again once the person comes back. */
  onSignIn(): void
}) {
  const say = useSay()
  const store = useStore()
  const { c } = useTheme()
  const setup = useSetupCommand()
  const field = useSheetInputStyle()
  const [acting, setActing] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [name, setName] = useState('')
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
    },
  }
  const ids = providerAccountRows(config, provider)
  const on = (id: string) => (id === 'default' ? defaultOn : accounts.find((a) => a.id === id)?.enabled !== false)
  const inUse = changeLogins(config, provider, { kind: 'order', order: ids }).accountId
  const ready = settings.state.status === 'ready'
  const editable = ready && !disabled
  const phoneSignIn = PHONE_SIGN_IN.has(provider) && editable
  const defaultGone = !ids.includes('default')
  const apply = (change: LoginChange) => settings.setAll(loginEdits(config, provider, change))
  const signIn = (accountId: string, logins = accounts) => {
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
  const nameOf = (id: string) => {
    const shown = accountDisplayName(config, provider, id, status.signIn?.[id]?.email)
    return shown.name || unnamedLogin(shown, say, status.signIn?.[id]?.apiKey)
  }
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
                : `${say('Signed in')}${login.plan ? ` · ${planName(login.plan)}` : ''}`
        return (
          <View key={id}>
            {index ? <Divider /> : null}
            <View
              style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 56, paddingRight: space.m }}
            >
              <View style={{ flex: 1, gap: 3, paddingVertical: space.s, opacity: off ? 0.55 : 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                  <T size={font.control} numberOfLines={1} style={{ flexShrink: 1 }}>
                    {label}
                  </T>
                  {/* Which login new threads use, once there is more than one to choose from. */}
                  {ids.length > 1 && id === inUse ? <Pill tone="accent">{say('Used first')}</Pill> : null}
                </View>
                {state ? (
                  <T size={font.caption} tone={!off && login?.signedIn ? 'accent' : 'muted'} numberOfLines={1}>
                    {state}
                  </T>
                ) : null}
              </View>
              {phoneSignIn && !off && login && !login.signedIn ? (
                <Button kind="secondary" title={say('Sign in')} onPress={() => signIn(id)} />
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
      {phoneSignIn || (editable && defaultGone) ? <Divider /> : null}
      {phoneSignIn ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            tap()
            add()
          }}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.s,
            minHeight: 48,
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <Plus size={16} color={c.accent} strokeWidth={2} />
          <T size={font.control} tone="accent" weight="500">
            {say('Add account')}
          </T>
        </Pressable>
      ) : null}
      {editable && defaultGone ? (
        // The CLI's own login is not a new account, so it comes back as itself rather than through Add account.
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            tap()
            apply({ kind: 'restore-default' })
          }}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.s,
            minHeight: 48,
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <Undo2 size={16} color={c.accent} strokeWidth={2} />
          <T size={font.control} tone="accent" weight="500">
            {say(provider === 'antigravity' ? 'Add the default account back' : 'Add the default CLI account back')}
          </T>
        </Pressable>
      ) : null}

      <Sheet open={!!acting} onClose={() => setActing(null)} title={acting ? nameOf(acting) : undefined}>
        {acting ? (
          <>
            <SheetGroup>
              {phoneSignIn ? (
                <SheetOption
                  icon={RefreshCw}
                  title={actingLogin?.signedIn ? say('Switch login') : say('Sign in')}
                  help={say('Opens the provider’s sign-in in a terminal on the computer.')}
                  onPress={() => {
                    const id = acting
                    after(() => signIn(id))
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
              {acting !== 'default' ? (
                <SheetOption
                  icon={Pencil}
                  title={say('Rename')}
                  disabled={!editable}
                  onPress={() => {
                    const id = acting
                    after(() => {
                      setName(accounts.find((account) => account.id === id)?.name ?? '')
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

      <Sheet open={!!renaming} onClose={() => setRenaming(null)} title={say('Rename account')}>
        <View style={{ paddingHorizontal: space.l, gap: space.m }}>
          <TextInput
            value={name}
            onChangeText={setName}
            autoFocus
            maxLength={80}
            placeholder={renaming ? nameOf(renaming) : undefined}
            placeholderTextColor={c.muted}
            accessibilityLabel={say('Account name')}
            returnKeyType="done"
            onSubmitEditing={() => {
              if (renaming) apply({ kind: 'rename', id: renaming, name })
              setRenaming(null)
            }}
            style={field}
          />
          <T size={font.caption} tone="muted">
            {say('Leave it empty to name it by its sign-in email.')}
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
