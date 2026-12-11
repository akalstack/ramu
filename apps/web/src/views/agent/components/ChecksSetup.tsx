import { useState } from 'react'
import type { ChecksStage } from '@ramu/shared/chat/deliveryTimeline'
import type { ChecksProposal } from '@ramu/shared/checkSetup'
import type { DeliveryAction } from '@ramu/shared/ship'
import { cn } from 'cn'
import { Check, CircleX, LoaderCircle, Pencil, Wrench } from '@/icons'
import { Button } from '@/components/desktop-button'
import { Checkbox } from '@/components/desktop-checkbox'
import { Textarea } from '@/components/desktop-input'
import { t } from '../../../i18n'

type ChecksAction = Extract<DeliveryAction, { action: 'checks' }>

/** Commands as the person edits them: one per line, blank lines dropped. */
const commandsOf = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)

/**
 * The controls of a delivery in a project with no checks: set them up or deliver without them, Cancel while Set up
 * checks runs, and the checks it found with Use, Edit and Cancel. The button that is running shows its own spinner.
 */
export function ChecksSetup({ stage, act }: { stage: ChecksStage; act: (action: ChecksAction) => Promise<void> }) {
  const [running, setRunning] = useState<ChecksAction['choice'] | null>(null)
  const [always, setAlways] = useState(false)
  const [editing, setEditing] = useState<Record<string, string> | null>(null)
  const run = (action: ChecksAction) => {
    setRunning(action.choice)
    void act(action).finally(() => setRunning(null))
  }
  const spin = (choice: ChecksAction['choice']) =>
    running === choice ? <LoaderCircle size={12} className="motion-safe:animate-spin" aria-hidden="true" /> : null
  const busy = running !== null

  if (stage.stage === 'finding')
    return (
      <div className="mt-2 flex flex-wrap items-center gap-1.5" data-checks-setup="finding">
        <Button
          size="xs"
          variant="secondary"
          disabled={busy}
          onClick={() => run({ action: 'checks', choice: 'cancel' })}
        >
          {spin('cancel')}
          {t('Cancel')}
        </Button>
      </div>
    )

  if (stage.stage === 'ask')
    return (
      <div className="mt-2 space-y-2" data-checks-setup="ask">
        <p className="m-0 text-caption text-muted-foreground">
          {t(
            'Checks run before work lands, so a change that breaks the build or the tests never reaches main. Ramu can find them in the build files and CI and try each once.',
          )}
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="xs" disabled={busy} onClick={() => run({ action: 'checks', choice: 'setup' })}>
            {spin('setup') ?? <Wrench size={12} aria-hidden="true" />}
            {t('Set up checks')}
          </Button>
          <Button
            size="xs"
            variant="secondary"
            disabled={busy}
            onClick={() => run({ action: 'checks', choice: 'skip', ...(always ? { always } : {}) })}
          >
            {spin('skip')}
            {t('Deliver without checks')}
          </Button>
          <label className="ml-1 inline-flex cursor-pointer items-center gap-1.5 text-caption text-muted-foreground">
            <Checkbox checked={always} disabled={busy} onCheckedChange={(checked) => setAlways(checked === true)} />
            {t('Don’t ask again for this project')}
          </label>
        </div>
      </div>
    )

  const found = stage.proposals.reduce((count, proposal) => count + proposal.checks.length, 0)
  const edited = editing
    ? stage.proposals.map((proposal) => ({
        repoId: proposal.repoId,
        checks: commandsOf(editing[proposal.repoId] ?? ''),
      }))
    : null
  const usable = edited ? edited.some((item) => item.checks.length > 0) : found > 0
  return (
    <div className="mt-2 space-y-2" data-checks-setup="proposed">
      {stage.proposals.map((proposal) => (
        <Proposal
          key={proposal.repoId}
          proposal={proposal}
          named={stage.proposals.length > 1}
          editing={editing?.[proposal.repoId]}
          onEdit={(text) => setEditing({ ...editing, [proposal.repoId]: text })}
        />
      ))}
      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          size="xs"
          disabled={busy || !usable}
          onClick={() => run({ action: 'checks', choice: 'use', ...(edited ? { edited } : {}) })}
        >
          {spin('use') ?? <Check size={12} aria-hidden="true" />}
          {t('Use these checks')}
        </Button>
        {!editing && (
          <Button
            size="xs"
            variant="secondary"
            disabled={busy}
            onClick={() =>
              setEditing(
                Object.fromEntries(stage.proposals.map((proposal) => [proposal.repoId, proposal.checks.join('\n')])),
              )
            }
          >
            <Pencil size={12} aria-hidden="true" />
            {t('Edit')}
          </Button>
        )}
        <Button size="xs" variant="ghost" disabled={busy} onClick={() => run({ action: 'checks', choice: 'cancel' })}>
          {spin('cancel')}
          {t('Cancel')}
        </Button>
      </div>
    </div>
  )
}

/** One repository's proposal: the checks it tried with how each went, and the change to its configuration file. */
function Proposal({
  proposal,
  named,
  editing,
  onEdit,
}: {
  proposal: ChecksProposal
  named: boolean
  editing: string | undefined
  onEdit: (text: string) => void
}) {
  return (
    <div className="min-w-0 space-y-1.5" data-checks-proposal={proposal.repoId}>
      {named && <div className="text-caption font-medium">{proposal.repo}</div>}
      {proposal.error && <p className="m-0 text-caption text-bad">{proposal.error}</p>}
      {editing !== undefined ? (
        <label className="block space-y-1">
          <span className="text-caption text-muted-foreground">
            {t('Commands for {0}, one per line, run in order', { 0: proposal.file })}
          </span>
          <Textarea
            className="font-mono text-caption"
            rows={Math.min(8, Math.max(3, editing.split('\n').length + 1))}
            value={editing}
            onChange={(event) => onEdit(event.target.value)}
          />
        </label>
      ) : (
        <>
          <ul className="m-0 list-none space-y-0.5 p-0">
            {proposal.tried.map((check) => (
              <li
                key={check.command}
                className={cn('flex min-w-0 items-center gap-1.5 text-caption', !check.ok && 'text-muted-foreground')}
              >
                {check.ok ? (
                  <Check size={12} className="flex-none text-ok" aria-label={t('Passed')} />
                ) : (
                  <CircleX size={12} className="flex-none text-bad" aria-label={t('Failed, left out')} />
                )}
                <code className="min-w-0 truncate font-mono">{check.command}</code>
              </li>
            ))}
          </ul>
          {proposal.diff && (
            <pre
              className="m-0 max-h-60 overflow-auto rounded-(--radius-s) bg-fill px-2 py-1.5 font-mono text-caption"
              aria-label={t('Change to {0}', { 0: proposal.file })}
            >
              {proposal.diff.split('\n').map((line, index) => (
                <div
                  key={index}
                  className={cn(
                    'whitespace-pre-wrap break-words',
                    line.startsWith('+')
                      ? 'bg-ok-wash text-ok'
                      : line.startsWith('-')
                        ? 'text-bad'
                        : 'text-muted-foreground',
                  )}
                >
                  {line}
                </div>
              ))}
            </pre>
          )}
        </>
      )}
    </div>
  )
}
