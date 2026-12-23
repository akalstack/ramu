import { ActionError } from './Screen'
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import type { ArtifactInfo } from '@ramu/shared/artifacts'
import { Copy, ExternalLink, Globe } from '../icons'
import { useSay } from '../i18n'
import { copyText, openLink } from '../runtime/feedback'
import { publishChoice } from '../runtime/artifacts'
import { useStore } from '../runtime/store'
import { showToast } from '../runtime/toast'
import { font, space } from '../theme'
import { Button, IconButton, Notice, Sheet, T, tap } from './ui'
import { afterDismissals } from '../runtime/presentation'
import { hostSettingsLink } from '../runtime/hostSettingsLink'

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * Publish to the web from the phone: the artifact's tested version as a static site on GitHub Pages, through the host's
 * own GitHub login. The sheet says the site is public before anything goes out; pressing Publish is the approval, and a
 * page already live there updates the same site.
 */
export function PublishSheet({
  computerId,
  page,
  open,
  onClose,
  onPublished,
}: {
  computerId: string
  page: ArtifactInfo
  open: boolean
  onClose: () => void
  onPublished: (page: ArtifactInfo) => void
}) {
  const say = useSay()
  const router = useRouter()
  const store = useStore()
  const { invoke } = store
  const [ready, setReady] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!open) return
    setError(null)
    let current = true
    invoke(computerId, 'artifacts.publishReady').then(
      (value) => current && setReady(value),
      () => current && setReady(false),
    )
    return () => {
      current = false
    }
  }, [invoke, computerId, open])
  const choice = publishChoice(page)
  const update = choice.kind === 'publish' && choice.update
  const publish = () => {
    if (busy || !ready) return
    tap()
    setBusy(true)
    setError(null)
    invoke(computerId, 'artifacts.publish', page.id)
      .then((next) => {
        onPublished(next)
        onClose()
        showToast(say('Published to {0}', { 0: next.published?.url ?? '' }), undefined, { success: true })
      })
      .catch((failure: unknown) => setError(message(failure)))
      .finally(() => setBusy(false))
  }
  const url = page.published?.url
  return (
    <Sheet open={open} onClose={onClose} title={update ? say('Update live site') : say('Publish to the web')}>
      <View style={{ paddingHorizontal: space.l, paddingTop: space.m, gap: space.m }}>
        <T tone="text2">
          {update && url
            ? say('Deploys v{version} to {url}.', { version: page.version, url })
            : say('Deploys this artifact to GitHub Pages on your own account. Ramu hosts nothing.')}
        </T>
        <Notice tone="need" icon={Globe}>
          {say('The site is public: anyone with its address can open it, without Ramu.')}
        </Notice>
        {url ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
            <T size={font.caption} tone="accent" numberOfLines={1} style={{ flex: 1 }}>
              {url.replace(/^https:\/\//, '')}
            </T>
            <IconButton icon={ExternalLink} size={44} label={say('Open live site')} onPress={() => openLink(url)} />
            <IconButton
              icon={Copy}
              size={44}
              label={say('Copy address')}
              onPress={() => {
                tap()
                void copyText(url)
              }}
            />
          </View>
        ) : null}
        {ready === false ? (
          <View style={{ gap: space.s }}>
            <T size={font.caption} tone="text2">
              {say('Connect GitHub on this host to publish.')}
            </T>
            <Button
              title={say('Open GitHub settings')}
              kind="secondary"
              onPress={() => {
                onClose()
                afterDismissals(() => router.push(hostSettingsLink(store, computerId, 'git')))
              }}
            />
          </View>
        ) : null}
        {error ? <ActionError size={font.caption}>{error}</ActionError> : null}
        <Button
          title={busy ? say('Publishing…') : update ? say('Update live site') : say('Publish')}
          size="lg"
          busy={busy}
          disabled={!ready}
          onPress={publish}
        />
      </View>
    </Sheet>
  )
}
