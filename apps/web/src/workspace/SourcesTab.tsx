import { useEffect, useMemo, useState } from 'react'
import { keyFields, type SourceCall, type SourceCallDetail, type SourceGroup } from '@ramu/shared/chat/threadSources'
import { Button } from '@/components/desktop-button'
import { OverlayScrollArea } from '@/components/overlay-scroll-area'
import { Check, ChevronRight, Copy, Plug, Plus, Sparkles } from '@/icons'
import { t, useLanguage } from '../i18n'
import { copyText } from '../ipc'
import { useHost, useHostId } from './HostProvider'
import { useSourceGroups } from './useSourceCalls'
import { setFoldChoice, useFoldChoices } from '../lib/folds'
import { GrowingRows } from '@/components/growing-rows'

/** The Sources tab: what the thread's agents called, by connector, each tool's calls opening to what they returned. */
export function SourcesTab({ taskId }: { taskId: string }) {
  useLanguage()
  const groups = useSourceGroups(taskId)
  const choice = useFoldChoices()
  const host = useHostId()
  return (
    <section aria-label={t('Sources')} className="flex flex-1 min-h-0 min-w-0 flex-col">
      <OverlayScrollArea className="min-h-0 flex-1" contentClassName="px-3 py-3">
        {!groups ? (
          <p className="m-0 text-caption text-muted-foreground">{t('Loading…')}</p>
        ) : groups.length === 0 ? (
          <div className="flex flex-col items-center gap-1 px-6 py-16 text-center">
            <Plug size={20} className="text-muted-foreground" aria-hidden="true" />
            <p className="m-0 mt-1 text-control">{t('No sources used yet')}</p>
            <p className="m-0 max-w-[300px] text-caption text-muted-foreground">
              {t('Connectors, MCP servers and skills this thread calls will be listed here.')}
            </p>
          </div>
        ) : (
          <div className="mx-auto flex max-w-[760px] flex-col gap-3">
            {groups.map((group) => (
              <Group
                key={group.key}
                taskId={taskId}
                group={group}
                open={choice(`source:${group.key}`) ?? true}
                onToggle={() => setFoldChoice(`source:${group.key}`, choice(`source:${group.key}`) === false)}
              />
            ))}
          </div>
        )}
        {groups && (
          <div className="mt-3 flex justify-center">
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
              onClick={() =>
                window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'connectors', host } }))
              }
            >
              <Plus data-icon="inline-start" />
              {t('Add a source')}
            </Button>
          </div>
        )}
      </OverlayScrollArea>
    </section>
  )
}

function Group({
  taskId,
  group,
  open,
  onToggle,
}: {
  taskId: string
  group: SourceGroup
  open: boolean
  onToggle: () => void
}) {
  useLanguage()
  return (
    <section className="rounded-(--radius-m) ring-1 ring-foreground/10">
      <h3 className="m-0 text-control font-medium">
        <Button
          variant="ghost"
          className="card-head h-auto w-full justify-start font-medium gap-2 [--card-corner:var(--radius-m)] px-3 py-2 text-left hover:bg-hover"
          aria-expanded={open}
          onClick={onToggle}
        >
          <ChevronRight
            size={14}
            className={`flex-none text-muted-foreground transition-transform ${open ? 'rotate-90' : ''}`}
            aria-hidden="true"
          />
          {group.kind === 'skill' ? (
            <Sparkles size={14} className="flex-none text-muted-foreground" aria-hidden="true" />
          ) : (
            <Plug size={14} className="flex-none text-muted-foreground" aria-hidden="true" />
          )}
          <span className="min-w-0 truncate">{group.kind === 'skill' ? t('Skills') : group.label}</span>
          <span className="ml-auto flex-none text-caption font-normal tabular-nums text-muted-foreground">
            {group.count}
          </span>
        </Button>
      </h3>
      {open && (
        <ul className="m-0 list-none border-t border-(--line) p-1">
          {group.tools.map((tool) => (
            <Tool key={tool.key} taskId={taskId} label={tool.label} calls={tool.calls} />
          ))}
        </ul>
      )}
    </section>
  )
}

/** One tool: a row with its name and how often it was called, opening to its calls. */
function Tool({ taskId, label, calls }: { taskId: string; label: string; calls: SourceCall[] }) {
  useLanguage()
  const [open, setOpen] = useState(false)
  return (
    <li>
      <Button
        variant="ghost"
        className="h-auto w-full justify-start font-normal gap-2 rounded-(--radius-s) px-2 py-1.5 text-left text-control hover:bg-hover"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <ChevronRight
          size={13}
          className={`flex-none text-muted-foreground transition-transform ${open ? 'rotate-90' : ''}`}
          aria-hidden="true"
        />
        <span className="min-w-0 truncate">{label}</span>
        <span
          className="ml-auto flex-none text-caption tabular-nums text-muted-foreground"
          aria-label={t('{0} calls', { '0': calls.length })}
        >
          ×{calls.length}
        </span>
      </Button>
      {open && (
        <ol className="m-0 flex list-none flex-col gap-1 py-1 pl-6 pr-1">
          <GrowingRows items={calls} itemKey={(call) => call.id}>
            {(call, index) => <CallResult taskId={taskId} call={call} number={index + 1} total={calls.length} />}
          </GrowingRows>
        </ol>
      )}
    </li>
  )
}

function CallResult({ call, number, total }: { taskId: string; call: SourceCall; number: number; total: number }) {
  useLanguage()
  const { invoke } = useHost()
  const [open, setOpen] = useState(total === 1)
  const [detail, setDetail] = useState<SourceCallDetail | null | undefined>(undefined)
  useEffect(() => {
    if (!open || detail !== undefined) return
    let disposed = false
    void invoke('agent.sourceDetail', call.sessionId, call.id).then(
      (value) => !disposed && setDetail(value),
      () => !disposed && setDetail(null),
    )
    return () => {
      disposed = true
    }
  }, [open, detail, invoke, call.sessionId, call.id])
  return (
    <li className="rounded-(--radius-s) bg-muted/40">
      <Button
        variant="ghost"
        className="card-head h-auto w-full justify-start font-normal gap-2 [--card-corner:var(--radius-s)] px-2 py-1 text-left text-caption hover:bg-hover"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <ChevronRight
          size={12}
          className={`flex-none text-muted-foreground transition-transform ${open ? 'rotate-90' : ''}`}
          aria-hidden="true"
        />
        <span className="min-w-0 truncate">{t('Call {0}', { '0': number })}</span>
        {detail?.isError && <span className="ml-auto flex-none text-bad">{t('Failed')}</span>}
      </Button>
      {open && (
        <div className="px-2 pb-2">
          {detail === undefined ? (
            <p className="m-0 text-caption text-muted-foreground">{t('Loading…')}</p>
          ) : detail === null || (!detail.result && !detail.input) ? (
            <p className="m-0 text-caption text-muted-foreground">{t('No result was kept for this call.')}</p>
          ) : (
            <Result detail={detail} />
          )}
        </div>
      )}
    </li>
  )
}

function parseJson(text: string): unknown {
  const trimmed = text.trim()
  if (!/^[[{]/.test(trimmed)) return undefined
  try {
    return JSON.parse(trimmed)
  } catch {
    return undefined
  }
}

/** A result: key fields and a tree for JSON, the text otherwise; Raw shows it as it came, and Copy takes that. */
function Result({ detail }: { detail: SourceCallDetail }) {
  useLanguage()
  const text = detail.result ?? detail.input ?? ''
  const json = useMemo(() => parseJson(text), [text])
  const fields = useMemo(() => (json === undefined ? [] : keyFields(json)), [json])
  const [raw, setRaw] = useState(json === undefined)
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1">
        {json !== undefined && (
          <div role="group" aria-label={t('Result view')} className="flex gap-0.5">
            <Button variant={raw ? 'ghost' : 'secondary'} size="sm" aria-pressed={!raw} onClick={() => setRaw(false)}>
              {t('Formatted')}
            </Button>
            <Button variant={raw ? 'secondary' : 'ghost'} size="sm" aria-pressed={raw} onClick={() => setRaw(true)}>
              {t('Raw')}
            </Button>
          </div>
        )}
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto gap-1.5"
          onClick={() => {
            void copyText(text).then(() => {
              setCopied(true)
              window.setTimeout(() => setCopied(false), 1500)
            })
          }}
        >
          {copied ? <Check data-icon="inline-start" /> : <Copy data-icon="inline-start" />}
          {copied ? t('Copied') : t('Copy')}
        </Button>
      </div>
      <div className="max-h-[320px] overflow-auto rounded-(--radius-s) bg-background p-2 text-caption">
        {!raw && json !== undefined ? (
          <>
            {fields.length > 0 && (
              <dl className="m-0 mb-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 border-b border-(--line) pb-2">
                {fields.map((field) => (
                  <div key={field.key} className="contents">
                    <dt className="text-muted-foreground">{field.key}</dt>
                    <dd className="m-0 min-w-0 break-words">{field.value}</dd>
                  </div>
                ))}
              </dl>
            )}
            <Tree value={json} depth={0} />
          </>
        ) : (
          <pre className="m-0 whitespace-pre-wrap break-words font-mono text-[12px]">{text}</pre>
        )}
      </div>
      {detail.truncated && (
        <p className="m-0 text-caption text-muted-foreground">{t('Only the start of this result is shown.')}</p>
      )}
    </div>
  )
}

function Tree({ value, name, depth }: { value: unknown; name?: string; depth: number }) {
  const [open, setOpen] = useState(depth < 1)
  const label = name !== undefined && <span className="text-muted-foreground">{name}: </span>
  if (value === null || typeof value !== 'object')
    return (
      <div className="break-words font-mono text-[12px]">
        {label}
        <span className={typeof value === 'string' ? '' : 'text-accent-foreground'}>
          {typeof value === 'string' ? value : String(value)}
        </span>
      </div>
    )
  const entries = Array.isArray(value) ? value.map((item, i) => [String(i), item] as const) : Object.entries(value)
  return (
    <div className="font-mono text-[12px]">
      <Button
        variant="ghost"
        className="flex items-center gap-1 text-left hover:text-foreground"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <ChevronRight
          size={11}
          className={`flex-none text-muted-foreground transition-transform ${open ? 'rotate-90' : ''}`}
          aria-hidden="true"
        />
        <span>
          {label}
          <span className="text-muted-foreground">
            {Array.isArray(value) ? `[${entries.length}]` : `{${entries.length}}`}
          </span>
        </span>
      </Button>
      {open && (
        <div className="ml-3 border-l border-(--line) pl-2">
          {entries.slice(0, 200).map(([key, item]) => (
            <Tree key={key} name={key} value={item} depth={depth + 1} />
          ))}
          {entries.length > 200 && <div className="text-muted-foreground">…{entries.length - 200}</div>}
        </div>
      )}
    </div>
  )
}
