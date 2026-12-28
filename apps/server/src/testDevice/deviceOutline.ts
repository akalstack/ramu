import { refNumber, type OutlineNode } from '@ramu/shared/screenOutline'
import { markLong, PRESSED, SHORT_WORDS } from '../computer/appTree'
import type { DeviceElement } from './agentDevice'

/** The same words for the same thing on iOS and Android, whatever each system or an older agent-device calls it. */
const KINDS: Record<string, string> = {
  imagebutton: 'button',
  materialbutton: 'button',
  statictext: 'text',
  textview: 'text',
  edittext: 'text field',
  textfield: 'text field',
  textarea: 'text field',
  securetextfield: 'password field',
  search: 'search field',
  searchfield: 'search field',
  searchview: 'search field',
  toggle: 'switch',
  togglebutton: 'switch',
  radiobutton: 'radio button',
  radio: 'radio button',
  imageview: 'image',
  seekbar: 'slider',
  tabitem: 'tab',
  tabbar: 'tab bar',
  bottomnavigationview: 'tab bar',
  navigationbar: 'navigation bar',
  recyclerview: 'list',
  listview: 'list',
  collectionview: 'list',
  collection: 'list',
  scrollarea: 'scroll area',
  scrollview: 'scroll area',
  horizontalscrollview: 'scroll area',
  webview: 'web page',
  menuitem: 'menu item',
}
const BOXES = new Set(['other', 'element', 'view', 'viewgroup', 'group', 'composeview', 'window', 'application'])
const FIELDS = new Set(['text field', 'search field', 'password field'])

function roleOf(element: DeviceElement): string {
  const plain = element.kind.replace(/^.*\./, '').replace(/^XCUIElementType/, '')
  const kind = plain.toLowerCase().replace(/[^a-z]/g, '')
  const role = KINDS[kind] ?? plain.replace(/[-_]/g, ' ').toLowerCase()
  if (element.password) return 'password field'
  if (element.heading && role === 'text') return 'heading'
  // iOS calls a field of several lines what Android calls plain words.
  if (role === 'text' && element.editable) return 'text field'
  if (BOXES.has(kind) || kind.endsWith('layout')) return element.roleDescription?.toLowerCase() || 'group'
  return role
}

/**
 * What is on a device's screen, the same for iOS and Android: each control with its state, under what it is in. The
 * keyboard's keys and the system's own bars are left out, since typing, Back and Home have tools of their own.
 */
export function deviceOutline(elements: DeviceElement[], scale: number): OutlineNode[] {
  const nodes: OutlineNode[] = []
  const around: { deep: number; node?: OutlineNode; skip?: true }[] = []
  let keyboard = false
  for (const element of elements) {
    const deep = element.depth
    while (around.length && around.at(-1)!.deep >= deep) around.pop()
    if (around.at(-1)?.skip) {
      around.push({ deep, skip: true })
      continue
    }
    const role = roleOf(element)
    if (role === 'keyboard' || element.keyboard || element.systemBar) {
      if (!element.systemBar && !keyboard) nodes.push({ depth: 0, role: 'keyboard' })
      keyboard ||= !element.systemBar
      around.push({ deep, skip: true })
      continue
    }
    const parent = around.findLast((entry) => entry.node)?.node
    const secret = role === 'password field'
    // Android names a field by the words in it: what the app calls it is told apart, and in a password field the label
    // may be the password itself.
    const same = element.label === element.value
    const called = element.description ?? element.placeholder
    const typed =
      FIELDS.has(role) && !element.hintShowing && (secret ? same || /edittext/i.test(element.kind) : same && !!called)
    const label = typed ? null : element.label
    const name = label ?? called ?? ''
    let value = secret ? null : element.value
    const states: string[] = []
    const switched = role === 'switch' || role === 'check box' || role === 'checkbox' || role === 'radio button'
    if (element.checked !== undefined) states.push(element.checked ? 'on' : 'off')
    else if (switched && /^[01]$/.test(value ?? '')) states.push(value === '1' ? 'on' : 'off')
    if (switched) value = null
    if (element.selected) states.push('selected')
    if (element.enabled === false) states.push('disabled')
    if (element.focused) states.push('focused')
    if (element.covered) states.push('covered')
    if (element.above) states.push('more above')
    if (element.below) states.push('more below')
    const shown = value && value !== name ? value : ''
    const box = role === 'group'
    const words = name || (box || role === 'text' ? '' : (element.identifier ?? ''))
    if (!words && !shown && (box ? !element.touched && !element.above && !element.below : role === 'text')) {
      around.push({ deep })
      continue
    }
    if (role === 'text' && words === parent?.name) continue
    const ref = refNumber(element.ref)
    const plain = role === 'text' && (words.length > SHORT_WORDS || (!!parent && PRESSED.has(parent.role)))
    const { x, y, width, height } = element.rect
    const node: OutlineNode = {
      depth: around.filter((entry) => entry.node).length,
      role,
      key: [role, words, element.identifier ?? ''].join('\u0000'),
      ...(plain || !Number.isFinite(ref) ? {} : { ref }),
      ...(words ? { name: words } : {}),
      ...(shown || (FIELDS.has(role) && value && value !== name) ? { value: shown || value! } : {}),
      ...(states.length ? { states } : {}),
      at: { x: Math.round((x + width / 2) * scale), y: Math.round((y + height / 2) * scale) },
    }
    nodes.push(node)
    around.push({ deep, node })
  }
  markLong(nodes)
  return nodes
}

/** Fewer named controls than this and the screen is a game, a drawing or a page that says nothing about itself. */
const FEW = 3
export const tellsLittle = (nodes: OutlineNode[]) =>
  nodes.filter((node) => node.ref !== undefined && node.name).length < FEW
