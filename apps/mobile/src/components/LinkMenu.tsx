import { createContext, useState, useSyncExternalStore } from 'react'
import { Platform } from 'react-native'
import { CircleDot, Copy, ExternalLink, GitPullRequest, Globe } from '../icons'
import { useSay } from '../i18n'
import { copyText, openLink } from '../runtime/feedback'
import {
  closeLinkMenu,
  linkChoices,
  linkMenuRequest,
  subscribeLinkMenu,
  type LinkChoice,
  type LinkMenuRequest,
} from '../runtime/linkMenu'
import { afterDismissals } from '../runtime/presentation'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Sheet, tap } from './ui'

/** Opens a page in the thread's browser on the host; provided by the chat screen, which owns that viewer. */
export const OpenHostPage = createContext<((url: string) => void) | null>(null)

/** A link's long press; the web build has no long press on text, so its context menu stands for it. */
export const linkHold = (onHold: () => void) =>
  Platform.OS === 'web'
    ? {
        onContextMenu: (event: { preventDefault(): void }) => {
          event.preventDefault()
          onHold()
        },
      }
    : { onLongPress: onHold }

const ICONS = {
  'pull-request': GitPullRequest,
  issue: CircleDot,
  'ramu-browser': Globe,
  browser: ExternalLink,
  copy: Copy,
}

function run(key: LinkChoice['key'], request: LinkMenuRequest) {
  if (key === 'pull-request') request.openPullRequest?.(request.url)
  else if (key === 'issue') request.openIssue?.(request.url)
  else if (key === 'ramu-browser') request.openInRamuBrowser?.(request.url)
  else if (key === 'browser') void openLink(request.url)
  else void copyText(request.url)
}

/** The one link menu, mounted once for the whole app. */
export function LinkMenu() {
  const say = useSay()
  const request = useSyncExternalStore(subscribeLinkMenu, linkMenuRequest, linkMenuRequest)
  // The last link stays drawn while the sheet slides away.
  const [shown, setShown] = useState(request)
  if (request && request !== shown) setShown(request)
  return (
    <Sheet open={!!request} onClose={closeLinkMenu} title={say('Web link')}>
      {shown ? (
        <SheetGroup footer={shown.url}>
          {linkChoices(shown.url, shown).map((choice) => (
            <SheetOption
              key={choice.key}
              icon={ICONS[choice.key]}
              title={say(choice.label)}
              onPress={() => {
                tap()
                closeLinkMenu()
                // The sheet goes first: iOS presents no browser or screen over one that is closing.
                afterDismissals(() => run(choice.key, shown))
              }}
            />
          ))}
        </SheetGroup>
      ) : null}
    </Sheet>
  )
}
