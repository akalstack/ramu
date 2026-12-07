import { useEffect, useState } from 'react'
import {
  FINISH_LINES,
  FINISH_LINE_LABEL,
  reachableFinishLines,
  shipExplanation,
  shipOptionRow,
  shipOptionsFor,
  type FinishLine,
  type ShipOptions,
} from '@ramu/shared/ship'
import { fullSuiteChoices, type FullSuitePlace } from '@ramu/shared/landing'
import type { ShipProjectStatus } from '@ramu/shared/types/ship'
import { Switch } from '@/components/ui/switch'
import { Button } from '@/components/desktop-button'
import { Dropdown } from '../Menu'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { useHost } from '../workspace/HostProvider'

const SUGGESTED = 'suggested'

/**
 * A project's delivery, on its Live card and its project menu: where shipping stops, whether Ramu ships each finished
 * thread by itself, and what it may do on the way. Ramu suggests a finish line from the repository, and a limit
 * committed in the repository's `ramu.json` keeps later lines out of reach. A project nobody chose for yet offers
 * Ramu's recommendation once.
 */
export function ShipSection({ projectId }: { projectId: string }) {
  useLanguage()
  const host = useHost()
  const [status, setStatus] = useState<ShipProjectStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let current = true
    host.invoke('ship.project', projectId).then(
      (value) => current && setStatus(value),
      (reason) => current && setError(errorText(reason)),
    )
    return () => {
      current = false
    }
  }, [host, projectId])
  const choose = async (value: string) => {
    setBusy(true)
    setError(null)
    try {
      setStatus(await host.invoke('ship.setFinishLine', projectId, value === SUGGESTED ? null : (value as FinishLine)))
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      setBusy(false)
    }
  }
  const confirm = async (delivery: { finishLine: FinishLine; options: Partial<ShipOptions> } | null) => {
    setBusy(true)
    setError(null)
    try {
      setStatus(await host.invoke('ship.setDelivery', projectId, delivery))
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      setBusy(false)
    }
  }
  const setOption = async (option: keyof ShipOptions, on: boolean) => {
    setBusy(true)
    setError(null)
    try {
      setStatus(await host.invoke('ship.setOptions', projectId, { [option]: on }))
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      setBusy(false)
    }
  }
  const setFullSuite = async (place: FullSuitePlace | null) => {
    setBusy(true)
    setError(null)
    try {
      setStatus(await host.invoke('ship.setFullSuite', projectId, place))
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      setBusy(false)
    }
  }
  if (!status && !error) return null
  const reachable = status ? reachableFinishLines(status) : []
  const suite = status ? fullSuiteChoices(status, t) : null
  return (
    <section aria-label={t('Ship')} className="flex flex-col gap-2">
      {status && (
        <>
          {!status.decided && (
            <div className="flex flex-col gap-1.5 rounded-(--radius-s) bg-fill p-2">
              <p className="m-0 text-caption">
                {t('Recommended: {0}, shipped when a thread finishes.', {
                  0: t(FINISH_LINE_LABEL[status.recommended.finishLine]),
                })}{' '}
                <span className="text-muted-foreground">{t(status.recommended.reason)}</span>
              </p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="default"
                  disabled={busy}
                  onClick={() =>
                    void confirm({ finishLine: status.recommended.finishLine, options: status.recommended.options })
                  }
                >
                  {t('Use recommended')}
                </Button>
                <Button size="sm" disabled={busy} onClick={() => void confirm(null)}>
                  {t('Keep as is')}
                </Button>
              </div>
            </div>
          )}
          <div className="flex items-center gap-2">
            <span className="flex-1 text-caption text-muted-foreground">{t('Finish line')}</span>
            <Dropdown
              label={t('Finish line')}
              disabled={busy}
              value={status.chosen ?? SUGGESTED}
              onChange={(value) => void choose(value)}
              options={[
                {
                  value: SUGGESTED,
                  label: t('Suggested: {0}', { 0: t(FINISH_LINE_LABEL[status.suggested]) }),
                },
                ...FINISH_LINES.map((line) => ({
                  value: line,
                  label: t(FINISH_LINE_LABEL[line]),
                  disabled: !reachable.includes(line),
                })),
              ]}
            />
          </div>
          {shipExplanation(status, t).map((line) => (
            <p key={line} className="m-0 text-caption text-muted-foreground">
              {line}
            </p>
          ))}
          {/* Only the choices this finish line reaches are offered. */}
          {shipOptionsFor(status.finishLine).map((option) => {
            const row = shipOptionRow(status, option, t)
            return (
              <label key={option} className="flex items-start gap-3">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-control">{row.title}</span>
                  <span className="text-caption text-muted-foreground">{row.help}</span>
                </span>
                <Switch
                  aria-label={row.title}
                  checked={row.on}
                  disabled={busy || row.locked}
                  onCheckedChange={(on) => void setOption(option, on)}
                />
              </label>
            )
          })}
          {/* The lander's full suite matters only where Ramu lands work on main itself. */}
          {status.finishLine === 'main' && suite && (
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <span className="flex-1 text-caption text-muted-foreground">{t('Full suite before main')}</span>
                <Dropdown
                  label={t('Full suite before main')}
                  disabled={busy}
                  value={status.fullSuite.chosen ?? SUGGESTED}
                  onChange={(value) => void setFullSuite(value === SUGGESTED ? null : (value as FullSuitePlace))}
                  options={suite.choices.map((choice) => ({ value: choice.value ?? SUGGESTED, label: choice.label }))}
                />
              </div>
              <p className="m-0 text-caption text-muted-foreground">{suite.help}</p>
            </div>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="text-caption text-destructive">
          {error}
        </p>
      )}
    </section>
  )
}
