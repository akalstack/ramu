import { useState } from 'react'
import { openLink } from '../../runtime/feedback'
import { PluginSettings } from '../../components/PluginSettings'
import { AccountSettings } from '../../components/AccountSettings'
import { IdentitySettings } from '../../components/IdentitySettings'
import { AbilitySummary } from '../../components/AbilitySummary'
import { HostAddressSheet } from '../../components/HostAddressSheet'
import { HostNames } from '../../components/HostNames'
import { HostUpdates } from '../../components/HostUpdates'
import { AccountHostList, useAccountHosts } from '../../components/AccountHostList'
import { showToast } from '../../runtime/toast'
import { DeviceIcon } from '../../components/DeviceIcon'
import { hostOfUrl, networkName } from '@ramu/shared/networkLabel'
import { Alert, Platform, View } from 'react-native'
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router'
import Constants from 'expo-constants'
import { Check, ChevronRight, ExternalLink, Plus, RefreshCw } from '../../icons'
import { font, space, useTheme, type Appearance, type TextSize } from '../../theme'
import { counts, useStore, type Language } from '../../runtime/store'
import { sectionById, type SettingsSection } from '../../runtime/settingsModel'
import { settingsSectionOf } from '@ramu/shared/settingsMenu'
import { THREAD_LIST_KEY, readThreadList, type ThreadListMode } from '../../runtime/threadGroups'
import { useHostSettings } from '../../runtime/useHostSettings'
import { translate } from '@ramu/shared/i18n'
import {
  BUSY_MODE_DEVICE_KEY,
  MODEL_WARNING_DEVICE_KEY,
  readBusyMode,
  readModelWarning,
  type BusyMode,
  type ModelWarning,
} from '../../runtime/busyMode'
import { useScopedChoice } from '../../runtime/useScopedChoice'
import { ScopedChoiceRow } from '../../components/ScopedChoiceRow'
import {
  PUSH_CATEGORIES,
  PUSH_MUTED_KEY,
  isCategoryOn,
  parseSwitched,
  type PushCategory,
} from '../../runtime/pushCategories'
import { ago, useT, useSay } from '../../i18n'
import { accountName } from '@ramu/shared/providers/providers'
import { useAccountLogins } from '../../runtime/useAccountLogins'
import { Screen, useScrolledUnderBar } from '../../components/Screen'
import { SettingScroll } from '../../components/SettingHighlight'
import { PlanUsageReading, PlanUsageSummary } from '../../components/PlanUsage'
import { useUsageReveal } from '../../runtime/usageReveal'
import { Card, ConnectionDot, Divider, Row, SectionLabel, Segmented, T } from '../../components/ui'
import { SettingsHeader } from '../../components/SettingsChrome'
import { RulesSettings } from '../../components/RulesSettings'
import { AgentSetupSettings, MemoryList } from '../../components/AgentSetupSettings'
import { VoiceSettings } from '../../components/VoiceSettings'
import { ProviderCompatibility } from '../../components/ProviderCompatibility'
import { HostingStatus } from '../../components/HostingStatus'
import { MediaStatus } from '../../components/MediaStatus'
import { ComputerUseSettings, TestDeviceSettings } from '../../components/ComputerUseSettings'
import { ThemeLibrary } from '../../components/ThemeLibrary'
import { Hint, HostGroups, RowLabel, ToggleRow } from '../../components/SettingRows'
import { PermissionNeeded } from '../../components/DevicePermissions'
import { SavedApprovals } from '../../components/SavedApprovals'
import { UsageSharingRows } from '../../components/UsageSharing'
import { ManagedSkills } from '../../components/ManagedSkills'
import { BrowserDefaultProfile } from '../../components/BrowserDefaultProfile'
import { ScopeControl } from '../../components/ScopeControl'
import { PhonePermissions } from '../../components/DevicePermissions'

function AppearancePage() {
  const say = useSay()
  const { appearance, setAppearance, textSize, setTextSize } = useTheme()
  const { language, setLanguage, drafts, setDraft } = useStore()
  const t = useT()
  return (
    <>
      <SectionLabel>{say('Theme')}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        <Segmented<Appearance>
          style={{ margin: space.m }}
          value={appearance}
          onChange={setAppearance}
          options={[
            { key: 'system', label: say('System') },
            { key: 'light', label: say('Light') },
            { key: 'dark', label: say('Dark') },
          ]}
        />
      </Card>
      <ScopeControl
        field="appearance"
        overridden={appearance !== 'system'}
        inheritedLabel={say('System')}
        onUseInherited={() => setAppearance('system')}
      />
      <ThemeLibrary />
      <SectionLabel>{t.textSizeLabel}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        <Segmented<TextSize>
          style={{ margin: space.m }}
          value={textSize}
          onChange={setTextSize}
          options={[
            { key: 'default', label: t.textSizeDefault },
            { key: 'large', label: t.textSizeLarge },
            { key: 'larger', label: t.textSizeLarger },
          ]}
        />
      </Card>
      <Hint>{t.textSizeHint}</Hint>
      <ScopeControl
        field="textSize"
        overridden={textSize !== 'default'}
        inheritedLabel={t.textSizeDefault}
        onUseInherited={() => setTextSize('default')}
      />
      <SectionLabel>{say('Language')}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        <Segmented<Language>
          style={{ margin: space.m }}
          value={language}
          onChange={setLanguage}
          options={[
            { key: 'en', label: 'English' },
            { key: 'id', label: 'Bahasa Indonesia' },
          ]}
        />
      </Card>
      <Hint>{say('Only changes this phone. Each computer keeps its own language.')}</Hint>
      <SectionLabel>{say('Feedback')}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        <ToggleRow
          title={say('Haptic feedback')}
          help={say('A light tap when you switch tabs, pick an option or copy text.')}
          value={drafts.haptics !== 'off'}
          onChange={(on) => setDraft('haptics', on ? '' : 'off')}
        />
      </Card>
      <VoiceSettings />
    </>
  )
}

/**
 * How a message sent while the agent works, and the warning before a model change, behave: for all devices (the
 * computer's own setting), all your phones (kept on the computer), or this phone alone.
 */
function BusyBehavior({ host, locked }: { host: ReturnType<typeof useHostSettings>; locked: boolean }) {
  const { appPreferences } = useStore()
  const t = useT()
  const say = useSay()
  const computerId = host.computerId
  const ready = host.state.status === 'ready'
  const allBlocked = locked ? ('permission' as const) : ready ? undefined : ('offline' as const)
  // The live snapshot shows a save at once; the store's copy covers the moment before it loads.
  const hostValue = (path: 'busyMessageAction' | 'warnModelChange' | 'recentChatMode') =>
    ready ? host.read(path) : appPreferences[computerId]?.[path]
  const busy = useScopedChoice<BusyMode>({
    computerId,
    field: 'queueWhileBusy',
    deviceKey: BUSY_MODE_DEVICE_KEY,
    fallback: 'steer',
    read: readBusyMode,
    toShared: (value) => value,
    all: {
      value: hostValue('busyMessageAction'),
      blocked: allBlocked,
      save: (value) => host.set('busyMessageAction', value),
    },
  })
  const warning = useScopedChoice<ModelWarning>({
    computerId,
    field: 'modelChangeWarning',
    deviceKey: MODEL_WARNING_DEVICE_KEY,
    fallback: 'on',
    read: readModelWarning,
    toShared: (value) => value === 'on',
    all: {
      value: hostValue('warnModelChange'),
      blocked: allBlocked,
      save: (value) => host.set('warnModelChange', value === 'on'),
    },
  })
  const threadList = useScopedChoice<ThreadListMode>({
    computerId,
    field: 'recentChatMode',
    deviceKey: THREAD_LIST_KEY,
    fallback: 'projects',
    read: readThreadList,
    toShared: (value) => value === 'recent',
    all: {
      value: hostValue('recentChatMode'),
      blocked: allBlocked,
      save: (value) => host.set('recentChatMode', value === 'recent'),
    },
  })
  return (
    <>
      <SectionLabel>{t.yourPreferences}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        <ScopedChoiceRow<BusyMode>
          title="Messages while working"
          help={t.busyHint}
          control={busy}
          options={[
            { key: 'steer', label: t.steer },
            { key: 'queue', label: t.queue },
          ]}
        />
        <Divider inset={space.l} />
        <ScopedChoiceRow<ModelWarning>
          title="Warn before changing model"
          help={t.modelWarnHint}
          control={warning}
          options={[
            { key: 'on', label: t.modelWarnOn },
            { key: 'off', label: t.modelWarnOff },
          ]}
        />
        <Divider inset={space.l} />
        <ScopedChoiceRow<ThreadListMode>
          title="Thread list shows"
          help={say(
            'Projects groups threads under their project. Recent threads lists every thread by latest activity.',
          )}
          control={threadList}
          options={[
            { key: 'projects', label: say('Projects') },
            { key: 'recent', label: say('Recent threads') },
          ]}
        />
      </Card>
    </>
  )
}

function Notifications({ host, name }: { host: ReturnType<typeof useHostSettings>; name?: string }) {
  const say = useSay()
  const { drafts, setDraft, enablePush, disablePush, setPushCategory } = useStore()
  const t = useT()
  const pushOn = drafts['push-enabled'] === 'yes'
  const labels: Record<PushCategory, [string, string]> = {
    input: [t.alertInput, t.alertInputHelp],
    failed: [t.alertFailed, t.alertFailedHelp],
    done: [t.alertDone, t.alertDoneHelp],
    scheduled: [t.alertScheduled, t.alertScheduledHelp],
    artifacts: [say('Artifacts'), say('Notifications from artifacts you allowed to notify, in their own words.')],
  }
  return (
    <>
      <SectionLabel>{say('This phone')}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        <ToggleRow
          title={say('Background alerts')}
          help={say('Get alerts from your paired hosts when a task needs your attention.')}
          value={pushOn}
          onChange={(on) => {
            void (on ? enablePush() : disablePush()).catch((e) => Alert.alert(say('Notifications'), e.message))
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
      {pushOn ? (
        <>
          <SectionLabel>{t.alertsWhen}</SectionLabel>
          <Card style={{ marginHorizontal: space.l }}>
            {PUSH_CATEGORIES.map((category, index) => (
              <View key={category}>
                {index ? <Divider inset={space.l} /> : null}
                <ToggleRow
                  title={labels[category][0]}
                  help={labels[category][1]}
                  value={isCategoryOn(drafts[PUSH_MUTED_KEY], category)}
                  onChange={(on) => setPushCategory(category, on)}
                />
              </View>
            ))}
          </Card>
          <ScopeControl
            field="notifyCompletion"
            overridden={parseSwitched(drafts[PUSH_MUTED_KEY]).length > 0}
            inheritedLabel={t.alertsDefaults}
            onUseInherited={() => {
              // Back to each alert's own default; permission and registration are untouched.
              for (const category of parseSwitched(drafts[PUSH_MUTED_KEY]))
                setPushCategory(category, !isCategoryOn(drafts[PUSH_MUTED_KEY], category))
            }}
          />
          <Hint>{t.alertsPermissionSeparate}</Hint>
        </>
      ) : null}
      <HostGroups section="notifications" host={host} name={name} />
      <Hint>{say('Alerts only reach you if “Background alerts” is on and this computer is paired.')}</Hint>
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
  return (
    <>
      <SectionLabel>{say('Paired computers')}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        {computers.map((computer, index) => (
          <View key={computer.id}>
            {index ? <Divider inset={space.m + 24 + space.m} /> : null}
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
                  <T size={font.caption} tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
                    {[
                      computer.status !== 'online' && computer.lastSeen
                        ? `${t[computer.status]} · ${ago(computer.lastSeen)}`
                        : t[computer.status],
                      say(networkName(hostOfUrl(computer.address))),
                    ].join(' · ')}
                  </T>
                </View>
              </View>
              {computer.id === selected ? <Check size={17} color={c.primary} /> : null}
            </Row>
          </View>
        ))}
        {computers.length ? <Divider inset={space.m + 24 + space.m} /> : null}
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
                help={`${say(networkName(hostOfUrl(pc.address)))} · ${hostOfUrl(pc.address)}`}
              />
              <ChevronRight size={16} color={c.muted} />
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
                  <RefreshCw size={16} color={c.muted} />
                </Row>
              </>
            ) : null}
            {pc.access !== 'viewer' ? (
              <>
                <Divider inset={space.l} />
                <Row onPress={() => router.push('/devices')}>
                  <RowLabel
                    title={say('Devices')}
                    help={say('See, rename and remove the phones and computers paired with it, or connect a new one.')}
                  />
                  <ChevronRight size={16} color={c.muted} />
                </Row>
              </>
            ) : null}
          </Card>
          {pc.status === 'online' || pc.status === 'hostOutdated' ? (
            <View style={{ marginHorizontal: space.l, marginTop: space.m }}>
              <HostUpdates hostId={pc.id} name={pc.name} running={running} />
            </View>
          ) : null}
          <Card style={{ marginHorizontal: space.l, marginTop: space.l }}>
            {pc.status === 'revoked' || (pc.error && pc.status !== 'hostOutdated' && pc.status !== 'appOutdated') ? (
              <>
                <Row onPress={() => router.push('/pair')}>
                  <RowLabel title={say('Pair again')} />
                  <ChevronRight size={16} color={c.muted} />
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
          {addressOpen ? <HostAddressSheet key={pc.id} computer={pc} onClose={() => setAddressOpen(false)} /> : null}
        </>
      ) : null}
    </>
  )
}

const REPO = 'https://github.com/akalstack/ramu'

/** This phone's Ramu: its version, then where to read more, ask or report, each opening in the browser. */
function About() {
  const say = useSay()
  const { c } = useTheme()
  // The Ramu release this build came from, as the desktop and the host show it, rather than the store's plain number.
  const release = Constants.expoConfig?.extra?.releaseVersion
  const version = typeof release === 'string' ? release : (Constants.expoConfig?.version ?? '0.1.0')
  const links: { title: string; help: string; url: string }[] = [
    { title: 'What’s new', help: 'Release notes for this version.', url: `${REPO}/releases/tag/v${version}` },
    { title: 'Documentation', help: 'Guides to every feature.', url: `${REPO}/tree/main/docs/guide` },
    {
      title: 'Report a problem',
      help: 'Opens an issue with this version filled in.',
      url: `${REPO}/issues/new?${new URLSearchParams({
        template: 'bug_report.yml',
        environment: `Ramu ${version} on ${Platform.OS === 'ios' ? 'iOS' : 'Android'} ${String(Platform.Version)}`,
      })}`,
    },
    { title: 'Source code', help: 'Ramu is open source, under the MIT License.', url: REPO },
  ]
  return (
    <>
      <SectionLabel>Ramu</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        <Row>
          <T style={{ flex: 1 }}>{say('Version')}</T>
          <T tone="muted">{version}</T>
        </Row>
      </Card>
      <SectionLabel>{say('Help & feedback')}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        {links.map((link, index) => (
          <View key={link.title}>
            {index ? <Divider inset={space.l} /> : null}
            <Row onPress={() => void openLink(link.url)}>
              <RowLabel title={say(link.title)} help={say(link.help)} />
              <ExternalLink size={16} color={c.muted} />
            </Row>
          </View>
        ))}
      </Card>
      <SectionLabel>{say('Privacy')}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        <UsageSharingRows />
      </Card>
    </>
  )
}

function Usage({ computer }: { computer: string }) {
  const { usage, appPreferences } = useStore()
  const say = useSay()
  const readings = usage[computer] ?? []
  const logins = useAccountLogins([computer], readings.length > 0)[computer]
  const reveal = useUsageReveal()
  return (
    <>
      <SectionLabel>{say('Plan usage')}</SectionLabel>
      <PlanUsageSummary hostIds={[computer]} />
      <Card style={{ marginHorizontal: space.l }}>
        {readings.length ? (
          readings.map((r, i) => (
            <View key={`${r.provider}:${r.accountId ?? 'default'}:${r.window}:${r.scope ?? ''}`}>
              {i ? <Divider inset={space.m} /> : null}
              <PlanUsageReading
                reading={r}
                account={accountName(
                  appPreferences[computer]?.providerBinaries,
                  r.provider,
                  r.accountId ?? 'default',
                  logins?.[r.provider]?.[r.accountId ?? 'default'],
                  say,
                  reveal,
                )}
              />
            </View>
          ))
        ) : (
          <T size={font.control} tone="muted" style={{ padding: space.m }}>
            {say('Unavailable — this computer has not reported usage.')}
          </T>
        )}
      </Card>
    </>
  )
}

/** What the desktop edits that the phone leaves to it, so a missing row is explained rather than puzzling. */
const desktopOnly: Partial<Record<SettingsSection, string>> = {
  browser: 'Creating, importing and clearing browser profiles, and downloads, are managed in Ramu on the host.',
  providers: 'Provider executable paths and sign-in are managed in Ramu on the host.',
  models: 'Model sets, the fallback order and the provider for each ability are edited in Ramu on the host.',
  memory: 'Installing and editing skills, and their model choices, are managed in Ramu on the host.',
  git: 'Hosting accounts and their tokens are added in Ramu on the host.',
}

/** Sections that draw panels of their own beside the host's plain settings (skills and rules, memories, plugins…). */
const SECTION_PANELS = new Set<string>([
  'notifications',
  'account',
  'providers',
  'chats',
  'git',
  'agent-setup',
  'plugins',
  'skills',
  'identities',
  'models',
  'memory',
  'browser',
])

export default function SettingsSectionPage() {
  const edge = useScrolledUnderBar()
  const { section: param, target, from } = useLocalSearchParams<{ section: string; target?: string; from?: string }>()
  const router = useRouter()
  const section = sectionById(String(param))
  const { computers, selected, language, mayUse } = useStore()
  const host = useHostSettings(selected)
  // Without the host's Change settings permission the rows read only, with a request instead of saves it would refuse.
  const locked = !mayUse(selected, 'settings')
  const name = computers.find((computer) => computer.id === selected)?.name
  // Cost & tokens moved out of Settings; a link to its old page opens Usage.
  if (param === 'usage') return <Redirect href="/usage" />
  // A section folded into another, such as Permissions into Rules and environment, opens the one that holds it now.
  const folded = section ? undefined : settingsSectionOf(String(param))
  if (folded && sectionById(folded))
    return (
      <Redirect
        href={{ pathname: '/settings/[section]', params: { section: folded, ...(target ? { target } : {}) } }}
      />
    )
  if (!section) return null
  const id = section.id
  const note = desktopOnly[id]
  return (
    <Screen bg="window">
      <SettingsHeader
        host={section.scope === 'host'}
        align="center"
        title={translate(language, section.label)}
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
        {section.scope === 'host' && locked && computers.find((c) => c.id === selected)?.access !== 'viewer' ? (
          <View style={{ paddingHorizontal: space.l, paddingBottom: space.m }}>
            <PermissionNeeded computerId={selected} permission="settings" />
          </View>
        ) : null}
        {id === 'appearance' ? <AppearancePage /> : null}
        {id === 'notifications' ? <Notifications host={host} name={name} /> : null}
        {id === 'remote' ? <Computers /> : null}
        {id === 'about' ? <About /> : null}
        {id === 'account' ? (
          <AccountSettings
            onConnected={from === 'onboarding' ? () => router.canGoBack() && router.back() : undefined}
          />
        ) : null}
        {id === 'providers' ? (
          <ProviderCompatibility key={`ProviderCompatibility:${selected}`} hostId={selected} locked={locked} />
        ) : null}
        {id === 'providers' ? <MediaStatus key={`MediaStatus:${selected}`} hostId={selected} /> : null}
        {id === 'providers' ? <Usage computer={selected} /> : null}
        {id === 'chats' ? <BusyBehavior key={`BusyBehavior:${selected}`} host={host} locked={locked} /> : null}
        {id === 'computer' ? <ComputerUseSettings key={`ComputerUseSettings:${selected}`} hostId={selected} /> : null}
        {id === 'devices' ? <TestDeviceSettings key={`TestDeviceSettings:${selected}`} hostId={selected} /> : null}
        {id === 'git' ? <HostingStatus key={`HostingStatus:${selected}`} hostId={selected} /> : null}
        {id === 'agent-setup' ? <RulesSettings key={`RulesSettings:${selected}`} hostId={selected} /> : null}
        {id === 'skills' ? <ManagedSkills key={`ManagedSkills:${selected}`} hostId={selected} locked={locked} /> : null}
        {id === 'plugins' ? <PluginSettings key={`PluginSettings:${selected}`} hostId={selected} /> : null}
        {id === 'plugins' ? <AgentSetupSettings key={`AgentSetupSettings:${selected}`} hostId={selected} /> : null}
        {id === 'identities' ? (
          <IdentitySettings key={`IdentitySettings:${selected}`} hostId={selected} locked={locked} />
        ) : null}
        {section.scope === 'host' && id !== 'computer' && id !== 'devices' ? (
          <HostGroups section={id} host={host} name={name} locked={locked} withPanels={SECTION_PANELS.has(id)} />
        ) : null}
        {id === 'models' ? <AbilitySummary key={`AbilitySummary:${selected}`} hostId={selected} /> : null}
        {id === 'memory' ? <MemoryList key={`MemoryList:${selected}`} hostId={selected} /> : null}
        {id === 'browser' ? (
          <BrowserDefaultProfile key={`BrowserDefaultProfile:${selected}`} host={host} locked={locked} />
        ) : null}
        {id === 'agent-setup' ? (
          <SavedApprovals key={`SavedApprovals:${selected}`} hostId={selected} locked={locked} />
        ) : null}
        {note ? <Hint>{translate(language, note)}</Hint> : null}
      </SettingScroll>
    </Screen>
  )
}
