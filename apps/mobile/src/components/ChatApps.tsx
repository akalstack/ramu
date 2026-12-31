import { useRouter } from 'expo-router'
import { brandOf } from '@ramu/shared/brands'
import { CHAT_APP_ACTION, chatAppLines, chatAppState } from '@ramu/shared/chatAppSetup'
import { chatAppName } from '@ramu/shared/chatAppTools'
import { administerRefusal } from '@ramu/shared/devicePermissions'
import { CHANNEL_APP_NAMES, CHANNEL_KINDS, type ChannelInfo, type ChannelKind } from '@ramu/shared/types'
import type { LucideIcon, LucideProps } from '../icons'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { failed } from '../runtime/feedback'
import { useChannels } from '../runtime/useChannels'
import { space } from '../theme'
import { GroupRow } from './ListRow'
import { LoadingLine } from './LoadingLine'
import { BrandIcon } from './Logos'
import { ActionError } from './Screen'
import { SettingHighlight } from './SettingHighlight'
import { Hint } from './SettingRows'
import { Button, InsetGroup, SectionLabel } from './ui'
import { VoiceNotes } from './VoiceNotes'

/**
 * Settings → Chat apps on the phone: every app with how it stands and who can write to it. A row opens the app's own
 * page; a button shows only where something is left to do.
 */
export function ChatApps({ hostId }: { hostId: string }) {
  const say = useSay()
  const router = useRouter()
  const { invoke } = useStore()
  const { summary, error, online, put } = useChannels(hostId)
  const open = (kind: ChannelKind, channel: ChannelInfo | null) =>
    router.push({ pathname: '/chat-app', params: { host: hostId, kind, ...(channel ? { id: channel.id } : {}) } })
  if (!online && !summary) return null
  return (
    <>
      <SectionLabel>{say('Linked chat apps')}</SectionLabel>
      {error && <ActionError style={{ paddingHorizontal: space.l }}>{error}</ActionError>}
      {!summary ? (
        error ? null : (
          <LoadingLine label={say('Loading chat apps…')} />
        )
      ) : (
        <SettingHighlight title="Linked chat apps">
          <InsetGroup>
            {CHANNEL_KINDS.flatMap((kind) => {
              const linked = summary.channels.filter((channel) => channel.kind === kind)
              return (linked.length ? linked : [null]).map((channel) => ({ kind, channel }))
            }).map(({ kind, channel }) => (
              <AppRow
                key={channel?.id ?? kind}
                kind={kind}
                channel={channel}
                name={channel ? chatAppName(channel, summary.channels) : CHANNEL_APP_NAMES[kind]}
                canAdminister={summary.canAdminister}
                onOpen={() => open(kind, channel)}
                onRetry={() => channel && void invoke(hostId, 'channels.retry', channel.id).then(put, failed)}
              />
            ))}
          </InsetGroup>
        </SettingHighlight>
      )}
      {summary?.voiceNotes ? (
        <VoiceNotes hostId={hostId} status={summary.voiceNotes} canAdminister={summary.canAdminister} />
      ) : null}
      {summary && !summary.canAdminister ? <Hint>{say(administerRefusal(summary.administerBlock))}</Hint> : null}
    </>
  )
}

/** Each app's own mark as a row's icon; kept, so a row's icon stays the same component. */
const MARKS = Object.fromEntries(
  CHANNEL_KINDS.map((kind) => [
    kind,
    ({ size }: LucideProps) => (
      <BrandIcon brand={brandOf(kind) ?? undefined} size={typeof size === 'number' ? size : 18} />
    ),
  ]),
) as unknown as Record<ChannelKind, LucideIcon>

function AppRow({
  kind,
  channel,
  name,
  canAdminister,
  onOpen,
  onRetry,
}: {
  kind: ChannelKind
  channel: ChannelInfo | null
  name: string
  canAdminister: boolean
  onOpen: () => void
  onRetry: () => void
}) {
  const say = useSay()
  const state = chatAppState(channel)
  const bad = state.tone === 'bad'
  const button = state.action === 'retry' || (canAdminister && state.action !== 'open')
  const lines = chatAppLines(channel, kind, canAdminister).map((line) => say(line.text, line.values))
  if (state.detail) lines[0] += `. ${say(state.detail)}`
  return (
    <GroupRow
      icon={MARKS[kind]}
      tone={bad ? 'need' : undefined}
      title={name}
      detail={lines.join('\n')}
      detailLines={5}
      // An app nobody linked opens its set-up, which only a device allowed to change the host's connections can do.
      onPress={channel || canAdminister ? onOpen : undefined}
      action={
        button ? (
          <Button
            size="sm"
            kind="secondary"
            title={say(CHAT_APP_ACTION[state.action])}
            accessibilityLabel={`${say(CHAT_APP_ACTION[state.action])}: ${name}`}
            onPress={state.action === 'retry' ? onRetry : onOpen}
          />
        ) : undefined
      }
    />
  )
}
