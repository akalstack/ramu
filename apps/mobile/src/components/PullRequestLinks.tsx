import { PULL_REQUEST_LINK_OPTIONS, pullRequestLinksFrom } from '@ramu/shared/browserLinks'
import { useSay } from '../i18n'
import { PULL_REQUEST_LINKS_DRAFT } from '../runtime/linkMenu'
import { useStore } from '../runtime/store'
import { space } from '../theme'
import { ChoiceRow } from './SettingRows'
import { Card } from './ui'

/** Where a tapped pull request link opens on this phone, as the desktop's Browser settings have it for its clicks. */
export function PullRequestLinks() {
  const store = useStore()
  const say = useSay()
  return (
    <Card style={{ marginHorizontal: space.l, marginTop: space.m }}>
      <ChoiceRow
        title={say('Pull request links')}
        help={say(
          'Applies to this device only. In Ramu shows a pull request this host lists; any other opens in the browser. Long-press a link for the other way.',
        )}
        value={pullRequestLinksFrom(store.drafts[PULL_REQUEST_LINKS_DRAFT])}
        options={PULL_REQUEST_LINK_OPTIONS.map(({ value, label }) => ({ value, label: say(label) }))}
        onChange={(value) => store.setDraft(PULL_REQUEST_LINKS_DRAFT, String(value))}
      />
    </Card>
  )
}
