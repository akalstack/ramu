import { useEffect, useState } from 'react'
import { useWindowDimensions, View } from 'react-native'
import { ACTING_KINDS, displayName, installedParts, reviewKinds } from '@ramu/shared/browseCatalog'
import {
  pluginLabel,
  secondQuestion,
  shownOrigin,
  updateReadyText,
  versionChange,
  versionText,
  type PluginOrigin,
} from '@ramu/shared/pluginOrigin'
import {
  PERMISSION_LABEL,
  pluginAppliesIn,
  type InstalledPlugin,
  type PluginListing,
  type PluginReview,
} from '@ramu/shared/plugins'
import { listedParts, updateAsk, type PluginReviews, type ReviewAsk } from '@ramu/shared/pluginReviews'
import { providerName } from '@ramu/shared/providers/providers'
import type { Project } from '@ramu/shared/types'
import { useSay } from '../i18n'
import { messageOf } from '../runtime/customize'
import { useStore } from '../runtime/store'
import { font, sheetLayout, space } from '../theme'
import { ExtensionIcon } from './ExtensionIcon'
import { LoadingLine } from './LoadingLine'
import { ActionError } from './Screen'
import { RowLabel } from './SettingRows'
import { SheetGroup, SheetOption } from './SheetOptions'
import { TrustPill } from './TrustPill'
import { Button, Card, Row, SectionLabel, T, Toggle } from './ui'

/** A plugin's mark, who vouches for it, its version and what it says it is. */
function PluginHeader({
  name,
  trust,
  origin,
  facts,
  description,
}: {
  name: string
  /** Null while only its name is known. */
  trust: InstalledPlugin['trust'] | null
  /** For one of Claude Code's plugins, in place of its trust. */
  origin?: PluginOrigin | null
  facts: (string | null)[]
  description: string
}) {
  return (
    <View style={{ paddingHorizontal: space.l, gap: space.s }}>
      <View style={{ flexDirection: 'row', gap: space.m }}>
        <ExtensionIcon name={name} size={44} />
        <View style={{ flex: 1, gap: 4, alignItems: 'flex-start' }}>
          {trust ? <TrustPill trust={trust} origin={origin} /> : null}
          <T size={font.caption} tone="text2">
            {facts.filter(Boolean).join(' · ')}
          </T>
        </View>
      </View>
      {description ? <T>{description}</T> : null}
    </View>
  )
}

function SourceLine({ text }: { text: string }) {
  return (
    <T size={font.caption} tone="text2" mono numberOfLines={3} style={{ paddingHorizontal: space.l }}>
      {text}
    </T>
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

/** The sheet's own title and padding, beside the body it holds. */
const SHEET_TITLE = 72
/** The place kept for the source line, three lines of it, so what follows stays put when it comes in. */
const SOURCE_HEIGHT = 42

/**
 * The permission screen before a plugin is installed, or before an update that changes what it may do: who vouches for
 * it, where it comes from, and kind by kind what it adds. A community plugin asks once more before anything is written.
 * It opens at once on what the list knows; confirming waits until the permissions of the exact commit are on the screen.
 */
export function PluginReviewBody({
  hostId,
  ask,
  reviews,
  onDone,
}: {
  hostId: string
  ask: ReviewAsk
  reviews: PluginReviews
  onDone: (plugin: InstalledPlugin) => void
}) {
  const say = useSay()
  const store = useStore()
  const window = useWindowDimensions()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [asking, setAsking] = useState(false)
  const { review, failed, again } = useReview(reviews, ask)
  const confirm = () => {
    if (!review) return
    if (review.extraConfirm && !asking) return setAsking(true)
    setBusy(true)
    setError('')
    reviews.used(ask)
    void store
      .invoke(hostId, 'plugins.confirm', review.id, review.extraConfirm ? { community: true } : undefined)
      .then(onDone, (reason: unknown) => {
        setBusy(false)
        setError(messageOf(reason))
      })
  }
  // What the list said stands until the review answers; from then on only the review's own words are shown.
  const known = review ?? ask
  const kind = !review ? ask.kind : review.update ? 'update' : review.claudeCode ? 'share' : 'install'
  // An older host says only that a Claude Code plugin is one; the row it was opened from knows its marketplace.
  const origin = shownOrigin(review?.origin ?? ask.origin)
  const label = known.trust && pluginLabel(known.trust, origin)
  const source = review ? review.source : ask
  const version = versionChange(
    say,
    review
      ? { version: review.update?.fromVersion, commit: review.update?.fromCommit }
      : { version: ask.fromVersion, commit: ask.fromCommit },
    { version: known.version, commit: source.commit },
  )
  return (
    // Opens as tall as a sheet gets, so it does not grow under the thumb when the permissions come in.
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
        origin={origin}
        facts={[version, known.author, review?.license ?? null]}
        description={known.description}
      />
      {label ? (
        <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l }}>
          {say(label.help, label.values)}
        </T>
      ) : null}
      {review ? <Permissions review={review} /> : <Waiting ask={ask} failed={failed} onAgain={again} />}
      <View style={{ flexGrow: 1 }} />
      <View style={{ paddingHorizontal: space.l, gap: space.m }}>
        {asking && review ? (
          <T tone="need" accessibilityRole="alert">
            {say(secondQuestion(review, origin).text, {
              name: displayName(review.name),
              author: review.author ?? say('its author'),
              marketplace: origin?.kind === 'marketplace' ? origin.name : '',
            })}
          </T>
        ) : null}
        {error ? <ActionError size={font.caption}>{error}</ActionError> : null}
        {review ? null : (
          <T size={font.caption} tone="text2">
            {say('You can continue once its permissions are shown.')}
          </T>
        )}
        <Button
          size="lg"
          kind={asking ? 'destructive' : 'primary'}
          title={
            asking
              ? kind === 'share'
                ? say('Use anyway')
                : say('Install anyway')
              : kind === 'update'
                ? say('Update')
                : kind === 'share'
                  ? say('Use on other providers')
                  : say('Install')
          }
          busy={busy}
          disabled={!review}
          onPress={confirm}
        />
      </View>
    </View>
  )
}

/** Where the permissions come in: what the plugin's entry says it adds, with the read's progress or why it failed. */
function Waiting({ ask, failed, onAgain }: { ask: ReviewAsk; failed: string; onAgain: () => void }) {
  const say = useSay()
  return (
    <>
      <View style={{ height: SOURCE_HEIGHT }} />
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

/** Where a reviewed plugin comes from and, kind by kind, what it may do. */
function Permissions({ review }: { review: PluginReview }) {
  const say = useSay()
  const { update } = review
  const kinds = reviewKinds(review)
  return (
    <>
      <SourceLine
        text={[
          sourceOf(review.source),
          review.source.signedBy ? say('signed by {0}', { 0: review.source.signedBy }) : '',
        ]
          .filter(Boolean)
          .join(' · ')}
      />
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
            {kinds.map((kind) => (
              <Card key={kind} style={{ padding: space.m, gap: 4 }}>
                <T size={font.caption} weight="600" tone={ACTING_KINDS.includes(kind) ? 'text' : 'text2'}>
                  {say(PERMISSION_LABEL[kind])}
                </T>
                {(update ? update.diff[kind].added : review.permissions[kind]).map((value) => (
                  <T key={`+${value}`} size={font.caption} mono>
                    {update ? `+ ${value}` : value}
                  </T>
                ))}
                {update?.diff[kind].removed.map((value) => (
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
      <View style={{ paddingHorizontal: space.l, gap: space.m }}>
        {review.claudeCode ? (
          <T size={font.caption} tone="text2">
            {say('Claude Code keeps its own copy. These providers get the skills and servers above: {0}.', {
              0: review.claudeCode.providers.map(providerName).join(', '),
            })}
            {review.claudeCode.claudeOnly.length
              ? ` ${say('Only Claude Code runs: {0}.', { 0: review.claudeCode.claudeOnly.map((part) => say(part)).join(', ') })}`
              : ''}
          </T>
        ) : null}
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

/**
 * An installed plugin: who vouches for it, what it added, where it applies, and its update. Turning it off in a project
 * hides what it adds from that project's threads without removing anything.
 */
export function PluginDetailBody({
  hostId,
  plugin,
  projects,
  canAdminister,
  onChanged,
  onReview,
  onRemove,
}: {
  hostId: string
  plugin: InstalledPlugin
  projects: readonly Project[]
  canAdminister: boolean
  onChanged: (plugin: InstalledPlugin) => void
  onReview: (ask: ReviewAsk) => void
  /** The confirmation that names what removing it takes out. */
  onRemove: () => void
}) {
  const say = useSay()
  const store = useStore()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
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
  const parts = installedParts(plugin)
  return (
    <View style={{ paddingBottom: space.l }}>
      <PluginHeader
        name={plugin.name}
        trust={plugin.trust}
        origin={shownOrigin(plugin.origin, plugin.claudeCodeId)}
        facts={[versionText(say, plugin.version, plugin.source.commit), plugin.author]}
        description={plugin.description}
      />
      <View style={{ paddingTop: space.s }}>
        <SourceLine text={sourceOf(plugin.source)} />
      </View>
      {error ? (
        <ActionError size={font.caption} style={{ paddingHorizontal: space.l, paddingTop: space.s }}>
          {error}
        </ActionError>
      ) : null}
      {plugin.update ? (
        <SheetGroup>
          <Row style={{ paddingVertical: space.m }}>
            <RowLabel
              title={updateReadyText(say, plugin.update)}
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
      {projects.length ? (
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
          <SheetOption title={say('Remove')} danger disabled={busy !== null} onPress={onRemove} />
        </SheetGroup>
      ) : null}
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
        facts={[versionText(say, listing.version, listing.commit), listing.author]}
        description={listing.description}
      />
      <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l }}>
        {listing.refusal ?? say(pluginLabel(listing.trust).help)}
      </T>
      {parts.length ? <PartRows title={say('What it adds')} parts={parts} /> : null}
    </View>
  )
}
