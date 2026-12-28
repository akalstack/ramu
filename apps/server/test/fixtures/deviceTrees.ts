/** Screens as agent-device 0.22 answers them. One sign-in screen on both systems, each with its own names for things. */
const rect = (y: number, height = 44, x = 16, width = 360) => ({ x, y, width, height })

export const IOS_SIGN_IN = [
  { ref: 'e1', kind: 'application', label: 'Shop', rect: rect(0, 874, 0, 402), depth: 0 },
  { ref: 'e2', kind: 'other', rect: rect(0, 874, 0, 402), depth: 1, hittable: true },
  { ref: 'e3', kind: 'navigation-bar', label: 'Sign in', rect: rect(50), depth: 2 },
  { ref: 'e4', kind: 'button', label: 'Back', rect: rect(50, 44, 16, 60), depth: 3 },
  { ref: 'e5', kind: 'static-text', label: 'Welcome back', rect: rect(110), depth: 2, heading: true },
  {
    ref: 'e6',
    kind: 'text-field',
    label: 'Email',
    value: 'dina@example.com',
    rect: rect(170),
    depth: 2,
    editable: true,
  },
  {
    ref: 'e7',
    type: 'XCUIElementTypeSecureTextField',
    label: 'Password',
    value: 'hunter2',
    rect: rect(230),
    depth: 2,
    editable: true,
    focused: true,
  },
  { ref: 'e8', kind: 'switch', label: 'Remember me', value: '1', rect: rect(290), depth: 2 },
  { ref: 'e9', kind: 'button', label: 'Sign in', rect: rect(350), depth: 2, enabled: false },
  { ref: 'e10', kind: 'static-text', label: 'Sign in', rect: rect(350), depth: 3 },
  { ref: 'e11', kind: 'keyboard', rect: rect(560, 300, 0, 402), depth: 2 },
  { ref: 'e12', kind: 'key', label: 'q', rect: rect(570, 40, 4, 36), depth: 3 },
]

const android = (name: string) => `android.widget.${name}`
export const ANDROID_SIGN_IN = [
  { ref: 'e1', type: android('FrameLayout'), label: 'Shop', rect: rect(0, 2400, 0, 1080), depth: 0 },
  { ref: 'e2', type: android('LinearLayout'), rect: rect(0, 90, 0, 1080), depth: 1, systemBar: 'status' },
  { ref: 'e3', type: android('TextView'), label: '12:00', rect: rect(0, 90), depth: 2, systemBar: 'status' },
  { ref: 'e4', type: android('Toolbar'), label: 'Sign in', rect: rect(100), depth: 1 },
  { ref: 'e5', type: android('ImageButton'), label: 'Back', rect: rect(100, 44, 16, 60), depth: 2, clickable: true },
  { ref: 'e6', type: android('TextView'), label: 'Welcome back', rect: rect(200), depth: 1, heading: true },
  {
    ref: 'e7',
    type: android('EditText'),
    label: 'dina@example.com',
    value: 'dina@example.com',
    contentDescription: 'Email',
    rect: rect(300),
    depth: 1,
    editable: true,
  },
  {
    ref: 'e8',
    type: android('EditText'),
    label: 'hunter2',
    text: 'hunter2',
    placeholder: 'Password',
    rect: rect(400),
    depth: 1,
    editable: true,
    password: true,
    focused: true,
  },
  {
    ref: 'e9',
    type: android('Switch'),
    label: 'Remember me',
    checked: true,
    rect: rect(500),
    depth: 1,
    clickable: true,
  },
  { ref: 'e10', type: android('Button'), label: 'Sign in', rect: rect(600), depth: 1, enabled: false, clickable: true },
  { ref: 'e11', type: android('FrameLayout'), rect: rect(1600, 800, 0, 1080), depth: 0, inputMethodWindow: true },
  {
    ref: 'e12',
    type: android('TextView'),
    label: 'q',
    rect: rect(1620, 100, 4, 90),
    depth: 1,
    inputMethodWindow: true,
  },
]

/** A long list: each cell with its title and a button. */
export const LONG_LIST = [
  { ref: 'e1', kind: 'application', label: 'Mail', rect: rect(0, 874, 0, 402), depth: 0 },
  { ref: 'e2', kind: 'table', rect: rect(100, 700), depth: 1, hiddenContentBelow: true },
  ...Array.from({ length: 150 }, (_, index) => [
    { ref: `e${3 + index * 3}`, kind: 'cell', label: `Message ${index + 1}`, rect: rect(100 + index * 60), depth: 2 },
    {
      ref: `e${4 + index * 3}`,
      kind: 'static-text',
      label: `Message ${index + 1}`,
      rect: rect(100 + index * 60),
      depth: 3,
    },
    { ref: `e${5 + index * 3}`, kind: 'button', label: 'Archive', rect: rect(100 + index * 60, 44, 320, 60), depth: 3 },
  ]).flat(),
]

/** A game drawn on one canvas. */
export const GAME = [
  { ref: 'e1', kind: 'application', label: 'Balok', rect: rect(0, 874, 0, 402), depth: 0 },
  { ref: 'e2', kind: 'other', rect: rect(0, 874, 0, 402), depth: 1, hittable: true },
]
