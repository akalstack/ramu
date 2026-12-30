import { useState } from 'react'
import type { McpConnectorConnection, McpConnectorManagement } from '@ramu/shared/mcp'
import { accountKey } from '@ramu/shared/identities'
import { Button } from '@/components/desktop-button'
import { Dialog } from '../Menu'
import { t, useLanguage } from '../i18n'
import {
  AccountIdentityPicker,
  IdentityDropdown,
  IdentityName,
  useAccountIdentities,
} from '../settings/AccountIdentity'
import { revocationNotice } from '@ramu/shared/mcpRevocation'
import { useHost } from '../workspace/HostProvider'
import { useHostLogins } from './hostLogins'

type Entry = McpConnectorManagement['connections'][number]

/**
 * The accounts a server is signed in with: which identity uses it, another identity's own account on the same server,
 * and signing out of it.
 */
export function ServerAccounts({
  entry,
  entries,
  disabled,
  onAct,
  onSignIn,
}: {
  entry: Entry
  entries: Entry[]
  disabled: boolean
  onAct: (work: () => Promise<unknown>) => void
  onSignIn: (connection: McpConnectorConnection) => void
}) {
  useLanguage()
  const { invoke } = useHost()
  const loginsFor = useHostLogins()
  const { identities, identity } = useAccountIdentities()
  const [adding, setAdding] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const { connection } = entry
  const own = entries.filter((other) => other.connection.split?.base === connection.id)
  const free = (identities ?? []).filter((item) => !own.some((other) => other.connection.split?.identityId === item.id))
  const refs =
    connection.transport.type === 'http' ? connection.transport.headerSecretRefs : connection.transport.envSecretRefs
  const signedIn = Object.keys(refs).length > 0
  const hasSignIn = connection.transport.type === 'http' && 'mcp-oauth' in refs
  const disconnect = (id: string) => {
    setNotice(null)
    onAct(async () => setNotice(revocationNotice(await invoke('mcpConnectors.disconnect', id))))
  }
  if (!identities && !signedIn && !notice) return null
  return (
    <section
      aria-label={t('Accounts')}
      className="flex min-w-0 flex-col gap-1.5 rounded-(--radius-row) px-2.5 py-2 shadow-[inset_0_0_0_1px_var(--line)]"
    >
      <div className="flex min-h-6 items-center gap-2">
        <span className="min-w-0 flex-1 text-control text-foreground">{t('Accounts')}</span>
        <AccountIdentityPicker
          accountKey={accountKey('mcp', connection.id)}
          name={connection.name}
          disabled={disabled}
        />
        {hasSignIn && (
          <Button size="sm" variant="ghost" disabled={disabled} onClick={() => onSignIn(connection)}>
            {t('Sign in again')}
          </Button>
        )}
        {signedIn && (
          <Button size="sm" variant="ghost" disabled={disabled} onClick={() => disconnect(connection.id)}>
            {t('Disconnect')}
          </Button>
        )}
      </div>
      {hasSignIn && entry.status !== 'sign-in-required' && (
        <p className="m-0 text-caption text-(--text-3)">{t('Signed in')}</p>
      )}
      {own.map((other) => {
        const who = identity(other.connection.split?.identityId)
        const needsSignIn = other.status === 'sign-in-required' || other.status === 'insufficient-permission'
        return (
          <div key={other.connection.id} className="flex min-h-6 items-center gap-1.5">
            <span className="min-w-0 flex-1 truncate">
              {who ? <IdentityName identity={who} /> : other.connection.name}
            </span>
            {other.connection.transport.type === 'http' && (needsSignIn || !other.granted?.length) && (
              <Button size="sm" variant="outline" disabled={disabled} onClick={() => onSignIn(other.connection)}>
                {t('Sign in')}
              </Button>
            )}
            {!needsSignIn && !other.granted?.length && (
              <Button
                size="sm"
                variant="ghost"
                disabled={disabled}
                onClick={() =>
                  onAct(async () =>
                    invoke('mcpConnectors.turnOn', other.connection.id, await loginsFor(other.connection)),
                  )
                }
              >
                {t('Turn on')}
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              className="hover:text-bad"
              disabled={disabled}
              onClick={() => onAct(() => invoke('mcpConnectors.remove', other.connection.id))}
            >
              {t('Remove')}
            </Button>
          </div>
        )
      })}
      {free.length > 0 && (
        <div>
          <Button size="sm" variant="ghost" disabled={disabled} onClick={() => setAdding(free[0]!.id)}>
            {t('Add account')}
          </Button>
        </div>
      )}
      {notice && (
        <p role="status" className="m-0 text-caption text-muted-foreground">
          {t(notice)}
        </p>
      )}
      {adding && (
        <Dialog
          title={t('Add a {0} account', { 0: connection.name })}
          confirmLabel={t('Add account')}
          onCancel={() => setAdding(null)}
          onConfirm={() => {
            setAdding(null)
            onAct(() => invoke('mcpConnectors.splitForIdentity', connection.id, adding))
          }}
        >
          <IdentityDropdown
            identities={free}
            everyIdentity={false}
            caption={t('For')}
            label={t('Which identity uses it')}
            value={adding}
            onChange={setAdding}
          />
        </Dialog>
      )}
    </section>
  )
}
