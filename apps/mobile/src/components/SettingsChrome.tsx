import { useState, type ComponentProps } from 'react'
import { Pressable, View } from 'react-native'
import {
  Bell,
  Brain,
  CalendarClock,
  Target,
  Globe,
  GitBranch,
  GitPullRequest,
  Info,
  Laptop,
  Layers,
  MessageSquare,
  MessagesSquare,
  MonitorCog,
  MonitorSmartphone,
  Palette,
  UsersRound,
  CircleUserRound,
  Cpu,
  ShieldCheck,
  Smartphone,
  Sparkles,
  type LucideIcon,
  ChartColumn,
  ChevronDown,
} from '../icons'
import { font, radius, space, useTheme } from '../theme'
import { ramuGrants, settingsAttention } from '@ramu/shared/grants'
import { SECTION_SCOPES, scopeLabel } from '@ramu/shared/settingScopes'
import type { SettingsMenuId } from '@ramu/shared/settingsMenu'
import { Header } from './Screen'
import { HostSheet } from './HostChip'
import { grantPreferences, useHostGrants } from './GrantSettings'
import { T } from './ui'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { useHostSettings } from '../runtime/useHostSettings'
import type { SettingsSection } from '../runtime/settingsModel'

// The desktop's icons for the same sections.
const icons: Record<SettingsSection, LucideIcon> = {
  appearance: Palette,
  git: GitBranch,
  browser: Globe,
  computer: MonitorCog,
  devices: Smartphone,
  threads: MessageSquare,
  goals: Target,
  models: Layers,
  usage: ChartColumn,
  'agent-setup': ShieldCheck,
  review: GitPullRequest,
  routines: CalendarClock,
  identities: UsersRound,
  account: CircleUserRound,
  providers: Cpu,
  accounts: CircleUserRound,
  workflows: Sparkles,
  memory: Brain,
  system: Laptop,
  remote: MonitorSmartphone,
  notifications: Bell,
  'chat-apps': MessagesSquare,
  about: Info,
}

/** A section's icon, the desktop's own for the same section. */
export const sectionIcon = (section: SettingsSection): LucideIcon => icons[section]

/**
 * What in Settings needs the person on the selected host, each with the page and button that fix it: Settings lists
 * them on top. Also returns that host's settings, which Settings shows its values from.
 */
export function useSettingsAttention() {
  const { selected, computers } = useStore()
  const host = useHostSettings(selected)
  const [hostGrants] = useHostGrants(selected)
  const attention = settingsAttention({
    grants: host.state.status === 'ready' ? ramuGrants({ ...hostGrants, preferences: grantPreferences(host) }) : [],
    outdatedHosts: computers.filter((computer) => computer.status === 'hostOutdated').map((computer) => computer.name),
  })
  return { attention, host }
}

/** Marks a settings page that changes only this phone, not the host its other pages edit. */
export function PhoneTag() {
  const say = useSay()
  const { c } = useTheme()
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 3,
        height: 20,
        paddingHorizontal: 6,
        borderRadius: radius.full,
        borderWidth: 1,
        borderColor: c.line,
        marginLeft: space.xs / 2,
      }}
    >
      <Smartphone size={11} color={c.text3} />
      <T size={font.caption} weight="500" tone="text3">
        {say('Phone')}
      </T>
    </View>
  )
}

/**
 * The line under a page's title in its bar, saying where its settings live: Every host, This phone, or the host a host
 * page edits, which switches from there when more than one host is connected. It stands in for a phone-wide host
 * picker, and sits in the bar so it never lines up under the back button.
 */
/** The page's scope under its title; without a section the page edits the selected host. */
function PageScope({ section, onChoose }: { section?: SettingsSection; onChoose: () => void }) {
  const say = useSay()
  const { c } = useTheme()
  const { computers, selected } = useStore()
  const scope = section
    ? (SECTION_SCOPES[(section === 'account' || section === 'providers' ? 'accounts' : section) as SettingsMenuId] ??
      'everywhere')
    : 'host'
  const name = computers.find((computer) => computer.id === selected)?.name ?? say('This host')
  const label = scope === 'device' ? say('This phone') : scopeLabel(scope, name, say)
  const switchable = scope === 'host' && computers.filter((computer) => computer.status === 'online').length > 1
  return switchable ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={say('On {0}. Choose another host', { 0: label })}
      hitSlop={8}
      onPress={onChoose}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}
    >
      <T size={font.caption} tone="text2" weight="500" numberOfLines={1}>
        {label}
      </T>
      <ChevronDown size={12} color={c.text2} />
    </Pressable>
  ) : (
    <T size={font.caption} tone="text2" numberOfLines={1}>
      {label}
    </T>
  )
}

/**
 * A settings screen's bar. With `scope`, the page's scope is the title's second line; with `host`, that line names the
 * host the page edits. Nothing sits at the trailing edge, where iOS slides the title on a swipe back.
 */
export function SettingsHeader({
  host,
  scope,
  ...props
}: Omit<ComponentProps<typeof Header>, 'right' | 'subtitle'> & { host?: boolean; scope?: SettingsSection }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Header
        {...props}
        subtitle={scope || host ? <PageScope section={scope} onChoose={() => setOpen(true)} /> : undefined}
      />
      {host || scope ? <HostSheet open={open} onClose={() => setOpen(false)} /> : null}
    </>
  )
}
