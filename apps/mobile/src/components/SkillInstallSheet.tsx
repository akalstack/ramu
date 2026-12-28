import { useState } from 'react'
import { View } from 'react-native'
import { AGENT_PROVIDERS } from '@ramu/shared/providers/providers'
import type { SkillInstallPreview } from '@ramu/shared/types'
import { useSay } from '../i18n'
import { messageOf } from '../runtime/customize'
import { useStore } from '../runtime/store'
import { showToast } from '../runtime/toast'
import { font, space } from '../theme'
import { CutText } from './CutText'
import { ActionError } from './Screen'
import { RowLabel } from './SettingRows'
import { Button, Card, Divider, Row, SectionLabel, Sheet, T } from './ui'

/** A skill's review before it is installed: what it tells agents and the files it brings. */
export function SkillInstallSheet({
  hostId,
  preview,
  onClose,
  onInstalled,
}: {
  hostId: string
  /** The staged skill, or null while none is being reviewed. */
  preview: SkillInstallPreview | null
  onClose: () => void
  onInstalled: () => void
}) {
  const say = useSay()
  const store = useStore()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const cancel = () => {
    if (preview) void store.invoke(hostId, 'skills.cancel', preview.id).catch(() => {})
    setError('')
    onClose()
  }
  const confirm = () => {
    if (!preview) return
    setBusy(true)
    setError('')
    void store
      .invoke(hostId, 'skills.confirm', preview.id, { projectId: null, providers: [...AGENT_PROVIDERS] })
      .then(
        (skill) => {
          onClose()
          showToast(say('{0} installed', { 0: skill.name }), undefined, { success: true })
          onInstalled()
        },
        (reason: unknown) => setError(messageOf(reason)),
      )
      .finally(() => setBusy(false))
  }
  const scripts = preview?.files.filter((file) => file.script).length ?? 0
  return (
    <Sheet
      open={!!preview}
      onClose={cancel}
      title={preview ? say('Install {name}', { name: preview.name }) : ''}
      footer={
        preview ? (
          <>
            {error ? <ActionError size={font.caption}>{error}</ActionError> : null}
            <Button size="lg" title={busy ? say('Installing…') : say('Install')} busy={busy} onPress={confirm} />
            <T size={font.caption} tone="text2" style={{ textAlign: 'center' }}>
              {say('Every agent gets it in every repository. Change that on the host.')}
            </T>
          </>
        ) : undefined
      }
    >
      {preview ? (
        <View style={{ paddingHorizontal: space.l, gap: space.m }}>
          {preview.description ? <T tone="text2">{preview.description}</T> : null}
          <CutText size={font.caption} tone="text2" mono lines={2}>
            {preview.source}
          </CutText>
          <SectionLabel flush>{say('What it tells agents')}</SectionLabel>
          <Card style={{ padding: space.m }}>
            <T size={font.caption} mono numberOfLines={30} copyable={preview.markdown}>
              {preview.markdown}
            </T>
          </Card>
          {preview.files.length ? (
            <Card>
              {preview.files.slice(0, 50).map((file, index) => (
                <View key={file.path}>
                  {index ? <Divider inset={space.l} /> : null}
                  <Row style={{ paddingVertical: space.s }}>
                    <RowLabel title={file.path} help={file.script ? say('Script') : undefined} />
                  </Row>
                </View>
              ))}
            </Card>
          ) : null}
          {scripts ? (
            <T size={font.caption} tone="text2">
              {scripts === 1
                ? say('It comes with 1 script its instructions call. Ramu never runs it itself.')
                : say('It comes with {0} scripts its instructions call. Ramu never runs them itself.', {
                    0: scripts,
                  })}
            </T>
          ) : null}
        </View>
      ) : null}
    </Sheet>
  )
}
