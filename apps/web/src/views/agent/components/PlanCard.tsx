import { t as translate, useLanguage } from '../../../i18n'
import { ListTodo } from '@/icons'
import type { AgentEvent } from '@ramu/shared/types'
import { PLAN_STEPS, planDone } from '@ramu/shared/chat/planSteps'
import { StatusGlyph } from '@/components/status-glyph'
import { TranscriptRow } from '../../../chat/TranscriptRow'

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

/** The agent's plan as a checklist under how far it is; it starts open and stays as the person left it. */
export function PlanCard({ id, entries }: { id: string; entries: PlanEntries }) {
  useLanguage()
  const done = planDone(entries)
  return (
    <TranscriptRow
      label={translate('Plan')}
      icon={<ListTodo />}
      state={{ text: `${done}/${entries.length}`, tone: done === entries.length ? 'good' : 'accent' }}
      title={translate('Plan')}
      ongoing={done < entries.length}
      memoryKey={`plan:${id}`}
      card
      startsOpen
    >
      <PlanSteps entries={entries} />
    </TranscriptRow>
  )
}
