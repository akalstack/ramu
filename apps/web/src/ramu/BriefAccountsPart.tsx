import { useState } from 'react'
import type { BriefAccounts, BriefMeeting, BriefReply } from '@ramu/shared/briefAccounts'
import { BRIEF_DRAFT_MAX } from '@ramu/shared/briefAccounts'
import { Button } from '@/components/desktop-button'
import { Textarea } from '@/components/ui/textarea'
import { CalendarClock, Mail } from '@/icons'
import { t, useLanguage } from '../i18n'
import { invoke as openOnThisComputer, invokeOn } from '../ipc'
import { NeedsYouList, NeedsYouMark, NeedsYouRow, BRIEF_TONE_TEXT } from '../needs-you/NeedsYouParts'
import { senderName } from '@ramu/shared/briefAccountText'
import { briefAccountWhy } from './briefText'

type Act = (work: () => Promise<unknown>) => void

/**
 * The brief's mail and calendar: replies waiting on the person, each drafted and never sent, and today's meetings that
 * clash or have nothing to prepare from. Every row says in one line why it is here, and names its account and host.
 */
export function BriefAccountsPart({
  accounts,
  hostName,
  busy,
  viewOnly,
  act,
  host,
  openChat,
}: {
  accounts: BriefAccounts
  /** The host's name, when the person has more than one. */
  hostName?: string
  busy: boolean
  viewOnly: boolean
  act: Act
  host: string
  /** Opens the main chat, where the reply waits for the person's approval to go out. */
  openChat: (taskId: string) => void
}) {
  useLanguage()
  const [now] = useState(Date.now)
  const where = (account: string) => [account, hostName].filter(Boolean).join(' · ')
  const done = (id: string) => act(() => invokeOn(host, 'threads.briefDone', id))
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="m-0 text-caption font-medium text-muted-foreground">
        {t('Mail and calendar')} · {accounts.count}
      </h3>
      {accounts.items.length > 0 && (
        <NeedsYouList>
          {accounts.items.map((item) =>
            item.kind === 'reply' ? (
              <ReplyRow
                key={item.id}
                reply={item}
                why={briefAccountWhy(item, now)}
                where={where(item.account)}
                busy={busy}
                viewOnly={viewOnly}
                act={act}
                host={host}
                openChat={openChat}
              />
            ) : (
              <MeetingRow
                key={item.id}
                meeting={item}
                why={briefAccountWhy(item, now)}
                where={where(item.account)}
                busy={busy}
                viewOnly={viewOnly}
                onDone={() => done(item.id)}
              />
            ),
          )}
        </NeedsYouList>
      )}
      {accounts.count > accounts.items.length && (
        <p className="m-0 text-caption text-muted-foreground">
          {t('+{0} more', { 0: accounts.count - accounts.items.length })}
        </p>
      )}
      {accounts.failed.length > 0 && (
        <p className="m-0 text-caption text-muted-foreground" role="status">
          {t('Could not read {0} this morning.', { 0: accounts.failed.join(', ') })}
        </p>
      )}
    </div>
  )
}

function ReplyRow({
  reply,
  why,
  where,
  busy,
  viewOnly,
  act,
  host,
  openChat,
}: {
  reply: BriefReply
  why: string
  where: string
  busy: boolean
  viewOnly: boolean
  act: Act
  host: string
  openChat: (taskId: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(reply.draft)
  const changed = draft !== reply.draft
  const save = () => changed && act(() => invokeOn(host, 'threads.briefDraft', reply.id, draft))
  const send = () =>
    act(async () => {
      const { taskId } = await invokeOn(host, 'threads.briefSend', reply.id, draft.trim())
      openChat(taskId)
    })
  return (
    <NeedsYouRow
      mark={
        <NeedsYouMark tone="warn">
          <Mail />
        </NeedsYouMark>
      }
      title={reply.subject || t('(no subject)')}
      meta={
        <>
          <span className={BRIEF_TONE_TEXT.warn}>{why}</span>
          {` · ${senderName(reply.from)} · ${where}`}
        </>
      }
      at={reply.at}
      onOpen={() => setOpen((value) => !value)}
      actions={
        viewOnly ? null : (
          <>
            <Button size="xs" variant={open ? 'ghost' : 'secondary'} onClick={() => setOpen((value) => !value)}>
              {open ? t('Hide') : t('Review reply')}
            </Button>
            {!open && (
              <Button
                variant="ghost"
                size="xs"
                disabled={busy}
                onClick={() => act(() => invokeOn(host, 'threads.briefDone', reply.id))}
              >
                {t('Done')}
              </Button>
            )}
          </>
        )
      }
    >
      {open && (
        <div className="flex flex-col gap-2">
          <Textarea
            aria-label={t('Reply to {0}', { 0: senderName(reply.from) })}
            value={draft}
            maxLength={BRIEF_DRAFT_MAX}
            readOnly={viewOnly}
            autoFocus
            onChange={(event) => setDraft(event.target.value)}
            onBlur={save}
            className="min-h-28"
          />
          {!viewOnly && (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="default" size="xs" disabled={busy || !draft.trim()} onClick={send}>
                {t('Send…')}
              </Button>
              <span className="min-w-0 flex-1 text-caption text-muted-foreground">
                {t('Main chat sends it once you approve. Nothing was sent yet.')}
              </span>
            </div>
          )}
        </div>
      )}
    </NeedsYouRow>
  )
}

function MeetingRow({
  meeting,
  why,
  where,
  busy,
  viewOnly,
  onDone,
}: {
  meeting: BriefMeeting
  why: string
  where: string
  busy: boolean
  viewOnly: boolean
  onDone: () => void
}) {
  const open = () => meeting.link && void openOnThisComputer('app.openExternal', meeting.link).catch(() => {})
  return (
    <NeedsYouRow
      mark={
        <NeedsYouMark tone={meeting.reason === 'conflict' ? 'bad' : 'warn'}>
          <CalendarClock />
        </NeedsYouMark>
      }
      title={meeting.title}
      meta={
        <>
          <span className={BRIEF_TONE_TEXT[meeting.reason === 'conflict' ? 'bad' : 'warn']}>{why}</span>
          {` · ${where}`}
        </>
      }
      trailing={
        <span className="flex-none text-caption text-muted-foreground tabular-nums">
          {new Date(meeting.start).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
        </span>
      }
      onOpen={open}
      actions={
        viewOnly ? null : (
          <>
            {meeting.link && (
              <Button variant="ghost" size="xs" onClick={open}>
                {t('Open')}
              </Button>
            )}
            <Button variant="ghost" size="xs" disabled={busy} onClick={onDone}>
              {t('Done')}
            </Button>
          </>
        )
      }
      actionsOnHover
    />
  )
}
