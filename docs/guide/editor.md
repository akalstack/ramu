# Editor

Ramu's editor is Monaco: syntax highlighting, find and replace, multiple cursors, folding and diffs. It has no language server or inline AI completion.

- **The panel beside a thread** has **Files** (the file tree, with **Search in files** as a mode of the same tab) and **Changes**, then your other open tabs. Both are tabs like the rest: they stay on the strip beside a terminal, keep their order, and come back with the window. Opening the panel with no tab shows **Files**, or **Changes** when the checkout has changes; closing the last tab closes the panel. **+** opens a compact menu to search files in the open folder, open a web address, or jump to any place (**Changes**, **Files**, **Terminal**, **Browser**, **Aside**, **Computer**, **Test device**, **Sources**), with already-open places marked and focusing their tab. The terminal opens under the thread and the panel. In both tabs the middle shows a file, a change or a short note saying what to pick, and the file list stays at the side. When the panel is narrow, **Changes** opens its list over the diff and closes it once you pick a file.
- **Changes** holds a thread's changes and its Git work. The bar on top picks what is shown (**Uncommitted**, **Branch** against a base you choose, **Last turn** or **Commits**), filters files, wraps lines, folds unchanged ones, switches split and inline, and has the **Git** menu: **Commit…**, **Push**, **Pull**, **Switch branch…** (search, or type a new name to create it), **Create pull request…**, **Stash changes…** and **Stashes**.
- **Changed files** beside the diff: click to read a file's changes, ⌘-click or ⇧-click to pick several, then stage, unstage, discard or **Stash selected…** from the row buttons, the bar above or the right-click menu. **All files** is below it, then the thread's **Scratchpad**. Merge, rebase, renaming or deleting branches and amending are not buttons: ask the agent.
- **Sections in the file list** (Changed files, All files, Scratchpad) fold at their headings. A folded one is only its heading and the open ones share the rest; drag the line between two open ones to resize them. **Changed files** starts folded while nothing has changed. What you fold and resize is kept on this device, with or without a file open.
- **Preview tabs:** a single click opens a tab the next click replaces. Double-click or edit to keep it.
- **Saving** checks for changes on disk first.
- **Markdown** opens in a rich editor. **Source** shows it in Monaco and **Preview** read-only.
- **Mermaid diagrams** draw in place in replies, Markdown previews and `.mmd` or `.mermaid` files. **Expand diagram** opens one full size to zoom and pan.
- **Files outside the project**, such as a report an agent wrote to `/tmp`, open and save from a path in a reply. **Files** then shows **Outside the project**, read-only.
- **Drag and drop:** drop files onto a folder in **Files** to copy them in (on this computer or a remote host), or onto the message box to add them as context (up to 20). Within a project a drag moves; hold Option (Alt on Linux) to copy.
- **Copy and paste** in **Files** works across folders, projects and hosts, and with your file manager. A cut between hosts copies and keeps the originals.
- **Between hosts**, copies never overwrite (`name copy.txt`), skip `.git` folders, show progress with **Cancel**, and carry up to 50,000 items and 20 GB.
- **Download to this computer** (right-click on a remote host) saves items to your Downloads folder.
- **Diffs** show inline or split. Beside that choice, **Hide whitespace changes** and **Collapse unchanged lines** apply to every diff on this device, and ⌘F finds text within the diff.
- **Crisper text** (Settings → Appearance) turns on grayscale font smoothing on macOS.
