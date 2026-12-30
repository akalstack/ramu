import type { Components, ExtraProps } from 'react-markdown'
import { cn } from 'cn'
import { Checkbox } from '@/components/desktop-checkbox'
import { Separator } from '@/components/ui/separator'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { chatCodeComponents } from './ChatCodeBlock'
import { useRef, useState, type ReactNode } from 'react'
import { Check, Copy } from '@/icons'
import { Button } from '@/components/desktop-button'
import { copyText } from '../ipc'
import { errorText } from '../lib/errors'
import { notifyError } from './Notifications'
import { t } from '../i18n'
import { tableClipboard } from './tableClipboard'

/** A table with its own Copy, which pastes as cells into a spreadsheet and as a table into a document. */
function CopyableTable({ children }: { children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null)
  const [done, setDone] = useState(false)
  const copy = () => {
    const table = frame.current?.querySelector('table')
    if (!table) return
    const { text, html } = tableClipboard(table)
    void copyText(text, html).then(
      () => {
        setDone(true)
        window.setTimeout(() => setDone(false), 1200)
      },
      (error) => notifyError(errorText(error), t('Copy table')),
    )
  }
  return (
    <div ref={frame} className="group/table relative my-3.5 w-fit max-w-full">
      <div className="overflow-hidden rounded-lg border border-line bg-card/50 [&>[data-slot=table-container]]:scroll-fade-x">
        {/* The first row's last cell keeps room for Copy, which sits over its top-right corner. */}
        <Table className="w-auto border-collapse border-spacing-0 text-control [&_thead_th:last-child]:pr-10 [&_tbody:first-child>tr:first-child>td:last-child]:pr-10">
          {children}
        </Table>
      </div>
      <Button
        variant="secondary"
        size="icon-xs"
        // On an opaque base: the columns of a wide table scroll beneath it.
        className="absolute top-1.5 right-1.5 bg-raised bg-[linear-gradient(var(--fill),var(--fill))] opacity-0 hover:bg-raised hover:bg-[linear-gradient(var(--fill-hover),var(--fill-hover))] group-hover/table:opacity-100 focus-visible:opacity-100"
        aria-label={t('Copy table')}
        onClick={copy}
      >
        {done ? <Check size={13} /> : <Copy size={13} />}
      </Button>
    </div>
  )
}

/** How much room a cell's text asks for (`prose.css`): a sentence wraps at a readable width, a hash may break. */
type CellText = NonNullable<ExtraProps['node']>
const wordsOf = (node: CellText): string =>
  node.children
    .map((child) =>
      child.type === 'text'
        ? child.value
        : child.type === 'element'
          ? child.tagName === 'br'
            ? '\n'
            : wordsOf(child)
          : '',
    )
    .join('')
/** Nothing to read or see in it: no words, and no picture either. */
const isBlank = (node: CellText): boolean =>
  node.children.every((child) =>
    child.type === 'text'
      ? !child.value.trim()
      : child.type !== 'element' || (!['img', 'input'].includes(child.tagName) && isBlank(child)),
  )
function cellHolds(node: CellText | undefined): 'long-word' | 'sentence' | undefined {
  const text = node ? wordsOf(node) : ''
  if (text.split(/\s+/).some((word) => word.length > 32)) return 'long-word'
  return text.split('\n').some((line) => line.length > 24) ? 'sentence' : undefined
}

/**
 * Markdown elements drawn with shadcn parts, shared by every surface that renders Markdown: tables, rules, task-list
 * boxes and the code frame. Text, lists, quotes and headings take their look from the reading frame (`prose.css`).
 */
export const chatMarkdownComponents: Components = {
  ...chatCodeComponents,
  table: ({ children }) => <CopyableTable>{children}</CopyableTable>,
  // Markdown has no table without a header, so one written for its rows alone leaves every heading empty.
  thead: ({ children, node }) =>
    node && isBlank(node) ? null : <TableHeader className="bg-fill">{children}</TableHeader>,
  tbody: ({ children }) => <TableBody>{children}</TableBody>,
  tr: ({ children }) => <TableRow className="border-line">{children}</TableRow>,
  th: ({ children, style, node }) => (
    <TableHead
      className="h-9 px-3 text-control font-semibold whitespace-normal"
      data-holds={cellHolds(node)}
      style={style}
    >
      {children}
    </TableHead>
  ),
  td: ({ children, style, node }) => (
    <TableCell className="px-3 py-2 align-top whitespace-normal" data-holds={cellHolds(node)} style={style}>
      {children}
    </TableCell>
  ),
  hr: () => <Separator className="my-5 h-px" />,
  input: ({ type, checked, className }) =>
    type === 'checkbox' ? (
      <Checkbox
        checked={!!checked}
        disabled
        className={cn(
          'size-3.5 shrink-0 data-checked:border-muted-foreground! data-checked:bg-muted-foreground! data-checked:text-surface! dark:data-checked:bg-muted-foreground!',
          className,
        )}
      />
    ) : (
      <input type={type} checked={checked} disabled className={className} />
    ),
}
