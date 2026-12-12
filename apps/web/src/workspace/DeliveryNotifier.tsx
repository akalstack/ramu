import { useEffect, useRef } from 'react'
import type { Task } from '@ramu/shared/types'
import { t } from '../i18n'
import { openThread } from '../navigation/openThread'
import { useHostRuntime, useWorkspace } from './workspace'

/** The host settles the thread's state a moment after it leaves the line: landed, or why it came back. */
const SETTLE_MS = 2_500

/**
 * Tells the person when a delivery lands or fails while Ramu is not in front of them, with a system notification
 * that opens the thread. In front of them, the card says it.
 */
export function DeliveryNotifier() {
  const ws = useWorkspace()
  const latest = useRef(ws)
  latest.current = ws
  const delivering = useRef(new Set<string>())
  const { on } = useHostRuntime()
  // Deploy stages run after the thread left the line, so the host says when one goes live, fails or waits for a click.
  useEffect(
    () =>
      on('delivery:deploy', (notice) =>
        show(t(notice.title), notice.body, `deploy:${notice.taskId}`, () => openThread(latest.current, notice.taskId)),
      ),
    [on],
  )
  useEffect(() => {
    const now = new Set(ws.tasks.filter((task) => task.delivery).map((task) => task.id))
    for (const taskId of delivering.current) {
      if (now.has(taskId)) continue
      setTimeout(() => {
        const task = latest.current.tasks.find((entry) => entry.id === taskId)
        if (task && !task.delivery) notify(task, () => openThread(latest.current, taskId))
      }, SETTLE_MS)
    }
    delivering.current = now
  }, [ws.tasks])
  return null
}

function notify(task: Task, open: () => void) {
  if (typeof document === 'undefined' || document.hasFocus()) return
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
  const landed = task.lifecycle?.delivered?.via === 'merged' && task.lifecycle.delivered.commit
  const body = landed
    ? t('Landed on {0} as {1}', {
        0: task.lifecycle!.delivered!.branch ?? 'main',
        1: task.lifecycle!.delivered!.commit!.slice(0, 7),
      })
    : task.deliveryReturn?.reason === 'conflict'
      ? t('Delivery failed: conflicts with main')
      : task.deliveryReturn
        ? t('Delivery failed: checks failed')
        : t('Delivery stopped before it landed')
  show(task.title || t('Thread'), body, `delivery:${task.id}`, open)
}

function show(title: string, body: string, tag: string, open: () => void) {
  if (typeof document === 'undefined' || document.hasFocus()) return
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
  try {
    const notice = new Notification(title, { body, tag })
    notice.onclick = () => {
      window.focus()
      open()
      notice.close()
    }
  } catch {
    // A notification is never worth interrupting the app for.
  }
}
