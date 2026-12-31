import { useEffect, useState } from 'react'
import type { NetworkStatus } from '@ramu/shared/types'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/dialog'
import { Button } from '@/components/desktop-button'
import { Dropdown } from '../Menu'
import { invoke, invokeOn, ramu } from '../ipc'
import { errorText } from '../lib/errors'
import { LOCAL_HOST } from '../hosts'
import { notify } from '@/components/app-toaster'
import { t, useLanguage } from '../i18n'

type Request = NetworkStatus['requests'][number]

const countdown = (expiresAt: number, now: number) => {
  const left = Math.max(0, Math.round((expiresAt - now) / 1000))
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`
}

const REVIEW = 'ramu:pairing-review'
/** Opens a waiting request of any host the person may manage, with its number, from Needs you. */
export const reviewPairing = (host: string, requestId: string) =>
  window.dispatchEvent(new CustomEvent(REVIEW, { detail: { host, requestId } }))

/**
 * A nearby device asking to pair with this host. It interrupts on purpose: the person compares a six-digit number
 * with the other screen and decides, and the request lapses in a few minutes. It opens by itself for this window's own
 * host, and for any host from {@link reviewPairing}, where closing it leaves the request waiting.
 */
export function PairingRequestDialog() {
  useLanguage()
  const [requests, setRequests] = useState<Request[]>([])
  const [role, setRole] = useState<'owner' | 'viewer'>('owner')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    let alive = true
    void Promise.resolve(invoke('network.status')).then(
      (status) => alive && setRequests(status.requests ?? []),
      () => {},
    )
    const off = ramu.on('pairing:requests', ({ requests: next }) => setRequests(next))
    return () => {
      alive = false
      off()
    }
  }, [])
  const [reviewed, setReviewed] = useState<{ host: string; request: Request } | null>(null)
  useEffect(() => {
    const review = (event: Event) => {
      const { host, requestId } = (event as CustomEvent<{ host: string; requestId: string }>).detail
      void Promise.resolve(invokeOn(host, 'network.status')).then(
        (status) => {
          const found = status.requests?.find((entry) => entry.id === requestId)
          setNow(Date.now())
          if (found) setReviewed({ host, request: found })
          else notify.add({ type: 'error', title: t('That request expired. Ask the device to try again.') })
        },
        (reason) => notify.add({ type: 'error', title: errorText(reason) }),
      )
    }
    window.addEventListener(REVIEW, review)
    return () => window.removeEventListener(REVIEW, review)
  }, [])
  const own = requests.find((entry) => entry.expiresAt > now)
  const elsewhere = !own && reviewed && reviewed.request.expiresAt > now ? reviewed : null
  const request = own ?? elsewhere?.request
  const requestId = request?.id
  useEffect(() => {
    setRole('owner')
    setError(null)
    setBusy(false)
    setNow(Date.now())
  }, [requestId])
  useEffect(() => {
    if (!requestId) return
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [requestId])
  if (!request) return null
  const answer = (allow: boolean) => {
    setBusy(true)
    setError(null)
    const host = elsewhere?.host ?? LOCAL_HOST
    const done = allow
      ? invokeOn(host, 'network.approveRequest', request.id, role, request.kind === 'host')
      : invokeOn(host, 'network.denyRequest', request.id)
    void Promise.resolve(done).then(
      () => {
        setRequests((current) => current.filter((entry) => entry.id !== request.id))
        setReviewed(null)
      },
      (e) => {
        setBusy(false)
        setError(errorText(e))
      },
    )
  }
  const name = request.name || t('A device')
  const host = request.kind === 'host'
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        // Dismissing an unexpected request is a no.
        if (open || busy) return
        if (elsewhere) setReviewed(null)
        else answer(false)
      }}
    >
      <DialogContent className="sm:max-w-[440px]" aria-describedby="pairing-request-help">
        <DialogHeader>
          <DialogTitle>{t(host ? '{0} wants its agents to work here' : '{0} wants to pair', { 0: name })}</DialogTitle>
          <DialogDescription id="pairing-request-help">
            {request.viaAccount
              ? t('Asked through your Ramu account. Allow it only if you just started this and it shows this number.')
              : t('Allow it only if it shows this number. From {0}.', { 0: request.address })}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col items-center gap-2 py-2">
          <PairingCode code={request.code} />
          <div className="muted text-muted-foreground small text-caption">
            {t('Expires in {0}', { 0: countdown(request.expiresAt, now) })}
          </div>
        </div>
        {host ? (
          <p className="m-0 text-caption text-muted-foreground">
            {t(
              'Its agents could start threads here, up to the access you set for it, and read a thread here when given its link. They can’t list your threads or read your files.',
            )}
          </p>
        ) : (
          <Dropdown
            label={t('Device access')}
            value={role}
            options={[
              { value: 'owner', label: t('Full access') },
              { value: 'viewer', label: t('View threads and answer requests') },
            ]}
            onChange={(value) => setRole(value as 'owner' | 'viewer')}
          />
        )}
        {error && (
          <p className="text-bad small text-caption" role="alert">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={() => answer(false)}>
            {t(host ? 'Don’t allow' : 'Don’t pair')}
          </Button>
          <Button disabled={busy} onClick={() => answer(true)}>
            {t(host ? 'Allow' : 'Pair')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** One cell per character, so the code is compared a character at a time against the other screen. */
export function PairingCode({ code }: { code: string }) {
  return (
    <div className="flex flex-wrap justify-center gap-3" aria-live="polite">
      <span className="sr-only">{code}</span>
      {code.split(/[\s-]+/).map((group, index) => (
        <span key={index} className="flex gap-1" aria-hidden="true">
          {[...group].map((character, at) => (
            <span
              key={at}
              className="grid h-11 w-9 place-items-center rounded-(--radius-s) border border-border bg-raised font-mono text-[22px] font-semibold"
            >
              {character}
            </span>
          ))}
        </span>
      ))}
    </div>
  )
}
