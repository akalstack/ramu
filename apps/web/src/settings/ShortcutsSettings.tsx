import { useState } from 'react'
import { Kbd } from '@/components/ui/kbd'
import { Button } from '@/components/desktop-button'
import { InlineNote } from '@/components/inline-note'
import { SearchField } from '@/components/search-field'
import { RotateCcw, X } from '@/icons'
import { formatKeys } from '../commands'
import { t } from '../i18n'
import {
  bindShortcut,
  keysFromPress,
  resetShortcut,
  shortcutConflicts,
  useShortcutOverrides,
} from '../shortcutOverrides'

export type Shortcut = { id: string; title: string; category: string; keys?: string; defaultKeys?: string }

const isMac = navigator.userAgent.includes('Mac')
const ROW = 'flex min-h-10 items-center gap-3 py-1.5 [border-bottom:1px_solid_var(--line)]'

/** A key press waiting for the person to say it may move from the commands that use it now. */
type Taking = { id: string; keys: string; from: string[] }

/**
 * Every app command and its key. Change records the next key press; a key another command uses asks before moving
 * it, so one key never runs two things. Keys are kept on this device and Reset puts the default back.
 */
export function ShortcutsSettings({ shortcuts }: { shortcuts: Shortcut[] }) {
  const [overrides, setOverrides] = useShortcutOverrides()
  const [query, setQuery] = useState('')
  const [recording, setRecording] = useState<string | null>(null)
  const [taking, setTaking] = useState<Taking | null>(null)
  const needle = query.trim().toLowerCase()
  const shown = shortcuts.filter((shortcut) =>
    needle
      ? `${shortcut.category} ${shortcut.title}`.toLowerCase().includes(needle) ||
        (shortcut.keys && formatKeys(shortcut.keys).toLowerCase().includes(needle))
      : shortcut.keys || shortcut.id in overrides,
  )
  const bind = (id: string, keys: string | null) => {
    setOverrides(bindShortcut(overrides, shortcuts, id, keys))
    setTaking(null)
  }
  const record = (id: string, keys: string) => {
    setRecording(null)
    const from = shortcutConflicts(shortcuts, id, keys).map((shortcut) => shortcut.title)
    if (from.length) setTaking({ id, keys, from })
    else bind(id, keys)
  }

  return (
    <div className="settings-shortcuts flex flex-col gap-3">
      <p className="muted text-muted-foreground">
        {t('App shortcuts. Editor shortcuts follow VS Code.')} {t('Shortcuts you change are kept on this device.')}
      </p>
      <div className="flex items-center gap-2">
        <SearchField className="flex-1" value={query} onChange={setQuery} label={t('Search shortcuts')} />
        {Object.keys(overrides).length > 0 && (
          <Button variant="ghost" onClick={() => setOverrides({})}>
            <RotateCcw />
            {t('Reset all')}
          </Button>
        )}
      </div>
      <div>
        {!needle &&
          [
            { title: t('Send / default queue or steer action'), keys: 'Enter' },
            { title: t('Reverse queue / steer action'), keys: 'mod+Enter' },
            { title: t('New line'), keys: 'shift+Enter' },
          ].map((fixed) => (
            <div className={ROW} key={fixed.keys}>
              <Title category={t('Composer')} title={fixed.title} />
              <Kbd>{formatKeys(fixed.keys)}</Kbd>
            </div>
          ))}
        {shown.map((shortcut) => {
          const changed = shortcut.id in overrides
          const isRecording = recording === shortcut.id
          return (
            <div key={shortcut.id}>
              <div className={ROW}>
                <Title category={shortcut.category} title={shortcut.title} />
                {isRecording ? (
                  <Button
                    size="sm"
                    autoFocus
                    aria-label={t('Press the new shortcut for {0}', { '0': shortcut.title })}
                    onBlur={() => setRecording(null)}
                    onClick={() => setRecording(null)}
                    onKeyDown={(event) => {
                      event.preventDefault()
                      event.stopPropagation()
                      if (event.key === 'Escape' && !event.metaKey && !event.ctrlKey && !event.altKey) {
                        setRecording(null)
                        return
                      }
                      const keys = keysFromPress(event.nativeEvent, isMac)
                      if (keys) record(shortcut.id, keys)
                    }}
                  >
                    {t('Press keys…')}
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="flex-none"
                    title={t('Change shortcut')}
                    onClick={() => {
                      setTaking(null)
                      setRecording(shortcut.id)
                    }}
                  >
                    {shortcut.keys ? (
                      <Kbd>{formatKeys(shortcut.keys)}</Kbd>
                    ) : (
                      <span className="text-muted-foreground">{t('Not set')}</span>
                    )}
                  </Button>
                )}
                <span className="flex w-12 flex-none justify-end gap-0.5">
                  {shortcut.keys && !isRecording && (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={t('Remove shortcut for {0}', { '0': shortcut.title })}
                      onClick={() => bind(shortcut.id, null)}
                    >
                      <X />
                    </Button>
                  )}
                  {changed && !isRecording && (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={
                        shortcut.defaultKeys
                          ? t('Reset to {0}', { '0': formatKeys(shortcut.defaultKeys) })
                          : t('Reset to no shortcut')
                      }
                      onClick={() => setOverrides(resetShortcut(overrides, shortcut.id))}
                    >
                      <RotateCcw />
                    </Button>
                  )}
                </span>
              </div>
              {taking?.id === shortcut.id && (
                <InlineNote
                  className="my-1.5"
                  actions={
                    <>
                      <Button size="sm" variant="ghost" onClick={() => setTaking(null)}>
                        {t('Cancel')}
                      </Button>
                      <Button size="sm" onClick={() => bind(taking.id, taking.keys)}>
                        {t('Use here')}
                      </Button>
                    </>
                  }
                >
                  {t('{0} is used by {1}. Use it here instead?', {
                    '0': formatKeys(taking.keys),
                    '1': taking.from.join(', '),
                  })}
                </InlineNote>
              )}
            </div>
          )
        })}
        {needle && !shown.length && <p className="muted py-3 text-muted-foreground">{t('No matching shortcuts')}</p>}
      </div>
    </div>
  )
}

function Title({ category, title }: { category: string; title: string }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="muted text-muted-foreground small text-caption">{category} · </span>
      {title}
    </span>
  )
}
