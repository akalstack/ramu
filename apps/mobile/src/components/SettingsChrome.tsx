import { useState, type ComponentProps } from 'react'
import { Platform, View } from 'react-native'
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
import { radius, useTheme } from '../theme'
import { Header } from './Screen'
import { HostChipButton, HostSheet } from './HostChip'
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

/** The tinted square a section (or a view search finds, by its own icon) wears in the menu, as on the desktop. */
export function SectionIcon(props: { section: SettingsSection } | { icon: LucideIcon }) {
  const { c } = useTheme()
  const Icon = 'icon' in props ? props.icon : icons[props.section]
  return (
    <View
      style={{
        width: 30,
        height: 30,
        borderRadius: radius.s,
        backgroundColor: Platform.OS === 'android' ? 'transparent' : c.fill,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Icon size={16} color={c.text2} strokeWidth={1.8} />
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
