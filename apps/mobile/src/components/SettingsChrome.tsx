import { useState, type ComponentProps } from 'react'
import { View } from 'react-native'
import {
  Bell,
  BookOpen,
  Brain,
  CalendarClock,
  Cpu,
  Globe,
  GitBranch,
  GitPullRequest,
  Info,
  Laptop,
  Layers,
  MessageSquare,
  MonitorCog,
  MonitorSmartphone,
  Palette,
  Plug,
  Puzzle,
  UsersRound,
  CircleUserRound,
  ShieldCheck,
  Smartphone,
  Sparkles,
  type LucideIcon,
  ChartColumn,
} from '../icons'
import { font, radius, space, useTheme } from '../theme'
import { ramuGrants, settingsAttention } from '@ramu/shared/grants'
import { Header } from './Screen'
import { HostChipButton, HostSheet } from './HostChip'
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
  providers: Cpu,
  models: Layers,
  usage: ChartColumn,
  'agent-setup': ShieldCheck,
  connectors: Plug,
  plugins: Puzzle,
  skills: BookOpen,
  review: GitPullRequest,
  routines: CalendarClock,
  identities: UsersRound,
  account: CircleUserRound,
  workflows: Sparkles,
  memory: Brain,
  system: Laptop,
  remote: MonitorSmartphone,
  notifications: Bell,
  about: Info,
}

/** A section's icon, the desktop's own for the same section. */
export const sectionIcon = (section: SettingsSection): LucideIcon => icons[section]

/**
 * What in Settings needs the person on the selected host, each with the page and button that fix it: Settings lists
 * them on top and More counts them. Also returns that host's settings, which Settings shows its values from.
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
 * A settings screen's bar. With `host`, the host its pages edit stays named at the trailing edge, wherever the page is
 * scrolled, and switches from there.
 */
export function SettingsHeader({ host, ...props }: Omit<ComponentProps<typeof Header>, 'right'> & { host?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Header {...props} right={host ? <HostChipButton compact onOpen={() => setOpen(true)} /> : undefined} />
      {host ? <HostSheet open={open} onClose={() => setOpen(false)} /> : null}
    </>
  )
}
