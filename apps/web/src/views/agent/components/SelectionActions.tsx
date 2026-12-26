import { t as translate, useLanguage } from '../../../i18n'
import { Button } from '@/components/desktop-button'
import { MessageCircleDashed, MessagesSquarePlus, Plus, Quote } from '@/icons'
import { useEffect, useState } from 'react'
import { formatKeys } from '../../../commands'
import { createPortal } from 'react-dom'
import { SELECTION_ACTION_CLASS } from '../styles'
import { reportFeature } from '../../../telemetry'
import { clearView } from '../../../lib/clearView'
import { selectionPlace } from '../lib/selectionPlace'

/** Selected chat text gets a split button: Quote into the message box, or Ask aside without touching the chat. */
export function SelectionActions({
  scroller,
  onQuote,
  onQuoteNew,
  onAside,
  readOnly = false,
  chat = false,
}: {
  readOnly?: boolean
  /** In one of the person's chats: a quote goes to a new chat, and the aside sits beside the chat. */
  chat?: boolean
  scroller: React.RefObject<HTMLDivElement | null>
  onQuote: (text: string) => void
  onQuoteNew: (text: string) => void
  onAside: (text: string, from: 'assistant' | 'user') => void
}) {
  useLanguage()
  const [pick, setPick] = useState<{ text: string; from: 'assistant' | 'user'; top: number; left: number } | null>(null)
  useEffect(() => {
    let pressing = false
    const read = () => {
      const selection = document.getSelection(),
        el = scroller.current
      if (!selection || selection.isCollapsed || !selection.rangeCount || !el?.checkVisibility()) return setPick(null)
      const range = selection.getRangeAt(0)
      const start = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement
      const message = start?.closest('.msg')
      setPick(
        selectionPlace({
          text: selection.toString(),
          inChat: el.contains(range.commonAncestorContainer),
          message: message ? (message.matches('.user') ? 'user' : 'assistant') : null,
          rect: range.getBoundingClientRect(),
          frame: clearView(el),
        }),
      )
    }
    const change = () => {
      if (!pressing) read()
    }
    // Where the selection stood when a press began: a click elsewhere that leaves it as it was (a button, a menu, the
    // empty margin) closes the actions for good, and only a press that selects something new brings them back.
    let before = ''
    const spot = () => {
      const selection = document.getSelection()
      return selection && !selection.isCollapsed
        ? [selection.toString(), selection.anchorOffset, selection.focusOffset].join('\u0000')
        : ''
    }
    const down = (event: MouseEvent) => {
      // A press on the scroller's own box is its scrollbar: scrolling moves the actions instead of closing them.
      if (event.target === scroller.current) return
      if (!(event.target as Element).closest?.('.selection-actions')) {
        pressing = true
        before = spot()
        setPick(null)
      }
    }
    const up = () => {
      if (pressing) {
        pressing = false
        requestAnimationFrame(() => {
          if (spot() !== before) read()
        })
      }
    }
    // The selection is still there after a scroll, a resize or a streamed update moves it, so the actions follow it once
    // a frame rather than closing: closing left them gone while the text stayed selected, since no selection change
    // followed to bring them back.
    let frame = 0
    const follow = () => {
      if (pressing || frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        if (!pressing) read()
      })
    }
    // Heard from the document: the transcript draws a new scroller for each thread it shows.
    const scrolled = (event: Event) => {
      if (event.target === scroller.current) follow()
    }
    document.addEventListener('selectionchange', change)
    document.addEventListener('mousedown', down)
    document.addEventListener('mouseup', up)
    document.addEventListener('scroll', scrolled, true)
    window.addEventListener('resize', follow)
    return () => {
      document.removeEventListener('selectionchange', change)
      document.removeEventListener('mousedown', down)
      document.removeEventListener('mouseup', up)
      document.removeEventListener('scroll', scrolled, true)
      window.removeEventListener('resize', follow)
      cancelAnimationFrame(frame)
    }
  }, [scroller])
  const quote = () => {
    if (pick) {
      reportFeature('quote_reply')
      onQuote(pick.text)
      document.getSelection()?.removeAllRanges()
      setPick(null)
    }
  }
  const quoteNew = () => {
    if (pick) {
      onQuoteNew(pick.text)
      document.getSelection()?.removeAllRanges()
      setPick(null)
    }
  }
  const aside = () => {
    if (readOnly) return
    if (pick) {
      onAside(pick.text, pick.from)
      document.getSelection()?.removeAllRanges()
      setPick(null)
    }
  }
  useEffect(() => {
    if (!pick) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPick(null)
        return
      }
      if (!(event.metaKey || event.ctrlKey) || !event.shiftKey) return
      if (event.code === 'KeyQ') {
        event.preventDefault()
        event.stopPropagation()
        quote()
      }
      if (event.code === 'KeyA') {
        event.preventDefault()
        event.stopPropagation()
        aside()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [pick, readOnly] by design; the values it reads beyond these are current as of that run
  }, [pick, readOnly])
  if (!pick) return null
  // Pressing a half must not clear the selection it acts on.
  return createPortal(
    <div
      className="selection-actions fixed z-1150 [translate:-50%_0] inline-flex items-center h-[30px] p-[0_2px] [border:0] rounded-full [background:color-mix(in_srgb,_var(--raised-2)_92%,_transparent)] [-webkit-backdrop-filter:blur(16px)] [backdrop-filter:blur(16px)] [box-shadow:var(--shadow-float),_var(--float-highlight)] [animation:pop_0.1s_var(--ease)]"
      role="toolbar"
      aria-label={translate('Selected text')}
      style={{ top: pick.top, left: pick.left }}
      onMouseDown={(event) => event.preventDefault()}
    >
      <Button
        variant="secondary"
        type="button"
        className={SELECTION_ACTION_CLASS}
        title={translate('Quote in your message ({0})', { '0': formatKeys('mod+shift+q') })}
        onClick={quote}
      >
        <Quote size={13} />
        {translate('Quote')}
      </Button>
      <Button
        variant="secondary"
        type="button"
        className={SELECTION_ACTION_CLASS}
        title={
          chat ? translate('Start a new project with this quoted') : translate('Start a new thread with this quoted')
        }
        onClick={quoteNew}
      >
        {chat ? <Plus size={13} /> : <MessagesSquarePlus size={13} />}
        {chat ? translate('Quote in new project') : translate('Quote in new thread')}
      </Button>
      <span className="selection-divider w-px h-4 [background:var(--line-2)] flex-none" aria-hidden="true" />
      <Button
        variant="secondary"
        type="button"
        className={SELECTION_ACTION_CLASS}
        title={
          chat
            ? translate('Ask a side question without interrupting the conversation ({0})', {
                '0': formatKeys('mod+shift+a'),
              })
            : translate('Ask a side question without interrupting the thread ({0})', { '0': formatKeys('mod+shift+a') })
        }
        disabled={readOnly}
        onClick={aside}
      >
        <MessageCircleDashed size={13} />
        {translate('Ask aside')}
      </Button>
    </div>,
    document.body,
  )
}
