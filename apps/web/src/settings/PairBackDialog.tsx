import { useEffect, useRef, useState } from 'react'
import type { PairBackInvite } from '@ramu/shared/types'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/desktop-button'
import { notify } from '@/components/app-toaster'
import { TOAST_MS } from '../chat/notificationCenter'
import { invoke, ramu } from '../ipc'
import { errorText } from '../lib/errors'
import { t, useLanguage } from '../i18n'

/**
 * A computer paired with this host invites it to connect back, so each can open the other. Only a computer with full
 * access here can invite, and it can already do anything here, so asking the person here would protect nothing: this
 * computer connects on its own with the code that computer made, over the first of its addresses that works. A dialog
 * shows only when connecting fails; closing it asks again next time Ramu opens, until the code lapses.
 */
export function PairBackDialog() {
  useLanguage()
  const [invites, setInvites] = useState<PairBackInvite[]>([])
  const [later, setLater] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    void Promise.resolve(invoke('network.pairBackInvites')).then(
      (next) => alive && setInvites(next ?? []),
      () => {},
    )
    const off = ramu.on('pairBack:invites', ({ invites: next }) => setInvites(next))
    return () => {
      alive = false
      off()
    }
  }, [])
  const invite = invites.find((entry) => !later.includes(entry.id) && entry.expiresAt > Date.now())
  const tried = useRef(new Set<string>())
  const dismiss = (answered: PairBackInvite) => {
    setInvites((current) => current.filter((entry) => entry.id !== answered.id))
    void Promise.resolve(invoke('network.dismissPairBack', answered.id)).catch(() => {})
  }
  const connect = async (answering: PairBackInvite) => {
    setBusy(true)
    let failure: unknown = null
    for (const url of answering.urls) {
      try {
        await invoke('computers.pair', url, answering.code, answering.name)
        dismiss(answering)
        setBusy(false)
        notify.add({
          type: 'success',
          title: t('Connected to {0}. It is under Hosts you use.', { 0: answering.name }),
          timeout: TOAST_MS.success,
        })
        return
      } catch (reason) {
        failure = reason
      }
    }
    setBusy(false)
    setError(errorText(failure))
  }
  const inviteId = invite?.id
  useEffect(() => {
    if (!invite || tried.current.has(invite.id)) return
    tried.current.add(invite.id)
    setError(null)
    void connect(invite)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- connects once per invitation
  }, [inviteId])
  // While the first try runs, or after it worked, nothing needs the person here.
  if (!invite || !error) return null
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && setLater((ids) => [...ids, invite.id])}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('Couldn’t connect to {0}', { 0: invite.name })}</DialogTitle>
          <DialogDescription>
            {t(
              '{0} invited this computer to connect back, so you can open its threads, files and terminals from here too. Check that {0} is on and reachable, then try again.',
              { 0: invite.name },
            )}
          </DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="m-0 text-caption text-bad">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="secondary" disabled={busy} onClick={() => dismiss(invite)}>
            {t('Not now')}
          </Button>
          <Button variant="default" disabled={busy} onClick={() => void connect(invite)}>
            {busy ? t('Connecting…') : t('Try again')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
