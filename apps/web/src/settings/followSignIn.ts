import type { ProviderSignIn } from '@ramu/shared/providers/providers'

/** Waits before each re-read of a login that just signed in without saying who it is. */
export const SIGN_IN_FOLLOW_MS = [0, 1500, 3000, 6000]

/** A login that is signed in and named (or on a key, which has no person behind it) needs no more reads. */
export const signInSettled = (signIn: ProviderSignIn | undefined, needsIdentity = true) =>
  !signIn?.signedIn || !needsIdentity || !!signIn.apiKey || !!signIn.email || !!signIn.accountKey

/**
 * After a sign-in lands, shows it at once and keeps reading a few times with short waits until the login says who it
 * is: a CLI saves the credentials before the account's profile, so one early read shows a nameless login that never
 * updates. Resolves true when settled, false when still nameless after the last read, so the row can offer Retry.
 */
export async function followSignIn(
  read: () => Promise<ProviderSignIn | undefined>,
  apply: () => unknown,
  delays: readonly number[] = SIGN_IN_FOLLOW_MS,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  cancelled: () => boolean = () => false,
  /** False for providers whose CLI reports no email or id (OpenCode, Antigravity): signed in is then all there is to wait for. */
  needsIdentity = true,
): Promise<boolean> {
  for (const delay of delays) {
    if (delay) await sleep(delay)
    if (cancelled()) return true
    let signIn: ProviderSignIn | undefined
    try {
      signIn = await read()
    } catch {
      continue
    }
    await apply()
    if (signInSettled(signIn, needsIdentity)) return true
  }
  return false
}

/** Providers whose login reports who is behind it, and saves that a moment after the credentials. */
export const reportsIdentity = (provider: string) => provider === 'claude-code' || provider === 'codex'
