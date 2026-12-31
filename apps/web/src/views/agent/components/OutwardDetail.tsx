import type { ReactNode } from 'react'
import {
  flagPhrase,
  OUTWARD_CONTENT_LIMIT,
  OUTWARD_KIND_LABELS,
  SENSITIVE_NOTE,
  sensitiveList,
  type OutwardAction,
  type OutwardKind,
} from '@ramu/shared/outwardActions'
import { Checkbox } from '@/components/desktop-checkbox'
import { Check, CreditCard, GitBranch, MessageSquare, Rocket, Send, ShieldAlert, Trash2, TriangleAlert } from '@/icons'
import { t as translate, useLanguage } from '../../../i18n'

const ICONS: Record<OutwardKind, typeof Send> = {
  message: Send,
  comment: MessageSquare,
  push: GitBranch,
  publish: Rocket,
  payment: CreditCard,
  delete: Trash2,
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="pt-px text-caption text-muted-foreground">{label}</dt>
      <dd className="m-0 min-w-0 break-words">{children}</dd>
    </>
  )
}

/**
 * What an outward action does, in full: where it goes, every recipient, the exact content, and what Ramu's own check
 * found. Nothing is cut except content past the card's limit, which says so.
 */
export function OutwardDetail({
  action,
  pending,
  confirmed,
  onConfirm,
}: {
  action: OutwardAction
  pending: boolean
  confirmed: boolean
  onConfirm: (checked: boolean) => void
}) {
  useLanguage()
  const Icon = ICONS[action.kind]
  const label = OUTWARD_KIND_LABELS[action.kind]
  return (
    <div className="space-y-2" data-outward={action.kind}>
      <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1.5 text-control">
        <Field label={translate('Action')}>
          <span className="inline-flex items-center gap-1.5 font-medium">
            <Icon size={13} aria-hidden className="flex-none" />
            {translate(label)}
            {action.kind === 'push' && action.subject === 'force' && (
              <span className="text-caption text-bad">· {translate('Force push')}</span>
            )}
          </span>
        </Field>
        <Field label={translate('To')}>
          <span className="font-mono text-caption">{action.destination}</span>
        </Field>
        {action.recipients.length > 0 && (
          <Field label={translate('Recipients ({0})', { 0: String(action.recipients.length) })}>
            <ul className="m-0 flex list-none flex-wrap gap-1 p-0" aria-label={translate('Recipients')}>
              {action.recipients.map((recipient) => (
                <li
                  key={recipient}
                  className="rounded-(--radius-s) bg-background px-1.5 py-0.5 font-mono text-caption break-all"
                >
                  {recipient}
                </li>
              ))}
            </ul>
          </Field>
        )}
        {action.subject && action.kind !== 'push' && <Field label={translate('Subject')}>{action.subject}</Field>}
        {action.amount && (
          <Field label={translate('Amount')}>
            <span className="font-mono font-semibold">{action.amount}</span>
          </Field>
        )}
        {!!action.targets?.length && action.kind !== 'push' && (
          <Field label={translate('Removes')}>
            <ul className="m-0 list-none space-y-0.5 p-0 font-mono text-caption">
              {action.targets.map((target) => (
                <li key={target} className="break-all">
                  {target}
                </li>
              ))}
            </ul>
          </Field>
        )}
      </dl>
      {action.content !== undefined && (
        <div>
          <div className="mb-1 text-caption text-muted-foreground">{translate('Exact content')}</div>
          <pre className="m-0 max-h-72 overflow-y-auto rounded-(--radius-s) bg-background p-2 text-caption whitespace-pre-wrap break-words">
            {action.content || translate('(empty)')}
          </pre>
          {action.contentClipped && (
            <p className="m-0 mt-1 text-caption text-need">
              {translate('Only the first {0} characters are shown; the rest is sent too.', {
                0: OUTWARD_CONTENT_LIMIT.toLocaleString(),
              })}
            </p>
          )}
        </div>
      )}
      <div className="space-y-1" role="group" aria-label={translate('Ramu’s check')}>
        {action.flags.length ? (
          action.flags.map((flag) => (
            <p key={flag.code} className="m-0 flex items-start gap-1.5 text-caption text-need">
              <TriangleAlert size={13} aria-hidden className="mt-[2px] flex-none" />
              <span className="min-w-0 break-words">
                {translate(flagPhrase(flag).text, { 0: flagPhrase(flag).value })}
              </span>
            </p>
          ))
        ) : (
          <p className="m-0 flex items-start gap-1.5 text-caption text-muted-foreground">
            <Check size={13} aria-hidden className="mt-[2px] flex-none text-ok" />
            {translate('Nothing here differs from your messages in this thread')}
          </p>
        )}
        <p className="m-0 text-micro text-muted-foreground">
          {translate('Checked by Ramu against your messages in this thread, without a model.')}
        </p>
      </div>
      {action.sensitive.length > 0 && (
        <div className="space-y-1.5 rounded-(--radius-s) border border-bad/40 p-2" role="alert">
          <p className="m-0 flex items-start gap-1.5 text-caption text-bad">
            <ShieldAlert size={13} aria-hidden className="mt-[2px] flex-none" />
            <span>{translate(SENSITIVE_NOTE, { 0: sensitiveList(action, (text) => translate(text)) })}</span>
          </p>
          {pending && (
            <label className="flex items-center gap-2 text-caption">
              <Checkbox checked={confirmed} onCheckedChange={(checked) => onConfirm(checked === true)} />
              {translate('I checked it and want to send this data')}
            </label>
          )}
        </div>
      )}
    </div>
  )
}
