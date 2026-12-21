import { useEffect, useState } from 'react'
import { Alert, Pressable, useWindowDimensions, View } from 'react-native'
import { ACTING_KINDS, displayName, installedParts, reviewKinds } from '@ramu/shared/browseCatalog'
import { claudeCodeProviderNote, type ClaudeCodeBatchResult } from '@ramu/shared/claudeCodePlugins'
import {
  PERMISSION_LABEL,
  pluginAppliesIn,
  TRUST_LABEL,
  type InstalledPlugin,
  type PermissionKind,
  type PluginListing,
  type PluginReview,
} from '@ramu/shared/plugins'
import {
  canInstallFor,
  defaultPluginUse,
  installButtonLabel,
  pluginUseEqual,
  pluginUseOf,
  type PluginUse,
} from '@ramu/shared/pluginUse'
import { listedParts, updateAsk, type PluginReviews, type ReviewAsk } from '@ramu/shared/pluginReviews'
import { providerAccountRows } from '@ramu/shared/providers/providers'
import type { Project } from '@ramu/shared/types'
import { useSay } from '../i18n'
import { messageOf } from '../runtime/customize'
import { useAccountLabel } from '../runtime/accountNames'
import { useStore } from '../runtime/store'
import { font, sheetLayout, space } from '../theme'
import { ClaudeBatchStatus } from './ClaudeBatchStatus'
import { ExtensionIcon } from './ExtensionIcon'
import { LoadingLine } from './LoadingLine'
import { PluginUsePicker } from './PluginUsePicker'
import { ActionError } from './Screen'
import { RowLabel } from './SettingRows'
import { SheetGroup, SheetOption } from './SheetOptions'
import { TrustPill } from './TrustPill'
import { Button, Card, Row, SectionLabel, T, Toggle } from './ui'

const NEVER_FOLDED: readonly PermissionKind[] = ['commands', 'secrets']

/** A plugin's mark, who vouches for it, its version and what it says it is. */
function PluginHeader({
  name,
  trust,
  facts,
  description,
}: {
  name: string
  trust: InstalledPlugin['trust'] | null
  facts: (string | null)[]
  description: string
}) {
  return (
    <View style={{ paddingHorizontal: space.l, gap: space.s }}>
      <View style={{ flexDirection: 'row', gap: space.m }}>
        <ExtensionIcon name={name} size={44} />
        <View style={{ flex: 1, gap: 4, alignItems: 'flex-start' }}>
          {trust ? <TrustPill trust={trust} /> : null}
          <T size={font.caption} tone="text2">
            {facts.filter(Boolean).join(' · ')}
          </T>
        </View>
      </View>
      {description ? <T>{description}</T> : null}
    </View>
  )
}

function FoldedSource({ text }: { text: string }) {
  const say = useSay()
  const [open, setOpen] = useState(false)
  return (
    <View style={{ paddingHorizontal: space.l, gap: 4 }}>
      <Pressable onPress={() => setOpen((was) => !was)} accessibilityRole="button">
        <T size={font.caption} tone="text2" weight="600">
          {open ? `${say('Source')} ▾` : `${say('Source')} ▸`}
        </T>
      </Pressable>
      {open ? (
        <T size={font.caption} tone="text2" mono numberOfLines={4}>
          {text}
        </T>
      ) : null}
    </View>
  )
}

const sourceOf = (source: InstalledPlugin['source']) =>
  source.commit ? `${source.location} @ ${source.commit.slice(0, 12)}` : source.location

/** The review an open sheet shows: the one already read at once, else the read it waits for, and why that failed. */
function useReview(reviews: PluginReviews, ask: ReviewAsk) {
  const [review, setReview] = useState(() => reviews.peek(ask))
  const [failed, setFailed] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let open = true
    reviews.read(ask).then(
      (next) => open && setReview(next),
      (reason: unknown) => open && setFailed(messageOf(reason)),
    )
    return () => {
      open = false
    }
  }, [reviews, ask, attempt])
  const again = () => {
    setFailed('')
    setAttempt((count) => count + 1)
  }
  return { review, failed, again }
}

const SHEET_TITLE = 72
const SOURCE_HEIGHT = 24

/**
 * One install / update sheet on the phone for both Ramu plugins and Claude Code plugins.
 * Mirrors the desktop's rules: folded Source, PluginUsePicker (hidden when host lacks `useChoice`), compact foldable
 * permission counts with commands/secrets/scripts never folded, folded Claude commands, and partial failure retry.
 */
export function PluginReviewBody({
  hostId,
  ask,
  reviews,
  projects = [],
  onDone,
}: {
  hostId: string
  ask: ReviewAsk
  reviews: PluginReviews
  projects?: readonly Project[]
  onDone: (plugin: InstalledPlugin | null) => void
}) {
  const say = useSay()
  const store = useStore()
  const window = useWindowDimensions()
  const config = store.appPreferences[hostId]?.providerBinaries
  const label = useAccountLabel(hostId, 'picker')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [asking, setAsking] = useState(false)
  const [use, setUse] = useState<PluginUse>(() => defaultPluginUse())
  const [showCommands, setShowCommands] = useState(false)
  const [batchResult, setBatchResult] = useState<ClaudeCodeBatchResult | null>(null)
  const { review, failed, again } = useReview(reviews, ask)

  const loginLabel = (accountId: string) =>
    label('claude-code', accountId) ?? (accountId === 'default' ? say('Default login') : accountId)

  const isClaudeOffer = ask.kind === 'claude-install' || review?.claudeCode?.offer === true
  const isClaudePlugin = !!ask.claudeCodeId || !!review?.claudeCode
  const showUsePicker = review?.useChoice === true
  const allowed = canInstallFor(use)

  const runClaudeInstall = (retryAccounts?: string[]) => {
    const claudeId = ask.claudeCodeId ?? ask.target
    setBusy(true)
    setError('')
    void store
      .invoke(hostId, 'claudePlugins.install', {
        id: claudeId,
        use,
        community: true,
        ...(retryAccounts ? { accounts: retryAccounts } : {}),
      })
      .then(
        (result) => {
          setBusy(false)
          const merged =
            retryAccounts && batchResult
              ? {
                  ...result,
                  results: [
                    ...batchResult.results.filter((entry) => !retryAccounts.includes(entry.accountId)),
                    ...result.results,
                  ],
                }
              : result
          setBatchResult(merged)
          if (!merged.results.some((entry) => !entry.ok) && !merged.mirrorError) onDone(merged.mirror ?? null)
        },
        (reason: unknown) => {
          setBusy(false)
          setError(messageOf(reason))
        },
      )
  }

  const confirm = () => {
    if (!review) return
    if (showUsePicker && !allowed.ok) return
    if (review.extraConfirm && !asking) return setAsking(true)
    if (isClaudeOffer) return runClaudeInstall()
    setBusy(true)
    setError('')
    reviews.used(ask)
    const options =
      review.extraConfirm || showUsePicker
        ? {
            ...(review.extraConfirm ? { community: true } : {}),
            ...(showUsePicker ? { use } : {}),
          }
        : undefined
    void store.invoke(hostId, 'plugins.confirm', review.id, options).then(onDone, (reason: unknown) => {
      setBusy(false)
      setError(messageOf(reason))
    })
  }

  const known = review ?? ask
  const kind = !review
    ? ask.kind
    : review.update
      ? 'update'
      : isClaudeOffer
        ? 'claude-install'
        : review.claudeCode
          ? 'share'
          : 'install'
  const fromVersion = review ? review.update?.fromVersion : ask.fromVersion
  const version = known.version
    ? fromVersion
      ? say('{from} → {to}', { from: fromVersion, to: known.version })
      : say('Version {0}', { 0: known.version })
    : null
  const buttonTitle = asking
    ? say('Install anyway')
    : kind === 'update'
      ? say('Update')
      : showUsePicker
        ? installButtonLabel(use, kind, say)
        : say('Install')
  const disabledReason = !review
    ? say('You can continue once its permissions are shown.')
    : showUsePicker && !allowed.ok
      ? say(allowed.reason)
      : ''

  const claudeCommands = (() => {
    if (!isClaudePlugin) return []
    const base = review?.claudeCode?.commands ?? ask.commands ?? []
    if (!base.length || !use.providers.includes('claude-code')) return []
    const rows = providerAccountRows(config, 'claude-code')
    const chosen = use.logins?.['claude-code']
    const targeted = rows.length
      ? chosen === undefined
        ? rows
        : rows.filter((id) => chosen.includes(id))
      : ['default']
    return targeted.flatMap((id) => base.map((command) => ({ login: loginLabel(id), command })))
  })()

  return (
    <View
      style={{
        minHeight: window.height * sheetLayout.maxHeightRatio - SHEET_TITLE,
        paddingBottom: space.l,
        gap: space.m,
      }}
    >
      <PluginHeader
        name={known.name}
        trust={known.trust}
        facts={[version, known.author, review?.license ?? null]}
        description={known.description}
      />
      {known.trust ? (
        <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l }}>
          {say(TRUST_LABEL[known.trust].help)}
        </T>
      ) : null}
      {batchResult ? (
        <ClaudeBatchStatus
          result={batchResult}
          labelFor={loginLabel}
          busy={busy}
          onRetry={(failedAccounts) => runClaudeInstall(failedAccounts)}
        />
      ) : null}
      {review ? (
        <FoldedSource
          text={[
            sourceOf(review.source),
            review.source.signedBy ? say('signed by {0}', { 0: review.source.signedBy }) : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        />
      ) : (
        <View style={{ height: SOURCE_HEIGHT }} />
      )}
      {showUsePicker && kind !== 'update' ? (
        <PluginUsePicker
          hostId={hostId}
          value={use}
          onChange={setUse}
          projects={projects}
          disabled={busy}
          providerNote={
            review?.claudeCode
              ? (provider) =>
                  claudeCodeProviderNote(
                    review.claudeCode!.counts ?? {
                      skills: review.permissions.skills.length,
                      mcp: review.permissions.mcpServers.length,
                    },
                    review.claudeCode!.claudeOnly,
                    provider,
                    say,
                  )
              : undefined
          }
          claudeNote={
            isClaudePlugin
              ? say('Projects apply to other providers. Claude Code loads its own copy on the chosen Claude logins.')
              : undefined
          }
        />
      ) : null}
      {claudeCommands.length ? (
        <Card style={{ marginHorizontal: space.l, padding: space.m, gap: space.s }}>
          <Pressable onPress={() => setShowCommands((was) => !was)} accessibilityRole="button">
            <T size={font.caption} weight="600">
              {showCommands
                ? `${say('Commands to run')} (${claudeCommands.length}) ▾`
                : `${say('Commands to run')} (${claudeCommands.length}) ▸`}
            </T>
          </Pressable>
          {showCommands ? (
            <View style={{ gap: 4 }}>
              {claudeCommands.map((entry, idx) => (
                <T key={`${entry.login}:${idx}`} size={font.caption} mono>
                  {entry.login}: {entry.command}
                </T>
              ))}
              <T size={font.caption} tone="text2">
                {say('Nothing runs until you press Install.')}
              </T>
            </View>
          ) : null}
        </Card>
      ) : null}
      {review ? <Permissions review={review} /> : <Waiting ask={ask} failed={failed} onAgain={again} />}
      <View style={{ flexGrow: 1 }} />
      <View style={{ paddingHorizontal: space.l, gap: space.m }}>
        {asking && review ? (
          <T tone="need" accessibilityRole="alert">
            {review.claudeCode
              ? say(
                  'Nobody has reviewed {name}. It comes from a Claude Code marketplace and Ramu has not checked what it does. Its servers will run on this host for every provider you add it to. Use it only if you trust {author}.',
                  { name: displayName(review.name), author: review.author ?? say('its author') },
                )
              : say(
                  'Nobody has reviewed {name}. Its author signed it, but Ramu has not checked what it does. Install it only if you trust {author}.',
                  { name: displayName(review.name), author: review.author ?? say('its author') },
                )}
          </T>
        ) : null}
        {error ? <ActionError size={font.caption}>{error}</ActionError> : null}
        {disabledReason ? (
          <T size={font.caption} tone="text2">
            {disabledReason}
          </T>
        ) : null}
        <Button
          size="lg"
          kind={asking ? 'destructive' : 'primary'}
          title={buttonTitle}
          busy={busy}
          disabled={!!disabledReason || busy}
          onPress={confirm}
        />
      </View>
    </View>
  )
}

function Waiting({ ask, failed, onAgain }: { ask: ReviewAsk; failed: string; onAgain: () => void }) {
  const say = useSay()
  return (
    <>
      <View>
        <SectionLabel>{ask.kind === 'update' ? say('What changes') : say('What it adds and may do')}</SectionLabel>
        {failed ? (
          <View style={{ paddingHorizontal: space.l, gap: space.s, alignItems: 'flex-start' }}>
            <ActionError size={font.caption}>{failed}</ActionError>
            <Button kind="secondary" size="sm" title={say('Try again')} onPress={onAgain} />
          </View>
        ) : (
          <View style={{ minHeight: 40 }}>
            <LoadingLine label={say('Reading its permissions…')} />
          </View>
        )}
      </View>
      {ask.kind !== 'update' && ask.adds.length ? <PartRows parts={ask.adds} /> : null}
    </>
  )
}

function PartRows({ title, parts }: { title?: string; parts: ReviewAsk['adds'] }) {
  const say = useSay()
  return (
    <SheetGroup title={title}>
      {parts.map((part) => (
        <Row key={`${part.kind}:${part.name}`} style={{ paddingVertical: space.s }}>
          <RowLabel title={part.name} help={say(part.kind)} />
        </Row>
      ))}
    </SheetGroup>
  )
}

/** Compact permissions: commands, secrets and scripts are NEVER folded; other kinds toggle open from a count row. */
function Permissions({ review }: { review: PluginReview }) {
  const say = useSay()
  const [expanded, setExpanded] = useState<Partial<Record<PermissionKind, boolean>>>({})
  const { update } = review
  const kinds = reviewKinds(review)
  const itemsOf = (kind: PermissionKind) => (update ? update.diff[kind].added : review.permissions[kind])
  const removedOf = (kind: PermissionKind) => update?.diff[kind].removed ?? []
  const mustShow = orderedKinds(kinds, update?.widens === true)
  const foldable = kinds.filter((kind) => !mustShow.includes(kind))

  return (
    <>
      <View>
        <SectionLabel>
          {update
            ? update.widens
              ? say('This update lets it do more')
              : say('What changes')
            : say('What it adds and may do')}
        </SectionLabel>
        {kinds.length === 0 ? (
          <T tone="text2" style={{ paddingHorizontal: space.l }}>
            {update ? say('Nothing it may do changes.') : say('It adds nothing Ramu runs.')}
          </T>
        ) : (
          <View style={{ paddingHorizontal: space.l, gap: space.s }}>
            {mustShow.map((kind) => (
              <Card key={kind} style={{ padding: space.m, gap: 4 }}>
                <T size={font.caption} weight="600">
                  {say(PERMISSION_LABEL[kind])}
                </T>
                {itemsOf(kind).map((value) => (
                  <T key={`+${value}`} size={font.caption} mono>
                    {update ? `+ ${value}` : value}
                  </T>
                ))}
                {removedOf(kind).map((value) => (
                  <T
                    key={`-${value}`}
                    size={font.caption}
                    mono
                    tone="text2"
                    style={{ textDecorationLine: 'line-through' }}
                  >
                    {value}
                  </T>
                ))}
              </Card>
            ))}
            {foldable.length ? (
              <Card style={{ padding: space.m, gap: space.s }}>
                {foldable.map((kind) => {
                  const open = !!expanded[kind]
                  const added = itemsOf(kind)
                  const removed = removedOf(kind)
                  return (
                    <View key={kind} style={{ gap: 4 }}>
                      <Pressable
                        onPress={() => setExpanded((prev) => ({ ...prev, [kind]: !prev[kind] }))}
                        accessibilityRole="button"
                        style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
                      >
                        <T size={font.caption} weight={ACTING_KINDS.includes(kind) ? '600' : '400'}>
                          {open ? `${say(PERMISSION_LABEL[kind])} ▾` : `${say(PERMISSION_LABEL[kind])} ▸`}
                        </T>
                        <T size={font.caption} tone="text2">
                          {added.length + removed.length}
                        </T>
                      </Pressable>
                      {open ? (
                        <View style={{ gap: 2, paddingLeft: space.s }}>
                          {added.map((value) => (
                            <T key={`+${value}`} size={font.caption} mono>
                              {update ? `+ ${value}` : value}
                            </T>
                          ))}
                          {removed.map((value) => (
                            <T
                              key={`-${value}`}
                              size={font.caption}
                              mono
                              tone="text2"
                              style={{ textDecorationLine: 'line-through' }}
                            >
                              {value}
                            </T>
                          ))}
                        </View>
                      ) : null}
                    </View>
                  )
                })}
              </Card>
            ) : null}
          </View>
        )}
      </View>
      {update?.changelog ? (
        <View>
          <SectionLabel>{say('Changelog')}</SectionLabel>
          <Card style={{ marginHorizontal: space.l, padding: space.m }}>
            <T size={font.caption} mono numberOfLines={30} copyable={update.changelog}>
              {update.changelog}
            </T>
          </Card>
        </View>
      ) : null}
      {review.scripts.length ? (
        <View>
          <SectionLabel>
            {say('Scripts its skills bring')} ({review.scripts.length})
          </SectionLabel>
          <Card style={{ marginHorizontal: space.l, padding: space.m, gap: space.s }}>
            {review.scripts.map((script) => (
              <View key={`${script.skill}/${script.path}`} style={{ gap: 2 }}>
                <T size={font.caption} mono weight="600">
                  {script.skill}/{script.path}
                </T>
                <T size={font.caption} mono tone={script.text === null ? 'text2' : 'text'} numberOfLines={20}>
                  {script.text === null ? say('This file is binary or too large to show here.') : script.text}
                </T>
              </View>
            ))}
          </Card>
        </View>
      ) : null}
      <View style={{ paddingHorizontal: space.l, gap: space.m }}>
        {review.unused.length ? (
          <T size={font.caption} tone="text2">
            {review.claudeCode
              ? say('Left out: {0}.', { 0: review.unused.join(' ') })
              : say('Ramu does not run these parts: {0}.', { 0: review.unused.join(', ') })}
          </T>
        ) : null}
        <T size={font.caption} tone="text2">
          {say('Its tools still ask before they run, as any connector or server does, until you let them.')}
        </T>
      </View>
    </>
  )
}

const orderedKinds = (kinds: readonly PermissionKind[], widens: boolean) =>
  kinds.filter((kind) => NEVER_FOLDED.includes(kind) || (widens && ACTING_KINDS.includes(kind)))

/**
 * An installed plugin: who vouches for it, who gets it (same picker, hidden on older hosts), what it added, and its
 * update. Remove takes it away everywhere it was installed.
 */
export function PluginDetailBody({
  hostId,
  plugin,
  projects,
  canAdminister,
  onChanged,
  onReview,
}: {
  hostId: string
  plugin: InstalledPlugin
  projects: readonly Project[]
  canAdminister: boolean
  onChanged: (plugin: InstalledPlugin | null) => void
  onReview: (ask: ReviewAsk) => void
}) {
  const say = useSay()
  const store = useStore()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const savedUse = pluginUseOf(plugin)
  const [draftUse, setDraftUse] = useState<PluginUse>(savedUse)
  const useDirty = !pluginUseEqual(draftUse, savedUse)
  const useAllowed = canInstallFor(draftUse)
  const hasUseChoice = plugin.useChoice === true

  const act = <T,>(key: string, run: () => Promise<T>, then: (value: T) => void) => {
    setBusy(key)
    setError('')
    void run().then(
      (value) => {
        setBusy(null)
        then(value)
      },
      (reason: unknown) => {
        setBusy(null)
        setError(messageOf(reason))
      },
    )
  }
  const frozen = !canAdminister || busy !== null
  const remove = () =>
    Alert.alert(
      say('Remove {name}?', { name: displayName(plugin.name) }),
      say(
        'Removes this plugin everywhere it was installed: its connectors, skills, MCP servers, routine templates and saved keys.',
      ),
      [
        { text: say('Cancel'), style: 'cancel' },
        {
          text: say('Remove'),
          style: 'destructive',
          onPress: () =>
            act(
              'remove',
              () => store.invoke(hostId, 'plugins.uninstall', plugin.id),
              () => onChanged(null),
            ),
        },
      ],
    )
  const parts = installedParts(plugin)
  return (
    <View style={{ paddingBottom: space.l, gap: space.s }}>
      <PluginHeader
        name={plugin.name}
        trust={plugin.trust}
        facts={[say('Version {0}', { 0: plugin.version }), plugin.author]}
        description={plugin.description}
      />
      <FoldedSource text={sourceOf(plugin.source)} />
      {plugin.disabledReason ? (
        <T tone="need" size={font.caption} style={{ paddingHorizontal: space.l }} accessibilityRole="alert">
          {say(plugin.disabledReason)}
        </T>
      ) : null}
      {error ? (
        <ActionError size={font.caption} style={{ paddingHorizontal: space.l }}>
          {error}
        </ActionError>
      ) : null}
      {plugin.update ? (
        <SheetGroup>
          <Row style={{ paddingVertical: space.m }}>
            <RowLabel
              title={say('Version {0} is ready', { 0: plugin.update.version })}
              help={
                plugin.update.widens
                  ? say('It asks for more than before; review what changes.')
                  : say('Review what changes, then update.')
              }
            />
            {canAdminister ? (
              <Button
                size="sm"
                title={say('Review update')}
                disabled={busy !== null}
                onPress={() => onReview(updateAsk(plugin))}
              />
            ) : null}
          </Row>
        </SheetGroup>
      ) : null}
      <SheetGroup>
        <SheetOption
          title={say('On')}
          help={say('Off hides everything it adds from every thread.')}
          trailing={
            <Toggle
              accessibilityLabel={say('Use {name}', { name: displayName(plugin.name) })}
              value={plugin.enabled}
              disabled={frozen}
              onValueChange={(on) => act('on', () => store.invoke(hostId, 'plugins.turnOn', plugin.id, on), onChanged)}
            />
          }
        />
        {plugin.trust === 'official' ? (
          <SheetOption
            title={say('Update by itself')}
            help={say('Only updates that ask for nothing new. Others still wait for you.')}
            trailing={
              <Toggle
                accessibilityLabel={say('Update by itself')}
                value={plugin.autoUpdate}
                disabled={frozen}
                onValueChange={(on) =>
                  act('auto', () => store.invoke(hostId, 'plugins.setAutoUpdate', plugin.id, on), onChanged)
                }
              />
            }
          />
        ) : null}
      </SheetGroup>
      {hasUseChoice ? (
        <>
          <PluginUsePicker
            hostId={hostId}
            value={draftUse}
            onChange={setDraftUse}
            projects={projects}
            disabled={frozen}
          />
          {canAdminister && useDirty ? (
            <View style={{ paddingHorizontal: space.l, gap: space.s }}>
              {!useAllowed.ok ? (
                <T size={font.caption} tone="text2">
                  {say(useAllowed.reason)}
                </T>
              ) : null}
              <Button
                size="lg"
                title={say('Save')}
                busy={busy === 'use'}
                disabled={!useAllowed.ok || busy !== null}
                onPress={() => act('use', () => store.invoke(hostId, 'plugins.setUse', plugin.id, draftUse), onChanged)}
              />
            </View>
          ) : null}
        </>
      ) : projects.length ? (
        <SheetGroup title={say('Use in projects')}>
          {projects.map((project) => (
            <SheetOption
              key={project.id}
              title={project.name}
              trailing={
                <Toggle
                  accessibilityLabel={say('Use in {name}', { name: project.name })}
                  value={pluginAppliesIn(plugin, project.id)}
                  disabled={frozen || !plugin.enabled}
                  onValueChange={(on) =>
                    act(
                      `project:${project.id}`,
                      () => store.invoke(hostId, 'plugins.setProjectEnabled', plugin.id, project.id, on),
                      onChanged,
                    )
                  }
                />
              }
            />
          ))}
        </SheetGroup>
      ) : null}
      {parts.length ? <PartRows title={say('What it added')} parts={parts} /> : null}
      {canAdminister ? (
        <SheetGroup>
          <SheetOption title={say('Remove')} danger disabled={busy !== null} onPress={remove} />
        </SheetGroup>
      ) : null}
      {busy === 'remove' ? <LoadingLine /> : null}
    </View>
  )
}

/** A listed plugin on a device that may not install: what its index entry says it adds, before anything is fetched. */
export function PluginListingBody({ listing }: { listing: PluginListing }) {
  const say = useSay()
  const parts = listedParts(listing)
  return (
    <View style={{ paddingBottom: space.l, gap: space.m }}>
      <PluginHeader
        name={listing.name}
        trust={listing.trust}
        facts={[listing.version ? say('Version {0}', { 0: listing.version }) : null, listing.author]}
        description={listing.description}
      />
      <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l }}>
        {listing.refusal ?? say(TRUST_LABEL[listing.trust].help)}
      </T>
      {parts.length ? <PartRows title={say('What it adds')} parts={parts} /> : null}
    </View>
  )
}
