# Getting started

A new host opens **Getting started**: three steps that take you from a fresh install to an agent working in your code in about five minutes. The step list at the top shows each step as done, skipped, next or later, and how long each finished step took.

1. **Connect a provider.** Ramu finds the agent CLIs installed on the host (Claude Code, Codex, OpenCode, Antigravity); Grok Build is included with Ramu. One already signed in shows **Signed in** and counts as connected with no click. The others offer **Sign in** or **Setup instructions**. Pick the **Default agent** for new threads here; each starts on its recommended model. When that agent has several logins, **Model** shows which one it uses, **Any login, chosen by Ramu** unless you pick one. With a second agent signed in, **When a usage limit is reached** suggests one of its models to continue on: **Add** puts it in **Provider fallback**, **Skip** leaves Ramu's own order. Both are optional and can be changed later in **Settings → Models**. **Restore your settings?** brings settings from a backup or another host instead.
2. **Add repositories.** Git repositories you worked in lately are listed newest first, each with **Add**. Ramu looks in your home folder and the usual code folders (`~/Projects`, `~/code`, `~/Developer`, `~/src`, `~/dev`, `~/repos`, `~/git`, `~/GitHub`, `~/work`) a few levels down, and at the folders VS Code, Grok Build, Windsurf and VSCodium opened lately. **Add folder…** opens the folder picker and **Clone…** clones from GitHub or a Git address.
3. **Start your first project.** A project is where you talk and plan; a [thread](working-with-agents.md) does work in one repository and reports back to the project. A project needs no repository, so this step works even when you added none. Type a message or pick **What’s broken in my repository?** or **Plan a feature**, and send it: you land in the project, listed under **Projects** in the sidebar. With a repository added, **or start a thread in this repository** starts a thread instead, with a prefilled task that asks the agent to explain the repository and only reads the code.

Every step has **Skip this step**, and **Skip setup** closes the steps. The last screen shows the total time, turns on **Keep working while I'm away** (start at login, stay awake on power) unless you switch it off, and offers **Pair your phone**. Three more rows are there if you want them. Each shows its state and the next step, nothing is asked for or installed until you press its button, and **Done** passes over the rest:

- **Notifications.** **Turn on** sends a test notification, and on macOS that is when the system asks. If they are blocked, **Open settings** opens the system's notification settings, and Ramu tests again when you come back.
- **Computer use** (Mac hosts). **Install & set up** installs Open Computer Use and opens the macOS prompts for Accessibility and Screen Recording. The row changes to ready once both are allowed.
- **Test devices** (Mac and Linux hosts). **Set up** installs two small tools in Ramu's own folder and lets threads use test devices. If neither the iOS Simulator nor the Android emulator can run yet, the row names what to get, such as Xcode or Android Studio. Ramu does not download those itself.

A row the host cannot use is left out. All three are also in **Settings**, under **Notifications**, **Computer** and **Test devices**.

Once finished or skipped, the steps don't open on their own again, and a host that already has repositories never opens them. Open them any time from **Help › Getting started** (desktop menu or command palette) or **More › Getting started** on the phone. Steps already done stay done.

## On the phone

A new phone's own first steps include **Notifications**: **Turn on notifications** asks for the phone's permission, and if it was refused before, **Open settings** leads to where it is undone. **Not now** goes on without it. Computer use and test devices are set up at the host.

While a paired host's setup is unfinished, the **Work** tab shows a **Getting started** card with how many steps are done. It opens the same three steps: signed-in agents (or **Sign in to an agent**), recent repositories with **Add** and **Add folder or clone…**, and the first project or thread. Sending the first project ends setup and opens the project. The host keeps one record, so a step done on the phone shows done on the computer too.

## Step times

The host keeps when setup began and when each step was done or skipped in its own database. Each step's time runs from the previous step's to its own, and a step the host already satisfied, such as an agent signed in before Ramu was installed, takes no time. Nothing is sent anywhere.
