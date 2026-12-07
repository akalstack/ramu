import { ThemeRecoveryButton } from '@/components/theme-recovery-button'
import { useEffect, useMemo, useState } from 'react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/desktop-button'
import { Input } from '@/components/desktop-input'
import {
  THEME_FILE_EXTENSION,
  THEME_PACKAGE_EXTENSION,
  exportThemePackage,
  themeHasAssets,
  checkTheme,
  DEFAULT_THEME,
  exportThemeFile,
  themeCssVariables,
  type RamuTheme,
  type ThemeRole,
} from '@ramu/shared/theme'
import { withReadableBackgrounds } from '@ramu/shared/themeBackdrop'
import { notifyError } from '../chat/Notifications'
import { notify } from '@/components/app-toaster'
import { ThemePreview } from './ThemePreview'
import { BackgroundEditor } from './BackgroundEditor'
import { AskThemeThread } from './AskThemeThread'
import { StyleEditor } from './StyleEditor'
import { themeImagesFor } from './backdrop'
import { t } from '../i18n'
import { resolvedAppearance } from '../appearance'
import { effectiveTheme, endTrial, keepTheme, startTrial } from './themes'

const GROUPS: { title: string; roles: { role: ThemeRole; label: string }[] }[] = [
  {
    title: 'Surfaces',
    roles: [
      { role: 'window', label: 'Window and sidebar' },
      { role: 'canvas', label: 'Main surface' },
      { role: 'raised', label: 'Raised surface' },
      { role: 'subtle', label: 'Quiet fill' },
      { role: 'bubble', label: 'Your messages' },
      { role: 'codeBackground', label: 'Code and terminal' },
    ],
  },
  {
    title: 'Text',
    roles: [
      { role: 'text', label: 'Headings' },
      { role: 'textBody', label: 'Body text' },
      { role: 'soft', label: 'Secondary text' },
      { role: 'muted', label: 'Muted text' },
      { role: 'placeholder', label: 'Placeholder' },
    ],
  },
  {
    title: 'Actions',
    roles: [
      { role: 'primary', label: 'Primary action' },
      { role: 'primaryHover', label: 'Primary hover' },
      { role: 'primaryInk', label: 'Text on primary' },
      { role: 'accent', label: 'Links and highlights' },
    ],
  },
  {
    title: 'Status',
    roles: [
      { role: 'ok', label: 'Success' },
      { role: 'warn', label: 'Warning' },
      { role: 'bad', label: 'Error' },
    ],
  },
]

type Variant = 'light' | 'dark'

export async function shareTheme(theme: RamuTheme, how: 'download' | 'copy') {
  try {
    // Pictures travel only in a package file; copied JSON carries the rest and says so.
    const packaged = themeHasAssets(theme)
    if (how === 'copy') {
      await navigator.clipboard.writeText(await exportThemeFile(theme))
      if (packaged)
        notify.add({ type: 'info', title: t('Copied without its pictures. Export a file to share them too.') })
      return
    }
    const file = packaged
      ? new Blob([(await exportThemePackage(theme, await themeImagesFor(theme))) as BlobPart], {
          type: 'application/zip',
        })
      : new Blob([await exportThemeFile(theme)], { type: 'application/json' })
    const url = URL.createObjectURL(file)
    const link = document.createElement('a')
    link.href = url
    link.download = `${theme.id}${packaged ? THEME_PACKAGE_EXTENSION : THEME_FILE_EXTENSION}`
    link.click()
    URL.revokeObjectURL(url)
  } catch (error) {
    notifyError(error instanceof Error ? error.message : String(error), 'Theme')
  }
}

function ColorField({
  label,
  value,
  original,
  onChange,
}: {
  label: string
  value: string
  original: string
  onChange: (value: string) => void
}) {
  // An unfinished hex entry stays in the field; only a complete color reaches the draft.
  const [text, setText] = useState<string | null>(null)
  return (
    <div className="flex items-center gap-2 min-h-8">
      <input
        type="color"
        aria-label={t(label)}
        value={value}
        onChange={(event) => {
          setText(null)
          onChange(event.target.value)
        }}
        className="size-6 shrink-0 cursor-pointer p-0 rounded-(--radius-xs)"
      />
      <span className="flex-1 min-w-0 truncate">{t(label)}</span>
      <Input
        aria-label={`${t(label)} (hex)`}
        value={text ?? value}
        maxLength={7}
        spellCheck={false}
        className="w-24 font-mono"
        onChange={(event) => {
          const next = event.target.value.toLowerCase()
          setText(next)
          if (/^#[0-9a-f]{6}$/.test(next)) {
            onChange(next)
            setText(null)
          }
        }}
        onBlur={() => setText(null)}
      />
      <Button
        variant="ghost"
        size="sm"
        disabled={value === original}
        onClick={() => {
          setText(null)
          onChange(original)
        }}
      >
        {t('Reset')}
      </Button>
    </div>
  )
}

/** Edits a copy of the selected theme. The app itself is the preview: the draft is applied as a trial until it is kept. */
export function ThemeEditor({
  onClose,
  imported,
  notice,
}: {
  onClose: () => void
  /** A theme opened from a file: tried first, kept only on request, and left untouched until edited. */
  imported?: RamuTheme
  notice?: string
}) {
  const base = useMemo(() => imported ?? effectiveTheme(), [imported])
  const [draft, setDraft] = useState<RamuTheme>(() =>
    base.id === DEFAULT_THEME.id ? { ...base, id: `my-theme-${Date.now().toString(36)}`, name: t('My theme') } : base,
  )
  const [history, setHistory] = useState<{ past: RamuTheme[]; future: RamuTheme[] }>({ past: [], future: [] })
  const [variant, setVariant] = useState<Variant>(resolvedAppearance())
  const issues = useMemo(() => checkTheme(draft), [draft])
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    if (imported) startTrial(imported)
  }, [imported])

  const commit = (proposed: RamuTheme, record = true) => {
    // New colors can need more solid panels over the same background; raise them rather than block the edit.
    const next = withReadableBackgrounds(proposed)
    if (record) setHistory(({ past }) => ({ past: [...past, draft].slice(-50), future: [] }))
    setDraft(next)
    startTrial(next)
  }
  const revert = () => {
    endTrial()
    onClose()
  }
  const keep = () => {
    if (!keepTheme(draft).length) onClose()
  }
  const step = (from: 'past' | 'future') => {
    const target = history[from].at(-1)
    if (!target) return
    const to = from === 'past' ? 'future' : 'past'
    setHistory({ ...history, [from]: history[from].slice(0, -1), [to]: [...history[to], draft] })
    setDraft(target)
    startTrial(target)
  }
  const original = base.id === DEFAULT_THEME.id ? DEFAULT_THEME : base

  return (
    <Dialog open onOpenChange={(open) => !open && revert()}>
      <DialogContent
        className="w-[min(560px,calc(100vw-40px))] sm:max-w-none max-h-[calc(100vh-40px)] flex flex-col gap-3 overflow-hidden"
        aria-describedby={undefined}
        showCloseButton={false}
        // The editor keeps Ramu Default's colors, so it stays readable however the draft looks.
        style={themeCssVariables(DEFAULT_THEME[resolvedAppearance()])}
      >
        <DialogTitle>{t('Customize theme')}</DialogTitle>
        <div className="flex items-center gap-2">
          <Input
            aria-label={t('Theme name')}
            value={draft.name}
            maxLength={80}
            onChange={(event) => commit({ ...draft, name: event.target.value }, false)}
            className="flex-1"
          />
          {(['light', 'dark'] as const).map((name) => (
            <Button key={name} variant="secondary" aria-pressed={variant === name} onClick={() => setVariant(name)}>
              {name === 'light' ? t('Light') : t('Dark')}
            </Button>
          ))}
          <Button variant="ghost" disabled={!history.past.length} onClick={() => step('past')}>
            {t('Undo')}
          </Button>
          <Button variant="ghost" disabled={!history.future.length} onClick={() => step('future')}>
            {t('Redo')}
          </Button>
        </div>
        <div className="flex items-center gap-2">
          <span className="flex-1 text-caption text-muted-foreground">
            {t('Fine-tune by hand, or let an agent design the whole look with you in a thread.')}
          </span>
          <Button variant="secondary" onClick={() => setAsking(true)}>
            {t('Ask AI in a thread')}
          </Button>
        </div>
        <ThemePreview variant={draft[variant]} appearance={variant} />
        <div className="flex-1 min-h-0 overflow-y-auto pr-1">
          <BackgroundEditor draft={draft} onChange={(next) => commit(next)} />
          <StyleEditor draft={draft} onChange={(next) => commit(next)} />
          {GROUPS.map((group) => (
            <section key={group.title} className="mb-3">
              <h4 className="m-0 mb-1 text-muted-foreground text-caption font-semibold">{t(group.title)}</h4>
              {group.roles.map(({ role, label }) => (
                <ColorField
                  key={`${variant}-${role}`}
                  label={label}
                  value={draft[variant].colors[role]}
                  original={original[variant].colors[role]}
                  onChange={(color) => {
                    commit({
                      ...draft,
                      [variant]: { ...draft[variant], colors: { ...draft[variant].colors, [role]: color } },
                    })
                  }}
                />
              ))}
            </section>
          ))}
        </div>
        {issues.length > 0 && (
          <ul role="alert" className="m-0 p-0 list-none text-caption text-bad max-h-24 overflow-y-auto">
            {issues.map((issue) => (
              <li key={`${issue.variant}-${issue.role}-${issue.message}`}>
                {issue.variant === 'light' ? t('Light') : t('Dark')}: {issue.message}
              </li>
            ))}
          </ul>
        )}
        {notice && <p className="m-0 text-caption text-need">{notice}</p>}
        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" disabled={issues.length > 0} onClick={() => void shareTheme(draft, 'download')}>
            {t('Export file')}
          </Button>
          <Button variant="ghost" disabled={issues.length > 0} onClick={() => void shareTheme(draft, 'copy')}>
            {t('Copy JSON')}
          </Button>
        </div>
        <div
          className="theme-recovery-bar flex items-center justify-end gap-2 rounded-(--radius-s) p-2"
          role="group"
          aria-label={t('Try this theme')}
        >
          <span className="flex-1 text-caption">
            {t('Trying this theme in the app. Revert restores the previous one.')}
          </span>
          <ThemeRecoveryButton onClick={revert}>{t('Revert')}</ThemeRecoveryButton>
          <ThemeRecoveryButton variant="solid" disabled={issues.length > 0} onClick={keep}>
            {t('Keep theme')}
          </ThemeRecoveryButton>
        </div>
        {asking && <AskThemeThread seed={draft} onClose={() => setAsking(false)} />}
      </DialogContent>
    </Dialog>
  )
}

/** Paste a shared theme's JSON; Preview opens it in the editor's trial, so nothing applies until it is kept. */
export function PasteTheme({
  onClose,
  onPreview,
}: {
  onClose: () => void
  onPreview: (text: string) => Promise<boolean>
}) {
  const [text, setText] = useState('')
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="w-[min(520px,calc(100vw-40px))] sm:max-w-none flex flex-col gap-3"
        aria-describedby={undefined}
      >
        <DialogTitle>{t('Paste theme JSON')}</DialogTitle>
        <textarea
          aria-label={t('Theme JSON')}
          value={text}
          spellCheck={false}
          onChange={(event) => setText(event.target.value)}
          className="h-48 font-mono text-caption p-2 resize-none"
        />
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button
            disabled={!text.trim()}
            onClick={async () => {
              if (await onPreview(text)) onClose()
            }}
          >
            {t('Preview')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
