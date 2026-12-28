import { BaseWindow, ImageView, nativeImage, type BrowserWindow, type NativeImage, type Rectangle } from 'electron'
import { POINTER_DOT, POINTER_EDGE, POINTER_PRESS_MS, POINTER_RING, type AgentPointer } from '@ramu/shared/agentPointer'

/** Drawn at twice the size, so it is sharp on a Retina screen; other screens scale it down. */
const PIXELS = 2

/** A saved theme color, `#rgb` or `#rrggbb` with or without an alpha, as its channels. */
function rgb(color: string): [number, number, number] {
  const digits = color.slice(1)
  const long = digits.length === 3 ? [...digits].map((digit) => digit + digit).join('') : digits
  return [0, 2, 4].map((at) => parseInt(long.slice(at, at + 2), 16)) as [number, number, number]
}

/** The dot, with a ring around it while a click is marked, as premultiplied BGRA pixels. */
function drawPointer(pressed: boolean, color: string): NativeImage {
  const side = POINTER_RING * PIXELS
  const [red, green, blue] = rgb(color)
  const pixels = Buffer.alloc(side * side * 4)
  /** How much of a pixel at this distance a disc of this radius covers. */
  const cover = (distance: number, radius: number) => Math.min(1, Math.max(0, (radius - distance) * PIXELS + 0.5))
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const distance = Math.hypot(x + 0.5 - side / 2, y + 0.5 - side / 2) / PIXELS
      const outer = POINTER_RING / 2
      const ring = pressed ? cover(distance, outer) - cover(distance, outer - POINTER_EDGE) : 0
      const disc = cover(distance, POINTER_DOT / 2)
      const core = cover(distance, POINTER_DOT / 2 - POINTER_EDGE)
      const channel = (value: number) => Math.round(255 * (disc - core) + value * (core + ring))
      pixels.set([channel(blue), channel(green), channel(red), Math.round(255 * (disc + ring))], (y * side + x) * 4)
    }
  return nativeImage.createFromBitmap(pixels, { width: side, height: side, scaleFactor: PIXELS })
}

/** The pointer's own rectangle on the screen, centred where the agent acts in the page at `view` in the window. */
export function pointerRectangle(content: Rectangle, view: Rectangle, at: { x: number; y: number }): Rectangle {
  return {
    x: Math.round(content.x + view.x + at.x * view.width - POINTER_RING / 2),
    y: Math.round(content.y + view.y + at.y * view.height - POINTER_RING / 2),
    width: POINTER_RING,
    height: POINTER_RING,
  }
}

/**
 * The agent's pointer over a native page. The page is drawn above the app's own interface, so nothing there can cover
 * it; this is a small window of its own over it, which passes every click through, never takes focus and holds no web
 * page. The website cannot see it and no picture of the page contains it.
 *
 * Showing a window brings its parent in front of other apps, so it opens only while Ramu's window has the focus. From
 * then on it is moved or made invisible, which reorders nothing, until the pane goes.
 */
export class AgentPointerWindow {
  private overlay: { window: BaseWindow; image: ImageView } | null = null
  private following: BrowserWindow | null = null
  private pointer: AgentPointer | null = null
  private view: Rectangle = { x: 0, y: 0, width: 0, height: 0 }
  private pressed: ReturnType<typeof setTimeout> | undefined
  constructor(
    private readonly window: () => BrowserWindow | null,
    /** The theme's accent as it is now: the agent's pointer and its status have one color. */
    private readonly color: () => string,
    private readonly platform: NodeJS.Platform = process.platform,
  ) {}

  show(pointer: AgentPointer | null, view: Rectangle): void {
    // A Wayland desktop does not let an app place a window, so the pointer would show somewhere else.
    if (this.platform === 'linux') return
    const acted = !!pointer && this.pointer?.id !== pointer.id
    this.pointer = pointer
    this.view = view
    if (pointer) this.follow()
    this.place()
    if (acted) this.press(!!pointer.press)
  }

  private follow() {
    const over = this.window()
    if (this.following || !over || over.isDestroyed()) return
    this.following = over
    over.on('move', this.place)
    over.on('resize', this.place)
    over.on('focus', this.place)
  }

  private readonly place = () => {
    const over = this.following
    if (!over || over.isDestroyed()) return
    if (!this.pointer) return this.overlay?.window.setOpacity(0)
    const at = pointerRectangle(over.getContentBounds(), this.view, this.pointer)
    if (this.overlay) {
      this.overlay.window.setBounds(at)
      this.overlay.window.setOpacity(1)
    } else if (over.isFocused()) this.open(over, at)
  }

  private open(over: BrowserWindow, at: Rectangle) {
    const window = new BaseWindow({
      parent: over,
      ...at,
      show: false,
      frame: false,
      transparent: true,
      hasShadow: false,
      focusable: false,
      resizable: false,
      movable: false,
      skipTaskbar: true,
    })
    window.setIgnoreMouseEvents(true)
    const image = new ImageView()
    image.setImage(drawPointer(false, this.color()))
    window.setContentView(image)
    this.overlay = { window, image }
    window.showInactive()
  }

  private press(pressed: boolean) {
    clearTimeout(this.pressed)
    this.overlay?.image.setImage(drawPointer(pressed, this.color()))
    if (pressed) this.pressed = setTimeout(() => this.press(false), POINTER_PRESS_MS)
  }

  close(): void {
    clearTimeout(this.pressed)
    this.pointer = null
    const { overlay, following } = this
    this.overlay = null
    this.following = null
    if (following && !following.isDestroyed()) {
      following.off('move', this.place)
      following.off('resize', this.place)
      following.off('focus', this.place)
    }
    if (overlay && !overlay.window.isDestroyed()) overlay.window.destroy()
  }
}
