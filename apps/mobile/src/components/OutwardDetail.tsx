import { View } from 'react-native'
import {
  flagPhrase,
  OUTWARD_CONTENT_LIMIT,
  OUTWARD_KIND_LABELS,
  SENSITIVE_NOTE,
  sensitiveList,
  type OutwardAction,
  type OutwardKind,
} from '@ramu/shared/outwardActions'
import { Check, CreditCard, GitBranch, MessageSquare, Rocket, Send, ShieldAlert, Trash2, TriangleAlert } from '../icons'
import { useSay } from '../i18n'
import { font, radius, space, useTheme } from '../theme'
import { T, Toggle } from './ui'

const ICONS: Record<OutwardKind, typeof Send> = {
  message: Send,
  comment: MessageSquare,
  push: GitBranch,
  publish: Rocket,
  payment: CreditCard,
  delete: Trash2,
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 2 }}>
      <T size={font.caption} tone="text2">
        {label}
      </T>
      {children}
    </View>
  )
}

/**
 * The desktop card's outward section on the phone, with the same detail: where it goes, every recipient, the exact
 * content and Ramu's own check. Long content scrolls with the transcript; nothing but past-the-limit content is cut.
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
  const say = useSay()
  const { c } = useTheme()
  const Icon = ICONS[action.kind]
  return (
    <View style={{ gap: space.m }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        <Icon size={14} color={c.text2} />
        <T size={font.control} weight="600">
          {say(OUTWARD_KIND_LABELS[action.kind])}
        </T>
        {action.kind === 'push' && action.subject === 'force' ? (
          <T size={font.caption} tone="bad">
            · {say('Force push')}
          </T>
        ) : null}
      </View>
      <Field label={say('To')}>
        <T size={font.caption + 1} mono selectable>
          {action.destination}
        </T>
      </Field>
      {action.recipients.length ? (
        <Field label={say('Recipients ({0})', { 0: String(action.recipients.length) })}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
            {action.recipients.map((recipient) => (
              <View
                key={recipient}
                style={{ backgroundColor: c.fill, borderRadius: radius.s, paddingHorizontal: 6, paddingVertical: 2 }}
              >
                <T size={font.caption} mono selectable>
                  {recipient}
                </T>
              </View>
            ))}
          </View>
        </Field>
      ) : null}
      {action.subject && action.kind !== 'push' ? (
        <Field label={say('Subject')}>
          <T size={font.control} selectable>
            {action.subject}
          </T>
        </Field>
      ) : null}
      {action.amount ? (
        <Field label={say('Amount')}>
          <T size={font.control} mono weight="600" selectable>
            {action.amount}
          </T>
        </Field>
      ) : null}
      {action.targets?.length && action.kind !== 'push' ? (
        <Field label={say('Removes')}>
          {action.targets.map((target) => (
            <T key={target} size={font.caption} mono selectable>
              {target}
            </T>
          ))}
        </Field>
      ) : null}
      {action.content !== undefined ? (
        <Field label={say('Exact content')}>
          <View style={{ backgroundColor: c.code, borderRadius: radius.s, padding: space.m }}>
            <T size={font.caption + 1} tone="text2" selectable>
              {action.content || say('(empty)')}
            </T>
          </View>
          {action.contentClipped ? (
            <T size={font.caption} tone="need">
              {say('Only the first {0} characters are shown; the rest is sent too.', {
                0: OUTWARD_CONTENT_LIMIT.toLocaleString(),
              })}
            </T>
          ) : null}
        </Field>
      ) : null}
      <View style={{ gap: space.xs }} accessibilityLabel={say('Ramu’s check')}>
        {action.flags.length ? (
          action.flags.map((flag) => {
            const phrase = flagPhrase(flag)
            return (
              <View key={flag.code} style={{ flexDirection: 'row', gap: space.s, alignItems: 'flex-start' }}>
                <TriangleAlert size={14} color={c.need} style={{ marginTop: 2 }} />
                <T size={font.caption} tone="need" style={{ flex: 1 }}>
                  {say(phrase.text, { 0: phrase.value })}
                </T>
              </View>
            )
          })
        ) : (
          <View style={{ flexDirection: 'row', gap: space.s, alignItems: 'flex-start' }}>
            <Check size={14} color={c.ok} style={{ marginTop: 2 }} />
            <T size={font.caption} tone="text2" style={{ flex: 1 }}>
              {say('Nothing here differs from your messages in this thread')}
            </T>
          </View>
        )}
        <T size={font.caption - 1} tone="text2">
          {say('Checked by Ramu against your messages in this thread, without a model.')}
        </T>
      </View>
      {action.sensitive.length ? (
        <View
          accessibilityRole="alert"
          style={{ gap: space.s, backgroundColor: c.badWash, borderRadius: radius.s, padding: space.m }}
        >
          <View style={{ flexDirection: 'row', gap: space.s, alignItems: 'flex-start' }}>
            <ShieldAlert size={14} color={c.bad} style={{ marginTop: 2 }} />
            <T size={font.caption} tone="bad" style={{ flex: 1 }}>
              {say(SENSITIVE_NOTE, { 0: sensitiveList(action, (text) => say(text)) })}
            </T>
          </View>
          {pending ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
              <T size={font.caption} style={{ flex: 1 }}>
                {say('I checked it and want to send this data')}
              </T>
              <Toggle
                value={confirmed}
                onValueChange={onConfirm}
                accessibilityLabel={say('I checked it and want to send this data')}
              />
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}
