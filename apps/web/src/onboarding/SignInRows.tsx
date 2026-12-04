import { useState } from 'react'
import { UserRound } from '@/icons'
import { Button } from '@/components/desktop-button'
import { Switch } from '@/components/ui/switch'
import { invoke } from '../ipc'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import { AccountAvatar, useOwnAccount } from '../settings/AccountProfile'
import { Group, Row } from './parts'

/**
 * The optional Ramu account, offered where setup is about reaching this host from other devices: signing in opens
 * the sign-in page straight away, and once signed in one switch lists the host so those devices connect without a
 * code. Nothing shows for a host whose account this device may not read.
 */
export function AccountSignIn({ onError }: { onError(message: string): void }) {
  const account = useOwnAccount()
  const [busy, setBusy] = useState(false)
  if (!account) return null
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true)
    onError('')
    try {
      await work()
    } catch (e) {
      onError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const pending = account.pendingSignIn
  const user = account.signedIn ? account.user : null
  if (user)
    return (
      <Group>
        <Row
          title={
            <>
              <AccountAvatar user={user} size={20} />
              {user.name || user.email}
            </>
          }
          help={t('Signed in to your Ramu account. Turn on backups in Settings › Accounts and providers.')}
        />
        <Row
          title={t('Let my signed-in devices connect')}
          help={t(
            'Your phone and other computers signed in to this account connect with full access, without a code. Change the access in Settings › Hosts and phones.',
          )}
        >
          <Switch
            aria-label={t('Let my signed-in devices connect')}
            checked={account.listed}
            disabled={busy}
            onCheckedChange={(checked) => void run(() => invoke('account.setListed', checked))}
          />
        </Row>
      </Group>
    )
  if (pending)
    return (
      <Group>
        <Row
          title={t('Code: {code}', { code: pending.userCode })}
          help={t('Sign in with GitHub, Google or a passkey, check the code matches and choose Approve.')}
        >
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void invoke('app.openExternal', pending.verificationUri)}
          >
            {t('Open the sign-in page')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => void run(() => invoke('account.cancelSignIn'))}
          >
            {t('Cancel')}
          </Button>
        </Row>
      </Group>
    )
  return (
    <Group>
      <Row
        title={
          <>
            <UserRound size={15} className="text-muted-foreground" />
            {t('Ramu account')}
          </>
        }
        help={t(
          'Optional and free. Sign in so your signed-in phone and computers connect without a code, and to back up your settings.',
        )}
      >
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const started = await invoke('account.signIn')
              await invoke('app.openExternal', started.verificationUri)
            })
          }
        >
          {t('Sign in')}
        </Button>
      </Row>
    </Group>
  )
}
