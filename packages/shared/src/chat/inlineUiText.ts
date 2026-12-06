import { clipText } from '../text'
import type { InlineSurface, InlineUiActionEvent, InlineUiComponent } from './inlineUi'
import {
  asBoolean,
  asText,
  asTextList,
  checkComponent,
  childrenOf,
  evaluate,
  imageUrl,
  pressButton,
  textStyle,
  toneOf,
  type InlineUiPressable,
  type InlineUiScope,
} from './inlineUiRuntime'

/** A chat app shows one row of buttons; Discord's row holds five, so every channel gets at most five. */
export const CHANNEL_CARD_CHOICES = 5
const CHOICE_LABEL = 40

const NOTICE_MARK = { neutral: 'ℹ️', info: 'ℹ️', success: '✅', warning: '⚠️', danger: '⛔' } as const

/** A card as a chat message: its text, the actions its buttons and rows offer, and the links its buttons open. */
export interface InlineUiChannelCard {
  text: string
  choices: { label: string; action: InlineUiActionEvent }[]
  /** Pressable parts beyond what one message's buttons hold, which the person finds in Ramu. */
  more: number
}

const plain = (text: string) => text.replace(/\*\*|__|`/g, '').trim()

/**
 * Writes an inline card out for a chat app, which has no fields or layout: text for what it shows and one choice per
 * action it offers, resolved now against the card's own values. Fields show their current value; changing them is done
 * by replying in words or in Ramu. Parts whose checks fail offer nothing, as their buttons would be off in the app.
 */
export function inlineUiChannelCard(
  surface: InlineSurface,
  locale: string,
  say: (text: string, values?: Record<string, string | number>) => string,
  now = new Date(),
): InlineUiChannelCard {
  const byId = new Map(surface.components.map((c) => [c.id, c]))
  const lines: string[] = []
  const choices: InlineUiChannelCard['choices'] = []
  let more = 0
  const offer = (component: InlineUiPressable, label: string, scope: InlineUiScope) => {
    if (!component.action || !checkComponent(component, scope).valid) return
    const outcome = pressButton(surface, component, scope, now)
    if (outcome.kind === 'open') lines.push(`${plain(label)}: ${outcome.url}`)
    if (outcome.kind !== 'event') return
    if (choices.length >= CHANNEL_CARD_CHOICES) {
      more += 1
      return
    }
    choices.push({ label: clipText(plain(label) || component.id, CHOICE_LABEL), action: outcome.action })
  }
  const visit = (id: string, scope: InlineUiScope, depth: number, indent: string) => {
    const component: InlineUiComponent | undefined = byId.get(id)
    if (!component || depth > 20) return
    const text = (value: unknown) => plain(asText(evaluate(value, scope)))
    const children = (list: string[] | { componentId: string; path: string }, nested = indent) => {
      for (const child of childrenOf(list, scope))
        visit(child.id, { ...scope, base: child.base, index: child.index }, depth + 1, nested)
    }
    switch (component.component) {
      case 'Text': {
        const value = text(component.text)
        if (!value) return
        // Chat apps get plain text, so a title stands as its own paragraph instead of in bold.
        if (textStyle(component.variant) === 'title' && lines.length) lines.push('')
        lines.push(`${indent}${value}`)
        return
      }
      case 'Badge':
        lines.push(`${indent}[${text(component.text)}]`)
        return
      case 'Notice': {
        const mark = NOTICE_MARK[toneOf(component.tone, scope)]
        const title = component.title === undefined ? '' : text(component.title)
        lines.push(`${indent}${mark} ${[title, text(component.text)].filter(Boolean).join(': ')}`)
        return
      }
      case 'Detail':
        lines.push(`${indent}${text(component.label)}: ${text(component.value)}`)
        return
      case 'Item': {
        const title = text(component.title)
        const subtitle = component.subtitle === undefined ? '' : text(component.subtitle)
        const meta = component.meta === undefined ? '' : text(component.meta)
        const badge = component.badge === undefined ? '' : text(component.badge)
        const selected = component.selected !== undefined && asBoolean(evaluate(component.selected, scope))
        lines.push(
          `${indent}${selected ? '✓' : '•'} ${title}${meta ? ` · ${meta}` : ''}${badge ? ` [${badge}]` : ''}${subtitle ? `\n${indent}  ${subtitle}` : ''}`,
        )
        offer(component, title, scope)
        return
      }
      case 'Image': {
        const url = imageUrl(evaluate(component.url, scope))
        const description = component.description === undefined ? '' : text(component.description)
        if (url && description) lines.push(`${indent}${description}: ${url}`)
        return
      }
      case 'Row':
      case 'Column':
      case 'List':
        children(component.children)
        return
      case 'Card':
        visit(component.child, scope, depth + 1, indent)
        return
      case 'Tabs':
        for (const tab of component.tabs) {
          lines.push('', text(tab.title))
          visit(tab.child, scope, depth + 1, indent)
        }
        return
      case 'Divider':
        lines.push('')
        return
      case 'Button': {
        const child = byId.get(component.child)
        const named = component['@accessibility']?.label
        offer(component, child?.component === 'Text' ? text(child.text) : named === undefined ? '' : text(named), scope)
        return
      }
      case 'TextField':
        lines.push(
          `${indent}${text(component.label)}: ${component.variant === 'obscured' ? '••••' : text(component.value)}`,
        )
        return
      case 'CheckBox':
        lines.push(`${indent}${asBoolean(evaluate(component.value, scope)) ? '☑' : '☐'} ${text(component.label)}`)
        return
      case 'ChoicePicker': {
        const selected = asTextList(evaluate(component.value, scope))
        const picked = component.options.filter((option) => selected.includes(option.value)).map((o) => text(o.label))
        const label = component.label === undefined ? '' : text(component.label)
        lines.push(`${indent}${label ? `${label}: ` : ''}${picked.join(', ') || '–'}`)
        return
      }
      case 'Slider':
        lines.push(
          `${indent}${component.label === undefined ? '' : `${text(component.label)}: `}${text(component.value)}`,
        )
        return
      case 'DateTimeInput':
        lines.push(
          `${indent}${component.label === undefined ? '' : `${text(component.label)}: `}${text(component.value) || '–'}`,
        )
        return
      case 'Icon':
        return
    }
  }
  visit('root', { model: surface.dataModel, base: [], locale }, 0, '')
  const body = lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  const tail = more ? say('{0} more in Ramu.', { 0: more }) : ''
  return { text: [body, tail].filter(Boolean).join('\n\n'), choices, more }
}
