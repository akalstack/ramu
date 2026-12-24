import { ActionError } from './Screen'
import { useCallback, useEffect, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import {
  declaredCapabilities,
  type ArtifactInfo,
  type ArtifactRun,
  type ArtifactShare,
  type ArtifactUsage,
  type PublicArtifactStatus,
} from '@ramu/shared/artifacts'
import { shareContent } from '../runtime/feedback'
import { control, font, radius, space, useTheme } from '../theme'
import { useStore } from '../runtime/store'
import { useSay } from '../i18n'
import { showError, showToast } from '../runtime/toast'
import { useArtifactCommands } from './artifactCommands'
import { ArtifactPermissions } from './ArtifactPermissions'
import { shareFile } from './interactiveShare'
import { Button, SectionLabel, Sheet, T, TextField, tap } from './ui'
import { EmojiGrid } from './EmojiGrid'

const RUN_STATUS: Record<ArtifactRun['status'], string> = {
  running: 'Running',
  done: 'Done',
  failed: 'Failed',
  stopped: 'Stopped',
  undone: 'Undone',
}

/**
 * An artifact's settings on the phone, as the desktop's Artifact settings has them for someone away from the computer:
 * its name, today's usage, opening it to anyone (and closing it again), share links for paired devices, its records as
 * files, what it may use, what its runs changed with Undo run, and Delete.
 */
export function ArtifactSettings({
  computerId,
  page,
  open,
  onClose,
  onChanged,
  onDeleted,
}: {
  computerId: string
  page: ArtifactInfo
  open: boolean
  onClose(): void
  onChanged(): void
  onDeleted(): void
}) {
  const store = useStore()
  const say = useSay()
  const { c } = useTheme()
  const [title, setTitle] = useState(page.title)
  const [picking, setPicking] = useState(false)
  const [editor, setEditor] = useState('')
  const [shares, setShares] = useState<ArtifactShare[]>([])
  const [runs, setRuns] = useState<ArtifactRun[]>([])
  const [status, setStatus] = useState<PublicArtifactStatus | null>(null)
  const [usage, setUsage] = useState<ArtifactUsage | null>(null)
  const commands = useArtifactCommands(computerId)
  const [busy, setBusy] = useState(false)
  const viewer = store.computers.find((x) => x.id === computerId)?.access === 'viewer'
  const online = store.isOnline(computerId)
  const load = useCallback(() => {
    void store
      .invoke(computerId, 'artifacts.shares', page.id)
      .then(setShares)
      .catch(() => {})
    void store
      .invoke(computerId, 'artifacts.runs', page.id)
      .then(setRuns)
      .catch(() => {})
    void store
      .invoke(computerId, 'artifacts.usage', page.id)
      .then(setUsage)
      .catch(() => {})
    void store
      .invoke(computerId, 'artifacts.publicStatus', page.id)
      .then(setStatus)
      .catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps -- store.invoke is stable for the screen's life
  }, [computerId, page.id])
  useEffect(() => {
    if (open && online) load()
  }, [open, online, load])
  useEffect(() => setTitle(page.title), [page.title])
  const act = async (work: () => Promise<unknown>) => {
    if (busy) return
    tap()
    setBusy(true)
    try {
      await work()
      load()
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }
  const servable = declaredCapabilities(page.capabilities).length === 0
  const publicOpen = !!status && status.state !== 'off'
  // Only a Doc's text can be edited through a link; a Page changes through its thread.
  const editable = page.kind === 'doc'
  const writable = online && !viewer
  const records = Object.keys(page.capabilities.records ?? {})
  return (
    <Sheet open={open} onClose={onClose} title={say('Artifact settings')}>
      <View style={{ padding: space.l, gap: space.s }}>
        <T size={font.caption} tone="text2">
          {say('Name')}
        </T>
        <View style={{ flexDirection: 'row', gap: space.s }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={say('Icon')}
            disabled={!writable}
            onPress={() => {
              tap()
              setPicking((was) => !was)
            }}
            style={({ pressed }) => ({
              width: control.field,
              minHeight: control.field,
              borderRadius: radius.s,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: pressed || picking ? c.pressed : c.raised2,
            })}
          >
            <Text style={{ fontSize: font.title }}>{page.icon}</Text>
          </Pressable>
          <TextField
            disabled={!writable}
            value={title}
            maxLength={120}
            onChangeText={setTitle}
            returnKeyType="done"
            style={{ flex: 1 }}
          />
        </View>
        <Button
          kind="secondary"
          title={say('Save')}
          disabled={!writable || busy || !title.trim() || title.trim() === page.title}
          onPress={() =>
            void act(async () => {
              await store.invoke(computerId, 'artifacts.update', page.id, { title: title.trim() })
              onChanged()
            })
          }
        />
      </View>
      {usage && declaredCapabilities(page.capabilities).length ? (
        <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l }}>
          {say('Today: {ai} model requests, {notify} notifications', { ai: usage.ai, notify: usage.notify })}
        </T>
      ) : null}
      {declaredCapabilities(page.capabilities).length ? (
        <ArtifactPermissions computerId={computerId} page={page} writable={writable} onChanged={onChanged} />
      ) : null}
      {picking ? (
        <EmojiGrid
          value={page.icon}
          max={16}
          onPick={(icon) => {
            setPicking(false)
            void act(async () => {
              await store.invoke(computerId, 'artifacts.update', page.id, { icon })
              onChanged()
            })
          }}
        />
      ) : null}

      <SectionLabel>{say('Open to anyone')}</SectionLabel>
      <View style={{ paddingHorizontal: space.l, gap: space.s }}>
        <T size={font.caption} tone="text2">
          {servable
            ? say(
                'Anyone with the link sees this artifact, without Ramu, while this host is on. It gets its own address through your Cloudflare or ngrok tool and serves only this artifact.',
              )
            : say(
                'An artifact that keeps records or uses this host’s features cannot be opened to people without Ramu.',
              )}
        </T>
        {publicOpen ? (
          <T size={font.caption} tone={status.state === 'failed' ? 'bad' : 'text2'} selectable>
            {status.url ??
              (status.state === 'missing'
                ? say('Install cloudflared or ngrok on this host to open artifacts to anyone.')
                : status.state === 'failed'
                  ? (status.error ?? say('The tunnel stopped. Ramu is retrying.'))
                  : say('Starting…'))}
          </T>
        ) : null}
        <View style={{ flexDirection: 'row', gap: space.s, flexWrap: 'wrap' }}>
          {servable ? (
            <Button
              kind={publicOpen ? 'destructive' : 'secondary'}
              title={publicOpen ? say('Close to everyone') : say('Open to anyone')}
              disabled={!writable || busy}
              onPress={() =>
                void act(() =>
                  store.invoke(computerId, publicOpen ? 'artifacts.closePublic' : 'artifacts.openPublic', page.id),
                )
              }
            />
          ) : null}
          {status?.url ? (
            <Button
              kind="ghost"
              title={say('Share link')}
              onPress={() => void shareContent({ title: page.title, message: status.url!, url: status.url! })}
            />
          ) : null}
        </View>
      </View>

      <SectionLabel>{say('Share links')}</SectionLabel>
      <View style={{ paddingHorizontal: space.l, gap: space.s }}>
        <T size={font.caption} tone="text2">
          {say('For devices paired with this host. Links expire after 30 days unless renewed.')}
        </T>
        <View style={{ flexDirection: 'row', gap: space.s, flexWrap: 'wrap' }}>
          <Button
            kind="secondary"
            title={say('Read-only link')}
            disabled={!writable || busy}
            onPress={() => void act(() => store.invoke(computerId, 'artifacts.share', page.id, false))}
          />
          {page.capabilities.records ? (
            <Button
              kind="secondary"
              title={say('Link that can add records')}
              disabled={!writable || busy}
              onPress={() => void act(() => store.invoke(computerId, 'artifacts.share', page.id, true))}
            />
          ) : null}
        </View>
        {editable ? (
          <View style={{ gap: space.s }}>
            <TextField
              disabled={!writable}
              value={editor}
              maxLength={60}
              onChangeText={setEditor}
              placeholder={say('Who may edit its text')}
            />
            <Button
              kind="secondary"
              title={say('Link that lets them edit')}
              disabled={!writable || busy || !editor.trim()}
              onPress={() =>
                void act(async () => {
                  await store.invoke(computerId, 'artifacts.share', page.id, false, editor.trim())
                  setEditor('')
                })
              }
            />
          </View>
        ) : null}
        {shares.map((share) => (
          <View key={share.token} style={{ gap: space.xs, paddingTop: space.s }}>
            <T size={font.caption}>
              {share.editor
                ? say('{name} can edit', { name: share.editor })
                : share.canAdd
                  ? say('Can add records')
                  : say('Read-only')}{' '}
              · {say('expires {when}', { when: new Date(share.expiresAt).toLocaleDateString() })}
            </T>
            <View style={{ flexDirection: 'row', gap: space.m }}>
              <TextAction label={say('Share link')} onPress={() => void commands.share(page, share.token)} />
              <TextAction
                label={say('Renew')}
                disabled={!writable || busy}
                onPress={() => void act(() => store.invoke(computerId, 'artifacts.renewShare', share.token))}
              />
              <TextAction
                label={say('Revoke')}
                danger
                disabled={!writable || busy}
                onPress={() => void act(() => store.invoke(computerId, 'artifacts.revokeShare', share.token))}
              />
            </View>
          </View>
        ))}
      </View>

      {runs.length ? (
        <>
          <SectionLabel>{say('History')}</SectionLabel>
          <View style={{ paddingHorizontal: space.l, gap: space.l }}>
            {runs.slice(0, 20).map((run) => (
              <View key={run.id} style={{ gap: space.xs }}>
                <T size={font.control} numberOfLines={2}>
                  {run.name ? (page.capabilities.runs?.[run.name]?.label ?? run.name) : run.task.slice(0, 60)}
                </T>
                <T size={font.caption} tone={run.status === 'failed' ? 'bad' : 'text2'}>
                  {[
                    say(RUN_STATUS[run.status]),
                    new Date(run.startedAt).toLocaleString(),
                    run.changes ? say('{count} changes', { count: run.changes }) : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </T>
                {run.error ? <ActionError size={font.caption}>{run.error}</ActionError> : null}
                {run.changes > 0 && run.status !== 'undone' && run.status !== 'running' ? (
                  <TextAction
                    label={say('Undo run')}
                    disabled={!writable || busy}
                    onPress={() => void act(() => store.invoke(computerId, 'artifacts.runUndo', run.id))}
                  />
                ) : null}
              </View>
            ))}
          </View>
        </>
      ) : null}

      {records.length ? (
        <>
          <SectionLabel>{say('Records')}</SectionLabel>
          <View style={{ paddingHorizontal: space.l, gap: space.s }}>
            <Button
              kind="secondary"
              title={say('Export records')}
              disabled={!online || busy}
              onPress={() =>
                void act(async () => {
                  const { json } = await store.invoke(computerId, 'artifacts.exportRecords', page.id)
                  await shareFile({ name: `${page.title}.json`, content: json, mimeType: 'application/json' })
                })
              }
            />
            {records.map((collection) => (
              <View key={collection} style={{ flexDirection: 'row', gap: space.s, flexWrap: 'wrap' }}>
                <Button
                  kind="secondary"
                  title={say('Export {name} as CSV', { name: collection })}
                  disabled={!online || busy}
                  onPress={() =>
                    void act(async () => {
                      const { csv } = await store.invoke(computerId, 'artifacts.exportRecords', page.id)
                      await shareFile({
                        name: `${page.title}-${collection}.csv`,
                        content: csv[collection] ?? '',
                        mimeType: 'text/csv',
                      })
                    })
                  }
                />
                <Button
                  kind="secondary"
                  title={say('Import CSV into {collection}', { collection })}
                  disabled={!writable || busy}
                  onPress={() =>
                    void act(async () => {
                      const text = await pickCsv()
                      if (text === null) return
                      const { added } = await store.invoke(computerId, 'artifacts.importCsv', page.id, collection, text)
                      showToast(say('Imported {count} records', { count: added }), undefined, { success: true })
                    })
                  }
                />
              </View>
            ))}
          </View>
        </>
      ) : null}

      <View style={{ padding: space.l }}>
        <Button
          kind="destructive"
          title={say('Delete artifact…')}
          disabled={!writable || busy}
          onPress={() => void commands.remove(page, onDeleted)}
        />
      </View>
    </Sheet>
  )
}

function TextAction({
  label,
  onPress,
  disabled,
  danger,
}: {
  label: string
  onPress(): void
  disabled?: boolean
  danger?: boolean
}) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} hitSlop={8} onPress={onPress}>
      <T size={font.caption} weight="600" tone={disabled ? 'text2' : danger ? 'bad' : 'accent'}>
        {label}
      </T>
    </Pressable>
  )
}

/** The text of a CSV file the person chooses, or null when they choose none. */
async function pickCsv(): Promise<string | null> {
  const { getDocumentAsync } = await import('expo-document-picker')
  const result = await getDocumentAsync({ copyToCacheDirectory: true, multiple: false })
  const asset = result.canceled ? null : result.assets[0]
  if (!asset) return null
  // The browser hands over the file itself; a phone hands over where it put its copy.
  if (asset.file) return asset.file.text()
  const { File } = await import('expo-file-system')
  return new File(asset.uri).text()
}
