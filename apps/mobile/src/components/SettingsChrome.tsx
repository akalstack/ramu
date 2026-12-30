import { useEffect, useState, type ComponentProps } from 'react'
import { Platform, Pressable, View } from 'react-native'
import {
  Bell,
  Brain,
  ChartColumn,
  ChevronDown,
  CircleUserRound,
  Cpu,
  GitBranch,
  GitPullRequest,
  Globe,
  Info,
  Laptop,
  Layers,
  MessagesSquare,
  MonitorCog,
  MonitorSmartphone,
  Palette,
  RepositoryGlyph,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Target,
  ThreadGlyph,
  UsersRound,
  type LucideIcon,
} from '../icons'
import { font, space, useTheme } from '../theme'
import { ramuGrants, settingsAttention } from '@ramu/shared/grants'
import { scopeLabel } from '@ramu/shared/settingScopes'
import { Header } from './Screen'
import { HostSheet } from './HostChip'
import { SheetGroup, SheetOption } from './SheetOptions'
import { grantPreferences, useHostGrants } from './GrantSettings'
import { ConnectionDot, Pill, T } from './ui'
import { useSay, useT } from '../i18n'
import { useStore, useStoreFields } from '../runtime/store'
import { accountEndedAt, onAccountChanged } from '../runtime/account'
import { useHostSettings } from '../runtime/useHostSettings'
import type { SettingsSection } from '../runtime/settingsModel'
import { sectionScope } from '../runtime/settingsPageHost'
import { PickSheet } from './PickSheet'

// The desktop's icons for the same sections.
const icons: Record<SettingsSection, LucideIcon> = {
  appearance: Palette,
  git: GitBranch,
  browser: Globe,
  computer: MonitorCog,
  devices: Smartphone,
  threads: ThreadGlyph,
  goals: Target,
  models: Layers,
  usage: ChartColumn,
  'agent-setup': ShieldCheck,
  review: GitPullRequest,
  identities: UsersRound,
  account: CircleUserRound,
  providers: Cpu,
  workflows: Sparkles,
  memory: Brain,
  system: Laptop,
  remote: MonitorSmartphone,
  notifications: Bell,
  'chat-apps': MessagesSquare,
  projects: RepositoryGlyph,
  about: Info,
}

/** A section's icon, the desktop's own for the same section. */
export const sectionIcon = (section: SettingsSection): LucideIcon => icons[section]

/** When the account signed this phone out; followed while shown. */
function usePhoneSignInEnded(): number | null {
  const [at, setAt] = useState<number | null>(null)
  useEffect(() => {
    const read = () => void accountEndedAt().then(setAt, () => {})
    read()
    return onAccountChanged(read)
  }, [])
  return at
}

/**
 * What in Settings needs the person on the selected host, each with the page and button that fix it: Settings lists
 * them on top. Also returns that host's settings, which Settings shows its values from.
 */
export function useSettingsAttention() {
  const { selected, computers } = useStore()
  const host = useHostSettings(selected)
  const [hostGrants] = useHostGrants(selected)
  const endedAt = usePhoneSignInEnded()
  const attention = settingsAttention({
    // A host's own ended sign-in is in Needs you, which signs that host in; this page is the phone's account.
    accountEnded: endedAt ? { on: new Date(endedAt).toLocaleDateString(), device: 'phone' } : null,
    grants: host.state.status === 'ready' ? ramuGrants({ ...hostGrants, preferences: grantPreferences(host) }) : [],
    outdatedHosts: computers.filter((computer) => computer.status === 'hostOutdated').map((computer) => computer.name),
  })
  return { attention, host }
}

/** Marks a settings page that changes only this phone, not the host its other pages edit. */
export function PhoneTag() {
  const say = useSay()
  return (
    <View style={{ marginLeft: space.xs / 2 }}>
      <Pill icon={Smartphone}>{say(Platform.OS === 'web' ? 'Browser' : 'Phone')}</Pill>
    </View>
  )
}

/**
 * The line under a page's title in its bar, saying where its settings live: Every host, This phone, or the host a host
 * page edits, which switches from there when more than one host is connected. On an every-host page with more than one
 * paired host it is a chooser between every host and one of them (`pageHost`). It stands in for a phone-wide host
 * picker, and sits in the bar so it never lines up under the back button.
 */
function PageScope({
  section,
  chooser,
  pageHost,
  onChoose,
}: {
  section: SettingsSection
  /** An every-host page that may be set to one host. */
  chooser: boolean
  pageHost?: string
  onChoose: () => void
}) {
  const say = useSay()
  const { computers, selected } = useStore()
  const scope = sectionScope(section)
  const name = (id: string) => computers.find((computer) => computer.id === id)?.name ?? say('This host')
  const label =
    scope === 'device'
      ? say('This device')
      : scope === 'everywhere' && pageHost
        ? name(pageHost)
        : scopeLabel(scope, name(selected), say)
  // Another host is worth choosing when one answers beside this one, and always once this one is down.
  const online = computers.filter((computer) => computer.status === 'online')
  const otherLinked = computers.some((computer) => computer.id !== selected && computer.status !== 'revoked')
  const switchable =
    scope === 'host'
      ? online.length > 1 || (otherLinked && !online.some((computer) => computer.id === selected))
      : scope === 'everywhere' && chooser && computers.length > 1
  return switchable ? (
    <ChooserLine label={label} onPress={onChoose} />
  ) : (
    <T size={font.caption} tone="text2" numberOfLines={1}>
      {label}
    </T>
  )
}

/** The bar's second line when it names a host that can be switched: tap for the others. */
function ChooserLine({ label, onPress }: { label: string; onPress: () => void }) {
  const say = useSay()
  const { c } = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={say('On {0}. Choose another host', { 0: label })}
      hitSlop={8}
      onPress={onPress}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}
    >
      <T size={font.caption} tone="text2" weight="500" numberOfLines={1}>
        {label}
      </T>
      <ChevronDown size={12} color={c.text2} />
    </Pressable>
  )
}

/**
 * The one host a screen about a single host shows, and its switcher, offered with more than one linked host. It starts
 * on the host `asked` for (Resources asks for the last opened thread's), else the browsing host, else one that can answer, and then stays put: a host dropping
 * offline must not move the screen's actions to another. Choosing here leaves the browsing host as it is. `subtitle`
 * goes in the header and `sheet` in the screen's body; `onChosen` hears each choice, for a screen that keeps it.
 */
export function useHostChoice(
  asked?: string,
  onChosen?: (host: string) => void,
  /** A page that can list every host at once: whether it does, and choosing that. */
  every?: { on: boolean; choose: () => void },
) {
  const t = useT()
  const { computers, selected } = useStoreFields((store) => ({
    computers: store.computers,
    selected: store.selected,
  }))
  const [open, setOpen] = useState(false)
  const linked = computers.filter((computer) => computer.status !== 'revoked')
  const answers = linked.filter((computer) => computer.status === 'online' && computer.access !== 'viewer')
  const fallback = () =>
    (
      linked.find((computer) => computer.id === asked) ??
      answers.find((computer) => computer.id === selected) ??
      answers[0] ??
      linked.find((computer) => computer.id === selected) ??
      linked[0]
    )?.id ?? ''
  const [chosen, setChosen] = useState(fallback)
  const computer = linked.find((entry) => entry.id === chosen) ?? linked.find((entry) => entry.id === fallback())
  const several = linked.length > 1
  const choose = (host: string) => {
    setChosen(host)
    onChosen?.(host)
  }
  return {
    host: computer?.id ?? '',
    several,
    choose,
    subtitle:
      several && computer ? (
        <ChooserLine
          label={
            every?.on
              ? t.allHosts
              : computer.status === 'online'
                ? computer.name
                : `${computer.name} · ${t[computer.status]}`
          }
          onPress={() => setOpen(true)}
        />
      ) : undefined,
    sheet: several ? (
      <HostSheet
        open={open}
        onClose={() => setOpen(false)}
        all={every?.on}
        onAll={every ? (all) => all && every.choose() : undefined}
        value={every?.on ? undefined : computer?.id}
        onChoose={choose}
      />
    ) : null,
  }
}

/** Where an every-host page's changes go: every host, or one host alone, offline ones included. */
function PageHostSheet({
  open,
  onClose,
  pageHost,
  onPageHost,
}: {
  open: boolean
  onClose: () => void
  pageHost?: string
  onPageHost: (host: string | undefined) => void
}) {
  const say = useSay()
  const { computers } = useStore()
  const choose = (host: string | undefined) => {
    onPageHost(host)
    onClose()
  }
  return (
    <PickSheet open={open} onClose={onClose} title={say('Host these settings apply to')}>
      <SheetGroup>
        <SheetOption
          title={say('Every host')}
          help={say('Changes apply to every host')}
          selected={!pageHost}
          onPress={() => choose(undefined)}
        />
        {computers.map((computer) => (
          <SheetOption
            key={computer.id}
            title={computer.name}
            help={say('Changes apply only to {0}.', { 0: computer.name })}
            trailing={<ConnectionDot status={computer.status} />}
            selected={computer.id === pageHost}
            onPress={() => choose(computer.id)}
          />
        ))}
      </SheetGroup>
    </PickSheet>
  )
}

/**
 * A settings screen's bar. With `scope`, the page's scope is the title's second line. Nothing sits at the trailing edge, where iOS slides the title on a swipe back.
 */
export function SettingsHeader({
  scope,
  pageHost,
  onPageHost,
  ...props
}: Omit<ComponentProps<typeof Header>, 'right' | 'subtitle'> & {
  scope?: SettingsSection
  /** On an every-host page, the one host its changes go to; undefined for every host. */
  pageHost?: string
  /** Offers the every-host page's chooser between every host and one of them. */
  onPageHost?: (host: string | undefined) => void
}) {
  const [open, setOpen] = useState(false)
  const choosing = !!scope && !!onPageHost && sectionScope(scope) === 'everywhere'
  return (
    <>
      <Header
        {...props}
        subtitle={
          scope ? (
            <PageScope
              section={scope}
              chooser={choosing}
              pageHost={choosing ? pageHost : undefined}
              onChoose={() => setOpen(true)}
            />
          ) : undefined
        }
      />
      {choosing && onPageHost ? (
        <PageHostSheet open={open} onClose={() => setOpen(false)} pageHost={pageHost} onPageHost={onPageHost} />
      ) : scope ? (
        <HostSheet open={open} onClose={() => setOpen(false)} />
      ) : null}
    </>
  )
}
