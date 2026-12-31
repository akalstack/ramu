import { SCROLL_IN_MARGIN } from '@/components/scroll-in-margin'
import { chatMarkdownComponents } from './ChatMarkdown'
import { MarkdownText } from './MarkdownText'
import { agentUrlTransform } from './agentUrlTransform'
import { ChatLink } from './ChatReferences'
import { remarkChatReferences } from '@ramu/shared/chat/chatReferences'
import { localFileLink } from '@ramu/shared/workspace/fileLinks'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { FileText, Image as ImageIcon, SquareTerminal } from '@/icons'
import type { AgentContent } from '@ramu/shared/types'
import { isToolPicture } from '@ramu/shared/chat/toolPictures'
import { agentContent, inlineMedia, resourceDownload } from '@ramu/shared/chat/agentContent'
import { ChatImage, ChatMarkdownImage, useChatImage } from './ChatImage'
import { FullText } from './FullText'
import { ToolPrinted } from './ToolText'
import type { monaco } from '../editor/monaco'
import { useMonaco } from '../editor/loadMonaco'
import { wheelLatch } from './wheelLatch'
import { t, useLanguage } from '../i18n'
import { editorThemeName } from '../editor/editorTheme'
import { useAppSettings } from '../settings/AppSettings'
import { codeFontFamily, useEffectiveTheme } from '../theme/themes'
import { PROSE } from '@ramu/shared/prose'

function ContentLink({ uri, label, taskId }: { uri: string; label: string; taskId?: string }) {
  if (/^https?:\/\//i.test(uri))
    return (
      <a className="text-brand break-all" href={uri} target="_blank" rel="noreferrer">
        {label}
      </a>
    )
  if (!taskId || !localFileLink(uri)) return <span className="break-all">{label}</span>
  return (
    <ChatLink href={uri} taskId={taskId}>
      {label}
    </ChatLink>
  )
}

function AgentImage({ content, taskId }: { content: Extract<AgentContent, { type: 'image' }>; taskId?: string }) {
  const inline = useMemo(() => {
    const normalized = agentContent(content)[0]
    return normalized?.type === 'image' ? inlineMedia(normalized.mimeType, normalized.data, 'image') : undefined
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on [content.mimeType, content.data, content.uri] by design; the values it reads beyond these are current as of that run
  }, [content.mimeType, content.data, content.uri])
  const src = useChatImage(inline ?? content.uri, taskId)
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [src])
  return (
    <figure className="agent-image m-0 space-y-2">
      {src && !failed ? (
        <ChatImage src={src} alt={content.alt ?? t('Agent image')} onError={() => setFailed(true)} />
      ) : (
        <div className="flex items-center gap-2 p-3 bg-fill rounded-(--radius-s) text-muted-foreground">
          <ImageIcon size={16} />
          <span>{t('Image preview unavailable')}</span>
        </div>
      )}
      {content.uri && !isToolPicture(content.uri) && (
        <figcaption className="text-caption text-muted-foreground">
          <ContentLink uri={content.uri} label={content.alt ?? content.uri} taskId={taskId} />
        </figcaption>
      )}
    </figure>
  )
}

const diffHeight = (lines: number, lineHeight: number) => Math.min(320, Math.max(100, (lines + 2) * lineHeight))

/**
 * A diff or file preview in the transcript reads as the command output beside it: the theme's code font, a caption step
 * below the text size setting (as `text-caption` is), and a code block's line height.
 */
function useTranscriptCode() {
  const { preferences } = useAppSettings()
  const fontFamily = codeFontFamily(useEffectiveTheme())
  const fontSize = preferences.fontSize - 2
  return { fontFamily, fontSize, lineHeight: Math.round(fontSize * PROSE.reply.codeLeading) }
}

function attachMonacoWheelLatch(node: HTMLElement, view: monaco.editor.ICodeEditor) {
  const latch = wheelLatch()
  const canScroll = (deltaY: number) => {
    const top = view.getScrollTop()
    const end = view.getScrollHeight() - view.getLayoutInfo().height
    return deltaY < 0 ? top > 0 : deltaY > 0 ? top < end - 1 : false
  }
  // A gesture that started where the editor could not scroll goes to the conversation: Monaco never sees it, so the
  // browser scrolls the page as usual.
  const wheel = (event: WheelEvent) => {
    if (!latch(event, canScroll)) event.stopPropagation()
  }
  node.addEventListener('wheel', wheel, { capture: true, passive: true })
  return () => node.removeEventListener('wheel', wheel, { capture: true })
}

function AgentDiff({ content, taskId }: { content: Extract<AgentContent, { type: 'diff' }>; taskId?: string }) {
  const host = useRef<HTMLDivElement>(null)
  const { fontFamily, fontSize, lineHeight } = useTranscriptCode()
  const monaco = useMonaco()
  useEffect(() => {
    if (!monaco) return
    const original = monaco.editor.createModel(
      content.oldText ?? '',
      undefined,
      monaco.Uri.from({ scheme: 'inmemory', path: `/${crypto.randomUUID()}/${content.path}` }),
    )
    const modified = monaco.editor.createModel(content.newText, original.getLanguageId())
    const editor = monaco.editor.createDiffEditor(host.current!, {
      theme: editorThemeName(),
      readOnly: true,
      automaticLayout: true,
      renderSideBySide: false,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      fontFamily,
      fontSize,
      lineHeight,
      lineNumbersMinChars: 3,
      // Monaco would hand the wheel on the moment it reaches an end, mid-gesture; the latch below decides instead.
      scrollbar: { alwaysConsumeMouseWheel: true },
    })
    editor.setModel({ original, modified })
    const detach = attachMonacoWheelLatch(host.current!, editor.getModifiedEditor())
    return () => {
      detach()
      editor.dispose()
      original.dispose()
      modified.dispose()
    }
  }, [monaco, content.path, content.oldText, content.newText, fontFamily, fontSize, lineHeight])
  const lines = Math.max(content.newText.split('\n').length, (content.oldText ?? '').split('\n').length)
  return (
    <div className="agent-content-diff space-y-2">
      <ContentLink uri={content.path} label={content.path} taskId={taskId} />
      <div
        ref={host}
        style={{ height: diffHeight(lines, lineHeight) }}
        className="overflow-hidden rounded-(--radius-s)"
      />
    </div>
  )
}

/** Syntax-colored read-only file snippet matching AgentDiff's layout and wheel behavior. */
export function AgentRead({
  path,
  text,
  startLine = 1,
  range,
  taskId,
}: {
  path: string
  text: string
  startLine?: number
  range?: string
  taskId?: string
}) {
  const host = useRef<HTMLDivElement>(null)
  const { fontFamily, fontSize, lineHeight } = useTranscriptCode()
  const monaco = useMonaco()
  useEffect(() => {
    if (!monaco) return
    const model = monaco.editor.createModel(
      text,
      undefined,
      monaco.Uri.from({ scheme: 'inmemory', path: `/${crypto.randomUUID()}/${path}` }),
    )
    const editor = monaco.editor.create(host.current!, {
      model,
      theme: editorThemeName(),
      readOnly: true,
      automaticLayout: true,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      fontFamily,
      fontSize,
      lineHeight,
      lineNumbersMinChars: Math.max(3, String(startLine + text.split('\n').length).length),
      lineNumbers: (n) => String(startLine + n - 1),
      scrollbar: { alwaysConsumeMouseWheel: true },
    })
    const detach = attachMonacoWheelLatch(host.current!, editor)
    return () => {
      detach()
      editor.dispose()
      model.dispose()
    }
  }, [monaco, path, text, startLine, fontFamily, fontSize, lineHeight])
  const lines = text.split('\n').length
  return (
    <div className="agent-content-diff space-y-2">
      <div className="flex min-w-0 items-baseline justify-between gap-2 text-control text-muted-foreground">
        <ContentLink uri={path} label={path} taskId={taskId} />
        {range && <span className="flex-none text-caption text-muted-foreground tabular-nums">{range}</span>}
      </div>
      <div
        ref={host}
        style={{ height: diffHeight(lines, lineHeight) }}
        className="overflow-hidden rounded-(--radius-s)"
      />
    </div>
  )
}

export function AgentContentView({
  content,
  taskId,
  plainText = false,
  failed = false,
}: {
  content: AgentContent[]
  taskId?: string
  plainText?: boolean
  /** The call that returned it failed, so plain text shows how it ended first, in the error colour. */
  failed?: boolean
}) {
  useLanguage()
  // Stable component identities: fresh ones on every render would remount each picture, closing its open viewer.
  const components = useMemo<Components>(
    () => ({
      ...chatMarkdownComponents,
      a: ({ href, children }) => (
        <ChatLink href={href} taskId={taskId}>
          {children}
        </ChatLink>
      ),
      img: ({ src, alt }) => (
        <ChatMarkdownImage src={typeof src === 'string' ? src : undefined} alt={alt} taskId={taskId} />
      ),
    }),
    [taskId],
  )
  const drawText = (text: string) =>
    plainText ? (
      <ToolPrinted text={text} failed={failed} className="agent-content-text" />
    ) : (
      // Tool output keeps its line breaks, which Markdown would otherwise join into one paragraph.
      <MarkdownText
        density="compact"
        className="agent-content-text text-muted-foreground [&_p]:whitespace-pre-wrap"
        remarkPlugins={[remarkGfm, remarkChatReferences]}
        urlTransform={agentUrlTransform}
        components={components}
      >
        {text}
      </MarkdownText>
    )
  return (
    <div className="agent-content flex flex-col gap-3 min-w-0 text-control text-muted-foreground">
      {content.map((item, index) => (
        <div key={index} className="min-w-0" data-content-type={item.type}>
          {item.type === 'text' ? (
            item.more ? (
              <FullText text={item.text} more={item.more}>
                {drawText}
              </FullText>
            ) : (
              drawText(item.text)
            )
          ) : item.type === 'image' ? (
            <AgentImage content={item} taskId={taskId} />
          ) : item.type === 'audio' ? (
            inlineMedia(item.mimeType, item.data, 'audio') ? (
              <audio
                controls
                preload="none"
                src={inlineMedia(item.mimeType, item.data, 'audio')}
                className="max-w-full h-10"
                aria-label={t('Agent audio')}
              />
            ) : (
              <span>{t('Audio preview unavailable')}</span>
            )
          ) : item.type === 'diff' ? (
            <AgentDiff content={item} taskId={taskId} />
          ) : item.type === 'terminal' ? (
            <div className="space-y-2">
              <span className="inline-flex items-center gap-2 text-muted-foreground">
                <SquareTerminal size={14} />
                {t('Terminal')} {item.terminalId}
              </span>
              <pre
                className={`m-0 max-h-64 overflow-y-auto whitespace-pre-wrap break-words [overflow-wrap:anywhere] font-mono text-caption ${SCROLL_IN_MARGIN}`}
              >
                {item.output ?? t('The provider sent a terminal reference with no output.')}
              </pre>
            </div>
          ) : item.type === 'resource' ? (
            <div className="agent-resource rounded-(--radius-s) bg-fill p-3 space-y-2">
              <span className="flex items-center gap-2">
                <FileText size={14} />
                <ContentLink uri={item.uri} label={item.name} taskId={taskId} />
              </span>
              {item.description && <p className="m-0 text-muted-foreground">{item.description}</p>}
              {item.text !== undefined && (
                <pre
                  className={`m-0 max-h-64 overflow-y-auto whitespace-pre-wrap break-words [overflow-wrap:anywhere] font-mono text-caption ${SCROLL_IN_MARGIN}`}
                >
                  {item.text}
                </pre>
              )}
              {resourceDownload(item.blob) && (
                <a
                  href={resourceDownload(item.blob)}
                  download={item.name.split('/').at(-1)}
                  className="inline-block text-brand text-caption"
                >
                  {t('Download resource')}
                </a>
              )}
              {item.blob && item.mimeType?.startsWith('image/') ? (
                <AgentImage
                  content={{ type: 'image', mimeType: item.mimeType, data: item.blob, alt: item.name }}
                  taskId={taskId}
                />
              ) : item.blob ? (
                <span className="text-muted-foreground text-caption">
                  {item.mimeType ?? t('Binary resource')} · {Math.ceil((item.blob.length * 3) / 4 / 1024)} KB
                </span>
              ) : null}
            </div>
          ) : (
            <div className="rounded-(--radius-s) bg-fill p-3 text-muted-foreground">
              {item.label}
              {item.detail && <span className="block text-caption">{item.detail}</span>}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
