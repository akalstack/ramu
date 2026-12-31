import { hostAway } from '@ramu/shared/chat/waitingSend'
import { useComputers } from '../workspace/computers'
import { DETAIL_COLUMN_CLASS, DetailHeader } from '@/components/page-header'
import { cn } from 'cn'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ListDetail } from '@/components/list-detail'
import { TRIAGE_TITLES } from '@ramu/shared/needsYouOrder'
import { PageHeader } from '@/components/page-header'
import { RowButton } from '@/components/row-button'
import { LoadingLine } from '@/components/loading-line'
import { useLoadState } from '../lib/useLoadState'
import { ApprovalCard, type ApprovalKeys } from '@/components/approval-card'
import { Button } from '@/components/desktop-button'
import { CircleCheck, Inbox } from '@/icons'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { notifyError } from '../chat/Notifications'
import { useViewOnly } from '../composer/useViewOnly'
import { timeAgo } from '../Menu'
import { HostProvider } from '../workspace/HostProvider'
import { HostNotice, NeedsYouDetail, NeedsYouEmpty } from './NeedsYouParts'
import { useTriageItems, type TriageItem } from './triageItems'
import { PaneApproval } from './PendingInput'

/**
 * Needs you: one triage list across every host for things the person must decide or answer, grouped into
 * Decide → Failed → Ready for review, with the selected item's details and actions beside it.
 * J and K move, A allows or answers, D denies an approval, and Enter opens its thread.
 */
export function NeedsYouPage() {
  useLanguage()
  const triage = useTriageItems()
  const { hosts, computers } = triage.items
  const pc = (id: string) => computers?.computers.find((c) => c.id === id)
  const available = (id: string) => pc(id)?.status === 'connected'
  const connecting = (id: string) => pc(id)?.status === 'connecting'
  const pending = hosts.some((entry) => (available(entry.id) ? entry.isPending : connecting(entry.id) && !entry.data))
  const notices = hosts.map((entry) => {
    const computer = pc(entry.id)
    if (!computer || connecting(entry.id) || (available(entry.id) && !entry.error && !entry.data?.errors.length))
      return null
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
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-0">
      <PageHeader icon={Inbox} title={t('Needs you')} />
      <Waiting triage={triage} pending={pending} notices={notices} />
    </div>
  )
}

type Triage = ReturnType<typeof useTriageItems>

/** The groups and, once a row is chosen, its detail pane. */
function Waiting({ triage, pending, notices }: { triage: Triage; pending: boolean; notices: ReactNode }) {
  useLanguage()
  const viewOnly = useViewOnly()
  const ordered = [...triage.groups.flatMap((entry) => entry.items), ...triage.offline]
  const ids = ordered.map((item) => item.id)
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
      if (!node || !node.isConnected || !node.checkVisibility()) return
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
      if (key === 'enter' && shown?.open && !target?.closest('button')) {
        event.preventDefault()
        return shown.open()
      }
      // An approval's card takes A and D itself; A answers or triggers the first action on other items.
      if (!shown || watching || shown.approval || !shown.online) return
      if (key === 'a') {
        event.preventDefault()
        answer()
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
    <TriageRow key={entry.id} item={entry} selected={entry.id === selected} onSelect={() => setChosen(entry.id)} />
  )
  const empty = !pending && !triage.items.count && !triage.offline.length
  const load = useLoadState({ hasData: triage.groups.length > 0, loading: pending })
  return (
    <div ref={root} className="flex min-h-0 min-w-0 flex-1">
      <ListDetail
        label={t('Needs you')}
        onClose={() => setChosen(null)}
        list={
          <div
            className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3 pt-3 pb-8"
            aria-label={t('Needs you')}
            role="list"
          >
            {notices}
            {/* Nothing is drawn above the rows while hosts answer: a line there would push the row under the pointer down. */}
            {load.state === 'first-load' && <LoadingLine label={t('Loading…')} />}
            {triage.groups.map(({ group, items }) => (
              <section key={group} aria-label={t(TRIAGE_TITLES[group])} className="flex flex-col">
                <h2 className="m-0 px-2 pt-3 pb-1 text-caption font-medium text-muted-foreground">
                  {t(TRIAGE_TITLES[group])}
                </h2>
                {items.map(row)}
              </section>
            ))}
            {load.refreshing && (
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
        }
        detail={
          item ? (
            <div ref={pane} className={cn(DETAIL_COLUMN_CLASS, 'max-w-[720px] flex-1 gap-5')}>
              <ItemPane key={item.id} item={item} viewOnly={viewOnly} />
            </div>
          ) : null
        }
      />
    </div>
  )
}

/** Needs you answers an approval with A and D; Always stays a click. */
const PANE_KEYS: ApprovalKeys = { allow: 'a', always: null, deny: 'd' }

/** The selected item: where it is, what it is, and its step. */
export function ItemPane({ item, viewOnly }: { item: TriageItem; viewOnly: boolean }) {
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
  const context = [item.where, item.at ? timeAgo(item.at) : ''].filter(Boolean).join(' · ')
  return (
    <article className="flex min-w-0 flex-col gap-4" aria-label={item.title}>
      <DetailHeader title={item.title}>{context && <span className="min-w-0 truncate">{context}</span>}</DetailHeader>
      <div className="min-w-0 [overflow-wrap:anywhere]">
        {item.host ? <HostProvider hostId={item.host}>{step}</HostProvider> : step}
      </div>
      {item.open && (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={item.open}>
            {t('Open thread')}
          </Button>
        </div>
      )}
    </article>
  )
}

/** A Needs you row: the title, where it is and how long ago, and one muted line of what it asks. */
function TriageRow({ item, selected, onSelect }: { item: TriageItem; selected: boolean; onSelect: () => void }) {
  useLanguage()
  const hostStatus = useComputers()?.computers.find((computer) => computer.id === item.host)?.status
  const context = [item.where, item.at ? timeAgo(item.at) : ''].filter(Boolean).join(' · ')
  return (
    <RowButton
      data-triage-id={item.id}
      aria-current={selected || undefined}
      // Selectable while its host is away, so its detail reads with the actions waiting for the host.
      title={hostAway(hostStatus) ? t('Its host is offline; act on it once it reconnects') : undefined}
      className={cn(
        // Selection is the row's background alone; the keyboard's focus ring follows its rounded shape.
        'min-h-0 items-center gap-2 rounded-(--radius-row) py-2 pr-3 pl-3',
        selected && 'bg-(--selected)',
      )}
      onClick={onSelect}
      onDoubleClick={item.open}
    >
      <span
        className="grid size-4 flex-none place-items-center text-muted-foreground [&_svg]:size-3.5"
        aria-hidden="true"
      >
        {item.lead}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-2">
          <span
            className={cn(
              'min-w-0 flex-1 truncate text-control font-medium',
              item.online ? 'text-foreground' : 'text-muted-foreground',
            )}
          >
            {item.title}
          </span>
          {item.state && (
            <span
              className="grid size-4 flex-none place-items-center text-muted-foreground [&_svg]:size-3.5"
              aria-hidden="true"
            >
              {item.state}
            </span>
          )}
        </span>
        {context && <span className="truncate text-caption text-(--text-3) tabular-nums">{context}</span>}
        {item.reason && <span className="truncate text-caption text-muted-foreground">{item.reason}</span>}
      </span>
    </RowButton>
  )
}
