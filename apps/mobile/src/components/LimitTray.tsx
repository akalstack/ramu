import { useEffect, useState } from 'react'
import { Clock3 } from 'lucide-react-native'
import { autoResumeOverride } from '@ramu/shared/chat/limitPolicy'
import { space } from '../theme'
import { fill, useSay, useT } from '../i18n'
import { useStore } from '../runtime/store'
import { autoResumeMenu, limitTrayModel, limitWaitOf } from '../runtime/limitTray'
import { ComposerNotice } from './ComposerNotice'
import { Sheet, T } from './ui'
import { SheetGroup, SheetOption } from './SheetOptions'

const timeOf = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/** The thread's own Auto-resume choice as three rows: Use default (on/off), On, Off. Used by the tray and the agent settings sheet. */
export function AutoResumeRows({ chatId, onPicked }: { chatId: string; onPicked?: () => void }) {
  const store = useStore()
  const t = useT()
  const chat = store.chats.find((entry) => entry.id === chatId)
  if (!chat) return null
  const items = autoResumeMenu(chat.settings, store.appPreferences[chat.computerId]?.fallback)
  return (
    <SheetGroup title={t.autoResume} footer={t.autoResumeHint}>
      {items.map((item) => (
        <SheetOption
          key={item.choice}
          title={t.autoResumeText[item.label] ?? item.label}
          selected={item.selected}
          disabled={!store.isOnline(chat.computerId)}
          onPress={() => {
            if (!item.selected) store.setAutoResume(chat.id, autoResumeOverride(item.choice))
            onPicked?.()
          }}
        />
      ))}
    </SheetGroup>
  )
}

/**
 * One line above the composer while a thread is held at a usage limit: the cause, when a message sent now goes out, and
 * a Try again / Try anyway / Resume button. Tapping it explains the wait and holds this thread's Auto-resume choice.
 * The thread is never failed.
 */
export function LimitTray({ chatId }: { chatId: string }) {
  const store = useStore()
  const say = useSay()
  const t = useT()
  const [open, setOpen] = useState(false)
  const [trying, setTrying] = useState(false)
  const [still, setStill] = useState(false)
  const chat = store.chats.find((entry) => entry.id === chatId)
  const wait = chat ? limitWaitOf(chat.items, chat.doneAt) : null
  // A new wait (a new reset time) starts clean; "Still limited" belongs to the try that just failed.
  useEffect(() => setStill(false), [wait?.retryAt])
  if (!chat || !wait) return null
  const model = limitTrayModel(wait, chat.settings, store.appPreferences[chat.computerId]?.fallback, {
    stillLimited: still,
  })
  const time = model.resetAt !== undefined ? timeOf(model.resetAt) : ''
  const detail = fill(t[model.detail], time)
  const button = model.action === 'resume' ? t.resume : model.action === 'try-again' ? t.tryAgain : t.tryAnyway
  const tryNow = () => {
    if (trying || !store.isOnline(chat.computerId)) return
    setTrying(true)
    void store.retryLimitNow(chat.id).then((result) => {
      setTrying(false)
      // Only a try that was answered and did not get through is "Still limited"; a failure is reported by the store.
      if (result && !result.resumed) setStill(true)
    })
  }
  const offline = !store.isOnline(chat.computerId)
  const sends = model.autoResume.value && time ? say('queued until {0}', { 0: time }) : say('new messages are queued')
  return (
    <>
      <ComposerNotice
        icon={Clock3}
        title={t[model.title]}
        detail={sends}
        warn={model.title !== 'limitHasReset'}
        action={{ label: button, primary: model.primary, disabled: trying || offline, onPress: tryNow }}
        onOpen={() => setOpen(true)}
      />
      <Sheet open={open} onClose={() => setOpen(false)} title={t[model.title]}>
        <T tone="muted" style={{ paddingHorizontal: space.l, paddingTop: space.s }}>
          {`${detail.charAt(0).toUpperCase() + detail.slice(1)} · ${say('new messages are queued')}`}
        </T>
        {store.appPreferences[chat.computerId] ? (
          <AutoResumeRows chatId={chat.id} onPicked={() => setOpen(false)} />
        ) : null}
      </Sheet>
    </>
  )
}
