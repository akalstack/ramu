/** App windows as Open Computer Use 1.1.7 writes them: tabs for depth, a number for each element, then what it is. */
const app = (name: string, title: string, lines: string[], tail = '') =>
  [`App=com.example.${name.toLowerCase()} (pid 812)`, `Window: "${title}", App: ${name}.`, ...lines].join('\n') +
  (tail ? `\n\n${tail}` : '')

const menuBar = (start: number) => [
  `${start} menu bar`,
  ...['Apple', 'File', 'Edit', 'View', 'Window', 'Help'].map((name, index) => `\t${start + 1 + index} ${name}`),
]

/** A settings window with a sidebar, a switch, a password and a dialog over it. */
export const SETTINGS = app(
  'Settings',
  'Network',
  [
    '0 standard window Network, ID: main, Secondary Actions: Raise',
    '\t1 split group main, SidebarNavigationView',
    '\t\t2 container',
    '\t\t\t3 search text field (settable, string) Placeholder: Search',
    '\t\t\t4 scroll area Secondary Actions: Scroll Up, Scroll Down',
    '\t\t\t\t5 list Sidebar',
    '\t\t\t\t\t6 row (selectable) Wi-Fi',
    '\t\t\t\t\t7 row (selected) Network',
    '\t\t\t\t\t8 row (selectable) Sound',
    '\t\t9 container',
    '\t\t\t10 heading Network',
    '\t\t\t11 switch (settable, boolean) Firewall ID: Firewall_Toggle, Value: 1',
    '\t\t\t12 text Turning this off lets other computers on the network reach this one, which most people never want.',
    '\t\t\t13 pop up button Description: Location, Help: Choose where you are, Value: Automatic, Secondary Actions: Pick',
    '\t\t\t14 button (disabled) Apply',
    '\t15 sheet',
    '\t\t16 text Name and password',
    '\t\t17 text field (settable, string) Description: Name, Value: dina, Placeholder: Name',
    '\t\t18 secure text field (settable, string) Description: Password, Value: hunter2-planted',
    '\t\t19 button Cancel',
    '\t\t20 button Join',
    '\t21 button Description: close button',
    ...menuBar(22),
  ],
  'The focused UI element is 17 text field (settable, string) Description: Name, Value: dina, Placeholder: Name.',
)

export const files = (names: string[], start = 0) => [
  `${start} standard window Documents, ID: FinderWindow, Secondary Actions: Raise`,
  `\t${start + 1} toolbar`,
  `\t\t${start + 2} button Description: Back`,
  `\t\t${start + 3} search text field (settable, string)`,
  `\t${start + 4} scroll area Secondary Actions: Scroll Up, Scroll Down`,
  `\t\t${start + 5} outline Description: list view, ID: ListView`,
  ...names.flatMap((name, index) => [
    `\t\t\t${start + 6 + index * 5} row (selectable) Secondary Actions: Expand`,
    `\t\t\t\t${start + 7 + index * 5} cell`,
    `\t\t\t\t\t${start + 8 + index * 5} text field (settable, string) Value: ${name}`,
    `\t\t\t\t${start + 9 + index * 5} cell`,
    `\t\t\t\t\t${start + 10 + index * 5} text Today at 09:${String(index % 60).padStart(2, '0')}`,
  ]),
]

/** A file window with a long list, whose rows have no words of their own. */
export const FILES = app('Finder', 'Documents', [
  ...files(Array.from({ length: 200 }, (_, index) => `Report ${index + 1}.pdf`)),
  ...menuBar(1006),
])

export const fewFiles = (names: string[]) => app('Finder', 'Documents', files(names))

/** A TextEdit window as 1.1.7 wrote it on a real Mac, with the text cut short. What is typed follows the ID. */
export const textEdit = (words: string, at = '0') =>
  app('TextEdit', 'Untitled', [
    '0 standard window Untitled, Secondary Actions: Raise',
    '\t1 scroll area Secondary Actions: Scroll Up, Scroll Down',
    `\t\t2 text entry area (settable, string) ID: First Text View${words && ` ${words}`}`,
    '\t\t3 scroll bar (disabled, settable, float) 0.1851851791143417',
    `\t\t4 scroll bar (settable, float) ${at}`,
    `\t\t\t5 value indicator (settable, float) ${at}`,
    '\t\t\t6 increment arrow button',
    '\t\t\t7 decrement arrow button',
    '\t\t8 ruler',
    '\t9 button Description: close button',
  ])

/** The same kind of window on a Mac set to Indonesian: only some words are English. */
export const INDONESIAN = app('Catatan', 'Semua Catatan', [
  '0 jendela standar Semua Catatan, Secondary Actions: Raise',
  '\t1 tombol (disabled) Description: Hapus',
  '\t2 tombol Description: Catatan Baru, Help: Buat catatan',
  '\t3 area teks (settable, string) Description: Isi, Value: Belanja: beras, telur',
])

/** A game or a drawing app that tells nothing about what it draws. */
export const CANVAS = app('Sketsa', 'Untitled', [
  '0 standard window Untitled, Secondary Actions: Raise',
  '\t1 container',
  '\t2 button Description: close button',
  '\t3 button Description: minimize button',
  ...menuBar(4),
])

/** A chat app made of web pages: boxes in boxes, words, and buttons that repeat their words. */
export const CHAT = app('Chat', 'general', [
  '0 standard window general, Secondary Actions: Raise',
  '\t1 scroll area',
  '\t\t2 HTML content general, URL: https://chat.example/general',
  ...Array.from({ length: 60 }, (_, index) => {
    const at = 3 + index * 7
    return [
      `\t\t\t${at} container`,
      `\t\t\t\t${at + 1} container`,
      `\t\t\t\t\t${at + 2} link Person ${index + 1}, URL: https://chat.example/p/${index + 1}`,
      `\t\t\t\t\t\t${at + 3} text Person ${index + 1}`,
      `\t\t\t\t\t${at + 4} text Message number ${index + 1} about the release, which is long enough to be read as a line of its own.`,
      `\t\t\t\t\t${at + 5} button Reply`,
      `\t\t\t\t\t\t${at + 6} text Reply`,
    ]
  }).flat(),
  '\t423 text entry area (settable, string) Description: Message general',
  '\t424 button Send',
])
