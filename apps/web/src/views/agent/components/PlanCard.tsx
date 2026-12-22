import { t as translate, useLanguage } from '../../../i18n'
import { ChevronRight } from '@/icons'
import type { AgentEvent } from '@ramu/shared/types'
import { PLAN_STEPS, planDone } from '@ramu/shared/chat/planSteps'
import { Button } from '@/components/desktop-button'
import { StatusGlyph } from '@/components/status-glyph'
import { useRememberedOpen } from '../lib/openRows'

type PlanEntries = Extract<AgentEvent, { kind: 'plan' }>['entries']

/** A plan's steps with their marks. */
export function PlanSteps({ entries }: { entries: PlanEntries }) {
  useLanguage()
  return (
    <ol className="m-0 flex list-none flex-col gap-2 p-0">
      {entries.map((entry, i) => (
        <li key={i} className="flex min-w-0 items-start gap-2 text-muted-foreground">
          <span className="grid h-5 w-4 flex-none place-items-center">
            <StatusGlyph status={PLAN_STEPS[entry.status].glyph} label={translate(PLAN_STEPS[entry.status].label)} />
          </span>
          <span className="min-w-0 flex-1">{entry.content}</span>
        </li>
      ))}
    </ol>
  )
}

/** The agent's plan as a checklist under how far it is; it folds, and stays as the person left it. */
export function PlanCard({ id, entries }: { id: string; entries: PlanEntries }) {
  useLanguage()
  const [open, setOpen] = useRememberedOpen(`plan:${id}`, true)
  return (
    <div className="agent-plan flex min-w-0 flex-col gap-1 text-control">
      <Button
        variant="ghost"
        size="sm"
        className="w-full justify-between px-0 font-semibold hover:bg-transparent aria-expanded:bg-transparent dark:hover:bg-transparent"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span>
          {translate('Plan')} · {planDone(entries)}/{entries.length}
        </span>
        <ChevronRight
          size={14}
          className={`text-muted-foreground transition-transform ${open ? 'rotate-90' : ''}`}
          aria-hidden="true"
        />
      </Button>
      {open && <PlanSteps entries={entries} />}
    </div>
  )
}
