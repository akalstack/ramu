import { cn } from 'cn'
import { useState } from 'react'
import type { InstalledConnector } from '@ramu/shared/builtInConnectors'
import { Button } from '@/components/desktop-button'
import { Input } from '@/components/desktop-input'
import { InlineAction } from '@/components/inline-action'
import { t } from '../i18n'
import { invoke as onThisComputer } from '../ipc'
import { errorText } from '../lib/errors'
import { useSettingsInvoke } from '../settings/SettingsScope'
import { useHost } from '../workspace/HostProvider'
import { finishSignInFrom, PasteSignInAddress } from './PasteSignInAddress'
import { IdentityDropdown, IdentityName, useAccountIdentities } from '../settings/AccountIdentity'

const open = (url: string) => void onThisComputer('app.openExternal', url)

function Problem({ children }: { children: string }) {
  return (
    <p role="alert" className="m-0 text-caption text-bad">
      {children}
    </p>
  )
}

/** Starts a connector's account sign-in on its MCP connection and opens the service's page on this computer. */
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
  onChanged,
}: {
  account: InstalledConnector['accounts'][number]
  onChanged: () => void
}) {
  const invoke = useSettingsInvoke()
  const { isLocal } = useHost()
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
            disabled={busy}
            onClick={() => void act(() => invoke('mcpConnectors.disconnect', connectionId))}
          >
            {t('Sign out')}
          </Button>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => void act(async () => setWaiting(await startAccountSignIn(invoke, connectionId)))}
          >
            {t('Sign in')}
          </Button>
        )}
      </div>
      {!isLocal && waiting && !account.signedIn && (
        <PasteSignInAddress onSubmit={(address) => void act(() => finishSignInFrom(invoke, connectionId, address))} />
      )}
      {error && <Problem>{error}</Problem>}
    </div>
  )
}

/** One key or sign-in on a connector's card: paste a token, sign in with your own client, or see whose it is. */
export function ConnectorCredential({
  connector,
  slot,
  failure,
  onChanged,
  onSignInStarted,
}: {
  connector: InstalledConnector
  slot: InstalledConnector['credentials'][number]
  /** Why the host's last browser sign-in for this slot failed, which it reports after the browser comes back. */
  failure: string | null
  onChanged: () => void
  /** The browser sign-in has opened: it finishes there, after this card may have closed. */
  onSignInStarted: () => void
}) {
  const invoke = useSettingsInvoke()
  const { isLocal } = useHost()
  // With two or more identities, a value can be kept for one of them, splitting the slot.
  const { identities, identity } = useAccountIdentities()
  const declared = connector.slots.find((entry) => entry.id === slot.id)
  const [token, setToken] = useState('')
  const [clientSecret, setClientSecret] = useState('')
  const [fields, setFields] = useState<Record<string, string>>({})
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
  const problem = error ?? failure
  // Identities that could still keep their own value beside the one for every identity.
  const free = (identities ?? []).filter((entry) => !slot.identities.includes(entry.id))
  const split =
    slot.identities.length > 0 ? (
      <ul className="m-0 flex flex-col gap-0.5 p-0">
        {slot.identities.map((id) => {
          const own = identity(id)
          return (
            <li key={id} className="flex list-none items-center gap-2 text-caption">
              <span className="flex min-w-0 flex-1 items-center gap-2">
                <span className="truncate">{declared.label}</span>
                {own && <IdentityName identity={own} />}
              </span>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => void act(() => invoke('connectors.removeCredential', connector.id, slot.id, id))}
              >
                {t('Remove')}
              </Button>
            </li>
          )
        })}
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
          {declared.kind === 'token' && free[0] && (
            <Button
              size="sm"
              variant="ghost"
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
            disabled={busy}
            onClick={() => void act(() => invoke('connectors.removeCredential', connector.id, slot.id))}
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
            const { url } = await invoke('connectors.signIn', connector.id, slot.id, {
              clientId: token.trim(),
              ...(declared.clientSecret ? { clientSecret: clientSecret.trim() } : {}),
            })
            open(url)
            onSignInStarted()
          })
        else
          void act(() =>
            invoke('connectors.setCredential', connector.id, slot.id, { token, fields }, forIdentity || undefined),
          ).then(() => setForIdentity(''))
      }}
    >
      {declared.kind === 'sign-in' && !isLocal && (
        <p role="note" className="m-0 text-caption text-muted-foreground">
          {t(
            'This sign-in can only return to the computer it is saved on. Open Customize on that computer to sign in.',
          )}
        </p>
      )}
      <p className="m-0 text-caption text-muted-foreground">
        {declared.kind === 'sign-in'
          ? declared.clientSecret
            ? t('Sign in with your own client: paste its client id and secret, then finish in the browser.')
            : t('Sign in with your own client: paste its client id, then finish in the browser.')
          : isLocal
            ? t('Paste {label}. It stays in this computer’s credential store.', { label: declared.label })
            : t('Paste {label}. It stays in that computer’s credential store.', { label: declared.label })}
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
          disabled={busy}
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
            disabled={busy}
            onChange={(event) => setClientSecret(event.target.value)}
          />
        )}
        {declared.kind === 'token' &&
          declared.fields.map((field) => (
            <Input
              key={field.id}
              className="w-full"
              aria-label={field.label}
              placeholder={field.label}
              value={fields[field.id] ?? ''}
              disabled={busy}
              onChange={(event) => setFields({ ...fields, [field.id]: event.target.value })}
            />
          ))}
      </div>
      {problem && <Problem>{problem}</Problem>}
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
        <span className="ml-auto flex items-center gap-1.5">
          {slot.state === 'saved' && (
            <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
              {t('Cancel')}
            </Button>
          )}
          <Button
            size="sm"
            type="submit"
            disabled={
              busy ||
              (declared.kind === 'sign-in' && !isLocal) ||
              !token.trim() ||
              (!!declared.clientSecret && !clientSecret.trim())
            }
          >
            {declared.kind === 'sign-in' ? t('Sign in') : busy ? t('Checking…') : t('Save')}
          </Button>
        </span>
      </div>
    </form>
  )
}
