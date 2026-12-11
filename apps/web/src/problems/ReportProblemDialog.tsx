import { useEffect, useState } from 'react'
import {
  PROBLEM_CATEGORIES,
  PROBLEM_CATEGORY_LABEL,
  PROBLEM_NOTE_MAX,
  problemBrief,
  type ProblemCategory,
} from '@ramu/shared/problems'
import { Checkbox } from '@/components/desktop-checkbox'
import { Input } from '@/components/desktop-input'
import { ChoiceChip, ChoiceChips } from '@/components/choice-group'
import { notify } from '@/components/app-toaster'
import { Dialog } from '../Menu'
import { t, useLanguage } from '../i18n'
import { copyText, invoke, invokerFor } from '../ipc'
import { errorText } from '../lib/errors'
import { notifyError } from '../chat/Notifications'
import { TOAST_MS } from '../chat/notificationCenter'
import { desktopClient, type ReportTarget } from './reportProblem'

type Shot = { data: string; type: 'image/jpeg' }

/** Two frames, so the menu or palette that opened the report has gone from the window before it is captured. */
const afterPaint = () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))

/** Copies a problem's markdown brief, read from the host that keeps it. */
export async function copyProblemBrief(call: ReturnType<typeof invokerFor>, id: string) {
  await copyText(problemBrief(await call('problems.read', id)))
}

/**
 * Report a problem: a one-line note, a category and the window's picture, sent with Enter. The host adds its diagnostics
 * and keeps it in its problem log; nothing is uploaded. Opened from the palette, the Help menu and a thread's menu.
 */
export function ProblemReporter() {
  useLanguage()
  const [target, setTarget] = useState<ReportTarget | null>(null)
  const [shot, setShot] = useState<Shot | null>(null)
  useEffect(() => {
    const open = (event: Event) => {
      const detail = (event as CustomEvent<ReportTarget>).detail ?? {}
      void afterPaint()
        .then(() => invoke('app.captureWindow'))
        .then(
          (picture) => setShot(picture),
          () => setShot(null),
        )
        .finally(() => setTarget(detail))
    }
    window.addEventListener('ramu:report-problem', open)
    return () => window.removeEventListener('ramu:report-problem', open)
  }, [])
  if (!target) return null
  return (
    <ReportForm
      key={`${target.hostId}:${target.taskId}`}
      target={target}
      shot={shot}
      onClose={() => {
        setTarget(null)
        setShot(null)
      }}
    />
  )
}

function ReportForm({ target, shot, onClose }: { target: ReportTarget; shot: Shot | null; onClose: () => void }) {
  const [note, setNote] = useState('')
  const [category, setCategory] = useState<ProblemCategory>(target.taskId ? 'stuck-thread' : 'other')
  const [attachShot, setAttachShot] = useState(true)
  const [attachThread, setAttachThread] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const call = target.hostId ? invokerFor(target.hostId) : invoke
  const ready = !!note.trim() && !busy

  const send = async () => {
    if (!ready) return
    setBusy(true)
    setError(null)
    try {
      const entry = await call('problems.report', {
        note: note.trim(),
        category,
        ...(target.taskId && attachThread ? { threadId: target.taskId } : {}),
        ...(shot && attachShot ? { screenshot: shot } : {}),
        client: await desktopClient(),
      })
      onClose()
      notify.add({
        timeout: TOAST_MS.info,
        title: t('Problem reported'),
        description: t('Kept on this host with its diagnostics, in Settings › About › Diagnostics.'),
        actionProps: {
          children: t('Copy for an agent'),
          onClick: () => void copyProblemBrief(call, entry.id).catch((reason) => notifyError(errorText(reason))),
        },
      })
    } catch (reason) {
      setError(errorText(reason))
      setBusy(false)
    }
  }

  return (
    <Dialog
      title={t('Report a problem')}
      confirmLabel={t('Report')}
      confirmDisabled={!ready}
      busy={busy}
      error={error}
      onConfirm={() => void send()}
      onCancel={onClose}
    >
      <Input
        autoFocus
        value={note}
        maxLength={PROBLEM_NOTE_MAX}
        aria-label={t('What went wrong?')}
        placeholder={t('What went wrong?')}
        onChange={(event) => setNote(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault()
            void send()
          }
        }}
      />
      <ChoiceChips
        size="sm"
        aria-label={t('Category')}
        value={[category]}
        onValueChange={(values) => values[0] && setCategory(values[0] as ProblemCategory)}
      >
        {PROBLEM_CATEGORIES.map((entry) => (
          <ChoiceChip key={entry} value={entry}>
            {t(PROBLEM_CATEGORY_LABEL[entry])}
          </ChoiceChip>
        ))}
      </ChoiceChips>
      <div className="flex flex-col gap-1.5">
        {target.taskId && (
          <label className="flex min-w-0 items-center gap-2 text-control">
            <Checkbox checked={attachThread} onCheckedChange={(checked) => setAttachThread(checked === true)} />
            <span className="truncate">
              {t('Attach “{0}” and its last turn', { 0: target.title ?? t('this thread') })}
            </span>
          </label>
        )}
        {shot && (
          <label className="flex items-center gap-2 text-control">
            <Checkbox checked={attachShot} onCheckedChange={(checked) => setAttachShot(checked === true)} />
            <span className="flex-1">{t('Attach a picture of the window')}</span>
            <img
              src={`data:${shot.type};base64,${shot.data}`}
              alt=""
              className="h-9 w-16 flex-none rounded-(--radius-s) border border-border object-cover"
            />
          </label>
        )}
      </div>
      <p className="m-0 text-caption text-muted-foreground">
        {t(
          'Versions, logs, resources, disk use and running threads are attached, with secrets removed. It stays on this host; nothing is uploaded.',
        )}
      </p>
    </Dialog>
  )
}
