import { useState } from 'react'
import { openLink } from '../../runtime/feedback'
import { GrantSettings } from '../../components/GrantSettings'
import { AccountSettings } from '../../components/AccountSettings'
import { IdentitySettings } from '../../components/IdentitySettings'
import { ProjectsSettings } from '../../components/ProjectsSettings'
import { HostAddressSheet } from '../../components/HostAddressSheet'
import { HostUnreachable, useHostConnecting } from '../../components/HostUnreachable'
import { HostNames } from '../../components/HostNames'
import { HostUpdates } from '../../components/HostUpdates'
import { PairedDevices } from '../../components/PairedDevices'
import { AccountHostList, useAccountHosts } from '../../components/AccountHostList'
import { showError, showToast } from '../../runtime/toast'
import { DeviceIcon } from '../../components/DeviceIcon'
import { hostOfUrl, networkName } from '@ramu/shared/networkLabel'
import { newerVersion } from '@ramu/shared/version'
import { Alert, Linking, Platform, View } from 'react-native'
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router'
import { appRelease } from '../../runtime/appRelease'
import { Archive, Check, ChevronRight, ExternalLink, Plus, RefreshCw } from '../../icons'
import { font, space, useTheme, type Appearance, type TextSize } from '../../theme'
import { counts } from '../../runtime/hostCounts'
import { useStore, type Language } from '../../runtime/store'
import { sectionById, settingsHref, settingsRouteFor, type SettingsSection } from '../../runtime/settingsModel'
import { useHostSettings } from '../../runtime/useHostSettings'
import { notifyState } from '../../runtime/onboardingModel'
import { usePushPermission } from '../../runtime/usePushPermission'
import { sectionScope, usePageHost } from '../../runtime/settingsPageHost'
import { formatWhen } from '../../runtime/routineModel'
import { translate } from '@ramu/shared/i18n'
import { catalogEntryFor } from '@ramu/shared/settingsCatalog'
import { BUSY_MODE_DEVICE_KEY, readBusyMode, type BusyMode } from '../../runtime/busyMode'
import { OPEN_ON_KEY, openOnOf } from '../../runtime/openOn'
import { CHAT_TOOL_CALLS_KEY, TOOL_CALLS_KEY } from '../../runtime/toolCallRows'
import {
  CHAT_TOOL_CALLS_SHOWN,
  TOOL_CALLS_HIDDEN,
  chatToolCallDisplayOf,
  toolCallDisplayOf,
} from '@ramu/shared/chat/toolCallDisplay'
import { THREAD_COST_HIDDEN, THREAD_COST_KEY, threadCostShown } from '@ramu/shared/usageCost'
import { useScopedChoice } from '../../runtime/useScopedChoice'
import { ScopedChoiceRow } from '../../components/ScopedChoiceRow'
import { ago, useT, useSay } from '../../i18n'
import { Screen, useScrolledUnderBar } from '../../components/Screen'
import { SettingScroll } from '../../components/SettingHighlight'
import { PlanLimits } from '../../components/PlanUsage'
import { ShowAccountNamesRow } from '../../components/AccountNamesToggle'
import { Card, ConnectionDot, Divider, InsetGroup, Row, SectionLabel, T, iconRowDivider } from '../../components/ui'
import { SheetSlot } from '../../components/SheetSlot'
import { GroupRow } from '../../components/ListRow'
import { SettingsHeader } from '../../components/SettingsChrome'
import { RulesSettings } from '../../components/RulesSettings'
import { MemoryList } from '../../components/AgentSetupSettings'
import { VoiceSettings } from '../../components/VoiceSettings'
import { ProviderCompatibility } from '../../components/ProviderCompatibility'
import { HostingStatus } from '../../components/HostingStatus'
import { ForgeAccounts } from '../../components/ForgeAccounts'
import { EnvironmentSettings } from '../../components/EnvironmentSettings'
import { ModelSetSettings } from '../../components/ModelSetSettings'
import { ComputerUseSettings, TestDeviceSettings } from '../../components/ComputerUseSettings'
import { ThemeLibrary } from '../../components/ThemeLibrary'
import { ChoiceRow, Hint, HostGroups, RowLabel, ToggleRow, useUnusedNotices } from '../../components/SettingRows'
import { CurrencyRow } from '../../components/CurrencyRow'
import { ChatApps } from '../../components/ChatApps'
import { CleanUpNow } from '../../components/WorkHosts'
import { PermissionNeeded } from '../../components/DevicePermissions'
import { SavedApprovals } from '../../components/SavedApprovals'
import { UsageSharingRows } from '../../components/UsageSharing'
import { PullRequestLinks } from '../../components/PullRequestLinks'
import { BrowserDefaultProfile } from '../../components/BrowserDefaultProfile'
import { ScopeControl } from '../../components/ScopeControl'
import { PhonePermissions } from '../../components/DevicePermissions'

/** This phone's look and feel, one row per setting: each choice opens its own sheet and applies at once. */
function AppearancePage() {
  const say = useSay()
  const { appearance, setAppearance, textSize, setTextSize } = useTheme()
  const { drafts, setDraft, language, setLanguage } = useStore()
  const t = useT()
  return (
    <>
      <SectionLabel>{say('Display')}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        <ChoiceRow
          title={say('Theme')}
          value={appearance}
          onChange={(value) => setAppearance(value as Appearance)}
          options={[
            { value: 'system', label: say('System') },
            { value: 'light', label: say('Light') },
            { value: 'dark', label: say('Dark') },
          ]}
        />
        <Divider inset={space.l} />
        <ChoiceRow
          title={t.textSizeLabel}
          help={t.textSizeHint}
          value={textSize}
          onChange={(value) => setTextSize(value as TextSize)}
          options={[
            { value: 'default', label: t.textSizeDefault },
            { value: 'large', label: t.textSizeLarge },
            { value: 'larger', label: t.textSizeLarger },
          ]}
        />
      </Card>
      <ScopeControl
        field="appearance"
        overridden={appearance !== 'system'}
        inheritedLabel={say('System')}
        onUseInherited={() => setAppearance('system')}
      />
      <ScopeControl
        field="textSize"
        overridden={textSize !== 'default'}
        inheritedLabel={t.textSizeDefault}
        onUseInherited={() => setTextSize('default')}
      />
      <ThemeLibrary />
      <SectionLabel>{say('General')}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        <ChoiceRow
          title={say('Open Ramu on')}
          help={say('Choose what Ramu shows when it starts. Saved on this device only.')}
          value={openOnOf(drafts[OPEN_ON_KEY])}
          onChange={(value) => setDraft(OPEN_ON_KEY, value === 'last' ? 'last' : '')}
          options={[
            { value: 'last', label: say('Where you left off') },
            { value: 'threads', label: say('Work') },
          ]}
        />
        <Divider inset={space.l} />
        <ChoiceRow
          title={say('Language')}
          help={say('Only changes this device. Each computer keeps its own language.')}
          value={language}
          onChange={(value) => setLanguage(value as Language)}
          // Each language by its own name.
          options={[
            { value: 'en', label: 'English' },
            { value: 'id', label: 'Bahasa Indonesia' },
          ]}
        />
        <Divider inset={space.l} />
        <CurrencyRow />
        <Divider inset={space.l} />
        <ToggleRow
          title={say('Show cost on threads')}
          help={say(
            'Shows what each thread used so far in its header. The Cost page shows costs either way. Saved on this device only.',
          )}
          value={threadCostShown(drafts[THREAD_COST_KEY])}
          onChange={(on) => setDraft(THREAD_COST_KEY, on ? '' : THREAD_COST_HIDDEN)}
        />
        {Platform.OS !== 'web' ? (
          <>
            <Divider inset={space.l} />
            <ToggleRow
              title={say('Haptic feedback')}
              help={say('A light tap when you switch tabs, pick an option or copy text.')}
              value={drafts.haptics !== 'off'}
              onChange={(on) => setDraft('haptics', on ? '' : 'off')}
            />
          </>
        ) : null}
      </Card>
      <VoiceSettings />
    </>
  )
}

/** Settings › Threads › Archived: the one place archived chats and threads are listed. */
function ArchivedThreadsLink() {
  const say = useSay()
  const router = useRouter()
  return (
    // The space a section label would leave above it; the next group's label spaces it from what follows.
    <InsetGroup style={{ marginTop: space.l }}>
      <GroupRow
        icon={Archive}
        title={say('Archived')}
        detail={say('Projects and threads you archived')}
        onPress={() => router.push('/archived')}
      />
    </InsetGroup>
  )
}

/** What chats and threads show on this phone, each with its own choice. */
function TranscriptSettings() {
  const { drafts, setDraft } = useStore()
  const say = useSay()
  return (
    <>
      <SectionLabel>{say('Transcript')}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        <ToggleRow
          title={say('Show tool calls in projects')}
          help={say(
            'Off by default. Each reply keeps one line you can open to see the steps. Saved on this device only.',
          )}
          value={chatToolCallDisplayOf(drafts[CHAT_TOOL_CALLS_KEY]) === 'shown'}
          onChange={(on) => setDraft(CHAT_TOOL_CALLS_KEY, on ? CHAT_TOOL_CALLS_SHOWN : '')}
        />
        <Divider inset={space.l} />
        <ToggleRow
          title={say('Show tool calls in threads')}
          help={say(
            'Turn off to read only the conversation in threads: your messages, the agent’s replies and what needs you. Saved on this device only.',
          )}
          value={toolCallDisplayOf(drafts[TOOL_CALLS_KEY]) === 'shown'}
          onChange={(on) => setDraft(TOOL_CALLS_KEY, on ? '' : TOOL_CALLS_HIDDEN)}
        />
      </Card>
    </>
  )
}

/**
 * How a message sent while the agent works behaves: for all devices (the computer's own setting), all your phones
 * (kept on the computer), or this phone alone.
 */
function BusyBehavior({ host, locked }: { host: ReturnType<typeof useHostSettings>; locked: boolean }) {
  const { appPreferences } = useStore()
  const t = useT()
  const say = useSay()
  // The shared catalog's words, as the desktop's row has them.
  const busyEntry = catalogEntryFor('busyMessageAction')
  const computerId = host.computerId
  const ready = host.state.status === 'ready'
  const allBlocked = locked ? ('permission' as const) : ready ? undefined : ('offline' as const)
  // The live snapshot shows a save at once; the store's copy covers the moment before it loads.
  const busy = useScopedChoice<BusyMode>({
    computerId,
    field: 'queueWhileBusy',
    deviceKey: BUSY_MODE_DEVICE_KEY,
    fallback: 'steer',
    read: readBusyMode,
    toShared: (value) => value,
    all: {
      value: ready ? host.read('busyMessageAction') : appPreferences[computerId]?.busyMessageAction,
      blocked: allBlocked,
      save: (value) => host.set('busyMessageAction', value),
    },
  })
  return (
    <>
      <SectionLabel>{t.yourPreferences}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        <ScopedChoiceRow<BusyMode>
          title={busyEntry?.title ?? 'Messages while working'}
          help={busyEntry?.help ? say(busyEntry.help) : t.busyHint}
          control={busy}
          options={(['steer', 'queue'] as const).map((key) => {
            const label = busyEntry?.options?.find((option) => option.value === key)?.label
            return { key, label: label ? say(label) : key === 'steer' ? t.steer : t.queue }
          })}
        />
      </Card>
    </>
  )
}

/** Whether notifications reach this phone, then the host's switches under the desktop's names and in its order. */
function Notifications({
  host,
  name,
  locked,
}: {
  host: ReturnType<typeof useHostSettings>
  name?: string
  locked: boolean
}) {
  const say = useSay()
  const { drafts, setDraft, enablePush, disablePush } = useStore()
  const unused = useUnusedNotices(host)
  const { permission } = usePushPermission()
  const pushOn = drafts['push-enabled'] === 'yes'
  const blocked = notifyState(permission, pushOn) === 'blocked'
  return (
    <>
      <SectionLabel>{say('This phone')}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        <ToggleRow
          title={say('Notifications on this phone')}
          help={say(
            blocked
              ? 'Your phone is not letting Ramu notify you. Turn this on to open its settings.'
              : 'From every host paired with this phone, while you are not using Ramu. They name the thread or project, also on the lock screen, and pass through Expo and Apple or Google.',
          )}
          value={pushOn && !blocked}
          onChange={(on) => {
            if (on && blocked) return void Linking.openSettings()
            void (on ? enablePush() : disablePush()).catch((error) =>
              showError(error instanceof Error ? error.message : String(error)),
            )
          }}
        />
        {Platform.OS === 'ios' ? (
          <>
            <Divider inset={space.l} />
            <ToggleRow
              title={say('Live Activities')}
              help={say('Track ongoing work on your Lock Screen and Dynamic Island.')}
              value={drafts['live-activities-enabled'] !== 'no'}
              onChange={(on) => setDraft('live-activities-enabled', on ? 'yes' : 'no')}
            />
          </>
        ) : null}
      </Card>
      <HostGroups section="notifications" host={host} name={name} locked={locked} withPanels unused={unused} />
      <Hint>{say('A device asking to pair always notifies you, and so does a new one that was added.')}</Hint>
    </>
  )
}

/**
 * Every host this phone uses, in one place: pick the one settings and new threads go to, connect the ones on the Ramu
 * account, and keep, reconnect, move, update or forget the chosen one. The desktop keeps the same under Hosts you use.
 */
function Computers() {
  const say = useSay()
  const t = useT()
  const router = useRouter()
  const { c } = useTheme()
  const { computers, chats, selected, select, retry, setConnected, forget } = useStore()
  const [addressOpen, setAddressOpen] = useState(false)
  const accountHosts = useAccountHosts()
  const pc = computers.find((computer) => computer.id === selected)
  const running = pc ? counts(chats, pc.id).running : 0
  const phone = appRelease()
  // An older host is what usually explains a missing feature or fix, so the row says so.
  const hostVersionText = (version: string) =>
    newerVersion(phone, version)
      ? say('Ramu {0}, older than this device', { 0: version })
      : say('Ramu {0}', { 0: version })
  return (
    <>
      <SectionLabel>{say('Hosts')}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        {computers.map((computer, index) => (
          <View key={computer.id}>
            {index ? <Divider {...iconRowDivider(24)} /> : null}
            <Row
              accessibilityRole="radio"
              accessibilityState={{ selected: computer.id === selected }}
              onPress={() => select(computer.id)}
            >
              <View style={{ width: 24, alignItems: 'center' }}>
                <DeviceIcon os={computer.system} name={computer.name} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <T numberOfLines={1}>{computer.name}</T>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <ConnectionDot status={computer.status} />
                  <T size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
                    {[
                      computer.status !== 'online' && computer.lastSeen
                        ? `${t[computer.status]} · ${ago(computer.lastSeen)}`
                        : t[computer.status],
                      say(networkName(hostOfUrl(computer.address))),
                      ...(computer.version ? [hostVersionText(computer.version)] : []),
                    ].join(' · ')}
                  </T>
                </View>
              </View>
              {computer.id === selected ? <Check size={17} color={c.primary} /> : null}
            </Row>
          </View>
        ))}
        {computers.length ? <Divider {...iconRowDivider(24)} /> : null}
        <Row onPress={() => router.push('/pair')}>
          <View style={{ width: 24, alignItems: 'center' }}>
            <Plus size={17} color={c.primary} />
          </View>
          <T tone="accent">{say('Pair a computer')}</T>
        </Row>
      </Card>
      <Hint>{say('Settings and new threads go to the checked computer.')}</Hint>
      {accountHosts.hosts.some((host) => !computers.some((computer) => computer.hostId === host.hostKey)) ? (
        <>
          <SectionLabel>{say('On your Ramu account')}</SectionLabel>
          <View style={{ marginHorizontal: space.l }}>
            <AccountHostList
              hosts={accountHosts.hosts}
              onPaired={(name) => showToast(say('Connected to {name} through your Ramu account.', { name }))}
            />
          </View>
        </>
      ) : null}
      {pc ? (
        <>
          <PairedDevices key={`PairedDevices:${pc.id}`} computerId={pc.id} name={pc.name} />
          <PhonePermissions computerId={pc.id} />
          <SectionLabel>{say('Names')}</SectionLabel>
          <HostNames key={`HostNames:${pc.id}`} computer={pc} />
          <SectionLabel>{say('Connection')}</SectionLabel>
          <Card style={{ marginHorizontal: space.l }}>
            {pc.status !== 'revoked' ? (
              <>
                <ToggleRow
                  title={t.keepConnected}
                  help={say('Agents keep running on each computer. The phone follows them while the app is open.')}
                  value={pc.status !== 'paused'}
                  onChange={(on) => void setConnected(pc.id, on)}
                />
                <Divider inset={space.l} />
              </>
            ) : null}
            <Row onPress={() => setAddressOpen(true)}>
              <RowLabel
                title={say('Network')}
                help={[
                  `${say(networkName(hostOfUrl(pc.address)))} · ${hostOfUrl(pc.address)}`,
                  ...(pc.sealKey
                    ? [say('Encrypted end to end')]
                    : [
                        say(
                          'Update Ramu on that host, then connect once on its network, or pair again, to encrypt this connection end to end.',
                        ),
                      ]),
                ].join(' · ')}
              />
              <ChevronRight size={16} color={c.text2} />
            </Row>
            {(pc.status !== 'online' && pc.status !== 'paused') || pc.error ? (
              <>
                <Divider inset={space.l} />
                <Row style={{ paddingVertical: space.m }} onPress={() => retry(pc.id)}>
                  <RowLabel
                    title={say('Reconnect')}
                    help={
                      pc.error ??
                      (pc.deviceId && pc.status === 'offline' && !pc.lastSeen
                        ? t.grantedUnreachable
                        : say('Refresh the connection to this host.'))
                    }
                  />
                  <RefreshCw size={16} color={c.text2} />
                </Row>
              </>
            ) : null}
          </Card>
          {pc.status === 'online' || pc.status === 'hostOutdated' ? (
            <HostUpdates hostId={pc.id} name={pc.name} running={running} />
          ) : null}
          <Card style={{ marginHorizontal: space.l, marginTop: space.l }}>
            {pc.status === 'revoked' || (pc.error && pc.status !== 'hostOutdated' && pc.status !== 'appOutdated') ? (
              <>
                <Row onPress={() => router.push('/pair')}>
                  <RowLabel title={say('Pair again')} />
                  <ChevronRight size={16} color={c.text2} />
                </Row>
                <Divider inset={space.l} />
              </>
            ) : null}
            <Row
              onPress={() =>
                Alert.alert(say('Forget {0}?', { 0: pc.name }), t.forgetHostDraftHint, [
                  { text: say('Cancel'), style: 'cancel' },
                  {
                    text: say('Forget'),
                    style: 'destructive',
                    onPress: () =>
                      void forget(pc.id).catch((error) =>
                        Alert.alert(t.forgetHostFailed, error instanceof Error ? error.message : String(error)),
                      ),
                  },
                ])
              }
            >
              <T tone="bad">{say('Forget {0}', { 0: pc.name })}</T>
            </Row>
          </Card>
          <SheetSlot>
            {addressOpen ? <HostAddressSheet key={pc.id} computer={pc} onClose={() => setAddressOpen(false)} /> : null}
          </SheetSlot>
        </>
      ) : null}
    </>
  )
}

const REPO = 'https://github.com/akalstack/ramu'

/**
 * The chosen host's Ramu on About: its version with checking and installing its update, or why this phone cannot do
 * that and where to.
 */
function HostAbout() {
  const say = useSay()
  const { computers, chats, selected, mayUse } = useStore()
  const computer = computers.find((entry) => entry.id === selected)
  const connecting = useHostConnecting(selected)
  if (!computer) return null
  const reachable = computer.status === 'online' || computer.status === 'hostOutdated'
  const viewOnly = computer.access === 'viewer'
  const allowed = mayUse(computer.id, 'settings')
  if (reachable && !viewOnly && allowed)
    return (
      <HostUpdates
        key={`about-${computer.id}`}
        hostId={computer.id}
        name={computer.name}
        running={counts(chats, computer.id).running}
        about
      />
    )
  return (
    <>
      <SectionLabel>{say('Updates on {0}', { 0: computer.name })}</SectionLabel>
      <Card style={{ marginHorizontal: space.l, padding: space.l, gap: space.xs }}>
        {computer.version ? <T>{say('Ramu {0}', { 0: computer.version })}</T> : null}
        <T size={font.caption} tone="text2">
          {!reachable
            ? connecting
              ? say('Connecting…')
              : say('{0} is offline. Connect it to see its version and update it.', { 0: computer.name })
            : viewOnly
              ? say('This device may only view {0}. Update Ramu on that host, in Settings → About.', {
                  0: computer.name,
                })
              : say('Updating Ramu on {0} from here needs Change settings there.', { 0: computer.name })}
        </T>
      </Card>
      {reachable && !viewOnly ? (
        <View style={{ paddingHorizontal: space.l, paddingTop: space.s }}>
          <PermissionNeeded computerId={computer.id} permission="settings" />
        </View>
      ) : null}
    </>
  )
}

/** This phone's Ramu and the chosen host's, then where to read more, ask or report, each opening in the browser. */
function About() {
  const say = useSay()
  const { c } = useTheme()
  const version = appRelease()
  const links: { title: string; help: string; url: string }[] = [
    { title: 'What’s new', help: 'Release notes for this version.', url: `${REPO}/releases/tag/v${version}` },
    { title: 'Documentation', help: 'Guides to every feature.', url: `${REPO}/tree/main/docs/guide` },
    {
      title: 'Report a problem',
      help: 'Opens an issue with this version filled in.',
      url: `${REPO}/issues/new?${new URLSearchParams({
        template: 'bug_report.yml',
        environment: `Ramu ${version} on ${Platform.OS === 'web' ? 'a browser' : `${Platform.OS === 'ios' ? 'iOS' : 'Android'} ${String(Platform.Version)}`}`,
      })}`,
    },
    { title: 'Source code', help: 'Ramu is open source, under the MIT License.', url: REPO },
  ]
  return (
    <>
      <SectionLabel>{say('This device')}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        <Row>
          <T style={{ flex: 1 }}>{say('Version')}</T>
          <T tone="text2">{version}</T>
        </Row>
      </Card>
      <HostAbout />
      <SectionLabel>{say('Help & feedback')}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        {links.map((link, index) => (
          <View key={link.title}>
            {index ? <Divider inset={space.l} /> : null}
            <Row onPress={() => void openLink(link.url)}>
              <RowLabel title={say(link.title)} help={say(link.help)} />
              <ExternalLink size={16} color={c.text2} />
            </Row>
          </View>
        ))}
      </Card>
      <SectionLabel>{say('Privacy')}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        <ShowAccountNamesRow />
        <Divider inset={space.l} />
        <UsageSharingRows />
      </Card>
    </>
  )
}

/** Every plan signed in on this host, in the same list as Usage and the usage sheets. */
function Usage({ computer }: { computer: string }) {
  const say = useSay()
  return (
    <>
      <SectionLabel>{say('Plan usage')}</SectionLabel>
      <PlanLimits hosts={[computer]} active />
    </>
  )
}

/** What the desktop edits that the phone leaves to it, so a missing row is explained rather than puzzling. */
const desktopOnly: Partial<Record<SettingsSection, string>> = {
  browser: 'Creating, importing and clearing browser profiles, and downloads, are managed in Ramu on the host.',
  providers: 'Executable paths are set in Ramu on the host.',
  memory: 'Installing and editing skills, and their model choices, are managed in Ramu on the host.',
}

/** Sections that draw panels of their own beside the host's plain settings (skills and rules, memories, connectors…). */
const SECTION_PANELS = new Set<string>([
  'account',
  'providers',
  'threads',
  'git',
  'agent-setup',
  'identities',
  'models',
  'memory',
  'browser',
  'workflows',
  'projects',
  'chat-apps',
])

export default function SettingsSectionPage() {
  const edge = useScrolledUnderBar()
  const { section: param, target, from } = useLocalSearchParams<{ section: string; target?: string; from?: string }>()
  const router = useRouter()
  // Links name the desktop's section ids; one the phone keeps elsewhere or under another page goes there instead.
  const route = settingsRouteFor(param ? String(param) : null, target ? String(target) : undefined)
  const section = route.kind === 'section' ? sectionById(route.section) : undefined
  const { computers, selected, language, mayUse } = useStore()
  // An every-host page set to one host shows that host's own values and changes it alone.
  const [pageHost, setPageHost] = usePageHost(section?.id, computers)
  const shown = pageHost ?? selected
  const host = useHostSettings(shown, !!pageHost, section?.scope === 'host')
  // Without the host's Change settings permission the rows read only, with a request instead of saves it would refuse.
  const locked = !mayUse(shown, 'settings')
  const { c } = useTheme()
  const name = computers.find((computer) => computer.id === shown)?.name
  if (!section || section.id !== param)
    return <Redirect href={settingsHref(param, target ? String(target) : undefined)} />
  const id = section.id
  const note = desktopOnly[id]
  const down = host.state.status === 'offline'
  // Hosts and About list or name the host themselves, and a page about this phone needs none.
  const blocked = down && section.scope === 'host' && sectionScope(id) !== 'device' && id !== 'remote' && id !== 'about'
  return (
    <Screen bg="window">
      <SettingsHeader
        align="center"
        title={translate(language, section.label)}
        scope={id}
        pageHost={pageHost}
        onPageHost={setPageHost}
        scrollEdge
        scrolled={edge.scrolled}
      />
      <SettingScroll
        target={target ? String(target) : undefined}
        onScroll={edge.onScroll}
        scrollEventThrottle={16}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: space.xl * 2 }}
      >
        {section.scope === 'host' && locked && computers.find((c) => c.id === shown)?.access !== 'viewer' ? (
          <View style={{ paddingHorizontal: space.l, paddingBottom: space.m }}>
            <PermissionNeeded computerId={shown} permission="settings" />
          </View>
        ) : null}
        {pageHost && name ? (
          <View style={{ paddingBottom: space.s }}>
            <Hint>
              {host.lastKnown
                ? translate(language, 'Last known values, from {0}', {
                    0: formatWhen(host.lastKnown.at, undefined, language),
                  })
                : translate(language, 'Changes apply only to {0}.', { 0: name })}
            </Hint>
          </View>
        ) : null}
        {blocked ? (
          <HostUnreachable
            hostId={shown}
            onChoose={pageHost ? setPageHost : undefined}
            message={
              name
                ? translate(
                    language,
                    "{0} is not reachable, so its settings can't be shown. Phone settings still work.",
                    {
                      0: name,
                    },
                  )
                : translate(
                    language,
                    "This computer is not reachable, so its settings can't be shown. Phone settings still work.",
                  )
            }
          />
        ) : null}
        {id === 'appearance' ? <AppearancePage /> : null}
        {id === 'notifications' ? <Notifications host={host} name={name} locked={locked} /> : null}
        {id === 'remote' ? <Computers /> : null}
        {id === 'about' ? <About /> : null}
        {id === 'account' ? (
          <AccountSettings
            onConnected={from === 'onboarding' ? () => router.canGoBack() && router.back() : undefined}
          />
        ) : null}
        {id === 'providers' ? (
          <ProviderCompatibility key={`Providers:${selected}`} hostId={selected} locked={locked} />
        ) : null}
        {id === 'providers' ? <Usage computer={selected} /> : null}
        {/* Archived is a place, not a preference, so it stands in its own group above them. */}
        {id === 'threads' ? <ArchivedThreadsLink /> : null}
        {id === 'threads' ? <TranscriptSettings /> : null}
        {id === 'threads' ? <BusyBehavior key={`BusyBehavior:${shown}`} host={host} locked={locked} /> : null}
        {id === 'computer' ? <ComputerUseSettings key={`ComputerUseSettings:${selected}`} hostId={selected} /> : null}
        {id === 'devices' ? <TestDeviceSettings key={`TestDeviceSettings:${selected}`} hostId={selected} /> : null}
        {id === 'git' ? <HostingStatus key={`HostingStatus:${selected}`} hostId={selected} /> : null}
        {id === 'git' ? <ForgeAccounts key={`ForgeAccounts:${selected}`} hostId={selected} locked={locked} /> : null}
        {id === 'agent-setup' && !down ? <RulesSettings key={`RulesSettings:${selected}`} hostId={selected} /> : null}
        {id === 'agent-setup' ? (
          <EnvironmentSettings key={`EnvironmentSettings:${selected}`} hostId={selected} locked={locked} />
        ) : null}
        {id === 'projects' && !down ? (
          <ProjectsSettings key={`ProjectsSettings:${selected}`} hostId={selected} locked={locked} />
        ) : null}
        {id === 'identities' ? (
          <IdentitySettings key={`IdentitySettings:${selected}`} hostId={selected} locked={locked} />
        ) : null}
        {id === 'workflows' ? <GrantSettings key={`GrantSettings:${shown}`} host={host} locked={locked} /> : null}
        {section.scope === 'host' && id !== 'computer' && id !== 'devices' && id !== 'notifications' ? (
          <HostGroups section={id} host={host} name={name} locked={locked} withPanels={SECTION_PANELS.has(id)} />
        ) : null}
        {id === 'chat-apps' && !down ? <ChatApps key={`ChatApps:${shown}`} hostId={shown} /> : null}
        {id === 'threads' ? <CleanUpNow hostId={host.computerId} disabled={locked} /> : null}
        {id === 'models' ? <ModelSetSettings key={`ModelSetSettings:${shown}`} host={host} locked={locked} /> : null}
        {id === 'memory' ? (
          <>
            {/* Searching, editing and history live on their own screen; this page keeps the quick review list. */}
            <Card>
              <Row
                accessibilityLabel={translate(language, 'Manage memories')}
                onPress={() => router.push({ pathname: '/memory', params: { host: selected } })}
              >
                <T style={{ flex: 1 }}>{translate(language, 'Manage memories')}</T>
                <ChevronRight size={16} color={c.text2} />
              </Row>
            </Card>
            {down ? null : <MemoryList key={`MemoryList:${selected}`} hostId={selected} />}
          </>
        ) : null}
        {id === 'browser' ? <PullRequestLinks /> : null}
        {id === 'browser' ? (
          <BrowserDefaultProfile key={`BrowserDefaultProfile:${shown}`} host={host} locked={locked} />
        ) : null}
        {id === 'agent-setup' ? (
          <SavedApprovals key={`SavedApprovals:${selected}`} hostId={selected} locked={locked} />
        ) : null}
        {note ? <Hint>{translate(language, note)}</Hint> : null}
      </SettingScroll>
    </Screen>
  )
}
