import { cn } from 'cn'
import { useState } from 'react'
import type { InstalledPlugin } from '@ramu/shared/plugins'
import { Button } from '@/components/desktop-button'
import { Checkbox } from '@/components/desktop-checkbox'
import { Input } from '@/components/desktop-input'
import { InlineAction } from '@/components/inline-action'
import { Dropdown } from '../Menu'
import { t } from '../i18n'
import { invoke as onThisComputer } from '../ipc'
import { errorText } from '../lib/errors'
import { useSettingsInvoke } from '../settings/SettingsScope'
import { IdentityDropdown, IdentityName, useAccountIdentities } from '../settings/AccountIdentity'

const open = (url: string) => void onThisComputer('app.openExternal', url)

function Problem({ children }: { children: string }) {
  return (
    <p role="alert" className="m-0 text-caption text-bad">
      {children}
    </p>
  )
}

/** One credential slot on a plugin's card: paste a token, sign in, or see who it belongs to. */
/** Starts a plugin's account sign-in on its MCP connection and opens the service's page on this computer. */
export async function startAccountSignIn(
  invoke: (method: 'mcpConnectors.signIn', connectionId: string) => Promise<{ url: string } | null>,
  connectionId: string,
): Promise<boolean> {
  const started = await invoke('mcpConnectors.signIn', connectionId)
  if (started) open(started.url)
  return !!started
}

/**
 * A remote server's sign-in with the service's own account: the service's page opens in the browser and returns to
 * Ramu, with no key or client to paste. Signing out drops the tokens from the host credential store.
 */
export function AccountSignIn({
  account,
  viewOnly,
  onChanged,
}: {
  account: NonNullable<InstalledPlugin['accounts']>[number]
  viewOnly: boolean
  onChanged: () => void
}) {
  const invoke = useSettingsInvoke()
  const [busy, setBusy] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const connectionId = account.connectionId
  if (!connectionId) return null
  const act = async (run: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try {
      await run()
      onChanged()
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-col gap-1 border-t border-line pt-2.5">
      <div className="flex items-center gap-2 text-caption">
        <span className="min-w-0 flex-1 truncate">
          {account.signedIn
            ? t('{label}: signed in', { label: account.label })
            : waiting
              ? t('Finish signing in to {label} in your browser.', { label: account.label })
              : account.label}
        </span>
        {account.signedIn ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={viewOnly || busy}
            onClick={() => void act(() => invoke('mcpConnectors.disconnect', connectionId))}
          >
            {t('Sign out')}
          </Button>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            disabled={viewOnly || busy}
            onClick={() => void act(async () => setWaiting(await startAccountSignIn(invoke, connectionId)))}
          >
            {t('Sign in')}
          </Button>
        )}
      </div>
      {error && <Problem>{error}</Problem>}
    </div>
  )
}

export function Credential({
  plugin,
  slot,
  viewOnly,
  onChanged,
  onSignInStarted,
}: {
  plugin: InstalledPlugin
  slot: InstalledPlugin['credentials'][number]
  viewOnly: boolean
  onChanged: () => void
  /** The browser sign-in has opened: it finishes there, after this card may have closed. */
  onSignInStarted?: () => void
}) {
  const invoke = useSettingsInvoke()
  // With two or more identities, a value can be kept for one of them, splitting the slot.
  const { identities, identity } = useAccountIdentities()
  const declared = plugin.contents.credentials.find((entry) => entry.id === slot.id)
  const [token, setToken] = useState('')
  const [clientSecret, setClientSecret] = useState('')
  const [fields, setFields] = useState<Record<string, string>>({})
  const [sandbox, setSandbox] = useState(false)
  const [forIdentity, setForIdentity] = useState('')
  const [editing, setEditing] = useState(slot.state !== 'saved')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!declared) return null
  const act = async (run: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try {
      await run()
      setToken('')
      setClientSecret('')
      setFields({})
      setEditing(false)
      onChanged()
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(false)
    }
  }
  // Identities that could still keep their own value beside the one for every identity.
  const free = (identities ?? []).filter((entry) => !slot.identities.includes(entry.id))
  const split =
    slot.identities.length > 0 ? (
      <ul className="m-0 flex flex-col gap-0.5 p-0">
        {slot.identities.map((id) => (
          <li key={id} className="flex list-none items-center gap-2 text-caption">
            <span className="flex min-w-0 flex-1 items-center gap-2">
              <span className="truncate">{declared.label}</span>
              {(() => {
                const own = identity(id)
                return own ? <IdentityName identity={own} /> : null
              })()}
            </span>
            <Button
              size="sm"
              variant="ghost"
              disabled={viewOnly || busy}
              onClick={() => void act(() => invoke('plugins.removeCredential', plugin.id, slot.id, id))}
            >
              {t('Remove')}
            </Button>
          </li>
        ))}
      </ul>
    ) : null
  if (!editing && slot.state === 'saved')
    return (
      <>
        {split}
        <div className="flex items-center gap-2 text-caption">
          <span className="min-w-0 flex-1 truncate">
            {declared.label}: {slot.account}
          </span>
          {declared.kind === 'token' && free.length > 0 && (
            <Button
              size="sm"
              variant="ghost"
              disabled={viewOnly}
              onClick={() => {
                setForIdentity(free[0]!.id)
                setEditing(true)
              }}
            >
              {t('Add account')}
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            disabled={viewOnly}
            onClick={() => {
              setForIdentity('')
              setEditing(true)
            }}
          >
            {t('Replace')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={viewOnly || busy}
            onClick={() => void act(() => invoke('plugins.removeCredential', plugin.id, slot.id))}
          >
            {t('Remove')}
          </Button>
        </div>
      </>
    )
  return (
    <form
      className="flex flex-col gap-2 border-t border-line pt-2.5"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && slot.state === 'saved') {
          event.stopPropagation()
          setEditing(false)
        }
      }}
      onSubmit={(event) => {
        event.preventDefault()
        if (declared.kind === 'sign-in')
          void act(async () => {
            const { url } = await invoke('plugins.signIn', plugin.id, slot.id, {
              clientId: token.trim(),
              ...(declared.clientSecret ? { clientSecret: clientSecret.trim() } : {}),
              sandbox,
            })
            open(url)
            onSignInStarted?.()
          })
        else
          void act(() =>
            invoke('plugins.setCredential', plugin.id, slot.id, { token, fields }, forIdentity || undefined),
          ).then(() => setForIdentity(''))
      }}
    >
      <p className="m-0 text-caption text-muted-foreground">
        {declared.kind === 'sign-in'
          ? declared.clientSecret
            ? t('Sign in with your own client: paste its client id and secret, then finish in the browser.')
            : t('Sign in with your own client: paste its client id, then finish in the browser.')
          : t('Paste {label}. It stays in this computer’s credential store.', { label: declared.label })}
        {declared.scope ? ` ${t('Scope: {scope}', { scope: declared.scope })}` : ''}
        {declared.page && (
          <>
            {' '}
            <InlineAction onClick={() => open(declared.page!)}>
              {declared.kind === 'sign-in' ? t('Make a client') : t('Get one')}
            </InlineAction>
          </>
        )}
      </p>
      {/* Two columns only when there are two or more values to paste; a lone key takes the row. */}
      <div
        className={cn(
          'grid gap-2',
          (declared.kind === 'sign-in' ? !!declared.clientSecret : declared.fields.length > 0) && 'sm:grid-cols-2',
        )}
      >
        <Input
          type={declared.kind === 'sign-in' ? 'text' : 'password'}
          className="w-full"
          aria-label={declared.kind === 'sign-in' ? t('Client id') : declared.label}
          placeholder={declared.kind === 'sign-in' ? t('Client id') : declared.label}
          autoComplete="off"
          value={token}
          disabled={viewOnly || busy}
          onChange={(event) => setToken(event.target.value)}
        />
        {declared.kind === 'sign-in' && declared.clientSecret && (
          <Input
            type="password"
            className="w-full"
            aria-label={t('Client secret')}
            placeholder={t('Client secret')}
            autoComplete="off"
            value={clientSecret}
            disabled={viewOnly || busy}
            onChange={(event) => setClientSecret(event.target.value)}
          />
        )}
        {declared.kind === 'token' &&
          declared.fields.map((field) =>
            field.values ? (
              <Dropdown
                key={field.id}
                label={field.label}
                value={fields[field.id] ?? ''}
                options={field.values.map((value) => ({ value, label: value }))}
                onChange={(value) => setFields({ ...fields, [field.id]: value })}
              />
            ) : (
              <Input
                key={field.id}
                className="w-full"
                type={field.kind === 'secret' ? 'password' : 'text'}
                aria-label={field.label}
                placeholder={field.label}
                value={fields[field.id] ?? ''}
                disabled={viewOnly || busy}
                onChange={(event) => setFields({ ...fields, [field.id]: event.target.value })}
              />
            ),
          )}
      </div>
      {error && <Problem>{error}</Problem>}
      <div className="flex flex-wrap items-center gap-2">
        {/* A first value is for every identity; "For" appears when adding one for a single identity beside it. */}
        {declared.kind === 'token' && identities && slot.state === 'saved' && (
          <IdentityDropdown
            identities={identities}
            caption={t('For')}
            label={t('Which identity uses it')}
            value={forIdentity}
            onChange={setForIdentity}
          />
        )}
        {/* A plugin saved before sign-ins said whether they have a sandbox keeps offering it. */}
        {declared.kind === 'sign-in' && declared.sandbox !== false && (
          <label className="flex items-center gap-2 text-caption">
            <Checkbox checked={sandbox} onCheckedChange={(value) => setSandbox(value === true)} />
            {t('Sandbox')}
          </label>
        )}
        <span className="ml-auto flex items-center gap-1.5">
          {slot.state === 'saved' && (
            <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
              {t('Cancel')}
            </Button>
          )}
          <Button
            size="sm"
            type="submit"
            disabled={viewOnly || busy || !token.trim() || (!!declared.clientSecret && !clientSecret.trim())}
          >
            {declared.kind === 'sign-in' ? t('Sign in') : busy ? t('Checking…') : t('Save')}
          </Button>
        </span>
      </div>
    </form>
  )
}
