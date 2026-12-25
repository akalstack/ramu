import { useSyncExternalStore } from 'react'
import { RENAMED_WORDS, RENAMED_WORDS_KEY, tellsRenamedWords } from '@ramu/shared/chat/renamedWords'
import { Button } from '@/components/desktop-button'
import { InlineNote } from '@/components/inline-note'
import { X } from '@/icons'
import { deviceStorage } from '../deviceStorage'
import { t } from '../i18n'

/** Tells somebody who used Ramu before that Chats became Projects and projects became Repositories, once per device. */
export function RenamedWordsNote({ threads }: { threads: readonly { createdAt: number }[] }) {
  const dismissed = useSyncExternalStore(
    (listener) => deviceStorage.subscribe((changed) => changed === RENAMED_WORDS_KEY && listener()),
    () => deviceStorage.getItem(RENAMED_WORDS_KEY) !== null,
    () => true,
  )
  if (!tellsRenamedWords(dismissed, threads)) return null
  return (
    <InlineNote
      className="mb-2"
      actions={
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={t('Dismiss')}
          onClick={() => deviceStorage.setItem(RENAMED_WORDS_KEY, '1')}
        >
          <X size={13} />
        </Button>
      }
    >
      {t(RENAMED_WORDS)}
    </InlineNote>
  )
}
