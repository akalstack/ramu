import { useState } from 'react'
import { View } from 'react-native'
import { displayName } from '@ramu/shared/browseCatalog'
import type { PluginRemoval, RemovedParts } from '@ramu/shared/pluginRemoval'
import { useSay } from '../i18n'
import { messageOf } from '../runtime/customize'
import { useStore } from '../runtime/store'
import { font, space } from '../theme'
import { ActionError } from './Screen'
import { RowLabel } from './SettingRows'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Button, Row, T } from './ui'

/** The title of a removal's sheet, which says at once when nothing can be removed from here. */
export function removalTitle(removal: PluginRemoval, say: ReturnType<typeof useSay>) {
  const name = displayName(removal.name)
  return removal.blocked ? say('{name} cannot be removed here', { name }) : say('Remove {name}?', { name })
}

/** What a long press on an installed plugin's row offers. */
export function PluginRowMenu({ onDetails, onRemove }: { onDetails: () => void; onRemove: () => void }) {
  const say = useSay()
  return (
    <View style={{ paddingBottom: space.l }}>
      <SheetGroup>
        <SheetOption title={say('Details')} onPress={onDetails} />
        <SheetOption title={say('Remove')} danger onPress={onRemove} />
      </SheetGroup>
    </View>
  )
}

function Parts({ title, parts }: { title?: string; parts: RemovedParts[] }) {
  const say = useSay()
  if (!parts.length) return null
  return (
    <SheetGroup title={title}>
      {parts.map((part) => (
        <Row key={part.label} style={{ paddingVertical: space.s }}>
          <RowLabel
            title={(part.words ? part.names.map((name) => say(name)) : part.names).join(', ')}
            help={say(part.label)}
          />
        </Row>
      ))}
    </SheetGroup>
  )
}

/**
 * Removing a plugin on the phone, as on the desktop: every part that goes, by name, the command Claude Code runs for
 * one of its own, and what stays when a project or an organisation keeps it.
 */
export function PluginRemoveBody({
  hostId,
  removal,
  onDone,
  onCancel,
}: {
  hostId: string
  removal: PluginRemoval
  onDone: () => void
  onCancel: () => void
}) {
  const say = useSay()
  const store = useStore()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { claudeCode, blocked } = removal
  const remove = () => {
    setBusy(true)
    setError('')
    void store.invoke(hostId, removal.method, removal.target).then(onDone, (reason: unknown) => {
      setBusy(false)
      setError(messageOf(reason))
    })
  }
  return (
    <View style={{ paddingBottom: space.l, gap: space.s }}>
      <Parts title={claudeCode ? say('From Claude Code') : undefined} parts={removal.claude} />
      <Parts title={claudeCode ? say('From other providers') : undefined} parts={removal.ramu} />
      <View style={{ paddingHorizontal: space.l, paddingTop: space.s, gap: space.s }}>
        {removal.keys ? <T>{say('The keys and sign-ins saved for it are deleted.')}</T> : null}
        {claudeCode?.command ? (
          <T size={font.caption} tone="text2">
            {say('Runs on this host:')} {claudeCode.command}
          </T>
        ) : null}
        {claudeCode?.managed ? <T>{say('Your organisation added it to Claude Code, so it stays there.')}</T> : null}
        {claudeCode?.projects.length ? (
          <T>
            {say(
              'It stays in Claude Code for these repositories. To remove it from one, run its command in that folder.',
            )}
          </T>
        ) : null}
        {claudeCode?.projects.map((project) => (
          <T key={project.command + project.path} size={font.caption} tone="text2" selectable>
            {`${project.path}\n${project.command}`}
          </T>
        ))}
        {blocked ? null : (
          <T size={font.caption} tone="text2">
            {say('Running threads lose it at their next turn.')}
          </T>
        )}
        {error ? <ActionError>{error}</ActionError> : null}
        {blocked ? (
          <Button size="lg" title={say('Done')} onPress={onCancel} />
        ) : (
          <>
            <Button
              kind="destructive"
              size="lg"
              title={busy ? say('Removing…') : error ? say('Try again') : say('Remove')}
              busy={busy}
              disabled={busy}
              onPress={remove}
            />
            <Button kind="ghost" size="lg" title={say('Cancel')} disabled={busy} onPress={onCancel} />
          </>
        )}
      </View>
    </View>
  )
}
