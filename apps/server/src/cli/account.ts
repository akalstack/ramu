// `ramu account`: sign this host in to the optional Ramu account.
import { spinner } from '@clack/prompts'
import { defineCommand } from 'citty'
import { HOST_SIGN_IN_ENDED, SIGN_IN_COPIED } from '@ramu/shared/account'
import { call, fail, interactive, leaf, sleep } from './shared'

type Status = {
  signedIn: boolean
  endedAt: number | null
  endedByCopy?: boolean
  user: { email: string } | null
  pendingSignIn: unknown
  backup: { account: boolean; github: boolean; lastBackupAt: number | null; error: string | null }
  listed: boolean
}

const login = leaf('account login', {
  meta: { name: 'login', description: 'Sign in with a code confirmed in any browser' },
  run: async () => {
    const started = await call<{ userCode: string; verificationUri: string; expiresAt: number }>('account.signIn')
    console.log(`Open ${started.verificationUri} on any device, sign in, and check the code ${started.userCode}.`)
    const progress = interactive() ? spinner() : null
    progress?.start('Waiting for the sign-in')
    for (;;) {
      await sleep(3000)
      const status = await call<Status>('account.status')
      if (status.signedIn) {
        progress?.stop(`Signed in as ${status.user?.email}.`)
        if (!progress) console.log(`Signed in as ${status.user?.email}.`)
        return
      }
      if (!status.pendingSignIn) {
        progress?.error('The sign-in expired or was denied.')
        fail('The sign-in expired or was denied. Run ramu account login again.')
      }
    }
  },
})

const logout = leaf('account logout', {
  meta: { name: 'logout', description: 'Sign this host out' },
  run: async () => {
    await call('account.signOut')
    console.log('Signed out. This host’s copy of the backup key is gone; your other devices keep theirs.')
  },
})

const status = leaf('account status', {
  meta: { name: 'status', description: 'Who is signed in, and backups (the default)' },
  args: { json: { type: 'boolean', description: 'Print JSON' } },
  run: async ({ args }) => {
    const current = await call<Status>('account.status')
    if (args.json) {
      console.log(JSON.stringify(current, null, 2))
      return
    }
    console.log(
      current.signedIn
        ? `Signed in as ${current.user?.email}`
        : current.endedAt
          ? `The Ramu account signed this host out on ${new Date(current.endedAt).toLocaleString()} (ramu account login). ${current.endedByCopy ? `${SIGN_IN_COPIED} ` : ''}${HOST_SIGN_IN_ENDED}`
          : 'Not signed in (ramu account login)',
    )
    const backup = current.backup
    const where = [backup.account ? 'Ramu account' : null, backup.github ? 'your GitHub' : null].filter(Boolean)
    console.log(
      `Backup: ${where.join(' and ') || 'off'}${backup.lastBackupAt ? `, last ${new Date(backup.lastBackupAt).toLocaleString()}` : ''}${backup.error ? ` (${backup.error})` : ''}`,
    )
    console.log(`Listed in Your hosts: ${current.listed ? 'yes' : 'no'}`)
  },
})

export const accountCommand = defineCommand({
  meta: { name: 'account', description: 'Sign this host in to the optional Ramu account' },
  default: 'status',
  subCommands: { login, logout, status },
})
