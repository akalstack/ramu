/**
 * What people say for something Settings names differently, in everyday English and Indonesian. One way only: typing
 * the left finds the right, never the reverse. A translated title is searched directly, so it needs no entry here.
 */
export const SETTINGS_SYNONYMS: readonly (readonly [typed: readonly string[], instead: readonly string[]])[] = [
  [['colour', 'warna'], ['color']],
  [['favourite'], ['favorite']],
  [['jam tenang'], ['quiet hours']],
  [
    ['too many', 'how many'],
    ['at once', 'limit'],
  ],
  [['otomatis'], ['automatic', 'auto']],
  [['dark mode', 'light mode', 'night mode', 'dark theme', 'light theme', 'tema', 'mode gelap'], ['theme']],
  [
    ['bigger', 'smaller', 'larger', 'ukuran'],
    ['size', 'zoom'],
  ],
  [['text', 'teks', 'huruf', 'tulisan'], ['font']],
  [['bahasa'], ['language']],
  [
    ['notifikasi', 'pemberitahuan', 'notification', 'alerts'],
    ['notification', 'notify'],
  ],
  [['do not disturb', 'dnd', 'mute', 'silence'], ['quiet']],
  [['night', 'sleep', 'malam'], ['quiet hours']],
  [
    ['speech to text', 'dictation', 'mic', 'suara'],
    ['voice', 'microphone'],
  ],
  [['my name', 'call me'], ['nickname']],
  [['log out', 'logout'], ['sign out']],
  [
    ['log in', 'login', 'masuk'],
    ['sign in', 'login'],
  ],
  [
    ['boot', 'startup'],
    ['login', 'startup'],
  ],
  [['hotkeys', 'key bindings', 'keybindings'], ['shortcuts']],
  [
    ['animation', 'animations', 'animasi'],
    ['motion', 'animation'],
  ],
  [
    ['co authored by', 'coauthor'],
    ['agent credits', 'coauthored'],
  ],
  [
    ['failing', 'broken'],
    ['failing', 'red'],
  ],
  [['automatically'], ['automatic', 'auto']],
  [
    ['disk space', 'storage', 'penyimpanan'],
    ['disk', 'space'],
  ],
  [
    ['uninstall', 'hapus', 'remove'],
    ['delete', 'remove'],
  ],
  [
    ['transfer', 'migrate', 'move'],
    ['copy', 'transfer'],
  ],
  [
    ['computer', 'machine', 'laptop', 'komputer'],
    ['host', 'computer', 'machine'],
  ],
  [['running'], ['working', 'running']],
  [
    ['send', 'sends'],
    ['share', 'sent'],
  ],
  [['output'], ['calls', 'details']],
  [
    ['remember', 'ingat'],
    ['memory', 'recall'],
  ],
]

/** Words that carry little of what is wanted: a row without them still answers, one with them ranks a little higher. */
export const SETTINGS_OPTIONAL_WORDS: readonly string[] = (
  'a an the to of my me i in on at for from is are be do does can how when what with by and or it this that ' +
  'you your not no too much stop turn off enable disable change set make use add setting settings option app ramu things ' +
  'cara ubah ganti yang untuk di ke dari dan atau saya aku matikan nyalakan atur pengaturan'
).split(' ')
