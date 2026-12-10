import { useRef, useState } from 'react'
import { Textarea } from '@/components/desktop-input'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/desktop-button'
import { LocalInlineAction } from '@/components/inline-action'
import type { RamuTheme } from '@ramu/shared/theme'
import { invoke } from '../ipc'
import { errorText } from '../lib/errors'
import { notifyError } from '../chat/Notifications'
import { t } from '../i18n'
import { useWorkspace } from '../workspace/workspace'

const MAX_REFERENCES = 3

/**
 * Starts a theme thread: an agent designs the theme with the person in a conversation, replying with theme cards
 * that preview on the whole app. The current theme goes along as the starting point, and pictures as references.
 */
export function AskThemeThread({ seed, onClose }: { seed: RamuTheme; onClose: () => void }) {
  const ws = useWorkspace()
  const [wish, setWish] = useState('')
  const [references, setReferences] = useState<{ id: string; name: string }[]>([])
  const [busy, setBusy] = useState(false)
  const picker = useRef<HTMLInputElement>(null)

  const addReferences = async (files: File[]) => {
    setBusy(true)
    try {
      const added = await Promise.all(
        files.slice(0, MAX_REFERENCES - references.length).map(async (file) => {
          const encoded = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve(String(reader.result).split(',')[1]!)
            reader.onerror = () => reject(new Error(file.name))
            reader.readAsDataURL(file)
          })
          const attachment = await invoke('attachments.add', file.name, encoded)
          return { id: attachment.id, name: file.name }
        }),
      )
      setReferences((current) => [...current, ...added].slice(0, MAX_REFERENCES))
    } catch (error) {
      notifyError(errorText(error), t('Reference image'))
    } finally {
      setBusy(false)
    }
  }
  const start = async () => {
    setBusy(true)
    try {
      const started = await invoke(
        'theme.startThread',
        wish.trim(),
        seed,
        references.map((reference) => reference.id),
      )
      await ws.refresh()
      ws.openTask(started.taskId)
      onClose()
      window.dispatchEvent(new CustomEvent('ramu:settings-close'))
    } catch (error) {
      notifyError(errorText(error), t('Create with AI'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[min(520px,calc(100vw-40px))] sm:max-w-none flex flex-col gap-3">
        <DialogTitle>{t('Create a theme with AI')}</DialogTitle>
        <p className="m-0 text-caption text-muted-foreground">
          {t(
            'A thread opens where an agent designs it with you: colors, wallpapers, fonts and icons. Each draft previews on the whole app; reply to change it and keep the one you like.',
          )}
        </p>
        <Textarea
          aria-label={t('Describe the theme')}
          placeholder={t('e.g. cozy pastel with rounded icons, or a sharp neon terminal look')}
          value={wish}
          maxLength={2000}
          autoFocus
          onChange={(event) => setWish(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && wish.trim() && !busy) void start()
          }}
          className="min-h-24"
        />
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={picker}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            multiple
            hidden
            onChange={(event) => {
              const files = [...(event.target.files ?? [])]
              event.target.value = ''
              if (files.length) void addReferences(files)
            }}
          />
          <Button
            variant="ghost"
            size="sm"
            disabled={busy || references.length >= MAX_REFERENCES}
            onClick={() => picker.current?.click()}
          >
            {t('Add reference image')}
          </Button>
          {references.map((reference) => (
            <span key={reference.id} className="inline-flex items-center gap-1 text-caption text-muted-foreground">
              <span className="max-w-[160px] truncate">{reference.name}</span>
              <LocalInlineAction
                tone="muted"
                aria-label={`${t('Remove reference image')} ${reference.name}`}
                onClick={() => setReferences((current) => current.filter((entry) => entry.id !== reference.id))}
              >
                {t('Remove')}
              </LocalInlineAction>
            </span>
          ))}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button disabled={!wish.trim() || busy} onClick={() => void start()}>
            {busy ? t('Starting…') : t('Start thread')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
