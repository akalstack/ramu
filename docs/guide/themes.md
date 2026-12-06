# Appearance and themes

**Settings → Appearance** sets light, dark or match device (kept on this device only), the language (including languages [plugins](plugins.md#translations) add), the primary color, fonts and reduced motion.

## Themes

The gallery has Ramu Default, the built-in themes (Graphite, Midnight, Forest, Rose, Sand, High contrast) and your own. Clicking one applies it at once.

- **Customize theme** edits both light and dark, with undo and a live preview of real app parts. Readability checks block combinations that are hard to read.
- **Create with AI** (in the gallery, or **Ask AI in a thread** in the editor) opens a thread where an agent designs the theme with you from a description and up to three reference pictures. It can go beyond colors: wallpapers for desktop and phone, a see-through window, fonts, icon style and its own icons. Each draft applies to the whole app the moment it is ready, so you keep replying to change it. **Keep theme** saves it; **Revert**, or leaving the thread without keeping, restores the previous look. **Edit** opens the draft in the editor.
- **From plugins** lists the themes your installed [plugins](plugins.md#themes) add, each marked with its plugin. Pick one like any other; **Customize a copy** keeps an editable copy of your own. Turning the plugin off or removing it removes its themes, and if one was in use, Ramu Default takes over. On the phone, **Settings → Appearance** lists the themes its reachable hosts' plugins add under **From plugins**; picking one previews it, and **Keep theme** keeps a copy on the phone, which stays after the plugin is removed.
- Export a theme as a file and import one the same way. A theme with pictures or icons exports as a `.ramu-theme` package that carries them; a theme of colors only exports as a `.ramu-theme.json` file. **Copy JSON** copies a theme without its pictures.
- **Publish…** on a theme you made, including one made with AI, shares it with everyone through Ramu's plugin index. See [Publish a theme](#publish-a-theme).

## Publish a theme

**Publish…** in a theme's menu under **Yours** makes it into a theme-only plugin in `~/Ramu Plugins/<name>-theme`: a manifest, the theme file in `themes/`, and its pictures in `themes/pictures/` and icons in `themes/icons/`, each named by the SHA-256 of its bytes. Ramu installs that folder as a Development plugin and runs the same [Publish](plugins.md#getting-listed) flow as a plugin's card: one question naming your GitHub account, then a public repository, a signed commit and a pull request to Ramu's index that says the plugin runs no code.

Your own tile stays in **Yours**, marked **Published as the ‹name› plugin**, and the plugin's copy is not shown again under **From plugins** on that device. Publishing the same theme again rewrites its folder, and the plugin's card offers **Publish update**.

## Backgrounds

In **Customize theme → Background**, a theme can show a picture behind the app, or on macOS and Windows 11 let what is behind the window show through, blurred (**See-through window**). Desktop and phone each have their own background, so a wide window and a tall phone screen can use different pictures and framing.

- Choose how the picture fills the window, its focus point, blur and how much it is darkened.
- Set how solid the sidebar, the main surface and code (including the terminal and editor) are drawn over it.
- Text always stays readable: Ramu checks every panel against the darkest and lightest parts of the picture and keeps panels just solid enough to pass. A note says when it did.
- Pictures are shrunk to at most 3840 pixels on their long edge, kept on your devices and carried inside exported theme files. Only the picture's pixels are kept, not its location or other details.
- With **Reduce transparency** turned on in your system settings, themes show their solid colors.

## Fonts and icons

- **Interface font** and **Code font** name fonts installed on your computer; a device without one uses the default. A theme's interface font is used when **Settings → Appearance → Interface font** is **Theme's font**; choosing System or Geist there keeps your own font.
- **Icon lines** (thin, regular, bold), **Icon shape** (classic, soft or sharp) and **Quiet icons** (muted or in the accent color) change how every icon is drawn.
- A theme can bring its own icons, such as the sidebar and toolbar icons. They are drawn as pictures, so they run nothing and load nothing; icons a theme does not replace stay as they are.
- The Ramu logo keeps its shape; **Logo** chooses whether it takes the text color or the accent.

## On the phone

**Settings → Appearance** on the phone has the built-in themes and your kept ones. Which theme a phone or computer shows is chosen on that device.

- **Create with AI** starts the same theme thread on the host the phone uses. A draft that arrives while the thread is open applies to the phone straight away, with **Keep theme** and **Revert** on its card. A draft not kept reverts after two minutes or when you leave the thread.
- A theme's phone background shows behind every page, with sheets and dialogs kept solid. The picture fills the screen as the theme says, but the phone does not use a focus point, so a cropped picture stays centered.
- The phone draws the theme's icons, icon lines, sharp corners and logo color. **Icon shape → Soft** and the theme's fonts apply on the computer only.
- **Import theme** opens `.ramu-theme` packages and `.ramu-theme.json` files. **Share theme** sends a package when the theme has pictures or icons.

## Your themes on every device

With a Ramu account and backups turned on (**Settings → Accounts and providers**), the themes you keep, rename or remove on one device show up on your other devices that hold your backup key: computers through their host, phones signed in to the account. Each device still chooses which theme it shows.

- The theme library is sealed with your backup key before it leaves the device, like a settings backup, so the account service cannot read it. It is not offered as a backup to restore.
- Pictures and icons up to 2 MB each travel with the library. A larger picture stays on the device that has it; elsewhere the theme shows its colors until you import the exported `.ramu-theme` package there.
- Changes are shared about a minute after you make them, and every few minutes otherwise.
