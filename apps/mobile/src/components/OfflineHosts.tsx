import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { useRouter } from 'expo-router'
import {
  OFFLINE_LISTS_NOTE,
  offlineNotice,
  savedListText,
  type OfflineHost,
  type SavedList,
} from '@ramu/shared/offlineHosts'
import { Settings, WifiOff, type LucideIcon } from '../icons'
import { useSay, useT } from '../i18n'
import { afterDismissals } from '../runtime/presentation'
import { useStore } from '../runtime/store'
import type { Computer } from '../runtime/types'
import { useMinute } from '../runtime/useMinute'
import { ROW_FONT_LIMIT, TOUCH_TARGET, font, space, useTheme } from '../theme'
import { CutText } from './CutText'
import { Nothing } from './NeedsYouParts'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Button, RowAction, Sheet, T } from './ui'

type Host = Pick<Computer, 'id' | 'name' | 'status'>

interface OfflineHostsProps {
  /** Every host the page lists. */
  hosts: readonly Host[]
  /** Which of them are offline (`useAwayHosts`). */
  away: ReadonlySet<string>
  /** What the page still shows of a host, and when it was read. */
  saved: (host: string) => SavedList | null
}

const offlineOf = ({ hosts, away, saved }: OfflineHostsProps) =>
  hosts.flatMap((host): (Host & OfflineHost)[] => (away.has(host.id) ? [{ ...host, saved: saved(host.id) }] : []))

/** The room the line keeps under a page's chips; with the chips' own 12pt below them it is a whole touch target. */
const ROOM = TOUCH_TARGET - space.m

/**
 * The one line above a list for hosts that are offline, however many there are, under a row with `space.m` below it. It
 * opens to each of them, when this page was last read from it and Try again. Its room stays, so the list never moves;
 * `floating` gives it none while every host answers, for a list that holds its own place as rows come and go.
 */
export function OfflineHostsLine({
  note,
  floating = false,
  ...props
}: OfflineHostsProps & {
  /** What being offline means on this page, when the shared explanation leaves something out. */
  note?: string
  floating?: boolean
}) {
  const say = useSay()
  const t = useT()
  const { c } = useTheme()
  const router = useRouter()
  const store = useStore()
  useMinute()
  const [open, setOpen] = useState(false)
  const offline = offlineOf(props)
  const notice = offlineNotice(offline, props.hosts.length, say)
  const line = notice?.kind === 'line' ? notice : null
  if (!line && floating) return null
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ height: TOUCH_TARGET, marginTop: ROOM - TOUCH_TARGET }}
      pointerEvents="box-none"
    >
      {line ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={[line.text, line.when].filter(Boolean).join(', ')}
          accessibilityHint={say('Lists the offline hosts')}
          onPress={() => setOpen(true)}
          style={({ pressed }) => ({
            height: TOUCH_TARGET,
            paddingTop: TOUCH_TARGET - ROOM,
            paddingHorizontal: space.l,
            flexDirection: 'row',
            alignItems: 'center',
            alignSelf: 'flex-start',
            maxWidth: '100%',
            gap: 6,
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <View style={{ flexShrink: 0 }}>
            <WifiOff size={13} color={c.text2} />
          </View>
          <T
            maxFontSizeMultiplier={ROW_FONT_LIMIT}
            size={font.caption}
            tone="text2"
            numberOfLines={1}
            style={{ flexShrink: 1, minWidth: 0 }}
          >
            {line.text}
          </T>
          {line.when ? (
            <T
              maxFontSizeMultiplier={ROW_FONT_LIMIT}
              size={font.caption}
              tone="text2"
              numberOfLines={1}
              style={{ flexShrink: 0, marginLeft: -2, fontVariant: ['tabular-nums'] }}
            >
              {`· ${line.when}`}
            </T>
          ) : null}
        </Pressable>
      ) : null}
      <Sheet open={open && !!line} onClose={() => setOpen(false)} title={say('Offline hosts')} scroll>
        <T size={font.control} tone="text2" style={{ paddingHorizontal: space.l }}>
          {[say(OFFLINE_LISTS_NOTE), note].filter(Boolean).join(' ')}
        </T>
        <SheetGroup>
          {offline.map((host) => {
            const connecting = host.status === 'connecting'
            const state = connecting || host.status === 'offline' ? '' : t[host.status]
            return (
              <View
                key={host.id}
                style={{
                  minHeight: 60,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: space.m,
                  paddingHorizontal: space.l,
                  paddingVertical: space.s,
                }}
              >
                <View
                  accessible
                  accessibilityLabel={[host.name, state, savedListText(host.saved, say)].filter(Boolean).join(', ')}
                  style={{ flex: 1, minWidth: 0, gap: 2 }}
                >
                  <CutText size={font.rowTitle} weight="500">
                    {host.name}
                  </CutText>
                  <CutText size={font.rowSecondary} tone="text2" lines={2}>
                    {[state, savedListText(host.saved, say)].filter(Boolean).join(' · ')}
                  </CutText>
                </View>
                {connecting ? (
                  <T size={font.control} tone="text2" accessibilityLiveRegion="polite">
                    {t.connecting}
                  </T>
                ) : host.status === 'offline' || host.status === 'hostOutdated' ? (
                  <RowAction label={say('Try again')} onPress={() => store.retry(host.id)} />
                ) : null}
              </View>
            )
          })}
        </SheetGroup>
        <SheetGroup>
          <SheetOption
            icon={Settings}
            title={t.manageHosts}
            onPress={() => {
              setOpen(false)
              afterDismissals(() => router.push({ pathname: '/settings/[section]', params: { section: 'remote' } }))
            }}
          />
        </SheetGroup>
      </Sheet>
    </View>
  )
}

/** The page's empty state while every host it lists is offline and none left anything here; null otherwise. */
export function useOfflineEmpty(props: OfflineHostsProps, icon: LucideIcon) {
  const say = useSay()
  const t = useT()
  const store = useStore()
  const offline = offlineOf(props)
  const notice = offlineNotice(offline, props.hosts.length, say)
  if (notice?.kind !== 'empty') return null
  const waiting = offline.filter((host) => host.status === 'offline')
  const connecting = !waiting.length && offline.some((host) => host.status === 'connecting')
  return (
    <Nothing
      icon={icon}
      title={notice.title}
      detail={notice.detail}
      action={
        <Button
          kind="secondary"
          title={connecting ? t.connecting : say('Try again')}
          disabled={!waiting.length}
          onPress={() => waiting.forEach((host) => store.retry(host.id))}
        />
      }
    />
  )
}

/** On a row last read from a host that is offline now, before its place. The line above the list says since when. */
export function OfflineMark() {
  const say = useSay()
  const { c } = useTheme()
  return (
    <View accessible accessibilityLabel={say('Offline')} style={{ flexShrink: 0 }}>
      <WifiOff size={12} color={c.text2} />
    </View>
  )
}
