# Branch Chat · Session Tree

> Turn one conversation into a tree: branch as many times as you want. Branch 5 repeatedly and you get **5.1, 5.2 and 5.3 side by side under 5** — not a single chain 5.1 → 5.1.1 → 5.1.1.1.

![Sidebar session tree: a parent session with two sibling children indented below it, beside a branch icon](preview.en.svg)

## What it fixes

DeepSeek Harness forks the *current* session: fork 5 and you get 5.1; fork again and you get `5.1.1` instead of a sibling `5.2`. Trying three phrasings of one question leaves you with an ever-growing chain and no way back to the siblings.

This plugin records the branch edge itself, so every child of the same parent stays parallel:

```
5   Draft a VM hardware resource review
├─ 5.1   (first phrasing)
├─ 5.2   (second phrasing)
└─ 5.3   (third phrasing)
```

## Features

- **Sidebar session tree** — children render indented under their parent with `5.1`, `5.1.2` style numbers, collapsible.
- **“Branch chat” context-menu item** — creates a sibling under the parent **without switching the open conversation**, so two clicks give you parallel 5.1 and 5.2.
- **Branch button on every answer** — forks at that exact answer; the child starts with the full preceding context.
- **Works while the agent is running** (since 1.3.1) — clicking the button during a streaming answer forks at the last *completed* answer instead of seeding a half-written turn.
- **The new branch is always visible** — its ancestors are expanded, the sidebar is refreshed and the row flashes. If the row cannot be shown, a message explains it instead of the click silently doing nothing.
- **Folded on launch** — sessions with children start collapsed; collapse state, numbering and order persist.

![Chat: each answer's action row gains a Branch chat button](preview-answer.en.svg)

## Install

1. Open **Settings → Plugins → Discover** and click “Add index source”.
2. Use this index URL:

   ```
   https://cdn.jsdelivr.net/gh/adorable520665/dsh-session-branch@main/index.json
   ```

3. Search for “Branch chat” / “分支对话” and install.
4. **Quit DSH completely and start it again** (client plugins load at startup).

## Relation to the native fork

- The native “Fork session” item is untouched; “Branch chat” is an **extra** item above it in the session menu.
- It shares the plugin id `session-lineage` with the third-party `dsh-session-lineage` plugin, so only one of the two can be installed.

## Compatibility

- DeepSeek Harness `>= 0.2.2-rc.1 < 0.3.0`
- Platform: Web client (the desktop app embeds the same Web client)

## FAQ

**Nothing happened when I clicked “Branch chat”.**
Since 1.3.1 every failure shows a message at the bottom of the window (timeout, session service not ready, no completed answer to fork). Follow the message and refresh once; if there is no message at all, please open an issue with your DSH version.

**Where does the new branch appear?**
Directly under its parent in the sidebar, numbered after the parent. The parent is expanded and the row is scrolled into view.

**Does branching change the original conversation?**
No. A fork copies an event prefix into a new session; the source is untouched.

**How deep can it go?**
Unlimited — `5.1.2` can branch into `5.1.2.1`, and each level follows the same parallel rule.

## Changelog

Version numbers and per-release notes live in [CHANGELOG.md](../CHANGELOG.md). Since 1.3.1 a “Branch chat” click that did nothing while the agent was answering is fixed (the request could hang and failures were swallowed), the parent expands automatically, and a missing sidebar refresh is reported.

## License

MIT.
