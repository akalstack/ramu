import { useState } from 'react'
import { ChevronDown } from '@/icons'
import { Button } from '@/components/desktop-button'
import { cn } from 'cn'
import { SCREEN_NEXT_STEP_LABEL, type ScreenNextStep, type ScreenViewerProblem } from '@ramu/shared/screenViewerProblem'
import { t } from '../i18n'

/**
 * Why a computer or test device screen cannot be shown or used, with its one next step and, when the host said more,
 * a Details disclosure with its words. `center` fills an empty screen; `inline` sits under the controls or over a
 * picture.
 */
export function ScreenProblem({
  problem,
  onNext,
  steps,
  busy,
  layout = 'inline',
}: {
  problem: ScreenViewerProblem
  onNext(step: ScreenNextStep): void
  /** The steps this place can take; others show the message alone. */
  steps?: readonly ScreenNextStep[]
  busy?: boolean
  layout?: 'center' | 'inline'
}) {
  const [open, setOpen] = useState(false)
  const next = problem.next && (!steps || steps.includes(problem.next)) ? problem.next : null
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col gap-2 text-caption',
        layout === 'center' ? 'max-w-sm items-center text-center' : 'items-start',
      )}
    >
      <span className={layout === 'center' ? 'text-control text-foreground' : 'text-foreground'}>
        {t(problem.text)}
      </span>
      {(next || problem.detail) && (
        <div className="flex flex-wrap items-center gap-2">
          {next && (
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => onNext(next)}>
              {t(SCREEN_NEXT_STEP_LABEL[next])}
            </Button>
          )}
          {problem.detail && (
            <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
              {open ? t('Hide details') : t('Details')}
              <ChevronDown aria-hidden="true" className={open ? 'rotate-180' : undefined} />
            </Button>
          )}
        </div>
      )}
      {open && problem.detail && (
        <pre className="m-0 max-h-32 w-full overflow-y-auto rounded-(--radius-s) bg-fill p-2 text-left font-mono text-caption whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere] select-text">
          {problem.detail.slice(0, 2000)}
        </pre>
      )}
    </div>
  )
}
