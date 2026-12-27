/** Endings a system runs, installs or follows somewhere else when the file is opened, on any of the three systems. */
const RUNS = new Set(
  // macOS
  (
    'app command tool terminal workflow action scpt scptd applescript pkg mpkg dmg prefpane saver kext plugin osax ' +
    'fileloc inetloc webloc mobileconfig configprofile xip ' +
    // Windows
    'exe com bat cmd msi msp msix msixbundle appx appxbundle appinstaller scr pif cpl hta lnk url reg inf gadget ' +
    'msc jse vbs vbe vb wsf wsh ws ps1 psm1 psd1 ps1xml psc1 application appref-ms settingcontent-ms library-ms ' +
    'search-ms scf chm diagcab iso img vhd vhdx ' +
    // Linux
    'appimage deb rpm run bin out desktop flatpak flatpakref flatpakrepo snap service ' +
    // Scripts and programs of a language
    'sh bash zsh fish ksh csh tcsh py pyw pyc pyz pyzw rb pl php lua js mjs cjs jar jnlp class war awk tcl r ' +
    'apk ipa xpi crx vsix'
  ).split(' '),
)

/**
 * Whether a file is one to read, look at or play in another app. A program, a script or an installer is never opened
 * from Ramu, only shown in its folder; nor is a name with no ending, which may be any of them.
 */
export function opensInApp(name: string): boolean {
  const file = name.split(/[/\\]/).at(-1) ?? ''
  const dot = file.lastIndexOf('.')
  // Windows ignores dots and spaces after a name, so `a.exe.` still runs.
  if (dot <= 0 || /[. ]$/.test(file)) return false
  return !RUNS.has(file.slice(dot + 1).toLowerCase())
}
