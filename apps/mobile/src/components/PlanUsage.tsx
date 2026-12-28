import { CutText } from './CutText'
import { LoadingLine } from './LoadingLine'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ProviderIcon } from './Logos'
import { Pressable, View } from 'react-native'
import { ChartColumn, Settings } from '../icons'
import { useRouter } from 'expo-router'
import type { UsageReading } from '@ramu/shared/types'
import { AGENT_PROVIDERS, planName, providerEnabled, type AccountLogin } from '@ramu/shared/providers/providers'
import { nearLimit, ownPeak } from '@ramu/shared/providers/routing'
import {
  chosenFirst,
  hostLine,
  loginRows,
  loginsWithRoom,
  providerLoginRows,
  type ChosenPlan,
  type LoginRow,
} from '@ramu/shared/usageAcrossHosts'
import {
  groupReadingsByPlan,
  usageLeftPercent,
  usagePace,
  usageStale,
  usageTone,
  usageWindow,
} from '@ramu/shared/usage/presentation'
import { useStore } from '../runtime/store'
import { useAccountLogins } from '../runtime/useAccountLogins'
import { useAccountUsage } from '../runtime/useAccountUsage'
import { useAccountLabel } from '../runtime/accountNames'
import { AccountNamesToggle } from './AccountNamesToggle'
import { useSay } from '../i18n'
import { providerNames } from '../runtime/types'
import { font, space, useTheme } from '../theme'
import { RefreshIcon } from './RefreshIcon'
import { Card, Chip, MarkedBar, Pill, SectionLabel, Sheet, T } from './ui'
import { SheetGroup, SheetOption } from './SheetOptions'
import { afterDismissals } from '../runtime/presentation'
import { saysChanged } from '../runtime/hostSubscription'
import type { ModelChoice } from './Composer'
import { useKeptState } from '../runtime/keptState'
import { useAwayHosts } from '../runtime/awayHosts'
import { OfflineHostsLine } from './OfflineHosts'

/**
 * The limit the next message's login and model are near, or null when none is or the host is unreachable. Threads held
 * at a limit use it to say whether the limit was already reached.
 */
export function useNearLimit(computerId: string, choice: ModelChoice, enabled: boolean): UsageReading | null {
  const store = useStore()
  const preferences = store.appPreferences[computerId]
  const on = enabled && !!preferences && store.isOnline(computerId)
  const usage = useAccountUsage(computerId, on)
  if (!on) return null
  const peak = ownPeak(
    usage,
    { provider: choice.provider, model: choice.model, accountId: choice.settings?.accountId },
    preferences.providerBinaries,
    store.catalogs[computerId] ?? [],
  )
  return peak && nearLimit(peak) ? peak : null
}

/** One limit window inside a login's card, which names the plan and how fresh its readings are once for all of them. */
function PlanUsageReading({ reading: r, hideScope = false }: { reading: UsageReading; hideScope?: boolean }) {
  const { c } = useTheme()
  const { language } = useStore()
  const say = useSay()
  const now = Date.now()
  const left = usageLeftPercent(r)
  const tone = usageTone(r)
  const pace = usagePace(r, now)
  const barLabel = pace
    ? say('{0}% of the window passed, {1}% left', { 0: pace.elapsedPercent, 1: pace.leftPercent })
    : undefined
  const value =
    left === null
      ? r.source === 'notice'
        ? say('Limit reported, usage unavailable')
        : say('Not reported')
      : say('{0}% left', { 0: left })
  const id = language === 'id'
  const color = left === null ? c.text2 : tone === 'bad' ? c.bad : tone === 'warn' ? c.need : c.primary
  // How long until it resets reads at a glance; the exact time stays for when it is far off.
  const until = r.resetsAt ? r.resetsAt - now : null
  const reset =
    until === null
      ? say('No reset time reported')
      : until <= 0
        ? say('Awaiting the reset')
        : until < 24 * 60 * 60_000
          ? say('Resets in {0}', { 0: duration(until, say) })
          : say('Resets {0}', {
              0: new Date(r.resetsAt!).toLocaleString(id ? 'id-ID' : 'en-US', {
                weekday: 'short',
                hour: 'numeric',
                minute: '2-digit',
              }),
            })
  return (
    <View style={{ paddingHorizontal: space.m, paddingVertical: space.s, gap: space.s }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.s }}>
        <CutText size={font.cardTitle} weight="500" fill>
          {usageWindow(hideScope ? { ...r, scope: undefined } : r, false, language)}
        </CutText>
        {left === null ? (
          <T tone="text2" size={font.caption}>
            {value}
          </T>
        ) : (
          <T weight="700" size={font.body} style={{ color, fontVariant: ['tabular-nums'] }}>
            {left}%
          </T>
        )}
      </View>
      {left !== null ? (
        <MarkedBar
          value={left > 0 ? Math.max(2, left) : 0}
          mark={pace ? pace.expectedLeftPercent : null}
          color={color}
          height={6}
          accessibilityLabel={barLabel ?? value}
        />
      ) : null}
      <T tone="text2" size={font.caption}>
        {reset}
      </T>
    </View>
  )
}

/** "2 h 15 min", "45 min": how long until a limit resets. */
function duration(ms: number, say: ReturnType<typeof useSay>): string {
  const minutes = Math.max(1, Math.round(ms / 60_000))
  const hours = Math.floor(minutes / 60)
  return hours
    ? minutes % 60
      ? say('{0} h {1} min', { 0: hours, 1: minutes % 60 })
      : say('{0} h', { 0: hours })
    : say('{0} min', { 0: minutes })
}

function relative(at: number, say: ReturnType<typeof useSay>, id: boolean): string {
  const minutes = Math.round((Date.now() - at) / 60_000)
  if (minutes < 1) return say('just now')
  if (minutes < 60) return say('{0} min ago', { 0: minutes })
  const hours = Math.round(minutes / 60)
  if (hours < 24) return say('{0} h ago', { 0: hours })
  return new Date(at).toLocaleDateString(id ? 'id-ID' : 'en-US')
}

/** Each provider's sign-in emails by account id, from a host's logins, for matching a login across hosts. */
/** Each login's own id at its provider, which is how one account signed in on two hosts is listed once. */
const accountKeysOf = (logins: Record<string, Record<string, AccountLogin>> | undefined) =>
  Object.fromEntries(
    Object.entries(logins ?? {}).map(([provider, accounts]) => [
      provider,
      Object.fromEntries(
        Object.entries(accounts).flatMap(([id, login]) => (login.accountKey ? [[id, login.accountKey] as const] : [])),
      ),
    ]),
  )

const emailsOf = (logins: Record<string, Record<string, AccountLogin>> | undefined) =>
  Object.fromEntries(
    Object.entries(logins ?? {}).map(([provider, accounts]) => [
      provider,
      Object.fromEntries(
        Object.entries(accounts).flatMap(([id, login]) => (login.email ? [[id, login.email] as const] : [])),
      ),
    ]),
  )

/**
 * Plan usage for every login on the given hosts: one section per provider, one card per login with all its windows,
 * the login threads use marked. Opened for a thread or a choice of model, its plan leads and is marked, and every other
 * plan follows. Labels and emails stay hidden until asked for, since the phone may be showing its screen to others.
 * Readings refresh only while it is shown.
 */
export function PlanLimits({
  hosts: hostList,
  active,
  chosen,
}: {
  hosts: string[]
  active: boolean
  /** The plan it was opened for, listed first and marked. */
  chosen?: ChosenPlan
}) {
  const store = useStore()
  const [accounts, setAccounts] = useState<Record<string, UsageReading[]>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const label = useAccountLabel(undefined, 'usage')
  const say = useSay()
  const { c } = useTheme()
  const hostKey = hostList.join('\n')
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by the ids, so a caller's new array of the same hosts keeps it
  const hosts = useMemo(() => Array.from(new Set(hostList)), [hostKey])
  const logins = useAccountLogins(hosts, active)
  const refreshing = useRef<number | null>(null)
  const generation = useRef(0)
  const sequences = useRef(new Map<string, number>())
  const readAccounts = async (id: string, request: number) => {
    const sequence = (sequences.current.get(id) ?? 0) + 1
    sequences.current.set(id, sequence)
    let rows: UsageReading[]
    try {
      rows = await store.invoke(id, 'usage.accounts')
    } catch (error) {
      if (request === generation.current && sequences.current.get(id) === sequence) throw error
      return
    }
    if (request !== generation.current || sequences.current.get(id) !== sequence) return
    setAccounts((all) => ({ ...all, [id]: rows }))
    setErrors((all) => ({ ...all, [id]: '' }))
  }
  // Nothing read yet from a host in reach: a first load, not an empty list.
  const firstRead = hosts.some((id) => store.isOnline(id) && accounts[id] === undefined && !errors[id])
  const key = JSON.stringify(hosts)
  const connectionKey = JSON.stringify(hosts.map((id) => store.isOnline(id)))
  useEffect(() => {
    const request = ++generation.current
    refreshing.current = null
    setBusy(false)
    setErrors({})
    if (!active) return
    const read = (id: string) => {
      void readAccounts(id, request).catch(() => {
        if (request !== generation.current) return
        setErrors((all) => ({
          ...all,
          [id]: say('Could not load accounts. Last-known readings remain visible.'),
        }))
      })
    }
    const subscriptions = hosts
      .filter((id) => store.isOnline(id))
      .map((id) => {
        read(id)
        return store.subscribe(id, (...[channel]) => {
          if (saysChanged(channel, 'usage:changed')) read(id)
        })
      })
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps -- a counter that invalidates in-flight work; it is not a DOM ref
      ++generation.current
      for (const off of subscriptions) off()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [active, key, connectionKey, store.language] by design; the values it reads beyond these are current as of that run
  }, [active, key, connectionKey, store.language])
  const name = (id: string) => store.computers.find((h) => h.id === id)?.name ?? id
  const config = (id: string) => store.appPreferences[id]?.providerBinaries
  const multiHost = hosts.length > 1
  const listed = store.computers.filter((host) => hosts.includes(host.id))
  const offline = {
    hosts: listed,
    away: useAwayHosts(listed),
    saved: (id: string) => {
      const readings = accounts[id] ?? store.usage[id] ?? []
      return readings.length ? { at: Math.max(...readings.map((reading) => reading.updatedAt)) } : null
    },
  }
  const rows = loginRows(
    hosts.map((id) => ({
      hostId: id,
      host: name(id),
      readings: (accounts[id] ?? store.usage[id] ?? []).filter((r) => providerEnabled(config(id), r.provider)),
      emails: emailsOf(logins[id]),
      accountKeys: accountKeysOf(logins[id]),
      config: config(id),
    })),
  )
  const sections = chosenFirst(
    AGENT_PROVIDERS.flatMap((id) => {
      const own = providerLoginRows(rows, id)
      return own.length ? [{ provider: id, rows: own }] : []
    }),
    chosen,
  )
  // Claude and Codex can be asked for their usage outside a session; the others report only while they run.
  const refreshHosts = hosts.filter((id) => store.isOnline(id))
  const canRefresh = refreshHosts.length > 0
  const refresh = async () => {
    if (refreshing.current !== null || !active) return
    const request = generation.current
    refreshing.current = request
    setBusy(true)
    try {
      for (const id of refreshHosts) {
        if (request !== generation.current) break
        try {
          // Refresh never implies support for readings the provider only reports during a session.
          await store.invoke(id, 'usage.refresh')
          if (request !== generation.current) break
          await readAccounts(id, request)
        } catch {
          if (request !== generation.current) break
          setErrors((all) => ({
            ...all,
            [id]: say('Refresh unavailable. Last-known readings remain visible.'),
          }))
        }
      }
    } finally {
      if (request === generation.current) {
        refreshing.current = null
        setBusy(false)
      }
    }
  }
  const failed = hosts.filter((id) => errors[id])
  return (
    <>
      <View style={{ paddingHorizontal: space.l, paddingTop: space.s, gap: space.m }}>
        <T tone="text2" size={font.control}>
          {multiHost
            ? say('Every login on every connected host. A login signed in on several hosts shows once.')
            : say('Every login on this host. At a limit, fallback moves a thread only to a login with an API key.')}
        </T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
          <AccountNamesToggle place="usage" />
          {canRefresh ? (
            <Chip
              small
              lead={<RefreshIcon busy={busy} size={12} color={c.text2} strokeWidth={1.9} />}
              label={busy ? say('Refreshing…') : say('Refresh usage')}
              onPress={() => void refresh()}
            />
          ) : null}
        </View>
        {failed.map((id) => (
          <T key={id} tone="bad" size={font.caption}>
            {multiHost ? `${name(id)} · ${errors[id]}` : errors[id]}
          </T>
        ))}
      </View>
      <View style={{ height: space.m }} />
      <OfflineHostsLine {...offline} floating />
      {sections.length ? (
        sections.map((section) => (
          <View key={section.provider}>
            <SectionLabel
              right={
                section.rows.length > 1 ? (
                  <T size={font.caption} tone="text2">
                    {say('{0} logins · {1} with room', {
                      0: section.rows.length,
                      1: loginsWithRoom(section.rows),
                    })}
                  </T>
                ) : undefined
              }
            >
              {providerNames[section.provider]}
            </SectionLabel>
            <View style={{ gap: space.s }}>
              {section.rows.map((row) => {
                const source = row.namedBy.hostId
                const login = logins[source]?.[row.provider]?.[row.namedBy.accountId]
                // A host with a single login of the provider names it by the provider alone, as everywhere else.
                const title =
                  label(
                    row.provider,
                    row.namedBy.accountId,
                    // The host that names it may not know the email another host has for the same account.
                    login?.email || !row.email ? login : { ...login, email: row.email },
                    config(source),
                  ) ?? providerNames[row.provider]
                return (
                  <Card
                    key={row.email ?? `${row.places[0]?.hostId}/${row.places[0]?.accountId}`}
                    style={{ marginHorizontal: space.l }}
                  >
                    <LoginCard
                      row={row}
                      title={title}
                      multiHost={multiHost}
                      offline={row.where.every((place) => !store.isOnline(place.hostId))}
                    />
                  </Card>
                )
              })}
            </View>
          </View>
        ))
      ) : firstRead ? (
        <LoadingLine label={say('Reading usage…')} />
      ) : (
        <T tone="text2" style={{ padding: space.l }}>
          {say(
            'No usage reported yet. It appears once a signed-in login runs. Logins that are off or signed out are in Providers.',
          )}
        </T>
      )}
    </>
  )
}

/** Plan limits in a sheet, with links to cost and to the provider settings. */
export function PlanUsageSheet({
  hosts,
  open,
  onClose,
  onLeave,
  chosen,
  context,
}: {
  context?: ReactNode
  hosts: string[]
  open: boolean
  onClose: () => void
  /** A link goes to another page: a sheet this one opened over closes too. */
  onLeave?: () => void
  /** The plan it was opened for, listed first and marked, with every other plan after it. */
  chosen?: ChosenPlan
}) {
  const store = useStore()
  const router = useRouter()
  const say = useSay()
  return (
    <Sheet presentation="screen" open={open} onClose={onClose} title={say('Plan usage')}>
      {context}
      <PlanLimits hosts={hosts} active={open} chosen={chosen} />
      <View style={{ paddingTop: space.l }}>
        <SheetGroup>
          <SheetOption
            icon={ChartColumn}
            title={say('Cost & tokens')}
            onPress={() => {
              onClose()
              onLeave?.()
              afterDismissals(() => router.push({ pathname: '/usage', params: { tab: 'cost' } }))
            }}
          />
          <SheetOption
            icon={Settings}
            title={say('Models & access settings')}
            onPress={() => {
              if (hosts.length === 1) store.select(hosts[0]!)
              onClose()
              onLeave?.()
              afterDismissals(() => router.push('/settings/providers'))
            }}
          />
        </SheetGroup>
      </View>
    </Sheet>
  )
}

/**
 * Where a login is signed in, on one line that wraps: every host while there are few, otherwise the one using it and a
 * count of the rest that opens the full list, so a login on many hosts keeps its card short.
 */
function LoginHosts({ login, where }: { login: string; where: LoginRow['where'] }) {
  const { c } = useTheme()
  const say = useSay()
  const [expanded, setExpanded] = useKeptState(`usage-hosts:${login}`, false)
  const { shown, hidden } = hostLine(where)
  const places = expanded ? [...shown, ...hidden] : shown
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.m, rowGap: 2 }}>
      {places.map((place) => (
        <View
          key={place.hostId}
          accessibilityLabel={place.host}
          style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, flexShrink: 1 }}
        >
          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.line2 }} />
          <T size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
            {place.host}
          </T>
        </View>
      ))}
      {hidden.length ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          accessibilityHint={expanded ? undefined : hidden.map((place) => place.host).join(', ')}
          hitSlop={8}
          onPress={() => setExpanded(!expanded)}
        >
          <T size={font.caption} tone="accent">
            {expanded ? say('Fewer hosts') : say('+{0} hosts', { 0: hidden.length })}
          </T>
        </Pressable>
      ) : null}
    </View>
  )
}

/** One login: its name, whether it was chosen and its plan, where it is signed in, then each limit window. */
function LoginCard({
  row,
  title,
  multiHost,
  offline,
}: {
  row: LoginRow & { chosen: boolean }
  title: string
  multiHost: boolean
  offline: boolean
}) {
  const { c } = useTheme()
  const { language } = useStore()
  const say = useSay()
  const now = Date.now()
  const stale = offline || row.readings.every((reading) => usageStale(reading, now))
  const groups = groupReadingsByPlan(row.readings)
  return (
    <View style={{ paddingVertical: space.s }}>
      <View style={{ paddingHorizontal: space.m, paddingTop: space.xs, gap: space.xs }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
          <ProviderIcon provider={row.provider} size={16} />
          <CutText size={font.cardTitle} weight="600" style={{ flexShrink: 1 }}>
            {title}
          </CutText>
          {row.chosen ? (
            <Pill tone="accent" wash={c.accentSoft}>
              {say('Selected')}
            </Pill>
          ) : null}
          {row.plan ? <Pill>{planName(row.plan)}</Pill> : null}
        </View>
        {multiHost ? <LoginHosts login={`${row.provider}:${row.email ?? title}`} where={row.where} /> : null}
        {stale ? (
          <T size={font.caption} tone="need">
            {say('Updated {0}', { 0: relative(row.newest, say, language === 'id') })}
          </T>
        ) : null}
      </View>
      {groups.map((group) => (
        <View key={group.scope ?? '__default'}>
          {group.scope ? (
            <View style={{ paddingHorizontal: space.m, paddingTop: space.s }}>
              <CutText size={font.caption} weight="600">
                {group.scope}
              </CutText>
            </View>
          ) : null}
          {/* Two limits in a plan, the short window and the weekly one, sit side by side as on the desktop: both read
              at a glance and the card is half as tall. More than two, or a wide text size, stack. */}
          <View style={group.readings.length === 2 ? { flexDirection: 'row' } : undefined}>
            {group.readings.map((reading, index) => (
              <View key={`${reading.window}:${index}`} style={group.readings.length === 2 ? { flex: 1 } : undefined}>
                <PlanUsageReading reading={reading} hideScope={group.scope !== null} />
              </View>
            ))}
          </View>
        </View>
      ))}
    </View>
  )
}
