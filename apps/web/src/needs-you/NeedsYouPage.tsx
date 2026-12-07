import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from 'cn'
import { TRIAGE_TITLES } from '@ramu/shared/needsYouOrder'
import { laterUntil, type LaterChoice } from '@ramu/shared/needsYouLater'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { PageHeader } from '@/components/page-header'
import { Row } from '@/components/list-row'
import { ContentSkeleton } from '@/components/content-skeleton'
import { ApprovalCard, type ApprovalKeys } from '@/components/approval-card'
import { Button } from '@/components/desktop-button'
import { Input } from '@/components/desktop-input'
import { CircleCheck, Clock, Inbox, Sparkles, Sunrise } from '@/icons'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { notifyError } from '../chat/Notifications'
import { useViewOnly } from '../composer/useViewOnly'
import { timeAgo } from '../Menu'
import { HostProvider } from '../workspace/HostProvider'
import { useComputers } from '../workspace/computers'
import { useLearningReviews } from '../learning/learningQueries'
import { MorningBriefCard, briefLine, useCombinedBrief } from '../ramu/MorningBriefCard'
import { saveNeedsYouTab, savedNeedsYouTab, type NeedsYouTab } from './navigation'
import { HostNotice, NeedsYouDetail, NeedsYouEmpty, NeedsYouTabsList } from './NeedsYouParts'
import { LearningReviewList } from './LearningReviews'
import { LearnedPeopleList, useLearnedPeople } from './LearnedPeople'
import { ShipActivityList } from './ShipActivity'
import { LaterList, LearnedRules, putLater } from './GoneQuiet'
import { useNeedsYouModel } from './useNeedsYou'
import { useTriageItems, type TriageItem } from './triageItems'
import { PaneApproval } from './PendingInput'
import { NEEDS_YOU_TAB_EVENT } from './NeedsYouList'

const BRIEF_ID = 'brief'

/**
 * Needs you's center: a triage inbox across every host. **Waiting** opens on one row for the morning brief, then what
 * waits on the person in Decide → Failed → Ready for review → Gone quiet, as plain rows; the selected one's details and
 * actions are in the pane beside them. J and K move, A allows or answers, D denies or dismisses, L puts it in Later
 * until tomorrow and Enter opens its thread. **Later** lists what was put away and when it comes back; **Learned**
 * holds learning reviews, the rules learned from a repeated Later, and what Ship did on its own is in the brief.
 */
export function NeedsYouPage() {
  useLanguage()
  const connected = (useComputers()?.computers ?? []).filter((c) => c.status === 'connected').map((c) => c.id)
  const reviews = useLearningReviews(connected)
  const people = useLearnedPeople(connected)
  const { model, hosts, computers, quiet } = useNeedsYouModel({ everyHost: true, reviews })
  const triage = useTriageItems()
  const many = (computers?.computers.length ?? 0) > 1
  const [tab, setTab] = useState<NeedsYouTab>(savedNeedsYouTab)
  const choose = (value: NeedsYouTab) => {
    setTab(value)
    saveNeedsYouTab(value)
  }
  useEffect(() => {
    const show = () => setTab(savedNeedsYouTab())
    window.addEventListener(NEEDS_YOU_TAB_EVENT, show)
    return () => window.removeEventListener(NEEDS_YOU_TAB_EVENT, show)
  }, [])
  const pc = (id: string) => computers?.computers.find((c) => c.id === id)
  const data = (id: string) => hosts.find((entry) => entry.id === id)?.data
  const available = (id: string) => pc(id)?.status === 'connected'
  const where = (id: string) => (many ? (pc(id)?.name ?? '') : '')
  const pending = hosts.some((entry) => available(entry.id) && entry.isPending)
  const laterCount = quiet.reduce((total, entry) => total + (entry.snapshot.later?.length ?? 0), 0)
  const tabs: { id: NeedsYouTab; label: string; count: number }[] = [
    { id: 'waiting', label: t('Waiting'), count: triage.items.count },
    { id: 'later', label: t('Later'), count: laterCount },
    { id: 'learned', label: t('Learned'), count: model.learnedCount },
  ]
  const notices = hosts.map((entry) => {
    const computer = pc(entry.id)
    if (!computer || (available(entry.id) && !entry.error && !entry.data?.errors.length)) return null
    return (
      <HostNotice
        key={entry.id}
        name={computer.name}
        status={computer.status}
        stale={!available(entry.id) && !!entry.data}
        failed={available(entry.id)}
        {...(available(entry.id) ? { onRetry: () => void entry.refetch() } : {})}
      />
    )
  })
  return (
    <Tabs
      value={tab}
      onValueChange={(value) => choose(value as NeedsYouTab)}
      className="flex min-h-0 min-w-0 flex-1 flex-col gap-0"
    >
      <PageHeader
        title={
          <h1 className="m-0 flex items-center gap-2 text-control font-semibold">
            <Inbox size={16} className="text-muted-foreground" />
            {t('Needs you')}
          </h1>
        }
        tabs={<NeedsYouTabsList tabs={tabs} />}
      />
      <TabsContent value="waiting" className="flex min-h-0 flex-1">
        <Waiting triage={triage} hosts={connected} pending={pending} notices={notices} />
      </TabsContent>
      <TabsContent value="later" className="min-h-0 flex-1 overflow-auto">
        <div className="mx-auto flex w-full max-w-[720px] flex-col gap-5 px-6 pt-5 pb-10">
          {notices}
          <LaterList hosts={quiet} where={where} />
          {!laterCount && (
            <NeedsYouEmpty
              icon={<Clock />}
              title={t('Nothing in Later')}
              detail={t(
                'Put something in Later from Waiting and it comes back on its own: tomorrow, once it changes, or on a day you pick.',
              )}
            />
          )}
        </div>
      </TabsContent>
      <TabsContent value="learned" className="min-h-0 flex-1 overflow-auto">
        <div className="mx-auto flex w-full max-w-[720px] flex-col gap-5 px-6 pt-5 pb-10">
          {notices}
          <LearningReviewList
            reviews={model.learningReviews}
            taskOf={(computerId, sessionId) => data(computerId)?.agents.find((agent) => agent.id === sessionId)?.taskId}
            {...(many ? { where: (computerId: string) => pc(computerId)?.name ?? '' } : {})}
            available={available}
          />
          <LearnedRules hosts={quiet} where={where} />
          <LearnedPeopleList
            learned={people}
            {...(many ? { where: (computerId: string) => pc(computerId)?.name ?? '' } : {})}
          />
          {!pending &&
            !model.learningReviews.length &&
            !people.length &&
            !quiet.some((entry) => entry.snapshot.rules.length) && (
              <NeedsYouEmpty
                icon={<Sparkles />}
                title={t('Nothing learned yet')}
                detail={t(
                  'Lessons from threads wait here for Apply, and so does what Ramu learns when you put the same kind of thing in Later twice.',
                )}
              />
            )}
        </div>
      </TabsContent>
    </Tabs>
  )
}

type Triage = ReturnType<typeof useTriageItems>

/** Waiting: the brief row, the groups and the detail pane, with the keys. */
function Waiting({
  triage,
  hosts,
  pending,
  notices,
}: {
  triage: Triage
  hosts: string[]
  pending: boolean
  notices: ReactNode
}) {
  useLanguage()
  const viewOnly = useViewOnly()
  const card = useCombinedBrief(hosts)
  const finished = triage.finished
  const briefReason = [
    card ? briefLine(card) : '',
    finished ? t('{0} finished since your last visit', { 0: finished }) : '',
  ]
    .filter(Boolean)
    .join(' · ')
  const hasBrief = !!card || finished > 0
  const ordered = [...triage.groups.flatMap((entry) => entry.items), ...triage.offline]
  const ids = [...(hasBrief ? [BRIEF_ID] : []), ...ordered.map((item) => item.id)]
  const [chosen, setChosen] = useState<string | null>(null)
  const lastIndex = useRef(0)
  // The chosen row, or the one that moved into its place once it was dealt with.
  const at = chosen ? ids.indexOf(chosen) : -1
  const index = at >= 0 ? at : Math.min(lastIndex.current, ids.length - 1)
  const selected = index >= 0 ? ids[index]! : null
  lastIndex.current = Math.max(0, index)
  const item = ordered.find((entry) => entry.id === selected) ?? null
  const root = useRef<HTMLDivElement>(null)
  const pane = useRef<HTMLDivElement>(null)

  const later = (target: TriageItem, choice: LaterChoice) => {
    if (!target.later) return
    void putLater(target.host, { ...target.later, until: laterUntil(choice, Date.now()) })
  }
  const answer = () => {
    const step = pane.current?.querySelector('[data-triage-step]')
    const field = step?.querySelector<HTMLElement>(
      'textarea, input:not([type="hidden"]), [role="radio"], [role="option"]',
    )
    if (field) return field.focus()
    step?.querySelector<HTMLButtonElement>('[data-triage-actions] button:not(:disabled)')?.click()
  }

  const keys = useRef({ ids, selected, item, viewOnly })
  keys.current = { ids, selected, item, viewOnly }
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const node = root.current
      if (!node || !node.isConnected || !node.getClientRects().length) return
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
      const target = event.target instanceof Element ? event.target : null
      if (
        target?.closest(
          'input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="dialog"], [role="alertdialog"], [role="menu"], .monaco-editor, .xterm',
        )
      )
        return
      const { ids: list, selected: current, item: shown, viewOnly: watching } = keys.current
      const key = event.key.toLowerCase()
      const move = (delta: number) => {
        if (!list.length) return
        const from = current ? list.indexOf(current) : -1
        const next = list[Math.max(0, Math.min(list.length - 1, from + delta))]!
        event.preventDefault()
        setChosen(next)
      }
      if (key === 'j' || key === 'arrowdown') return move(1)
      if (key === 'k' || key === 'arrowup') return move(-1)
      if (key === 'enter' && shown && !target?.closest('button')) {
        event.preventDefault()
        return shown.open()
      }
      // An approval's card takes A and D itself; the rest are the inbox's.
      if (!shown || watching || shown.approval || !shown.online) return
      if (key === 'a') {
        event.preventDefault()
        answer()
      } else if (key === 'd' && shown.later) {
        event.preventDefault()
        later(shown, { kind: 'change' })
      } else if (key === 'l' && shown.later) {
        event.preventDefault()
        later(shown, { kind: 'tomorrow' })
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])
  // The selected row stays in view as the keys move it; nothing scrolls smoothly, since the keys moved it.
  useLayoutEffect(() => {
    if (!selected) return
    root.current
      ?.querySelector(`[data-triage-id="${CSS.escape(selected)}"]`)
      ?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
  }, [selected])

  const row = (entry: TriageItem) => (
    <Row
      key={entry.id}
      data-triage-id={entry.id}
      lead={entry.lead}
      title={entry.title}
      reason={
        entry.reason && (
          <span className={entry.tone === 'bad' ? 'text-(--bad)' : entry.tone === 'need' ? 'text-(--need)' : undefined}>
            {entry.reason}
          </span>
        )
      }
      meta={[entry.where, entry.at ? timeAgo(entry.at) : ''].filter(Boolean).join(' · ')}
      selected={entry.id === selected}
      disabled={!entry.online}
      onClick={() => setChosen(entry.id)}
      onDoubleClick={entry.open}
    />
  )
  const empty = !pending && !triage.items.count && !triage.offline.length
  return (
    <div ref={root} className="flex min-h-0 min-w-0 flex-1">
      <div
        className="flex min-h-0 w-[min(560px,48%)] min-w-[320px] flex-none flex-col gap-1 overflow-auto border-r border-(--line) px-3 pt-3 pb-8"
        aria-label={t('Waiting')}
        role="list"
      >
        {notices}
        {/* Nothing is drawn above the rows while hosts answer: a line there would push the row under the pointer down. */}
        {pending && !triage.groups.length && <ContentSkeleton rows={3} label={t('Loading…')} />}
        {hasBrief && (
          <Row
            data-triage-id={BRIEF_ID}
            lead={<Sunrise size={16} />}
            title={t('Morning brief')}
            reason={briefReason}
            selected={selected === BRIEF_ID}
            onClick={() => setChosen(BRIEF_ID)}
            className="mb-2 border border-(--line)"
          />
        )}
        {triage.groups.map(({ group, items }) => (
          <section key={group} aria-label={t(TRIAGE_TITLES[group])} className="flex flex-col">
            <h2 className="m-0 px-2 pt-3 pb-1 text-caption font-medium text-muted-foreground">
              {t(TRIAGE_TITLES[group])}
            </h2>
            {items.map(row)}
          </section>
        ))}
        {pending && triage.groups.length > 0 && (
          <p role="status" className="m-0 px-2 pt-3 text-caption text-muted-foreground">
            {t('Loading…')}
          </p>
        )}
        {triage.offline.length > 0 && (
          // What this window last saw on hosts it cannot reach: listed apart and left out of the count.
          <section aria-label={t('Last seen on offline hosts')} className="flex flex-col">
            <h2 className="m-0 px-2 pt-3 pb-1 text-caption font-medium text-muted-foreground">
              {t('Last seen on offline hosts')}
            </h2>
            {triage.offline.map(row)}
          </section>
        )}
        {empty && (
          <NeedsYouEmpty
            icon={<CircleCheck />}
            title={t('Nothing waits on you')}
            detail={t('Questions, approvals and anything else that needs you show up here.')}
          />
        )}
      </div>
      <div ref={pane} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto">
        <div className="flex w-full max-w-[720px] flex-1 flex-col gap-5 px-8 pt-6 pb-6">
          {selected === BRIEF_ID ? (
            <BriefPane hosts={hosts} />
          ) : item ? (
            <ItemPane key={item.id} item={item} viewOnly={viewOnly} onLater={(choice) => later(item, choice)} />
          ) : (
            !empty && (
              <NeedsYouEmpty
                icon={<Inbox />}
                title={t('Nothing selected')}
                detail={t('Choose a row to see it here.')}
              />
            )
          )}
          {!viewOnly && ids.length > 0 && <KeyHints />}
        </div>
      </div>
    </div>
  )
}

/** The brief in full: the morning brief card and what Ship did on its own. */
function BriefPane({ hosts }: { hosts: string[] }) {
  useLanguage()
  return (
    <div className="flex flex-col gap-5">
      <h1 className="m-0 text-[length:var(--font-heading)] font-semibold">{t('Morning brief')}</h1>
      <MorningBriefCard hosts={hosts} />
      <ShipActivityList />
    </div>
  )
}

/** Needs you answers an approval with A and D, the same keys as every other item; Always stays a click. */
const PANE_KEYS: ApprovalKeys = { allow: 'a', always: null, deny: 'd' }

/** The selected item: where it is, what it is, its step, and Later. */
function ItemPane({
  item,
  viewOnly,
  onLater,
}: {
  item: TriageItem
  viewOnly: boolean
  onLater: (choice: LaterChoice) => void
}) {
  useLanguage()
  const [busy, setBusy] = useState(false)
  const run = (work: () => Promise<unknown>) => {
    setBusy(true)
    void work()
      .catch((error) => notifyError(errorText(error)))
      .finally(() => setBusy(false))
  }
  const step = item.approval ? (
    <PaneApproval
      sessionId={item.approval.sessionId}
      requestId={item.approval.requestId}
      place={item.approval.hostName}
      keys={PANE_KEYS}
      disabled={!item.online || viewOnly}
      fallback={
        <ApprovalCard
          question={item.approval.question}
          onAllow={() => run(item.approval!.allow)}
          onDeny={() => run(item.approval!.deny)}
          busy={busy || !item.online || viewOnly}
          shortcuts={!viewOnly && item.online}
          keys={PANE_KEYS}
          hint={false}
        />
      }
    />
  ) : (
    <NeedsYouDetail.Provider value>{item.detail}</NeedsYouDetail.Provider>
  )
  return (
    <article className="flex flex-col gap-4" aria-label={item.title}>
      <header className="flex flex-col gap-1">
        {item.where && <p className="m-0 truncate text-caption text-muted-foreground">{item.where}</p>}
        <h1 className="m-0 text-[length:var(--font-heading)] font-semibold [overflow-wrap:anywhere]">{item.title}</h1>
      </header>
      {item.host ? <HostProvider hostId={item.host}>{step}</HostProvider> : step}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" onClick={item.open}>
          {t('Open thread')}
        </Button>
        {item.later && !viewOnly && <LaterChoices disabled={!item.online} onLater={onLater} />}
      </div>
    </article>
  )
}

/** Later's three ways back: tomorrow, once it changes, or a day the person picks. */
function LaterChoices({ disabled, onLater }: { disabled: boolean; onLater: (choice: LaterChoice) => void }) {
  useLanguage()
  const [picking, setPicking] = useState(false)
  const tomorrow = new Date(Date.now() + 86_400_000)
  const min = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`
  return (
    <span className="flex flex-wrap items-center gap-1" role="group" aria-label={t('Later')}>
      <span className="pr-1 text-caption text-muted-foreground">{t('Later')}</span>
      <Button variant="ghost" size="sm" disabled={disabled} onClick={() => onLater({ kind: 'tomorrow' })}>
        {t('Until tomorrow')}
      </Button>
      <Button variant="ghost" size="sm" disabled={disabled} onClick={() => onLater({ kind: 'change' })}>
        {t('Until it changes')}
      </Button>
      {picking ? (
        <Input
          type="date"
          autoFocus
          min={min}
          aria-label={t('Until a date')}
          className="h-7 w-auto"
          onChange={(event) => {
            const [year, month, day] = event.target.value.split('-').map(Number)
            if (!year || !month || !day) return
            onLater({ kind: 'date', at: new Date(year, month - 1, day).getTime() })
          }}
          onBlur={() => setPicking(false)}
        />
      ) : (
        <Button variant="ghost" size="sm" disabled={disabled} onClick={() => setPicking(true)}>
          {t('Until a date…')}
        </Button>
      )}
    </span>
  )
}

const HINTS: [string[], string][] = [
  [['J', 'K'], 'move'],
  [['A'], 'allow or answer'],
  [['D'], 'deny or dismiss'],
  [['L'], 'later'],
  [['↵'], 'open thread'],
]

/** The keys, at the foot of the pane. */
function KeyHints() {
  useLanguage()
  return (
    <footer className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-(--line) pt-3 text-caption text-muted-foreground">
      {HINTS.map(([keys, label]) => (
        <span key={label} className="flex items-center gap-1">
          {keys.map((key) => (
            <kbd
              key={key}
              className={cn(
                'inline-grid h-[18px] min-w-[18px] place-items-center rounded-(--radius-xs) px-1 font-sans text-[length:10.5px] leading-none',
                'shadow-[inset_0_0_0_1px_var(--line-2)]',
              )}
            >
              {key}
            </kbd>
          ))}
          {t(label)}
        </span>
      ))}
    </footer>
  )
}
