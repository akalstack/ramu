import { useEffect, useState } from 'react'
import {
  FINISH_LINE_LABEL,
  SETTING_SOURCE_LABEL,
  deliverySummary,
  reachableFinishLines,
  repositoryRuleRows,
  shipExplanation,
  shipOptionRow,
  shipOptionsFor,
  type FinishLine,
  type ShipOptions,
} from '@ramu/shared/ship'
import { fullSuiteChoices, type FullSuitePlace } from '@ramu/shared/landing'
import { FLAKY_SHOWN, flakyTestRow } from '@ramu/shared/flakyTests'
import type { ShipProjectStatus } from '@ramu/shared/types/ship'
import { Switch } from '@/components/ui/switch'
import { Button } from '@/components/desktop-button'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { timeAgo } from '../Menu'
import { useHost } from '../workspace/HostProvider'
import { ChoiceField, FinishLineField } from './FinishLineField'
import { DeliveryInsightsPanel } from './DeliveryInsightsPanel'
import { PRE_LAND_REVIEW_HELP, PRE_LAND_REVIEW_TITLE } from '@ramu/shared/landingReview'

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
  // What the person just picked, shown with its description until the host answers.
  const [picked, setPicked] = useState<{ finishLine?: FinishLine; fullSuite?: FullSuitePlace }>({})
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
  // Picking the suggested line follows the suggestion again, so it moves with the repository.
  const choose = async (line: FinishLine, suggested: FinishLine) => {
    setPicked({ finishLine: line })
    setBusy(true)
    setError(null)
    try {
      setStatus(await host.invoke('ship.setFinishLine', projectId, line === suggested ? null : line))
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      setPicked({})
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
  const setFullSuite = async (place: FullSuitePlace, value: FullSuitePlace | null) => {
    setPicked({ fullSuite: place })
    setBusy(true)
    setError(null)
    try {
      setStatus(await host.invoke('ship.setFullSuite', projectId, value))
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      setPicked({})
      setBusy(false)
    }
  }
  const setReview = async (on: boolean) => {
    setBusy(true)
    setError(null)
    try {
      setStatus(await host.invoke('ship.setPreLandReview', projectId, on))
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      setBusy(false)
    }
  }
  if (!status && !error) return null
  const optionRow = (option: keyof ShipOptions) => {
    if (!status) return null
    const row = shipOptionRow(status, option, t)
    return (
      <label key={option} className="flex items-start gap-3">
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-control">
            {row.title}
            {row.source && <SourceTag>{row.source}</SourceTag>}
          </span>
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
  }
  const reachable = status ? reachableFinishLines(status) : []
  const suite = status ? fullSuiteChoices(status, t, picked.fullSuite) : null
  const summary = status?.delivery ? deliverySummary(status.delivery, t) : null
  const rules = status ? repositoryRuleRows(status, t) : []
  return (
    <section aria-label={t('Ship')} className="flex flex-col gap-3">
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
          {/* Whether Ramu delivers by itself comes first: it decides whether the rest happens without asking. */}
          {optionRow('autoShip')}
          <div className="h-px [background:var(--line)]" />
          {summary && (
            <div className="flex flex-col gap-0.5" aria-live="polite" data-delivery-summary>
              <span className="text-caption font-medium text-muted-foreground">{t('Deliver does')}</span>
              <span className="text-control">
                {summary.label}
                <SourceTag>{summary.source}</SourceTag>
              </span>
              {summary.held && <p className="m-0 text-caption text-warn">{summary.held}</p>}
            </div>
          )}
          <FinishLineField
            value={picked.finishLine ?? status.finishLine}
            marked={status.suggested}
            markLabel={t('Suggested')}
            allowed={reachable}
            description={shipExplanation(status, t, picked.finishLine)}
            disabled={busy}
            onChange={(line) => void choose(line, status.suggested)}
          />
          {/* Only the choices this finish line reaches are offered. */}
          {shipOptionsFor(status.finishLine)
            .filter((option) => option !== 'autoShip')
            .map(optionRow)}
          {/* The lander's full suite matters only where Ramu lands work on main itself. */}
          {status.finishLine === 'main' && suite && (
            <ChoiceField
              label={t('Full suite before main')}
              value={suite.choices.find((choice) => choice.selected)?.place ?? ''}
              disabled={busy}
              onChange={(place) => {
                const choice = suite.choices.find((each) => each.place === place)
                if (choice) void setFullSuite(choice.place, choice.value)
              }}
              options={suite.choices.map((choice) => ({
                value: choice.place,
                label: choice.label,
                ...(choice.tag ? { tag: choice.tag } : {}),
              }))}
            >
              <p className="m-0">{suite.help}</p>
            </ChoiceField>
          )}
          {status.finishLine === 'main' && status.preLandReview !== undefined && (
            <label className="flex items-start gap-3">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-control">
                  {t(PRE_LAND_REVIEW_TITLE)}
                  {status.sources && <SourceTag>{t(SETTING_SOURCE_LABEL[status.sources.preLandReview])}</SourceTag>}
                </span>
                <span className="text-caption text-muted-foreground">{t(PRE_LAND_REVIEW_HELP)}</span>
              </span>
              <Switch
                aria-label={t(PRE_LAND_REVIEW_TITLE)}
                checked={status.preLandReview}
                disabled={busy}
                onCheckedChange={(on) => void setReview(on)}
              />
            </label>
          )}
          {rules.length > 0 && (
            <div className="flex flex-col gap-1" aria-label={t('Repository rules')}>
              <span className="text-control">{t('Repository rules')}</span>
              <p className="m-0 text-caption text-muted-foreground">
                {t('Set in the repository’s ramu.json, or Ramu’s defaults. Change them in ramu.json.')}
              </p>
              <dl className="m-0 grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-3 gap-y-1 text-caption">
                {rules.map((rule) => (
                  <div key={rule.key} className="contents">
                    <dt className="text-muted-foreground">{rule.title}</dt>
                    <dd className="m-0 min-w-0 break-words">
                      {rule.value}
                      <SourceTag>{rule.source}</SourceTag>
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
          {status.finishLine === 'main' && <DeliveryInsightsPanel projectId={projectId} />}
          {status.finishLine === 'main' && !!status.flakyTests?.length && (
            <div className="flex flex-col gap-1" aria-label={t('Flaky tests')}>
              <span className="text-control">{t('Flaky tests')}</span>
              <p className="m-0 text-caption text-muted-foreground">
                {t('Failed while landing, then passed when Ramu ran them again, so the work landed.')}
              </p>
              <ul className="m-0 flex list-none flex-col gap-1 p-0">
                {status.flakyTests.slice(0, FLAKY_SHOWN).map((test) => {
                  const row = flakyTestRow(test, t, timeAgo)
                  return (
                    <li key={`${test.repo}\0${test.name}`} className="flex min-w-0 flex-col">
                      <span className="truncate font-mono text-caption" title={row.title}>
                        {row.title}
                      </span>
                      <span className="text-caption text-muted-foreground">{row.meta}</span>
                    </li>
                  )
                })}
              </ul>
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

/** Where a setting's value comes from, after its title: set by the person, from `ramu.json`, or the default. */
function SourceTag({ children }: { children: string }) {
  return <span className="ml-1.5 text-caption text-muted-foreground">· {children}</span>
}
