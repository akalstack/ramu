import type { ReactNode } from 'react'
import { FINISH_LINES, FINISH_LINE_LABEL, type FinishLine } from '@ramu/shared/ship'
import { Dropdown } from '../Menu'
import { t, useLanguage } from '../i18n'

/**
 * A labelled choice in a delivery setting: the label above its dropdown, so a long label never squeezes into lines
 * beside it, and the description of the value picked under it.
 */
export function ChoiceField({
  label,
  value,
  options,
  disabled,
  onChange,
  children,
}: {
  label: string
  value: string
  options: { value: string; label: string; disabled?: boolean; tag?: string }[]
  disabled?: boolean
  onChange: (value: string) => void
  /** The lines under the dropdown, describing the value picked. */
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-caption font-medium text-muted-foreground">{label}</span>
      <Dropdown
        label={label}
        className="w-full"
        disabled={disabled}
        value={value}
        onChange={onChange}
        options={options}
      />
      <div aria-live="polite" className="flex flex-col gap-1 text-caption text-muted-foreground">
        {children}
      </div>
    </div>
  )
}

/**
 * Where a project's shipping stops, the same in its Delivery settings and when it is added: every finish line once,
 * the one Ramu suggests marked inline, and under it what Ramu does and what is left for the person with the line picked.
 */
export function FinishLineField({
  value,
  marked,
  markLabel,
  allowed,
  description,
  disabled,
  onChange,
}: {
  value: FinishLine
  /** The finish line Ramu suggests or recommends, tagged inline with `markLabel`. */
  marked: FinishLine
  markLabel: string
  /** The finish lines the repository allows; the others are shown but not offered. */
  allowed: readonly FinishLine[]
  /** What the picked finish line does, from `shipExplanation` or `finishLineHelp`. */
  description: readonly string[]
  disabled?: boolean
  onChange: (line: FinishLine) => void
}) {
  useLanguage()
  return (
    <ChoiceField
      label={t('Finish line')}
      value={value}
      disabled={disabled}
      onChange={(line) => onChange(line as FinishLine)}
      options={FINISH_LINES.map((line) => ({
        value: line,
        label: t(FINISH_LINE_LABEL[line]),
        disabled: !allowed.includes(line),
        ...(line === marked ? { tag: markLabel } : {}),
      }))}
    >
      {description.map((line) => (
        <p key={line} className="m-0">
          {line}
        </p>
      ))}
    </ChoiceField>
  )
}
